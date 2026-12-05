-- ============================================================================
-- BinRo PG — Stage 02 pgTAP Tests: Schema, Triggers & Data Integrity
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(71);

-- ----------------------------------------------------------------------------
-- 1. Schemas & Tables Exist
-- ----------------------------------------------------------------------------

SELECT has_schema('app_private', 'Private internal schema app_private exists');
SELECT has_table('public', 'profiles', 'public.profiles table exists');
SELECT has_table('public', 'properties', 'public.properties table exists');
SELECT has_table('public', 'property_members', 'public.property_members table exists');
SELECT has_table('public', 'buildings', 'public.buildings table exists');
SELECT has_table('public', 'floors', 'public.floors table exists');
SELECT has_table('public', 'rooms', 'public.rooms table exists');
SELECT has_table('public', 'beds', 'public.beds table exists');

-- ----------------------------------------------------------------------------
-- 2. Required Columns Exist
-- ----------------------------------------------------------------------------

SELECT columns_are(
  'public',
  'profiles',
  ARRAY['id', 'full_name', 'phone_e164', 'created_at', 'updated_at'],
  'public.profiles has expected columns'
);

SELECT columns_are(
  'public',
  'properties',
  ARRAY[
    'id', 'owner_user_id', 'name', 'address_line', 'locality', 'city',
    'state', 'postal_code', 'country_code', 'timezone', 'currency_code',
    'status', 'created_at', 'updated_at'
  ],
  'public.properties has expected columns'
);

SELECT columns_are(
  'public',
  'property_members',
  ARRAY[
    'id', 'property_id', 'user_id', 'role', 'status',
    'invited_by', 'created_at', 'updated_at'
  ],
  'public.property_members has expected columns'
);

SELECT columns_are(
  'public',
  'buildings',
  ARRAY['id', 'property_id', 'name', 'is_active', 'created_by', 'created_at', 'updated_at'],
  'public.buildings has expected columns'
);

SELECT columns_are(
  'public',
  'floors',
  ARRAY[
    'id', 'property_id', 'building_id', 'floor_label', 'sort_order',
    'is_active', 'created_by', 'created_at', 'updated_at'
  ],
  'public.floors has expected columns'
);

SELECT columns_are(
  'public',
  'rooms',
  ARRAY[
    'id', 'property_id', 'floor_id', 'room_label',
    'is_active', 'created_by', 'created_at', 'updated_at'
  ],
  'public.rooms has expected columns'
);

SELECT columns_are(
  'public',
  'beds',
  ARRAY[
    'id', 'property_id', 'room_id', 'bed_label',
    'is_active', 'created_by', 'created_at', 'updated_at'
  ],
  'public.beds has expected columns'
);

-- ----------------------------------------------------------------------------
-- 3. Primary Keys, Foreign Keys, Unique Constraints & Indexes
-- ----------------------------------------------------------------------------

SELECT col_is_pk('public', 'profiles', 'id', 'profiles.id is primary key');
SELECT col_is_pk('public', 'properties', 'id', 'properties.id is primary key');
SELECT col_is_pk('public', 'property_members', 'id', 'property_members.id is primary key');
SELECT col_is_pk('public', 'buildings', 'id', 'buildings.id is primary key');
SELECT col_is_pk('public', 'floors', 'id', 'floors.id is primary key');
SELECT col_is_pk('public', 'rooms', 'id', 'rooms.id is primary key');
SELECT col_is_pk('public', 'beds', 'id', 'beds.id is primary key');

SELECT fk_ok('public', 'profiles', 'id', 'auth', 'users', 'id', 'profiles.id references auth.users.id');
SELECT fk_ok('public', 'properties', 'owner_user_id', 'auth', 'users', 'id', 'properties.owner_user_id references auth.users.id');
SELECT fk_ok('public', 'property_members', 'property_id', 'public', 'properties', 'id', 'property_members.property_id references properties.id');
SELECT fk_ok(
  'public', 'floors', ARRAY['building_id', 'property_id'],
  'public', 'buildings', ARRAY['id', 'property_id'],
  'floors enforces same-property composite FK to buildings'
);
SELECT fk_ok(
  'public', 'rooms', ARRAY['floor_id', 'property_id'],
  'public', 'floors', ARRAY['id', 'property_id'],
  'rooms enforces same-property composite FK to floors'
);
SELECT fk_ok(
  'public', 'beds', ARRAY['room_id', 'property_id'],
  'public', 'rooms', ARRAY['id', 'property_id'],
  'beds enforces same-property composite FK to rooms'
);

SELECT col_is_unique('public', 'property_members', ARRAY['property_id', 'user_id'], 'property_members prevents duplicate user per property');

SELECT has_index('public', 'profiles', 'profiles_phone_e164_uidx', 'profiles_phone_e164_uidx exists');
SELECT has_index('public', 'properties', 'properties_owner_user_id_idx', 'properties_owner_user_id_idx exists');
SELECT has_index('public', 'property_members', 'property_members_user_status_idx', 'property_members_user_status_idx exists');
SELECT has_index('public', 'buildings', 'buildings_property_lower_name_uidx', 'buildings_property_lower_name_uidx exists');
SELECT has_index('public', 'floors', 'floors_building_lower_label_uidx', 'floors_building_lower_label_uidx exists');
SELECT has_index('public', 'rooms', 'rooms_floor_lower_label_uidx', 'rooms_floor_lower_label_uidx exists');
SELECT has_index('public', 'beds', 'beds_room_lower_label_uidx', 'beds_room_lower_label_uidx exists');

-- ----------------------------------------------------------------------------
-- 4. Triggers Exist
-- ----------------------------------------------------------------------------

SELECT has_trigger('auth', 'users', 'on_auth_user_created', 'on_auth_user_created trigger exists');
SELECT has_trigger('auth', 'users', 'on_auth_user_phone_updated', 'on_auth_user_phone_updated trigger exists');
SELECT has_trigger('public', 'profiles', 'set_profiles_updated_at', 'set_profiles_updated_at trigger exists');
SELECT has_trigger('public', 'properties', 'set_properties_updated_at', 'set_properties_updated_at trigger exists');
SELECT has_trigger('public', 'property_members', 'set_property_members_updated_at', 'set_property_members_updated_at trigger exists');
SELECT has_trigger('public', 'buildings', 'set_buildings_updated_at', 'set_buildings_updated_at trigger exists');
SELECT has_trigger('public', 'floors', 'set_floors_updated_at', 'set_floors_updated_at trigger exists');
SELECT has_trigger('public', 'rooms', 'set_rooms_updated_at', 'set_rooms_updated_at trigger exists');
SELECT has_trigger('public', 'beds', 'set_beds_updated_at', 'set_beds_updated_at trigger exists');

-- ----------------------------------------------------------------------------
-- 5. Fixture Setup & Trigger Verification
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  (
    '10000000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    '919811111111',
    '{"full_name": "  Ramesh Kumar  ", "role": "super_admin"}'::jsonb,
    now(),
    now()
  ),
  (
    '10000000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    '+919822222222',
    NULL,
    now(),
    now()
  ),
  (
    '10000000-0000-0000-0000-000000000003',
    'authenticated',
    'authenticated',
    '919833333333',
    '{"full_name": "Suresh Warden"}'::jsonb,
    now(),
    now()
  );

SELECT is(
  (SELECT phone_e164 || '|' || full_name FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000001'),
  '+919811111111|Ramesh Kumar',
  'Profile trigger normalizes phone_e164 and trims full_name'
);

SELECT is(
  (SELECT (full_name IS NULL)::text || '|' || phone_e164 FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000002'),
  'true|+919822222222',
  'Profile trigger handles NULL raw_user_meta_data cleanly'
);

SELECT lives_ok(
  $$
    INSERT INTO public.profiles (id, full_name, phone_e164)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Duplicate Attempt', '+919811111111')
    ON CONFLICT (id) DO NOTHING;
  $$,
  'Repeated profile creation safely avoids duplicate profiles'
);

UPDATE auth.users
SET phone = '919899999999'
WHERE id = '10000000-0000-0000-0000-000000000002';

SELECT is(
  (SELECT phone_e164 FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000000002'),
  '+919899999999',
  'Updating auth.users.phone synchronizes public.profiles.phone_e164'
);

-- ----------------------------------------------------------------------------
-- 6. Relational & Integrity Constraints
-- ----------------------------------------------------------------------------

INSERT INTO public.properties (id, owner_user_id, name, locality, city, state)
VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Sunrise PG', 'Koramangala', 'Bengaluru', 'Karnataka'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Lotus Hostel', 'Kothrud', 'Pune', 'Maharashtra');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'warden', 'active', '10000000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, created_by)
VALUES
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Main Block', '10000000-0000-0000-0000-000000000001'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'Lotus Wing', '10000000-0000-0000-0000-000000000002');

INSERT INTO public.floors (id, property_id, building_id, floor_label, sort_order, created_by)
VALUES
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Ground Floor', 0, '10000000-0000-0000-0000-000000000001'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000002', 'First Floor', 1, '10000000-0000-0000-0000-000000000002');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, created_by)
VALUES
  ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '101', '10000000-0000-0000-0000-000000000001'),
  ('50000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-000000000002', '201', '10000000-0000-0000-0000-000000000002');

INSERT INTO public.beds (id, property_id, room_id, bed_label, created_by)
VALUES
  ('60000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'Bed A', '10000000-0000-0000-0000-000000000001');

SELECT throws_ok(
  $$
    INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'warden', 'active', '10000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Owner cannot be added as a warden on their own property'
);

SELECT throws_ok(
  $$
    INSERT INTO public.buildings (property_id, name, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '  main block ', '10000000-0000-0000-0000-000000000001');
  $$,
  '23505',
  NULL,
  'Duplicate building name (case/whitespace insensitive) within property is rejected'
);

SELECT lives_ok(
  $$
    INSERT INTO public.buildings (property_id, name, created_by)
    VALUES ('20000000-0000-0000-0000-000000000002', 'Main Block', '10000000-0000-0000-0000-000000000002');
  $$,
  'Identical building name in a different property is allowed'
);

SELECT throws_ok(
  $$
    INSERT INTO public.floors (property_id, building_id, floor_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'ground floor', '10000000-0000-0000-0000-000000000001');
  $$,
  '23505',
  NULL,
  'Duplicate floor label within building is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', ' 101 ', '10000000-0000-0000-0000-000000000001');
  $$,
  '23505',
  NULL,
  'Duplicate room label within floor is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'bed a', '10000000-0000-0000-0000-000000000001');
  $$,
  '23505',
  NULL,
  'Duplicate bed label within room is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'warden', 'active', '10000000-0000-0000-0000-000000000001');
  $$,
  '23505',
  NULL,
  'Duplicate property_members row for same property and user is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.floors (property_id, building_id, floor_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'Cross Floor', '10000000-0000-0000-0000-000000000001');
  $$,
  '23503',
  NULL,
  'Floor referencing building in another property is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000002', '999', '10000000-0000-0000-0000-000000000001');
  $$,
  '23503',
  NULL,
  'Room referencing floor in another property is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002', 'Bed X', '10000000-0000-0000-0000-000000000001');
  $$,
  '23503',
  NULL,
  'Bed referencing room in another property is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.properties (owner_user_id, name, status)
    VALUES ('10000000-0000-0000-0000-000000000001', 'Invalid Status PG', 'deleted');
  $$,
  '23514',
  NULL,
  'Invalid property status is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.properties (owner_user_id, name, currency_code)
    VALUES ('10000000-0000-0000-0000-000000000001', 'USD PG', 'USD');
  $$,
  '23514',
  NULL,
  'Non-INR property currency_code is rejected in V1'
);

SELECT throws_ok(
  $$
    INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
    VALUES ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', 'owner', 'active', '10000000-0000-0000-0000-000000000002');
  $$,
  '23514',
  NULL,
  'Invalid property_members role is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
    VALUES ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', 'warden', 'pending', '10000000-0000-0000-0000-000000000002');
  $$,
  '23514',
  NULL,
  'Invalid property_members status is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.properties (owner_user_id, name)
    VALUES ('10000000-0000-0000-0000-000000000001', '   ');
  $$,
  '23514',
  NULL,
  'Empty/whitespace property name is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.buildings (property_id, name, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '   ', '10000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Empty/whitespace building name is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.floors (property_id, building_id, floor_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '  ', '10000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Empty/whitespace floor label is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', '', '10000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Empty room label is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
    VALUES ('20000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', ' ', '10000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Empty/whitespace bed label is rejected'
);

SELECT throws_ok(
  $$
    UPDATE public.profiles
    SET full_name = '   '
    WHERE id = '10000000-0000-0000-0000-000000000001';
  $$,
  '23514',
  NULL,
  'Empty/whitespace profile full_name is rejected'
);

-- ----------------------------------------------------------------------------
-- 7. Deterministic updated_at Trigger Verification
-- ----------------------------------------------------------------------------

INSERT INTO public.properties (id, owner_user_id, name, created_at, updated_at)
VALUES (
  '20000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000001',
  'Timestamp Test PG',
  '2025-01-01T00:00:00Z'::timestamptz,
  '2025-01-01T00:00:00Z'::timestamptz
);

UPDATE public.properties
SET name = 'Timestamp Test PG Updated'
WHERE id = '20000000-0000-0000-0000-000000000003';

SELECT ok(
  (
    SELECT updated_at > '2025-01-01T00:00:00Z'::timestamptz
       AND updated_at = pg_catalog.now()
    FROM public.properties
    WHERE id = '20000000-0000-0000-0000-000000000003'
  ),
  'Updating a property advances updated_at deterministically via set_properties_updated_at trigger'
);

INSERT INTO public.buildings (id, property_id, name, created_by, created_at, updated_at)
VALUES (
  '30000000-0000-0000-0000-000000000003',
  '20000000-0000-0000-0000-000000000003',
  'Timestamp Block',
  '10000000-0000-0000-0000-000000000001',
  '2025-01-01T00:00:00Z'::timestamptz,
  '2025-01-01T00:00:00Z'::timestamptz
);

UPDATE public.buildings
SET name = 'Timestamp Block Updated'
WHERE id = '30000000-0000-0000-0000-000000000003';

SELECT ok(
  (
    SELECT updated_at > '2025-01-01T00:00:00Z'::timestamptz
       AND updated_at = pg_catalog.now()
    FROM public.buildings
    WHERE id = '30000000-0000-0000-0000-000000000003'
  ),
  'Updating a building advances updated_at deterministically via set_buildings_updated_at trigger'
);

SELECT * FROM finish();
ROLLBACK;
