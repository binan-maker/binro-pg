-- ============================================================================
-- BinRo PG — Stage 16A pgTAP Tests:
-- Operator-Managed PG Creation & Secure Business Ownership Transfer
-- ============================================================================
-- Covers:
--   1..7    Metadata, table/column/index/constraint invariants, RLS,
--           aclexplode() PUBLIC + role ACL checks, Stage 13C role isolation,
--           and Suite 10 relation/RPC invariants
--   8..16   Authenticated operator authorization helper enforcement via
--           create_operator_managed_business (anon, null auth.uid(), forged
--           metadata non-admin, ordinary owner, support_admin, suspended &
--           revoked platform_admin, unconfirmed phone, non-Indian phone)
--  17..21   Operator-managed PG creation (dedicated business/property/trial
--           subscription, multi-PG isolation without auto-linking to earlier
--           business, input validation, PII-free platform audit records)
--  22..29   Ownership transfer initiation & cancellation (wrong operator block,
--           self-phone/expiry validation, normalized phone + multi-property
--           count, single-pending-transfer uniqueness, unauthorized cancel
--           block, authorized cancel & cancelled-acceptance block)
--  30..40   Recipient discovery & acceptance (recipient-only discovery, hiding
--           cancelled/expired transfers, wrong-user & expired-transfer &
--           double-acceptance blocks, atomic business + multi-property owner
--           switch, subscription preservation, prior recipient warden
--           membership revocation + audit log, unrelated active warden
--           preservation, no auto-warden for old owner, financial/stay
--           continuity, old-owner loss vs new-owner RLS & RPC access)
--  41..45   Direct owner-write protections (businesses, properties, forged GUC
--           without context proof, direct ownership_transfer_contexts write),
--           Stage 14A pending-owner claim compatibility, and PII-free audits
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(45);

-- ----------------------------------------------------------------------------
-- 1. Metadata, ACLs, Role Isolation & Suite 10 Invariants (1..7)
-- ----------------------------------------------------------------------------

-- 1: Private Stage 16 tables exist with RLS enabled, expected columns, unique live index & constraints
SELECT is(
  (
    (
      SELECT count(*)::int
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'app_private'
        AND c.relname IN ('ownership_transfers', 'ownership_transfer_contexts')
        AND c.relkind = 'r'
        AND c.relrowsecurity = true
    ) = 2
    AND (
      SELECT pg_catalog.string_agg(a.attname, ',' ORDER BY a.attnum)
      FROM pg_catalog.pg_attribute AS a
      JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'app_private'
        AND c.relname = 'ownership_transfers'
        AND a.attnum > 0
        AND NOT a.attisdropped
    ) = 'id,business_id,from_owner_user_id,target_owner_phone_e164,target_owner_name,status,accepted_by_user_id,initiated_by_admin_id,cancelled_by_user_id,reason,expires_at,accepted_at,cancelled_at,created_at,updated_at'
    AND (
      SELECT pg_catalog.string_agg(a.attname, ',' ORDER BY a.attnum)
      FROM pg_catalog.pg_attribute AS a
      JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'app_private'
        AND c.relname = 'ownership_transfer_contexts'
        AND a.attnum > 0
        AND NOT a.attisdropped
    ) = 'transaction_xid,backend_pid,business_id,transfer_id,from_owner_user_id,to_owner_user_id,created_at'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_indexes AS idx
      WHERE idx.schemaname = 'app_private'
        AND idx.tablename = 'ownership_transfers'
        AND idx.indexname = 'ownership_transfers_one_live_business_uidx'
    )
    AND (
      SELECT count(*)::int
      FROM pg_catalog.pg_constraint AS con
      JOIN pg_catalog.pg_class AS c ON c.oid = con.conrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'app_private'
        AND c.relname IN ('ownership_transfers', 'ownership_transfer_contexts')
        AND con.conname IN (
          'ownership_transfers_phone_e164_chk',
          'ownership_transfers_status_valid_chk',
          'ownership_transfers_expires_after_create_chk',
          'ownership_transfers_state_coherent_chk',
          'ownership_transfer_contexts_distinct_owners_chk'
        )
    ) = 5
  ),
  true,
  'Stage 16 private tables exist with RLS, expected columns, partial unique index, and CHECK constraints'
);

-- 2: Private Stage 16 tables grant zero privileges to PUBLIC (via aclexplode), anon, authenticated, or service_role
SELECT is(
  (
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'app_private'
        AND c.relname IN ('ownership_transfers', 'ownership_transfer_contexts')
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(
            COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
          ) AS a
          WHERE a.grantee = 0::oid
            AND a.privilege_type = 'SELECT'
        )
    )
    OR pg_catalog.has_table_privilege('anon', 'app_private.ownership_transfers', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.ownership_transfers', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.ownership_transfers', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.ownership_transfers', 'INSERT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.ownership_transfers', 'INSERT')
    OR pg_catalog.has_table_privilege('anon', 'app_private.ownership_transfer_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.ownership_transfer_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.ownership_transfer_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.ownership_transfer_contexts', 'INSERT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.ownership_transfer_contexts', 'INSERT')
  ),
  false,
  'app_private.ownership_transfers and ownership_transfer_contexts grant zero access to PUBLIC, anon, authenticated, or service_role'
);

-- 3: Operator authorization helper & Stage 16 guards have postgres owner, empty search_path, and zero client/service EXECUTE
SELECT is(
  (
    (
      SELECT count(*)::int
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
      WHERE n.nspname = 'app_private'
        AND p.proname IN (
          'require_authenticated_platform_admin_operator',
          'guard_ownership_transfer_write',
          'guard_ownership_transfer_context',
          'guard_business_owner_transfer',
          'guard_property_owner_transfer'
        )
        AND p.proowner::regrole::text = 'postgres'
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.unnest(p.proconfig) AS cfg
          WHERE cfg IN ('search_path=""', 'search_path=')
        )
        AND NOT EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(
            COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
          ) AS a
          WHERE a.grantee = 0::oid
            AND a.privilege_type = 'EXECUTE'
        )
    ) = 5
    AND (
      SELECT p.prosecdef AND p.provolatile = 's'
      FROM pg_catalog.pg_proc AS p
      WHERE p.oid = 'app_private.require_authenticated_platform_admin_operator()'::regprocedure
    )
    AND NOT pg_catalog.has_function_privilege('anon', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('service_role', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
  ),
  true,
  'Operator helper and Stage 16 guard functions are owned by postgres with empty search_path and deny PUBLIC/anon/authenticated/service_role EXECUTE'
);

-- 4: All 5 Stage 16 public RPCs are SECURITY DEFINER, owned by postgres, empty search_path, and authenticated-only EXECUTE
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid = ANY (
      ARRAY[
        'public.create_operator_managed_business(text,text,text,text,text,text,text,text,text)'::regprocedure,
        'public.initiate_business_ownership_transfer(uuid,text,text,integer)'::regprocedure,
        'public.cancel_business_ownership_transfer(uuid,text)'::regprocedure,
        'public.get_my_pending_ownership_transfers()'::regprocedure,
        'public.accept_business_ownership_transfer(uuid,text)'::regprocedure
      ]::oid[]
    )
    AND p.prosecdef = true
    AND p.proowner::regrole::text = 'postgres'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p.proconfig) AS cfg
      WHERE cfg IN ('search_path=""', 'search_path=')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS a
      WHERE a.grantee = 0::oid
        AND a.privilege_type = 'EXECUTE'
    )
    AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
    AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  5,
  'All 5 Stage 16 public RPCs are SECURITY DEFINER, owned by postgres, empty search_path, and grant EXECUTE to authenticated only'
);

-- 5: Stage 13C execution roles remain isolated from Stage 16 tables and RPCs
SELECT is(
  (
    pg_catalog.has_table_privilege('binro_agreement_writer', 'app_private.ownership_transfers', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_agreement_writer', 'app_private.ownership_transfer_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'app_private.ownership_transfers', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'app_private.ownership_transfer_contexts', 'SELECT')
    OR pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_agreement_writer', 'public.create_operator_managed_business(text,text,text,text,text,text,text,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'public.accept_business_ownership_transfer(uuid,text)', 'EXECUTE')
  ),
  false,
  'Stage 13C execution roles hold zero privileges on Stage 16 private tables, operator helper, and public RPCs'
);

-- 6: Suite 10 relation invariant (restricted to actual relation types, ignoring property_members_invited_by_idx)
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (c.relname ILIKE '%invitation%' OR c.relname ILIKE '%invite%')
  ),
  0,
  'Suite 10 invariant: zero public relations (r/p/v/m/f) match %invitation% or %invite%'
);

-- 7: Suite 10 RPC-name invariant preserves exact 4 warden invitation RPCs
SELECT is(
  (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ),
  'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation',
  'Suite 10 invariant: public invitation RPC set remains exactly the four warden invitation RPCs'
);

-- ----------------------------------------------------------------------------
-- Seed Stage 16 Fixtures (Isolated f601* / f600* UUIDs & +9198666* phones)
-- ----------------------------------------------------------------------------
-- Auth users:
--   f601...-0001 : Operator 1 (active platform_admin, confirmed +919866600001)
--   f601...-0002 : Operator 2 (active platform_admin, confirmed +919866600002)
--   f601...-0003 : Support Admin (active support_admin, confirmed +919866600003)
--   f601...-0004 : Suspended platform_admin (confirmed +919866600004)
--   f601...-0005 : Revoked platform_admin (confirmed +919866600005)
--   f601...-0006 : Forged-metadata non-admin (confirmed +919866600006)
--   f601...-0007 : Active platform_admin with UNCONFIRMED phone (+919866600007)
--   f601...-0008 : Active platform_admin with non-Indian phone (+14155550108)
--   f601...-0009 : Target recipient owner (confirmed +919866600009)
--   f601...-0010 : Unrelated verified user (confirmed +919866600010)
--   f601...-0011 : Unrelated active warden on transferred PG (confirmed +919866600011)
--   f601...-0012 : Pending-owner claim user for Stage 14A test (confirmed +919866600012)
--   f601...-0013 : Ordinary PG owner (non-admin, confirmed +919866600013)

INSERT INTO auth.users (
  id, aud, role, email, phone, phone_confirmed_at,
  raw_user_meta_data, raw_app_meta_data, created_at, updated_at
)
VALUES
  ('f6010000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 's16.op1@example.test', '+919866600001', now(), '{"full_name":"Operator One S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 's16.op2@example.test', '+919866600002', now(), '{"full_name":"Operator Two S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 's16.support@example.test', '+919866600003', now(), '{"full_name":"Support Admin S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 's16.susp@example.test', '+919866600004', now(), '{"full_name":"Suspended Admin S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 's16.revoked@example.test', '+919866600005', now(), '{"full_name":"Revoked Admin S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 's16.forged@example.test', '+919866600006', now(), '{"role":"platform_admin","is_admin":true}'::jsonb, '{"role":"platform_admin","is_admin":true}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 's16.unconf@example.test', '+919866600007', NULL, '{"full_name":"Unconfirmed Operator S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000008', 'authenticated', 'authenticated', 's16.nonin@example.test', '+14155550108', now(), '{"full_name":"Foreign Phone Operator S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000009', 'authenticated', 'authenticated', 's16.target@example.test', '+919866600009', now(), '{"full_name":"Aarav Target S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000010', 'authenticated', 'authenticated', 's16.other@example.test', '+919866600010', now(), '{"full_name":"Other User S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000011', 'authenticated', 'authenticated', 's16.warden@example.test', '+919866600011', now(), '{"full_name":"Unrelated Warden S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000012', 'authenticated', 'authenticated', 's16.claim@example.test', '+919866600012', now(), '{"full_name":"Pending Claim Owner S16"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f6010000-0000-0000-0000-000000000013', 'authenticated', 'authenticated', 's16.owner@example.test', '+919866600013', now(), '{"full_name":"Ordinary Owner S16"}'::jsonb, '{}'::jsonb, now(), now());

INSERT INTO app_private.internal_admins (id, auth_user_id, admin_identifier, display_name, role, status)
VALUES
  ('f6000000-0000-0000-0000-000000000001', 'f6010000-0000-0000-0000-000000000001', 's16-op1', 'Stage 16 Operator 1', 'platform_admin', 'active'),
  ('f6000000-0000-0000-0000-000000000002', 'f6010000-0000-0000-0000-000000000002', 's16-op2', 'Stage 16 Operator 2', 'platform_admin', 'active'),
  ('f6000000-0000-0000-0000-000000000003', 'f6010000-0000-0000-0000-000000000003', 's16-support', 'Stage 16 Support Admin', 'support_admin', 'active'),
  ('f6000000-0000-0000-0000-000000000004', 'f6010000-0000-0000-0000-000000000004', 's16-susp', 'Stage 16 Suspended Admin', 'platform_admin', 'suspended'),
  ('f6000000-0000-0000-0000-000000000005', 'f6010000-0000-0000-0000-000000000005', 's16-revoked', 'Stage 16 Revoked Admin', 'platform_admin', 'revoked'),
  ('f6000000-0000-0000-0000-000000000007', 'f6010000-0000-0000-0000-000000000007', 's16-unconf', 'Stage 16 Unconfirmed Admin', 'platform_admin', 'active'),
  ('f6000000-0000-0000-0000-000000000008', 'f6010000-0000-0000-0000-000000000008', 's16-nonin', 'Stage 16 Foreign Phone Admin', 'platform_admin', 'active'),
  ('f6000000-0000-0000-0000-000000000009', NULL, 's16-unlinked', 'Stage 16 Unlinked Admin', 'platform_admin', 'active');

-- Seed an ordinary PG owned by f601...-0013 (non-admin owner)
INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code, status)
VALUES ('f6010000-0000-0000-0000-000000000013', 'Ordinary Owner Hostel', '12 MG Road', 'Bengaluru', 'Karnataka', '560001', 'active');

-- ----------------------------------------------------------------------------
-- 2. Operator Authorization Enforcement (8..16)
-- ----------------------------------------------------------------------------

-- 8: anon caller rejected
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Anon Biz', 'Anon PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  NULL,
  'anon role is rejected on create_operator_managed_business (42501)'
);

-- 9: authenticated caller with NULL auth.uid() rejected
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'NoUid Biz', 'NoUid PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Authentication required',
  'Authenticated session without auth.uid() is rejected on create_operator_managed_business'
);

-- 10: Non-admin with forged user_metadata/app_metadata (and forged JWT role claim) rejected
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000006","role":"authenticated","user_metadata":{"role":"platform_admin"},"app_metadata":{"role":"platform_admin"}}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Forged Biz', 'Forged PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Active platform_admin operator authorization is required',
  'Authenticated non-admin with forged platform_admin metadata cannot call create_operator_managed_business'
);

-- 11: Ordinary PG owner (non-admin) rejected
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000013","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Ordinary Owner Biz', 'Ordinary PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Active platform_admin operator authorization is required',
  'Ordinary PG owner without platform_admin linkage cannot use operator PG creation path'
);

-- 12: support_admin rejected
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Support Biz', 'Support PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Platform admin role is required for operator actions',
  'Active support_admin is rejected on create_operator_managed_business'
);

-- 13: suspended platform_admin rejected
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Susp Biz', 'Susp PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Operator internal admin account is not active',
  'Suspended platform_admin is rejected on create_operator_managed_business'
);

-- 14: revoked platform_admin rejected
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000005","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Revoked Biz', 'Revoked PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Operator internal admin account is not active',
  'Revoked platform_admin is rejected on create_operator_managed_business'
);

-- 15: active platform_admin with unconfirmed phone rejected
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Unconf Biz', 'Unconf PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Confirmed OTP phone verification is required for operator actions',
  'Active platform_admin without confirmed OTP phone is rejected'
);

-- 16: active platform_admin with non-Indian phone rejected
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000008","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Foreign Biz', 'Foreign PG', '1 Street', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '42501',
  'Verified Indian mobile phone number is required for operator actions',
  'Active platform_admin with non-Indian mobile phone is rejected'
);

-- ----------------------------------------------------------------------------
-- 3. Operator-Managed PG Creation & Multi-PG Isolation (17..21)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 17: Eligible operator creates PG Alpha
SELECT lives_ok(
  $$
    DO $create_alpha$
    DECLARE
      v_res jsonb;
    BEGIN
      v_res := public.create_operator_managed_business(
        'Alpha Managed Living',
        'Alpha Sunrise PG',
        '42 Indiranagar 100ft Rd',
        'Bengaluru',
        'Karnataka',
        '560038',
        'Indiranagar',
        'Alpha Managed Living Pvt Ltd',
        'Operator One Verified'
      );
      PERFORM pg_catalog.set_config('binro_test.s16_alpha_res', v_res::text, true);
      PERFORM pg_catalog.set_config('binro_test.s16_b_alpha', v_res ->> 'business_id', true);
      PERFORM pg_catalog.set_config('binro_test.s16_p_alpha_1', v_res ->> 'property_id', true);
      PERFORM pg_catalog.set_config('binro_test.s16_s_alpha', v_res ->> 'subscription_id', true);
    END
    $create_alpha$;
  $$,
  'Eligible active linked platform_admin with confirmed Indian phone creates PG Alpha via create_operator_managed_business'
);

-- 18: PG Alpha provisions dedicated business, property, business_properties link & trial subscription
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    SELECT
      b.status || '|' ||
      b.onboarding_status || '|' ||
      b.owner_user_id::text || '|' ||
      b.created_by_admin_id::text || '|' ||
      b.created_by_user_id::text || '|' ||
      p.owner_user_id::text || '|' ||
      p.status || '|' ||
      s.status || '|' ||
      s.is_complimentary_trial::text || '|' ||
      sp.code || '|' ||
      (pg_catalog.current_setting('binro_test.s16_alpha_res', true)::jsonb ->> 'plan_code')
    FROM public.businesses AS b
    JOIN public.business_properties AS bp ON bp.business_id = b.id
    JOIN public.properties AS p ON p.id = bp.property_id
    JOIN public.subscriptions AS s ON s.business_id = b.id
    JOIN public.subscription_plans AS sp ON sp.id = s.plan_id
    WHERE b.id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid
  ),
  'active|accepted|f6010000-0000-0000-0000-000000000001|f6000000-0000-0000-0000-000000000001|f6010000-0000-0000-0000-000000000001|f6010000-0000-0000-0000-000000000001|active|trial|true|trial_14d|trial_14d',
  'Operator-managed PG Alpha creates dedicated business, property, business_properties link, and 14-day trial subscription'
);

-- 19: Second PG creation (Beta) by the same operator allocates isolated business/property/subscription (no auto-link to Alpha)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

DO $create_beta$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.create_operator_managed_business(
    'Beta Managed Living',
    'Beta Koramangala PG',
    '77 Koramangala 4th Block',
    'Bengaluru',
    'Karnataka',
    '560034'
  );
  PERFORM pg_catalog.set_config('binro_test.s16_b_beta', v_res ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s16_p_beta_1', v_res ->> 'property_id', true);
  PERFORM pg_catalog.set_config('binro_test.s16_s_beta', v_res ->> 'subscription_id', true);
END
$create_beta$;

RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    (pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid <> pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid)::text || '|' ||
    (pg_catalog.current_setting('binro_test.s16_p_alpha_1', true)::uuid <> pg_catalog.current_setting('binro_test.s16_p_beta_1', true)::uuid)::text || '|' ||
    (pg_catalog.current_setting('binro_test.s16_s_alpha', true)::uuid <> pg_catalog.current_setting('binro_test.s16_s_beta', true)::uuid)::text || '|' ||
    (SELECT count(*)::int FROM public.business_properties WHERE business_id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid)::text || '|' ||
    (SELECT count(*)::int FROM public.business_properties WHERE business_id = pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid)::text
  ),
  'true|true|true|1|1',
  'Second operator-managed PG creation allocates isolated business, property, and subscription without linking to Alpha'
);

-- 20: Invalid Indian PIN code rejected on create_operator_managed_business (23514)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_operator_managed_business(
      'Bad Pin Biz', 'Bad Pin PG', '1 Street', 'Bengaluru', 'Karnataka', '000001'
    )$$,
  '23514',
  'postal_code must be a valid 6-digit Indian PIN code',
  'create_operator_managed_business rejects invalid 6-digit Indian PIN code'
);

-- 21: Operator creation writes PII-free operator_managed_business_created & subscription_created audit records
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    (
      SELECT count(*)::int
      FROM app_private.platform_audit_logs AS l
      WHERE l.business_id IN (
        pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
        pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid
      )
      AND l.action = 'operator_managed_business_created'
      AND l.actor_type = 'internal_admin'
      AND l.actor_admin_id = 'f6000000-0000-0000-0000-000000000001'
      AND l.actor_user_id = 'f6010000-0000-0000-0000-000000000001'
    )::text || '|' ||
    (
      SELECT count(*)::int
      FROM app_private.platform_audit_logs AS l
      WHERE l.business_id IN (
        pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
        pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid
      )
      AND l.action = 'subscription_created'
      AND l.actor_type = 'internal_admin'
    )::text || '|' ||
    (
      SELECT count(*)::int
      FROM app_private.platform_audit_logs AS l
      WHERE l.business_id IN (
        pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
        pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid
      )
      AND (
        COALESCE(l.new_state::text, '') ~ '9866600'
        OR COALESCE(l.metadata::text, '') ~ '9866600'
      )
    )::text
  ),
  '2|2|0',
  'Operator-managed PG creation records operator_managed_business_created and subscription_created audits without phone PII'
);

-- ----------------------------------------------------------------------------
-- Seed Multi-Property, Warden & Full Financial Fixtures on Business Alpha
-- ----------------------------------------------------------------------------

-- Add second property P_alpha_2 to Business Alpha via Stage 14A admin_add_property_to_business
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $seed_alpha_prop2$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.admin_add_property_to_business(
    'f6000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
    'Alpha Annex PG',
    '43 Indiranagar 100ft Rd',
    'Bengaluru',
    'Karnataka',
    '560038'
  );
  PERFORM pg_catalog.set_config('binro_test.s16_p_alpha_2', v_res ->> 'property_id', true);
END
$seed_alpha_prop2$;

-- Seed wardens & structure on P_alpha_1 + warden membership for recipient on P_alpha_2
RESET ROLE;
RESET "request.jwt.claims";

DO $seed_alpha_structure_and_wardens$
DECLARE
  v_op1 uuid := 'f6010000-0000-0000-0000-000000000001';
  v_target uuid := 'f6010000-0000-0000-0000-000000000009';
  v_warden uuid := 'f6010000-0000-0000-0000-000000000011';
  v_p1 uuid := pg_catalog.current_setting('binro_test.s16_p_alpha_1', true)::uuid;
  v_p2 uuid := pg_catalog.current_setting('binro_test.s16_p_alpha_2', true)::uuid;
  v_pm_target_1 uuid;
  v_pm_target_2 uuid;
  v_pm_warden uuid;
  v_bldg uuid;
  v_flr uuid;
  v_rm uuid;
  v_bed uuid;
BEGIN
  -- Target recipient pre-existing warden memberships across both properties (active on P1, invited on P2)
  INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
  VALUES (v_p1, v_target, 'warden', 'active', v_op1)
  RETURNING id INTO v_pm_target_1;

  INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
  VALUES (v_p2, v_target, 'warden', 'invited', v_op1)
  RETURNING id INTO v_pm_target_2;

  -- Unrelated active warden on P1
  INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
  VALUES (v_p1, v_warden, 'warden', 'active', v_op1)
  RETURNING id INTO v_pm_warden;

  -- Structure on P1
  INSERT INTO public.buildings (property_id, name, created_by)
  VALUES (v_p1, 'Alpha Tower', v_op1)
  RETURNING id INTO v_bldg;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, created_by)
  VALUES (v_p1, v_bldg, 'First', 1, v_op1)
  RETURNING id INTO v_flr;

  INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
  VALUES (v_p1, v_flr, '101', v_op1)
  RETURNING id INTO v_rm;

  INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
  VALUES (v_p1, v_rm, '101-A', v_op1)
  RETURNING id INTO v_bed;

  PERFORM pg_catalog.set_config('binro_test.s16_pm_target_1', v_pm_target_1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_pm_target_2', v_pm_target_2::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_pm_warden', v_pm_warden::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_alpha_bed', v_bed::text, true);
END
$seed_alpha_structure_and_wardens$;

-- Seed tenant, stay, agreement, billing period, payment, allocation & security deposit as Operator 1
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

DO $seed_alpha_financials$
DECLARE
  v_op1 uuid := 'f6010000-0000-0000-0000-000000000001';
  v_p1 uuid := pg_catalog.current_setting('binro_test.s16_p_alpha_1', true)::uuid;
  v_bed uuid := pg_catalog.current_setting('binro_test.s16_alpha_bed', true)::uuid;
  v_start_date date := pg_catalog.date_trunc('month', CURRENT_DATE - 40)::date;
  v_through_date date := (pg_catalog.date_trunc('month', CURRENT_DATE - 40) + interval '1 month')::date;
  v_tenant_id uuid;
  v_stay_id uuid;
  v_agmt_id uuid;
  v_bp_id uuid;
  v_pay_id uuid;
  v_alloc_id uuid;
  v_dep_id uuid;
BEGIN
  INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
  VALUES (v_p1, 'Resident Continuity S16', '+919866600199', 'active', v_op1)
  RETURNING id INTO v_tenant_id;

  INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, notes, created_by)
  VALUES (v_p1, v_tenant_id, v_bed, v_start_date, 'active', 'Pre-transfer resident', v_op1)
  RETURNING id INTO v_stay_id;

  v_agmt_id := public.create_rent_agreement(
    v_p1, v_stay_id, 'monthly', v_start_date, 850000, 5, NULL, 'AGR-S16-001', true
  );

  PERFORM public.generate_rent_billing_periods(v_agmt_id, v_through_date);

  SELECT rbp.id INTO v_bp_id
  FROM public.rent_billing_periods AS rbp
  WHERE rbp.agreement_id = v_agmt_id
    AND rbp.status = 'calculated'
  ORDER BY rbp.period_start ASC
  LIMIT 1;

  v_pay_id := public.record_rent_payment(
    v_stay_id,
    CURRENT_DATE - 5,
    850000,
    'upi',
    'UPI-S16-CONT',
    'Pre-transfer rent payment',
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('billing_period_id', v_bp_id, 'amount_paise', 850000)
    ),
    's16-continuity-pay-1'
  );

  SELECT pa.id INTO v_alloc_id
  FROM public.payment_allocations AS pa
  WHERE pa.payment_id = v_pay_id
    AND pa.status = 'active'
  LIMIT 1;

  v_dep_id := public.create_security_deposit(v_stay_id, 1700000, 'Pre-transfer deposit');

  PERFORM pg_catalog.set_config('binro_test.s16_tenant_id', v_tenant_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_stay_id', v_stay_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_agmt_id', v_agmt_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_bp_id', v_bp_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_pay_id', v_pay_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_alloc_id', v_alloc_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_dep_id', v_dep_id::text, true);
END
$seed_alpha_financials$;

-- ----------------------------------------------------------------------------
-- 4. Transfer Initiation & Cancellation (22..29)
-- ----------------------------------------------------------------------------

-- 22: Wrong operator (Operator 2, active platform_admin who does not own B_alpha) cannot initiate transfer
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.initiate_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
      '+919866600009',
      'Hijack Attempt'
    )$$,
  '42501',
  'Only the current business owner may initiate an ownership transfer',
  'Wrong operator cannot initiate ownership transfer for another operator business'
);

-- 23: Initiating transfer with self-owner phone rejected (23514)
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.initiate_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
      '+919866600001',
      'Self Transfer'
    )$$,
  '23514',
  'Target owner phone cannot match the current owner phone',
  'initiate_business_ownership_transfer rejects target phone matching current owner phone'
);

-- 24: Initiating transfer with invalid expiry days rejected (23514)
SELECT throws_ok(
  $$SELECT public.initiate_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
      '+919866600009',
      'Bad Expiry',
      0
    )$$,
  '23514',
  'expires_in_days must be between 1 and 90 days',
  'initiate_business_ownership_transfer rejects expires_in_days outside 1..90'
);

-- 25: Authorized Operator 1 initiates transfer T1 across both linked properties
DO $init_t1$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.initiate_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
    '98666 00009',
    'Aarav Target Owner',
    14
  );
  PERFORM pg_catalog.set_config('binro_test.s16_t1_res', v_res::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16_t1_id', v_res ->> 'transfer_id', true);
END
$init_t1$;

SELECT is(
  (
    (pg_catalog.current_setting('binro_test.s16_t1_res', true)::jsonb ->> 'status') || '|' ||
    (pg_catalog.current_setting('binro_test.s16_t1_res', true)::jsonb ->> 'target_owner_phone_e164') || '|' ||
    (pg_catalog.current_setting('binro_test.s16_t1_res', true)::jsonb ->> 'property_count') || '|' ||
    (pg_catalog.current_setting('binro_test.s16_t1_res', true)::jsonb ->> 'from_owner_user_id')
  ),
  'pending_acceptance|+919866600009|2|f6010000-0000-0000-0000-000000000001',
  'Authorized operator initiates transfer T1 normalizing Indian phone and covering all 2 linked properties'
);

-- 26: Duplicate live pending transfer on same business rejected (23514)
SELECT throws_ok(
  $$SELECT public.initiate_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
      '+919866600010',
      'Second Concurrent Target'
    )$$,
  '23514',
  'A pending ownership transfer already exists for this business',
  'Only one live pending_acceptance ownership transfer is allowed per business'
);

-- 27: Wrong operator cannot cancel T1 (42501)
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.cancel_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_t1_id', true)::uuid,
      'Unauthorized cancel'
    )$$,
  '42501',
  'Only the initiating current business owner may cancel this ownership transfer',
  'Wrong operator cannot cancel a pending ownership transfer'
);

-- 28: Initiating operator cancels T1 cleanly
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (res ->> 'status') || '|' ||
      (res ->> 'transfer_id')
    FROM (
      SELECT public.cancel_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16_t1_id', true)::uuid,
        'Phone typo correction'
      ) AS res
    ) AS q
  ),
  'cancelled|' || pg_catalog.current_setting('binro_test.s16_t1_id', true),
  'Initiating operator cancels pending transfer T1 cleanly'
);

-- 29: Cancelled transfer T1 cannot be accepted by target recipient (23514)
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000009","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.accept_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_t1_id', true)::uuid,
      'Aarav Target Owner'
    )$$,
  '23514',
  'Ownership transfer in status cancelled cannot be accepted',
  'Cancelled ownership transfer cannot be accepted by recipient'
);

-- ----------------------------------------------------------------------------
-- 5. Recipient Discovery, Acceptance, Atomicity & Continuity (30..40)
-- ----------------------------------------------------------------------------

-- Initiate fresh live transfer T2 on Business Alpha, and seed expired transfer T_exp on Business Beta
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

DO $init_t2$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.initiate_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
    '+919866600009',
    'Aarav Verified Owner',
    14
  );
  PERFORM pg_catalog.set_config('binro_test.s16_t2_id', v_res ->> 'transfer_id', true);
END
$init_t2$;

RESET ROLE;
RESET "request.jwt.claims";

DO $seed_expired_transfer$
DECLARE
  v_t_exp uuid;
BEGIN
  PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);

  INSERT INTO app_private.ownership_transfers (
    business_id,
    from_owner_user_id,
    target_owner_phone_e164,
    target_owner_name,
    status,
    initiated_by_admin_id,
    expires_at,
    created_at
  )
  VALUES (
    pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid,
    'f6010000-0000-0000-0000-000000000001',
    '+919866600009',
    'Expired Target',
    'pending_acceptance',
    'f6000000-0000-0000-0000-000000000001',
    pg_catalog.now() - interval '1 day',
    pg_catalog.now() - interval '15 days'
  )
  RETURNING id INTO v_t_exp;

  PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
  PERFORM pg_catalog.set_config('binro_test.s16_t_exp_id', v_t_exp::text, true);
END
$seed_expired_transfer$;

-- 30: Only live non-expired transfer T2 is visible to intended verified recipient (0009)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000009","role":"authenticated"}';

SELECT is(
  (
    SELECT
      count(*)::int || '|' ||
      COALESCE(max(transfer_id::text), '') || '|' ||
      COALESCE(max(property_count)::text, '') || '|' ||
      COALESCE(pg_catalog.array_length(max(property_names), 1)::text, '')
    FROM public.get_my_pending_ownership_transfers()
  ),
  '1|' || pg_catalog.current_setting('binro_test.s16_t2_id', true) || '|2|2',
  'get_my_pending_ownership_transfers returns only live pending transfer T2 for the matching verified phone'
);

-- 31: Other users (initiating operator, unrelated user, unconfirmed-phone user) discover 0 transfers
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT pg_catalog.set_config(
  'binro_test.s16_disc_op1',
  (SELECT count(*)::int::text FROM public.get_my_pending_ownership_transfers()),
  true
);

SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000010","role":"authenticated"}';
SELECT pg_catalog.set_config(
  'binro_test.s16_disc_other',
  (SELECT count(*)::int::text FROM public.get_my_pending_ownership_transfers()),
  true
);

SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT pg_catalog.set_config(
  'binro_test.s16_disc_unconf',
  (SELECT count(*)::int::text FROM public.get_my_pending_ownership_transfers()),
  true
);

SELECT is(
  pg_catalog.current_setting('binro_test.s16_disc_op1', true) || '|' ||
  pg_catalog.current_setting('binro_test.s16_disc_other', true) || '|' ||
  pg_catalog.current_setting('binro_test.s16_disc_unconf', true),
  '0|0|0',
  'Non-recipient users (initiating operator, unrelated user, unconfirmed phone) discover zero pending transfers'
);

-- 32: Wrong user (0010) cannot accept T2 even with matching transfer_id (42501)
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000010","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.accept_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_t2_id', true)::uuid,
      'Impostor Owner'
    )$$,
  '42501',
  'Verified phone number does not match this ownership transfer',
  'Different verified user cannot accept another recipient ownership transfer'
);

-- 33: Target recipient (0009) cannot accept expired transfer T_exp (23514)
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000009","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.accept_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_t_exp_id', true)::uuid,
      'Aarav Verified Owner'
    )$$,
  '23514',
  'Ownership transfer has expired',
  'Expired ownership transfer cannot be accepted'
);

-- 34: Target recipient (0009) accepts T2 atomically (revoking both pre-existing warden rows)
DO $accept_t2$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.accept_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16_t2_id', true)::uuid,
    'Aarav Accepted Owner'
  );
  PERFORM pg_catalog.set_config('binro_test.s16_accept_res', v_res::text, true);
END
$accept_t2$;

SELECT is(
  (
    (pg_catalog.current_setting('binro_test.s16_accept_res', true)::jsonb ->> 'status') || '|' ||
    (pg_catalog.current_setting('binro_test.s16_accept_res', true)::jsonb ->> 'previous_owner_user_id') || '|' ||
    (pg_catalog.current_setting('binro_test.s16_accept_res', true)::jsonb ->> 'owner_user_id') || '|' ||
    (pg_catalog.current_setting('binro_test.s16_accept_res', true)::jsonb ->> 'revoked_warden_membership_count')
  ),
  'accepted|f6010000-0000-0000-0000-000000000001|f6010000-0000-0000-0000-000000000009|2',
  'Intended phone-verified recipient accepts transfer T2 and revokes 2 prior warden memberships'
);

-- 35: Re-accepting already completed transfer T2 fails (23514)
SELECT throws_ok(
  $$SELECT public.accept_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16_t2_id', true)::uuid,
      'Aarav Replay'
    )$$,
  '23514',
  'Ownership transfer in status accepted cannot be accepted',
  'Completed ownership transfer cannot be accepted a second time'
);

-- 36: Atomic DB state: business & all linked properties moved to 0009, subscription retained, context cleaned, old owner NOT added as warden
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    (
      SELECT b.owner_user_id::text || '|' || b.onboarding_status
      FROM public.businesses AS b
      WHERE b.id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid
    ) || '|' ||
    (
      SELECT count(*)::int
      FROM public.properties AS p
      JOIN public.business_properties AS bp ON bp.property_id = p.id
      WHERE bp.business_id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid
        AND p.owner_user_id = 'f6010000-0000-0000-0000-000000000009'
    )::text || '|' ||
    (
      SELECT s.status || '|' || (s.id = pg_catalog.current_setting('binro_test.s16_s_alpha', true)::uuid)::text
      FROM public.subscriptions AS s
      WHERE s.business_id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid
    ) || '|' ||
    (
      SELECT count(*)::int FROM app_private.ownership_transfer_contexts
    )::text || '|' ||
    (
      SELECT count(*)::int
      FROM public.property_members AS pm
      JOIN public.business_properties AS bp ON bp.property_id = pm.property_id
      WHERE bp.business_id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid
        AND pm.user_id = 'f6010000-0000-0000-0000-000000000001'
    )::text
  ),
  'f6010000-0000-0000-0000-000000000009|accepted|2|trial|true|0|0',
  'Ownership transfer updates business & both properties atomically, retains subscription, clears context, and never adds old owner as warden'
);

-- 37: Recipient prior warden memberships revoked with audit entries while unrelated active warden remains active
SELECT is(
  (
    (
      SELECT count(*)::int
      FROM public.property_members AS pm
      WHERE pm.id IN (
        pg_catalog.current_setting('binro_test.s16_pm_target_1', true)::uuid,
        pg_catalog.current_setting('binro_test.s16_pm_target_2', true)::uuid
      )
      AND pm.status = 'revoked'
    )::text || '|' ||
    (
      SELECT count(*)::int
      FROM app_private.property_member_audit_logs AS pmal
      WHERE pmal.property_member_id IN (
        pg_catalog.current_setting('binro_test.s16_pm_target_1', true)::uuid,
        pg_catalog.current_setting('binro_test.s16_pm_target_2', true)::uuid
      )
      AND pmal.action = 'revoked'
      AND pmal.new_status = 'revoked'
      AND pmal.metadata ->> 'source' = 'ownership_transfer_acceptance'
    )::text || '|' ||
    (
      SELECT pm.status
      FROM public.property_members AS pm
      WHERE pm.id = pg_catalog.current_setting('binro_test.s16_pm_warden', true)::uuid
    )
  ),
  '2|2|active',
  'Recipient prior warden memberships are revoked with ownership_transfer_acceptance audits while unrelated warden stays active'
);

-- 38: Pre-existing tenant, stay, rent agreement, billing period, payment, allocation & security deposit remain intact
SELECT is(
  (
    (SELECT t.status FROM public.tenants AS t WHERE t.id = pg_catalog.current_setting('binro_test.s16_tenant_id', true)::uuid) || '|' ||
    (SELECT ts.status FROM public.tenant_stays AS ts WHERE ts.id = pg_catalog.current_setting('binro_test.s16_stay_id', true)::uuid) || '|' ||
    (SELECT ra.status FROM public.rent_agreements AS ra WHERE ra.id = pg_catalog.current_setting('binro_test.s16_agmt_id', true)::uuid) || '|' ||
    (SELECT rbp.status FROM public.rent_billing_periods AS rbp WHERE rbp.id = pg_catalog.current_setting('binro_test.s16_bp_id', true)::uuid) || '|' ||
    (SELECT p.status FROM public.payments AS p WHERE p.id = pg_catalog.current_setting('binro_test.s16_pay_id', true)::uuid) || '|' ||
    (SELECT pa.status FROM public.payment_allocations AS pa WHERE pa.id = pg_catalog.current_setting('binro_test.s16_alloc_id', true)::uuid) || '|' ||
    (SELECT sd.status FROM public.security_deposits AS sd WHERE sd.id = pg_catalog.current_setting('binro_test.s16_dep_id', true)::uuid)
  ),
  'active|active|active|calculated|posted|active|open',
  'Tenant, stay, rent agreement, billing period, payment, allocation, and security deposit remain intact across transfer'
);

-- 39: Old owner loses RLS visibility on Business Alpha & properties while new owner gains visibility and profile update access
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT pg_catalog.set_config(
  'binro_test.s16_old_biz_cnt',
  (
    SELECT count(*)::int::text
    FROM public.businesses AS b
    WHERE b.id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid
  ),
  true
);

SELECT pg_catalog.set_config(
  'binro_test.s16_old_prop_cnt',
  (
    SELECT count(*)::int::text
    FROM public.properties AS p
    WHERE p.id IN (
      pg_catalog.current_setting('binro_test.s16_p_alpha_1', true)::uuid,
      pg_catalog.current_setting('binro_test.s16_p_alpha_2', true)::uuid
    )
  ),
  true
);

SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000009","role":"authenticated"}';

SELECT pg_catalog.set_config(
  'binro_test.s16_new_prop_cnt',
  (
    SELECT count(*)::int::text
    FROM public.properties AS p
    WHERE p.id IN (
      pg_catalog.current_setting('binro_test.s16_p_alpha_1', true)::uuid,
      pg_catalog.current_setting('binro_test.s16_p_alpha_2', true)::uuid
    )
  ),
  true
);

SELECT pg_catalog.set_config(
  'binro_test.s16_new_biz_name',
  (
    public.update_my_business_profile(
      pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
      'Alpha Transferred Living'
    ) ->> 'name'
  ),
  true
);

SELECT is(
  pg_catalog.current_setting('binro_test.s16_old_biz_cnt', true) || '|' ||
  pg_catalog.current_setting('binro_test.s16_old_prop_cnt', true) || '|' ||
  pg_catalog.current_setting('binro_test.s16_new_prop_cnt', true) || '|' ||
  pg_catalog.current_setting('binro_test.s16_new_biz_name', true),
  '0|0|2|Alpha Transferred Living',
  'Old owner loses RLS visibility on transferred business/properties while new owner gains access and can update profile'
);

-- 40: Old owner is denied owner RPC access on transferred business (42501)
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.update_my_business_profile(
      pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
      'Old Owner Reclaim Attempt'
    )$$,
  '42501',
  NULL,
  'Old owner loses update_my_business_profile authority after transfer acceptance'
);

-- ----------------------------------------------------------------------------
-- 6. Direct-Write Protections, Stage 14A Compatibility & PII-Free Audits (41..45)
-- ----------------------------------------------------------------------------

RESET ROLE;
RESET "request.jwt.claims";

-- 41: Direct business owner_user_id reassignment rejected even with forged GUCs (no ownership_transfer_contexts proof)
SELECT throws_ok(
  $$
    DO $forged_biz_owner$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);

      UPDATE public.businesses
      SET owner_user_id = 'f6010000-0000-0000-0000-000000000010'
      WHERE id = pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid;
    END
    $forged_biz_owner$;
  $$,
  '42501',
  'Business owner_user_id may only change through accept_business_ownership_transfer()',
  'Direct business owner_user_id reassignment is blocked even with forged GUCs when transfer context proof is absent'
);

-- 42: Direct property owner_user_id reassignment rejected even with forged GUC (no ownership_transfer_contexts proof)
SELECT throws_ok(
  $$
    DO $forged_prop_owner$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);

      UPDATE public.properties
      SET owner_user_id = 'f6010000-0000-0000-0000-000000000010'
      WHERE id = pg_catalog.current_setting('binro_test.s16_p_alpha_1', true)::uuid;
    END
    $forged_prop_owner$;
  $$,
  '42501',
  'Property owner_user_id may only change through accept_business_ownership_transfer()',
  'Direct property owner_user_id reassignment is blocked even with forged GUC when transfer context proof is absent'
);

-- 43: Direct write into app_private.ownership_transfer_contexts without approved transfer RPC is blocked
SELECT throws_ok(
  $$
    INSERT INTO app_private.ownership_transfer_contexts (
      transaction_xid, backend_pid, business_id, transfer_id, from_owner_user_id, to_owner_user_id
    )
    VALUES (
      pg_catalog.pg_current_xact_id(),
      pg_catalog.pg_backend_pid(),
      pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
      pg_catalog.current_setting('binro_test.s16_t2_id', true)::uuid,
      'f6010000-0000-0000-0000-000000000009',
      'f6010000-0000-0000-0000-000000000010'
    )
  $$,
  '42501',
  'Ownership transfer context requires an approved transfer RPC',
  'Direct insertion into app_private.ownership_transfer_contexts is blocked outside approved transfer RPCs'
);

-- 44: Stage 14A pending-owner creation + OTP claim still succeeds cleanly alongside Stage 16 guards
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s14a_compat_seed$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.admin_create_business_with_owner(
    'f6000000-0000-0000-0000-000000000001',
    'Stage 14A Compat Group',
    'Stage 14A Compat PG',
    '55 Residency Rd',
    'Bengaluru',
    'Karnataka',
    '560025',
    '+919866600012',
    'Pending Claim Owner S16'
  );
  PERFORM pg_catalog.set_config('binro_test.s16_s14_reg_id', v_res ->> 'registration_id', true);
  PERFORM pg_catalog.set_config('binro_test.s16_s14_biz_id', v_res ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s16_s14_prop_id', v_res ->> 'property_id', true);
END
$s14a_compat_seed$;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f6010000-0000-0000-0000-000000000012","role":"authenticated"}';

DO $s14a_compat_claim$
DECLARE
  v_claim jsonb;
BEGIN
  v_claim := public.claim_pending_owner_business(
    pg_catalog.current_setting('binro_test.s16_s14_reg_id', true)::uuid,
    'Pending Claim Owner S16'
  );
  PERFORM pg_catalog.set_config('binro_test.s16_s14_claim_status', v_claim ->> 'status', true);
END
$s14a_compat_claim$;

RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    pg_catalog.current_setting('binro_test.s16_s14_claim_status', true) || '|' ||
    (SELECT b.owner_user_id::text FROM public.businesses AS b WHERE b.id = pg_catalog.current_setting('binro_test.s16_s14_biz_id', true)::uuid) || '|' ||
    (SELECT p.owner_user_id::text FROM public.properties AS p WHERE p.id = pg_catalog.current_setting('binro_test.s16_s14_prop_id', true)::uuid)
  ),
  'accepted|f6010000-0000-0000-0000-000000000012|f6010000-0000-0000-0000-000000000012',
  'Stage 14A claim_pending_owner_business remains functional with Stage 16 owner-transfer guards active'
);

-- 45: All Stage 16 audit entries contain expected actions and zero phone or secret PII
SELECT is(
  (
    (
      SELECT count(DISTINCT l.action)::int
      FROM app_private.platform_audit_logs AS l
      WHERE l.business_id IN (
        pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
        pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid
      )
      AND l.action IN (
        'operator_managed_business_created',
        'ownership_transfer_initiated',
        'ownership_transfer_cancelled',
        'ownership_transferred'
      )
    )::text || '|' ||
    (
      SELECT count(*)::int
      FROM app_private.platform_audit_logs AS l
      WHERE l.business_id IN (
        pg_catalog.current_setting('binro_test.s16_b_alpha', true)::uuid,
        pg_catalog.current_setting('binro_test.s16_b_beta', true)::uuid
      )
      AND (
        COALESCE(l.previous_state::text, '') ~ '9866600|98666 00009|target_owner_phone'
        OR COALESCE(l.new_state::text, '') ~ '9866600|98666 00009|target_owner_phone'
        OR COALESCE(l.reason, '') ~ '9866600|98666 00009|target_owner_phone'
        OR COALESCE(l.metadata::text, '') ~ '9866600|98666 00009|target_owner_phone'
      )
    )::text
  ),
  '4|0',
  'All 4 Stage 16 audit action types are recorded in platform_audit_logs without any phone or sensitive PII'
);

SELECT * FROM finish();

ROLLBACK;
