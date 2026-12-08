-- ============================================================================
-- BinRo PG — Stage 05 (Phase 5B) pgTAP Tests: Financial RPCs & Reconciliation
-- ============================================================================
-- Verifies ONLY Phase 5B deliverables:
--   1. Additive idempotency columns, CHECKs, indexes & immutability triggers
--   2. Billing-period write/delete guards & DEFERRABLE audit completeness
--   3. All 12 public financial RPCs (11 new + generate_rent_billing_periods):
--        - SECURITY DEFINER, OWNER TO postgres, empty search_path, grants
--        - Owner-only authorization (42501 for anon, active/inactive wardens,
--          outsiders, cross-property owners, and archived properties)
--        - Active vs closed stay rules (vacated/transferred allowed for late
--          rent, allocations, reversals, and settlement; rejected for deposit create)
--        - Mandatory 7-step idempotency sequence & canonical JSONB SHA-256 hash
--        - Reversal rules, 1:1 replacement payment, and FIFO billing reconciliation
--        - Complete security deposit lifecycle & 1,000-char settlement note bound
--   4. All 5 bigint paise conservation equations (per-payment, per-period,
--      stay-level rent, reconciliation, and security deposit held balance)
--   5. Two-session manual psql concurrency verification runbook (Section 9)
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(155);

-- ----------------------------------------------------------------------------
-- 1. Schema, Indexes, Triggers & Security Metadata (1..13)
-- ----------------------------------------------------------------------------

SELECT has_index('public', 'payments', 'payments_property_idempotency_uidx', 'payments_property_idempotency_uidx exists');
SELECT has_index('public', 'security_deposit_transactions', 'security_deposit_txns_property_idempotency_uidx', 'security_deposit_txns_property_idempotency_uidx exists');

SELECT has_trigger('public', 'payments', 'guard_payment_idempotency_immutable_trg', 'guard_payment_idempotency_immutable_trg exists');
SELECT has_trigger('public', 'security_deposit_transactions', 'guard_deposit_txn_idempotency_immutable_trg', 'guard_deposit_txn_idempotency_immutable_trg exists');
SELECT has_trigger('public', 'rent_billing_periods', 'guard_rent_billing_period_write_trg', 'guard_rent_billing_period_write_trg exists');
SELECT has_trigger('public', 'rent_billing_periods', 'guard_rent_billing_period_delete_trg', 'guard_rent_billing_period_delete_trg exists');
SELECT has_trigger('public', 'rent_billing_periods', 'verify_billing_period_audit_trg', 'verify_billing_period_audit_trg exists');

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'record_rent_payment',
        'allocate_payment_to_period',
        'reverse_payment_allocation',
        'reverse_rent_payment',
        'record_replacement_payment',
        'generate_rent_billing_periods',
        'create_security_deposit',
        'record_security_deposit_receipt',
        'record_security_deposit_deduction',
        'record_security_deposit_refund',
        'reverse_security_deposit_transaction',
        'settle_security_deposit'
      )
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
  ),
  12,
  'All 12 public Stage 05B RPCs are SECURITY DEFINER owned by postgres with empty search_path'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname IN (
        'guard_payment_idempotency_immutable',
        'guard_deposit_txn_idempotency_immutable',
        'guard_rent_billing_period_write',
        'verify_billing_period_audit_logged',
        'parse_payment_allocations_payload'
      )
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
  ),
  5,
  'All 5 Stage 05B app_private helpers are owned by postgres with empty search_path'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND (
        (p.proname = 'verify_billing_period_audit_logged' AND p.prosecdef = true)
        OR (
          p.proname IN (
            'guard_payment_idempotency_immutable',
            'guard_deposit_txn_idempotency_immutable',
            'guard_rent_billing_period_write',
            'parse_payment_allocations_payload'
          )
          AND p.prosecdef = false
        )
      )
  ),
  5,
  'Stage 05B audit verifier is SECURITY DEFINER while BEFORE guards and parser are SECURITY INVOKER'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'record_rent_payment',
        'allocate_payment_to_period',
        'reverse_payment_allocation',
        'reverse_rent_payment',
        'record_replacement_payment',
        'generate_rent_billing_periods',
        'create_security_deposit',
        'record_security_deposit_receipt',
        'record_security_deposit_deduction',
        'record_security_deposit_refund',
        'reverse_security_deposit_transaction',
        'settle_security_deposit'
      )
      AND (
        pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
        OR pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      )
  ),
  0,
  'All 12 public Stage 05B RPCs revoke EXECUTE from PUBLIC and anon'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'record_rent_payment',
        'allocate_payment_to_period',
        'reverse_payment_allocation',
        'reverse_rent_payment',
        'record_replacement_payment',
        'generate_rent_billing_periods',
        'create_security_deposit',
        'record_security_deposit_receipt',
        'record_security_deposit_deduction',
        'record_security_deposit_refund',
        'reverse_security_deposit_transaction',
        'settle_security_deposit'
      )
      AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  12,
  'All 12 public Stage 05B RPCs grant EXECUTE to authenticated'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname IN (
        'guard_payment_idempotency_immutable',
        'guard_deposit_txn_idempotency_immutable',
        'guard_rent_billing_period_write',
        'verify_billing_period_audit_logged',
        'parse_payment_allocations_payload'
      )
      AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  0,
  'Stage 05B app_private helpers are NOT executable by authenticated clients'
);

-- ----------------------------------------------------------------------------
-- 2. Independent Fixture Setup (14..16)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa600000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919666060001', '{"full_name":"Owner A6"}'::jsonb, now(), now()),
  ('aa600000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919666060002', '{"full_name":"Owner B6"}'::jsonb, now(), now()),
  ('aa600000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919666060003', '{"full_name":"Warden A6"}'::jsonb, now(), now()),
  ('aa600000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919666060004', '{"full_name":"Suspended Warden6"}'::jsonb, now(), now()),
  ('aa600000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', '919666060005', '{"full_name":"Revoked Warden6"}'::jsonb, now(), now()),
  ('aa600000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', '919666060006', '{"full_name":"Outsider6"}'::jsonb, now(), now()),
  ('aa600000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', '919666060007', '{"full_name":"Invited Warden6"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('bb600000-0000-0000-0000-000000000001', 'aa600000-0000-0000-0000-000000000001', 'PG Six A', 'Bengaluru', 'active'),
  ('bb600000-0000-0000-0000-000000000002', 'aa600000-0000-0000-0000-000000000002', 'PG Six B', 'Pune', 'active'),
  ('bb600000-0000-0000-0000-000000000003', 'aa600000-0000-0000-0000-000000000001', 'PG Six Arch', 'Bengaluru', 'active');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb600000-0000-0000-0000-000000000001', 'aa600000-0000-0000-0000-000000000003', 'warden', 'active', 'aa600000-0000-0000-0000-000000000001'),
  ('bb600000-0000-0000-0000-000000000001', 'aa600000-0000-0000-0000-000000000004', 'warden', 'suspended', 'aa600000-0000-0000-0000-000000000001'),
  ('bb600000-0000-0000-0000-000000000001', 'aa600000-0000-0000-0000-000000000005', 'warden', 'revoked', 'aa600000-0000-0000-0000-000000000001'),
  ('bb600000-0000-0000-0000-000000000001', 'aa600000-0000-0000-0000-000000000007', 'warden', 'invited', 'aa600000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc600000-0000-0000-0000-000000000001', 'bb600000-0000-0000-0000-000000000001', 'Block A6', true, 'aa600000-0000-0000-0000-000000000001'),
  ('cc600000-0000-0000-0000-000000000002', 'bb600000-0000-0000-0000-000000000002', 'Block B6', true, 'aa600000-0000-0000-0000-000000000002'),
  ('cc600000-0000-0000-0000-000000000003', 'bb600000-0000-0000-0000-000000000003', 'Block Arch6', true, 'aa600000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd600000-0000-0000-0000-000000000001', 'bb600000-0000-0000-0000-000000000001', 'cc600000-0000-0000-0000-000000000001', 'F1', true, 'aa600000-0000-0000-0000-000000000001'),
  ('dd600000-0000-0000-0000-000000000002', 'bb600000-0000-0000-0000-000000000002', 'cc600000-0000-0000-0000-000000000002', 'F1', true, 'aa600000-0000-0000-0000-000000000002'),
  ('dd600000-0000-0000-0000-000000000003', 'bb600000-0000-0000-0000-000000000003', 'cc600000-0000-0000-0000-000000000003', 'F1', true, 'aa600000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee600000-0000-0000-0000-000000000001', 'bb600000-0000-0000-0000-000000000001', 'dd600000-0000-0000-0000-000000000001', '101', true, 'aa600000-0000-0000-0000-000000000001'),
  ('ee600000-0000-0000-0000-000000000002', 'bb600000-0000-0000-0000-000000000002', 'dd600000-0000-0000-0000-000000000002', '201', true, 'aa600000-0000-0000-0000-000000000002'),
  ('ee600000-0000-0000-0000-000000000003', 'bb600000-0000-0000-0000-000000000003', 'dd600000-0000-0000-0000-000000000003', '301', true, 'aa600000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  ('ff600000-0000-0000-0000-000000000001', 'bb600000-0000-0000-0000-000000000001', 'ee600000-0000-0000-0000-000000000001', '101-A', true, 'aa600000-0000-0000-0000-000000000001'),
  ('ff600000-0000-0000-0000-000000000002', 'bb600000-0000-0000-0000-000000000001', 'ee600000-0000-0000-0000-000000000001', '101-B', true, 'aa600000-0000-0000-0000-000000000001'),
  ('ff600000-0000-0000-0000-000000000003', 'bb600000-0000-0000-0000-000000000001', 'ee600000-0000-0000-0000-000000000001', '101-C', true, 'aa600000-0000-0000-0000-000000000001'),
  ('ff600000-0000-0000-0000-000000000004', 'bb600000-0000-0000-0000-000000000002', 'ee600000-0000-0000-0000-000000000002', '201-A', true, 'aa600000-0000-0000-0000-000000000002'),
  ('ff600000-0000-0000-0000-000000000005', 'bb600000-0000-0000-0000-000000000003', 'ee600000-0000-0000-0000-000000000003', '301-A', true, 'aa600000-0000-0000-0000-000000000001'),
  ('ff600000-0000-0000-0000-000000000006', 'bb600000-0000-0000-0000-000000000001', 'ee600000-0000-0000-0000-000000000001', '101-D', true, 'aa600000-0000-0000-0000-000000000001');

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('11600000-0000-0000-0000-000000000001', 'bb600000-0000-0000-0000-000000000001', 'Kiran Nair', '9666000001', 'aa600000-0000-0000-0000-000000000001'),
  ('11600000-0000-0000-0000-000000000002', 'bb600000-0000-0000-0000-000000000001', 'Lakshmi Menon', '9666000002', 'aa600000-0000-0000-0000-000000000001'),
  ('11600000-0000-0000-0000-000000000003', 'bb600000-0000-0000-0000-000000000001', 'Manish Gupta', '9666000003', 'aa600000-0000-0000-0000-000000000001'),
  ('11600000-0000-0000-0000-000000000004', 'bb600000-0000-0000-0000-000000000002', 'Neha Kulkarni', '9666000004', 'aa600000-0000-0000-0000-000000000002'),
  ('11600000-0000-0000-0000-000000000005', 'bb600000-0000-0000-0000-000000000003', 'Omkar Patil', '9666000005', 'aa600000-0000-0000-0000-000000000001'),
  ('11600000-0000-0000-0000-000000000006', 'bb600000-0000-0000-0000-000000000001', 'Pranav Joshi', '9666000006', 'aa600000-0000-0000-0000-000000000001');

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000001","role":"authenticated"}';

DO $setup$
DECLARE
  v_ag1 uuid;
BEGIN
  INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
  VALUES
    ('22600000-0000-0000-0000-000000000001', 'bb600000-0000-0000-0000-000000000001', '11600000-0000-0000-0000-000000000001', 'ff600000-0000-0000-0000-000000000001', DATE '2026-01-01', 'active', 'aa600000-0000-0000-0000-000000000001'),
    ('22600000-0000-0000-0000-000000000002', 'bb600000-0000-0000-0000-000000000001', '11600000-0000-0000-0000-000000000002', 'ff600000-0000-0000-0000-000000000002', DATE '2026-01-01', 'active', 'aa600000-0000-0000-0000-000000000001'),
    ('22600000-0000-0000-0000-000000000003', 'bb600000-0000-0000-0000-000000000001', '11600000-0000-0000-0000-000000000003', 'ff600000-0000-0000-0000-000000000003', DATE '2026-01-01', 'active', 'aa600000-0000-0000-0000-000000000001'),
    ('22600000-0000-0000-0000-000000000005', 'bb600000-0000-0000-0000-000000000003', '11600000-0000-0000-0000-000000000005', 'ff600000-0000-0000-0000-000000000005', DATE '2026-01-01', 'active', 'aa600000-0000-0000-0000-000000000001'),
    ('22600000-0000-0000-0000-000000000006', 'bb600000-0000-0000-0000-000000000001', '11600000-0000-0000-0000-000000000006', 'ff600000-0000-0000-0000-000000000006', DATE '2026-01-01', 'active', 'aa600000-0000-0000-0000-000000000001');

  -- Close Stay 3 cleanly to vacated (bed 101-C freed; stay becomes closed)
  UPDATE public.tenant_stays
  SET status = 'vacated',
      check_out_date = DATE '2026-01-16'
  WHERE id = '22600000-0000-0000-0000-000000000003';

  v_ag1 := public.create_rent_agreement(
    'bb600000-0000-0000-0000-000000000001',
    '22600000-0000-0000-0000-000000000001',
    'monthly',
    DATE '2026-01-01',
    1200000,
    5,
    NULL,
    'P6-AGR-01',
    true
  );
  PERFORM pg_catalog.set_config('binro_test.p6_ag1', v_ag1::text, true);
END $setup$;

SELECT is(
  public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid, DATE '2026-04-01'),
  3,
  'Owner A6 generate_rent_billing_periods creates 3 periods (Jan, Feb, Mar)'
);

DO $save_periods$
DECLARE
  v_ag1 uuid := pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid;
  v_jan uuid;
  v_feb uuid;
  v_mar uuid;
BEGIN
  SELECT id INTO v_jan FROM public.rent_billing_periods WHERE agreement_id = v_ag1 AND period_start = DATE '2026-01-01' AND status = 'calculated';
  SELECT id INTO v_feb FROM public.rent_billing_periods WHERE agreement_id = v_ag1 AND period_start = DATE '2026-02-01' AND status = 'calculated';
  SELECT id INTO v_mar FROM public.rent_billing_periods WHERE agreement_id = v_ag1 AND period_start = DATE '2026-03-01' AND status = 'calculated';

  PERFORM pg_catalog.set_config('binro_test.p6_jan', v_jan::text, true);
  PERFORM pg_catalog.set_config('binro_test.p6_feb', v_feb::text, true);
  PERFORM pg_catalog.set_config('binro_test.p6_mar', v_mar::text, true);
END $save_periods$;

SELECT is(
  (
    SELECT count(*)::text || '|' || count(DISTINCT correlation_id)::text
    FROM public.financial_audit_logs
    WHERE property_id = 'bb600000-0000-0000-0000-000000000001'
      AND entity_type = 'billing_period'
      AND action = 'billing_period_calculated'
      AND actor_id = 'aa600000-0000-0000-0000-000000000001'
  ),
  '3|1',
  'generate_rent_billing_periods records 3 correlated billing_period_calculated audit events'
);

-- Seed Property Arch6 records while active, then archive Property Arch6
SELECT lives_ok(
  $$
    DO $arch$
    DECLARE
      v_ag_arch uuid;
      v_per_arch uuid;
      v_pay_arch uuid;
      v_pay_arch_rev uuid;
      v_alloc_arch uuid;
      v_dep_arch uuid;
      v_dt_arch uuid;
    BEGIN
      v_ag_arch := public.create_rent_agreement(
        'bb600000-0000-0000-0000-000000000003',
        '22600000-0000-0000-0000-000000000005',
        'monthly',
        DATE '2026-01-01',
        1000000,
        5,
        NULL,
        'P6-ARCH-AGR',
        true
      );
      PERFORM public.generate_rent_billing_periods(v_ag_arch, DATE '2026-02-01');
      SELECT id INTO v_per_arch FROM public.rent_billing_periods WHERE agreement_id = v_ag_arch AND status = 'calculated';

      v_pay_arch := public.record_rent_payment('22600000-0000-0000-0000-000000000005', DATE '2026-01-05', 500000, 'cash', NULL, NULL, NULL, 'idem-arch-001');
      v_alloc_arch := public.allocate_payment_to_period(v_pay_arch, v_per_arch, 200000);

      v_pay_arch_rev := public.record_rent_payment('22600000-0000-0000-0000-000000000005', DATE '2026-01-06', 100000, 'cash');
      PERFORM public.reverse_rent_payment(v_pay_arch_rev, 'Seed reversed before archive');

      v_dep_arch := public.create_security_deposit('22600000-0000-0000-0000-000000000005', 500000);
      v_dt_arch := public.record_security_deposit_receipt(v_dep_arch, DATE '2026-01-05', 500000, 'cash');

      -- Close active stay (auto-ending v_ag_arch) and refund/settle deposit before archiving Arch6.
      UPDATE public.tenant_stays
      SET status = 'vacated', check_out_date = DATE '2026-02-01'
      WHERE id = '22600000-0000-0000-0000-000000000005';

      PERFORM public.record_security_deposit_refund(v_dep_arch, DATE '2026-02-01', 500000, 'cash', NULL, 'Pre-archive refund');
      PERFORM public.settle_security_deposit(v_dep_arch, 'Settled before property archival');

      UPDATE public.properties SET status = 'archived' WHERE id = 'bb600000-0000-0000-0000-000000000003';

      PERFORM pg_catalog.set_config('binro_test.arch_ag', v_ag_arch::text, true);
      PERFORM pg_catalog.set_config('binro_test.arch_per', v_per_arch::text, true);
      PERFORM pg_catalog.set_config('binro_test.arch_pay', v_pay_arch::text, true);
      PERFORM pg_catalog.set_config('binro_test.arch_pay_rev', v_pay_arch_rev::text, true);
      PERFORM pg_catalog.set_config('binro_test.arch_alloc', v_alloc_arch::text, true);
      PERFORM pg_catalog.set_config('binro_test.arch_dep', v_dep_arch::text, true);
      PERFORM pg_catalog.set_config('binro_test.arch_dt', v_dt_arch::text, true);
    END $arch$
  $$,
  'Owner A6 seeds Arch6 financial records before archiving property'
);

-- Seed minimal Property B6 stay & agreement for cross-property isolation
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000002","role":"authenticated"}';
DO $b6$
DECLARE
  v_ag_b uuid;
  v_per_b uuid;
BEGIN
  INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
  VALUES ('22600000-0000-0000-0000-000000000004', 'bb600000-0000-0000-0000-000000000002', '11600000-0000-0000-0000-000000000004', 'ff600000-0000-0000-0000-000000000004', DATE '2026-01-01', 'active', 'aa600000-0000-0000-0000-000000000002');
  v_ag_b := public.create_rent_agreement('bb600000-0000-0000-0000-000000000002', '22600000-0000-0000-0000-000000000004', 'monthly', DATE '2026-01-01', 900000, 5, NULL, 'P6-B-AGR', true);
  PERFORM public.generate_rent_billing_periods(v_ag_b, DATE '2026-02-01');
  SELECT id INTO v_per_b FROM public.rent_billing_periods WHERE agreement_id = v_ag_b AND status = 'calculated';
  PERFORM pg_catalog.set_config('binro_test.b6_per', v_per_b::text, true);
END $b6$;

-- ----------------------------------------------------------------------------
-- 3. Authorization Rejection Matrix across All 12 RPCs (17..57)
-- ----------------------------------------------------------------------------

-- 3a. Anonymous (anon) rejected on all 12 RPCs (17..28)
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'anon denied record_rent_payment');
SELECT throws_ok($$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.arch_pay', true)::uuid, pg_catalog.current_setting('binro_test.p6_jan', true)::uuid, 10000)$$, '42501', NULL, 'anon denied allocate_payment_to_period');
SELECT throws_ok($$SELECT public.reverse_payment_allocation(pg_catalog.current_setting('binro_test.arch_alloc', true)::uuid, 'x')$$, '42501', NULL, 'anon denied reverse_payment_allocation');
SELECT throws_ok($$SELECT public.reverse_rent_payment(pg_catalog.current_setting('binro_test.arch_pay', true)::uuid, 'x')$$, '42501', NULL, 'anon denied reverse_rent_payment');
SELECT throws_ok($$SELECT public.record_replacement_payment(pg_catalog.current_setting('binro_test.arch_pay_rev', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'anon denied record_replacement_payment');
SELECT throws_ok($$SELECT public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid, DATE '2026-05-01')$$, '42501', NULL, 'anon denied generate_rent_billing_periods');
SELECT throws_ok($$SELECT public.create_security_deposit('22600000-0000-0000-0000-000000000001', 100000)$$, '42501', NULL, 'anon denied create_security_deposit');
SELECT throws_ok($$SELECT public.record_security_deposit_receipt(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'anon denied record_security_deposit_receipt');
SELECT throws_ok($$SELECT public.record_security_deposit_deduction(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'Damage')$$, '42501', NULL, 'anon denied record_security_deposit_deduction');
SELECT throws_ok($$SELECT public.record_security_deposit_refund(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'anon denied record_security_deposit_refund');
SELECT throws_ok($$SELECT public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.arch_dt', true)::uuid, 'x')$$, '42501', NULL, 'anon denied reverse_security_deposit_transaction');
SELECT throws_ok($$SELECT public.settle_security_deposit(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, 'settled')$$, '42501', NULL, 'anon denied settle_security_deposit');

-- 3b. Cross-Property Owner B6 rejected across all 12 RPCs on Property A6/Arch6 (29..40)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Owner B6 denied record_rent_payment on Property A6');
SELECT throws_ok($$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.arch_pay', true)::uuid, pg_catalog.current_setting('binro_test.arch_per', true)::uuid, 10000)$$, '42501', NULL, 'Owner B6 denied allocate_payment_to_period on Arch6');
SELECT throws_ok($$SELECT public.reverse_payment_allocation(pg_catalog.current_setting('binro_test.arch_alloc', true)::uuid, 'x')$$, '42501', NULL, 'Owner B6 denied reverse_payment_allocation');
SELECT throws_ok($$SELECT public.reverse_rent_payment(pg_catalog.current_setting('binro_test.arch_pay', true)::uuid, 'x')$$, '42501', NULL, 'Owner B6 denied reverse_rent_payment');
SELECT throws_ok($$SELECT public.record_replacement_payment(pg_catalog.current_setting('binro_test.arch_pay_rev', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Owner B6 denied record_replacement_payment');
SELECT throws_ok($$SELECT public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid, DATE '2026-05-01')$$, '42501', NULL, 'Owner B6 denied generate_rent_billing_periods on Property A6');
SELECT throws_ok($$SELECT public.create_security_deposit('22600000-0000-0000-0000-000000000001', 100000)$$, '42501', NULL, 'Owner B6 denied create_security_deposit on Property A6');
SELECT throws_ok($$SELECT public.record_security_deposit_receipt(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Owner B6 denied record_security_deposit_receipt');
SELECT throws_ok($$SELECT public.record_security_deposit_deduction(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'Damage')$$, '42501', NULL, 'Owner B6 denied record_security_deposit_deduction');
SELECT throws_ok($$SELECT public.record_security_deposit_refund(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Owner B6 denied record_security_deposit_refund');
SELECT throws_ok($$SELECT public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.arch_dt', true)::uuid, 'x')$$, '42501', NULL, 'Owner B6 denied reverse_security_deposit_transaction');
SELECT throws_ok($$SELECT public.settle_security_deposit(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, 'settled')$$, '42501', NULL, 'Owner B6 denied settle_security_deposit');

-- 3c. Inactive Wardens & Outsider denied (41..44)
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Suspended warden denied record_rent_payment');

SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT throws_ok($$SELECT public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid, DATE '2026-05-01')$$, '42501', NULL, 'Revoked warden denied generate_rent_billing_periods');

SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT throws_ok($$SELECT public.create_security_deposit('22600000-0000-0000-0000-000000000001', 100000)$$, '42501', NULL, 'Invited warden denied create_security_deposit');

SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000006","role":"authenticated"}';
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Outsider denied record_rent_payment');

-- 3d. Archived Property Arch6 write rejection across all 12 RPCs + idempotent replay (45..57)
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000005', DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Archived property rejects record_rent_payment');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000005', DATE '2026-01-05', 500000, 'cash', NULL, NULL, NULL, 'idem-arch-001')$$, '42501', NULL, 'Archived property rejects idempotent replay on record_rent_payment');
SELECT throws_ok($$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.arch_pay', true)::uuid, pg_catalog.current_setting('binro_test.arch_per', true)::uuid, 10000)$$, '42501', NULL, 'Archived property rejects allocate_payment_to_period');
SELECT throws_ok($$SELECT public.reverse_payment_allocation(pg_catalog.current_setting('binro_test.arch_alloc', true)::uuid, 'x')$$, '42501', NULL, 'Archived property rejects reverse_payment_allocation');
SELECT throws_ok($$SELECT public.reverse_rent_payment(pg_catalog.current_setting('binro_test.arch_pay', true)::uuid, 'x')$$, '42501', NULL, 'Archived property rejects reverse_rent_payment');
SELECT throws_ok($$SELECT public.record_replacement_payment(pg_catalog.current_setting('binro_test.arch_pay_rev', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Archived property rejects record_replacement_payment');
SELECT throws_ok($$SELECT public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.arch_ag', true)::uuid, DATE '2026-03-01')$$, '42501', NULL, 'Archived property rejects generate_rent_billing_periods');
SELECT throws_ok($$SELECT public.create_security_deposit('22600000-0000-0000-0000-000000000005', 100000)$$, '42501', NULL, 'Archived property rejects create_security_deposit');
SELECT throws_ok($$SELECT public.record_security_deposit_receipt(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Archived property rejects record_security_deposit_receipt');
SELECT throws_ok($$SELECT public.record_security_deposit_deduction(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'Damage')$$, '42501', NULL, 'Archived property rejects record_security_deposit_deduction');
SELECT throws_ok($$SELECT public.record_security_deposit_refund(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Archived property rejects record_security_deposit_refund');
SELECT throws_ok($$SELECT public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.arch_dt', true)::uuid, 'x')$$, '42501', NULL, 'Archived property rejects reverse_security_deposit_transaction');
SELECT throws_ok($$SELECT public.settle_security_deposit(pg_catalog.current_setting('binro_test.arch_dep', true)::uuid, 'settled')$$, '42501', NULL, 'Archived property rejects settle_security_deposit');

-- ----------------------------------------------------------------------------
-- 4. Rent Payments, Idempotency, Allocation, Reversals & Conservation (58..100)
-- ----------------------------------------------------------------------------

-- 4a. Input Validation SQLSTATEs (58..68)
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 0, 'cash')$$, '23514', NULL, 'record_rent_payment rejects non-positive amount_paise');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, '   ')$$, '23514', NULL, 'record_rent_payment rejects blank payment_method_code');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'bank_transfer', NULL)$$, '23514', NULL, 'record_rent_payment enforces bank_transfer requires_reference');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', NULL, NULL, NULL, '   ')$$, '23514', NULL, 'record_rent_payment rejects whitespace-only idempotency_key');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', NULL, NULL, NULL, pg_catalog.repeat('k', 129))$$, '23514', NULL, 'record_rent_payment rejects overlong idempotency_key (>128 chars)');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', NULL, NULL, '{}'::jsonb)$$, '23514', NULL, 'record_rent_payment rejects non-array allocations JSON');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', NULL, NULL, pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_jan', true), 'amount_paise', 100.5)))$$, '23514', NULL, 'record_rent_payment rejects fractional allocation amount');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', NULL, NULL, pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_jan', true), 'amount_paise', 1000), pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_jan', true), 'amount_paise', 2000)))$$, '23514', NULL, 'record_rent_payment rejects duplicate billing_period_id in allocations array');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', NULL, NULL, pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_jan', true), 'amount_paise', 10001)))$$, '23514', NULL, 'record_rent_payment rejects allocation sum exceeding amount_paise');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'crypto')$$, '23503', NULL, 'record_rent_payment rejects unknown payment_method_code with 23503');
SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash', NULL, NULL, pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.b6_per', true), 'amount_paise', 10000)))$$, '23503', NULL, 'record_rent_payment rejects cross-property billing_period_id with 23503');

-- 4b. Idempotency & NULL-key duplicates (69..76)
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_p1 uuid;
    BEGIN
      v_p1 := public.record_rent_payment(
        '22600000-0000-0000-0000-000000000001',
        DATE '2026-02-05',
        2000000,
        'upi',
        'UPI-REF-601',
        'Jan full + Feb partial + advance',
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_jan', true), 'amount_paise', 1200000),
          pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_feb', true), 'amount_paise', 400000)
        ),
        'idem-rent-001'
      );
      PERFORM pg_catalog.set_config('binro_test.p6_p1', v_p1::text, true);
    END $t$
  $$,
  'Owner A6 records P1 (2,000,000) with split Jan/Feb allocations and idempotency_key'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_p1_replay uuid;
    BEGIN
      v_p1_replay := public.record_rent_payment(
        '22600000-0000-0000-0000-000000000001',
        DATE '2026-02-05',
        2000000,
        ' upi ',
        '  UPI-REF-601  ',
        'Jan full + Feb partial + advance',
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_feb', true), 'amount_paise', 400000),
          pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_jan', true), 'amount_paise', 1200000)
        ),
        '  idem-rent-001  '
      );
      PERFORM pg_catalog.set_config('binro_test.p6_p1_replay', v_p1_replay::text, true);
    END $t$
  $$,
  'Exact idempotent replay on record_rent_payment succeeds even with trimmed strings and reordered JSON allocations'
);

SELECT is(
  (
    SELECT
      (pg_catalog.current_setting('binro_test.p6_p1_replay', true)::uuid = pg_catalog.current_setting('binro_test.p6_p1', true)::uuid)::text
      || '|' || (SELECT count(*)::text FROM public.payments WHERE property_id = 'bb600000-0000-0000-0000-000000000001')
      || '|' || (SELECT count(*)::text FROM public.payment_allocations WHERE property_id = 'bb600000-0000-0000-0000-000000000001')
      || '|' || (SELECT count(*)::text FROM public.financial_audit_logs WHERE property_id = 'bb600000-0000-0000-0000-000000000001' AND entity_type = 'payment')
  ),
  'true|1|2|1',
  'Exact idempotent replay returns same P1 UUID and creates zero duplicate payment/allocation/audit rows'
);

SELECT throws_ok(
  $$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-02-05', 2100000, 'upi', 'UPI-REF-601', 'Jan full + Feb partial + advance', pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_jan', true), 'amount_paise', 1200000), pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_feb', true), 'amount_paise', 400000)), 'idem-rent-001')$$,
  '23514', NULL, 'Reusing idempotency_key with different amount_paise is rejected'
);

SELECT throws_ok(
  $$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000002', DATE '2026-02-05', 2000000, 'upi', 'UPI-REF-601', NULL, NULL, 'idem-rent-001')$$,
  '23514', NULL, 'Reusing idempotency_key across different stay within same property is rejected'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_p2 uuid;
      v_p3 uuid;
    BEGIN
      v_p2 := public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-02-10', 500000, 'cash');
      v_p3 := public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-02-10', 300000, 'cash');
      PERFORM pg_catalog.set_config('binro_test.p6_p2', v_p2::text, true);
      PERFORM pg_catalog.set_config('binro_test.p6_p3', v_p3::text, true);
    END $t$
  $$,
  'NULL idempotency_key records P2 (500,000) and P3 (300,000) on same date independently'
);

SELECT is(
  (
    SELECT (pg_catalog.current_setting('binro_test.p6_p2', true) <> pg_catalog.current_setting('binro_test.p6_p3', true))::text
      || '|' || count(*)::text
    FROM public.payments
    WHERE id IN (
      pg_catalog.current_setting('binro_test.p6_p2', true)::uuid,
      pg_catalog.current_setting('binro_test.p6_p3', true)::uuid
    )
  ),
  'true|2',
  'Two NULL-key payments on the same day persist as 2 distinct rows'
);

RESET ROLE;
SELECT throws_ok(
  $$UPDATE public.payments SET idempotency_key = 'tampered' WHERE id = pg_catalog.current_setting('binro_test.p6_p1', true)::uuid$$,
  '23514', NULL, 'Idempotency metadata on payments is immutable on UPDATE'
);
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Conservation Check #1: Initial collection + split allocation (77..79)
SELECT is(
  (
    SELECT string_agg(
      CASE p.id
        WHEN pg_catalog.current_setting('binro_test.p6_p1', true)::uuid THEN 'P1'
        WHEN pg_catalog.current_setting('binro_test.p6_p2', true)::uuid THEN 'P2'
        ELSE 'P3'
      END
      || ':' || COALESCE(a.alloc_paise, 0)::bigint::text
      || ':' || (p.amount_paise - COALESCE(a.alloc_paise, 0))::bigint::text
      || ':' || (COALESCE(a.alloc_paise, 0)::bigint BETWEEN 0::bigint AND p.amount_paise)::text,
      '|' ORDER BY p.amount_paise DESC
    )
    FROM public.payments AS p
    LEFT JOIN (
      SELECT payment_id, COALESCE(sum(amount_paise), 0)::bigint AS alloc_paise
      FROM public.payment_allocations
      WHERE status = 'active'
      GROUP BY payment_id
    ) AS a ON a.payment_id = p.id
    WHERE p.stay_id = '22600000-0000-0000-0000-000000000001'
  ),
  'P1:1600000:400000:true|P2:0:500000:true|P3:0:300000:true',
  'Conservation Check #1 (Per-Payment bigint): P1=1.6M/0.4M, P2=0/0.5M, P3=0/0.3M'
);

SELECT is(
  (
    SELECT string_agg(
      to_char(rbp.period_start, 'MM')
      || ':' || COALESCE(a.alloc_paise, 0)::bigint::text
      || ':' || (rbp.calculated_amount_paise - COALESCE(a.alloc_paise, 0))::bigint::text,
      '|' ORDER BY rbp.period_start ASC
    )
    FROM public.rent_billing_periods AS rbp
    LEFT JOIN (
      SELECT billing_period_id, COALESCE(sum(amount_paise), 0)::bigint AS alloc_paise
      FROM public.payment_allocations
      WHERE status = 'active'
      GROUP BY billing_period_id
    ) AS a ON a.billing_period_id = rbp.id
    WHERE rbp.agreement_id = pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid
      AND rbp.status = 'calculated'
  ),
  '01:1200000:0|02:400000:800000|03:0:1200000',
  'Conservation Check #1 (Per-Period bigint): Jan=1.2M/0, Feb=0.4M/0.8M, Mar=0/1.2M'
);

SELECT is(
  (
    SELECT
      (
        SELECT COALESCE(sum(amount_paise), 0)::bigint
        FROM public.payments
        WHERE stay_id = '22600000-0000-0000-0000-000000000001' AND status = 'posted'
      )::text
      || '=' ||
      (
        (
          SELECT COALESCE(sum(pa.amount_paise), 0)::bigint
          FROM public.payment_allocations AS pa
          JOIN public.rent_billing_periods AS rbp ON rbp.id = pa.billing_period_id
          WHERE pa.stay_id = '22600000-0000-0000-0000-000000000001' AND pa.status = 'active' AND rbp.status = 'calculated'
        )
        +
        (
          SELECT COALESCE(sum(p.amount_paise - COALESCE(a.alloc_paise, 0)), 0)::bigint
          FROM public.payments AS p
          LEFT JOIN (
            SELECT payment_id, COALESCE(sum(amount_paise), 0)::bigint AS alloc_paise
            FROM public.payment_allocations WHERE status = 'active' GROUP BY payment_id
          ) AS a ON a.payment_id = p.id
          WHERE p.stay_id = '22600000-0000-0000-0000-000000000001' AND p.status = 'posted'
        )
      )::bigint::text
  ),
  '2800000=2800000',
  'Conservation Check #1 (Stay-Level Rent bigint): SUM(posted) = SUM(alloc on calculated) + SUM(unallocated)'
);

-- 4c. Manual Allocation, Reversals & Replacement Payment (80..100)
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_alloc uuid;
    BEGIN
      v_alloc := public.allocate_payment_to_period(
        pg_catalog.current_setting('binro_test.p6_p2', true)::uuid,
        pg_catalog.current_setting('binro_test.p6_feb', true)::uuid,
        500000
      );
      PERFORM pg_catalog.set_config('binro_test.p6_a_p2_feb', v_alloc::text, true);
    END $t$
  $$,
  'allocate_payment_to_period allocates P2 (500,000) to Feb'
);

SELECT throws_ok(
  $$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.p6_p2', true)::uuid, pg_catalog.current_setting('binro_test.p6_feb', true)::uuid, 1)$$,
  '23514', NULL, 'Allocating when payment unallocated balance is 0 is rejected'
);

SELECT throws_ok(
  $$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.p6_p1', true)::uuid, pg_catalog.current_setting('binro_test.p6_feb', true)::uuid, 100000)$$,
  '23505', NULL, 'Duplicate active allocation for same (payment_id, billing_period_id) pair raises 23505'
);

SELECT throws_ok(
  $$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.p6_p1', true)::uuid, pg_catalog.current_setting('binro_test.p6_feb', true)::uuid, 300001)$$,
  '23514', NULL, 'Allocating beyond Feb remaining balance (300,000) is rejected'
);

SELECT throws_ok(
  $$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.p6_p1', true)::uuid, pg_catalog.current_setting('binro_test.p6_mar', true)::uuid, 400001)$$,
  '23514', NULL, 'Allocating beyond P1 unallocated balance (400,000) is rejected'
);

SELECT throws_ok(
  $$SELECT public.reverse_rent_payment(pg_catalog.current_setting('binro_test.p6_p2', true)::uuid, 'Cannot reverse yet')$$,
  '23514', NULL, 'reverse_rent_payment refuses to reverse payment with active allocations'
);

SELECT throws_ok(
  $$SELECT public.reverse_payment_allocation(pg_catalog.current_setting('binro_test.p6_a_p2_feb', true)::uuid, '   ')$$,
  '23514', NULL, 'reverse_payment_allocation rejects blank reversal_reason'
);

SELECT lives_ok(
  $$SELECT public.reverse_payment_allocation(pg_catalog.current_setting('binro_test.p6_a_p2_feb', true)::uuid, 'Amount entered incorrectly')$$,
  'reverse_payment_allocation reverses A_P2_FEB cleanly'
);

-- Conservation Check #2: After allocation reversal (88..89)
SELECT is(
  (
    SELECT
      (
        SELECT p.amount_paise - COALESCE((SELECT sum(pa.amount_paise)::bigint FROM public.payment_allocations AS pa WHERE pa.payment_id = p.id AND pa.status = 'active'), 0::bigint)
        FROM public.payments AS p
        WHERE p.id = pg_catalog.current_setting('binro_test.p6_p2', true)::uuid
      )::bigint::text
      || '|' ||
      (
        SELECT rbp.calculated_amount_paise - COALESCE((SELECT sum(pa.amount_paise)::bigint FROM public.payment_allocations AS pa WHERE pa.billing_period_id = rbp.id AND pa.status = 'active'), 0::bigint)
        FROM public.rent_billing_periods AS rbp
        WHERE rbp.id = pg_catalog.current_setting('binro_test.p6_feb', true)::uuid
      )::bigint::text
  ),
  '500000|800000',
  'Conservation Check #2: Reversing allocation restores P2 unallocated (500,000) and Feb outstanding (800,000)'
);

SELECT is(
  (
    SELECT
      (SELECT COALESCE(sum(amount_paise), 0)::bigint FROM public.payments WHERE stay_id = '22600000-0000-0000-0000-000000000001' AND status = 'posted')::text
      || '=' ||
      (
        (SELECT COALESCE(sum(pa.amount_paise), 0)::bigint FROM public.payment_allocations AS pa JOIN public.rent_billing_periods AS rbp ON rbp.id = pa.billing_period_id WHERE pa.stay_id = '22600000-0000-0000-0000-000000000001' AND pa.status = 'active' AND rbp.status = 'calculated')
        +
        (SELECT COALESCE(sum(p.amount_paise - COALESCE(a.alloc_paise, 0)), 0)::bigint FROM public.payments AS p LEFT JOIN (SELECT payment_id, COALESCE(sum(amount_paise), 0)::bigint AS alloc_paise FROM public.payment_allocations WHERE status = 'active' GROUP BY payment_id) AS a ON a.payment_id = p.id WHERE p.stay_id = '22600000-0000-0000-0000-000000000001' AND p.status = 'posted')
      )::bigint::text
  ),
  '2800000=2800000',
  'Conservation Check #2 (Stay-Level Rent bigint): balanced after allocation reversal'
);

SELECT throws_ok(
  $$SELECT public.reverse_payment_allocation(pg_catalog.current_setting('binro_test.p6_a_p2_feb', true)::uuid, 'Retry')$$,
  '23514', NULL, 'Re-reversing already reversed allocation is rejected'
);

SELECT throws_ok(
  $$SELECT public.record_replacement_payment(pg_catalog.current_setting('binro_test.p6_p1', true)::uuid, DATE '2026-02-12', 2000000, 'cash')$$,
  '23514', NULL, 'Replacement payment cannot supersede a posted payment'
);

SELECT lives_ok(
  $$SELECT public.reverse_rent_payment(pg_catalog.current_setting('binro_test.p6_p2', true)::uuid, 'Wrong payment amount')$$,
  'reverse_rent_payment succeeds once active allocations are reversed'
);

SELECT is(
  (
    SELECT p.status
      || '|' || COALESCE((SELECT sum(amount_paise)::bigint FROM public.payment_allocations WHERE payment_id = p.id AND status = 'active'), 0::bigint)::text
      || '|' || (fal.before_data ->> 'status') || '->' || (fal.after_data ->> 'status')
    FROM public.payments AS p
    JOIN public.financial_audit_logs AS fal
      ON fal.entity_type = 'payment'
     AND fal.entity_id = p.id
     AND fal.action = 'payment_reversed'
    WHERE p.id = pg_catalog.current_setting('binro_test.p6_p2', true)::uuid
  ),
  'reversed|0|posted->reversed',
  'Reversed P2 has zero active/unallocated balance and posted->reversed audit snapshot'
);

SELECT throws_ok(
  $$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.p6_p2', true)::uuid, pg_catalog.current_setting('binro_test.p6_feb', true)::uuid, 100000)$$,
  '23514', NULL, 'Cannot allocate funds from a reversed payment'
);

SELECT throws_ok(
  $$SELECT public.reverse_rent_payment(pg_catalog.current_setting('binro_test.p6_p2', true)::uuid, 'Retry')$$,
  '23514', NULL, 'Cannot reverse an already reversed payment'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_p2_rep uuid;
    BEGIN
      v_p2_rep := public.record_replacement_payment(
        pg_catalog.current_setting('binro_test.p6_p2', true)::uuid,
        DATE '2026-02-12',
        550000,
        'bank_transfer',
        'UTR-REP-602',
        'Corrected P2 payment',
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object('billing_period_id', pg_catalog.current_setting('binro_test.p6_feb', true), 'amount_paise', 550000)
        )
      );
      PERFORM pg_catalog.set_config('binro_test.p6_p2_rep', v_p2_rep::text, true);
    END $t$
  $$,
  'record_replacement_payment creates P2_rep (550,000) and allocates to Feb atomically'
);

SELECT throws_ok(
  $$SELECT public.record_replacement_payment(pg_catalog.current_setting('binro_test.p6_p2', true)::uuid, DATE '2026-02-12', 550000, 'cash')$$,
  '23505', NULL, 'Duplicate replacement payment superseding the same reversed payment raises 23505'
);

-- Conservation Check #3: After payment reversal & replacement payment (98..100)
SELECT is(
  (
    SELECT
      (
        SELECT p.amount_paise - COALESCE((SELECT sum(pa.amount_paise)::bigint FROM public.payment_allocations AS pa WHERE pa.payment_id = p.id AND pa.status = 'active'), 0::bigint)
        FROM public.payments AS p WHERE p.id = pg_catalog.current_setting('binro_test.p6_p2_rep', true)::uuid
      )::bigint::text
      || '|' ||
      (
        SELECT count(*)::text
        FROM public.payments
        WHERE id = pg_catalog.current_setting('binro_test.p6_p2_rep', true)::uuid
          AND supersedes_payment_id = pg_catalog.current_setting('binro_test.p6_p2', true)::uuid
          AND status = 'posted'
      )
  ),
  '0|1',
  'Conservation Check #3 (Per-Payment bigint): P2_rep fully allocated (0 unallocated) with supersedes lineage'
);

SELECT is(
  (
    SELECT string_agg(
      to_char(rbp.period_start, 'MM')
      || ':' || COALESCE(a.alloc_paise, 0)::bigint::text
      || ':' || (rbp.calculated_amount_paise - COALESCE(a.alloc_paise, 0))::bigint::text,
      '|' ORDER BY rbp.period_start ASC
    )
    FROM public.rent_billing_periods AS rbp
    LEFT JOIN (
      SELECT billing_period_id, COALESCE(sum(amount_paise), 0)::bigint AS alloc_paise
      FROM public.payment_allocations WHERE status = 'active' GROUP BY billing_period_id
    ) AS a ON a.billing_period_id = rbp.id
    WHERE rbp.agreement_id = pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid
      AND rbp.status = 'calculated'
  ),
  '01:1200000:0|02:950000:250000|03:0:1200000',
  'Conservation Check #3 (Per-Period bigint): Feb allocated 950,000 / outstanding 250,000'
);

SELECT is(
  (
    SELECT
      (SELECT COALESCE(sum(amount_paise), 0)::bigint FROM public.payments WHERE stay_id = '22600000-0000-0000-0000-000000000001' AND status = 'posted')::text
      || '=' ||
      (
        (SELECT COALESCE(sum(pa.amount_paise), 0)::bigint FROM public.payment_allocations AS pa JOIN public.rent_billing_periods AS rbp ON rbp.id = pa.billing_period_id WHERE pa.stay_id = '22600000-0000-0000-0000-000000000001' AND pa.status = 'active' AND rbp.status = 'calculated')
        +
        (SELECT COALESCE(sum(p.amount_paise - COALESCE(a.alloc_paise, 0)), 0)::bigint FROM public.payments AS p LEFT JOIN (SELECT payment_id, COALESCE(sum(amount_paise), 0)::bigint AS alloc_paise FROM public.payment_allocations WHERE status = 'active' GROUP BY payment_id) AS a ON a.payment_id = p.id WHERE p.stay_id = '22600000-0000-0000-0000-000000000001' AND p.status = 'posted')
      )::bigint::text
  ),
  '2850000=2850000',
  'Conservation Check #3 (Stay-Level Rent bigint): 2,850,000 = 2,150,000 + 700,000'
);

-- ----------------------------------------------------------------------------
-- 5. Closed Stay Behavior: Vacated Stay Rules (101..103)
-- ----------------------------------------------------------------------------

SELECT throws_ok(
  $$SELECT public.create_security_deposit('22600000-0000-0000-0000-000000000003', 500000)$$,
  '23514', NULL, 'create_security_deposit is restricted to active stays (rejects vacated stay)'
);

SELECT lives_ok(
  $$
    DO $closed$
    DECLARE
      v_ag3 uuid;
      v_per3 uuid;
      v_pay3 uuid;
      v_alloc3 uuid;
    BEGIN
      v_ag3 := public.create_rent_agreement(
        'bb600000-0000-0000-0000-000000000001',
        '22600000-0000-0000-0000-000000000003',
        'monthly',
        DATE '2026-01-01',
        1000000,
        5,
        DATE '2026-01-16',
        'P6-VAC-03',
        true
      );
      PERFORM public.generate_rent_billing_periods(v_ag3, DATE '2026-02-01');
      SELECT id INTO v_per3 FROM public.rent_billing_periods WHERE agreement_id = v_ag3 AND status = 'calculated';

      v_pay3 := public.record_rent_payment('22600000-0000-0000-0000-000000000003', DATE '2026-01-20', 483871, 'cash');
      v_alloc3 := public.allocate_payment_to_period(v_pay3, v_per3, 400000);
      PERFORM public.reverse_payment_allocation(v_alloc3, 'Closed stay adjustment');
      PERFORM public.reverse_rent_payment(v_pay3, 'Closed stay full refund outside ledger');
    END $closed$
  $$,
  'Closed (vacated) stay supports late rent payments, allocations, and valid reversals'
);

SELECT is(
  (
    SELECT COALESCE(sum(amount_paise), 0)::bigint::text
    FROM public.payments
    WHERE stay_id = '22600000-0000-0000-0000-000000000003'
      AND status = 'posted'
  ),
  '0',
  'Closed stay payment conservation holds after reversals (0::bigint posted)'
);

-- ----------------------------------------------------------------------------
-- 6. Billing-Period Reconciliation, FIFO, Truncation & Triggers (104..116)
-- ----------------------------------------------------------------------------

-- Generate April, allocate P1(400k older) & P3(300k newer) to March, allocate P4(200k) to April,
-- vacate Stay 1 at 2026-03-11 -> re-run generate_rent_billing_periods(ag1, 2026-05-01).
SELECT lives_ok(
  $$
    DO $reconcile_prep$
    DECLARE
      v_ag1 uuid := pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid;
      v_mar uuid := pg_catalog.current_setting('binro_test.p6_mar', true)::uuid;
      v_p1 uuid := pg_catalog.current_setting('binro_test.p6_p1', true)::uuid;
      v_p3 uuid := pg_catalog.current_setting('binro_test.p6_p3', true)::uuid;
      v_apr uuid;
      v_p4 uuid;
      v_a_p1_mar uuid;
      v_a_p3_mar uuid;
      v_a_p4_apr uuid;
    BEGIN
      PERFORM public.generate_rent_billing_periods(v_ag1, DATE '2026-05-01');
      SELECT id INTO v_apr FROM public.rent_billing_periods WHERE agreement_id = v_ag1 AND period_start = DATE '2026-04-01' AND status = 'calculated';

      -- Order explicitly sets clock_timestamp() created_at sequence: P1 (older) then P3 (newer)
      v_a_p1_mar := public.allocate_payment_to_period(v_p1, v_mar, 400000);
      PERFORM pg_catalog.pg_sleep(0.005);
      v_a_p3_mar := public.allocate_payment_to_period(v_p3, v_mar, 300000);

      v_p4 := public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-04-02', 200000, 'cash');
      v_a_p4_apr := public.allocate_payment_to_period(v_p4, v_apr, 200000);

      PERFORM pg_catalog.set_config('binro_test.p6_apr', v_apr::text, true);
      PERFORM pg_catalog.set_config('binro_test.p6_p4', v_p4::text, true);
      PERFORM pg_catalog.set_config('binro_test.p6_a_p1_mar', v_a_p1_mar::text, true);
      PERFORM pg_catalog.set_config('binro_test.p6_a_p3_mar', v_a_p3_mar::text, true);
      PERFORM pg_catalog.set_config('binro_test.p6_a_p4_apr', v_a_p4_apr::text, true);

      UPDATE public.tenant_stays
      SET status = 'vacated',
          check_out_date = DATE '2026-03-11'
      WHERE id = '22600000-0000-0000-0000-000000000001';
    END $reconcile_prep$
  $$,
  'Owner A6 sets up April period, FIFO March allocations (P1 400k, P3 300k), April P4 (200k), and vacates Stay 1 on 2026-03-11'
);

SELECT is(
  public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid, DATE '2026-05-01'),
  3,
  'Re-running generate_rent_billing_periods after 2026-03-11 checkout calculates 3 periods (Jan, Feb, truncated Mar)'
);

SELECT is(
  (
    SELECT
      (
        SELECT count(*)::text
        FROM public.rent_billing_periods
        WHERE id IN (
          pg_catalog.current_setting('binro_test.p6_mar', true)::uuid,
          pg_catalog.current_setting('binro_test.p6_apr', true)::uuid
        )
          AND status = 'superseded'
      )
      || '|' ||
      (
        SELECT COALESCE(sum(pa.amount_paise), 0)::bigint::text
        FROM public.payment_allocations AS pa
        JOIN public.rent_billing_periods AS rbp ON rbp.id = pa.billing_period_id
        WHERE rbp.agreement_id = pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid
          AND rbp.status = 'superseded'
          AND pa.status = 'active'
      )
  ),
  '2|0',
  'Old March and truncated April periods are superseded with zero active allocations'
);

SELECT is(
  (
    SELECT
      rbp.calculated_amount_paise::text
      || '|' || COALESCE(pa.amount_paise, 0)::bigint::text
      || '|' || COALESCE(pa.allocation_source, '')
      || '|' || (pa.reconciled_from_allocation_id = pg_catalog.current_setting('binro_test.p6_a_p1_mar', true)::uuid)::text
      || '|' || (
        SELECT p.amount_paise - COALESCE((SELECT sum(amount_paise)::bigint FROM public.payment_allocations WHERE payment_id = p.id AND status = 'active'), 0::bigint)
        FROM public.payments AS p WHERE p.id = pg_catalog.current_setting('binro_test.p6_p1', true)::uuid
      )::bigint::text
      || '|' || (
        SELECT p.amount_paise - COALESCE((SELECT sum(amount_paise)::bigint FROM public.payment_allocations WHERE payment_id = p.id AND status = 'active'), 0::bigint)
        FROM public.payments AS p WHERE p.id = pg_catalog.current_setting('binro_test.p6_p3', true)::uuid
      )::bigint::text
      || '|' || (
        SELECT p.amount_paise - COALESCE((SELECT sum(amount_paise)::bigint FROM public.payment_allocations WHERE payment_id = p.id AND status = 'active'), 0::bigint)
        FROM public.payments AS p WHERE p.id = pg_catalog.current_setting('binro_test.p6_p4', true)::uuid
      )::bigint::text
    FROM public.rent_billing_periods AS rbp
    JOIN public.payment_allocations AS pa
      ON pa.billing_period_id = rbp.id AND pa.status = 'active'
    WHERE rbp.agreement_id = pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid
      AND rbp.period_start = DATE '2026-03-01'
      AND rbp.status = 'calculated'
  ),
  '387097|387097|reconciliation|true|12903|300000|200000',
  'FIFO reconciliation allocates P1 up to 387,097 (new March charge) and returns excess to P1(12,903), P3(300,000), P4(200,000)'
);

SELECT is(
  (
    SELECT count(*)::text
    FROM public.payment_allocations
    WHERE id IN (
      pg_catalog.current_setting('binro_test.p6_a_p1_mar', true)::uuid,
      pg_catalog.current_setting('binro_test.p6_a_p3_mar', true)::uuid,
      pg_catalog.current_setting('binro_test.p6_a_p4_apr', true)::uuid
    )
      AND status = 'reversed'
  ),
  '3',
  'All 3 superseded-period allocations transitioned cleanly to reversed'
);

SELECT is(
  (
    SELECT
      pg_catalog.count(DISTINCT fal.correlation_id)::text
      || '|' || pg_catalog.count(*) FILTER (WHERE fal.action = 'billing_period_superseded')::text
      || '|' || pg_catalog.count(*) FILTER (WHERE fal.action = 'billing_period_calculated')::text
      || '|' || pg_catalog.count(*) FILTER (WHERE fal.action = 'allocation_reconciliation_reversed')::text
      || '|' || pg_catalog.count(*) FILTER (WHERE fal.action = 'allocation_reconciled')::text
    FROM public.financial_audit_logs AS fal
    WHERE fal.stay_id = '22600000-0000-0000-0000-000000000001'
      AND fal.correlation_id = (
        SELECT correlation_id
        FROM public.financial_audit_logs
        WHERE entity_type = 'payment_allocation'
          AND entity_id = pg_catalog.current_setting('binro_test.p6_a_p4_apr', true)::uuid
          AND action = 'allocation_reconciliation_reversed'
      )
  ),
  '1|2|1|3|1',
  'Reconciliation emits exact Stage 05A audit actions sharing one correlation_id'
);

DO $before_idem_gen$
DECLARE
  v_cnt integer;
BEGIN
  SELECT count(*)::int INTO v_cnt
  FROM public.financial_audit_logs
  WHERE stay_id = '22600000-0000-0000-0000-000000000001';
  PERFORM pg_catalog.set_config('binro_test.p6_audit_before_idem', v_cnt::text, true);
END $before_idem_gen$;

SELECT is(
  public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid, DATE '2026-05-01'),
  3,
  'Idempotent re-run of generate_rent_billing_periods with unchanged schedule returns 3 active periods'
);

SELECT is(
  (SELECT count(*)::int FROM public.financial_audit_logs WHERE stay_id = '22600000-0000-0000-0000-000000000001'),
  pg_catalog.current_setting('binro_test.p6_audit_before_idem', true)::int,
  'Idempotent re-run of generate_rent_billing_periods with unchanged schedule emits 0 extra audit rows'
);

-- Conservation Check #4: After billing-period recalculation/truncation (112)
SELECT is(
  (
    SELECT
      (SELECT COALESCE(sum(amount_paise), 0)::bigint FROM public.payments WHERE stay_id = '22600000-0000-0000-0000-000000000001' AND status = 'posted')::text
      || '=' ||
      (
        (SELECT COALESCE(sum(pa.amount_paise), 0)::bigint FROM public.payment_allocations AS pa JOIN public.rent_billing_periods AS rbp ON rbp.id = pa.billing_period_id WHERE pa.stay_id = '22600000-0000-0000-0000-000000000001' AND pa.status = 'active' AND rbp.status = 'calculated')
        +
        (SELECT COALESCE(sum(p.amount_paise - COALESCE(a.alloc_paise, 0)), 0)::bigint FROM public.payments AS p LEFT JOIN (SELECT payment_id, COALESCE(sum(amount_paise), 0)::bigint AS alloc_paise FROM public.payment_allocations WHERE status = 'active' GROUP BY payment_id) AS a ON a.payment_id = p.id WHERE p.stay_id = '22600000-0000-0000-0000-000000000001' AND p.status = 'posted')
      )::bigint::text
  ),
  '3050000=3050000',
  'Conservation Check #4 (Stay-Level Rent bigint): 3,050,000 = 2,537,097 + 512,903 after recalculation & truncation'
);

-- Billing-period guards & deferred audit completeness checks (113..116)
RESET ROLE;
SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      INSERT INTO public.rent_billing_periods (
        property_id, agreement_id, stay_id, tenant_id, billing_cycle,
        period_start, period_end_exclusive, due_date, occupied_days, denominator_days,
        calculated_amount_paise, term_slices, status, created_by
      )
      VALUES (
        'bb600000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid,
        '22600000-0000-0000-0000-000000000001',
        '11600000-0000-0000-0000-000000000001',
        'monthly', DATE '2026-06-01', DATE '2026-07-01', DATE '2026-06-05',
        30, 30, 1200000, '[]'::jsonb, 'calculated', 'aa600000-0000-0000-0000-000000000001'
      );
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited rent_billing_periods INSERT even as postgres'
);

SELECT throws_ok(
  $$
    DO $t$
    BEGIN
      UPDATE public.rent_billing_periods
      SET status = 'superseded'
      WHERE id = pg_catalog.current_setting('binro_test.p6_jan', true)::uuid;
      EXECUTE 'SET CONSTRAINTS ALL IMMEDIATE';
    END $t$
  $$,
  '23514', NULL, 'Deferred trigger rejects unaudited rent_billing_periods UPDATE even as postgres'
);

SELECT throws_ok(
  $$DELETE FROM public.rent_billing_periods WHERE id = pg_catalog.current_setting('binro_test.p6_jan', true)::uuid$$,
  '42501', NULL, 'DELETE on public.rent_billing_periods is rejected even as postgres'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT throws_ok(
  $$UPDATE public.rent_billing_periods SET status = 'superseded' WHERE id = pg_catalog.current_setting('binro_test.p6_jan', true)::uuid$$,
  '42501', NULL, 'Owner A6 cannot directly UPDATE rent_billing_periods'
);

-- ----------------------------------------------------------------------------
-- 7. Security Deposit Lifecycle, Idempotency & Conservation Equation 5 (117..142)
-- ----------------------------------------------------------------------------

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dep2 uuid;
    BEGIN
      v_dep2 := public.create_security_deposit('22600000-0000-0000-0000-000000000002', 2000000, 'Initial deposit header');
      PERFORM pg_catalog.set_config('binro_test.p6_dep2', v_dep2::text, true);
    END $t$
  $$,
  'Owner A6 creates security deposit D2 on Stay 2'
);

SELECT throws_ok(
  $$SELECT public.create_security_deposit('22600000-0000-0000-0000-000000000002', 2000000)$$,
  '23505', NULL, 'Second create_security_deposit for same stay rejected (23505)'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dt1 uuid;
    BEGIN
      v_dt1 := public.record_security_deposit_receipt(
        pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid,
        DATE '2026-01-01',
        1500000,
        'cash',
        NULL,
        'First installment',
        'idem-dep-001'
      );
      PERFORM pg_catalog.set_config('binro_test.p6_dt1', v_dt1::text, true);
    END $t$
  $$,
  'Owner A6 records deposit receipt DT1 (1,500,000) with idempotency_key'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dt1_replay uuid;
    BEGIN
      v_dt1_replay := public.record_security_deposit_receipt(
        pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid,
        DATE '2026-01-01',
        1500000,
        ' cash ',
        NULL,
        'First installment',
        '  idem-dep-001  '
      );
      PERFORM pg_catalog.set_config('binro_test.p6_dt1_replay', v_dt1_replay::text, true);
    END $t$
  $$,
  'Exact idempotent replay on record_security_deposit_receipt succeeds'
);

SELECT is(
  (
    SELECT
      (pg_catalog.current_setting('binro_test.p6_dt1_replay', true)::uuid = pg_catalog.current_setting('binro_test.p6_dt1', true)::uuid)::text
      || '|' || (SELECT count(*)::text FROM public.security_deposit_transactions WHERE deposit_id = pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid)
      || '|' || (SELECT count(*)::text FROM public.financial_audit_logs WHERE entity_type = 'security_deposit_transaction' AND entity_id = pg_catalog.current_setting('binro_test.p6_dt1', true)::uuid)
  ),
  'true|1|1',
  'Exact replay on record_security_deposit_receipt returns same DT1 UUID with zero duplicate rows/audits'
);

SELECT throws_ok(
  $$SELECT public.record_security_deposit_receipt(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-01', 1600000, 'cash', NULL, 'First installment', 'idem-dep-001')$$,
  '23514', NULL, 'Reusing deposit idempotency_key with mismatched amount_paise rejected'
);

SELECT throws_ok(
  $$SELECT public.record_security_deposit_receipt(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-01', 10000, 'cash', NULL, NULL, '   ')$$,
  '23514', NULL, 'Blank idempotency_key on record_security_deposit_receipt rejected'
);

RESET ROLE;
SELECT throws_ok(
  $$UPDATE public.security_deposit_transactions SET idempotency_key = 'tampered' WHERE id = pg_catalog.current_setting('binro_test.p6_dt1', true)::uuid$$,
  '23514', NULL, 'Idempotency metadata on security_deposit_transactions is immutable on UPDATE'
);
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dt2 uuid;
    BEGIN
      v_dt2 := public.record_security_deposit_receipt(
        pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid,
        DATE '2026-01-03',
        500000,
        'bank_transfer',
        'UTR-DEP-602',
        'Balance installment',
        NULL
      );
      PERFORM pg_catalog.set_config('binro_test.p6_dt2', v_dt2::text, true);
    END $t$
  $$,
  'Second receipt DT2 (500,000) recorded with NULL idempotency_key'
);

SELECT throws_ok(
  $$SELECT public.record_security_deposit_deduction(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-20', 2000001, 'Excessive claim')$$,
  '23514', NULL, 'Deduction exceeding held balance (2,000,000) rejected'
);

SELECT throws_ok(
  $$SELECT public.record_security_deposit_deduction(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-20', 10000, '   ')$$,
  '23514', NULL, 'Deduction with blank reason rejected'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dt3 uuid;
    BEGIN
      v_dt3 := public.record_security_deposit_deduction(
        pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid,
        DATE '2026-01-20',
        400000,
        'Painting repair'
      );
      PERFORM pg_catalog.set_config('binro_test.p6_dt3', v_dt3::text, true);
    END $t$
  $$,
  'Valid deduction DT3 (400,000) recorded (held balance = 1,600,000)'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dt4 uuid;
    BEGIN
      v_dt4 := public.record_security_deposit_refund(
        pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid,
        DATE '2026-01-21',
        300000,
        'upi',
        'UPI-REF-DEP4',
        'Partial refund'
      );
      PERFORM pg_catalog.set_config('binro_test.p6_dt4', v_dt4::text, true);
    END $t$
  $$,
  'Partial refund DT4 (300,000) recorded (held balance = 1,300,000)'
);

SELECT throws_ok(
  $$SELECT public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.p6_dt1', true)::uuid, 'Cannot reverse major receipt')$$,
  '23514', NULL, 'Reversing DT1 (1,500,000) rejected because held balance would become negative (-200,000)'
);

SELECT lives_ok(
  $$
    DO $t$
    BEGIN
      PERFORM public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.p6_dt2', true)::uuid, 'Second receipt cheque bounced');
      PERFORM public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.p6_dt4', true)::uuid, 'Partial refund re-issued as final settlement');
    END $t$
  $$,
  'Reversing DT2 (500k receipt) and DT4 (300k refund) restores held balance cleanly'
);

SELECT is(
  (
    SELECT
      COALESCE(sum(amount_paise) FILTER (WHERE transaction_type = 'receipt' AND status = 'posted'), 0)::bigint::text
      || '-' || COALESCE(sum(amount_paise) FILTER (WHERE transaction_type = 'deduction' AND status = 'posted'), 0)::bigint::text
      || '-' || COALESCE(sum(amount_paise) FILTER (WHERE transaction_type = 'refund' AND status = 'posted'), 0)::bigint::text
      || '=' || COALESCE(sum(CASE WHEN transaction_type = 'receipt' THEN amount_paise ELSE -amount_paise END) FILTER (WHERE status = 'posted'), 0)::bigint::text
    FROM public.security_deposit_transactions
    WHERE deposit_id = pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid
  ),
  '1500000-400000-0=1100000',
  'Conservation Check #5 (Security Deposit bigint): 1,500,000 - 400,000 - 0 = 1,100,000'
);

SELECT throws_ok(
  $$SELECT public.settle_security_deposit(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, 'Premature settle')$$,
  '23514', NULL, 'settle_security_deposit rejected while held balance is non-zero (1,100,000)'
);

SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dt5 uuid;
    BEGIN
      v_dt5 := public.record_security_deposit_refund(
        pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid,
        DATE '2026-01-25',
        1100000,
        'upi',
        'UPI-FINAL-DEP5',
        'Final refund'
      );
      PERFORM pg_catalog.set_config('binro_test.p6_dt5', v_dt5::text, true);

      -- Close Stay 2 before final settlement to verify post-checkout deposit settlement
      UPDATE public.tenant_stays
      SET status = 'vacated',
          check_out_date = DATE '2026-01-25'
      WHERE id = '22600000-0000-0000-0000-000000000002';

      PERFORM public.settle_security_deposit(
        pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid,
        pg_catalog.repeat('S', 750)
      );
    END $t$
  $$,
  'Final refund + post-checkout settle_security_deposit with 750-char notes commits cleanly'
);

SELECT is(
  (
    SELECT
      sd.status
      || '|' || pg_catalog.char_length(sd.settlement_notes)::text
      || '|' || pg_catalog.char_length(fal.after_data ->> 'settlement_notes')::text
      || '|' || pg_catalog.char_length(fal.reason)::text
      || '|' || COALESCE((SELECT sum(CASE WHEN transaction_type = 'receipt' THEN amount_paise ELSE -amount_paise END) FROM public.security_deposit_transactions WHERE deposit_id = sd.id AND status = 'posted'), 0)::bigint::text
    FROM public.security_deposits AS sd
    JOIN public.financial_audit_logs AS fal
      ON fal.entity_type = 'security_deposit'
     AND fal.entity_id = sd.id
     AND fal.action = 'deposit_settled'
    WHERE sd.id = pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid
  ),
  'settled|750|750|500|0',
  'Settled deposit preserves 750-char notes in table & after_data, bounds audit reason to 500 chars, and holds 0::bigint balance'
);

-- Terminal settled-deposit rejection checks (136..140)
SELECT throws_ok($$SELECT public.record_security_deposit_receipt(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-26', 1000, 'cash')$$, '23514', NULL, 'Settled deposit rejects new receipt');
SELECT throws_ok($$SELECT public.record_security_deposit_deduction(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-26', 1000, 'Late')$$, '23514', NULL, 'Settled deposit rejects new deduction');
SELECT throws_ok($$SELECT public.record_security_deposit_refund(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-26', 1000, 'cash')$$, '23514', NULL, 'Settled deposit rejects new refund');
SELECT throws_ok($$SELECT public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.p6_dt5', true)::uuid, 'Post-settle reverse')$$, '23514', NULL, 'Settled deposit rejects transaction reversal');
SELECT throws_ok($$SELECT public.settle_security_deposit(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, 'Re-settle')$$, '23514', NULL, 'Settled deposit rejects re-settlement');

-- Deposit never auto-transfers on bed transfer
SELECT lives_ok(
  $$
    DO $t$
    DECLARE
      v_dep6 uuid;
      v_new_stay6 uuid;
    BEGIN
      v_dep6 := public.create_security_deposit('22600000-0000-0000-0000-000000000006', 1000000, 'Transfer isolation check');
      v_new_stay6 := public.transfer_tenant_bed('22600000-0000-0000-0000-000000000006', 'ff600000-0000-0000-0000-000000000002', DATE '2026-02-01');
      PERFORM pg_catalog.set_config('binro_test.p6_stay6_new', v_new_stay6::text, true);
    END $t$
  $$,
  'Bed transfer of stay with open security deposit completes cleanly'
);

SELECT is(
  (
    SELECT
      (SELECT count(*)::text FROM public.security_deposits WHERE stay_id = pg_catalog.current_setting('binro_test.p6_stay6_new', true)::uuid)
      || '|' || (SELECT status FROM public.tenant_stays WHERE id = '22600000-0000-0000-0000-000000000006')
  ),
  '0|transferred',
  'Bed transfer never automatically clones or transfers security deposits to replacement stay'
);

-- ----------------------------------------------------------------------------
-- 8. Active Warden Verified Strictly Read-Only on Live Financial Data (143..155)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa600000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is(
  (
    SELECT
      ((SELECT count(*) FROM public.payments WHERE property_id = 'bb600000-0000-0000-0000-000000000001') > 0)::text
      || '|' || ((SELECT count(*) FROM public.payment_allocations WHERE property_id = 'bb600000-0000-0000-0000-000000000001') > 0)::text
      || '|' || ((SELECT count(*) FROM public.security_deposits WHERE property_id = 'bb600000-0000-0000-0000-000000000001') > 0)::text
      || '|' || ((SELECT count(*) FROM public.security_deposit_transactions WHERE property_id = 'bb600000-0000-0000-0000-000000000001') > 0)::text
      || '|' || ((SELECT count(*) FROM public.rent_billing_periods WHERE property_id = 'bb600000-0000-0000-0000-000000000001') > 0)::text
      || '|' || (SELECT count(*)::text FROM public.financial_audit_logs WHERE property_id = 'bb600000-0000-0000-0000-000000000001')
  ),
  'true|true|true|true|true|0',
  'Active Warden A6 reads live operational financial tables while reading 0 financial_audit_logs'
);

SELECT throws_ok($$SELECT public.record_rent_payment('22600000-0000-0000-0000-000000000001', DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Active Warden A6 denied record_rent_payment');
SELECT throws_ok($$SELECT public.allocate_payment_to_period(pg_catalog.current_setting('binro_test.p6_p1', true)::uuid, pg_catalog.current_setting('binro_test.p6_feb', true)::uuid, 1000)$$, '42501', NULL, 'Active Warden A6 denied allocate_payment_to_period');
SELECT throws_ok($$SELECT public.reverse_payment_allocation(pg_catalog.current_setting('binro_test.p6_a_p1_mar', true)::uuid, 'x')$$, '42501', NULL, 'Active Warden A6 denied reverse_payment_allocation');
SELECT throws_ok($$SELECT public.reverse_rent_payment(pg_catalog.current_setting('binro_test.p6_p1', true)::uuid, 'x')$$, '42501', NULL, 'Active Warden A6 denied reverse_rent_payment');
SELECT throws_ok($$SELECT public.record_replacement_payment(pg_catalog.current_setting('binro_test.p6_p2', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Active Warden A6 denied record_replacement_payment');
SELECT throws_ok($$SELECT public.generate_rent_billing_periods(pg_catalog.current_setting('binro_test.p6_ag1', true)::uuid, DATE '2026-05-01')$$, '42501', NULL, 'Active Warden A6 denied generate_rent_billing_periods');
SELECT throws_ok($$SELECT public.create_security_deposit('22600000-0000-0000-0000-000000000001', 100000)$$, '42501', NULL, 'Active Warden A6 denied create_security_deposit');
SELECT throws_ok($$SELECT public.record_security_deposit_receipt(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Active Warden A6 denied record_security_deposit_receipt');
SELECT throws_ok($$SELECT public.record_security_deposit_deduction(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-10', 10000, 'Damage')$$, '42501', NULL, 'Active Warden A6 denied record_security_deposit_deduction');
SELECT throws_ok($$SELECT public.record_security_deposit_refund(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, DATE '2026-01-10', 10000, 'cash')$$, '42501', NULL, 'Active Warden A6 denied record_security_deposit_refund');
SELECT throws_ok($$SELECT public.reverse_security_deposit_transaction(pg_catalog.current_setting('binro_test.p6_dt1', true)::uuid, 'x')$$, '42501', NULL, 'Active Warden A6 denied reverse_security_deposit_transaction');
SELECT throws_ok($$SELECT public.settle_security_deposit(pg_catalog.current_setting('binro_test.p6_dep2', true)::uuid, 'settled')$$, '42501', NULL, 'Active Warden A6 denied settle_security_deposit');

SELECT * FROM finish();
ROLLBACK;

-- ============================================================================
-- 9. Manual Two-Session Real Concurrency Verification Runbook (psql)
-- ============================================================================
-- Single-session pgTAP runs in one transaction and does not prove real lock
-- contention between concurrent connections. After Stage 05B is applied
-- locally, execute Scenarios 1 through 7b across two concurrent psql sessions
-- (Session 1 = S1, Session 2 = S2) authenticated as the active property owner
-- (untested at runtime prior to local migration application):
--
--   SET ROLE authenticated;
--   SELECT set_config('request.jwt.claims', json_build_object('sub', '<OWNER_UUID>', 'role', 'authenticated')::text, false);
--
-- Scenario 1 — Simultaneous identical & mismatched idempotency retries
--   S1: BEGIN; SELECT public.record_rent_payment('<STAY_ID>', '2026-02-05', 100000, 'cash', NULL, NULL, NULL, 'race-idem-1');
--   S2: SELECT public.record_rent_payment('<STAY_ID>', '2026-02-05', 100000, 'cash', NULL, NULL, NULL, 'race-idem-1');
--       -- S2 blocks at Step 2 advisory lock without holding Tier 1..12 locks.
--   S1: COMMIT;
--       -- Expected: S2 returns exact S1 payment UUID (0 duplicate rows/audits).
--   S2 (mismatch): SELECT public.record_rent_payment('<STAY_ID>', '2026-02-05', 100001, 'cash', NULL, NULL, NULL, 'race-idem-1');
--       -- Expected: SQLSTATE 23514 at Step 6 before touching Tier 7+.
--
-- Scenario 2 — Concurrent idempotent replay vs property archival
--   S1: BEGIN; UPDATE public.properties SET status = 'archived' WHERE id = '<PROP_ID>';
--   S2: SELECT public.record_rent_payment('<STAY_ID>', '2026-02-05', 100000, 'cash', NULL, NULL, NULL, 'race-idem-1');
--       -- S2 passes Step 1, acquires Step 2 advisory lock, blocks at Step 3 (properties FOR SHARE).
--   S1: COMMIT;
--       -- Expected: S2 wakes, fails Step 4 active-owner recheck with 42501 (no replay returned).
--   (Rollback/reactivate property before Scenario 3.)
--
-- Scenario 3 — Concurrent over-allocation race on same billing period (Tier 10)
--   Given period <BP_ID> calculated=100000 and unallocated payments <P1>, <P2> >= 80000:
--   S1: BEGIN; SELECT public.allocate_payment_to_period('<P1>', '<BP_ID>', 80000);
--   S2: SELECT public.allocate_payment_to_period('<P2>', '<BP_ID>', 80000);
--       -- S2 blocks on <BP_ID> FOR UPDATE.
--   S1: COMMIT;
--       -- Expected: S2 wakes and raises 23514 (80000 + 80000 > 100000).
--
-- Scenario 4 — Concurrent allocate vs reverse_rent_payment (Tier 10 -> 11 vs 11 -> 12)
--   S1: BEGIN; SELECT public.allocate_payment_to_period('<P2>', '<BP_ID>', 50000);
--   S2: SELECT public.reverse_rent_payment('<P2>', 'Race reverse');
--       -- S2 blocks on <P2> FOR UPDATE.
--   S1: COMMIT;
--       -- Expected: S2 raises 23514 (active allocation exists), zero deadlock.
--   (Repeat in reverse order S1=reverse_rent_payment, S2=allocate_payment_to_period:
--    S2 wakes after S1 COMMIT and raises 23514 because P2 is reversed.)
--
-- Scenario 5 — Concurrent record_replacement_payment([B2, B1]) vs generate_rent_billing_periods
--   S1: BEGIN; SELECT public.generate_rent_billing_periods('<AG_ID>', '2026-04-01');
--   S2: SELECT public.record_replacement_payment('<P_REV>', '2026-02-12', 200000, 'cash', NULL, NULL,
--         jsonb_build_array(jsonb_build_object('billing_period_id','<B2>','amount_paise',100000),
--                           jsonb_build_object('billing_period_id','<B1>','amount_paise',100000)));
--       -- Both sort Tier 10 ORDER BY id ASC and acquire Tier 10 before Tier 11 -> ZERO deadlock.
--   S1: COMMIT;
--
-- Scenario 6 — Concurrent duplicate record_replacement_payment (23505)
--   S1: BEGIN; SELECT public.record_replacement_payment('<P_REV>', '2026-02-12', 200000, 'cash');
--   S2: SELECT public.record_replacement_payment('<P_REV>', '2026-02-12', 200000, 'cash');
--       -- S2 blocks on <P_REV> FOR UPDATE.
--   S1: COMMIT;
--       -- Expected: S2 fails payments_supersedes_uidx with SQLSTATE 23505.
--
-- Scenario 7 — Concurrent deposit refund vs deduction (Tier 11 FOR UPDATE)
--   Given open deposit <DEP_ID> on active property <PROP_ID> with held_balance = 100000:
--   S1: BEGIN; SELECT public.record_security_deposit_refund('<DEP_ID>', '2026-02-15', 100000, 'cash');
--   S2: SELECT public.record_security_deposit_deduction('<DEP_ID>', '2026-02-15', 10000, 'Damage');
--       -- S2 blocks on <DEP_ID> FOR UPDATE.
--   S1: COMMIT;
--       -- Expected: S2 wakes and raises 23514 (held balance = 0 < 10000).
--
-- Scenario 7b — Concurrent deposit settlement races (Tier 11 FOR UPDATE)
--   Fixture assumptions (extend from Scenario 7's <DEP_ID>):
--     - Create/use an open deposit <DEP_OPEN_ID> on an active stay under <PROP_ID>
--       with held_balance = 100000 (e.g., via create_security_deposit +
--       record_security_deposit_receipt(..., 100000, 'cash')).
--     - Create/use a zero-balance open deposit <DEP_ZERO_ID> on an active stay under
--       <PROP_ID> with held_balance = 0 (e.g., via create_security_deposit with no
--       receipts, or after refunding/deducting held_balance down to 0).
--
--   Race A: Deposit refund versus settlement
--     S1: BEGIN; SELECT public.record_security_deposit_refund('<DEP_OPEN_ID>', '2026-02-15', 50000, 'cash', NULL, 'Partial refund');
--         -- S1 acquires Tier 1 (properties FOR SHARE), Tier 7 (tenant_stays FOR SHARE),
--         -- and Tier 11 (security_deposits FOR UPDATE on <DEP_OPEN_ID>), leaving held_balance = 50000.
--     S2: SELECT public.settle_security_deposit('<DEP_OPEN_ID>', 'Concurrent settlement attempt');
--         -- S2 acquires Tier 1 & Tier 7 FOR SHARE, then blocks on Tier 11
--         -- (security_deposits FOR UPDATE on <DEP_OPEN_ID>) held by S1.
--     S1: COMMIT;
--         -- Expected: S2 wakes, re-reads <DEP_OPEN_ID> (status='open') and recomputes
--         -- held_balance = 50000 <> 0, and fails with SQLSTATE 23514
--         -- ("Security deposit cannot be settled with non-zero held balance (50000 paise)").
--
--   Race B: Deposit receipt versus settlement
--     S1: BEGIN; SELECT public.settle_security_deposit('<DEP_ZERO_ID>', 'Final zero-balance settle');
--         -- S1 acquires Tier 1 & Tier 7 FOR SHARE, Tier 11 (security_deposits FOR UPDATE
--         -- on <DEP_ZERO_ID>), Tier 12 FOR SHARE, and updates status = 'settled'.
--     S2: SELECT public.record_security_deposit_receipt('<DEP_ZERO_ID>', '2026-02-16', 10000, 'cash', NULL, 'Late installment', 'race-dep-receipt-1');
--         -- S2 completes Steps 1..6 (if no prior idempotent record exists for 'race-dep-receipt-1'),
--         -- acquires Tier 7 FOR SHARE, and blocks on Tier 11 (security_deposits FOR UPDATE
--         -- on <DEP_ZERO_ID>) held by S1.
--     S1: COMMIT;
--         -- Expected: S2 wakes, re-reads <DEP_ZERO_ID> (now status = 'settled'), and fails
--         -- with SQLSTATE 23514 ("Cannot record deposit receipt on a settled security deposit");
--         -- zero receipt transactions or audit logs are inserted.
-- ============================================================================
