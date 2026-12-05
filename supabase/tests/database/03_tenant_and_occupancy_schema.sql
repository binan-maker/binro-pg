-- ============================================================================
-- BinRo PG — Stage 03 pgTAP Tests: Tenants & Occupancy Schema, Constraints & Triggers
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(82);

-- ----------------------------------------------------------------------------
-- 1. Tables & Columns
-- ----------------------------------------------------------------------------

SELECT has_table('public', 'tenants', 'public.tenants table exists');
SELECT has_table('public', 'tenant_stays', 'public.tenant_stays table exists');

SELECT columns_are(
  'public',
  'tenants',
  ARRAY[
    'id', 'property_id', 'full_name', 'phone_e164', 'alternate_phone_e164',
    'emergency_contact_name', 'emergency_contact_phone_e164', 'notes',
    'status', 'created_by', 'created_at', 'updated_at'
  ],
  'public.tenants has expected Stage 03 columns without Aadhaar/PAN/KYC'
);

SELECT columns_are(
  'public',
  'tenant_stays',
  ARRAY[
    'id', 'property_id', 'tenant_id', 'bed_id', 'previous_stay_id',
    'check_in_date', 'check_out_date', 'status', 'notes',
    'created_by', 'closed_by', 'created_at', 'updated_at'
  ],
  'public.tenant_stays has expected Stage 03 columns without financial columns'
);

SELECT col_is_pk('public', 'tenants', 'id', 'tenants.id is primary key');
SELECT col_is_pk('public', 'tenant_stays', 'id', 'tenant_stays.id is primary key');

-- ----------------------------------------------------------------------------
-- 2. Unique Constraints, Composite Foreign Keys & Indexes
-- ----------------------------------------------------------------------------

SELECT col_is_unique('public', 'beds', ARRAY['id', 'property_id'], 'beds exposes composite unique (id, property_id)');
SELECT col_is_unique('public', 'tenants', ARRAY['id', 'property_id'], 'tenants exposes composite unique (id, property_id)');
SELECT col_is_unique('public', 'tenant_stays', ARRAY['id', 'property_id'], 'tenant_stays exposes composite unique (id, property_id)');
SELECT col_is_unique('public', 'tenant_stays', ARRAY['id', 'tenant_id', 'property_id'], 'tenant_stays exposes composite unique (id, tenant_id, property_id)');
SELECT col_is_unique('public', 'tenant_stays', ARRAY['id', 'check_out_date'], 'tenant_stays exposes composite unique (id, check_out_date)');

SELECT fk_ok('public', 'tenants', 'property_id', 'public', 'properties', 'id', 'tenants.property_id references properties.id');
SELECT fk_ok(
  'public', 'tenant_stays', ARRAY['tenant_id', 'property_id'],
  'public', 'tenants', ARRAY['id', 'property_id'],
  'tenant_stays enforces same-property composite FK to tenants'
);
SELECT fk_ok(
  'public', 'tenant_stays', ARRAY['bed_id', 'property_id'],
  'public', 'beds', ARRAY['id', 'property_id'],
  'tenant_stays enforces same-property composite FK to beds'
);
SELECT fk_ok(
  'public', 'tenant_stays', ARRAY['previous_stay_id', 'tenant_id', 'property_id'],
  'public', 'tenant_stays', ARRAY['id', 'tenant_id', 'property_id'],
  'tenant_stays enforces same-tenant same-property composite FK to previous_stay_id'
);
SELECT fk_ok(
  'public', 'tenant_stays', ARRAY['previous_stay_id', 'check_in_date'],
  'public', 'tenant_stays', ARRAY['id', 'check_out_date'],
  'tenant_stays enforces declarative date-consistency FK (previous_stay_id, check_in_date)'
);

SELECT has_index('public', 'tenants', 'tenants_property_status_name_idx', 'tenants_property_status_name_idx exists');
SELECT has_index('public', 'tenants', 'tenants_property_phone_idx', 'tenants_property_phone_idx exists');
SELECT has_index('public', 'tenant_stays', 'tenant_stays_one_active_per_bed_uidx', 'tenant_stays_one_active_per_bed_uidx exists');
SELECT has_index('public', 'tenant_stays', 'tenant_stays_one_active_per_tenant_uidx', 'tenant_stays_one_active_per_tenant_uidx exists');
SELECT has_index('public', 'tenant_stays', 'tenant_stays_previous_stay_uidx', 'tenant_stays_previous_stay_uidx exists');
SELECT has_index('public', 'tenant_stays', 'tenant_stays_property_status_checkin_idx', 'tenant_stays_property_status_checkin_idx exists');
SELECT has_index('public', 'tenant_stays', 'tenant_stays_tenant_checkin_idx', 'tenant_stays_tenant_checkin_idx exists');
SELECT has_index('public', 'tenant_stays', 'tenant_stays_bed_status_idx', 'tenant_stays_bed_status_idx exists');

-- Decision B3: verify zero unique indexes exist on tenants involving phone_e164
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_index AS i
    JOIN pg_catalog.pg_class AS c ON c.oid = i.indrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute AS a
      ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
    WHERE n.nspname = 'public'
      AND c.relname = 'tenants'
      AND a.attname = 'phone_e164'
      AND i.indisunique
  ),
  0,
  'Decision B3: no unique index exists on tenants.phone_e164'
);

-- ----------------------------------------------------------------------------
-- 3. Triggers Exist
-- ----------------------------------------------------------------------------

SELECT has_trigger('public', 'tenants', 'normalize_tenant_phones_trg', 'normalize_tenant_phones_trg trigger exists');
SELECT has_trigger('public', 'tenants', 'guard_tenant_archival_trg', 'guard_tenant_archival_trg trigger exists');
SELECT has_trigger('public', 'tenants', 'set_tenants_updated_at', 'set_tenants_updated_at trigger exists');
SELECT has_trigger('public', 'beds', 'guard_bed_deactivation_trg', 'guard_bed_deactivation_trg trigger exists');
SELECT has_trigger('public', 'tenant_stays', 'guard_tenant_stay_insert_trg', 'guard_tenant_stay_insert_trg trigger exists');
SELECT has_trigger('public', 'tenant_stays', 'guard_tenant_stay_update_trg', 'guard_tenant_stay_update_trg trigger exists');
SELECT has_trigger('public', 'tenant_stays', 'set_tenant_stays_updated_at', 'set_tenant_stays_updated_at trigger exists');

-- ----------------------------------------------------------------------------
-- 4. Phone Normalization Behavior (Stage 02 Preserved + Stage 03 Tenant Rules)
-- ----------------------------------------------------------------------------

SELECT is(
  app_private.normalize_e164_phone('9876543210'),
  '+9876543210',
  'Existing Stage 02 normalize_e164_phone() remains untouched'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('9876543210'),
  '+919876543210',
  'Stage 03 normalizer converts 10-digit Indian mobile (6-9) to +91'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('098765 43210'),
  '+919876543210',
  'Stage 03 normalizer converts 11-digit zero-prefixed formatted Indian mobile to +91'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('+91-98765-43210'),
  '+919876543210',
  'Stage 03 normalizer strips spaces and hyphens for +91 numbers'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('+1 (415) 555-0199'),
  '+14155550199',
  'Stage 03 normalizer supports international E.164 numbers'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('   '),
  NULL,
  'Stage 03 normalizer maps blank strings to NULL'
);

SELECT is(
  app_private.normalize_tenant_phone_e164(NULL),
  NULL,
  'Stage 03 normalizer maps NULL to NULL'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('09845000001'),
  '+919845000001',
  'Stage 03 normalizer accepts 11-digit 0-prefixed Indian mobile 09845000001'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('+919845000001'),
  '+919845000001',
  'Stage 03 normalizer accepts explicit +91 E.164 Indian mobile'
);

SELECT is(
  app_private.normalize_tenant_phone_e164('  +14155550199  '),
  '+14155550199',
  'Stage 03 normalizer accepts explicit +E.164 international number with outer spaces'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('abc123')$$,
  '23514',
  NULL,
  'Stage 03 normalizer raises check_violation for invalid nonblank phone'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('0123456789')$$,
  '23514',
  NULL,
  'Stage 03 normalizer raises check_violation for 10-digit number starting with 0'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('5123456789')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects invalid 10-digit Indian number starting with 5'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('1234567890')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects unprefixed 10-digit number starting with 1'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('987654321')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects truncated 9-digit unprefixed number'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('9876543')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects arbitrary 7-digit unprefixed number'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('---')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects separator-only hyphen string'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('()')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects empty parentheses punctuation string'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('+')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects bare plus sign'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('+0123456789')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects malformed +0 country code'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('+12345')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects too-short +E.164 number'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('++919845000001')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects double-plus prefix'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('+ 919845000001')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects whitespace immediately after plus'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('-9845000001')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects leading hyphen'
);

SELECT throws_ok(
  $$SELECT app_private.normalize_tenant_phone_e164('((9845000001')$$,
  '23514',
  NULL,
  'Stage 03 normalizer rejects unbalanced parentheses'
);

-- ----------------------------------------------------------------------------
-- 5. Fixture Setup & Tenant/Stay Constraint Verification
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('11000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919811111101', '{"full_name":"Owner Schema"}'::jsonb, now(), now()),
  ('11000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919811111102', '{"full_name":"Owner Two"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city)
VALUES
  ('21000000-0000-0000-0000-000000000001', '11000000-0000-0000-0000-000000000001', 'Schema PG One', 'Bengaluru'),
  ('21000000-0000-0000-0000-000000000002', '11000000-0000-0000-0000-000000000001', 'Schema PG Two', 'Mysuru');

INSERT INTO public.buildings (id, property_id, name, created_by)
VALUES
  ('31000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', 'Alpha Block', '11000000-0000-0000-0000-000000000001'),
  ('31000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002', 'Beta Block', '11000000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, created_by)
VALUES
  ('41000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'G', '11000000-0000-0000-0000-000000000001'),
  ('41000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000002', 'G', '11000000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, created_by)
VALUES
  ('51000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', '101', '11000000-0000-0000-0000-000000000001'),
  ('51000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000002', '201', '11000000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, created_by)
VALUES
  ('61000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'B1', '11000000-0000-0000-0000-000000000001'),
  ('61000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', '51000000-0000-0000-0000-000000000001', 'B2', '11000000-0000-0000-0000-000000000001'),
  ('61000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000002', '51000000-0000-0000-0000-000000000002', 'B1', '11000000-0000-0000-0000-000000000001');

-- Simulate authenticated Owner One for trigger auth.uid() checks inside schema test
SET LOCAL "request.jwt.claims" = '{"sub":"11000000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164, alternate_phone_e164, emergency_contact_name, emergency_contact_phone_e164, notes, created_by)
    VALUES (
      '71000000-0000-0000-0000-000000000001',
      '21000000-0000-0000-0000-000000000001',
      '  Arjun Verma  ',
      '9876543210',
      '   ',
      'Meena Verma',
      '09811122233',
      'Veg meals preferred',
      '11000000-0000-0000-0000-000000000001'
    );
  $$,
  'Tenant insert normalizes Indian phones, maps blank alternate phone to NULL, and trims name'
);

SELECT is(
  (
    SELECT full_name || '|' || phone_e164 || '|' || (alternate_phone_e164 IS NULL)::text || '|' || emergency_contact_phone_e164
    FROM public.tenants
    WHERE id = '71000000-0000-0000-0000-000000000001'
  ),
  'Arjun Verma|+919876543210|true|+919811122233',
  'Stored tenant row holds trimmed full_name and E.164 normalized contact phones'
);

SELECT lives_ok(
  $$
    INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
    VALUES
      ('71000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', 'Karan Verma (Brother)', '+919876543210', '11000000-0000-0000-0000-000000000001'),
      ('71000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000001', 'No-Phone Tenant', NULL, '11000000-0000-0000-0000-000000000001');
  $$,
  'Decision B3: multiple tenants in same property may share phone_e164 or have NULL phone_e164'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, created_by) VALUES ('21000000-0000-0000-0000-000000000001', '   ', '11000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Empty/whitespace tenant full_name is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, notes, created_by) VALUES ('21000000-0000-0000-0000-000000000001', 'Bad Notes', '   ', '11000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Whitespace-only tenant notes is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, emergency_contact_name, created_by) VALUES ('21000000-0000-0000-0000-000000000001', 'Bad Contact', ' ', '11000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Whitespace-only emergency_contact_name is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, status, created_by) VALUES ('21000000-0000-0000-0000-000000000001', 'Bad Status', 'vacated', '11000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Invalid tenant status is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164, created_by) VALUES ('21000000-0000-0000-0000-000000000001', 'Bad Phone', '12345', '11000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Invalid non-blank tenant phone_e164 is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, alternate_phone_e164, created_by) VALUES ('21000000-0000-0000-0000-000000000001', 'Bad Alt Phone', 'not-a-phone', '11000000-0000-0000-0000-000000000001')$$,
  '23514',
  NULL,
  'Invalid non-blank alternate_phone_e164 is rejected'
);

-- Stay integrity tests
SELECT lives_ok(
  $$
    INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, created_by)
    VALUES ('81000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000001', '61000000-0000-0000-0000-000000000001', DATE '2026-11-30', '11000000-0000-0000-0000-000000000001');
  $$,
  'Initial active stay check-in succeeds with NULL previous_stay_id under MATCH SIMPLE FK'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, created_by)
    VALUES ('21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', '61000000-0000-0000-0000-000000000001', DATE '2026-11-30', '11000000-0000-0000-0000-000000000001');
  $$,
  '23505',
  NULL,
  'Decision C1: second active stay on the same bed is rejected by tenant_stays_one_active_per_bed_uidx'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, created_by)
    VALUES ('21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000001', '61000000-0000-0000-0000-000000000002', DATE '2026-11-30', '11000000-0000-0000-0000-000000000001');
  $$,
  '23505',
  NULL,
  'Decision C1: second active stay for the same tenant is rejected by tenant_stays_one_active_per_tenant_uidx'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, created_by)
    VALUES ('21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', '61000000-0000-0000-0000-000000000003', DATE '2026-11-30', '11000000-0000-0000-0000-000000000001');
  $$,
  '23503',
  NULL,
  'Cross-property stay referencing bed in Property Two from Property One is rejected with 23503'
);

SELECT throws_ok(
  $$
    UPDATE public.tenant_stays
    SET status = 'vacated', check_out_date = DATE '2026-11-29', closed_by = '11000000-0000-0000-0000-000000000001'
    WHERE id = '81000000-0000-0000-0000-000000000001';
  $$,
  '23514',
  NULL,
  'Checkout with check_out_date < check_in_date is rejected'
);

SELECT lives_ok(
  $$
    UPDATE public.tenant_stays
    SET status = 'vacated', check_out_date = DATE '2026-11-30', closed_by = '11000000-0000-0000-0000-000000000001'
    WHERE id = '81000000-0000-0000-0000-000000000001';
  $$,
  'Same-day checkout (check_out_date = check_in_date) succeeds'
);

SELECT lives_ok(
  $$
    INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, created_by)
    VALUES ('81000000-0000-0000-0000-000000000002', '21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000002', '61000000-0000-0000-0000-000000000001', DATE '2026-11-30', '11000000-0000-0000-0000-000000000001');
  $$,
  'Same-day turnover check-in on vacated bed succeeds on the same calendar date'
);

SELECT lives_ok(
  $$
    INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, created_by)
    VALUES ('81000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000001', '61000000-0000-0000-0000-000000000002', DATE '2026-12-01', '11000000-0000-0000-0000-000000000001');
  $$,
  'Tenant can check in to a new stay after vacating prior stay while history is preserved'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, created_by)
    VALUES ('21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000003', '61000000-0000-0000-0000-000000000002', DATE '2026-12-01', 'pending', '11000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Invalid stay status is rejected'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, check_out_date, status, created_by)
    VALUES ('21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000003', '61000000-0000-0000-0000-000000000003', DATE '2026-12-01', DATE '2026-12-02', 'active', '11000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Active stay cannot be inserted with non-null check_out_date'
);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, notes, created_by)
    VALUES ('21000000-0000-0000-0000-000000000001', '71000000-0000-0000-0000-000000000003', '61000000-0000-0000-0000-000000000002', DATE '2026-12-01', '   ', '11000000-0000-0000-0000-000000000001');
  $$,
  '23514',
  NULL,
  'Whitespace-only stay notes is rejected'
);

-- Transfer lineage date consistency enforcement (trigger + declarative FK)
SELECT lives_ok(
  $$
    UPDATE public.tenant_stays
    SET status = 'vacated', check_out_date = DATE '2026-12-02', closed_by = '11000000-0000-0000-0000-000000000001'
    WHERE id = '81000000-0000-0000-0000-000000000002';
  $$,
  'Vacate Bed 1 so it is open for transfer test'
);

SELECT lives_ok(
  $$
    SELECT public.transfer_tenant_bed(
      '81000000-0000-0000-0000-000000000003',
      '61000000-0000-0000-0000-000000000001',
      DATE '2026-12-03',
      'Moved back to Bed 1'
    );
  $$,
  'Transfer sets identical transfer date on old check_out_date and new check_in_date'
);

SELECT is(
  (
    SELECT
      (old_s.check_out_date = new_s.check_in_date)::text
      || '|' || old_s.check_out_date::text
      || '|' || old_s.status
      || '|' || new_s.status
    FROM public.tenant_stays AS old_s
    JOIN public.tenant_stays AS new_s ON new_s.previous_stay_id = old_s.id
    WHERE old_s.id = '81000000-0000-0000-0000-000000000003'
  ),
  'true|2026-12-03|transferred|active',
  'Previous stay check_out_date and replacement stay check_in_date equal the transfer date'
);

-- Direct mismatch test even under postgres + GUC: replacement check_in_date <> prev check_out_date fails
SELECT throws_ok(
  $$
    DO $do$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'on', true);
      UPDATE public.tenant_stays
      SET status = 'transferred', check_out_date = DATE '2026-12-04', closed_by = '11000000-0000-0000-0000-000000000001'
      WHERE tenant_id = '71000000-0000-0000-0000-000000000001' AND status = 'active';
      INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, previous_stay_id, check_in_date, created_by)
      SELECT property_id, tenant_id, '61000000-0000-0000-0000-000000000002', id, DATE '2026-12-05', '11000000-0000-0000-0000-000000000001'
      FROM public.tenant_stays
      WHERE tenant_id = '71000000-0000-0000-0000-000000000001' AND check_out_date = DATE '2026-12-04';
    END;
    $do$;
  $$,
  '23514',
  NULL,
  'Replacement stay with check_in_date <> previous_stay.check_out_date is rejected'
);

-- Deterministic updated_at trigger verification
INSERT INTO public.tenants (id, property_id, full_name, created_by, created_at, updated_at)
VALUES (
  '71000000-0000-0000-0000-000000000004',
  '21000000-0000-0000-0000-000000000001',
  'Timestamp Tenant',
  '11000000-0000-0000-0000-000000000001',
  '2025-01-01T00:00:00Z'::timestamptz,
  '2025-01-01T00:00:00Z'::timestamptz
);

UPDATE public.tenants
SET full_name = 'Timestamp Tenant Updated'
WHERE id = '71000000-0000-0000-0000-000000000004';

SELECT ok(
  (
    SELECT updated_at > '2025-01-01T00:00:00Z'::timestamptz
       AND updated_at = pg_catalog.now()
    FROM public.tenants
    WHERE id = '71000000-0000-0000-0000-000000000004'
  ),
  'Updating a tenant advances updated_at deterministically via set_tenants_updated_at trigger'
);

SELECT * FROM finish();
ROLLBACK;
