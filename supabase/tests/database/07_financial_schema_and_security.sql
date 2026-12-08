-- ============================================================================
-- BinRo PG — Stage 05 (Phase 5A) pgTAP Tests: Financial Schema, Audit & Security
-- ============================================================================
-- Verifies ONLY Phase 5A deliverables:
--   1. All 6 financial tables, columns, paise types, PKs, composite UQs & FKs
--   2. Composite uniqueness added to public.rent_billing_periods
--   3. Cross-property / cross-stay / cross-tenant FK rejection
--   4. Seeded payment_methods & reference rules, duplicate deposit prevention,
--      active allocation uniqueness, and invalid transaction-type rejection
--   5. Internal audit helper security (OWNER TO postgres, search_path, revoked)
--   6. Custom GUC spoofing rejection, append-only audit log immutability,
--      and DEFERRABLE INITIALLY DEFERRED audit verification (single & multi-op)
--   7. Least-privilege grants, anon denial, owner-only audit SELECT, active
--      warden operational read-only access, and multi-tenant isolation
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(175);

-- ----------------------------------------------------------------------------
-- 1. Tables, Columns, Types, Primary Keys, Unique Keys, FKs, Triggers & Meta
-- ----------------------------------------------------------------------------

SELECT has_table('public', 'payment_methods', 'public.payment_methods table exists');
SELECT has_table('public', 'payments', 'public.payments table exists');
SELECT has_table('public', 'payment_allocations', 'public.payment_allocations table exists');
SELECT has_table('public', 'security_deposits', 'public.security_deposits table exists');
SELECT has_table('public', 'security_deposit_transactions', 'public.security_deposit_transactions table exists');
SELECT has_table('public', 'financial_audit_logs', 'public.financial_audit_logs table exists');

SELECT columns_are(
  'public',
  'payment_methods',
  ARRAY['code', 'label', 'requires_reference', 'is_active', 'sort_order', 'created_at'],
  'public.payment_methods has expected columns'
);

SELECT columns_are(
  'public',
  'payments',
  ARRAY[
    'id', 'property_id', 'stay_id', 'tenant_id', 'payment_date', 'amount_paise',
    'payment_method_code', 'reference', 'notes', 'status', 'supersedes_payment_id',
    'reversed_at', 'reversed_by', 'reversal_reason', 'recorded_by', 'created_at', 'updated_at',
    'idempotency_key', 'idempotency_request_hash'
  ],
  'public.payments has expected columns'
);

SELECT columns_are(
  'public',
  'payment_allocations',
  ARRAY[
    'id', 'payment_id', 'billing_period_id', 'stay_id', 'tenant_id', 'property_id',
    'amount_paise', 'status', 'allocation_source', 'reconciled_from_allocation_id',
    'reversed_at', 'reversed_by', 'reversal_reason', 'created_by', 'created_at', 'updated_at'
  ],
  'public.payment_allocations has expected columns'
);

SELECT columns_are(
  'public',
  'security_deposits',
  ARRAY[
    'id', 'property_id', 'stay_id', 'tenant_id', 'expected_amount_paise', 'status',
    'notes', 'settled_at', 'settled_by', 'settlement_notes', 'created_by', 'created_at', 'updated_at'
  ],
  'public.security_deposits has expected columns'
);

SELECT columns_are(
  'public',
  'security_deposit_transactions',
  ARRAY[
    'id', 'deposit_id', 'property_id', 'stay_id', 'tenant_id', 'transaction_type',
    'transaction_date', 'amount_paise', 'payment_method_code', 'reference', 'reason',
    'status', 'reversed_at', 'reversed_by', 'reversal_reason', 'recorded_by', 'created_at', 'updated_at',
    'idempotency_key', 'idempotency_request_hash'
  ],
  'public.security_deposit_transactions has expected columns'
);

SELECT columns_are(
  'public',
  'financial_audit_logs',
  ARRAY[
    'id', 'property_id', 'stay_id', 'tenant_id', 'correlation_id', 'transaction_xid',
    'entity_type', 'entity_id', 'payment_id', 'payment_allocation_id',
    'security_deposit_id', 'security_deposit_transaction_id', 'billing_period_id',
    'action', 'amount_paise', 'actor_id', 'reason', 'before_data', 'after_data', 'created_at'
  ],
  'public.financial_audit_logs has expected columns'
);

-- Integer paise bigint verification
SELECT col_type_is('public', 'payments', 'amount_paise', 'bigint', 'payments.amount_paise is bigint');
SELECT col_type_is('public', 'payment_allocations', 'amount_paise', 'bigint', 'payment_allocations.amount_paise is bigint');
SELECT col_type_is('public', 'security_deposits', 'expected_amount_paise', 'bigint', 'security_deposits.expected_amount_paise is bigint');
SELECT col_type_is('public', 'security_deposit_transactions', 'amount_paise', 'bigint', 'security_deposit_transactions.amount_paise is bigint');

-- Composite unique keys on rent_billing_periods + Phase 5A PKs/UQs
SELECT col_is_unique('public', 'rent_billing_periods', ARRAY['id', 'property_id'], 'rent_billing_periods exposes UNIQUE (id, property_id)');
SELECT col_is_unique('public', 'rent_billing_periods', ARRAY['id', 'stay_id', 'tenant_id', 'property_id'], 'rent_billing_periods exposes UNIQUE (id, stay_id, tenant_id, property_id)');
SELECT col_is_pk('public', 'payment_methods', 'code', 'payment_methods.code is PK');
SELECT col_is_pk('public', 'payments', 'id', 'payments.id is PK');
SELECT col_is_pk('public', 'payment_allocations', 'id', 'payment_allocations.id is PK');
SELECT col_is_pk('public', 'security_deposits', 'id', 'security_deposits.id is PK');
SELECT col_is_unique('public', 'security_deposits', ARRAY['stay_id'], 'security_deposits enforces 1 deposit header per stay');
SELECT col_is_pk('public', 'security_deposit_transactions', 'id', 'security_deposit_transactions.id is PK');
SELECT col_is_pk('public', 'financial_audit_logs', 'id', 'financial_audit_logs.id is PK');

-- Composite FKs & Indexes
SELECT fk_ok('public', 'payments', ARRAY['stay_id', 'tenant_id', 'property_id'], 'public', 'tenant_stays', ARRAY['id', 'tenant_id', 'property_id'], 'payments enforces stay/tenant/property FK');
SELECT fk_ok('public', 'payment_allocations', ARRAY['payment_id', 'stay_id', 'tenant_id', 'property_id'], 'public', 'payments', ARRAY['id', 'stay_id', 'tenant_id', 'property_id'], 'payment_allocations enforces payment stay/tenant/property FK');
SELECT fk_ok('public', 'payment_allocations', ARRAY['billing_period_id', 'stay_id', 'tenant_id', 'property_id'], 'public', 'rent_billing_periods', ARRAY['id', 'stay_id', 'tenant_id', 'property_id'], 'payment_allocations enforces billing_period stay/tenant/property FK');
SELECT fk_ok('public', 'security_deposits', ARRAY['stay_id', 'tenant_id', 'property_id'], 'public', 'tenant_stays', ARRAY['id', 'tenant_id', 'property_id'], 'security_deposits enforces stay/tenant/property FK');
SELECT fk_ok('public', 'security_deposit_transactions', ARRAY['deposit_id', 'stay_id', 'tenant_id', 'property_id'], 'public', 'security_deposits', ARRAY['id', 'stay_id', 'tenant_id', 'property_id'], 'security_deposit_transactions enforces deposit stay/tenant/property FK');
SELECT fk_ok('public', 'financial_audit_logs', ARRAY['stay_id', 'tenant_id', 'property_id'], 'public', 'tenant_stays', ARRAY['id', 'tenant_id', 'property_id'], 'financial_audit_logs enforces stay/tenant/property FK');

SELECT has_index('public', 'payments', 'payments_supersedes_uidx', 'payments_supersedes_uidx exists');
SELECT has_index('public', 'payment_allocations', 'payment_allocations_one_active_pair_uidx', 'payment_allocations_one_active_pair_uidx exists');
SELECT has_index('public', 'payment_allocations', 'payment_allocations_reconciled_from_uidx', 'payment_allocations_reconciled_from_uidx exists');

-- RLS enabled on all 6 tables
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (
        'payment_methods', 'payments', 'payment_allocations',
        'security_deposits', 'security_deposit_transactions', 'financial_audit_logs'
      )
      AND c.relrowsecurity = true
  ),
  6,
  'RLS enabled on all 6 Phase 5A financial tables'
);

-- Security execution metadata for audit helper & deferred audit verifier
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname IN ('append_financial_audit_log', 'verify_financial_audit_logged')
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
  ),
  2,
  'append_financial_audit_log and verify_financial_audit_logged are SECURITY DEFINER owned by postgres with empty search_path'
);

SELECT is(
  pg_catalog.has_function_privilege(
    'authenticated',
    'app_private.append_financial_audit_log(text, uuid, text, uuid, text, jsonb)',
    'EXECUTE'
  ),
  false,
  'authenticated does not have EXECUTE privilege on app_private.append_financial_audit_log'
);

-- Seeded payment_methods check
SELECT is(
  (
    SELECT string_agg(code || ':' || requires_reference::text, '|' ORDER BY sort_order)
    FROM public.payment_methods
    WHERE is_active = true
  ),
  'cash:false|upi:false|bank_transfer:true|card:false|cheque:true|other:false',
  'All 6 V1 payment methods seeded with exact requires_reference defaults'
);

-- ----------------------------------------------------------------------------
-- 2. Fixture Setup (Owner A/B, Active & Inactive Wardens, Stays & Periods)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa500000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919755050001', '{"full_name":"Owner A5"}'::jsonb, now(), now()),
  ('aa500000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919755050002', '{"full_name":"Owner B5"}'::jsonb, now(), now()),
  ('aa500000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919755050003', '{"full_name":"Warden A5"}'::jsonb, now(), now()),
  ('aa500000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919755050004', '{"full_name":"Suspended Warden5"}'::jsonb, now(), now()),
  ('aa500000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', '919755050005', '{"full_name":"Revoked Warden5"}'::jsonb, now(), now()),
  ('aa500000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', '919755050006', '{"full_name":"Outsider5"}'::jsonb, now(), now()),
  ('aa500000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', '919755050007', '{"full_name":"Invited Warden5"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('bb500000-0000-0000-0000-000000000001', 'aa500000-0000-0000-0000-000000000001', 'PG Five A', 'Bengaluru', 'active'),
  ('bb500000-0000-0000-0000-000000000002', 'aa500000-0000-0000-0000-000000000002', 'PG Five B', 'Pune', 'active'),
  ('bb500000-0000-0000-0000-000000000003', 'aa500000-0000-0000-0000-000000000001', 'PG Five Arch', 'Bengaluru', 'active');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb500000-0000-0000-0000-000000000001', 'aa500000-0000-0000-0000-000000000003', 'warden', 'active', 'aa500000-0000-0000-0000-000000000001'),
  ('bb500000-0000-0000-0000-000000000001', 'aa500000-0000-0000-0000-000000000004', 'warden', 'suspended', 'aa500000-0000-0000-0000-000000000001'),
  ('bb500000-0000-0000-0000-000000000001', 'aa500000-0000-0000-0000-000000000005', 'warden', 'revoked', 'aa500000-0000-0000-0000-000000000001'),
  ('bb500000-0000-0000-0000-000000000001', 'aa500000-0000-0000-0000-000000000007', 'warden', 'invited', 'aa500000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 'Block A5', true, 'aa500000-0000-0000-0000-000000000001'),
  ('cc500000-0000-0000-0000-000000000002', 'bb500000-0000-0000-0000-000000000002', 'Block B5', true, 'aa500000-0000-0000-0000-000000000002'),
  ('cc500000-0000-0000-0000-000000000003', 'bb500000-0000-0000-0000-000000000003', 'Block Arch5', true, 'aa500000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 'cc500000-0000-0000-0000-000000000001', 'F1', true, 'aa500000-0000-0000-0000-000000000001'),
  ('dd500000-0000-0000-0000-000000000002', 'bb500000-0000-0000-0000-000000000002', 'cc500000-0000-0000-0000-000000000002', 'F1', true, 'aa500000-0000-0000-0000-000000000002'),
  ('dd500000-0000-0000-0000-000000000003', 'bb500000-0000-0000-0000-000000000003', 'cc500000-0000-0000-0000-000000000003', 'F1', true, 'aa500000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 'dd500000-0000-0000-0000-000000000001', '101', true, 'aa500000-0000-0000-0000-000000000001'),
  ('ee500000-0000-0000-0000-000000000002', 'bb500000-0000-0000-0000-000000000002', 'dd500000-0000-0000-0000-000000000002', '201', true, 'aa500000-0000-0000-0000-000000000002'),
  ('ee500000-0000-0000-0000-000000000003', 'bb500000-0000-0000-0000-000000000003', 'dd500000-0000-0000-0000-000000000003', '301', true, 'aa500000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  ('ff500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 'ee500000-0000-0000-0000-000000000001', '101-A', true, 'aa500000-0000-0000-0000-000000000001'),
  ('ff500000-0000-0000-0000-000000000002', 'bb500000-0000-0000-0000-000000000001', 'ee500000-0000-0000-0000-000000000001', '101-B', true, 'aa500000-0000-0000-0000-000000000001'),
  ('ff500000-0000-0000-0000-000000000003', 'bb500000-0000-0000-0000-000000000002', 'ee500000-0000-0000-0000-000000000002', '201-A', true, 'aa500000-0000-0000-0000-000000000002'),
  ('ff500000-0000-0000-0000-000000000004', 'bb500000-0000-0000-0000-000000000003', 'ee500000-0000-0000-0000-000000000003', '301-A', true, 'aa500000-0000-0000-0000-000000000001');

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('11500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 'Aarav Mehta', '9855000001', 'aa500000-0000-0000-0000-000000000001'),
  ('11500000-0000-0000-0000-000000000002', 'bb500000-0000-0000-0000-000000000001', 'Bhavesh Jain', '9855000002', 'aa500000-0000-0000-0000-000000000001'),
  ('11500000-0000-0000-0000-000000000003', 'bb500000-0000-0000-0000-000000000002', 'Charu Verma', '9855000003', 'aa500000-0000-0000-0000-000000000002'),
  ('11500000-0000-0000-0000-000000000004', 'bb500000-0000-0000-0000-000000000003', 'Deepak Rao', '9855000004', 'aa500000-0000-0000-0000-000000000001');

SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';

INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('22500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'ff500000-0000-0000-0000-000000000001', DATE '2026-01-01', 'active', 'aa500000-0000-0000-0000-000000000001'),
  ('22500000-0000-0000-0000-000000000002', 'bb500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000002', 'ff500000-0000-0000-0000-000000000002', DATE '2026-01-01', 'active', 'aa500000-0000-0000-0000-000000000001'),
  ('22500000-0000-0000-0000-000000000004', 'bb500000-0000-0000-0000-000000000003', '11500000-0000-0000-0000-000000000004', 'ff500000-0000-0000-0000-000000000004', DATE '2026-01-01', 'active', 'aa500000-0000-0000-0000-000000000001');

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_ag1 uuid;
      v_ag2 uuid;
    BEGIN
      v_ag1 := public.create_rent_agreement('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', 'monthly', DATE '2026-01-01', 1200000, 5, NULL, 'P5-AGR-01', true);
      PERFORM public.generate_rent_billing_periods(v_ag1, DATE '2026-03-01');
      PERFORM pg_catalog.set_config('binro_test.p5_ag1', v_ag1::text, true);

      v_ag2 := public.create_rent_agreement('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000002', 'monthly', DATE '2026-01-01', 1000000, 5, NULL, 'P5-AGR-02', true);
      PERFORM public.generate_rent_billing_periods(v_ag2, DATE '2026-02-01');
      PERFORM pg_catalog.set_config('binro_test.p5_ag2', v_ag2::text, true);
    END $t$
  $$,
  'Owner A creates agreements and billing periods on Property A'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000002","role":"authenticated"}';
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('22500000-0000-0000-0000-000000000003', 'bb500000-0000-0000-0000-000000000002', '11500000-0000-0000-0000-000000000003', 'ff500000-0000-0000-0000-000000000003', DATE '2026-01-01', 'active', 'aa500000-0000-0000-0000-000000000002');

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_ag3 uuid;
    BEGIN
      v_ag3 := public.create_rent_agreement('bb500000-0000-0000-0000-000000000002', '22500000-0000-0000-0000-000000000003', 'monthly', DATE '2026-01-01', 1100000, 5, NULL, 'P5-AGR-B1', true);
      PERFORM public.generate_rent_billing_periods(v_ag3, DATE '2026-02-01');
      PERFORM pg_catalog.set_config('binro_test.p5_ag3', v_ag3::text, true);
    END $t$
  $$,
  'Owner B creates agreement and billing period on Property B'
);

-- ----------------------------------------------------------------------------
-- 3. Valid Audited Internal Mutations & Schema Invariants (as postgres)
-- ----------------------------------------------------------------------------

-- 3a. Valid audited payment + allocation + Option A reversal/supersede
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_jan_period uuid;
      v_feb_period uuid;
      v_before_alloc jsonb;
      v_before_pay jsonb;
    BEGIN
      SELECT id INTO v_jan_period
      FROM public.rent_billing_periods
      WHERE agreement_id = pg_catalog.current_setting('binro_test.p5_ag1', true)::uuid
        AND period_start = DATE '2026-01-01'
        AND status = 'calculated';

      SELECT id INTO v_feb_period
      FROM public.rent_billing_periods
      WHERE agreement_id = pg_catalog.current_setting('binro_test.p5_ag1', true)::uuid
        AND period_start = DATE '2026-02-01'
        AND status = 'calculated';

      PERFORM pg_catalog.set_config('binro_test.p5_jan_period', v_jan_period::text, true);
      PERFORM pg_catalog.set_config('binro_test.p5_feb_period', v_feb_period::text, true);

      -- Payment P1: 1,500,000 paise (posted)
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, reference, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-05',
        1500000,
        'upi',
        'UTR123',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000001', 'payment_recorded',
        '99500000-0000-0000-0000-000000000001', NULL, NULL
      );

      -- Allocation A1: 1,200,000 paise to Jan period
      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000001',
        '44500000-0000-0000-0000-000000000001',
        v_jan_period,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        1200000,
        'active',
        'manual',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment_allocation', '55500000-0000-0000-0000-000000000001', 'allocation_created',
        '99500000-0000-0000-0000-000000000001', NULL, NULL
      );

      -- Payment P2: 500,000 paise -> reversed -> superseded by P3 (Option A)
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000002',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-06',
        500000,
        'cash',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000002', 'payment_recorded',
        '99500000-0000-0000-0000-000000000002', NULL, NULL
      );

      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000002',
        '44500000-0000-0000-0000-000000000002',
        v_feb_period,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        500000,
        'active',
        'manual',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment_allocation', '55500000-0000-0000-0000-000000000002', 'allocation_created',
        '99500000-0000-0000-0000-000000000002', NULL, NULL
      );

      SELECT pg_catalog.to_jsonb(pa.*) INTO v_before_alloc
      FROM public.payment_allocations AS pa
      WHERE pa.id = '55500000-0000-0000-0000-000000000002';

      UPDATE public.payment_allocations
      SET status = 'reversed', reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Reversing wrong amount payment'
      WHERE id = '55500000-0000-0000-0000-000000000002';

      PERFORM app_private.append_financial_audit_log(
        'payment_allocation', '55500000-0000-0000-0000-000000000002', 'allocation_reversed',
        '99500000-0000-0000-0000-000000000003', 'Reversing wrong amount payment', v_before_alloc
      );

      SELECT pg_catalog.to_jsonb(p.*) INTO v_before_pay
      FROM public.payments AS p
      WHERE p.id = '44500000-0000-0000-0000-000000000002';

      UPDATE public.payments
      SET status = 'reversed', reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Typo in payment amount'
      WHERE id = '44500000-0000-0000-0000-000000000002';

      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000002', 'payment_reversed',
        '99500000-0000-0000-0000-000000000003', 'Typo in payment amount', v_before_pay
      );

      -- Replacement P3 supersedes already-reversed P2
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, reference, status, supersedes_payment_id, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000003',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-06',
        550000,
        'bank_transfer',
        'NEFT-9988',
        'posted',
        '44500000-0000-0000-0000-000000000002',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000003', 'payment_recorded',
        '99500000-0000-0000-0000-000000000004', NULL, NULL
      );

      -- Re-allocate P3 to v_feb_period (proving previously reversed allocation on v_feb_period does not block new active rows)
      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000003',
        '44500000-0000-0000-0000-000000000003',
        v_feb_period,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        550000,
        'active',
        'manual',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment_allocation', '55500000-0000-0000-0000-000000000003', 'allocation_created',
        '99500000-0000-0000-0000-000000000004', NULL, NULL
      );

      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
    END $t$
  $$,
  'Audited payment, allocation, multi-mutation reversal, and Option A superseding commit cleanly'
);

-- 3b. Valid audited security deposit lifecycle (Stay 1 open, Stay 2 settled)
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_before_dep jsonb;
    BEGIN
      -- Stay 1 deposit (open, held balance = 2,000,000 - 300,000 = 1,700,000)
      INSERT INTO public.security_deposits (
        id, property_id, stay_id, tenant_id, expected_amount_paise, status, created_by
      )
      VALUES (
        '66500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        2000000,
        'open',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit', '66500000-0000-0000-0000-000000000001', 'deposit_created',
        '99500000-0000-0000-0000-000000000005', NULL, NULL
      );

      INSERT INTO public.security_deposit_transactions (
        id, deposit_id, property_id, stay_id, tenant_id, transaction_type,
        transaction_date, amount_paise, payment_method_code, reference, status, recorded_by
      )
      VALUES (
        '77500000-0000-0000-0000-000000000001',
        '66500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'receipt',
        DATE '2026-01-01',
        2000000,
        'bank_transfer',
        'NEFT-DEP-01',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit_transaction', '77500000-0000-0000-0000-000000000001', 'deposit_receipt_recorded',
        '99500000-0000-0000-0000-000000000005', NULL, NULL
      );

      INSERT INTO public.security_deposit_transactions (
        id, deposit_id, property_id, stay_id, tenant_id, transaction_type,
        transaction_date, amount_paise, payment_method_code, reference, reason, status, recorded_by
      )
      VALUES (
        '77500000-0000-0000-0000-000000000002',
        '66500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'deduction',
        DATE '2026-01-20',
        300000,
        NULL,
        NULL,
        'Deep cleaning charge',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit_transaction', '77500000-0000-0000-0000-000000000002', 'deposit_deduction_recorded',
        '99500000-0000-0000-0000-000000000006', 'Deep cleaning charge', NULL
      );

      -- Stay 2 deposit: 1,000,000 receipt -> 1,000,000 refund -> settled at 0 held balance
      INSERT INTO public.security_deposits (
        id, property_id, stay_id, tenant_id, expected_amount_paise, status, created_by
      )
      VALUES (
        '66500000-0000-0000-0000-000000000002',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000002',
        '11500000-0000-0000-0000-000000000002',
        1000000,
        'open',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit', '66500000-0000-0000-0000-000000000002', 'deposit_created',
        '99500000-0000-0000-0000-000000000007', NULL, NULL
      );

      INSERT INTO public.security_deposit_transactions (
        id, deposit_id, property_id, stay_id, tenant_id, transaction_type,
        transaction_date, amount_paise, payment_method_code, status, recorded_by
      )
      VALUES (
        '77500000-0000-0000-0000-000000000003',
        '66500000-0000-0000-0000-000000000002',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000002',
        '11500000-0000-0000-0000-000000000002',
        'receipt',
        DATE '2026-01-01',
        1000000,
        'cash',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit_transaction', '77500000-0000-0000-0000-000000000003', 'deposit_receipt_recorded',
        '99500000-0000-0000-0000-000000000007', NULL, NULL
      );

      INSERT INTO public.security_deposit_transactions (
        id, deposit_id, property_id, stay_id, tenant_id, transaction_type,
        transaction_date, amount_paise, payment_method_code, status, recorded_by
      )
      VALUES (
        '77500000-0000-0000-0000-000000000004',
        '66500000-0000-0000-0000-000000000002',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000002',
        '11500000-0000-0000-0000-000000000002',
        'refund',
        DATE '2026-01-25',
        1000000,
        'upi',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit_transaction', '77500000-0000-0000-0000-000000000004', 'deposit_refund_recorded',
        '99500000-0000-0000-0000-000000000007', NULL, NULL
      );

      SELECT pg_catalog.to_jsonb(sd.*) INTO v_before_dep
      FROM public.security_deposits AS sd
      WHERE sd.id = '66500000-0000-0000-0000-000000000002';

      UPDATE public.security_deposits
      SET status = 'settled',
          settled_at = pg_catalog.now(),
          settled_by = 'aa500000-0000-0000-0000-000000000001',
          settlement_notes = 'Full refund settled'
      WHERE id = '66500000-0000-0000-0000-000000000002';

      PERFORM app_private.append_financial_audit_log(
        'security_deposit', '66500000-0000-0000-0000-000000000002', 'deposit_settled',
        '99500000-0000-0000-0000-000000000007', 'Full refund settled', v_before_dep
      );

      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
    END $t$
  $$,
  'Audited security deposit receipt, deduction, refund, and zero-balance settlement commit cleanly'
);

-- Seed Property B payment & deposit (owned by Owner B) for cross-tenant isolation tests
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000002","role":"authenticated"}';
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_pb_period uuid;
    BEGIN
      SELECT id INTO v_pb_period
      FROM public.rent_billing_periods
      WHERE agreement_id = pg_catalog.current_setting('binro_test.p5_ag3', true)::uuid
        AND status = 'calculated'
      LIMIT 1;
      PERFORM pg_catalog.set_config('binro_test.p5_pb_period', v_pb_period::text, true);

      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000099',
        'bb500000-0000-0000-0000-000000000002',
        '22500000-0000-0000-0000-000000000003',
        '11500000-0000-0000-0000-000000000003',
        DATE '2026-01-05',
        1100000,
        'cash',
        'posted',
        'aa500000-0000-0000-0000-000000000002'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000099', 'payment_recorded',
        '99500000-0000-0000-0000-000000000099', NULL, NULL
      );

      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000099',
        '44500000-0000-0000-0000-000000000099',
        v_pb_period,
        '22500000-0000-0000-0000-000000000003',
        '11500000-0000-0000-0000-000000000003',
        'bb500000-0000-0000-0000-000000000002',
        1100000,
        'active',
        'manual',
        'aa500000-0000-0000-0000-000000000002'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment_allocation', '55500000-0000-0000-0000-000000000099', 'allocation_created',
        '99500000-0000-0000-0000-000000000099', NULL, NULL
      );

      INSERT INTO public.security_deposits (
        id, property_id, stay_id, tenant_id, expected_amount_paise, status, created_by
      )
      VALUES (
        '66500000-0000-0000-0000-000000000099',
        'bb500000-0000-0000-0000-000000000002',
        '22500000-0000-0000-0000-000000000003',
        '11500000-0000-0000-0000-000000000003',
        1500000,
        'open',
        'aa500000-0000-0000-0000-000000000002'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit', '66500000-0000-0000-0000-000000000099', 'deposit_created',
        '99500000-0000-0000-0000-000000000099', NULL, NULL
      );

      INSERT INTO public.security_deposit_transactions (
        id, deposit_id, property_id, stay_id, tenant_id, transaction_type,
        transaction_date, amount_paise, payment_method_code, status, recorded_by
      )
      VALUES (
        '77500000-0000-0000-0000-000000000099',
        '66500000-0000-0000-0000-000000000099',
        'bb500000-0000-0000-0000-000000000002',
        '22500000-0000-0000-0000-000000000003',
        '11500000-0000-0000-0000-000000000003',
        'receipt',
        DATE '2026-01-01',
        1500000,
        'cash',
        'posted',
        'aa500000-0000-0000-0000-000000000002'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit_transaction', '77500000-0000-0000-0000-000000000099', 'deposit_receipt_recorded',
        '99500000-0000-0000-0000-000000000099', NULL, NULL
      );

      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
    END $t$
  $$,
  'Property B financial fixtures seeded with complete audit logs'
);

-- Seed Property A3 payment while active, then archive PG Five Arch for historical read check
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT lives_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000004',
        'bb500000-0000-0000-0000-000000000003',
        '22500000-0000-0000-0000-000000000004',
        '11500000-0000-0000-0000-000000000004',
        DATE '2026-01-02',
        800000,
        'cash',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000004', 'payment_recorded',
        '99500000-0000-0000-0000-000000000098', NULL, NULL
      );
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
    END $t$
  $$,
  'Archived property historical payment seeded cleanly while property is active'
);

-- Close active stay cleanly before archiving Property A3 under Stage 13 guard
UPDATE public.tenant_stays
SET status = 'vacated', check_out_date = DATE '2026-01-03'
WHERE id = '22500000-0000-0000-0000-000000000004';

-- Archive Property A3 for archived-property tests
UPDATE public.properties SET status = 'archived' WHERE id = 'bb500000-0000-0000-0000-000000000003';

-- ----------------------------------------------------------------------------
-- 4. Constraint, Cross-Tenant FK, Lifecycle & Deferred Audit Failure Tests
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Cross-property / cross-stay / cross-tenant FK rejections (23503)
SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000003', '11500000-0000-0000-0000-000000000003', DATE '2026-01-10', 10000, 'cash', 'aa500000-0000-0000-0000-000000000001')$$,
  '23503', NULL, 'payments rejects cross-property stay/tenant reference'
);

SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000002', DATE '2026-01-10', 10000, 'cash', 'aa500000-0000-0000-0000-000000000001')$$,
  '23503', NULL, 'payments rejects mismatched stay_id and tenant_id within same property'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      -- Unallocated Property B period so BEFORE INSERT capacity checks pass and composite FK enforces 23503.
      INSERT INTO public.rent_billing_periods (
        id, property_id, agreement_id, stay_id, tenant_id, billing_cycle,
        period_start, period_end_exclusive, due_date, occupied_days, denominator_days,
        calculated_amount_paise, term_slices, status, created_by
      )
      VALUES (
        '33500000-0000-0000-0000-000000000099',
        'bb500000-0000-0000-0000-000000000002',
        pg_catalog.current_setting('binro_test.p5_ag3', true)::uuid,
        '22500000-0000-0000-0000-000000000003',
        '11500000-0000-0000-0000-000000000003',
        'monthly',
        DATE '2026-02-01',
        DATE '2026-03-01',
        DATE '2026-02-05',
        28,
        28,
        1100000,
        '[]'::jsonb,
        'calculated',
        'aa500000-0000-0000-0000-000000000002'
      );

      INSERT INTO public.payment_allocations (
        payment_id, billing_period_id, stay_id, tenant_id, property_id, amount_paise, created_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000001',
        '33500000-0000-0000-0000-000000000099',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        10000,
        'aa500000-0000-0000-0000-000000000001'
      );
    END $t$
  $$,
  '23503', NULL, 'payment_allocations rejects cross-property/cross-stay billing_period_id'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposits (property_id, stay_id, tenant_id, expected_amount_paise, created_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000004', '11500000-0000-0000-0000-000000000004', 100000, 'aa500000-0000-0000-0000-000000000001')$$,
  '23503', NULL, 'security_deposits rejects cross-property stay/tenant reference'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, payment_method_code, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000099', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'receipt', 10000, 'cash', 'aa500000-0000-0000-0000-000000000001')$$,
  '23503', NULL, 'security_deposit_transactions rejects cross-property deposit_id reference'
);

SELECT throws_ok(
  $$
    DO $t$
    DECLARE
      v_before_parent jsonb;
    BEGIN
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000049',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-09',
        10000,
        'cash',
        'posted',
        'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000049', 'payment_recorded',
        '99500000-0000-0000-0000-000000000049', NULL, NULL
      );

      SELECT pg_catalog.to_jsonb(p.*) INTO v_before_parent
      FROM public.payments AS p
      WHERE p.id = '44500000-0000-0000-0000-000000000049';

      UPDATE public.payments
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Reversed parent for cross-stay supersede FK test'
      WHERE id = '44500000-0000-0000-0000-000000000049';

      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000049', 'payment_reversed',
        '99500000-0000-0000-0000-000000000049', 'Reversed parent for cross-stay supersede FK test', v_before_parent
      );

      INSERT INTO public.payments (
        property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, supersedes_payment_id, recorded_by
      )
      VALUES (
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000002',
        '11500000-0000-0000-0000-000000000002',
        DATE '2026-01-10',
        10000,
        'cash',
        '44500000-0000-0000-0000-000000000049',
        'aa500000-0000-0000-0000-000000000001'
      );
    END $t$
  $$,
  '23503', NULL, 'payments.supersedes_payment_id rejects cross-stay payment reference'
);

-- Duplicate deposit header, duplicate active allocation, duplicate supersede, Option A violation
SELECT throws_ok(
  $$INSERT INTO public.security_deposits (property_id, stay_id, tenant_id, expected_amount_paise, created_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 2000000, 'aa500000-0000-0000-0000-000000000001')$$,
  '23505', NULL, 'Duplicate security deposit header for the same stay is rejected'
);

SELECT throws_ok(
  $$
    DO $t$
    DECLARE
      v_feb_period uuid := pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid;
    BEGIN
      -- Payment (500,000 paise) and Feb period (650,000 remaining) both accommodate two 100,000 allocations,
      -- ensuring BEFORE INSERT capacity checks pass and payment_allocations_one_active_pair_uidx raises 23505.
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000052',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-02-02', 500000, 'cash', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000052', 'payment_recorded'
      );

      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000052',
        '44500000-0000-0000-0000-000000000052',
        v_feb_period,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        100000, 'active', 'manual', 'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment_allocation', '55500000-0000-0000-0000-000000000052', 'allocation_created'
      );

      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000053',
        '44500000-0000-0000-0000-000000000052',
        v_feb_period,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        100000, 'active', 'manual', 'aa500000-0000-0000-0000-000000000001'
      );
    END $t$
  $$,
  '23505', NULL, 'Duplicate active allocation for same (payment_id, billing_period_id) is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, supersedes_payment_id, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', '44500000-0000-0000-0000-000000000002', 'aa500000-0000-0000-0000-000000000001')$$,
  '23505', NULL, 'Only one replacement payment may supersede a given reversed payment'
);

SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, supersedes_payment_id, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', '44500000-0000-0000-0000-000000000001', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Option A: superseding a posted non-reversed payment is rejected'
);

-- Payment methods, reference requirements & deposit transaction validation
SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'crypto', 'aa500000-0000-0000-0000-000000000001')$$,
  '23503', NULL, 'Invalid payment_method_code is rejected by FK'
);

SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'bank_transfer', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'bank_transfer without reference is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cheque', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'cheque without reference is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, payment_method_code, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'adjustment', 10000, NULL, 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Invalid security_deposit_transactions.transaction_type is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, payment_method_code, reason, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'deduction', 10000, 'cash', 'Paint repair', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Deposit deduction with payment_method_code is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, payment_method_code, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'receipt', 10000, NULL, 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Deposit receipt without payment_method_code is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, reason, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'deduction', 1700001, 'Over deduction', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Deposit deduction exceeding held balance is rejected'
);

SELECT throws_ok(
  $$UPDATE public.security_deposits SET status = 'settled', settled_at = now(), settled_by = 'aa500000-0000-0000-0000-000000000001' WHERE id = '66500000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Settling security deposit with non-zero held balance is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, payment_method_code, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000002', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000002', '11500000-0000-0000-0000-000000000002', 'receipt', 10000, 'cash', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Recording transaction on settled security deposit is rejected'
);

-- Null actor rejection on internal helper
SET LOCAL "request.jwt.claims" = '{}';
SELECT throws_ok(
  $$SELECT app_private.append_financial_audit_log('payment', '44500000-0000-0000-0000-000000000001', 'payment_recorded')$$,
  '42501', NULL, 'app_private.append_financial_audit_log rejects NULL auth.uid() actor'
);

-- Direct INSERT into financial_audit_logs without helper & audit UPDATE/DELETE rejection
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT throws_ok(
  $$INSERT INTO public.financial_audit_logs (property_id, stay_id, tenant_id, correlation_id, entity_type, entity_id, payment_id, action, actor_id, after_data)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', gen_random_uuid(), 'payment', '44500000-0000-0000-0000-000000000001', '44500000-0000-0000-0000-000000000001', 'payment_recorded', 'aa500000-0000-0000-0000-000000000001', '{}'::jsonb)$$,
  '42501', NULL, 'Direct INSERT into financial_audit_logs without helper is rejected even for postgres'
);

SELECT throws_ok(
  $$UPDATE public.financial_audit_logs SET reason = 'tamper' WHERE property_id = 'bb500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'UPDATE on financial_audit_logs is rejected (append-only)'
);

SELECT throws_ok(
  $$DELETE FROM public.financial_audit_logs WHERE property_id = 'bb500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'DELETE on financial_audit_logs is rejected (append-only)'
);

-- Deferred commit-time audit trigger tests (single unaudited & multi-mutation)
SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000050',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-12', 100000, 'cash', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited payment INSERT at commit'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      -- Posted payment with ZERO active allocations and verified payment_recorded audit event.
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000055',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-14', 100000, 'cash', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000055', 'payment_recorded'
      );
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';

      -- Reversal passes guard_payment_write() (0 active allocations), so deferred trigger enforces 23514.
      UPDATE public.payments
      SET status = 'reversed', reversed_at = now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Missing audit event'
      WHERE id = '44500000-0000-0000-0000-000000000055';
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited payment reversal even when earlier payment_recorded exists'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000051',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-12', 100000, 'cash', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'payment', '44500000-0000-0000-0000-000000000051', 'payment_recorded'
      );
      -- Second mutation on SAME payment in SAME transaction WITHOUT payment_reversed audit!
      UPDATE public.payments
      SET status = 'reversed', reversed_at = now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Forgot second audit'
      WHERE id = '44500000-0000-0000-0000-000000000051';
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects multi-mutation on same entity when second action lacks audit event'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000050',
        '44500000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        300000, 'active', 'manual', 'aa500000-0000-0000-0000-000000000001'
      );
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited payment_allocation INSERT at commit'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.security_deposits (
        id, property_id, stay_id, tenant_id, expected_amount_paise, status, created_by
      )
      VALUES (
        '66500000-0000-0000-0000-000000000050',
        'bb500000-0000-0000-0000-000000000003',
        '22500000-0000-0000-0000-000000000004',
        '11500000-0000-0000-0000-000000000004',
        500000, 'open', 'aa500000-0000-0000-0000-000000000001'
      );
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited security_deposit INSERT at commit'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.security_deposit_transactions (
        id, deposit_id, property_id, stay_id, tenant_id, transaction_type,
        amount_paise, payment_method_code, status, recorded_by
      )
      VALUES (
        '77500000-0000-0000-0000-000000000050',
        '66500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'refund', 100000, 'cash', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited security_deposit_transaction INSERT at commit'
);

-- Payment reversal guard & payment allocation invariants
SELECT throws_ok(
  $$UPDATE public.payments
    SET status = 'reversed',
        reversed_at = pg_catalog.now(),
        reversed_by = 'aa500000-0000-0000-0000-000000000001',
        reversal_reason = 'Blocked while active allocations exist'
    WHERE id = '44500000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Reversing a payment while active allocations still exist is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.payment_allocations (payment_id, billing_period_id, stay_id, tenant_id, property_id, amount_paise, created_by)
    VALUES ('44500000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid, '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 300001, 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Payment over-allocation beyond payment amount_paise is rejected'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.payments (
        id, property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000070',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-02-05', 1000000, 'cash', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
      INSERT INTO public.payment_allocations (
        payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, created_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000070',
        pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        650001,
        'aa500000-0000-0000-0000-000000000001'
      );
    END $t$
  $$,
  '23514', NULL, 'Billing period over-allocation beyond calculated_amount_paise is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.payment_allocations (payment_id, billing_period_id, stay_id, tenant_id, property_id, amount_paise, created_by)
    VALUES ('44500000-0000-0000-0000-000000000002', pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid, '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 10000, 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Allocating funds from a reversed payment is rejected'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.rent_billing_periods (
        id, property_id, agreement_id, stay_id, tenant_id, billing_cycle,
        period_start, period_end_exclusive, due_date, occupied_days, denominator_days,
        calculated_amount_paise, term_slices, status, created_by
      )
      VALUES (
        '33500000-0000-0000-0000-000000000071',
        'bb500000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.p5_ag1', true)::uuid,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'monthly',
        DATE '2026-04-01',
        DATE '2026-05-01',
        DATE '2026-04-05',
        30,
        30,
        1200000,
        '[]'::jsonb,
        'superseded',
        'aa500000-0000-0000-0000-000000000001'
      );

      INSERT INTO public.payment_allocations (
        payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, created_by
      )
      VALUES (
        '44500000-0000-0000-0000-000000000001',
        '33500000-0000-0000-0000-000000000071',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        10000,
        'aa500000-0000-0000-0000-000000000001'
      );
    END $t$
  $$,
  '23514', NULL, 'Allocating funds to a superseded billing period is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.payment_allocations (payment_id, billing_period_id, stay_id, tenant_id, property_id, amount_paise, allocation_source, reconciled_from_allocation_id, created_by)
    VALUES ('44500000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid, '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 300000, 'reconciliation', '55500000-0000-0000-0000-000000000001', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Reconciliation from a non-reversed active allocation is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.payment_allocations (payment_id, billing_period_id, stay_id, tenant_id, property_id, amount_paise, allocation_source, reconciled_from_allocation_id, created_by)
    VALUES ('44500000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid, '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 300000, 'reconciliation', '55500000-0000-0000-0000-000000000002', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Cross-payment reconciliation referencing another payment allocation is rejected'
);

-- Security deposit balance, method, deduction & terminal-settled invariants
SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, payment_method_code, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'refund', 1700001, 'cash', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Deposit refund exceeding held balance is rejected'
);

SELECT throws_ok(
  $$UPDATE public.security_deposit_transactions
    SET status = 'reversed',
        reversed_at = pg_catalog.now(),
        reversed_by = 'aa500000-0000-0000-0000-000000000001',
        reversal_reason = 'Would leave negative balance'
    WHERE id = '77500000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Reversing deposit receipt when remaining held balance would become negative is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, reason, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'deduction', 10000, NULL, 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Deposit deduction without reason is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, reason, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'deduction', 10000, '   ', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Deposit deduction with blank whitespace reason is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, reference, reason, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'deduction', 10000, 'DED-REF-1', 'Broken chair', 'aa500000-0000-0000-0000-000000000001')$$,
  '23514', NULL, 'Deposit deduction with payment reference is rejected'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      UPDATE public.payment_methods SET is_active = false WHERE code = 'upi';
      INSERT INTO public.payments (
        property_id, stay_id, tenant_id, payment_date, amount_paise,
        payment_method_code, status, recorded_by
      )
      VALUES (
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        DATE '2026-01-18', 10000, 'upi', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
    END $t$
  $$,
  '23514', NULL, 'Inactive payment_method_code is rejected on payments'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      UPDATE public.payment_methods SET is_active = false WHERE code = 'upi';
      INSERT INTO public.security_deposit_transactions (
        deposit_id, property_id, stay_id, tenant_id, transaction_type,
        amount_paise, payment_method_code, status, recorded_by
      )
      VALUES (
        '66500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'receipt', 10000, 'upi', 'posted', 'aa500000-0000-0000-0000-000000000001'
      );
    END $t$
  $$,
  '23514', NULL, 'Inactive payment_method_code is rejected on security_deposit_transactions'
);

SELECT throws_ok(
  $$UPDATE public.security_deposits SET notes = 'Post-settlement edit' WHERE id = '66500000-0000-0000-0000-000000000002'$$,
  '23514', NULL, 'Settled security deposit cannot be modified'
);

SELECT throws_ok(
  $$UPDATE public.security_deposits
    SET status = 'open', settled_at = NULL, settled_by = NULL, settlement_notes = NULL
    WHERE id = '66500000-0000-0000-0000-000000000002'$$,
  '23514', NULL, 'Settled security deposit cannot be reopened'
);

SELECT throws_ok(
  $$UPDATE public.security_deposit_transactions
    SET status = 'reversed',
        reversed_at = pg_catalog.now(),
        reversed_by = 'aa500000-0000-0000-0000-000000000001',
        reversal_reason = 'Reversal on settled deposit'
    WHERE id = '77500000-0000-0000-0000-000000000003'$$,
  '23514', NULL, 'Reversing transaction on settled security deposit is rejected'
);

-- Immutability & privileged DELETE rejection across all 4 operational tables
SELECT throws_ok(
  $$UPDATE public.payments SET amount_paise = 1600000 WHERE id = '44500000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Posted payment amount_paise is immutable'
);

SELECT throws_ok(
  $$UPDATE public.payments
    SET status = 'posted', reversed_at = NULL, reversed_by = NULL, reversal_reason = NULL
    WHERE id = '44500000-0000-0000-0000-000000000002'$$,
  '23514', NULL, 'Reversed payment cannot be reopened'
);

SELECT throws_ok(
  $$UPDATE public.payment_allocations SET amount_paise = 1000000 WHERE id = '55500000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Active payment_allocation amount_paise is immutable'
);

SELECT throws_ok(
  $$UPDATE public.payment_allocations
    SET status = 'active', reversed_at = NULL, reversed_by = NULL, reversal_reason = NULL
    WHERE id = '55500000-0000-0000-0000-000000000002'$$,
  '23514', NULL, 'Reversed payment_allocation cannot be reopened'
);

SELECT throws_ok(
  $$UPDATE public.security_deposits SET expected_amount_paise = 2500000 WHERE id = '66500000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Security deposit expected_amount_paise is immutable after creation'
);

SELECT throws_ok(
  $$UPDATE public.security_deposit_transactions SET amount_paise = 1900000 WHERE id = '77500000-0000-0000-0000-000000000001'$$,
  '23514', NULL, 'Posted security_deposit_transaction amount_paise is immutable'
);

SELECT throws_ok(
  $$
    DO $t$
    DECLARE
      v_before_t2 jsonb;
    BEGIN
      SELECT pg_catalog.to_jsonb(sdt.*) INTO v_before_t2
      FROM public.security_deposit_transactions AS sdt
      WHERE sdt.id = '77500000-0000-0000-0000-000000000002';

      UPDATE public.security_deposit_transactions
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Reverse before reopen attempt'
      WHERE id = '77500000-0000-0000-0000-000000000002';

      PERFORM app_private.append_financial_audit_log(
        'security_deposit_transaction',
        '77500000-0000-0000-0000-000000000002',
        'deposit_transaction_reversed',
        '99500000-0000-0000-0000-000000000088',
        'Reverse before reopen attempt',
        v_before_t2
      );

      UPDATE public.security_deposit_transactions
      SET status = 'posted', reversed_at = NULL, reversed_by = NULL, reversal_reason = NULL
      WHERE id = '77500000-0000-0000-0000-000000000002';
    END $t$
  $$,
  '23514', NULL, 'Reversed security_deposit_transaction cannot be reopened'
);

SELECT throws_ok(
  $$DELETE FROM public.payments WHERE id = '44500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'DELETE on public.payments is rejected even as postgres'
);

SELECT throws_ok(
  $$DELETE FROM public.payment_allocations WHERE id = '55500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'DELETE on public.payment_allocations is rejected even as postgres'
);

SELECT throws_ok(
  $$DELETE FROM public.security_deposits WHERE id = '66500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'DELETE on public.security_deposits is rejected even as postgres'
);

SELECT throws_ok(
  $$DELETE FROM public.security_deposit_transactions WHERE id = '77500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'DELETE on public.security_deposit_transactions is rejected even as postgres'
);

-- Unaudited UPDATE deferred trigger rejection & invalid before_data rejection
SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      UPDATE public.payment_allocations
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Missing allocation audit'
      WHERE id = '55500000-0000-0000-0000-000000000001';
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited payment_allocation UPDATE at commit'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.security_deposits (
        id, property_id, stay_id, tenant_id, expected_amount_paise, status, created_by
      )
      VALUES (
        '66500000-0000-0000-0000-000000000072',
        'bb500000-0000-0000-0000-000000000003',
        '22500000-0000-0000-0000-000000000004',
        '11500000-0000-0000-0000-000000000004',
        0, 'open', 'aa500000-0000-0000-0000-000000000001'
      );
      PERFORM app_private.append_financial_audit_log(
        'security_deposit', '66500000-0000-0000-0000-000000000072', 'deposit_created'
      );
      UPDATE public.security_deposits
      SET status = 'settled',
          settled_at = pg_catalog.now(),
          settled_by = 'aa500000-0000-0000-0000-000000000001'
      WHERE id = '66500000-0000-0000-0000-000000000072';
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited security_deposit UPDATE at commit'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      UPDATE public.security_deposit_transactions
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Missing txn audit'
      WHERE id = '77500000-0000-0000-0000-000000000002';
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited security_deposit_transaction UPDATE at commit'
);

SELECT throws_ok(
  $$SELECT app_private.append_financial_audit_log(
      'payment', '44500000-0000-0000-0000-000000000001', 'payment_recorded',
      '99500000-0000-0000-0000-000000000090', NULL, '{"id":"44500000-0000-0000-0000-000000000001"}'::jsonb
    )$$,
  '23514', NULL, 'append_financial_audit_log rejects non-NULL before_data on create action'
);

SELECT throws_ok(
  $$SELECT app_private.append_financial_audit_log(
      'payment', '44500000-0000-0000-0000-000000000002', 'payment_reversed',
      '99500000-0000-0000-0000-000000000091', 'Missing before_data', NULL
    )$$,
  '23514', NULL, 'append_financial_audit_log rejects NULL before_data on state-transition action'
);

SELECT throws_ok(
  $$SELECT app_private.append_financial_audit_log(
      'payment', '44500000-0000-0000-0000-000000000002', 'payment_reversed',
      '99500000-0000-0000-0000-000000000092', 'Mismatched before_data',
      '{"id":"44500000-0000-0000-0000-000000000001","property_id":"bb500000-0000-0000-0000-000000000001","stay_id":"22500000-0000-0000-0000-000000000001","tenant_id":"11500000-0000-0000-0000-000000000001"}'::jsonb
    )$$,
  '23514', NULL, 'append_financial_audit_log rejects mismatched before_data identity snapshot'
);

-- ----------------------------------------------------------------------------
-- 5. Anonymous Role (anon) Must Be Completely Denied
-- ----------------------------------------------------------------------------

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

SELECT throws_ok('SELECT count(*) FROM public.payment_methods', '42501', NULL, 'anon cannot read payment_methods');
SELECT throws_ok('SELECT count(*) FROM public.payments', '42501', NULL, 'anon cannot read payments');
SELECT throws_ok('SELECT count(*) FROM public.payment_allocations', '42501', NULL, 'anon cannot read payment_allocations');
SELECT throws_ok('SELECT count(*) FROM public.security_deposits', '42501', NULL, 'anon cannot read security_deposits');
SELECT throws_ok('SELECT count(*) FROM public.security_deposit_transactions', '42501', NULL, 'anon cannot read security_deposit_transactions');
SELECT throws_ok('SELECT count(*) FROM public.financial_audit_logs', '42501', NULL, 'anon cannot read financial_audit_logs');
SELECT throws_ok(
  $$SELECT app_private.append_financial_audit_log('payment', '44500000-0000-0000-0000-000000000001', 'payment_recorded')$$,
  '42501', NULL, 'anon cannot invoke app_private.append_financial_audit_log'
);

-- ----------------------------------------------------------------------------
-- 6. Authenticated Owner A, Active Warden A, Inactive Wardens & Outsider
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Owner A reads Property A tables + audit logs
SELECT is((SELECT count(*)::int FROM public.payment_methods), 6, 'Owner A reads all 6 payment_methods');
SELECT is((SELECT count(*)::int FROM public.payments WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 3, 'Owner A reads Property A payments');
SELECT is((SELECT count(*)::int FROM public.payment_allocations WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 3, 'Owner A reads Property A payment_allocations');
SELECT is((SELECT count(*)::int FROM public.security_deposits WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 2, 'Owner A reads Property A security_deposits');
SELECT is((SELECT count(*)::int FROM public.security_deposit_transactions WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 4, 'Owner A reads Property A security_deposit_transactions');
SELECT is((SELECT count(*)::int FROM public.financial_audit_logs WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 18, 'Owner A reads all 18 Property A financial_audit_logs');
SELECT is((SELECT count(*)::int FROM public.payments WHERE property_id = 'bb500000-0000-0000-0000-000000000003'), 1, 'Owner A retains historical SELECT access to archived property payments');
SELECT is((SELECT count(*)::int FROM public.financial_audit_logs WHERE property_id = 'bb500000-0000-0000-0000-000000000003'), 1, 'Owner A retains historical SELECT access to archived property financial_audit_logs');

-- Cross-property isolation for Owner A
SELECT is((SELECT count(*)::int FROM public.payments WHERE property_id = 'bb500000-0000-0000-0000-000000000002'), 0, 'Owner A reads 0 Property B payments');
SELECT is((SELECT count(*)::int FROM public.payment_allocations WHERE property_id = 'bb500000-0000-0000-0000-000000000002'), 0, 'Owner A reads 0 Property B payment_allocations');
SELECT is((SELECT count(*)::int FROM public.security_deposits WHERE property_id = 'bb500000-0000-0000-0000-000000000002'), 0, 'Owner A reads 0 Property B security_deposits');
SELECT is((SELECT count(*)::int FROM public.security_deposit_transactions WHERE property_id = 'bb500000-0000-0000-0000-000000000002'), 0, 'Owner A reads 0 Property B security_deposit_transactions');
SELECT is((SELECT count(*)::int FROM public.financial_audit_logs WHERE property_id = 'bb500000-0000-0000-0000-000000000002'), 0, 'Owner A reads 0 Property B financial_audit_logs');

-- Direct client DML denied for authenticated Owner A (42501)
SELECT throws_ok(
  $$INSERT INTO public.payment_methods (code, label) VALUES ('bitcoin', 'Bitcoin')$$,
  '42501', NULL, 'Authenticated user cannot INSERT into payment_methods'
);
SELECT throws_ok(
  $$UPDATE public.payment_methods SET requires_reference = false WHERE code = 'bank_transfer'$$,
  '42501', NULL, 'Authenticated user cannot UPDATE payment_methods'
);
SELECT throws_ok(
  $$DELETE FROM public.payment_methods WHERE code = 'cash'$$,
  '42501', NULL, 'Authenticated user cannot DELETE from payment_methods'
);
SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', DATE '2026-01-15', 10000, 'cash', 'aa500000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'Owner A cannot directly INSERT into public.payments'
);
SELECT throws_ok(
  $$UPDATE public.payments SET notes = 'direct edit' WHERE id = '44500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly UPDATE public.payments'
);
SELECT throws_ok(
  $$DELETE FROM public.payments WHERE id = '44500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly DELETE from public.payments'
);
SELECT throws_ok(
  $$INSERT INTO public.payment_allocations (payment_id, billing_period_id, stay_id, tenant_id, property_id, amount_paise, created_by)
    VALUES ('44500000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid, '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', 10000, 'aa500000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'Owner A cannot directly INSERT into public.payment_allocations'
);
SELECT throws_ok(
  $$UPDATE public.payment_allocations SET reversal_reason = 'direct edit' WHERE id = '55500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly UPDATE public.payment_allocations'
);
SELECT throws_ok(
  $$DELETE FROM public.payment_allocations WHERE id = '55500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly DELETE from public.payment_allocations'
);
SELECT throws_ok(
  $$INSERT INTO public.security_deposits (property_id, stay_id, tenant_id, expected_amount_paise, created_by)
    VALUES ('bb500000-0000-0000-0000-000000000003', '22500000-0000-0000-0000-000000000004', '11500000-0000-0000-0000-000000000004', 10000, 'aa500000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'Owner A cannot directly INSERT into public.security_deposits'
);
SELECT throws_ok(
  $$UPDATE public.security_deposits SET notes = 'direct edit' WHERE id = '66500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly UPDATE public.security_deposits'
);
SELECT throws_ok(
  $$DELETE FROM public.security_deposits WHERE id = '66500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly DELETE from public.security_deposits'
);
SELECT throws_ok(
  $$INSERT INTO public.security_deposit_transactions (deposit_id, property_id, stay_id, tenant_id, transaction_type, amount_paise, payment_method_code, recorded_by)
    VALUES ('66500000-0000-0000-0000-000000000001', 'bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', 'receipt', 10000, 'cash', 'aa500000-0000-0000-0000-000000000001')$$,
  '42501', NULL, 'Owner A cannot directly INSERT into public.security_deposit_transactions'
);
SELECT throws_ok(
  $$UPDATE public.security_deposit_transactions SET reason = 'direct edit' WHERE id = '77500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly UPDATE public.security_deposit_transactions'
);
SELECT throws_ok(
  $$DELETE FROM public.security_deposit_transactions WHERE id = '77500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly DELETE from public.security_deposit_transactions'
);
SELECT throws_ok(
  $$INSERT INTO public.financial_audit_logs (property_id, stay_id, tenant_id, correlation_id, entity_type, entity_id, payment_id, action, actor_id, after_data)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', gen_random_uuid(), 'payment', '44500000-0000-0000-0000-000000000001', '44500000-0000-0000-0000-000000000001', 'payment_recorded', 'aa500000-0000-0000-0000-000000000001', '{}'::jsonb)$$,
  '42501', NULL, 'Owner A cannot directly INSERT into public.financial_audit_logs'
);
SELECT throws_ok(
  $$UPDATE public.financial_audit_logs SET reason = 'direct edit' WHERE property_id = 'bb500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly UPDATE public.financial_audit_logs'
);
SELECT throws_ok(
  $$DELETE FROM public.financial_audit_logs WHERE property_id = 'bb500000-0000-0000-0000-000000000001'$$,
  '42501', NULL, 'Owner A cannot directly DELETE from public.financial_audit_logs'
);
SELECT throws_ok(
  $$SELECT app_private.append_financial_audit_log('payment', '44500000-0000-0000-0000-000000000001', 'payment_recorded')$$,
  '42501', NULL, 'Authenticated owner cannot invoke app_private.append_financial_audit_log'
);
SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.audit_write_in_progress', 'on', true);
      INSERT INTO public.financial_audit_logs (property_id, stay_id, tenant_id, correlation_id, entity_type, entity_id, payment_id, action, actor_id, after_data)
      VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', gen_random_uuid(), 'payment', '44500000-0000-0000-0000-000000000001', '44500000-0000-0000-0000-000000000001', 'payment_recorded', 'aa500000-0000-0000-0000-000000000001', '{}'::jsonb);
    END $t$
  $$,
  '42501', NULL, 'Setting custom GUC app_private.audit_write_in_progress does not allow forging audit rows'
);

-- Active Warden A: reads operational financial tables, CANNOT read financial_audit_logs
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is((SELECT count(*)::int FROM public.payments WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 3, 'Active Warden A reads Property A payments');
SELECT is((SELECT count(*)::int FROM public.payment_allocations WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 3, 'Active Warden A reads Property A payment_allocations');
SELECT is((SELECT count(*)::int FROM public.security_deposits WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 2, 'Active Warden A reads Property A security_deposits');
SELECT is((SELECT count(*)::int FROM public.security_deposit_transactions WHERE property_id = 'bb500000-0000-0000-0000-000000000001'), 4, 'Active Warden A reads Property A security_deposit_transactions');
SELECT is((SELECT count(*)::int FROM public.financial_audit_logs), 0, 'Active Warden A reads 0 financial_audit_logs (owner-only SELECT)');
SELECT throws_ok(
  $$INSERT INTO public.payments (property_id, stay_id, tenant_id, payment_date, amount_paise, payment_method_code, recorded_by)
    VALUES ('bb500000-0000-0000-0000-000000000001', '22500000-0000-0000-0000-000000000001', '11500000-0000-0000-0000-000000000001', DATE '2026-01-15', 10000, 'cash', 'aa500000-0000-0000-0000-000000000003')$$,
  '42501', NULL, 'Active Warden A cannot directly INSERT into public.payments'
);

-- Inactive Wardens & Outsider denied completely
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.payments), 0, 'Suspended warden reads 0 payments');
SELECT is((SELECT count(*)::int FROM public.security_deposits), 0, 'Suspended warden reads 0 security_deposits');
SELECT is((SELECT count(*)::int FROM public.financial_audit_logs), 0, 'Suspended warden reads 0 financial_audit_logs');

SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.payments), 0, 'Revoked warden reads 0 payments');
SELECT is((SELECT count(*)::int FROM public.financial_audit_logs), 0, 'Revoked warden reads 0 financial_audit_logs');

SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.payments), 0, 'Invited warden reads 0 payments');

SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000006","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.payments), 0, 'Outsider reads 0 payments');
SELECT is((SELECT count(*)::int FROM public.payment_allocations), 0, 'Outsider reads 0 payment_allocations');
SELECT is((SELECT count(*)::int FROM public.security_deposits), 0, 'Outsider reads 0 security_deposits');
SELECT is((SELECT count(*)::int FROM public.security_deposit_transactions), 0, 'Outsider reads 0 security_deposit_transactions');
SELECT is((SELECT count(*)::int FROM public.financial_audit_logs), 0, 'Outsider reads 0 financial_audit_logs');

-- ----------------------------------------------------------------------------
-- 7. Stored Audit Payloads & Positive Reversal / Reconciliation Lifecycles
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Stored audit field checks (read via Owner A RLS)
SELECT is(
  (
    SELECT
      (actor_id = 'aa500000-0000-0000-0000-000000000001')::text
      || '|' || (transaction_xid IS NOT NULL)::text
      || '|' || amount_paise::text
      || '|' || correlation_id::text
      || '|' || (before_data IS NULL)::text
      || '|' || (after_data ->> 'status')
      || '|' || (after_data ->> 'amount_paise')
      || '|' || (
        payment_id = entity_id
        AND payment_allocation_id IS NULL
        AND security_deposit_id IS NULL
        AND security_deposit_transaction_id IS NULL
        AND billing_period_id IS NULL
      )::text
    FROM public.financial_audit_logs
    WHERE entity_type = 'payment'
      AND entity_id = '44500000-0000-0000-0000-000000000001'
      AND action = 'payment_recorded'
  ),
  'true|true|1500000|99500000-0000-0000-0000-000000000001|true|posted|1500000|true',
  'payment_recorded audit log captures actor_id, transaction_xid, amount_paise, correlation_id, NULL before_data, live after_data, and exclusive-arc payment_id'
);

SELECT is(
  (
    SELECT
      (actor_id = 'aa500000-0000-0000-0000-000000000001')::text
      || '|' || (transaction_xid IS NOT NULL)::text
      || '|' || amount_paise::text
      || '|' || correlation_id::text
      || '|' || (before_data ->> 'status')
      || '|' || ((before_data ->> 'reversed_at') IS NULL)::text
      || '|' || (after_data ->> 'status')
      || '|' || (after_data ->> 'reversal_reason')
      || '|' || (
        payment_id = entity_id
        AND payment_allocation_id IS NULL
        AND security_deposit_id IS NULL
        AND security_deposit_transaction_id IS NULL
        AND billing_period_id IS NULL
      )::text
    FROM public.financial_audit_logs
    WHERE entity_type = 'payment'
      AND entity_id = '44500000-0000-0000-0000-000000000002'
      AND action = 'payment_reversed'
  ),
  'true|true|500000|99500000-0000-0000-0000-000000000003|posted|true|reversed|Typo in payment amount|true',
  'payment_reversed audit log captures before_data snapshot, reversed after_data, actor_id, transaction_xid, and exclusive-arc payment_id'
);

SELECT is(
  (
    SELECT
      amount_paise::text
      || '|' || (before_data IS NULL)::text
      || '|' || (after_data ->> 'status')
      || '|' || (
        payment_allocation_id = entity_id
        AND payment_id IS NULL
        AND security_deposit_id IS NULL
        AND security_deposit_transaction_id IS NULL
        AND billing_period_id IS NULL
      )::text
    FROM public.financial_audit_logs
    WHERE entity_type = 'payment_allocation'
      AND entity_id = '55500000-0000-0000-0000-000000000001'
      AND action = 'allocation_created'
  ),
  '1200000|true|active|true',
  'allocation_created audit log captures amount_paise, NULL before_data, live after_data, and exclusive-arc payment_allocation_id'
);

SELECT is(
  (
    SELECT
      (actor_id = 'aa500000-0000-0000-0000-000000000001')::text
      || '|' || amount_paise::text
      || '|' || correlation_id::text
      || '|' || (before_data ->> 'status')
      || '|' || (after_data ->> 'status')
      || '|' || (after_data ->> 'settlement_notes')
      || '|' || (
        security_deposit_id = entity_id
        AND payment_id IS NULL
        AND payment_allocation_id IS NULL
        AND security_deposit_transaction_id IS NULL
        AND billing_period_id IS NULL
      )::text
    FROM public.financial_audit_logs
    WHERE entity_type = 'security_deposit'
      AND entity_id = '66500000-0000-0000-0000-000000000002'
      AND action = 'deposit_settled'
  ),
  'true|1000000|99500000-0000-0000-0000-000000000007|open|settled|Full refund settled|true',
  'deposit_settled audit log captures actor_id, before/after status, settlement_notes, and exclusive-arc security_deposit_id'
);

SELECT is(
  (
    SELECT
      amount_paise::text
      || '|' || COALESCE(reason, '')
      || '|' || (before_data IS NULL)::text
      || '|' || (after_data ->> 'transaction_type')
      || '|' || (
        security_deposit_transaction_id = entity_id
        AND payment_id IS NULL
        AND payment_allocation_id IS NULL
        AND security_deposit_id IS NULL
        AND billing_period_id IS NULL
      )::text
    FROM public.financial_audit_logs
    WHERE entity_type = 'security_deposit_transaction'
      AND entity_id = '77500000-0000-0000-0000-000000000002'
      AND action = 'deposit_deduction_recorded'
  ),
  '300000|Deep cleaning charge|true|deduction|true',
  'deposit_deduction_recorded audit log captures amount_paise, reason, after_data, and exclusive-arc security_deposit_transaction_id'
);

-- Restore privileged role for audited internal lifecycle transitions
RESET ROLE;
SET LOCAL "request.jwt.claims" = '{"sub":"aa500000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Valid payment reversal AFTER reversing its active allocation (P1 / A1)
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_before_a1 jsonb;
      v_before_p1 jsonb;
    BEGIN
      SELECT pg_catalog.to_jsonb(pa.*) INTO v_before_a1
      FROM public.payment_allocations AS pa
      WHERE pa.id = '55500000-0000-0000-0000-000000000001';

      UPDATE public.payment_allocations
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Reversing allocation prior to payment reversal'
      WHERE id = '55500000-0000-0000-0000-000000000001';

      PERFORM app_private.append_financial_audit_log(
        'payment_allocation',
        '55500000-0000-0000-0000-000000000001',
        'allocation_reversed',
        '99500000-0000-0000-0000-000000000010',
        'Reversing allocation prior to payment reversal',
        v_before_a1
      );

      SELECT pg_catalog.to_jsonb(p.*) INTO v_before_p1
      FROM public.payments AS p
      WHERE p.id = '44500000-0000-0000-0000-000000000001';

      UPDATE public.payments
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Reversing payment after active allocation reversed'
      WHERE id = '44500000-0000-0000-0000-000000000001';

      PERFORM app_private.append_financial_audit_log(
        'payment',
        '44500000-0000-0000-0000-000000000001',
        'payment_reversed',
        '99500000-0000-0000-0000-000000000010',
        'Reversing payment after active allocation reversed',
        v_before_p1
      );

      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
    END $t$
  $$,
  'Reversing a payment after reversing its active allocation succeeds with required audit events'
);

SELECT is(
  (SELECT status FROM public.payments WHERE id = '44500000-0000-0000-0000-000000000001')
  || '|' ||
  (SELECT status FROM public.payment_allocations WHERE id = '55500000-0000-0000-0000-000000000001'),
  'reversed|reversed',
  'Both reversed allocation and reversed payment persist in reversed status'
);

-- Valid reconciliation lineage (P3 / A3 -> A4) & duplicate reconciliation rejection
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_feb_period uuid := pg_catalog.current_setting('binro_test.p5_feb_period', true)::uuid;
      v_mar_period uuid;
      v_before_a3 jsonb;
    BEGIN
      PERFORM public.generate_rent_billing_periods(
        pg_catalog.current_setting('binro_test.p5_ag1', true)::uuid,
        DATE '2026-04-01'
      );

      SELECT id INTO v_mar_period
      FROM public.rent_billing_periods
      WHERE agreement_id = pg_catalog.current_setting('binro_test.p5_ag1', true)::uuid
        AND period_start = DATE '2026-03-01'
        AND status = 'calculated';

      PERFORM pg_catalog.set_config('binro_test.p5_mar_period', v_mar_period::text, true);

      SELECT pg_catalog.to_jsonb(pa.*) INTO v_before_a3
      FROM public.payment_allocations AS pa
      WHERE pa.id = '55500000-0000-0000-0000-000000000003';

      UPDATE public.payment_allocations
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Period charge reconciled'
      WHERE id = '55500000-0000-0000-0000-000000000003';

      PERFORM app_private.append_financial_audit_log(
        'payment_allocation',
        '55500000-0000-0000-0000-000000000003',
        'allocation_reconciliation_reversed',
        '99500000-0000-0000-0000-000000000011',
        'Period charge reconciled',
        v_before_a3
      );

      INSERT INTO public.payment_allocations (
        id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
        amount_paise, status, allocation_source, reconciled_from_allocation_id, created_by
      )
      VALUES (
        '55500000-0000-0000-0000-000000000004',
        '44500000-0000-0000-0000-000000000003',
        v_feb_period,
        '22500000-0000-0000-0000-000000000001',
        '11500000-0000-0000-0000-000000000001',
        'bb500000-0000-0000-0000-000000000001',
        250000,
        'active',
        'reconciliation',
        '55500000-0000-0000-0000-000000000003',
        'aa500000-0000-0000-0000-000000000001'
      );

      PERFORM app_private.append_financial_audit_log(
        'payment_allocation',
        '55500000-0000-0000-0000-000000000004',
        'allocation_reconciled',
        '99500000-0000-0000-0000-000000000011',
        'Re-allocated after period reconciliation',
        NULL
      );

      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
    END $t$
  $$,
  'Valid 1:1 reconciliation lineage commits cleanly with required audit events'
);

SELECT throws_ok(
  $$INSERT INTO public.payment_allocations (
      id, payment_id, billing_period_id, stay_id, tenant_id, property_id,
      amount_paise, status, allocation_source, reconciled_from_allocation_id, created_by
    )
    VALUES (
      '55500000-0000-0000-0000-000000000005',
      '44500000-0000-0000-0000-000000000003',
      pg_catalog.current_setting('binro_test.p5_mar_period', true)::uuid,
      '22500000-0000-0000-0000-000000000001',
      '11500000-0000-0000-0000-000000000001',
      'bb500000-0000-0000-0000-000000000001',
      250000,
      'active',
      'reconciliation',
      '55500000-0000-0000-0000-000000000003',
      'aa500000-0000-0000-0000-000000000001'
    )$$,
  '23505', NULL, 'Duplicate reconciliation referencing the same reversed allocation is rejected'
);

-- Valid deposit transaction reversal (D1 / T2)
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_before_t2 jsonb;
    BEGIN
      SELECT pg_catalog.to_jsonb(sdt.*) INTO v_before_t2
      FROM public.security_deposit_transactions AS sdt
      WHERE sdt.id = '77500000-0000-0000-0000-000000000002';

      UPDATE public.security_deposit_transactions
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = 'aa500000-0000-0000-0000-000000000001',
          reversal_reason = 'Deduction entered in error'
      WHERE id = '77500000-0000-0000-0000-000000000002';

      PERFORM app_private.append_financial_audit_log(
        'security_deposit_transaction',
        '77500000-0000-0000-0000-000000000002',
        'deposit_transaction_reversed',
        '99500000-0000-0000-0000-000000000012',
        'Deduction entered in error',
        v_before_t2
      );

      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
      EXECUTE 'SET CONSTRAINTS ALL DEFERRED';
    END $t$
  $$,
  'Valid security_deposit_transaction reversal commits cleanly with required audit event'
);

SELECT is(
  (
    SELECT
      (SELECT status FROM public.security_deposit_transactions WHERE id = '77500000-0000-0000-0000-000000000002')
      || '|' ||
      (
        SELECT COALESCE(sum(CASE WHEN transaction_type = 'receipt' THEN amount_paise ELSE -amount_paise END), 0)::bigint::text
        FROM public.security_deposit_transactions
        WHERE deposit_id = '66500000-0000-0000-0000-000000000001'
          AND status = 'posted'
      )
      || '|' ||
      (
        SELECT (before_data ->> 'status') || '->' || (after_data ->> 'status')
        FROM public.financial_audit_logs
        WHERE entity_type = 'security_deposit_transaction'
          AND entity_id = '77500000-0000-0000-0000-000000000002'
          AND action = 'deposit_transaction_reversed'
      )
  ),
  'reversed|2000000|posted->reversed',
  'Reversing deduction restores deposit held balance to 2,000,000 paise and records posted->reversed audit snapshot'
);

SELECT * FROM finish();
ROLLBACK;
