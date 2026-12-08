-- ============================================================================
-- BinRo PG — Stage 03 pgTAP Tests: RLS, Lifecycle, Locking Helper & Transfers
-- ============================================================================
-- Runs assertions under actual PostgreSQL roles (anon, authenticated) with
-- simulated JWT claims (request.jwt.claims -> auth.uid()).
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(121);

-- ----------------------------------------------------------------------------
-- 1. RLS Enablement & Security Execution-Context Metadata
-- ----------------------------------------------------------------------------

SELECT ok(
  (SELECT c.relrowsecurity FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'tenants'),
  'RLS enabled on public.tenants'
);

SELECT ok(
  (SELECT c.relrowsecurity FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'tenant_stays'),
  'RLS enabled on public.tenant_stays'
);

SELECT is(
  (
    SELECT p.prosecdef::text || '|' || p.proowner::regrole::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private' AND p.proname = 'lock_and_validate_stay_target'
  ),
  'true|postgres',
  'lock_and_validate_stay_target is SECURITY DEFINER explicitly owned by postgres'
);

SELECT is(
  (
    SELECT p.prosecdef::text || '|' || p.proowner::regrole::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'transfer_tenant_bed'
  ),
  'true|postgres',
  'transfer_tenant_bed is SECURITY DEFINER explicitly owned by postgres'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname IN ('guard_tenant_stay_insert', 'guard_tenant_stay_update')
      AND p.prosecdef = false
  ),
  2,
  'guard_tenant_stay_insert and guard_tenant_stay_update execute as SECURITY INVOKER'
);

-- ----------------------------------------------------------------------------
-- 2. Fixture Setup (Privileged Test Setup Before Role Switching)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919844000001', '{"full_name":"Owner A"}'::jsonb, now(), now()),
  ('aa000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919844000002', '{"full_name":"Owner B"}'::jsonb, now(), now()),
  ('aa000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919844000003', '{"full_name":"Warden A"}'::jsonb, now(), now()),
  ('aa000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919844000004', '{"full_name":"Suspended Warden"}'::jsonb, now(), now()),
  ('aa000000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', '919844000005', '{"full_name":"Revoked Warden"}'::jsonb, now(), now()),
  ('aa000000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', '919844000006', '{"full_name":"Outsider User"}'::jsonb, now(), now()),
  ('aa000000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', '919844000007', '{"full_name":"Invited Warden"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city)
VALUES
  ('bb000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000001', 'Sunrise PG A', 'Bengaluru'),
  ('bb000000-0000-0000-0000-000000000002', 'aa000000-0000-0000-0000-000000000002', 'Lotus PG B', 'Pune'),
  ('bb000000-0000-0000-0000-000000000003', 'aa000000-0000-0000-0000-000000000001', 'Sunrise Annex A2', 'Bengaluru');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000003', 'warden', 'active', 'aa000000-0000-0000-0000-000000000001'),
  ('bb000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000004', 'warden', 'suspended', 'aa000000-0000-0000-0000-000000000001'),
  ('bb000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000005', 'warden', 'revoked', 'aa000000-0000-0000-0000-000000000001'),
  ('bb000000-0000-0000-0000-000000000001', 'aa000000-0000-0000-0000-000000000007', 'warden', 'invited', 'aa000000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000001', 'Block A', true, 'aa000000-0000-0000-0000-000000000001'),
  ('cc000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000002', 'Block B', true, 'aa000000-0000-0000-0000-000000000002'),
  ('cc000000-0000-0000-0000-000000000003', 'bb000000-0000-0000-0000-000000000001', 'Inactive Block A', false, 'aa000000-0000-0000-0000-000000000001'),
  ('cc000000-0000-0000-0000-000000000004', 'bb000000-0000-0000-0000-000000000003', 'Annex Block', true, 'aa000000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'Floor 1', true, 'aa000000-0000-0000-0000-000000000001'),
  ('dd000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000002', 'cc000000-0000-0000-0000-000000000002', 'Floor 1', true, 'aa000000-0000-0000-0000-000000000002'),
  ('dd000000-0000-0000-0000-000000000003', 'bb000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'Inactive Floor A', false, 'aa000000-0000-0000-0000-000000000001'),
  ('dd000000-0000-0000-0000-000000000004', 'bb000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000003', 'Floor Under Inactive Bldg', true, 'aa000000-0000-0000-0000-000000000001'),
  ('dd000000-0000-0000-0000-000000000005', 'bb000000-0000-0000-0000-000000000003', 'cc000000-0000-0000-0000-000000000004', 'Annex Floor', true, 'aa000000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000001', '101', true, 'aa000000-0000-0000-0000-000000000001'),
  ('ee000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000001', '102', true, 'aa000000-0000-0000-0000-000000000001'),
  ('ee000000-0000-0000-0000-000000000003', 'bb000000-0000-0000-0000-000000000002', 'dd000000-0000-0000-0000-000000000002', '201', true, 'aa000000-0000-0000-0000-000000000002'),
  ('ee000000-0000-0000-0000-000000000004', 'bb000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000003', 'Room Under Inactive Floor', true, 'aa000000-0000-0000-0000-000000000001'),
  ('ee000000-0000-0000-0000-000000000005', 'bb000000-0000-0000-0000-000000000001', 'dd000000-0000-0000-0000-000000000004', 'Room Under Inactive Bldg', true, 'aa000000-0000-0000-0000-000000000001'),
  ('ee000000-0000-0000-0000-000000000006', 'bb000000-0000-0000-0000-000000000003', 'dd000000-0000-0000-0000-000000000005', 'A101', true, 'aa000000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  -- Property A Room 101 (2 active beds for same-room transfer + 1 inactive bed)
  ('ff000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000001', '101-A', true, 'aa000000-0000-0000-0000-000000000001'),
  ('ff000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000001', '101-B', true, 'aa000000-0000-0000-0000-000000000001'),
  ('ff000000-0000-0000-0000-000000000003', 'bb000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000001', '101-Inactive', false, 'aa000000-0000-0000-0000-000000000001'),
  -- Property A Room 102 (active bed for cross-room transfer / occupancy race tests)
  ('ff000000-0000-0000-0000-000000000004', 'bb000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000002', '102-A', true, 'aa000000-0000-0000-0000-000000000001'),
  -- Property B Bed
  ('ff000000-0000-0000-0000-000000000005', 'bb000000-0000-0000-0000-000000000002', 'ee000000-0000-0000-0000-000000000003', '201-A', true, 'aa000000-0000-0000-0000-000000000002'),
  -- Beds under inactive ancestors (Property A)
  ('ff000000-0000-0000-0000-000000000006', 'bb000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000004', 'InactFloor-Bed', true, 'aa000000-0000-0000-0000-000000000001'),
  ('ff000000-0000-0000-0000-000000000007', 'bb000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000005', 'InactBldg-Bed', true, 'aa000000-0000-0000-0000-000000000001'),
  -- Property A2 (Owner A second property) Bed
  ('ff000000-0000-0000-0000-000000000008', 'bb000000-0000-0000-0000-000000000003', 'ee000000-0000-0000-0000-000000000006', 'A101-A', true, 'aa000000-0000-0000-0000-000000000001');

-- Seed an initial Property B tenant + stay for cross-property isolation & transfer tests
INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('77000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000002', 'Tenant Property B', '9822000001', 'aa000000-0000-0000-0000-000000000002');

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000002","role":"authenticated"}';
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, created_by)
VALUES
  ('88000000-0000-0000-0000-000000000099', 'bb000000-0000-0000-0000-000000000002', '77000000-0000-0000-0000-000000000002', 'ff000000-0000-0000-0000-000000000005', DATE '2026-11-25', 'aa000000-0000-0000-0000-000000000002');

-- ----------------------------------------------------------------------------
-- 3. Unauthenticated Role (anon) Must Be Denied
-- ----------------------------------------------------------------------------

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

SELECT throws_ok('SELECT count(*) FROM public.tenants', '42501', NULL, 'anon cannot read tenants');
SELECT throws_ok('SELECT count(*) FROM public.tenant_stays', '42501', NULL, 'anon cannot read tenant_stays');
SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name) VALUES ('bb000000-0000-0000-0000-000000000001', 'Anon Tenant')$$,
  '42501',
  NULL,
  'anon cannot insert tenants'
);
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000099', 'ff000000-0000-0000-0000-000000000001', DATE '2026-11-30')$$,
  '42501',
  NULL,
  'anon cannot execute transfer_tenant_bed()'
);

-- ----------------------------------------------------------------------------
-- 4. Owner A Access, Multi-Property Checks & Protected Columns
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164, alternate_phone_e164, emergency_contact_name, emergency_contact_phone_e164, notes)
    VALUES ('77000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000001', 'Vikram Rao', '9845000001', '09845000002', 'Sita Rao', '9845000003', 'Corner bed preference');
  $$,
  'Owner A can create tenant in Property A'
);

SELECT is_empty(
  $$SELECT id FROM public.tenants WHERE property_id = 'bb000000-0000-0000-0000-000000000002'$$,
  'Owner A cannot read Property B tenants'
);

SELECT is_empty(
  $$SELECT id FROM public.tenant_stays WHERE property_id = 'bb000000-0000-0000-0000-000000000002'$$,
  'Owner A cannot read Property B stays'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name) VALUES ('bb000000-0000-0000-0000-000000000002', 'Cross Tenant')$$,
  '42501',
  NULL,
  'Owner A cannot insert tenant into Owner B property'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, created_by) VALUES ('bb000000-0000-0000-0000-000000000001', 'Spoof Creator', 'aa000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Owner A cannot spoof created_by on tenants'
);

SELECT throws_ok(
  $$UPDATE public.tenants SET property_id = 'bb000000-0000-0000-0000-000000000003' WHERE id = '77000000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot mutate tenants.property_id'
);

SELECT throws_ok(
  $$UPDATE public.tenants SET created_by = 'aa000000-0000-0000-0000-000000000003' WHERE id = '77000000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot mutate tenants.created_by'
);

SELECT throws_ok(
  $$DELETE FROM public.tenants WHERE id = '77000000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A has zero DELETE privilege on public.tenants'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000005', DATE '2026-11-30');
  $$,
  '42501',
  NULL,
  'Anti-probing: Owner A referencing Property B bed_id gets 42501'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000008', DATE '2026-11-30');
  $$,
  '23503',
  NULL,
  'Multi-property owner mixing Property A tenant with Property A2 bed fails with 23503'
);

-- ----------------------------------------------------------------------------
-- 5. Active Warden A Access, Check-In & Locking Helper (Decision A1 & D1)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is(
  (
    SELECT full_name || '|' || phone_e164 || '|' || alternate_phone_e164 || '|' || emergency_contact_name || '|' || emergency_contact_phone_e164 || '|' || notes || '|' || status
    FROM public.tenants
    WHERE id = '77000000-0000-0000-0000-000000000001'
  ),
  'Vikram Rao|+919845000001|+919845000002|Sita Rao|+919845000003|Corner bed preference|active',
  'Decision D1: Active Warden A reads all approved operational tenant contact fields and notes'
);

SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164, notes)
    VALUES ('77000000-0000-0000-0000-000000000003', 'bb000000-0000-0000-0000-000000000001', 'Deepak Nair', '9845000099', 'Admitted by warden');
  $$,
  'Decision A1: Active Warden A can create a tenant in assigned active Property A'
);

SELECT lives_ok(
  $$
    UPDATE public.tenants
    SET notes = 'Updated by warden'
    WHERE id = '77000000-0000-0000-0000-000000000001';
  $$,
  'Decision A1: Active Warden A can update permitted tenant fields in assigned active Property A'
);

-- Regression coverage under ROLE authenticated for phone normalization & full_name updates
SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164, alternate_phone_e164, emergency_contact_name, emergency_contact_phone_e164)
    VALUES ('77000000-0000-0000-0000-000000000004', 'bb000000-0000-0000-0000-000000000001', 'Rohan Kulkarni', '+919845000001', '+919845000002', 'Kiran Kulkarni', '+919845000003');
  $$,
  'Active Warden A can insert tenant with explicit +91 E.164 phones under authenticated role'
);

SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164, alternate_phone_e164)
    VALUES ('77000000-0000-0000-0000-000000000005', 'bb000000-0000-0000-0000-000000000001', 'Alex Rivera', '+14155550199', '   ');
  $$,
  'Active Warden A can insert tenant with international +14155550199 and whitespace-only optional phone'
);

SELECT is(
  (SELECT phone_e164 || '|' || (alternate_phone_e164 IS NULL)::text FROM public.tenants WHERE id = '77000000-0000-0000-0000-000000000005'),
  '+14155550199|true',
  'Authenticated insert stores +14155550199 and maps whitespace-only optional phone to NULL'
);

SELECT lives_ok(
  $$
    UPDATE public.tenants
    SET full_name = 'Rohan S. Kulkarni'
    WHERE id = '77000000-0000-0000-0000-000000000004';
  $$,
  'Active Warden A can update full_name on tenant whose primary/alternate/emergency phones store +91 values'
);

SELECT lives_ok(
  $$
    UPDATE public.tenants
    SET emergency_contact_name = 'Kiran Devi'
    WHERE id = '77000000-0000-0000-0000-000000000004';
  $$,
  'Existing normalized alternate and emergency phone values do not block unrelated tenant updates'
);

SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164, alternate_phone_e164)
    VALUES ('77000000-0000-0000-0000-000000000006', 'bb000000-0000-0000-0000-000000000001', 'Priya Rao (Family)', '09845000001', '9845000001');
  $$,
  'Active Warden A can insert 0-prefixed 11-digit and 10-digit Indian numbers sharing an existing property phone'
);

SELECT is(
  (
    SELECT (SELECT phone_e164 || '|' || alternate_phone_e164 FROM public.tenants WHERE id = '77000000-0000-0000-0000-000000000006')
      || '|' || (SELECT count(*)::text FROM public.tenants WHERE property_id = 'bb000000-0000-0000-0000-000000000001' AND phone_e164 = '+919845000001')
  ),
  '+919845000001|+919845000001|3',
  'Decision B3: 10/11-digit Indian inputs normalize to +91 and remain non-unique within Property A'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad Five', '5123456789')$$,
  '23514', NULL, 'Authenticated insert rejects invalid Indian number 5123456789 with 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad One', '1234567890')$$,
  '23514', NULL, 'Authenticated insert rejects unprefixed 10-digit number 1234567890 with 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad Trunc9', '987654321')$$,
  '23514', NULL, 'Authenticated insert rejects truncated 9-digit number 987654321 with 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad Trunc7', '9876543')$$,
  '23514', NULL, 'Authenticated insert rejects unprefixed 7-digit number 9876543 with 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad Dashes', '---')$$,
  '23514', NULL, 'Authenticated insert rejects separator-only --- with 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad Parens', '()')$$,
  '23514', NULL, 'Authenticated insert rejects punctuation-only () with 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad Plus', '+')$$,
  '23514', NULL, 'Authenticated insert rejects bare + with 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164) VALUES ('bb000000-0000-0000-0000-000000000001', 'Bad ZeroCC', '+0123456789')$$,
  '23514', NULL, 'Authenticated insert rejects malformed +0123456789 with 23514'
);

SELECT throws_ok(
  $$UPDATE public.tenants SET full_name = 'Rohan Bad', phone_e164 = '+12345' WHERE id = '77000000-0000-0000-0000-000000000004'$$,
  '23514', NULL, 'Authenticated update rejects malformed +12345 phone with 23514'
);

SELECT throws_ok(
  $$DELETE FROM public.tenants WHERE id = '77000000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Active Warden A has zero DELETE privilege on public.tenants'
);

WITH updated AS (
  UPDATE public.beds
  SET bed_label = 'Tampered By Warden'
  WHERE id = 'ff000000-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Decision A1: Active Warden A gains zero inventory UPDATE access on public.beds'
);

WITH updated AS (
  UPDATE public.buildings
  SET name = 'Tampered Block'
  WHERE id = 'cc000000-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Decision A1: Active Warden A gains zero inventory UPDATE access on public.buildings'
);

WITH updated AS (
  UPDATE public.rooms
  SET floor_id = 'dd000000-0000-0000-0000-000000000001'
  WHERE id = 'ee000000-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Decision A1: Active Warden A gains zero inventory UPDATE access on public.rooms (floor reassignment)'
);

WITH updated AS (
  UPDATE public.floors
  SET building_id = 'cc000000-0000-0000-0000-000000000001'
  WHERE id = 'dd000000-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Decision A1: Active Warden A gains zero inventory UPDATE access on public.floors (building reassignment)'
);

SELECT throws_ok(
  $$SELECT app_private.lock_and_validate_stay_target('bb000000-0000-0000-0000-000000000002', 'ff000000-0000-0000-0000-000000000005', '77000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Locking helper rejects unauthorized caller attempting to probe Property B'
);

-- Critical test: active warden check-in succeeds without inventory UPDATE privileges
SELECT lives_ok(
  $$
    INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, notes)
    VALUES ('88000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000001', DATE '2026-11-28', 'Warden check-in');
  $$,
  'Authenticated Active Warden A check-in succeeds cleanly via top-down FOR SHARE helper'
);

-- ----------------------------------------------------------------------------
-- 6. Invited, Suspended, Revoked & Outsider Denial
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT is_empty($$SELECT id FROM public.tenants$$, 'Invited warden cannot read tenants');
SELECT is_empty($$SELECT id FROM public.tenant_stays$$, 'Invited warden cannot read stays');
SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name) VALUES ('bb000000-0000-0000-0000-000000000001', 'Inv')$$,
  '42501', NULL, 'Invited warden cannot insert tenants'
);
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000002', DATE '2026-11-30')$$,
  '42501', NULL, 'Invited warden cannot call transfer_tenant_bed()'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT is_empty($$SELECT id FROM public.tenants$$, 'Suspended warden cannot read tenants');
SELECT is_empty($$SELECT id FROM public.tenant_stays$$, 'Suspended warden cannot read stays');
SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name) VALUES ('bb000000-0000-0000-0000-000000000001', 'Susp')$$,
  '42501', NULL, 'Suspended warden cannot insert tenants'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT is_empty($$SELECT id FROM public.tenants$$, 'Revoked warden cannot read tenants');
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000002', DATE '2026-11-30')$$,
  '42501', NULL, 'Revoked warden cannot call transfer_tenant_bed()'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000006","role":"authenticated"}';
SELECT is_empty($$SELECT id FROM public.tenants$$, 'Outsider cannot read tenants');
SELECT is_empty($$SELECT id FROM public.tenant_stays$$, 'Outsider cannot read stays');
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000002', DATE '2026-11-30')$$,
  '42501', NULL, 'Outsider cannot call transfer_tenant_bed()'
);

-- ----------------------------------------------------------------------------
-- 7. Lifecycle Protections, Checkout & Closed Stay Immutability
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT throws_ok(
  $$UPDATE public.tenants SET status = 'archived' WHERE id = '77000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Cannot archive a tenant with an active stay'
);

-- Switch briefly to Owner A to verify bed deactivation block with active stay
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT throws_ok(
  $$UPDATE public.beds SET is_active = false WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Owner A cannot deactivate a bed that has an active stay'
);

-- Stage 03A: Occupied inventory parent reassignment guards (while stay 88000000-...001 is active on 101-A)
SELECT lives_ok(
  $$
    INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
    VALUES ('cc000000-0000-0000-0000-000000000005', 'bb000000-0000-0000-0000-000000000001', 'Block A2', true, 'aa000000-0000-0000-0000-000000000001');
  $$,
  'Owner A can create active Block A2 for occupied-hierarchy reassignment tests'
);

SELECT lives_ok(
  $$
    INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
    VALUES ('dd000000-0000-0000-0000-000000000006', 'bb000000-0000-0000-0000-000000000001', 'cc000000-0000-0000-0000-000000000001', 'Floor 2', true, 'aa000000-0000-0000-0000-000000000001');
  $$,
  'Owner A can create active Floor 2 for occupied-hierarchy reassignment tests'
);

SELECT throws_ok(
  $$UPDATE public.beds SET room_id = 'ee000000-0000-0000-0000-000000000002' WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Stage 03A: Owner A cannot move an occupied bed to another room'
);

SELECT throws_ok(
  $$UPDATE public.rooms SET floor_id = 'dd000000-0000-0000-0000-000000000006' WHERE id = 'ee000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Stage 03A: Owner A cannot move a room containing an occupied bed to another floor'
);

SELECT throws_ok(
  $$UPDATE public.floors SET building_id = 'cc000000-0000-0000-0000-000000000005' WHERE id = 'dd000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Stage 03A: Owner A cannot move a floor containing an occupied bed to another building'
);

SELECT lives_ok(
  $$UPDATE public.beds SET bed_label = '101-A', room_id = 'ee000000-0000-0000-0000-000000000001' WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  'Stage 03A: Idempotent same-room update and label edit remain allowed on an occupied bed'
);

SELECT is(
  (
    SELECT b.room_id::text || '|' || r.floor_id::text || '|' || f.building_id::text || '|' || s.status
    FROM public.beds AS b
    JOIN public.rooms AS r ON r.id = b.room_id
    JOIN public.floors AS f ON f.id = r.floor_id
    JOIN public.tenant_stays AS s ON s.bed_id = b.id AND s.id = '88000000-0000-0000-0000-000000000001'
    WHERE b.id = 'ff000000-0000-0000-0000-000000000001'
  ),
  'ee000000-0000-0000-0000-000000000001|dd000000-0000-0000-0000-000000000001|cc000000-0000-0000-0000-000000000001|active',
  'Stage 03A: Rejected reassignments leave bed, room, floor, and active stay intact'
);

-- Switch back to Active Warden A for checkout, archival & reactivation
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT throws_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-11-29', closed_by = 'aa000000-0000-0000-0000-000000000001' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Checkout cannot spoof closed_by to another user UUID'
);

SELECT lives_ok(
  $$UPDATE public.tenant_stays SET notes = 'Extra pillow issued' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  'Permitted notes update succeeds on active stay'
);

SELECT lives_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-11-29' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  'Warden A can check out an active stay to vacated'
);

-- Stage 03A: Once vacated, Owner A can move and deactivate/reactivate the released bed (restoring original placement before later tests)
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT lives_ok(
  $$UPDATE public.beds SET room_id = 'ee000000-0000-0000-0000-000000000002' WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  'Stage 03A: Owner A can move bed 101-A to Room 102 after checkout'
);

SELECT lives_ok(
  $$UPDATE public.beds SET room_id = 'ee000000-0000-0000-0000-000000000001' WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  'Stage 03A: Owner A can restore vacant bed 101-A back to Room 101'
);

SELECT lives_ok(
  $$UPDATE public.beds SET is_active = false WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  'Owner A can deactivate bed 101-A after checkout'
);

SELECT lives_ok(
  $$UPDATE public.beds SET is_active = true WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  'Owner A can reactivate bed 101-A before subsequent check-ins'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is(
  (SELECT status || '|' || check_out_date::text || '|' || closed_by::text FROM public.tenant_stays WHERE id = '88000000-0000-0000-0000-000000000001'),
  'vacated|2026-11-29|aa000000-0000-0000-0000-000000000003',
  'Checkout sets status=vacated, check_out_date, and auto-populates closed_by from auth.uid()'
);

-- Closed vacated stay immutability & zero DELETE
SELECT throws_ok(
  $$UPDATE public.tenant_stays SET status = 'active', check_out_date = NULL, closed_by = NULL WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Closed vacated stay cannot be reopened to active'
);
SELECT throws_ok(
  $$UPDATE public.tenant_stays SET notes = 'Altered after exit' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Closed vacated stay notes cannot be modified'
);
SELECT throws_ok(
  $$UPDATE public.tenant_stays SET check_out_date = DATE '2026-11-30' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Closed vacated stay check_out_date cannot be modified'
);
SELECT throws_ok(
  $$UPDATE public.tenant_stays SET closed_by = 'aa000000-0000-0000-0000-000000000001' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Closed vacated stay closed_by cannot be modified'
);
SELECT throws_ok(
  $$UPDATE public.tenant_stays SET bed_id = 'ff000000-0000-0000-0000-000000000002' WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Structural bed_id column is non-updatable via client grants'
);
SELECT throws_ok(
  $$DELETE FROM public.tenant_stays WHERE id = '88000000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'tenant_stays has zero DELETE privilege'
);

-- Tenant archive -> deny check-in -> reactivate -> check-in succeeds & history preserved
SELECT lives_ok(
  $$UPDATE public.tenants SET status = 'archived' WHERE id = '77000000-0000-0000-0000-000000000001'$$,
  'Tenant can be archived once active stay is vacated'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000001', DATE '2026-11-30');
  $$,
  '23514', NULL, 'Archived tenant cannot receive a new active stay'
);

SELECT lives_ok(
  $$UPDATE public.tenants SET status = 'active' WHERE id = '77000000-0000-0000-0000-000000000001'$$,
  'Archived tenant without active stay can be reactivated'
);

SELECT lives_ok(
  $$
    INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date)
    VALUES ('88000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000001', DATE '2026-11-29');
  $$,
  'Reactivated tenant can check in again on same-day turnover while prior stay stays intact'
);

-- ----------------------------------------------------------------------------
-- 8. Transfer Execution-Context Protections & Atomic Bed Transfers
-- ----------------------------------------------------------------------------

-- Direct authenticated transfer mutations & GUC spoofing MUST fail
SELECT throws_ok(
  $$UPDATE public.tenant_stays SET status = 'transferred', check_out_date = DATE '2026-11-30' WHERE id = '88000000-0000-0000-0000-000000000002'$$,
  '42501', NULL, 'Direct authenticated UPDATE active -> transferred is rejected'
);

SELECT throws_ok(
  $$
    DO $do$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'on', true);
      UPDATE public.tenant_stays
      SET status = 'transferred', check_out_date = DATE '2026-11-30'
      WHERE id = '88000000-0000-0000-0000-000000000002';
    END;
    $do$;
  $$,
  '42501', NULL, 'Spoofed GUC does not allow direct authenticated active -> transferred UPDATE'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, previous_stay_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000002', '88000000-0000-0000-0000-000000000001', DATE '2026-11-29');
  $$,
  '42501', NULL, 'Direct authenticated INSERT with previous_stay_id is rejected'
);

SELECT throws_ok(
  $$
    DO $do$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'on', true);
      INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, previous_stay_id, check_in_date)
      VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000002', '88000000-0000-0000-0000-000000000001', DATE '2026-11-29');
    END;
    $do$;
  $$,
  '42501', NULL, 'Spoofed GUC does not allow direct authenticated INSERT with previous_stay_id'
);

-- Same-room same-day bed transfer (101-A -> 101-B on 2026-11-29) by Active Warden A
SELECT lives_ok(
  $$
    SELECT public.transfer_tenant_bed(
      '88000000-0000-0000-0000-000000000002',
      'ff000000-0000-0000-0000-000000000002',
      DATE '2026-11-29',
      'Same-room same-day shift to lower bunk'
    );
  $$,
  'Active Warden A executes same-room same-day bed transfer via transfer_tenant_bed()'
);

SELECT is(
  (
    SELECT
      old_s.status || '|' || old_s.check_out_date::text || '|' || old_s.closed_by::text
      || '|' || new_s.status || '|' || new_s.check_in_date::text || '|' || new_s.bed_id::text
      || '|' || new_s.created_by::text || '|' || (new_s.previous_stay_id = old_s.id)::text
    FROM public.tenant_stays AS old_s
    JOIN public.tenant_stays AS new_s ON new_s.previous_stay_id = old_s.id
    WHERE old_s.id = '88000000-0000-0000-0000-000000000002'
  ),
  'transferred|2026-11-29|aa000000-0000-0000-0000-000000000003|active|2026-11-29|ff000000-0000-0000-0000-000000000002|aa000000-0000-0000-0000-000000000003|true',
  'Transfer atomically closes old stay as transferred, sets equal transfer dates & audit actors, and activates replacement stay'
);

SELECT throws_ok(
  $$UPDATE public.tenant_stays SET notes = 'Edit transferred stay' WHERE id = '88000000-0000-0000-0000-000000000002'$$,
  '23514', NULL, 'Closed transferred stay is immutable (notes blocked)'
);

-- Cross-room later-date transfer (101-B -> 102-A on 2026-11-30)
SELECT lives_ok(
  $$
    SELECT public.transfer_tenant_bed(
      (SELECT id FROM public.tenant_stays WHERE tenant_id = '77000000-0000-0000-0000-000000000001' AND status = 'active'),
      'ff000000-0000-0000-0000-000000000004',
      DATE '2026-11-30',
      'Upgraded to Room 102'
    );
  $$,
  'Active Warden A executes cross-room later-date bed transfer'
);

-- Now check Tenant 3 into 101-A (Bed 1) so we have both occupied bed and rejection tests
SELECT lives_ok(
  $$
    INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date)
    VALUES ('88000000-0000-0000-0000-000000000003', 'bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000001', DATE '2026-11-30');
  $$,
  'Check in second tenant into Bed 101-A for occupied-bed transfer tests'
);

-- Stage 03A: Transferring Tenant 1 from 101-B -> 102-A locks 102-A and releases 101-B
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$UPDATE public.beds SET room_id = 'ee000000-0000-0000-0000-000000000001' WHERE id = 'ff000000-0000-0000-0000-000000000004'$$,
  '23514',
  NULL,
  'Stage 03A: Owner A cannot move transfer destination bed 102-A while occupied'
);

SELECT lives_ok(
  $$UPDATE public.beds SET room_id = 'ee000000-0000-0000-0000-000000000002' WHERE id = 'ff000000-0000-0000-0000-000000000002'$$,
  'Stage 03A: Owner A can move transfer-released bed 101-B to Room 102'
);

SELECT lives_ok(
  $$UPDATE public.beds SET room_id = 'ee000000-0000-0000-0000-000000000001' WHERE id = 'ff000000-0000-0000-0000-000000000002'$$,
  'Stage 03A: Owner A can restore transfer-released bed 101-B back to Room 101'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

-- Transfer failure modes & rollback atomicity
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000001', DATE '2026-12-01')$$,
  '23514', NULL, 'Transfer to the same bed is rejected'
);

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000002', DATE '2026-11-29')$$,
  '23514', NULL, 'Transfer with transfer_date < check_in_date is rejected'
);

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000004', DATE '2026-12-01')$$,
  '23505', NULL, 'Transfer to an already occupied bed is rejected with unique_violation'
);

-- Confirm failed transfer left old stay intact and created no replacement or leftover GUC
SELECT is(
  (
    SELECT s.status || '|' || (s.check_out_date IS NULL)::text || '|' || (s.closed_by IS NULL)::text
      || '|' || (SELECT count(*)::text FROM public.tenant_stays AS ch WHERE ch.previous_stay_id = s.id)
      || '|' || COALESCE(pg_catalog.current_setting('app_private.transfer_in_progress', true), 'off')
    FROM public.tenant_stays AS s
    WHERE s.id = '88000000-0000-0000-0000-000000000003'
  ),
  'active|true|true|0|off',
  'Failed transfer rolls back completely, leaves old stay active with zero replacements, and resets transfer GUC'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$UPDATE public.beds SET room_id = 'ee000000-0000-0000-0000-000000000002' WHERE id = 'ff000000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Stage 03A: Failed transfer preserves active-stay reassignment protection on bed 101-A'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000003', DATE '2026-12-01')$$,
  '23514', NULL, 'Transfer to an inactive bed is rejected'
);

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000006', DATE '2026-12-01')$$,
  '23514', NULL, 'Transfer to a bed under an inactive floor is rejected'
);

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000007', DATE '2026-12-01')$$,
  '23514', NULL, 'Transfer to a bed under an inactive building is rejected'
);

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000005', DATE '2026-12-01')$$,
  '42501', NULL, 'Cross-property transfer to inaccessible Property B bed is rejected'
);

-- Owner B attempting to transfer Property A stay is rejected
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000002', DATE '2026-12-01')$$,
  '42501', NULL, 'Unauthorized cross-property Owner B cannot transfer Property A stay'
);

-- ----------------------------------------------------------------------------
-- 9. Parent Deactivation Behavior & Inactive Hierarchy Check-In Blocking
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Multi-property Owner A transferring Property A stay to Property A2 bed fails with 23503
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000008', DATE '2026-12-01')$$,
  '23503', NULL, 'Multi-property owner cannot transfer stay across owned properties'
);

-- Deactivate Room 102 while Tenant 1 has an active stay in Room 102 (Bed 102-A)
UPDATE public.rooms SET is_active = false WHERE id = 'ee000000-0000-0000-0000-000000000002';

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is(
  (SELECT status FROM public.tenant_stays WHERE tenant_id = '77000000-0000-0000-0000-000000000001' AND status = 'active'),
  'active',
  'Deactivating an ancestor room does not close or disturb existing active stay'
);

-- New check-in into inactive floor / inactive building / inactive room is rejected
SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000006', DATE '2026-12-01');
  $$,
  '23514', NULL, 'Check-in into inactive floor is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000007', DATE '2026-12-01');
  $$,
  '23514', NULL, 'Check-in into inactive building is rejected'
);

-- Transfer-out from inactive Room 102 -> active Bed 101-B succeeds while Property A is active
SELECT lives_ok(
  $$
    SELECT public.transfer_tenant_bed(
      (SELECT id FROM public.tenant_stays WHERE tenant_id = '77000000-0000-0000-0000-000000000001' AND status = 'active'),
      'ff000000-0000-0000-0000-000000000002',
      DATE '2026-12-01',
      'Moved out of deactivated room'
    );
  $$,
  'Transfer-out from an inactive room to an active bed succeeds while property is active'
);

-- Transfer-in back into inactive Room 102 is rejected
SELECT throws_ok(
  $$
    SELECT public.transfer_tenant_bed(
      (SELECT id FROM public.tenant_stays WHERE tenant_id = '77000000-0000-0000-0000-000000000001' AND status = 'active'),
      'ff000000-0000-0000-0000-000000000004',
      DATE '2026-12-01'
    );
  $$,
  '23514', NULL, 'Transfer-in into an inactive room is rejected'
);

-- Checkout from an inactive parent ancestor succeeds when property remains active
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';
UPDATE public.buildings SET is_active = false WHERE id = 'cc000000-0000-0000-0000-000000000001';

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT lives_ok(
  $$
    UPDATE public.tenant_stays
    SET status = 'vacated', check_out_date = DATE '2026-12-02'
    WHERE tenant_id = '77000000-0000-0000-0000-000000000001' AND status = 'active';
  $$,
  'Checkout from inactive building ancestor succeeds while property remains active'
);

-- Check-in into a bed inside an inactive room (re-enable Block A first to isolate Room 102)
SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';
UPDATE public.buildings SET is_active = true WHERE id = 'cc000000-0000-0000-0000-000000000001';

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';
SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000001', 'ff000000-0000-0000-0000-000000000004', DATE '2026-12-02');
  $$,
  '23514', NULL, 'Check-in into an inactive room is rejected'
);

-- ----------------------------------------------------------------------------
-- 10. Archived Property Preserves Reads & Blocks Tenant/Stay Writes
-- ----------------------------------------------------------------------------

-- Close remaining active stay cleanly before archiving Property A under Stage 13 guard
UPDATE public.tenant_stays
SET status = 'vacated', check_out_date = DATE '2026-12-02'
WHERE id = '88000000-0000-0000-0000-000000000003';

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000001","role":"authenticated"}';
UPDATE public.properties SET status = 'archived' WHERE id = 'bb000000-0000-0000-0000-000000000001';

SET LOCAL "request.jwt.claims" = '{"sub":"aa000000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is(
  (SELECT count(*)::int FROM public.tenants WHERE property_id = 'bb000000-0000-0000-0000-000000000001'),
  5,
  'Historical tenants remain readable after property is archived'
);

SELECT ok(
  (SELECT count(*) >= 4 FROM public.tenant_stays WHERE property_id = 'bb000000-0000-0000-0000-000000000001'),
  'Historical stays remain readable after property is archived'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name) VALUES ('bb000000-0000-0000-0000-000000000001', 'Blocked New Tenant')$$,
  '42501', NULL, 'Cannot insert tenants into an archived property'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES ('bb000000-0000-0000-0000-000000000001', '77000000-0000-0000-0000-000000000004', 'ff000000-0000-0000-0000-000000000002', DATE '2026-12-03');
  $$,
  '23514', NULL, 'Cannot insert tenant_stays into an archived property'
);

WITH updated AS (
  UPDATE public.tenants
  SET notes = 'Blocked archived edit'
  WHERE id = '77000000-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Cannot update tenants in an archived property'
);

WITH updated AS (
  UPDATE public.tenant_stays
  SET status = 'vacated', check_out_date = DATE '2026-12-03'
  WHERE id = '88000000-0000-0000-0000-000000000003'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Cannot update stay or check out in an archived property'
);

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed('88000000-0000-0000-0000-000000000003', 'ff000000-0000-0000-0000-000000000002', DATE '2026-12-03')$$,
  '23514', NULL, 'Cannot transfer a stay in an archived property'
);

SELECT * FROM finish();
ROLLBACK;
