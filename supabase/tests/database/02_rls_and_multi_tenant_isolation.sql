-- ============================================================================
-- BinRo PG — Stage 02 pgTAP Tests: RLS & Multi-Tenant Isolation
-- ============================================================================
-- Runs assertions under actual PostgreSQL roles (anon, authenticated) with
-- simulated JWT claims (request.jwt.claims -> auth.uid()).
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(91);

-- ----------------------------------------------------------------------------
-- 1. RLS Enabled on Every Public Table
-- ----------------------------------------------------------------------------

SELECT ok(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'profiles'),
  'RLS enabled on public.profiles'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'properties'),
  'RLS enabled on public.properties'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'property_members'),
  'RLS enabled on public.property_members'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'buildings'),
  'RLS enabled on public.buildings'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'floors'),
  'RLS enabled on public.floors'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'rooms'),
  'RLS enabled on public.rooms'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'beds'),
  'RLS enabled on public.beds'
);

-- ----------------------------------------------------------------------------
-- 2. Fixture Setup (Privileged Test Setup Before Role Switching)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919800000001', '{"full_name":"Owner A"}'::jsonb, now(), now()),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919800000002', '{"full_name":"Owner B"}'::jsonb, now(), now()),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919800000003', '{"full_name":"Warden A"}'::jsonb, now(), now()),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919800000004', '{"full_name":"Suspended Warden"}'::jsonb, now(), now()),
  ('aaaaaaaa-0000-0000-0000-000000000005', 'authenticated', 'authenticated', '919800000005', '{"full_name":"Outsider User"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city)
VALUES
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Sunrise PG', 'Bengaluru'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000002', 'Lotus Hostel', 'Pune');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000003', 'warden', 'active', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000004', 'warden', 'suspended', 'aaaaaaaa-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, created_by)
VALUES
  ('cccccccc-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'Block A', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('cccccccc-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'Block B', 'aaaaaaaa-0000-0000-0000-000000000002');

INSERT INTO public.floors (id, property_id, building_id, floor_label, sort_order, created_by)
VALUES
  ('dddddddd-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Ground', 0, 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('dddddddd-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000002', 'First', 1, 'aaaaaaaa-0000-0000-0000-000000000002');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, created_by)
VALUES
  ('eeeeeeee-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', '101', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000002', '201', 'aaaaaaaa-0000-0000-0000-000000000002');

INSERT INTO public.beds (id, property_id, room_id, bed_label, created_by)
VALUES
  ('ffffffff-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'B1', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('ffffffff-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'eeeeeeee-0000-0000-0000-000000000002', 'B1', 'aaaaaaaa-0000-0000-0000-000000000002');

-- ----------------------------------------------------------------------------
-- 3. Unauthenticated Role (anon) Must Be Denied
-- ----------------------------------------------------------------------------

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

SELECT throws_ok('SELECT count(*) FROM public.profiles', '42501', NULL, 'anon cannot read profiles');
SELECT throws_ok('SELECT count(*) FROM public.properties', '42501', NULL, 'anon cannot read properties');
SELECT throws_ok('SELECT count(*) FROM public.property_members', '42501', NULL, 'anon cannot read property_members');
SELECT throws_ok('SELECT count(*) FROM public.buildings', '42501', NULL, 'anon cannot read buildings');
SELECT throws_ok('SELECT count(*) FROM public.floors', '42501', NULL, 'anon cannot read floors');
SELECT throws_ok('SELECT count(*) FROM public.rooms', '42501', NULL, 'anon cannot read rooms');
SELECT throws_ok('SELECT count(*) FROM public.beds', '42501', NULL, 'anon cannot read beds');
SELECT throws_ok(
  $$INSERT INTO public.properties (owner_user_id, name) VALUES ('aaaaaaaa-0000-0000-0000-000000000001', 'Anon PG')$$,
  '42501',
  NULL,
  'anon cannot insert properties'
);

-- ----------------------------------------------------------------------------
-- 4. Owner A Access & Cross-Tenant Isolation
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT results_eq(
  $$SELECT id FROM public.profiles$$,
  $$VALUES ('aaaaaaaa-0000-0000-0000-000000000001'::uuid)$$,
  'Owner A can only read their own profile'
);

SELECT is_empty(
  $$SELECT id FROM public.profiles WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002'$$,
  'Owner A cannot read Owner B profile'
);

SELECT lives_ok(
  $$UPDATE public.profiles SET full_name = 'Owner A Updated' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  'Owner A can update their own full_name'
);

SELECT throws_ok(
  $$UPDATE public.profiles SET phone_e164 = '+919999999999' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Authenticated user cannot directly update phone_e164 on profile'
);

SELECT results_eq(
  $$SELECT id FROM public.properties$$,
  $$VALUES ('bbbbbbbb-0000-0000-0000-000000000001'::uuid)$$,
  'Owner A sees only Property A'
);

SELECT results_eq(
  $$SELECT id FROM public.buildings$$,
  $$VALUES ('cccccccc-0000-0000-0000-000000000001'::uuid)$$,
  'Owner A sees only Property A buildings'
);

SELECT results_eq(
  $$SELECT id FROM public.floors$$,
  $$VALUES ('dddddddd-0000-0000-0000-000000000001'::uuid)$$,
  'Owner A sees only Property A floors'
);

SELECT results_eq(
  $$SELECT id FROM public.rooms$$,
  $$VALUES ('eeeeeeee-0000-0000-0000-000000000001'::uuid)$$,
  'Owner A sees only Property A rooms'
);

SELECT results_eq(
  $$SELECT id FROM public.beds$$,
  $$VALUES ('ffffffff-0000-0000-0000-000000000001'::uuid)$$,
  'Owner A sees only Property A beds'
);

SELECT throws_ok(
  $$INSERT INTO public.properties (owner_user_id, name) VALUES ('aaaaaaaa-0000-0000-0000-000000000002', 'Spoofed PG')$$,
  '42501',
  NULL,
  'Owner A cannot create a property owned by Owner B'
);

SELECT throws_ok(
  $$UPDATE public.properties SET owner_user_id = 'aaaaaaaa-0000-0000-0000-000000000002' WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot transfer property ownership via client UPDATE'
);

SELECT throws_ok(
  $$DELETE FROM public.properties WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot hard-delete properties via client DELETE'
);

SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name) VALUES ('bbbbbbbb-0000-0000-0000-000000000002', 'Injected Block')$$,
  '42501',
  NULL,
  'Owner A cannot insert building into Owner B property'
);

-- Stage 02A: active-parent RLS check rejects cross-property floor_id with 42501
-- before AFTER FK triggers execute (composite FK 23503 is verified in 01_schema_and_constraints.sql).
SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000002', 'Cross Room')$$,
  '42501',
  NULL,
  'Owner A cannot link room in Property A to a floor in Property B'
);

SELECT lives_ok(
  $$INSERT INTO public.rooms (id, property_id, floor_id, room_label) VALUES ('eeeeeeee-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', '102')$$,
  'Owner A can insert room into Property A'
);

SELECT is(
  (SELECT count(*)::int FROM public.property_members WHERE property_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  2,
  'Owner A can view all members of Property A'
);

-- ----------------------------------------------------------------------------
-- 5. Active Warden A Access & Conservative Write Restriction
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT results_eq(
  $$SELECT id FROM public.properties$$,
  $$VALUES ('bbbbbbbb-0000-0000-0000-000000000001'::uuid)$$,
  'Active Warden A can read assigned Property A only'
);

SELECT is((SELECT count(*)::int FROM public.buildings), 1, 'Active Warden A can read Property A buildings');
SELECT is((SELECT count(*)::int FROM public.floors), 1, 'Active Warden A can read Property A floors');
SELECT is((SELECT count(*)::int FROM public.rooms), 2, 'Active Warden A can read Property A rooms');
SELECT is((SELECT count(*)::int FROM public.beds), 1, 'Active Warden A can read Property A beds');

SELECT results_eq(
  $$SELECT user_id FROM public.property_members$$,
  $$VALUES ('aaaaaaaa-0000-0000-0000-000000000003'::uuid)$$,
  'Active Warden A can read only their own property_members row'
);

SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'Warden Block')$$,
  '42501',
  NULL,
  'Active Warden A cannot insert inventory buildings'
);

SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', '103')$$,
  '42501',
  NULL,
  'Active Warden A cannot insert inventory rooms'
);

WITH updated AS (
  UPDATE public.properties SET name = 'Hacked PG'
  WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Active Warden A cannot update Property A'
);

WITH updated AS (
  UPDATE public.beds SET bed_label = 'Tampered'
  WHERE id = 'ffffffff-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Active Warden A cannot update Property A beds'
);

WITH updated AS (
  UPDATE public.property_members SET status = 'revoked'
  WHERE user_id = 'aaaaaaaa-0000-0000-0000-000000000003'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Active Warden A cannot modify their own membership status'
);

SELECT throws_ok(
  $$INSERT INTO public.property_members (property_id, user_id, role, status) VALUES ('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003', 'warden', 'active')$$,
  '42501',
  NULL,
  'Active Warden A cannot add themselves to another property'
);

-- ----------------------------------------------------------------------------
-- 6. Suspended Warden Must Lose Property & Inventory Access
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT results_eq(
  $$SELECT status FROM public.property_members$$,
  $$VALUES ('suspended'::text)$$,
  'Suspended Warden can inspect their own membership status'
);

SELECT is_empty(
  $$SELECT id FROM public.properties$$,
  'Suspended Warden cannot read assigned property'
);

SELECT is_empty(
  $$SELECT id FROM public.buildings$$,
  'Suspended Warden cannot read buildings'
);

SELECT is_empty(
  $$SELECT id FROM public.rooms$$,
  'Suspended Warden cannot read rooms'
);

-- ----------------------------------------------------------------------------
-- 7. Outsider Must Have Zero Access to Any Property or Staff
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-0000-0000-000000000005","role":"authenticated"}';

SELECT is_empty($$SELECT id FROM public.properties$$, 'Outsider cannot read any properties');
SELECT is_empty($$SELECT id FROM public.property_members$$, 'Outsider cannot discover any property staff');
SELECT is_empty($$SELECT id FROM public.beds$$, 'Outsider cannot read any beds');

SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'Outsider Block')$$,
  '42501',
  NULL,
  'Outsider cannot insert records into another user property'
);

-- ----------------------------------------------------------------------------
-- 8. Stage 02A Hardening: Inactive Parents & Archived Property Lifecycle
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';

-- 8a. Inactive parents block new child creation without cascading to existing rows
SELECT lives_ok(
  $$INSERT INTO public.buildings (id, property_id, name, is_active) VALUES ('cccccccc-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000001', 'Inactive Block', false)$$,
  'Owner A can create an inactive building in active Property A'
);

SELECT throws_ok(
  $$INSERT INTO public.floors (property_id, building_id, floor_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000003', 'Blocked Floor')$$,
  '42501',
  NULL,
  'Cannot create a floor under an inactive building'
);

SELECT lives_ok(
  $$INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active) VALUES ('dddddddd-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Inactive Floor', false)$$,
  'Owner A can create an inactive floor under active Block A'
);

SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000003', 'Blocked Room')$$,
  '42501',
  NULL,
  'Cannot create a room under an inactive floor'
);

SELECT lives_ok(
  $$INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active) VALUES ('eeeeeeee-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', '199', false)$$,
  'Owner A can create an inactive room under active Ground floor'
);

SELECT throws_ok(
  $$INSERT INTO public.beds (property_id, room_id, bed_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000004', 'Blocked Bed')$$,
  '42501',
  NULL,
  'Cannot create a bed under an inactive room'
);

SELECT lives_ok(
  $$INSERT INTO public.beds (id, property_id, room_id, bed_label) VALUES ('ffffffff-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'B2')$$,
  'Can create a bed under an active room in an active property'
);

UPDATE public.buildings
SET is_active = false
WHERE id = 'cccccccc-0000-0000-0000-000000000001';

SELECT is(
  (
    SELECT f.is_active
    FROM public.floors AS f
    WHERE f.id = 'dddddddd-0000-0000-0000-000000000001'
  ),
  true,
  'Deactivating a building does not automatically deactivate existing child floors'
);

-- Restore Block A active state before archived-property checks
UPDATE public.buildings
SET is_active = true
WHERE id = 'cccccccc-0000-0000-0000-000000000001';

-- 8b. Archived property preserves reads, blocks inventory writes, allows reactivation
SELECT lives_ok(
  $$UPDATE public.properties SET status = 'archived' WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001'$$,
  'Owner A can archive Property A'
);

SELECT is(
  (SELECT count(*)::int FROM public.buildings WHERE property_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  2,
  'Owner A can still read historical buildings after archiving Property A'
);

SELECT is(
  (SELECT count(*)::int FROM public.beds WHERE property_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  2,
  'Owner A can still read historical beds after archiving Property A'
);

SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'Archived Block')$$,
  '42501',
  NULL,
  'Owner A cannot insert a building into an archived property'
);

WITH updated AS (
  UPDATE public.buildings SET name = 'Archived Rename'
  WHERE id = 'cccccccc-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Owner A cannot update a building in an archived property'
);

SELECT throws_ok(
  $$INSERT INTO public.floors (property_id, building_id, floor_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'Archived Floor')$$,
  '42501',
  NULL,
  'Owner A cannot insert a floor into an archived property'
);

SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', 'Archived Room')$$,
  '42501',
  NULL,
  'Owner A cannot insert a room into an archived property'
);

SELECT throws_ok(
  $$INSERT INTO public.beds (property_id, room_id, bed_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'Archived Bed')$$,
  '42501',
  NULL,
  'Owner A cannot insert a bed into an archived property'
);

WITH updated AS (
  UPDATE public.floors SET floor_label = 'Archived Floor Rename'
  WHERE id = 'dddddddd-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Owner A cannot update an existing floor in an archived property'
);

WITH updated AS (
  UPDATE public.rooms SET room_label = 'Archived Room Rename'
  WHERE id = 'eeeeeeee-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Owner A cannot update an existing room in an archived property'
);

WITH updated AS (
  UPDATE public.beds SET bed_label = 'Archived Bed Rename'
  WHERE id = 'ffffffff-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM updated),
  0,
  'Owner A cannot update an existing bed in an archived property'
);

SELECT lives_ok(
  $$UPDATE public.properties SET status = 'active' WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001'$$,
  'Owner A can reactivate archived Property A'
);

SELECT is(
  (SELECT status FROM public.properties WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  'active',
  'Property A status returns to active after reactivation'
);

SELECT lives_ok(
  $$INSERT INTO public.beds (property_id, room_id, bed_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'eeeeeeee-0000-0000-0000-000000000001', 'B3')$$,
  'Permitted inventory writes succeed again after reactivating Property A'
);

SELECT lives_ok(
  $$UPDATE public.beds SET bed_label = 'B1 Updated' WHERE id = 'ffffffff-0000-0000-0000-000000000001'$$,
  'Permitted inventory updates succeed again after reactivating Property A'
);

-- ----------------------------------------------------------------------------
-- 9. Stage 02A.1: UPDATE Grants, Correlated FKs & Parent Reassignment
-- ----------------------------------------------------------------------------

-- 9a. Protected identity, ownership, and audit columns cannot be updated
SELECT throws_ok(
  $$UPDATE public.buildings SET property_id = 'bbbbbbbb-0000-0000-0000-000000000002' WHERE id = 'cccccccc-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot update buildings.property_id'
);

SELECT throws_ok(
  $$UPDATE public.floors SET id = 'dddddddd-0000-0000-0000-000000000099' WHERE id = 'dddddddd-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot update floors.id'
);

SELECT throws_ok(
  $$UPDATE public.rooms SET created_by = 'aaaaaaaa-0000-0000-0000-000000000002' WHERE id = 'eeeeeeee-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot update rooms.created_by'
);

SELECT throws_ok(
  $$UPDATE public.beds SET property_id = 'bbbbbbbb-0000-0000-0000-000000000002' WHERE id = 'ffffffff-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot update beds.property_id'
);

-- 9b. Cannot move children to another owner property via parent reassignment
SELECT throws_ok(
  $$UPDATE public.floors SET building_id = 'cccccccc-0000-0000-0000-000000000002' WHERE id = 'dddddddd-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot reassign floor to a building in Owner B property'
);

SELECT throws_ok(
  $$UPDATE public.rooms SET floor_id = 'dddddddd-0000-0000-0000-000000000002' WHERE id = 'eeeeeeee-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot reassign room to a floor in Owner B property'
);

SELECT throws_ok(
  $$UPDATE public.beds SET room_id = 'eeeeeeee-0000-0000-0000-000000000002' WHERE id = 'ffffffff-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner A cannot reassign bed to a room in Owner B property'
);

-- 9c. Multi-property owner cannot bypass correlated property_id checks on INSERT or UPDATE
SELECT lives_ok(
  $$INSERT INTO public.properties (id, owner_user_id, name, city) VALUES ('bbbbbbbb-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Sunrise Annex', 'Bengaluru')$$,
  'Owner A can create a second property'
);

SELECT lives_ok(
  $$INSERT INTO public.buildings (id, property_id, name) VALUES ('cccccccc-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000003', 'Annex Block')$$,
  'Owner A can create an active building in their second property'
);

SELECT throws_ok(
  $$INSERT INTO public.floors (property_id, building_id, floor_label) VALUES ('bbbbbbbb-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000004', 'Cross Annex Floor')$$,
  '42501',
  NULL,
  'Multi-property owner cannot insert floor into Property A using building from Property A2'
);

SELECT throws_ok(
  $$UPDATE public.floors SET building_id = 'cccccccc-0000-0000-0000-000000000004' WHERE id = 'dddddddd-0000-0000-0000-000000000001'$$,
  '23503',
  NULL,
  'Multi-property owner cannot reassign floor from Property A to building in Property A2'
);

-- 9d. Cannot reassign children to an inactive parent in the same property
SELECT throws_ok(
  $$UPDATE public.floors SET building_id = 'cccccccc-0000-0000-0000-000000000003' WHERE id = 'dddddddd-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Owner A cannot reassign floor to an inactive building'
);

SELECT throws_ok(
  $$UPDATE public.rooms SET floor_id = 'dddddddd-0000-0000-0000-000000000003' WHERE id = 'eeeeeeee-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Owner A cannot reassign room to an inactive floor'
);

SELECT throws_ok(
  $$UPDATE public.beds SET room_id = 'eeeeeeee-0000-0000-0000-000000000004' WHERE id = 'ffffffff-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Owner A cannot reassign bed to an inactive room'
);

SELECT lives_ok(
  $$UPDATE public.beds SET room_id = 'eeeeeeee-0000-0000-0000-000000000003' WHERE id = 'ffffffff-0000-0000-0000-000000000003'$$,
  'Owner A can reassign bed to an active room in the same property'
);

-- 9e. Existing child under subsequently deactivated parent stays readable and editable
UPDATE public.buildings
SET is_active = false
WHERE id = 'cccccccc-0000-0000-0000-000000000001';

SELECT is(
  (SELECT count(*)::int FROM public.floors WHERE id = 'dddddddd-0000-0000-0000-000000000001'),
  1,
  'Existing floor remains readable after parent building is deactivated'
);

SELECT lives_ok(
  $$UPDATE public.floors SET floor_label = 'Ground (Legacy)' WHERE id = 'dddddddd-0000-0000-0000-000000000001'$$,
  'Owner A can still edit permitted fields on existing floor after parent building is deactivated'
);

SELECT * FROM finish();
ROLLBACK;
