-- ============================================================================
-- BinRo PG — Stage 13 pgTAP Tests: Property Archival Guard & Lock Ordering
-- ============================================================================
-- Covers all 12 required Stage 13 database verification cases:
--   1. Archiving blocked when an active tenant stay exists (23514).
--   2. Archiving blocked when an active rent agreement exists (23514).
--   3. Archiving blocked when an open security deposit exists (23514).
--   4. Archiving succeeds when stays are closed, agreements are ended/cancelled,
--      and deposits are settled.
--   5. Property reactivation (archived -> active) remains allowed.
--   6. Non-owner denied (anon, outsider, and other-owner blocked).
--   7. Warden denied (cannot archive or reactivate properties).
--   8. Cross-property isolation (active records on Property A2 / Property B
--      do not block archiving Property A).
--   9. Failed archival transitions do not mutate records.
--  10. Stable, expected SQLSTATE (23514) and error message behavior.
--  11. Existing owner and warden permissions remain unchanged.
--  12. create_rent_agreement() Tier 1 FOR SHARE lock order and trigger security
--      metadata work cleanly without deadlocks or permission regressions.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(30);

-- ----------------------------------------------------------------------------
-- 1. Trigger, Function Security & Lock-Order Metadata (1..5)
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
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'guard_property_archival'
  ),
  'v|true|postgres|true',
  'app_private.guard_property_archival is VOLATILE SECURITY DEFINER owned by postgres with empty search_path'
);

-- 2
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      OR pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'guard_property_archival'
  ),
  false,
  'app_private.guard_property_archival revokes EXECUTE from PUBLIC, anon, and authenticated'
);

-- 3
SELECT is(
  (
    SELECT
      ((t.tgtype & 2) = 2)::text || '|' ||
      ((t.tgtype & 16) = 16)::text || '|' ||
      ((t.tgtype & 1) = 1)::text || '|' ||
      t.tgenabled::text || '|' ||
      p.proname::text
    FROM pg_catalog.pg_trigger AS t
    JOIN pg_catalog.pg_class AS c ON c.oid = t.tgrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_proc AS p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'properties'
      AND t.tgname = 'guard_property_archival_trg'
      AND NOT t.tgisinternal
  ),
  'true|true|true|O|guard_property_archival',
  'guard_property_archival_trg is an enabled BEFORE UPDATE row trigger on public.properties'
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
      )::text || '|' ||
      pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')::text || '|' ||
      (
        pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
        OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      )::text || '|' ||
      (p.prosrc ~* 'app_private\.lock_property_for_share_for_agreement\(p_property_id\)')::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc AS hp
        JOIN pg_catalog.pg_namespace AS hn ON hn.oid = hp.pronamespace
        WHERE hn.nspname = 'app_private'
          AND hp.proname = 'lock_property_for_share_for_agreement'
          AND hp.prosecdef = true
          AND hp.proowner::regrole::text = 'postgres'
          AND (hp.prosrc ~* 'FROM\s+public\.properties\s+AS\s+p[\s\S]*FOR\s+SHARE')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'create_rent_agreement'
  ),
  'true|binro_agreement_writer|true|true|false|true|true',
  'public.create_rent_agreement uses SECURITY DEFINER (owned by binro_agreement_writer) and acquires Tier 1 properties FOR SHARE via postgres helper'
);

-- 5
SELECT is(
  (
    SELECT
      pg_catalog.strpos(p.prosrc, 'app_private.lock_property_for_share_for_agreement') > 0
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement') > 0
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_property_for_share_for_agreement')
          < pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement')
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'create_rent_agreement'
  ),
  true,
  'public.create_rent_agreement locks Tier 1 public.properties before locking Tier 7 public.tenant_stays'
);

-- ----------------------------------------------------------------------------
-- 2. Isolated Fixture Setup (Properties A13, B13, and A13-Secondary)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa130000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919130000001', '{"full_name":"Owner A13"}'::jsonb, now(), now()),
  ('aa130000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919130000002', '{"full_name":"Owner B13"}'::jsonb, now(), now()),
  ('aa130000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919130000003', '{"full_name":"Warden A13"}'::jsonb, now(), now()),
  ('aa130000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919130000004', '{"full_name":"Outsider 13"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('bb130000-0000-0000-0000-000000000001', 'aa130000-0000-0000-0000-000000000001', 'PG 13 Alpha', 'Bengaluru', 'active'),
  ('bb130000-0000-0000-0000-000000000002', 'aa130000-0000-0000-0000-000000000002', 'PG 13 Beta', 'Pune', 'active'),
  ('bb130000-0000-0000-0000-000000000003', 'aa130000-0000-0000-0000-000000000001', 'PG 13 Alpha Secondary', 'Bengaluru', 'active');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb130000-0000-0000-0000-000000000001', 'aa130000-0000-0000-0000-000000000003', 'warden', 'active', 'aa130000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc130000-0000-0000-0000-000000000001', 'bb130000-0000-0000-0000-000000000001', 'Block A13', true, 'aa130000-0000-0000-0000-000000000001'),
  ('cc130000-0000-0000-0000-000000000002', 'bb130000-0000-0000-0000-000000000002', 'Block B13', true, 'aa130000-0000-0000-0000-000000000002'),
  ('cc130000-0000-0000-0000-000000000003', 'bb130000-0000-0000-0000-000000000003', 'Block A13-2', true, 'aa130000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd130000-0000-0000-0000-000000000001', 'bb130000-0000-0000-0000-000000000001', 'cc130000-0000-0000-0000-000000000001', 'F1', true, 'aa130000-0000-0000-0000-000000000001'),
  ('dd130000-0000-0000-0000-000000000002', 'bb130000-0000-0000-0000-000000000002', 'cc130000-0000-0000-0000-000000000002', 'F1', true, 'aa130000-0000-0000-0000-000000000002'),
  ('dd130000-0000-0000-0000-000000000003', 'bb130000-0000-0000-0000-000000000003', 'cc130000-0000-0000-0000-000000000003', 'F1', true, 'aa130000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee130000-0000-0000-0000-000000000001', 'bb130000-0000-0000-0000-000000000001', 'dd130000-0000-0000-0000-000000000001', '101', true, 'aa130000-0000-0000-0000-000000000001'),
  ('ee130000-0000-0000-0000-000000000002', 'bb130000-0000-0000-0000-000000000002', 'dd130000-0000-0000-0000-000000000002', '201', true, 'aa130000-0000-0000-0000-000000000002'),
  ('ee130000-0000-0000-0000-000000000003', 'bb130000-0000-0000-0000-000000000003', 'dd130000-0000-0000-0000-000000000003', '301', true, 'aa130000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  ('ff130000-0000-0000-0000-000000000001', 'bb130000-0000-0000-0000-000000000001', 'ee130000-0000-0000-0000-000000000001', '101-A', true, 'aa130000-0000-0000-0000-000000000001'),
  ('ff130000-0000-0000-0000-000000000002', 'bb130000-0000-0000-0000-000000000001', 'ee130000-0000-0000-0000-000000000001', '101-B', true, 'aa130000-0000-0000-0000-000000000001'),
  ('ff130000-0000-0000-0000-000000000003', 'bb130000-0000-0000-0000-000000000002', 'ee130000-0000-0000-0000-000000000002', '201-A', true, 'aa130000-0000-0000-0000-000000000002'),
  ('ff130000-0000-0000-0000-000000000004', 'bb130000-0000-0000-0000-000000000003', 'ee130000-0000-0000-0000-000000000003', '301-A', true, 'aa130000-0000-0000-0000-000000000001');

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('11130000-0000-0000-0000-000000000001', 'bb130000-0000-0000-0000-000000000001', 'Tenant A13-1', '9813000001', 'aa130000-0000-0000-0000-000000000001'),
  ('11130000-0000-0000-0000-000000000002', 'bb130000-0000-0000-0000-000000000001', 'Tenant A13-2', '9813000002', 'aa130000-0000-0000-0000-000000000001'),
  ('11130000-0000-0000-0000-000000000003', 'bb130000-0000-0000-0000-000000000002', 'Tenant B13-1', '9813000003', 'aa130000-0000-0000-0000-000000000002'),
  ('11130000-0000-0000-0000-000000000004', 'bb130000-0000-0000-0000-000000000003', 'Tenant A13-Sec', '9813000004', 'aa130000-0000-0000-0000-000000000001');

-- Seed active operational records on Property B13 (Owner B13) & Property A13 Secondary (Owner A13)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000002","role":"authenticated"}';
DO $seed_b$
DECLARE
  v_ag_b uuid;
  v_dep_b uuid;
BEGIN
  INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
  VALUES ('22130000-0000-0000-0000-000000000003', 'bb130000-0000-0000-0000-000000000002', '11130000-0000-0000-0000-000000000003', 'ff130000-0000-0000-0000-000000000003', DATE '2026-01-01', 'active', 'aa130000-0000-0000-0000-000000000002');

  v_ag_b := public.create_rent_agreement('bb130000-0000-0000-0000-000000000002', '22130000-0000-0000-0000-000000000003', 'monthly', DATE '2026-01-01', 1000000, 5, NULL, 'B13-AGR-01', true);
  v_dep_b := public.create_security_deposit('22130000-0000-0000-0000-000000000003', 500000);
END $seed_b$;

SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}';
DO $seed_a_sec$
DECLARE
  v_ag_sec uuid;
  v_dep_sec uuid;
BEGIN
  INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
  VALUES ('22130000-0000-0000-0000-000000000004', 'bb130000-0000-0000-0000-000000000003', '11130000-0000-0000-0000-000000000004', 'ff130000-0000-0000-0000-000000000004', DATE '2026-01-01', 'active', 'aa130000-0000-0000-0000-000000000001');

  v_ag_sec := public.create_rent_agreement('bb130000-0000-0000-0000-000000000003', '22130000-0000-0000-0000-000000000004', 'monthly', DATE '2026-01-01', 1000000, 5, NULL, 'A13-SEC-01', true);
  v_dep_sec := public.create_security_deposit('22130000-0000-0000-0000-000000000004', 500000);
END $seed_a_sec$;

-- Activate a stay on PG 13 Alpha (no agreement or deposit yet)
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES ('22130000-0000-0000-0000-000000000001', 'bb130000-0000-0000-0000-000000000001', '11130000-0000-0000-0000-000000000001', 'ff130000-0000-0000-0000-000000000001', DATE '2026-01-01', 'active', 'aa130000-0000-0000-0000-000000000001');

-- ----------------------------------------------------------------------------
-- 3. Guard Rejections: Stay, Agreement, Deposit & Non-Mutation (6..15)
-- ----------------------------------------------------------------------------

-- 6: Active stay blocks archival with stable SQLSTATE and message
SELECT throws_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  '23514',
  'Cannot archive property while active tenant stays exist',
  'Archival rejected when an active tenant stay exists'
);

-- 7: Failed archival does not mutate property or stay records
SELECT is(
  (
    SELECT p.status || '|' || ts.status
    FROM public.properties AS p
    JOIN public.tenant_stays AS ts ON ts.property_id = p.id
    WHERE p.id = 'bb130000-0000-0000-0000-000000000001'
      AND ts.id = '22130000-0000-0000-0000-000000000001'
  ),
  'active|active',
  'Failed archival leaves property and active stay unmodified'
);

-- 8: Non-status property metadata update remains allowed while active records exist
SELECT lives_ok(
  $$UPDATE public.properties SET name = 'PG 13 Alpha Updated' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  'Owner retains ability to edit property metadata while active stay exists'
);

-- 9: Owner creates active rent agreement via hardened create_rent_agreement()
SELECT lives_ok(
  $$
    DO $ag$
    DECLARE
      v_ag uuid;
    BEGIN
      v_ag := public.create_rent_agreement(
        'bb130000-0000-0000-0000-000000000001',
        '22130000-0000-0000-0000-000000000001',
        'monthly',
        DATE '2026-01-01',
        1200000,
        5,
        NULL,
        'A13-AGR-01',
        true
      );
      PERFORM pg_catalog.set_config('binro_test.s13_ag1', v_ag::text, true);
    END $ag$
  $$,
  'Owner creates active rent agreement cleanly via create_rent_agreement()'
);

-- 10: Active stay + active rent agreement block archival with both reasons
SELECT throws_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  '23514',
  'Cannot archive property while active tenant stays, active rent agreements exist',
  'Archival rejected when active stay and active rent agreement exist'
);

-- 11: Add open security deposit -> all three conditions reported cleanly
SELECT lives_ok(
  $$
    DO $dep$
    DECLARE
      v_dep uuid;
    BEGIN
      v_dep := public.create_security_deposit('22130000-0000-0000-0000-000000000001', 500000);
      PERFORM pg_catalog.set_config('binro_test.s13_dep1', v_dep::text, true);
    END $dep$
  $$,
  'Owner creates open security deposit on active stay'
);

-- 12
SELECT throws_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  '23514',
  'Cannot archive property while active tenant stays, active rent agreements, open security deposits exist',
  'Archival rejected with all three reasons when stay, agreement, and deposit are active/open'
);

-- 13: Close stay (auto-ending agreement) -> open security deposit alone blocks archival
UPDATE public.tenant_stays
SET status = 'vacated', check_out_date = DATE '2026-02-01'
WHERE id = '22130000-0000-0000-0000-000000000001';

SELECT throws_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  '23514',
  'Cannot archive property while open security deposits exist',
  'Archival rejected when only an open security deposit remains after checkout'
);

-- 14: Failed deposit-only archival leaves property active and deposit open
SELECT is(
  (
    SELECT p.status || '|' || sd.status
    FROM public.properties AS p
    JOIN public.security_deposits AS sd ON sd.property_id = p.id
    WHERE p.id = 'bb130000-0000-0000-0000-000000000001'
      AND sd.id = pg_catalog.current_setting('binro_test.s13_dep1', true)::uuid
  ),
  'active|open',
  'Failed archival leaves property active and security deposit open'
);

-- Settle deposit so PG 13 Alpha has zero active/open blocking records
SELECT public.settle_security_deposit(
  pg_catalog.current_setting('binro_test.s13_dep1', true)::uuid,
  'Settled with zero balance'
);

-- 15: Isolated active rent agreement alone (defense-in-depth with zero active stays) blocks archival
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES ('22130000-0000-0000-0000-000000000002', 'bb130000-0000-0000-0000-000000000001', '11130000-0000-0000-0000-000000000002', 'ff130000-0000-0000-0000-000000000002', DATE '2026-02-01', 'active', 'aa130000-0000-0000-0000-000000000001');

DO $iso_ag$
DECLARE
  v_ag_iso uuid;
BEGIN
  v_ag_iso := public.create_rent_agreement(
    'bb130000-0000-0000-0000-000000000001',
    '22130000-0000-0000-0000-000000000002',
    'monthly',
    DATE '2026-02-01',
    1100000,
    5,
    NULL,
    'A13-AGR-ISO',
    true
  );
  PERFORM pg_catalog.set_config('binro_test.s13_ag_iso', v_ag_iso::text, true);
END $iso_ag$;

RESET ROLE;
CREATE FUNCTION pg_temp.s12_isolated_agreement_archival_guard()
RETURNS SETOF text
LANGUAGE plpgsql
AS $fn_s12_guard$
DECLARE
  v_can_disable_trg boolean;
BEGIN
  SELECT (
    COALESCE(r.rolsuper, false)
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'tenant_stays'
        AND pg_catalog.pg_has_role(current_user, c.relowner, 'USAGE')
    )
  )
  INTO v_can_disable_trg
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  IF v_can_disable_trg THEN
    ALTER TABLE public.tenant_stays DISABLE TRIGGER sync_rent_agreement_on_stay_close_trg;
    UPDATE public.tenant_stays
    SET status = 'vacated', check_out_date = DATE '2026-02-15', closed_by = 'aa130000-0000-0000-0000-000000000001'
    WHERE id = '22130000-0000-0000-0000-000000000002';
    ALTER TABLE public.tenant_stays ENABLE TRIGGER sync_rent_agreement_on_stay_close_trg;

    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}';

    RETURN NEXT extensions.throws_ok(
      $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
      '23514',
      'Cannot archive property while active rent agreements exist',
      'Archival rejected when only an active rent agreement exists (defense-in-depth)'
    );

    PERFORM * FROM public.end_rent_agreement(
      'bb130000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13_ag_iso', true)::uuid,
      DATE '2026-02-15'
    );
  ELSE
    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}';

    UPDATE public.tenant_stays
    SET status = 'vacated', check_out_date = DATE '2026-02-15'
    WHERE id = '22130000-0000-0000-0000-000000000002';

    RETURN NEXT extensions.skip(
      'Defense-in-depth isolated active-agreement staging requires tenant_stays owner or superuser',
      1
    );
  END IF;
END;
$fn_s12_guard$;

SELECT * FROM pg_temp.s12_isolated_agreement_archival_guard();

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}';

-- ----------------------------------------------------------------------------
-- 4. Clean Archival, Cross-Property Isolation & Reactivation (16..20)
-- ----------------------------------------------------------------------------

-- 16: Clean archival succeeds even while PG 13 A2 (same owner) and PG 13 B (other owner)
--     still have active stays, active agreements, and open deposits
SELECT lives_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  'Owner archives PG 13 Alpha after closing stays/agreements and settling deposits despite active records on other properties'
);

-- 17: Cross-property active records remain completely untouched (inspecting Owner B13's stay under Owner B13's authenticated JWT context while verifying Owner A13 cannot read it)
DO $s12_inspect_beta$
DECLARE
  v_owner_a_hidden boolean;
  v_beta_stay_status text;
BEGIN
  SELECT (SELECT status FROM public.tenant_stays WHERE id = '22130000-0000-0000-0000-000000000003') IS NULL
  INTO v_owner_a_hidden;

  IF NOT COALESCE(v_owner_a_hidden, false) THEN
    RAISE EXCEPTION 'RLS isolation check failed: Owner A13 saw Owner B13 stay';
  END IF;

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    '{"sub":"aa130000-0000-0000-0000-000000000002","role":"authenticated"}',
    true
  );

  SELECT status
  INTO v_beta_stay_status
  FROM public.tenant_stays
  WHERE id = '22130000-0000-0000-0000-000000000003';

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}',
    true
  );

  PERFORM pg_catalog.set_config('binro_test.s12_beta_stay_status', COALESCE(v_beta_stay_status, 'NULL'), true);
END $s12_inspect_beta$;

SELECT is(
  (
    SELECT
      (SELECT status FROM public.properties WHERE id = 'bb130000-0000-0000-0000-000000000001')
      || '|' || (SELECT status FROM public.properties WHERE id = 'bb130000-0000-0000-0000-000000000003')
      || '|' || (SELECT status FROM public.tenant_stays WHERE id = '22130000-0000-0000-0000-000000000004')
      || '|' || (SELECT status FROM public.rent_agreements WHERE property_id = 'bb130000-0000-0000-0000-000000000003')
      || '|' || (SELECT status FROM public.security_deposits WHERE property_id = 'bb130000-0000-0000-0000-000000000003')
      || '|' || pg_catalog.current_setting('binro_test.s12_beta_stay_status', true)
  ),
  'archived|active|active|active|open|active',
  'PG 13 Alpha is archived while PG 13 Alpha Secondary and PG 13 Beta remain active with active operational records'
);

-- 18: Archived property blocks create_rent_agreement() even for its owner (42501)
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb130000-0000-0000-0000-000000000001', '22130000-0000-0000-0000-000000000001', 'monthly', DATE '2026-03-01', 1000000)$$,
  '42501',
  NULL,
  'create_rent_agreement rejects calls targeting an archived property'
);

-- 19: Owner can reactivate an archived property (archived -> active)
SELECT lives_ok(
  $$UPDATE public.properties SET status = 'active' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  'Owner can reactivate an archived property back to active'
);

-- 20: Historical records remain preserved across archive -> reactivate roundtrip
SELECT is(
  (
    SELECT
      p.status
      || '|' || (SELECT count(*)::text FROM public.tenant_stays WHERE property_id = p.id)
      || '|' || (SELECT count(*)::text FROM public.rent_agreements WHERE property_id = p.id)
      || '|' || (SELECT count(*)::text FROM public.security_deposits WHERE property_id = p.id)
    FROM public.properties AS p
    WHERE p.id = 'bb130000-0000-0000-0000-000000000001'
  ),
  'active|2|2|1',
  'Reactivated property preserves all historical stays, agreements, and deposits'
);

-- ----------------------------------------------------------------------------
-- 5. Authorization, Warden Permissions & Role Isolation (21..30)
-- ----------------------------------------------------------------------------

-- Active Warden A13 permissions remain intact on active property, but cannot archive/reactivate
SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 21: Warden can read active property and create a tenant
SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164)
    VALUES ('11130000-0000-0000-0000-000000000005', 'bb130000-0000-0000-0000-000000000001', 'Warden Added Tenant', '9813000005')
  $$,
  'Active warden retains tenant creation permissions on active property'
);

-- 22: Warden cannot archive property (0 rows updated via owner-only RLS)
WITH updated AS (
  UPDATE public.properties
  SET status = 'archived'
  WHERE id = 'bb130000-0000-0000-0000-000000000001'
  RETURNING id
)
SELECT is(
  (SELECT count(*)::text || '|' || (SELECT status FROM public.properties WHERE id = 'bb130000-0000-0000-0000-000000000001') FROM updated),
  '0|active',
  'Active warden cannot archive property'
);

-- 23: Warden cannot call create_rent_agreement()
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb130000-0000-0000-0000-000000000001', '22130000-0000-0000-0000-000000000001', 'monthly', DATE '2026-03-01', 1000000)$$,
  '42501',
  NULL,
  'Active warden cannot call create_rent_agreement()'
);

-- 24: Warden check-in succeeds on active property, and then Owner archival is blocked
SELECT lives_ok(
  $$
    INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date)
    VALUES ('22130000-0000-0000-0000-000000000005', 'bb130000-0000-0000-0000-000000000001', '11130000-0000-0000-0000-000000000005', 'ff130000-0000-0000-0000-000000000001', DATE '2026-03-01')
  $$,
  'Active warden retains stay check-in permissions on active property'
);

-- Check out the warden-created stay so non-owner checks test clean archival isolation
UPDATE public.tenant_stays
SET status = 'vacated', check_out_date = DATE '2026-03-02'
WHERE id = '22130000-0000-0000-0000-000000000005';

-- 25: Unrelated Owner B13 cannot archive or read PG 13 Alpha; inspect untouched property under Owner A13's authenticated JWT context
SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000002","role":"authenticated"}';
DO $s12_owner_b_archive_attempt$
DECLARE
  v_updated_count integer;
  v_owner_b_hidden boolean;
BEGIN
  WITH updated AS (
    UPDATE public.properties
    SET status = 'archived'
    WHERE id = 'bb130000-0000-0000-0000-000000000001'
    RETURNING id
  )
  SELECT count(*)::int INTO v_updated_count FROM updated;

  SELECT (SELECT owner_user_id FROM public.properties WHERE id = 'bb130000-0000-0000-0000-000000000001') IS NULL
  INTO v_owner_b_hidden;

  IF NOT COALESCE(v_owner_b_hidden, false) THEN
    RAISE EXCEPTION 'RLS isolation check failed: Owner B13 saw Owner A13 property';
  END IF;

  PERFORM pg_catalog.set_config('binro_test.s12_t25_updated_count', v_updated_count::text, true);
END $s12_owner_b_archive_attempt$;

SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT is(
  (
    SELECT
      pg_catalog.current_setting('binro_test.s12_t25_updated_count', true)
      || '|' || (
        SELECT (owner_user_id = 'aa130000-0000-0000-0000-000000000001' AND status = 'active')::text
        FROM public.properties
        WHERE id = 'bb130000-0000-0000-0000-000000000001'
      )
  ),
  '0|true',
  'Unrelated Owner B13 cannot archive PG 13 Alpha'
);

-- 26: Unrelated Outsider13 cannot archive PG 13 Alpha
SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000004","role":"authenticated"}';
WITH updated AS (
  UPDATE public.properties
  SET status = 'archived'
  WHERE id = 'bb130000-0000-0000-0000-000000000001'
  RETURNING id
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Outsider cannot archive PG 13 Alpha'
);

-- 27 & 28: Unauthenticated (anon) cannot update properties or call create_rent_agreement
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

SELECT throws_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'anon cannot update or archive public.properties'
);

SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb130000-0000-0000-0000-000000000001', '22130000-0000-0000-0000-000000000001', 'monthly', DATE '2026-03-01', 1000000)$$,
  '42501',
  NULL,
  'anon cannot execute create_rent_agreement()'
);

-- 29: Owner archives PG 13 Alpha cleanly, and Warden cannot reactivate it
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}';
UPDATE public.properties SET status = 'archived' WHERE id = 'bb130000-0000-0000-0000-000000000001';

SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000003","role":"authenticated"}';
WITH reactivated AS (
  UPDATE public.properties
  SET status = 'active'
  WHERE id = 'bb130000-0000-0000-0000-000000000001'
  RETURNING id
)
SELECT is(
  (SELECT count(*)::text || '|' || (SELECT status FROM public.properties WHERE id = 'bb130000-0000-0000-0000-000000000001') FROM reactivated),
  '0|archived',
  'Active warden cannot reactivate an archived property'
);

-- 30: Owner reactivates PG 13 Alpha cleanly back to active
SET LOCAL "request.jwt.claims" = '{"sub":"aa130000-0000-0000-0000-000000000001","role":"authenticated"}';
UPDATE public.properties SET status = 'active' WHERE id = 'bb130000-0000-0000-0000-000000000001';

SELECT is(
  (SELECT status FROM public.properties WHERE id = 'bb130000-0000-0000-0000-000000000001'),
  'active',
  'Owner successfully reactivates PG 13 Alpha after warden reactivation denial'
);

SELECT * FROM finish();

ROLLBACK;
