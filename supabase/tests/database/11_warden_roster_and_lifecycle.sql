-- ============================================================================
-- BinRo PG — Stage 12 Phase 5 pgTAP Tests: Active Warden Roster & Lifecycle
-- ============================================================================
-- Covers:
--   1. Schema, private audit table privileges/RLS, and SECURITY DEFINER metadata
--      for all 4 public RPCs and private helpers.
--   2. Unauthenticated (anon) and missing-JWT-sub rejections (42501).
--   3. Owner roster listing: active, suspended, invited, revoked wardens;
--      minimal safe fields only (no email/password/token/hash); fallback to
--      accepted invitation phone; tenants never appear; owner excluded;
--      deterministic ordering and pagination bounds (limit 1..200, offset >= 0).
--   4. Cross-property isolation: Owner A cannot see/modify Owner B's wardens;
--      mismatched (property_id, membership_id) fails with 42501 anti-probing.
--   5. Warden isolation: active, suspended, and revoked wardens cannot list
--      roster or call suspend/reactivate/revoke (42501).
--   6. Outsider isolation: unrelated authenticated user blocked (42501).
--   7. Active -> suspended transition: updates status, writes audit log,
--      immediately revokes operational RLS access to that property.
--   8. Suspended -> active reactivation: updates status, writes audit log,
--      restores operational RLS access to that property.
--   9. Active/suspended/invited -> revoked transition: updates status, writes
--      audit log, permanently blocks property access.
--  10. Terminal revoked enforcement: revoked -> active / suspended rejected
--      both via RPC (23514) and direct table UPDATE (23514).
--  11. Invited member invalid jumps (invited -> active / suspended) rejected.
--  12. Repeated/stale same-status RPC calls return deterministic changed=false
--      with NO duplicate audit log entries.
--  13. Archived property mutations rejected (23514); owner roster read still works.
--  14. Multi-property preservation: suspending/revoking a warden on Property A
--      preserves their active warden access on Property B.
--  15. Existing invitation acceptance cannot reactivate a suspended or revoked
--      historical membership row (Stage 07F regression check).
--  16. Append-only audit trail immutability (UPDATE/DELETE blocked; direct
--      INSERT blocked without GUC helper; secret keys rejected).
--  17. Existing Stage 07F invitation RPCs and property_members privileges intact.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(62);

-- ----------------------------------------------------------------------------
-- 1. Schema, Private Audit Table & Function Security Metadata (1..12)
-- ----------------------------------------------------------------------------

-- 1
SELECT has_table(
  'app_private',
  'property_member_audit_logs',
  'app_private.property_member_audit_logs table exists'
);

-- 2
SELECT ok(
  (
    SELECT c.relrowsecurity
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app_private'
      AND c.relname = 'property_member_audit_logs'
  ),
  'RLS is enabled on app_private.property_member_audit_logs'
);

-- 3
SELECT is(
  (
    SELECT
      pg_catalog.has_table_privilege('public', 'app_private.property_member_audit_logs', 'SELECT')
      OR pg_catalog.has_table_privilege('public', 'app_private.property_member_audit_logs', 'INSERT')
      OR pg_catalog.has_table_privilege('public', 'app_private.property_member_audit_logs', 'UPDATE')
      OR pg_catalog.has_table_privilege('public', 'app_private.property_member_audit_logs', 'DELETE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.property_member_audit_logs', 'SELECT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.property_member_audit_logs', 'INSERT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.property_member_audit_logs', 'UPDATE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.property_member_audit_logs', 'DELETE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.property_member_audit_logs', 'SELECT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.property_member_audit_logs', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.property_member_audit_logs', 'UPDATE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.property_member_audit_logs', 'DELETE')
  ),
  false,
  'app_private.property_member_audit_logs grants zero privileges to PUBLIC, anon, or authenticated'
);

-- 4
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
      AND p.proname = 'list_property_warden_roster'
  ),
  'true|postgres|true',
  'list_property_warden_roster is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 5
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
      AND p.proname = 'suspend_warden_membership'
  ),
  'true|postgres|true',
  'suspend_warden_membership is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 6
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
      AND p.proname = 'reactivate_warden_membership'
  ),
  'true|postgres|true',
  'reactivate_warden_membership is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 7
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
      AND p.proname = 'revoke_warden_membership'
  ),
  'true|postgres|true',
  'revoke_warden_membership is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 8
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
      AND p.proname = 'transition_warden_membership_status'
  ),
  'true|postgres|true',
  'app_private.transition_warden_membership_status is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 9
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('public', 'public.list_property_warden_roster(uuid, integer, integer)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.list_property_warden_roster(uuid, integer, integer)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.suspend_warden_membership(uuid, uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.suspend_warden_membership(uuid, uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.reactivate_warden_membership(uuid, uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.reactivate_warden_membership(uuid, uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.revoke_warden_membership(uuid, uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.revoke_warden_membership(uuid, uuid)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('authenticated', 'app_private.transition_warden_membership_status(uuid, uuid, text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('authenticated', 'app_private.append_property_member_audit_log(uuid, uuid, uuid, text, text, text, uuid, jsonb)', 'EXECUTE')
  ),
  false,
  'Public RPCs deny PUBLIC/anon execute and private helpers deny authenticated execute'
);

-- 10
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('authenticated', 'public.list_property_warden_roster(uuid, integer, integer)', 'EXECUTE')
      AND pg_catalog.has_function_privilege('authenticated', 'public.suspend_warden_membership(uuid, uuid)', 'EXECUTE')
      AND pg_catalog.has_function_privilege('authenticated', 'public.reactivate_warden_membership(uuid, uuid)', 'EXECUTE')
      AND pg_catalog.has_function_privilege('authenticated', 'public.revoke_warden_membership(uuid, uuid)', 'EXECUTE')
  ),
  true,
  'authenticated role holds EXECUTE on all four public roster/lifecycle RPCs'
);

-- 11
SELECT is(
  (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ),
  'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation',
  'Existing four Stage 07F invitation RPC names remain unchanged'
);

-- 12
SELECT is(
  (
    SELECT
      pg_catalog.has_table_privilege('authenticated', 'public.property_members', 'SELECT')
      AND pg_catalog.has_column_privilege('authenticated', 'public.property_members', 'status', 'UPDATE')
      AND NOT pg_catalog.has_table_privilege('authenticated', 'public.property_members', 'INSERT')
      AND NOT pg_catalog.has_table_privilege('authenticated', 'public.property_members', 'DELETE')
  ),
  true,
  'public.property_members preserves Stage 07F privileges (no extra grants added)'
);

-- ----------------------------------------------------------------------------
-- Seed Deterministic Fixtures (as postgres)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, email, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('c5000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'owner.a@example.test', '+919811100001', '{"secret":"do_not_expose"}', now(), now()),
  ('c5000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'owner.b@example.test', '+919811100002', '{}', now(), now()),
  ('c5000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'warden.active@example.test', '+919811100003', '{"internal_note":"hidden"}', now(), now()),
  ('c5000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'warden.susp@example.test', '+919811100004', '{}', now(), now()),
  ('c5000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'warden.rev@example.test', '+919811100005', '{}', now(), now()),
  ('c5000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'warden.inv@example.test', '+919811100006', '{}', now(), now()),
  ('c5000000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 'outsider@example.test', '+919811100007', '{}', now(), now()),
  ('c5000000-0000-0000-0000-000000000008', 'authenticated', 'authenticated', 'warden.b@example.test', '+919811100008', '{}', now(), now());

INSERT INTO public.profiles (id, full_name, phone_e164)
VALUES
  ('c5000000-0000-0000-0000-000000000001', 'Owner Alpha', '+919811100001'),
  ('c5000000-0000-0000-0000-000000000002', 'Owner Beta', '+919811100002'),
  ('c5000000-0000-0000-0000-000000000003', 'Aarav Warden', '+919811100003'),
  ('c5000000-0000-0000-0000-000000000004', 'Bhavna Warden', NULL),
  ('c5000000-0000-0000-0000-000000000005', 'Chetan Revoked', '+919811100005'),
  ('c5000000-0000-0000-0000-000000000006', NULL, '+919811100006'),
  ('c5000000-0000-0000-0000-000000000007', 'Outsider User', '+919811100007'),
  ('c5000000-0000-0000-0000-000000000008', 'Deepak Beta', '+919811100008')
ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      phone_e164 = EXCLUDED.phone_e164;

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('c5100000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', 'Alpha Residency', 'Bengaluru', 'active'),
  ('c5100000-0000-0000-0000-000000000002', 'c5000000-0000-0000-0000-000000000002', 'Beta Hostel', 'Pune', 'active'),
  ('c5100000-0000-0000-0000-000000000003', 'c5000000-0000-0000-0000-000000000001', 'Archived PG', 'Mysuru', 'archived');

INSERT INTO public.buildings (id, property_id, name, created_by)
VALUES
  ('c5200000-0000-0000-0000-000000000001', 'c5100000-0000-0000-0000-000000000001', 'Block A', 'c5000000-0000-0000-0000-000000000001'),
  ('c5200000-0000-0000-0000-000000000002', 'c5100000-0000-0000-0000-000000000002', 'Block B', 'c5000000-0000-0000-0000-000000000002');

-- Tenant row in Property A (must NEVER appear in warden roster)
INSERT INTO public.tenants (id, property_id, full_name, phone_e164, status, created_by)
VALUES
  ('c5300000-0000-0000-0000-000000000001', 'c5100000-0000-0000-0000-000000000001', 'Tenant One', '+919822200001', 'active', 'c5000000-0000-0000-0000-000000000001');

INSERT INTO public.property_members (id, property_id, user_id, role, status, invited_by)
VALUES
  -- Property A: active, suspended, revoked, invited
  ('c5400000-0000-0000-0000-000000000001', 'c5100000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000003', 'warden', 'active', 'c5000000-0000-0000-0000-000000000001'),
  ('c5400000-0000-0000-0000-000000000002', 'c5100000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000004', 'warden', 'suspended', 'c5000000-0000-0000-0000-000000000001'),
  ('c5400000-0000-0000-0000-000000000003', 'c5100000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000005', 'warden', 'revoked', 'c5000000-0000-0000-0000-000000000001'),
  ('c5400000-0000-0000-0000-000000000004', 'c5100000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000006', 'warden', 'invited', 'c5000000-0000-0000-0000-000000000001'),
  -- Property B: warden.active ALSO has active membership here (multi-property preservation test)
  ('c5400000-0000-0000-0000-000000000005', 'c5100000-0000-0000-0000-000000000002', 'c5000000-0000-0000-0000-000000000003', 'warden', 'active', 'c5000000-0000-0000-0000-000000000002'),
  ('c5400000-0000-0000-0000-000000000006', 'c5100000-0000-0000-0000-000000000002', 'c5000000-0000-0000-0000-000000000008', 'warden', 'active', 'c5000000-0000-0000-0000-000000000002'),
  -- Archived property: active warden member
  ('c5400000-0000-0000-0000-000000000007', 'c5100000-0000-0000-0000-000000000003', 'c5000000-0000-0000-0000-000000000008', 'warden', 'active', 'c5000000-0000-0000-0000-000000000001');

-- Accepted invitation for Bhavna (whose profiles.phone_e164 is NULL -> fallback check)
INSERT INTO app_private.warden_invitations (
  id, property_id, invited_phone_e164, token_hash, status,
  created_by, expires_at, accepted_at, accepted_by
)
VALUES (
  'c5500000-0000-0000-0000-000000000001',
  'c5100000-0000-0000-0000-000000000001',
  '+919811100004',
  repeat('a', 64),
  'accepted',
  'c5000000-0000-0000-0000-000000000001',
  now() + interval '7 days',
  '2026-12-01T10:00:00Z',
  'c5000000-0000-0000-0000-000000000004'
);

-- ----------------------------------------------------------------------------
-- 2. Direct Audit Log Protection (13..16)
-- ----------------------------------------------------------------------------

-- 13
SELECT throws_ok(
  $$INSERT INTO app_private.property_member_audit_logs (
      property_member_id, property_id, target_user_id, action,
      previous_status, new_status, actor_user_id
    ) VALUES (
      'c5400000-0000-0000-0000-000000000001',
      'c5100000-0000-0000-0000-000000000001',
      'c5000000-0000-0000-0000-000000000003',
      'suspended', 'active', 'suspended',
      'c5000000-0000-0000-0000-000000000001'
    )$$,
  '42501',
  NULL,
  'Direct insert into property_member_audit_logs without helper GUC is rejected'
);

-- 14
SELECT throws_ok(
  $$SELECT app_private.append_property_member_audit_log(
      'c5400000-0000-0000-0000-000000000001',
      'c5100000-0000-0000-0000-000000000001',
      'c5000000-0000-0000-0000-000000000003',
      'suspended', 'active', 'suspended',
      'c5000000-0000-0000-0000-000000000001',
      '{"token":"secret"}'::jsonb
    )$$,
  '23514',
  NULL,
  'Audit metadata rejects secret keys like token'
);

-- 15
SELECT throws_ok(
  $$SELECT app_private.append_property_member_audit_log(
      'c5400000-0000-0000-0000-000000000001',
      'c5100000-0000-0000-0000-000000000001',
      'c5000000-0000-0000-0000-000000000003',
      'suspended', 'active', 'suspended',
      'c5000000-0000-0000-0000-000000000001',
      '{"phone_e164":"+919811100003"}'::jsonb
    )$$,
  '23514',
  NULL,
  'Audit metadata rejects PII keys like phone_e164'
);

-- 16: Direct terminal status bypass as postgres trigger check
SELECT throws_ok(
  $$UPDATE public.property_members SET status = 'active' WHERE id = 'c5400000-0000-0000-0000-000000000003'$$,
  '23514',
  NULL,
  'Direct UPDATE cannot reactivate a revoked property_members row'
);

-- ----------------------------------------------------------------------------
-- 3. Unauthenticated & Missing-Sub Rejections (17..22)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE anon;

-- 17
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'anon cannot call list_property_warden_roster'
);

-- 18
SELECT throws_ok(
  $$SELECT public.suspend_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'anon cannot call suspend_warden_membership'
);

-- 19
SELECT throws_ok(
  $$SELECT public.reactivate_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'anon cannot call reactivate_warden_membership'
);

-- 20
SELECT throws_ok(
  $$SELECT public.revoke_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'anon cannot call revoke_warden_membership'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"role":"authenticated"}';

-- 21
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated without sub claim cannot call list_property_warden_roster'
);

-- 22
SELECT throws_ok(
  $$SELECT public.suspend_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated without sub claim cannot call suspend_warden_membership'
);

-- ----------------------------------------------------------------------------
-- 4. Owner A Roster Listing, Safe Projection, Ordering & Bounds (23..30)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 23
SELECT is(
  (SELECT count(*)::int FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001')),
  4,
  'Owner A sees all 4 warden memberships (active, suspended, invited, revoked) for Property A only'
);

-- 24
SELECT results_eq(
  $$SELECT status FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001')$$,
  $$VALUES ('active'::text), ('suspended'::text), ('invited'::text), ('revoked'::text)$$,
  'Roster returns deterministic status order: active, suspended, invited, revoked'
);

-- 25
SELECT is(
  (
    SELECT r.phone_e164 || '|' || COALESCE(r.invitation_accepted_at::text, 'null')
    FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001') AS r
    WHERE r.user_id = 'c5000000-0000-0000-0000-000000000004'
  ),
  '+919811100004|2026-12-01 10:00:00+00',
  'Roster falls back to accepted invitation phone_e164 when profile phone is NULL and returns invitation_accepted_at'
);

-- 26
SELECT is(
  (
    SELECT count(*)::int
    FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001') AS r
    WHERE r.user_id = 'c5000000-0000-0000-0000-000000000001'
       OR r.full_name = 'Tenant One'
  ),
  0,
  'Owner and tenants never appear in warden roster'
);

-- 27
SELECT is(
  (
    SELECT pg_catalog.string_agg(k, ',' ORDER BY k)
    FROM pg_catalog.jsonb_object_keys(
      (SELECT pg_catalog.to_jsonb(r) FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001') AS r LIMIT 1)
    ) AS k
  ),
  'full_name,invitation_accepted_at,invited_by,joined_at,membership_id,phone_e164,property_id,role,status,updated_at,user_id',
  'Roster exposes strictly minimal safe fields (no email, password, metadata, token, or hash)'
);

-- 28
SELECT is(
  (SELECT count(*)::int FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001', 2, 1)),
  2,
  'Roster supports bounded limit and offset pagination'
);

-- 29
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001', 201, 0)$$,
  '23514',
  NULL,
  'Roster rejects limit > 200'
);

-- 30
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001', 10, -1)$$,
  '23514',
  NULL,
  'Roster rejects negative offset'
);

-- ----------------------------------------------------------------------------
-- 5. Cross-Property, Warden & Outsider Isolation (31..40)
-- ----------------------------------------------------------------------------

-- 31: Owner A cannot view Property B roster
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Owner A cannot view Owner B roster'
);

-- 32: Owner A cannot suspend Property B warden
SELECT throws_ok(
  $$SELECT public.suspend_warden_membership('c5100000-0000-0000-0000-000000000002', 'c5400000-0000-0000-0000-000000000006')$$,
  '42501',
  NULL,
  'Owner A cannot suspend warden of Property B'
);

-- 33: Owner A passing Property A id with Property B membership id rejected with 42501
SELECT throws_ok(
  $$SELECT public.revoke_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000006')$$,
  '42501',
  NULL,
  'Mismatched (property_id, membership_id) fails with 42501 anti-probing error'
);

-- 34: Owner A can still read archived property roster
SELECT is(
  (SELECT count(*)::int FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000003')),
  1,
  'Owner A can inspect warden roster of owned archived property'
);

-- 35: Owner A cannot mutate warden membership on archived property
SELECT throws_ok(
  $$SELECT public.suspend_warden_membership('c5100000-0000-0000-0000-000000000003', 'c5400000-0000-0000-0000-000000000007')$$,
  '23514',
  NULL,
  'Owner cannot suspend warden on archived property'
);

-- Active Warden A checks
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 36
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Active warden cannot call list_property_warden_roster'
);

-- 37
SELECT throws_ok(
  $$SELECT public.suspend_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Active warden cannot suspend themselves or peers'
);

-- 38
SELECT throws_ok(
  $$SELECT public.reactivate_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Active warden cannot reactivate suspended peer'
);

-- 39
SELECT throws_ok(
  $$SELECT public.revoke_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Active warden cannot revoke peer'
);

-- Outsider check
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000007","role":"authenticated"}';

-- 40
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster('c5100000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Outsider cannot call list_property_warden_roster'
);

-- ----------------------------------------------------------------------------
-- 6. Suspend -> Multi-Property Access Check -> Repeated Call -> Reactivate (41..50)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 41: Suspend active warden Aarav on Property A
SELECT is(
  (
    SELECT (res->>'previous_status') || '->' || (res->>'status') || '|' || (res->>'changed') || '|' || (res->>'action')
    FROM (
      SELECT public.suspend_warden_membership(
        'c5100000-0000-0000-0000-000000000001',
        'c5400000-0000-0000-0000-000000000001'
      ) AS res
    ) AS s
  ),
  'active->suspended|true|suspended',
  'Owner A suspends active warden Aarav on Property A'
);

-- 42: Repeated suspend is deterministic idempotent no-op (changed = false)
SELECT is(
  (
    SELECT (res->>'status') || '|' || (res->>'changed') || '|' || COALESCE(res->>'audit_log_id', 'null')
    FROM (
      SELECT public.suspend_warden_membership(
        'c5100000-0000-0000-0000-000000000001',
        'c5400000-0000-0000-0000-000000000001'
      ) AS res
    ) AS s
  ),
  'suspended|false|null',
  'Repeated suspend returns changed=false with null audit_log_id'
);

-- Switch to suspended Aarav: loses Property A, KEEPS Property B!
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 43
SELECT results_eq(
  $$SELECT id FROM public.properties ORDER BY id$$,
  $$VALUES ('c5100000-0000-0000-0000-000000000002'::uuid)$$,
  'Suspended warden immediately loses Property A access while retaining active Property B access'
);

-- 44
SELECT results_eq(
  $$SELECT property_id FROM public.buildings ORDER BY property_id$$,
  $$VALUES ('c5100000-0000-0000-0000-000000000002'::uuid)$$,
  'Suspended warden loses Property A operational inventory while keeping Property B inventory'
);

-- 45: Suspended warden cannot reactivate self
SELECT throws_ok(
  $$SELECT public.reactivate_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Suspended warden cannot reactivate themselves'
);

-- Owner A reactivates Aarav
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 46
SELECT is(
  (
    SELECT (res->>'previous_status') || '->' || (res->>'status') || '|' || (res->>'changed') || '|' || (res->>'action')
    FROM (
      SELECT public.reactivate_warden_membership(
        'c5100000-0000-0000-0000-000000000001',
        'c5400000-0000-0000-0000-000000000001'
      ) AS res
    ) AS s
  ),
  'suspended->active|true|reactivated',
  'Owner A reactivates suspended warden Aarav on Property A'
);

-- 47: Repeated reactivate is deterministic idempotent no-op
SELECT is(
  (
    SELECT (res->>'status') || '|' || (res->>'changed')
    FROM (
      SELECT public.reactivate_warden_membership(
        'c5100000-0000-0000-0000-000000000001',
        'c5400000-0000-0000-0000-000000000001'
      ) AS res
    ) AS s
  ),
  'active|false',
  'Repeated reactivate returns changed=false'
);

-- Verify Aarav regains Property A access
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 48
SELECT is(
  (SELECT count(*)::int FROM public.properties),
  2,
  'Reactivated warden regains access to Property A alongside Property B'
);

-- Owner A invalid transition checks on revoked & invited members
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 49
SELECT throws_ok(
  $$SELECT public.reactivate_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000003')$$,
  '23514',
  NULL,
  'Revoked warden membership cannot be reactivated via RPC'
);

-- 50
SELECT throws_ok(
  $$SELECT public.suspend_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000003')$$,
  '23514',
  NULL,
  'Revoked warden membership cannot be suspended via RPC'
);

-- ----------------------------------------------------------------------------
-- 7. Invited Rules, Permanent Revocation & Repeated Revoke (51..57)
-- ----------------------------------------------------------------------------

-- 51
SELECT throws_ok(
  $$SELECT public.reactivate_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000004')$$,
  '23514',
  NULL,
  'Invited membership cannot transition directly to active'
);

-- 52
SELECT throws_ok(
  $$SELECT public.suspend_warden_membership('c5100000-0000-0000-0000-000000000001', 'c5400000-0000-0000-0000-000000000004')$$,
  '23514',
  NULL,
  'Invited membership cannot transition directly to suspended'
);

-- 53: Revoking an invited row is allowed
SELECT is(
  (
    SELECT (res->>'previous_status') || '->' || (res->>'status') || '|' || (res->>'changed')
    FROM (
      SELECT public.revoke_warden_membership(
        'c5100000-0000-0000-0000-000000000001',
        'c5400000-0000-0000-0000-000000000004'
      ) AS res
    ) AS s
  ),
  'invited->revoked|true',
  'Owner A can revoke an invited membership row'
);

-- 54: Revoking an active warden (Aarav) on Property A
SELECT is(
  (
    SELECT (res->>'previous_status') || '->' || (res->>'status') || '|' || (res->>'changed')
    FROM (
      SELECT public.revoke_warden_membership(
        'c5100000-0000-0000-0000-000000000001',
        'c5400000-0000-0000-0000-000000000001'
      ) AS res
    ) AS s
  ),
  'active->revoked|true',
  'Owner A permanently revokes Aarav on Property A'
);

-- 55: Repeated revoke returns changed=false
SELECT is(
  (
    SELECT (res->>'status') || '|' || (res->>'changed')
    FROM (
      SELECT public.revoke_warden_membership(
        'c5100000-0000-0000-0000-000000000001',
        'c5400000-0000-0000-0000-000000000001'
      ) AS res
    ) AS s
  ),
  'revoked|false',
  'Repeated revoke returns changed=false without error'
);

-- 56: Revoking Aarav on Property A preserves Property B access
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT results_eq(
  $$SELECT id FROM public.properties ORDER BY id$$,
  $$VALUES ('c5100000-0000-0000-0000-000000000002'::uuid)$$,
  'Revoked warden loses Property A permanently while retaining Property B access'
);

-- 57: Accepting a new invitation cannot resurrect a revoked membership (Stage 07F guard)
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT set_config(
  'app_test.revoked_reinvite_token',
  (
    public.create_warden_invitation(
      'c5100000-0000-0000-0000-000000000001',
      '+919811100003',
      24
    )->>'token'
  ),
  true
);
SET LOCAL "request.jwt.claims" = '{"sub":"c5000000-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT public.accept_warden_invitation(pg_catalog.current_setting('app_test.revoked_reinvite_token'))$$,
  '23514',
  NULL,
  'accept_warden_invitation refuses to reactivate a revoked membership row'
);

-- ----------------------------------------------------------------------------
-- 8. Audit Log Verification & Immutability (58..62)
-- ----------------------------------------------------------------------------

RESET ROLE;

-- 58: Exact count of audit rows for our transitions (suspend + reactivate + revoke invited + revoke Aarav = 4; repeated calls wrote 0)
SELECT is(
  (
    SELECT count(*)::int
    FROM app_private.property_member_audit_logs
    WHERE property_id = 'c5100000-0000-0000-0000-000000000001'
  ),
  4,
  'Exactly 4 audit rows written for 4 actual state transitions (0 duplicates from repeated calls)'
);

-- 59: Exact ordered sequence of actions for Aarav
SELECT results_eq(
  $$SELECT action || ':' || previous_status || '->' || new_status
    FROM app_private.property_member_audit_logs
    WHERE property_member_id = 'c5400000-0000-0000-0000-000000000001'
    ORDER BY created_at ASC, cmin::text::bigint ASC, id ASC$$,
  $$VALUES
    ('suspended:active->suspended'::text),
    ('reactivated:suspended->active'::text),
    ('revoked:active->revoked'::text)$$,
  'Audit trail captures exact ordered transition history for Aarav'
);

-- 60: Actor recorded accurately
SELECT is(
  (
    SELECT count(*)::int
    FROM app_private.property_member_audit_logs
    WHERE property_id = 'c5100000-0000-0000-0000-000000000001'
      AND actor_user_id = 'c5000000-0000-0000-0000-000000000001'
  ),
  4,
  'All audit entries record Owner A as actor_user_id'
);

-- 61: Audit log cannot be updated
SELECT throws_ok(
  $$UPDATE app_private.property_member_audit_logs SET action = 'revoked' WHERE property_id = 'c5100000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'app_private.property_member_audit_logs rejects UPDATE'
);

-- 62: Audit log cannot be deleted
SELECT throws_ok(
  $$DELETE FROM app_private.property_member_audit_logs WHERE property_id = 'c5100000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'app_private.property_member_audit_logs rejects DELETE'
);

SELECT * FROM finish();

ROLLBACK;
