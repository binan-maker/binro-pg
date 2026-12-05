-- ============================================================================
-- BinRo PG — Stage 07F pgTAP Tests: Warden Invitation Database & Security
-- ============================================================================
-- Verifies:
--   1. Private tables (app_private.warden_invitations,
--      app_private.warden_invitation_audit_logs), RLS, immutability triggers,
--      and zero privileges for PUBLIC, anon, and authenticated.
--   2. Closing direct INSERT into public.property_members (REVOKE INSERT +
--      dropped property_members_insert_owner) while preserving legitimate
--      SELECT/UPDATE(status) isolation and owner representation.
--   3. RPC security metadata (SECURITY DEFINER, OWNER TO postgres,
--      SET search_path = '', REVOKE PUBLIC/anon, GRANT authenticated) and no
--      unintended exposed invitation objects in public.
--   4. Unauthenticated (anon) and missing-JWT-sub rejections (42501).
--   5. Invitation creation authorization, Indian E.164 validation, expiry
--      bounds, 256-bit CSPRNG token unpredictability, SHA-256 hash-only storage,
--      single-return raw token, and zero token/hash exposure in listing/audit.
--   6. Invitation acceptance authorization, authoritative auth.users.phone
--      matching + profiles cross-check, expiration/revocation/reuse denials,
--      duplicate membership prevention, atomic membership+invite+audit writes.
--   7. Invitation revocation authorization, terminal-state protection,
--      repeated-revocation safety, and audit trail immutability.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(94);

-- ----------------------------------------------------------------------------
-- 1. Schema, Privileges, Policies & Function Security Metadata (1..16)
-- ----------------------------------------------------------------------------

-- 1
SELECT has_table(
  'app_private',
  'warden_invitations',
  'app_private.warden_invitations table exists'
);

-- 2
SELECT has_table(
  'app_private',
  'warden_invitation_audit_logs',
  'app_private.warden_invitation_audit_logs table exists'
);

-- 3
SELECT ok(
  (
    SELECT bool_and(c.relrowsecurity)
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app_private'
      AND c.relname IN ('warden_invitations', 'warden_invitation_audit_logs')
  ),
  'RLS is enabled on both private warden invitation tables'
);

-- 4
SELECT is(
  (
    SELECT
      pg_catalog.has_table_privilege('public', 'app_private.warden_invitations', 'SELECT')
      OR pg_catalog.has_table_privilege('public', 'app_private.warden_invitations', 'INSERT')
      OR pg_catalog.has_table_privilege('public', 'app_private.warden_invitations', 'UPDATE')
      OR pg_catalog.has_table_privilege('public', 'app_private.warden_invitations', 'DELETE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitations', 'SELECT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitations', 'INSERT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitations', 'UPDATE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitations', 'DELETE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitations', 'SELECT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitations', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitations', 'UPDATE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitations', 'DELETE')
      OR pg_catalog.has_table_privilege('public', 'app_private.warden_invitation_audit_logs', 'SELECT')
      OR pg_catalog.has_table_privilege('public', 'app_private.warden_invitation_audit_logs', 'INSERT')
      OR pg_catalog.has_table_privilege('public', 'app_private.warden_invitation_audit_logs', 'UPDATE')
      OR pg_catalog.has_table_privilege('public', 'app_private.warden_invitation_audit_logs', 'DELETE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitation_audit_logs', 'SELECT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitation_audit_logs', 'INSERT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitation_audit_logs', 'UPDATE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.warden_invitation_audit_logs', 'DELETE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitation_audit_logs', 'SELECT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitation_audit_logs', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitation_audit_logs', 'UPDATE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.warden_invitation_audit_logs', 'DELETE')
  ),
  false,
  'Private invitation and audit tables grant zero privileges to PUBLIC, anon, or authenticated'
);

-- 5
SELECT is(
  (
    SELECT
      pg_catalog.has_table_privilege('public', 'public.property_members', 'INSERT')
      OR pg_catalog.has_table_privilege('anon', 'public.property_members', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'public.property_members', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'public.property_members', 'DELETE')
      OR pg_catalog.has_column_privilege('authenticated', 'public.property_members', 'id', 'UPDATE')
      OR pg_catalog.has_column_privilege('authenticated', 'public.property_members', 'property_id', 'UPDATE')
      OR pg_catalog.has_column_privilege('authenticated', 'public.property_members', 'user_id', 'UPDATE')
      OR pg_catalog.has_column_privilege('authenticated', 'public.property_members', 'role', 'UPDATE')
      OR pg_catalog.has_column_privilege('authenticated', 'public.property_members', 'invited_by', 'UPDATE')
  ),
  false,
  'public.property_members revokes INSERT/DELETE and non-status UPDATE columns from PUBLIC, anon, and authenticated'
);

-- 6
SELECT is(
  (
    SELECT
      pg_catalog.has_table_privilege('authenticated', 'public.property_members', 'SELECT')
      AND pg_catalog.has_column_privilege('authenticated', 'public.property_members', 'status', 'UPDATE')
  ),
  true,
  'public.property_members preserves authenticated SELECT and status-only UPDATE grants'
);

-- 7
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'property_members'
      AND cmd = 'INSERT'
  ),
  0,
  'No INSERT RLS policies remain on public.property_members'
);

-- 8
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname ILIKE '%invitation%'
  ),
  0,
  'No invitation tables are exposed in public schema'
);

-- 9
SELECT is(
  (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ),
  'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation',
  'Only the four approved invitation RPCs exist in public schema'
);

-- 10
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'create_warden_invitation'
  ),
  'true|postgres|true',
  'create_warden_invitation is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 11
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'list_property_warden_invitations'
  ),
  'true|postgres|true',
  'list_property_warden_invitations is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 12
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'revoke_warden_invitation'
  ),
  'true|postgres|true',
  'revoke_warden_invitation is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 13
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'accept_warden_invitation'
  ),
  'true|postgres|true',
  'accept_warden_invitation is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 14
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'append_warden_invitation_audit_log'
  ),
  'true|postgres|true',
  'app_private.append_warden_invitation_audit_log is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 15
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('public', 'public.create_warden_invitation(uuid,text,integer)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.create_warden_invitation(uuid,text,integer)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.list_property_warden_invitations(uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.list_property_warden_invitations(uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.revoke_warden_invitation(uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.revoke_warden_invitation(uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.accept_warden_invitation(text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.accept_warden_invitation(text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'app_private.append_warden_invitation_audit_log(uuid,uuid,text,uuid,jsonb)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'app_private.append_warden_invitation_audit_log(uuid,uuid,text,uuid,jsonb)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('authenticated', 'app_private.append_warden_invitation_audit_log(uuid,uuid,text,uuid,jsonb)', 'EXECUTE')
  ),
  false,
  'Public invitation RPCs revoke EXECUTE from PUBLIC/anon and private audit helper revokes EXECUTE from authenticated'
);

-- 16
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('authenticated', 'public.create_warden_invitation(uuid,text,integer)', 'EXECUTE')
      AND pg_catalog.has_function_privilege('authenticated', 'public.list_property_warden_invitations(uuid)', 'EXECUTE')
      AND pg_catalog.has_function_privilege('authenticated', 'public.revoke_warden_invitation(uuid)', 'EXECUTE')
      AND pg_catalog.has_function_privilege('authenticated', 'public.accept_warden_invitation(text)', 'EXECUTE')
  ),
  true,
  'All four public invitation RPCs grant EXECUTE to authenticated'
);

-- ----------------------------------------------------------------------------
-- 2. Isolated Test Fixtures (Disjoint Namespace 8f000000 / 8f100000)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('8f000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '+919888800001', '{"full_name":"Owner Alpha"}'::jsonb, now(), now()),
  ('8f000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '+919888800002', '{"full_name":"Owner Beta"}'::jsonb, now(), now()),
  ('8f000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '+919888800003', '{"full_name":"Existing Warden"}'::jsonb, now(), now()),
  -- Note: GoTrue-style 91XXXXXXXXXX without leading '+' to verify E.164 normalization match
  ('8f000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919888800004', '{"full_name":"Invited Warden"}'::jsonb, now(), now()),
  ('8f000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', '+919888800005', '{"full_name":"Wrong Phone User"}'::jsonb, now(), now()),
  ('8f000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', NULL, '{"full_name":"No Phone User"}'::jsonb, now(), now()),
  ('8f000000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', '+919888800007', '{"full_name":"Revoke Target User"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, address_line, city, state, postal_code, status)
VALUES
  ('8f100000-0000-0000-0000-000000000001', '8f000000-0000-0000-0000-000000000001', 'Alpha Residency', '10 MG Road', 'Bengaluru', 'Karnataka', '560001', 'active'),
  ('8f100000-0000-0000-0000-000000000002', '8f000000-0000-0000-0000-000000000002', 'Beta Hostel', '20 FC Road', 'Pune', 'Maharashtra', '411004', 'active'),
  ('8f100000-0000-0000-0000-000000000003', '8f000000-0000-0000-0000-000000000001', 'Alpha Archived PG', '30 Residency Rd', 'Bengaluru', 'Karnataka', '560025', 'archived');

INSERT INTO public.property_members (id, property_id, user_id, role, status, invited_by)
VALUES
  ('8f200000-0000-0000-0000-000000000001', '8f100000-0000-0000-0000-000000000001', '8f000000-0000-0000-0000-000000000003', 'warden', 'active', '8f000000-0000-0000-0000-000000000001');

-- ----------------------------------------------------------------------------
-- 3. Unauthenticated (anon) & Missing-Sub Rejections (17..26)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

-- 17
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800004')$$,
  '42501', NULL, 'anon cannot execute create_warden_invitation'
);

-- 18
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_invitations('8f100000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'anon cannot execute list_property_warden_invitations'
);

-- 19
SELECT throws_ok(
  $$SELECT public.revoke_warden_invitation(gen_random_uuid())$$,
  '42501', NULL, 'anon cannot execute revoke_warden_invitation'
);

-- 20
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation('binro_inv_fake')$$,
  '42501', NULL, 'anon cannot execute accept_warden_invitation'
);

-- 21
SELECT throws_ok(
  $$SELECT count(*) FROM app_private.warden_invitations$$,
  '42501', NULL, 'anon cannot query app_private.warden_invitations'
);

-- 22
SELECT throws_ok(
  $$SELECT count(*) FROM app_private.warden_invitation_audit_logs$$,
  '42501', NULL, 'anon cannot query app_private.warden_invitation_audit_logs'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"role":"authenticated"}';

-- 23
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800004')$$,
  '42501', NULL, 'authenticated call to create_warden_invitation without JWT sub is rejected'
);

-- 24
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_invitations('8f100000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'authenticated call to list_property_warden_invitations without JWT sub is rejected'
);

-- 25
SELECT throws_ok(
  $$SELECT public.revoke_warden_invitation(gen_random_uuid())$$,
  '42501', NULL, 'authenticated call to revoke_warden_invitation without JWT sub is rejected'
);

-- 26
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation('binro_inv_fake')$$,
  '42501', NULL, 'authenticated call to accept_warden_invitation without JWT sub is rejected'
);

-- ----------------------------------------------------------------------------
-- 4. Direct Membership Security Hardening (27..35)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 27
SELECT throws_ok(
  $$INSERT INTO public.property_members (property_id, user_id, role, status) VALUES ('8f100000-0000-0000-0000-000000000001', '8f000000-0000-0000-0000-000000000004', 'warden', 'active')$$,
  '42501', NULL, 'Owner cannot bypass invitation acceptance by directly inserting a warden membership'
);

-- 28
SELECT throws_ok(
  $$UPDATE public.property_members SET user_id = '8f000000-0000-0000-0000-000000000004' WHERE id = '8f200000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner cannot directly update property_members.user_id'
);

-- 29
SELECT throws_ok(
  $$UPDATE public.property_members SET property_id = '8f100000-0000-0000-0000-000000000003' WHERE id = '8f200000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner cannot directly update property_members.property_id'
);

-- 30
SELECT throws_ok(
  $$UPDATE public.property_members SET role = 'owner' WHERE id = '8f200000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner cannot directly update property_members.role'
);

-- 31
SELECT throws_ok(
  $$DELETE FROM public.property_members WHERE id = '8f200000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner cannot directly DELETE from public.property_members'
);

-- 32
SELECT lives_ok(
  $$
    DO $t$
    BEGIN
      UPDATE public.property_members SET status = 'suspended' WHERE id = '8f200000-0000-0000-0000-000000000001';
      UPDATE public.property_members SET status = 'active' WHERE id = '8f200000-0000-0000-0000-000000000001';
    END $t$
  $$,
  'Owner retains authorized status-only UPDATE on existing property_members rows'
);

-- 33
SELECT is(
  (SELECT count(*)::int FROM public.property_members WHERE property_id = '8f100000-0000-0000-0000-000000000001'),
  1,
  'Owner retains SELECT isolation on property_members for owned property'
);

SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 34
SELECT throws_ok(
  $$INSERT INTO public.property_members (property_id, user_id, role, status) VALUES ('8f100000-0000-0000-0000-000000000001', '8f000000-0000-0000-0000-000000000005', 'warden', 'active')$$,
  '42501', NULL, 'Warden cannot insert a membership for another user'
);

SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000005","role":"authenticated"}';

-- 35
SELECT throws_ok(
  $$INSERT INTO public.property_members (property_id, user_id, role, status) VALUES ('8f100000-0000-0000-0000-000000000001', '8f000000-0000-0000-0000-000000000005', 'warden', 'active')$$,
  '42501', NULL, 'Outsider cannot directly insert a membership'
);

-- ----------------------------------------------------------------------------
-- 5. Invitation Creation, Validation & Token Hashing (36..54)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 36
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_res jsonb;
    BEGIN
      v_res := public.create_warden_invitation(
        '8f100000-0000-0000-0000-000000000001',
        '  +91 98888-00004  '
      );
      PERFORM pg_catalog.set_config('binro_test.inv1_res', v_res::text, true);
      PERFORM pg_catalog.set_config('binro_test.inv1_id', v_res ->> 'invitation_id', true);
      PERFORM pg_catalog.set_config('binro_test.inv1_token', v_res ->> 'token', true);
    END $t$
  $$,
  'Owner Alpha can create an invitation for Property Alpha with formatted Indian phone'
);

-- 37
SELECT is(
  (
    SELECT
      (r ->> 'property_id') || '|' ||
      (r ->> 'invited_phone_e164') || '|' ||
      (r ->> 'status') || '|' ||
      ((r ? 'token_hash')::text) || '|' ||
      ((r ->> 'token') ~ '^binro_inv_[0-9a-f]{64}$')::text || '|' ||
      (((r ->> 'expires_at')::timestamptz - (r ->> 'created_at')::timestamptz) = interval '168 hours')::text
    FROM (SELECT pg_catalog.current_setting('binro_test.inv1_res', true)::jsonb AS r) AS sub
  ),
  '8f100000-0000-0000-0000-000000000001|+919888800004|pending|false|true|true',
  'Creation returns normalized phone, 7-day default expiry, 256-bit hex token, and omits token_hash'
);

-- 38
SELECT is(
  (
    SELECT
      (inv ->> 'token') <> (public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800007', 24) ->> 'token')
    FROM (SELECT pg_catalog.current_setting('binro_test.inv1_res', true)::jsonb AS inv) AS sub
  ),
  true,
  'Repeated invitation creation generates distinct unpredictable CSPRNG tokens'
);

RESET ROLE;

-- 39
SELECT is(
  (
    SELECT
      (wi.token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.current_setting('binro_test.inv1_token', true), 'UTF8')), 'hex'))::text
      || '|' || (wi.token_hash <> pg_catalog.current_setting('binro_test.inv1_token', true))::text
      || '|' || wi.created_by::text
    FROM app_private.warden_invitations AS wi
    WHERE wi.id = pg_catalog.current_setting('binro_test.inv1_id', true)::uuid
  ),
  'true|true|8f000000-0000-0000-0000-000000000001',
  'Only SHA-256 token_hash is persisted in app_private.warden_invitations (never raw token)'
);

-- 40
SELECT is(
  (
    SELECT
      count(*)::text || '|' ||
      pg_catalog.string_agg(action, ',') || '|' ||
      pg_catalog.string_agg(actor_user_id::text, ',') || '|' ||
      bool_and(NOT (metadata ? 'token') AND NOT (metadata ? 'raw_token') AND NOT (metadata ? 'token_hash'))::text
    FROM app_private.warden_invitation_audit_logs
    WHERE invitation_id = pg_catalog.current_setting('binro_test.inv1_id', true)::uuid
  ),
  '1|created|8f000000-0000-0000-0000-000000000001|true',
  'Creation records exactly one audit event with actor and zero token/hash metadata'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 41
SELECT is(
  (
    SELECT
      count(*)::text || '|' ||
      bool_and(
        position(pg_catalog.current_setting('binro_test.inv1_token', true) in row_to_json(l)::text) = 0
        AND NOT (to_jsonb(l) ? 'token')
        AND NOT (to_jsonb(l) ? 'token_hash')
      )::text
    FROM public.list_property_warden_invitations('8f100000-0000-0000-0000-000000000001') AS l
  ),
  '2|true',
  'Listing exposes invitation metadata for owned property and never leaks raw token or token_hash'
);

-- 42
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000002', '+919888800004')$$,
  '42501', NULL, 'Owner Alpha cannot create invitation for Owner Beta property'
);

-- 43
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_invitations('8f100000-0000-0000-0000-000000000002')$$,
  '42501', NULL, 'Owner Alpha cannot list Owner Beta property invitations'
);

-- 44
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000003', '+919888800004')$$,
  '23514', NULL, 'Owner cannot create invitation for an archived property'
);

-- 45
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800001')$$,
  '23514', NULL, 'Owner cannot invite their own verified phone number'
);

-- 46
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+14155551234')$$,
  '23514', NULL, 'Non-Indian E.164 phone number is rejected'
);

-- 47
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+915123456789')$$,
  '23514', NULL, 'Indian phone not starting with 6-9 is rejected'
);

-- 48
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '988880000')$$,
  '23514', NULL, 'Short 9-digit phone is rejected'
);

-- 49
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', NULL)$$,
  '23514', NULL, 'NULL invited phone is rejected'
);

-- 50
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800004', 0)$$,
  '23514', NULL, 'Zero expiration hours is rejected'
);

-- 51
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800004', 721)$$,
  '23514', NULL, 'Excessive expiration (>720 hours / 30 days) is rejected'
);

-- 52
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800004', NULL)$$,
  '23514', NULL, 'NULL expiration hours is rejected'
);

SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 53
SELECT throws_ok(
  $$SELECT public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800004')$$,
  '42501', NULL, 'Active warden cannot create warden invitations'
);

-- 54
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_invitations('8f100000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'Active warden cannot list property warden invitations'
);

-- ----------------------------------------------------------------------------
-- 6. Invitation Acceptance Security, Atomicity & Reuse Prevention (55..73)
-- ----------------------------------------------------------------------------

-- Also create a second pending invitation for +919888800004 so duplicate-membership guard is tested after acceptance.
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';
DO $$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800004');
  PERFORM pg_catalog.set_config('binro_test.inv_dup_token', v_res ->> 'token', true);
END $$;

-- 55: Owner Alpha cannot accept their own invitation token
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv1_token', true))$$,
  '23514', NULL, 'Property owner cannot accept a warden invitation for their own property'
);

-- 56: Wrong phone user cannot accept
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv1_token', true))$$,
  '42501', NULL, 'User with mismatched verified phone cannot accept invitation'
);

-- 57: Missing verified phone user cannot accept
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000006","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv1_token', true))$$,
  '42501', NULL, 'User without a verified phone number cannot accept invitation'
);

-- 58: Profile phone mismatch cross-check blocks acceptance
RESET ROLE;
UPDATE public.profiles
SET phone_e164 = '+919888899999'
WHERE id = '8f000000-0000-0000-0000-000000000004';

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv1_token', true))$$,
  '42501', NULL, 'Profile phone synchronization mismatch with auth.users.phone prevents acceptance'
);

RESET ROLE;
UPDATE public.profiles
SET phone_e164 = '+919888800004'
WHERE id = '8f000000-0000-0000-0000-000000000004';

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 59: Invalid token rejected
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation('binro_inv_' || repeat('0', 64))$$,
  '23514', NULL, 'Invalid invitation token cannot be accepted'
);

-- 60: NULL token rejected
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(NULL)$$,
  '23514', NULL, 'NULL invitation token is rejected'
);

-- 61: Correct invited user (...0004, auth.users.phone = '919888800004') accepts successfully
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_acc jsonb;
    BEGIN
      v_acc := public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv1_token', true));
      PERFORM pg_catalog.set_config('binro_test.inv1_acc_res', v_acc::text, true);
    END $t$
  $$,
  'Invited user with matching verified Indian phone accepts invitation atomically'
);

-- 62
SELECT is(
  (
    SELECT
      (r ->> 'invitation_id') || '|' ||
      (r ->> 'property_id') || '|' ||
      (r ->> 'user_id') || '|' ||
      (r ->> 'role') || '|' ||
      (r ->> 'status') || '|' ||
      ((r ? 'token_hash' OR r ? 'token')::text)
    FROM (SELECT pg_catalog.current_setting('binro_test.inv1_acc_res', true)::jsonb AS r) AS sub
  ),
  pg_catalog.current_setting('binro_test.inv1_id', true)
  || '|8f100000-0000-0000-0000-000000000001|8f000000-0000-0000-0000-000000000004|warden|active|false',
  'Acceptance payload confirms warden role, active status, target property/user, and omits secrets'
);

-- 63
SELECT is(
  (
    SELECT
      pm.role || '|' || pm.status || '|' || pm.invited_by::text
    FROM public.property_members AS pm
    WHERE pm.property_id = '8f100000-0000-0000-0000-000000000001'
      AND pm.user_id = '8f000000-0000-0000-0000-000000000004'
  ),
  'warden|active|8f000000-0000-0000-0000-000000000001',
  'Acceptance creates active warden membership attributed to inviting owner'
);

-- 64: Newly accepted warden can now read Property Alpha via existing RLS
SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE id = '8f100000-0000-0000-0000-000000000001'),
  1,
  'Accepted warden gains authorized SELECT access to invited property'
);

-- 65: Newly accepted warden still cannot read Beta Hostel
SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE id = '8f100000-0000-0000-0000-000000000002'),
  0,
  'Tenant isolation remains intact for newly accepted warden'
);

-- 66: Reuse of accepted token fails
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv1_token', true))$$,
  '23514', NULL, 'Previously accepted invitation token cannot be reused'
);

-- 67: Duplicate membership via second pending token fails
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv_dup_token', true))$$,
  '23514', NULL, 'Duplicate membership cannot be created via a second pending invitation'
);

RESET ROLE;

-- 68
SELECT is(
  (
    SELECT
      (wi.status = 'accepted')::text || '|' ||
      (wi.accepted_by = '8f000000-0000-0000-0000-000000000004')::text || '|' ||
      (wi.accepted_at IS NOT NULL)::text || '|' ||
      (wi.revoked_at IS NULL AND wi.revoked_by IS NULL)::text
    FROM app_private.warden_invitations AS wi
    WHERE wi.id = pg_catalog.current_setting('binro_test.inv1_id', true)::uuid
  ),
  'true|true|true|true',
  'Accepted invitation updates lifecycle columns without setting revocation fields'
);

-- 69
SELECT is(
  (
    SELECT
      count(*)::text || '|' ||
      bool_and(actor_user_id = '8f000000-0000-0000-0000-000000000004')::text
    FROM app_private.warden_invitation_audit_logs
    WHERE invitation_id = pg_catalog.current_setting('binro_test.inv1_id', true)::uuid
      AND action = 'accepted'
  ),
  '1|true',
  'Acceptance appends exactly one accepted audit event recording the accepting actor'
);

-- 70: Verify property owner still has exact 1 membership for ...0004 and owner representation unchanged
SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM public.property_members WHERE property_id = '8f100000-0000-0000-0000-000000000001' AND user_id = '8f000000-0000-0000-0000-000000000004')::text
      || '|' || (SELECT count(*)::int FROM public.property_members WHERE property_id = '8f100000-0000-0000-0000-000000000001' AND user_id = '8f000000-0000-0000-0000-000000000001')::text
      || '|' || (SELECT owner_user_id::text FROM public.properties WHERE id = '8f100000-0000-0000-0000-000000000001')
  ),
  '1|0|8f000000-0000-0000-0000-000000000001',
  'Exactly one warden row exists for ...0004 and canonical owner representation stays on properties.owner_user_id'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 71: Accepted invitation cannot be revoked by owner
SELECT throws_ok(
  $$SELECT public.revoke_warden_invitation(pg_catalog.current_setting('binro_test.inv1_id', true)::uuid)$$,
  '23514', NULL, 'Accepted invitation cannot be revoked as if pending'
);

-- 72: Listing shows accepted status for inv1 (not pending)
SELECT is(
  (
    SELECT status
    FROM public.list_property_warden_invitations('8f100000-0000-0000-0000-000000000001')
    WHERE id = pg_catalog.current_setting('binro_test.inv1_id', true)::uuid
  ),
  'accepted',
  'Listing reports accepted invitation status as accepted'
);

-- 73: Archived property blocks acceptance even for an existing pending token
DO $$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800007');
  PERFORM pg_catalog.set_config('binro_test.inv_arch_id', v_res ->> 'invitation_id', true);
  PERFORM pg_catalog.set_config('binro_test.inv_arch_token', v_res ->> 'token', true);
END $$;

UPDATE public.properties
SET status = 'archived'
WHERE id = '8f100000-0000-0000-0000-000000000001';

SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv_arch_token', true))$$,
  '23514', NULL, 'Invitation for a subsequently archived property cannot be accepted'
);

-- Restore Property Alpha to active status
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';
UPDATE public.properties
SET status = 'active'
WHERE id = '8f100000-0000-0000-0000-000000000001';

-- ----------------------------------------------------------------------------
-- 7. Expiration & Revocation Lifecycle Checks (74..85)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  v_exp_res jsonb;
  v_rev_res jsonb;
BEGIN
  v_exp_res := public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800007', 2);
  PERFORM pg_catalog.set_config('binro_test.inv_exp_id', v_exp_res ->> 'invitation_id', true);
  PERFORM pg_catalog.set_config('binro_test.inv_exp_token', v_exp_res ->> 'token', true);

  v_rev_res := public.create_warden_invitation('8f100000-0000-0000-0000-000000000001', '+919888800007', 24);
  PERFORM pg_catalog.set_config('binro_test.inv_rev_id', v_rev_res ->> 'invitation_id', true);
  PERFORM pg_catalog.set_config('binro_test.inv_rev_token', v_rev_res ->> 'token', true);
END $$;

-- Simulate natural clock expiry via superuser fixture timestamp adjustment
RESET ROLE;
ALTER TABLE app_private.warden_invitations DISABLE TRIGGER guard_warden_invitation_transition_trg;
UPDATE app_private.warden_invitations
SET created_at = now() - interval '3 hours',
    expires_at = now() - interval '1 minute'
WHERE id = pg_catalog.current_setting('binro_test.inv_exp_id', true)::uuid;
ALTER TABLE app_private.warden_invitations ENABLE TRIGGER guard_warden_invitation_transition_trg;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 74
SELECT is(
  (
    SELECT status || '|' || is_expired::text
    FROM public.list_property_warden_invitations('8f100000-0000-0000-0000-000000000001')
    WHERE id = pg_catalog.current_setting('binro_test.inv_exp_id', true)::uuid
  ),
  'expired|true',
  'Listing dynamically classifies expired pending invitations as expired without background jobs'
);

-- 75
SELECT throws_ok(
  $$SELECT public.revoke_warden_invitation(pg_catalog.current_setting('binro_test.inv_exp_id', true)::uuid)$$,
  '23514', NULL, 'Already-expired invitation cannot be revoked'
);

SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000007","role":"authenticated"}';

-- 76
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv_exp_token', true))$$,
  '23514', NULL, 'Expired invitation cannot be accepted'
);

-- 77: Other property owner cannot revoke Owner Alpha invitation
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT public.revoke_warden_invitation(pg_catalog.current_setting('binro_test.inv_rev_id', true)::uuid)$$,
  '42501', NULL, 'Other property owner cannot revoke Owner Alpha invitation'
);

-- 78: Warden cannot revoke Owner Alpha invitation
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT public.revoke_warden_invitation(pg_catalog.current_setting('binro_test.inv_rev_id', true)::uuid)$$,
  '42501', NULL, 'Active warden cannot revoke property invitation'
);

-- 79: Owner Alpha revokes pending unexpired invitation
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT is(
  (
    SELECT
      (r ->> 'status') || '|' ||
      (r ->> 'revoked_by') || '|' ||
      ((r ? 'token' OR r ? 'token_hash')::text)
    FROM (
      SELECT public.revoke_warden_invitation(pg_catalog.current_setting('binro_test.inv_rev_id', true)::uuid) AS r
    ) AS sub
  ),
  'revoked|8f000000-0000-0000-0000-000000000001|false',
  'Owner Alpha can revoke pending unexpired invitation'
);

-- 80: Repeated revocation fails safely without inconsistent state
SELECT throws_ok(
  $$SELECT public.revoke_warden_invitation(pg_catalog.current_setting('binro_test.inv_rev_id', true)::uuid)$$,
  '23514', NULL, 'Repeated revocation of already-revoked invitation is rejected'
);

-- 81: Revoked invitation cannot be accepted
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('binro_test.inv_rev_token', true))$$,
  '23514', NULL, 'Revoked invitation cannot be accepted'
);

RESET ROLE;

-- 82
SELECT is(
  (
    SELECT
      count(*)::text || '|' ||
      bool_and(actor_user_id = '8f000000-0000-0000-0000-000000000001' AND created_at IS NOT NULL)::text
    FROM app_private.warden_invitation_audit_logs
    WHERE invitation_id = pg_catalog.current_setting('binro_test.inv_rev_id', true)::uuid
      AND action = 'revoked'
  ),
  '1|true',
  'Revocation records exactly one audit event with actor and timestamp even after repeated revoke attempt'
);

-- 83: ...0007 gained zero memberships from expired/revoked/archived attempts
SELECT is(
  (SELECT count(*)::int FROM public.property_members WHERE user_id = '8f000000-0000-0000-0000-000000000007'),
  0,
  'Failed expired, revoked, and archived invitation acceptances create zero memberships'
);

-- ----------------------------------------------------------------------------
-- 8. Private Table & Audit Immutability Enforcement (84..94)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"8f000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 84
SELECT throws_ok(
  $$SELECT count(*) FROM app_private.warden_invitations$$,
  '42501', NULL, 'Authenticated user cannot SELECT app_private.warden_invitations'
);

-- 85
SELECT throws_ok(
  $$INSERT INTO app_private.warden_invitations (property_id, invited_phone_e164, token_hash, created_by, expires_at) VALUES ('8f100000-0000-0000-0000-000000000001', '+919888800005', repeat('a', 64), '8f000000-0000-0000-0000-000000000001', now() + interval '1 day')$$,
  '42501', NULL, 'Authenticated user cannot INSERT into app_private.warden_invitations'
);

-- 86
SELECT throws_ok(
  $$UPDATE app_private.warden_invitations SET status = 'revoked'$$,
  '42501', NULL, 'Authenticated user cannot UPDATE app_private.warden_invitations'
);

-- 87
SELECT throws_ok(
  $$DELETE FROM app_private.warden_invitations$$,
  '42501', NULL, 'Authenticated user cannot DELETE app_private.warden_invitations'
);

-- 88
SELECT throws_ok(
  $$SELECT count(*) FROM app_private.warden_invitation_audit_logs$$,
  '42501', NULL, 'Authenticated user cannot SELECT app_private.warden_invitation_audit_logs'
);

-- 89
SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.warden_invite_audit_write', 'on', true);
      INSERT INTO app_private.warden_invitation_audit_logs (invitation_id, property_id, action, actor_user_id)
      VALUES (pg_catalog.current_setting('binro_test.inv1_id', true)::uuid, '8f100000-0000-0000-0000-000000000001', 'created', '8f000000-0000-0000-0000-000000000001');
    END $t$
  $$,
  '42501', NULL, 'Setting custom audit GUC as authenticated does not allow forging audit rows'
);

-- 90
SELECT throws_ok(
  $$SELECT app_private.append_warden_invitation_audit_log(pg_catalog.current_setting('binro_test.inv1_id', true)::uuid, '8f100000-0000-0000-0000-000000000001', 'created', '8f000000-0000-0000-0000-000000000001', '{}'::jsonb)$$,
  '42501', NULL, 'Authenticated user cannot invoke app_private.append_warden_invitation_audit_log'
);

-- 91
SELECT throws_ok(
  $$UPDATE app_private.warden_invitation_audit_logs SET action = 'revoked'$$,
  '42501', NULL, 'Authenticated user cannot UPDATE app_private.warden_invitation_audit_logs'
);

-- 92
SELECT throws_ok(
  $$DELETE FROM app_private.warden_invitation_audit_logs$$,
  '42501', NULL, 'Authenticated user cannot DELETE app_private.warden_invitation_audit_logs'
);

RESET ROLE;

-- 93: Audit immutability triggers reject UPDATE/DELETE even as postgres
SELECT throws_ok(
  $$UPDATE app_private.warden_invitation_audit_logs SET action = 'revoked' WHERE invitation_id = pg_catalog.current_setting('binro_test.inv1_id', true)::uuid$$,
  '42501', NULL, 'Audit immutability trigger blocks UPDATE on warden_invitation_audit_logs'
);

-- 94
SELECT throws_ok(
  $$DELETE FROM app_private.warden_invitation_audit_logs WHERE invitation_id = pg_catalog.current_setting('binro_test.inv1_id', true)::uuid$$,
  '42501', NULL, 'Audit immutability trigger blocks DELETE on warden_invitation_audit_logs'
);

SELECT * FROM finish();
ROLLBACK;
