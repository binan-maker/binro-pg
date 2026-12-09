-- ============================================================================
-- BinRo PG — Stage 13A pgTAP Tests: Agreement Activation Lock Ordering & RPC
-- ============================================================================
-- Validates public.activate_rent_agreement(p_property_id, p_agreement_id):
--   1..2   Function security metadata, grants, and strict Tier 1 -> Tier 7 ->
--          Tier 8 lock-ordering source invariants.
--   3..12  Null validation and role/membership authorization (anon, no-sub,
--          outsider, anti-probing, other-owner, active/suspended/revoked/
--          invited wardens).
--  13..19  Archived property rejection (42501), cross-property / missing-id /
--          closed-status / already-active stale semantics (0 rows -> PGRST116),
--          missing initial term guard (23514), and vacated-stay guard (23514).
--  20..22  Successful activation with updated_by/updated_at audit preservation,
--          repeat-call stale semantics, and post-activation archival block.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(22);

-- ----------------------------------------------------------------------------
-- 1. Metadata, Grants & Strict Tier 1 -> Tier 7 -> Tier 8 Lock Ordering (1..2)
-- ----------------------------------------------------------------------------

-- 1
SELECT is(
  (
    SELECT
      p.provolatile::text || '|' ||
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text || '|' ||
      pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')::text || '|' ||
      (
        pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
        OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'activate_rent_agreement'
  ),
  'v|true|binro_agreement_writer|true|true|false',
  'public.activate_rent_agreement is VOLATILE SECURITY DEFINER owned by binro_agreement_writer with empty search_path and authenticated-only EXECUTE'
);

-- 2
SELECT is(
  (
    SELECT
      pg_catalog.strpos(p.prosrc, 'app_private.lock_property_for_share_for_agreement') > 0
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement') > 0
      AND pg_catalog.strpos(p.prosrc, 'FROM public.rent_agreements AS ra') > 0
      AND pg_catalog.strpos(p.prosrc, 'UPDATE public.rent_agreements AS ra') > 0
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_property_for_share_for_agreement')
          < pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement')
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement')
          < pg_catalog.strpos(p.prosrc, 'FOR UPDATE')
      AND pg_catalog.strpos(p.prosrc, 'FOR UPDATE')
          < pg_catalog.strpos(p.prosrc, 'UPDATE public.rent_agreements AS ra')
      AND (p.prosrc ~* 'app_private\.lock_property_for_share_for_agreement\(p_property_id\)')
      AND (p.prosrc ~* 'app_private\.lock_stay_for_share_for_agreement\(v_stay_id\)')
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS hp
        JOIN pg_catalog.pg_namespace AS hn ON hn.oid = hp.pronamespace
        WHERE hn.nspname = 'app_private'
          AND hp.proname = 'lock_property_for_share_for_agreement'
          AND hp.prosecdef = true
          AND hp.proowner::regrole::text = 'postgres'
          AND (hp.prosrc ~* 'FROM\s+public\.properties[\s\S]*FOR\s+SHARE')
      )
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS hs
        JOIN pg_catalog.pg_namespace AS hn2 ON hn2.oid = hs.pronamespace
        WHERE hn2.nspname = 'app_private'
          AND hs.proname = 'lock_stay_for_share_for_agreement'
          AND hs.prosecdef = true
          AND hs.proowner::regrole::text = 'postgres'
          AND (hs.prosrc ~* 'FROM\s+public\.tenant_stays[\s\S]*FOR\s+SHARE')
      )
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'activate_rent_agreement'
  ),
  true,
  'public.activate_rent_agreement acquires Tier 1 properties FOR SHARE -> Tier 7 tenant_stays FOR SHARE -> Tier 8 rent_agreements FOR UPDATE before UPDATE'
);

-- ----------------------------------------------------------------------------
-- 2. Isolated Fixture Setup
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa13a000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919131000001', '{"full_name":"Owner A13A"}'::jsonb, now(), now()),
  ('aa13a000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919131000002', '{"full_name":"Owner B13A"}'::jsonb, now(), now()),
  ('aa13a000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919131000003', '{"full_name":"Warden Active 13A"}'::jsonb, now(), now()),
  ('aa13a000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919131000004', '{"full_name":"Warden Suspended 13A"}'::jsonb, now(), now()),
  ('aa13a000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', '919131000005', '{"full_name":"Warden Revoked 13A"}'::jsonb, now(), now()),
  ('aa13a000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', '919131000006', '{"full_name":"Warden Invited 13A"}'::jsonb, now(), now()),
  ('aa13a000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', '919131000007', '{"full_name":"Outsider 13A"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('bb13a000-0000-0000-0000-000000000001', 'aa13a000-0000-0000-0000-000000000001', 'PG 13A Active', 'Bengaluru', 'active'),
  ('bb13a000-0000-0000-0000-000000000002', 'aa13a000-0000-0000-0000-000000000001', 'PG 13A Secondary', 'Bengaluru', 'active'),
  ('bb13a000-0000-0000-0000-000000000003', 'aa13a000-0000-0000-0000-000000000001', 'PG 13A Archived', 'Bengaluru', 'active');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb13a000-0000-0000-0000-000000000001', 'aa13a000-0000-0000-0000-000000000003', 'warden', 'active', 'aa13a000-0000-0000-0000-000000000001'),
  ('bb13a000-0000-0000-0000-000000000001', 'aa13a000-0000-0000-0000-000000000004', 'warden', 'suspended', 'aa13a000-0000-0000-0000-000000000001'),
  ('bb13a000-0000-0000-0000-000000000001', 'aa13a000-0000-0000-0000-000000000005', 'warden', 'revoked', 'aa13a000-0000-0000-0000-000000000001'),
  ('bb13a000-0000-0000-0000-000000000001', 'aa13a000-0000-0000-0000-000000000006', 'warden', 'invited', 'aa13a000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc13a000-0000-0000-0000-000000000001', 'bb13a000-0000-0000-0000-000000000001', 'Block 13A', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('cc13a000-0000-0000-0000-000000000002', 'bb13a000-0000-0000-0000-000000000002', 'Block 13A-2', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('cc13a000-0000-0000-0000-000000000003', 'bb13a000-0000-0000-0000-000000000003', 'Block 13A-Arch', true, 'aa13a000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd13a000-0000-0000-0000-000000000001', 'bb13a000-0000-0000-0000-000000000001', 'cc13a000-0000-0000-0000-000000000001', 'F1', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('dd13a000-0000-0000-0000-000000000002', 'bb13a000-0000-0000-0000-000000000002', 'cc13a000-0000-0000-0000-000000000002', 'F1', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('dd13a000-0000-0000-0000-000000000003', 'bb13a000-0000-0000-0000-000000000003', 'cc13a000-0000-0000-0000-000000000003', 'F1', true, 'aa13a000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee13a000-0000-0000-0000-000000000001', 'bb13a000-0000-0000-0000-000000000001', 'dd13a000-0000-0000-0000-000000000001', '101', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('ee13a000-0000-0000-0000-000000000002', 'bb13a000-0000-0000-0000-000000000002', 'dd13a000-0000-0000-0000-000000000002', '201', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('ee13a000-0000-0000-0000-000000000003', 'bb13a000-0000-0000-0000-000000000003', 'dd13a000-0000-0000-0000-000000000003', '301', true, 'aa13a000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  ('ff13a000-0000-0000-0000-000000000001', 'bb13a000-0000-0000-0000-000000000001', 'ee13a000-0000-0000-0000-000000000001', '101-A', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('ff13a000-0000-0000-0000-000000000002', 'bb13a000-0000-0000-0000-000000000001', 'ee13a000-0000-0000-0000-000000000001', '101-B', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('ff13a000-0000-0000-0000-000000000003', 'bb13a000-0000-0000-0000-000000000001', 'ee13a000-0000-0000-0000-000000000001', '101-C', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('ff13a000-0000-0000-0000-000000000004', 'bb13a000-0000-0000-0000-000000000002', 'ee13a000-0000-0000-0000-000000000002', '201-A', true, 'aa13a000-0000-0000-0000-000000000001'),
  ('ff13a000-0000-0000-0000-000000000005', 'bb13a000-0000-0000-0000-000000000003', 'ee13a000-0000-0000-0000-000000000003', '301-A', true, 'aa13a000-0000-0000-0000-000000000001');

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('1113a000-0000-0000-0000-000000000001', 'bb13a000-0000-0000-0000-000000000001', 'Tenant 13A-1', '9813100001', 'aa13a000-0000-0000-0000-000000000001'),
  ('1113a000-0000-0000-0000-000000000002', 'bb13a000-0000-0000-0000-000000000001', 'Tenant 13A-2', '9813100002', 'aa13a000-0000-0000-0000-000000000001'),
  ('1113a000-0000-0000-0000-000000000003', 'bb13a000-0000-0000-0000-000000000001', 'Tenant 13A-3', '9813100003', 'aa13a000-0000-0000-0000-000000000001'),
  ('1113a000-0000-0000-0000-000000000004', 'bb13a000-0000-0000-0000-000000000002', 'Tenant 13A-Sec', '9813100004', 'aa13a000-0000-0000-0000-000000000001'),
  ('1113a000-0000-0000-0000-000000000005', 'bb13a000-0000-0000-0000-000000000003', 'Tenant 13A-Arch', '9813100005', 'aa13a000-0000-0000-0000-000000000001');

-- Historical vacated stay + draft agreement seeded via RPC before archiving PG 13A Archived
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, check_out_date, status, created_by, closed_by)
VALUES
  ('2213a000-0000-0000-0000-000000000005', 'bb13a000-0000-0000-0000-000000000003', '1113a000-0000-0000-0000-000000000005', 'ff13a000-0000-0000-0000-000000000005', DATE '2026-01-01', DATE '2026-01-20', 'vacated', 'aa13a000-0000-0000-0000-000000000001', 'aa13a000-0000-0000-0000-000000000001');

SET LOCAL ROLE binro_agreement_writer;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000001","role":"authenticated"}';
INSERT INTO public.rent_agreements (id, property_id, tenant_id, stay_id, agreement_number, billing_cycle, start_date, due_day, status, created_by, updated_by)
VALUES
  ('3313a000-0000-0000-0000-000000000099', 'bb13a000-0000-0000-0000-000000000003', '1113a000-0000-0000-0000-000000000005', '2213a000-0000-0000-0000-000000000005', '13A-ARCH-DRAFT', 'monthly', DATE '2026-01-01', 5, 'draft', 'aa13a000-0000-0000-0000-000000000001', 'aa13a000-0000-0000-0000-000000000001');
RESET ROLE;

UPDATE public.properties
SET status = 'archived'
WHERE id = 'bb13a000-0000-0000-0000-000000000003';

-- Active operational fixtures as Owner A13A
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000001","role":"authenticated"}';

INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('2213a000-0000-0000-0000-000000000001', 'bb13a000-0000-0000-0000-000000000001', '1113a000-0000-0000-0000-000000000001', 'ff13a000-0000-0000-0000-000000000001', DATE '2026-02-01', 'active', 'aa13a000-0000-0000-0000-000000000001'),
  ('2213a000-0000-0000-0000-000000000002', 'bb13a000-0000-0000-0000-000000000001', '1113a000-0000-0000-0000-000000000002', 'ff13a000-0000-0000-0000-000000000002', DATE '2026-02-01', 'active', 'aa13a000-0000-0000-0000-000000000001'),
  ('2213a000-0000-0000-0000-000000000003', 'bb13a000-0000-0000-0000-000000000001', '1113a000-0000-0000-0000-000000000003', 'ff13a000-0000-0000-0000-000000000003', DATE '2026-02-01', 'active', 'aa13a000-0000-0000-0000-000000000001'),
  ('2213a000-0000-0000-0000-000000000004', 'bb13a000-0000-0000-0000-000000000002', '1113a000-0000-0000-0000-000000000004', 'ff13a000-0000-0000-0000-000000000004', DATE '2026-02-01', 'active', 'aa13a000-0000-0000-0000-000000000001');

DO $seed_agreements$
DECLARE
  v_ag_draft uuid;
  v_ag_sec uuid;
BEGIN
  v_ag_draft := public.create_rent_agreement(
    'bb13a000-0000-0000-0000-000000000001',
    '2213a000-0000-0000-0000-000000000001',
    'monthly',
    DATE '2026-02-01',
    1200000,
    5,
    NULL,
    '13A-DRAFT-1',
    false
  );
  PERFORM pg_catalog.set_config('binro_test.s13a_ag_draft', v_ag_draft::text, true);

  v_ag_sec := public.create_rent_agreement(
    'bb13a000-0000-0000-0000-000000000002',
    '2213a000-0000-0000-0000-000000000004',
    'monthly',
    DATE '2026-02-01',
    1000000,
    5,
    NULL,
    '13A-SEC-DRAFT',
    false
  );
  PERFORM pg_catalog.set_config('binro_test.s13a_ag_sec', v_ag_sec::text, true);
END $seed_agreements$;

-- Draft without initial rent term (tests guard_rent_agreement_write_trg inside RPC)
RESET ROLE;
SET LOCAL ROLE binro_agreement_writer;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000001","role":"authenticated"}';
INSERT INTO public.rent_agreements (id, property_id, tenant_id, stay_id, agreement_number, billing_cycle, start_date, due_day, status, created_by, updated_by)
VALUES (
  '3313a000-0000-0000-0000-000000000002',
  'bb13a000-0000-0000-0000-000000000001',
  '1113a000-0000-0000-0000-000000000002',
  '2213a000-0000-0000-0000-000000000002',
  '13A-NO-TERM',
  'monthly',
  DATE '2026-02-01',
  5,
  'draft',
  'aa13a000-0000-0000-0000-000000000001',
  'aa13a000-0000-0000-0000-000000000001'
);
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Defensive vacated-stay draft (disabling checkout sync trigger only for setup)
DO $seed_vacated_draft$
DECLARE
  v_ag_vac uuid;
BEGIN
  v_ag_vac := public.create_rent_agreement(
    'bb13a000-0000-0000-0000-000000000001',
    '2213a000-0000-0000-0000-000000000003',
    'monthly',
    DATE '2026-02-01',
    1100000,
    5,
    NULL,
    '13A-VAC-DRAFT',
    false
  );
  PERFORM pg_catalog.set_config('binro_test.s13a_ag_vac', v_ag_vac::text, true);
END $seed_vacated_draft$;

RESET ROLE;
ALTER TABLE public.tenant_stays DISABLE TRIGGER sync_rent_agreement_on_stay_close_trg;
UPDATE public.tenant_stays
SET status = 'vacated', check_out_date = DATE '2026-02-15', closed_by = 'aa13a000-0000-0000-0000-000000000001'
WHERE id = '2213a000-0000-0000-0000-000000000003';
ALTER TABLE public.tenant_stays ENABLE TRIGGER sync_rent_agreement_on_stay_close_trg;

-- ----------------------------------------------------------------------------
-- 3. Parameter Validation & Authorization Checks (3..12)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 3
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', NULL)$$,
  '23514',
  'property_id and agreement_id are required',
  'Null agreement_id throws check_violation (23514)'
);

-- 4
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  NULL,
  'anon role is denied EXECUTE on activate_rent_agreement (42501)'
);

-- 5
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  'Authentication required',
  'authenticated caller without JWT sub is denied (42501)'
);

-- 6: Outsider denied
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Outsider cannot activate draft agreement (42501)'
);

-- 7: Anti-probing on non-existent agreement ID
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', '99999999-9999-4999-8999-999999999999')$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Outsider calling activate_rent_agreement with non-existent agreement UUID receives identical 42501'
);

-- 8: Other property owner denied
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Other property owner cannot activate Property A draft agreement (42501)'
);

-- 9: Active warden denied
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Active warden cannot activate draft rent agreement (42501)'
);

-- 10: Suspended warden denied
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Suspended warden cannot activate draft rent agreement (42501)'
);

-- 11: Revoked warden denied
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Revoked warden cannot activate draft rent agreement (42501)'
);

-- 12: Invited warden denied
SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000006","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Invited warden cannot activate draft rent agreement (42501)'
);

-- ----------------------------------------------------------------------------
-- 4. Property Status, Stale-Record & Agreement Business Rules (13..19)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa13a000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 13: Archived property blocks activation even for its owner (42501)
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000003', '3313a000-0000-0000-0000-000000000099')$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Owner cannot activate a draft agreement on an archived property (42501)'
);

-- 14: Cross-property scope (Property A owner passing Property A2 agreement) returns 0 rows cleanly
SELECT is(
  (
    SELECT count(*)::text || '|' || (
      SELECT status
      FROM public.rent_agreements
      WHERE id = pg_catalog.current_setting('binro_test.s13a_ag_sec', true)::uuid
    )
    FROM public.activate_rent_agreement(
      'bb13a000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13a_ag_sec', true)::uuid
    )
  ),
  '0|draft',
  'Cross-property agreement UUID returns 0 rows cleanly without mutating the target agreement'
);

-- 15: Missing agreement UUID on active property returns 0 rows (PostgREST PGRST116 parity)
SELECT is(
  (
    SELECT count(*)::int
    FROM public.activate_rent_agreement(
      'bb13a000-0000-0000-0000-000000000001',
      '99999999-9999-4999-8999-999999999999'
    )
  ),
  0,
  'Non-existent agreement UUID on active property returns 0 rows'
);

-- 16: Missing initial rent term matching start_date still rejected by guard_rent_agreement_write_trg (23514)
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', '3313a000-0000-0000-0000-000000000002')$$,
  '23514',
  'Rent agreement requires an initial rent term with effective_from equal to start_date',
  'Draft missing initial rent term is rejected by guard_rent_agreement_write_trg (23514)'
);

-- 17: Vacated stay blocks activation with 23514
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13a000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13a_ag_vac', true)::uuid)$$,
  '23514',
  'Active rent agreements require an active tenant stay',
  'Draft agreement attached to a vacated stay is rejected with 23514'
);

-- Cancel the vacated-stay draft and test closed-status stale behavior
SELECT * FROM public.cancel_draft_rent_agreement(
  'bb13a000-0000-0000-0000-000000000001',
  pg_catalog.current_setting('binro_test.s13a_ag_vac', true)::uuid
);

-- 18: Cancelled agreement returns 0 rows cleanly (simulates post-checkout stale activation -> PGRST116)
SELECT is(
  (
    SELECT count(*)::text || '|' || (
      SELECT status
      FROM public.rent_agreements
      WHERE id = pg_catalog.current_setting('binro_test.s13a_ag_vac', true)::uuid
    )
    FROM public.activate_rent_agreement(
      'bb13a000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13a_ag_vac', true)::uuid
    )
  ),
  '0|cancelled',
  'Cancelled agreement returns 0 rows cleanly (stale_record / PGRST116) and stays cancelled'
);

-- Seed an ended agreement on PG 13A Secondary via activate -> end lifecycle
DO $ended_ag$
DECLARE
  v_ag_end uuid;
BEGIN
  v_ag_end := (
    SELECT id
    FROM public.activate_rent_agreement(
      'bb13a000-0000-0000-0000-000000000002',
      pg_catalog.current_setting('binro_test.s13a_ag_sec', true)::uuid
    )
  );
  PERFORM *
  FROM public.end_rent_agreement(
    'bb13a000-0000-0000-0000-000000000002',
    v_ag_end,
    DATE '2026-02-15'
  );
END $ended_ag$;

-- 19: Ended agreement returns 0 rows cleanly
SELECT is(
  (
    SELECT count(*)::text || '|' || (
      SELECT status
      FROM public.rent_agreements
      WHERE id = pg_catalog.current_setting('binro_test.s13a_ag_sec', true)::uuid
    )
    FROM public.activate_rent_agreement(
      'bb13a000-0000-0000-0000-000000000002',
      pg_catalog.current_setting('binro_test.s13a_ag_sec', true)::uuid
    )
  ),
  '0|ended',
  'Ended agreement returns 0 rows cleanly and stays ended'
);

-- ----------------------------------------------------------------------------
-- 5. Successful Activation, Audit Columns & Archival Guard Synergy (20..22)
-- ----------------------------------------------------------------------------

-- 20: Owner activates valid draft agreement and preserves audit columns
SELECT is(
  (
    SELECT
      r.status || '|' ||
      (r.updated_by = 'aa13a000-0000-0000-0000-000000000001')::text || '|' ||
      (r.updated_at >= r.created_at)::text
    FROM public.activate_rent_agreement(
      'bb13a000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid
    ) AS r
  ),
  'active|true|true',
  'Owner activates draft rent agreement cleanly via activate_rent_agreement() with audit fields preserved'
);

-- 21: Repeat invocation on already-active agreement returns 0 rows cleanly
SELECT is(
  (
    SELECT count(*)::text || '|' || (
      SELECT status
      FROM public.rent_agreements
      WHERE id = pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid
    )
    FROM public.activate_rent_agreement(
      'bb13a000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13a_ag_draft', true)::uuid
    )
  ),
  '0|active',
  'Already-active agreement returns 0 rows on repeat call without mutating status'
);

-- 22: Property archival is blocked after activation
SELECT throws_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb13a000-0000-0000-0000-000000000001'$$,
  '23514',
  'Cannot archive property while active tenant stays, active rent agreements exist',
  'Property archival is blocked after activate_rent_agreement transitions draft to active'
);

SELECT * FROM finish();

ROLLBACK;
