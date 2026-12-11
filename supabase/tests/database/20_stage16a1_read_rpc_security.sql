-- ============================================================================
-- BinRo PG — Stage 16A.1 pgTAP Tests:
-- Narrow Read-Only RPCs (`get_my_operator_status` &
-- `get_my_business_ownership_transfer`)
-- ============================================================================
-- Covers:
--   1..3    Function metadata (SECURITY DEFINER, STABLE, postgres owner,
--           empty search_path), aclexplode() PUBLIC + role ACLs, Stage 13C
--           role isolation, and existing Stage 16A / Suite 10 invariants
--   4..14   get_my_operator_status(): anon/service_role/unauthenticated
--           rejections, false for ordinary owner, forged metadata,
--           support_admin, suspended/revoked/unconfirmed/non-Indian
--           platform_admin, true for eligible active operator with minimal
--           zero-PII output
--  15..21   get_my_business_ownership_transfer(): anon/unauthenticated/null-id
--           rejections, missing business & unrelated owner/operator/warden
--           rejections without leaking existence
--  22..31   Full Stage 16A recovery & status fidelity: missing transfer,
--           operator-managed pending recovery + cancel using recovered
--           transfer_id, cancelled status, ordinary owner pending recovery,
--           clock-expired pending transfer (never actionable pending),
--           pre-accept recipient block, post-accept former-owner revocation &
--           new-owner accepted status + subsequent outgoing transfer recovery
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(31);

-- ----------------------------------------------------------------------------
-- 1. Metadata, ACLs, Role Isolation & Stage 16A / Suite 10 Invariants (1..3)
-- ----------------------------------------------------------------------------

-- 1: Both Stage 16A.1 RPCs are SECURITY DEFINER, STABLE, postgres-owned, empty search_path, and authenticated-only EXECUTE
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid = ANY (
      ARRAY[
        'public.get_my_operator_status()'::regprocedure,
        'public.get_my_business_ownership_transfer(uuid)'::regprocedure
      ]::oid[]
    )
    AND p.prosecdef = true
    AND p.provolatile = 's'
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
    AND NOT pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
    AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  2,
  'Both Stage 16A.1 RPCs are STABLE SECURITY DEFINER owned by postgres with empty search_path and authenticated-only EXECUTE'
);

-- 2: Stage 13C execution roles hold zero EXECUTE on Stage 16A.1 RPCs
SELECT is(
  (
    pg_catalog.has_function_privilege('binro_agreement_writer', 'public.get_my_operator_status()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'public.get_my_operator_status()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_agreement_writer', 'public.get_my_business_ownership_transfer(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'public.get_my_business_ownership_transfer(uuid)', 'EXECUTE')
  ),
  false,
  'Stage 13C execution roles hold zero EXECUTE privileges on Stage 16A.1 RPCs'
);

-- 3: Existing Stage 16A private tables, operator helper, and Suite 10 invariants remain intact
SELECT is(
  (
    NOT EXISTS (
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
    AND NOT pg_catalog.has_table_privilege('anon', 'app_private.ownership_transfers', 'SELECT')
    AND NOT pg_catalog.has_table_privilege('authenticated', 'app_private.ownership_transfers', 'SELECT')
    AND NOT pg_catalog.has_table_privilege('service_role', 'app_private.ownership_transfers', 'SELECT')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
    AND (
      SELECT count(*)::int
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND (c.relname ILIKE '%invitation%' OR c.relname ILIKE '%invite%')
    ) = 0
    AND (
      SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
    ) = 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation'
  ),
  true,
  'Stage 16A private table isolation, operator helper protection, and Suite 10 invariants remain intact'
);

-- ----------------------------------------------------------------------------
-- Seed Isolated Stage 16A.1 Fixtures (e601* / e600* UUIDs & +9198777* phones)
-- ----------------------------------------------------------------------------
-- Auth users:
--   e601...-0001 : Operator 1 (active platform_admin, confirmed +919877700001)
--   e601...-0002 : Operator 2 (active platform_admin, confirmed +919877700002)
--   e601...-0003 : Support Admin (active support_admin, confirmed +919877700003)
--   e601...-0004 : Suspended platform_admin (confirmed +919877700004)
--   e601...-0005 : Revoked platform_admin (confirmed +919877700005)
--   e601...-0006 : Forged-metadata non-admin (confirmed +919877700006)
--   e601...-0007 : Active platform_admin with UNCONFIRMED phone (+919877700007)
--   e601...-0008 : Active platform_admin with non-Indian phone (+14155550198)
--   e601...-0009 : Target recipient owner (confirmed +919877700009)
--   e601...-0010 : Next target owner (confirmed +919877700010)
--   e601...-0011 : Active warden on operator-managed business (confirmed +919877700011)
--   e601...-0013 : Ordinary PG owner (non-admin, confirmed +919877700013)

INSERT INTO auth.users (
  id, aud, role, email, phone, phone_confirmed_at,
  raw_user_meta_data, raw_app_meta_data, created_at, updated_at
)
VALUES
  ('e6010000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 's16a1.op1@example.test', '+919877700001', now(), '{"full_name":"Operator One 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 's16a1.op2@example.test', '+919877700002', now(), '{"full_name":"Operator Two 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 's16a1.support@example.test', '+919877700003', now(), '{"full_name":"Support Admin 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 's16a1.susp@example.test', '+919877700004', now(), '{"full_name":"Suspended Admin 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 's16a1.revoked@example.test', '+919877700005', now(), '{"full_name":"Revoked Admin 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 's16a1.forged@example.test', '+919877700006', now(), '{"role":"platform_admin","is_admin":true}'::jsonb, '{"role":"platform_admin","is_admin":true}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 's16a1.unconf@example.test', '+919877700007', NULL, '{"full_name":"Unconfirmed Operator 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000008', 'authenticated', 'authenticated', 's16a1.nonin@example.test', '+14155550198', now(), '{"full_name":"Foreign Phone Operator 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000009', 'authenticated', 'authenticated', 's16a1.target@example.test', '+919877700009', now(), '{"full_name":"Target Owner 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000010', 'authenticated', 'authenticated', 's16a1.next@example.test', '+919877700010', now(), '{"full_name":"Next Owner 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000011', 'authenticated', 'authenticated', 's16a1.warden@example.test', '+919877700011', now(), '{"full_name":"Warden 16A1"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e6010000-0000-0000-0000-000000000013', 'authenticated', 'authenticated', 's16a1.owner@example.test', '+919877700013', now(), '{"full_name":"Ordinary Owner 16A1"}'::jsonb, '{}'::jsonb, now(), now());

INSERT INTO app_private.internal_admins (id, auth_user_id, admin_identifier, display_name, role, status)
VALUES
  ('e6000000-0000-0000-0000-000000000001', 'e6010000-0000-0000-0000-000000000001', 's16a1-op1', 'Stage 16A1 Operator 1', 'platform_admin', 'active'),
  ('e6000000-0000-0000-0000-000000000002', 'e6010000-0000-0000-0000-000000000002', 's16a1-op2', 'Stage 16A1 Operator 2', 'platform_admin', 'active'),
  ('e6000000-0000-0000-0000-000000000003', 'e6010000-0000-0000-0000-000000000003', 's16a1-support', 'Stage 16A1 Support Admin', 'support_admin', 'active'),
  ('e6000000-0000-0000-0000-000000000004', 'e6010000-0000-0000-0000-000000000004', 's16a1-susp', 'Stage 16A1 Suspended Admin', 'platform_admin', 'suspended'),
  ('e6000000-0000-0000-0000-000000000005', 'e6010000-0000-0000-0000-000000000005', 's16a1-revoked', 'Stage 16A1 Revoked Admin', 'platform_admin', 'revoked'),
  ('e6000000-0000-0000-0000-000000000007', 'e6010000-0000-0000-0000-000000000007', 's16a1-unconf', 'Stage 16A1 Unconfirmed Admin', 'platform_admin', 'active'),
  ('e6000000-0000-0000-0000-000000000008', 'e6010000-0000-0000-0000-000000000008', 's16a1-nonin', 'Stage 16A1 Foreign Phone Admin', 'platform_admin', 'active');

-- Seed an ordinary PG owned by e601...-0013 (ensure_property_business_link auto-creates its business)
DO $seed_ordinary_pg$
DECLARE
  v_prop_id uuid;
  v_biz_id uuid;
BEGIN
  INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code, status)
  VALUES ('e6010000-0000-0000-0000-000000000013', 'Ordinary 16A1 Hostel', '14 Church St', 'Bengaluru', 'Karnataka', '560001', 'active')
  RETURNING id INTO v_prop_id;

  SELECT bp.business_id
  INTO v_biz_id
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_prop_id;

  PERFORM pg_catalog.set_config('binro_test.s16a1_ord_prop', v_prop_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s16a1_ord_biz', v_biz_id::text, true);
END
$seed_ordinary_pg$;

-- ----------------------------------------------------------------------------
-- 2. Operator Eligibility Read RPC Tests (4..14)
-- ----------------------------------------------------------------------------

-- 4: anon caller rejected
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';

SELECT throws_ok(
  $$SELECT public.get_my_operator_status()$$,
  '42501',
  NULL,
  'anon role is rejected on get_my_operator_status (42501)'
);

-- 5: service_role rejected (EXECUTE revoked from service_role)
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT throws_ok(
  $$SELECT public.get_my_operator_status()$$,
  '42501',
  NULL,
  'service_role is rejected on get_my_operator_status (42501)'
);

-- 6: authenticated caller with NULL auth.uid() rejected
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_operator_status()$$,
  '42501',
  'Authentication required',
  'Authenticated caller without auth.uid() is rejected on get_my_operator_status'
);

-- 7: Ordinary PG owner eligibility is false
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000013","role":"authenticated"}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Ordinary PG owner receives is_operator = false from get_my_operator_status'
);

-- 8: Non-admin with forged user_metadata / app_metadata receives is_operator = false
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000006","role":"authenticated","user_metadata":{"role":"platform_admin","is_admin":true},"app_metadata":{"role":"platform_admin"}}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Forged metadata non-admin receives is_operator = false from get_my_operator_status'
);

-- 9: Active support_admin receives is_operator = false
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Active support_admin receives is_operator = false from get_my_operator_status'
);

-- 10: Suspended platform_admin receives is_operator = false
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Suspended platform_admin receives is_operator = false from get_my_operator_status'
);

-- 11: Revoked platform_admin receives is_operator = false
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000005","role":"authenticated"}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Revoked platform_admin receives is_operator = false from get_my_operator_status'
);

-- 12: Active platform_admin with unconfirmed phone receives is_operator = false
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Active platform_admin with unconfirmed phone receives is_operator = false'
);

-- 13: Active platform_admin with non-Indian phone receives is_operator = false
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000008","role":"authenticated"}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Active platform_admin with non-Indian phone receives is_operator = false'
);

-- 14: Active linked platform_admin with confirmed Indian phone receives is_operator = true without exposing admin record fields
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": true}'::jsonb,
  'Active linked platform_admin with confirmed Indian phone receives exact {"is_operator": true} payload with zero internal admin PII'
);

-- ----------------------------------------------------------------------------
-- Seed Operator-Managed Business Alpha (2 properties) & Business Beta (expired transfer)
-- ----------------------------------------------------------------------------

DO $seed_op_businesses$
DECLARE
  v_res_a jsonb;
  v_res_b jsonb;
BEGIN
  v_res_a := public.create_operator_managed_business(
    'Stage 16A1 Alpha Living',
    'Alpha Prime PG',
    '100 HSR Sector 2',
    'Bengaluru',
    'Karnataka',
    '560102'
  );
  PERFORM pg_catalog.set_config('binro_test.s16a1_biz_alpha', v_res_a ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s16a1_prop_alpha_1', v_res_a ->> 'property_id', true);

  v_res_b := public.create_operator_managed_business(
    'Stage 16A1 Beta Living',
    'Beta HSR PG',
    '202 HSR Sector 3',
    'Bengaluru',
    'Karnataka',
    '560102'
  );
  PERFORM pg_catalog.set_config('binro_test.s16a1_biz_beta', v_res_b ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s16a1_prop_beta_1', v_res_b ->> 'property_id', true);
END
$seed_op_businesses$;

-- Add second property & active warden on Alpha; initiate T1 on Alpha; seed expired pending transfer on Beta
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $seed_alpha_prop2$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.admin_add_property_to_business(
    'e6000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid,
    'Alpha Annex PG',
    '101 HSR Sector 2',
    'Bengaluru',
    'Karnataka',
    '560102'
  );
  PERFORM pg_catalog.set_config('binro_test.s16a1_prop_alpha_2', v_res ->> 'property_id', true);
END
$seed_alpha_prop2$;

RESET ROLE;
RESET "request.jwt.claims";

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES (
  pg_catalog.current_setting('binro_test.s16a1_prop_alpha_1', true)::uuid,
  'e6010000-0000-0000-0000-000000000011',
  'warden',
  'active',
  'e6010000-0000-0000-0000-000000000001'
);

-- Seed expired pending_acceptance transfer on Business Beta (expires_at in the past)
DO $seed_beta_expired$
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
    pg_catalog.current_setting('binro_test.s16a1_biz_beta', true)::uuid,
    'e6010000-0000-0000-0000-000000000001',
    '+919877700009',
    'Expired Target',
    'pending_acceptance',
    'e6000000-0000-0000-0000-000000000001',
    pg_catalog.now() - interval '2 hours',
    pg_catalog.now() - interval '15 days'
  )
  RETURNING id INTO v_t_exp;

  PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
  PERFORM pg_catalog.set_config('binro_test.s16a1_t_beta_exp', v_t_exp::text, true);
END
$seed_beta_expired$;

-- Operator 1 initiates outgoing transfer T1 on Alpha
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000001","role":"authenticated"}';

DO $init_alpha_t1$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.initiate_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid,
    '+919877700009',
    'Target Owner 16A1',
    14
  );
  PERFORM pg_catalog.set_config('binro_test.s16a1_t1_id', v_res ->> 'transfer_id', true);
END
$init_alpha_t1$;

-- ----------------------------------------------------------------------------
-- 3. Outgoing Transfer Recovery Authorization & Edge Cases (15..21)
-- ----------------------------------------------------------------------------

-- 15: anon caller rejected
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
    )$$,
  '42501',
  NULL,
  'anon role is rejected on get_my_business_ownership_transfer (42501)'
);

-- 16: authenticated caller without auth.uid() rejected
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
    )$$,
  '42501',
  'Authentication required',
  'Authenticated caller without auth.uid() is rejected on get_my_business_ownership_transfer'
);

-- 17: NULL p_business_id rejected (23514)
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(NULL)$$,
  '23514',
  'business_id is required',
  'NULL business_id is rejected on get_my_business_ownership_transfer'
);

-- 18: Missing business UUID returns 42501 without leaking existence
SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer('00000000-0000-0000-0000-000000009999'::uuid)$$,
  '42501',
  'Only the current business owner may view ownership transfer details',
  'Missing business UUID is rejected with same authorization error without leaking existence'
);

-- 19: Unrelated owner (0013) cannot retrieve Alpha transfer
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000013","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
    )$$,
  '42501',
  'Only the current business owner may view ownership transfer details',
  'Unrelated ordinary owner cannot retrieve transfer details for another business'
);

-- 20: Unrelated active platform_admin (Operator 2) cannot retrieve Operator 1's managed business transfer
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
    )$$,
  '42501',
  'Only the current business owner may view ownership transfer details',
  'Unrelated active platform_admin cannot retrieve another operator business transfer'
);

-- 21: Active warden on Business Alpha (0011) cannot retrieve transfer info
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000011","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
    )$$,
  '42501',
  'Only the current business owner may view ownership transfer details',
  'Active warden on business cannot retrieve outgoing ownership transfer info'
);

-- ----------------------------------------------------------------------------
-- 4. Recovery & Lifecycle Representation (22..31)
-- ----------------------------------------------------------------------------

-- 22: Authorized owner with NO transfers yet returns safe non-transfer summary (has_transfer = false)
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000013","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (res ->> 'has_transfer') || '|' ||
      (res ->> 'business_id') || '|' ||
      COALESCE(res ->> 'transfer_id', 'NULL') || '|' ||
      COALESCE(res ->> 'status', 'NULL') || '|' ||
      (res ->> 'is_actionable_pending') || '|' ||
      (res ->> 'is_expired') || '|' ||
      (res ->> 'can_cancel')
    FROM (
      SELECT public.get_my_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16a1_ord_biz', true)::uuid
      ) AS res
    ) AS q
  ),
  'false|' || pg_catalog.current_setting('binro_test.s16a1_ord_biz', true) || '|NULL|NULL|false|false|false',
  'Authorized business without any transfer returns has_transfer = false with null transfer fields'
);

-- 23: Authorized operator recovers pending outgoing transfer T1 on Alpha with zero leaked internal IDs
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (res ->> 'has_transfer') || '|' ||
      (res ->> 'transfer_id') || '|' ||
      (res ->> 'status') || '|' ||
      (res ->> 'is_actionable_pending') || '|' ||
      (res ->> 'is_expired') || '|' ||
      (res ->> 'can_cancel') || '|' ||
      (res ->> 'property_count') || '|' ||
      (res ->> 'target_owner_phone_e164') || '|' ||
      (res ->> 'target_owner_name') || '|' ||
      ((res ->> 'created_at') IS NOT NULL)::text || '|' ||
      ((res ->> 'expires_at') IS NOT NULL)::text || '|' ||
      ((res ? 'initiated_by_admin_id') OR (res ? 'from_owner_user_id') OR (res ? 'accepted_by_user_id') OR (res ? 'cancelled_by_user_id'))::text
    FROM (
      SELECT public.get_my_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
      ) AS res
    ) AS q
  ),
  'true|' || pg_catalog.current_setting('binro_test.s16a1_t1_id', true) || '|pending_acceptance|true|false|true|2|+919877700009|Target Owner 16A1|true|true|false',
  'Authorized operator recovers pending outgoing transfer T1 for Alpha without leaking internal admin or user IDs'
);

-- 24: Recovered transfer_id from get_my_business_ownership_transfer enables cancellation across restarts/devices
SELECT is(
  (
    SELECT
      (cancel_res ->> 'status') || '|' ||
      (cancel_res ->> 'transfer_id')
    FROM (
      SELECT public.cancel_business_ownership_transfer(
        (
          public.get_my_business_ownership_transfer(
            pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
          ) ->> 'transfer_id'
        )::uuid,
        'Recovered after restart'
      ) AS cancel_res
    ) AS q
  ),
  'cancelled|' || pg_catalog.current_setting('binro_test.s16a1_t1_id', true),
  'Operator can cancel outgoing transfer using transfer_id recovered via get_my_business_ownership_transfer'
);

-- 25: Cancelled transfer is accurately represented (status = cancelled, non-actionable, cancelled_at & reason present)
SELECT is(
  (
    SELECT
      (res ->> 'has_transfer') || '|' ||
      (res ->> 'transfer_id') || '|' ||
      (res ->> 'status') || '|' ||
      (res ->> 'is_actionable_pending') || '|' ||
      (res ->> 'is_expired') || '|' ||
      (res ->> 'can_cancel') || '|' ||
      COALESCE(res ->> 'reason', '') || '|' ||
      ((res ->> 'cancelled_at') IS NOT NULL)::text
    FROM (
      SELECT public.get_my_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
      ) AS res
    ) AS q
  ),
  'true|' || pg_catalog.current_setting('binro_test.s16a1_t1_id', true) || '|cancelled|false|false|false|Recovered after restart|true',
  'Cancelled transfer is represented with status = cancelled, can_cancel = false, cancelled_at, and reason'
);

-- 26: Ordinary business owner (0013) initiates and recovers their own outgoing pending transfer
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000013","role":"authenticated"}';

DO $ord_owner_transfer$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.initiate_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16a1_ord_biz', true)::uuid,
    '98777 00010',
    'Next Owner 16A1',
    7
  );
  PERFORM pg_catalog.set_config('binro_test.s16a1_t_ord', v_res ->> 'transfer_id', true);
END
$ord_owner_transfer$;

SELECT is(
  (
    SELECT
      (res ->> 'has_transfer') || '|' ||
      (res ->> 'transfer_id') || '|' ||
      (res ->> 'status') || '|' ||
      (res ->> 'is_actionable_pending') || '|' ||
      (res ->> 'can_cancel') || '|' ||
      (res ->> 'target_owner_phone_e164')
    FROM (
      SELECT public.get_my_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16a1_ord_biz', true)::uuid
      ) AS res
    ) AS q
  ),
  'true|' || pg_catalog.current_setting('binro_test.s16a1_t_ord', true) || '|pending_acceptance|true|true|+919877700010',
  'Ordinary business owner initiates and recovers pending outgoing transfer via get_my_business_ownership_transfer'
);

-- 27: Clock-expired pending transfer on Beta is reported dynamically as expired and NEVER actionable pending
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (res ->> 'has_transfer') || '|' ||
      (res ->> 'transfer_id') || '|' ||
      (res ->> 'status') || '|' ||
      (res ->> 'is_actionable_pending') || '|' ||
      (res ->> 'is_expired') || '|' ||
      (res ->> 'can_cancel')
    FROM (
      SELECT public.get_my_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16a1_biz_beta', true)::uuid
      ) AS res
    ) AS q
  ),
  'true|' || pg_catalog.current_setting('binro_test.s16a1_t_beta_exp', true) || '|expired|false|true|false',
  'Clock-expired pending transfer is represented as status = expired with is_actionable_pending = false and is_expired = true'
);

-- Initiate fresh live transfer T2 on Business Alpha
DO $init_alpha_t2$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.initiate_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid,
    '+919877700009',
    'Target Owner 16A1',
    14
  );
  PERFORM pg_catalog.set_config('binro_test.s16a1_t2_id', v_res ->> 'transfer_id', true);
END
$init_alpha_t2$;

-- 28: Intended recipient (0009) BEFORE accepting cannot inspect outgoing transfer via get_my_business_ownership_transfer
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000009","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
    )$$,
  '42501',
  'Only the current business owner may view ownership transfer details',
  'Pending recipient cannot call get_my_business_ownership_transfer before accepting ownership'
);

-- Target recipient (0009) accepts T2 on Business Alpha
DO $accept_t2$
BEGIN
  PERFORM public.accept_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16a1_t2_id', true)::uuid,
    'Target Owner Accepted'
  );
END
$accept_t2$;

-- 29: Former owner/operator (0001) loses get_my_business_ownership_transfer access after transfer acceptance
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.get_my_business_ownership_transfer(
      pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
    )$$,
  '42501',
  'Only the current business owner may view ownership transfer details',
  'Former owner/operator loses get_my_business_ownership_transfer access after recipient accepts ownership'
);

-- 30: New business owner (0009) observes accepted transfer representation cleanly
SET LOCAL "request.jwt.claims" = '{"sub":"e6010000-0000-0000-0000-000000000009","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (res ->> 'has_transfer') || '|' ||
      (res ->> 'transfer_id') || '|' ||
      (res ->> 'status') || '|' ||
      (res ->> 'is_actionable_pending') || '|' ||
      (res ->> 'is_expired') || '|' ||
      (res ->> 'can_cancel') || '|' ||
      ((res ->> 'accepted_at') IS NOT NULL)::text
    FROM (
      SELECT public.get_my_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
      ) AS res
    ) AS q
  ),
  'true|' || pg_catalog.current_setting('binro_test.s16a1_t2_id', true) || '|accepted|false|false|false|true',
  'Accepted transfer is represented with status = accepted, non-actionable flags, and non-null accepted_at'
);

-- 31: When new owner (0009) initiates subsequent outgoing transfer T3, get_my_business_ownership_transfer returns T3 (pending) and keeps 0001 excluded
DO $init_alpha_t3$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.initiate_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid,
    '+919877700010',
    'Next Owner 16A1',
    10
  );
  PERFORM pg_catalog.set_config('binro_test.s16a1_t3_id', v_res ->> 'transfer_id', true);
END
$init_alpha_t3$;

SELECT pg_catalog.set_config(
  'binro_test.s16a1_t3_read',
  (
    SELECT
      (res ->> 'transfer_id') || '|' ||
      (res ->> 'status') || '|' ||
      (res ->> 'is_actionable_pending') || '|' ||
      (res ->> 'can_cancel') || '|' ||
      (res ->> 'target_owner_phone_e164')
    FROM (
      SELECT public.get_my_business_ownership_transfer(
        pg_catalog.current_setting('binro_test.s16a1_biz_alpha', true)::uuid
      ) AS res
    ) AS q
  ),
  true
);

SELECT is(
  pg_catalog.current_setting('binro_test.s16a1_t3_read', true),
  pg_catalog.current_setting('binro_test.s16a1_t3_id', true) || '|pending_acceptance|true|true|+919877700010',
  'Subsequent outgoing transfer T3 initiated by new owner supersedes accepted T2 in get_my_business_ownership_transfer'
);

SELECT * FROM finish();

ROLLBACK;
