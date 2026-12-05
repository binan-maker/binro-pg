-- ============================================================================
-- BinRo PG — Stage 04 pgTAP Tests: Rent Agreements Schema, Constraints & Math
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(55);

-- ----------------------------------------------------------------------------
-- 1. Tables & Columns (Zero Stage 05 Payment/Deposit/GST Columns)
-- ----------------------------------------------------------------------------

SELECT has_table('public', 'rent_agreements', 'public.rent_agreements table exists');
SELECT has_table('public', 'rent_agreement_terms', 'public.rent_agreement_terms table exists');
SELECT has_table('public', 'rent_billing_periods', 'public.rent_billing_periods table exists');

SELECT columns_are(
  'public',
  'rent_agreements',
  ARRAY[
    'id', 'property_id', 'tenant_id', 'stay_id', 'agreement_number',
    'billing_cycle', 'start_date', 'end_date', 'due_day', 'status',
    'notes', 'created_by', 'updated_by', 'created_at', 'updated_at'
  ],
  'public.rent_agreements has expected Stage 04 columns without payment/deposit/GST columns'
);

SELECT columns_are(
  'public',
  'rent_agreement_terms',
  ARRAY[
    'id', 'property_id', 'agreement_id', 'effective_from',
    'rent_amount_paise', 'notes', 'created_by', 'created_at'
  ],
  'public.rent_agreement_terms has expected Stage 04 columns'
);

SELECT columns_are(
  'public',
  'rent_billing_periods',
  ARRAY[
    'id', 'property_id', 'agreement_id', 'stay_id', 'tenant_id',
    'billing_cycle', 'period_start', 'period_end_exclusive', 'due_date',
    'occupied_days', 'denominator_days', 'calculated_amount_paise',
    'term_slices', 'status', 'created_by', 'created_at'
  ],
  'public.rent_billing_periods has expected Stage 04 columns without paid_amount/payment_status'
);

SELECT col_is_pk('public', 'rent_agreements', 'id', 'rent_agreements.id is primary key');
SELECT col_is_pk('public', 'rent_agreement_terms', 'id', 'rent_agreement_terms.id is primary key');
SELECT col_is_pk('public', 'rent_billing_periods', 'id', 'rent_billing_periods.id is primary key');

-- ----------------------------------------------------------------------------
-- 2. Unique Constraints, Composite Foreign Keys & Indexes
-- ----------------------------------------------------------------------------

SELECT col_is_unique(
  'public', 'rent_agreements', ARRAY['id', 'property_id'],
  'rent_agreements exposes composite unique (id, property_id)'
);
SELECT col_is_unique(
  'public', 'rent_agreement_terms', ARRAY['agreement_id', 'effective_from'],
  'rent_agreement_terms forbids duplicate effective_from per agreement'
);

SELECT fk_ok(
  'public', 'rent_agreements', ARRAY['stay_id', 'tenant_id', 'property_id'],
  'public', 'tenant_stays', ARRAY['id', 'tenant_id', 'property_id'],
  'rent_agreements enforces same-stay same-tenant same-property composite FK'
);
SELECT fk_ok(
  'public', 'rent_agreement_terms', ARRAY['agreement_id', 'property_id'],
  'public', 'rent_agreements', ARRAY['id', 'property_id'],
  'rent_agreement_terms enforces same-property composite FK to rent_agreements'
);
SELECT fk_ok(
  'public', 'rent_billing_periods', ARRAY['agreement_id', 'property_id'],
  'public', 'rent_agreements', ARRAY['id', 'property_id'],
  'rent_billing_periods enforces same-property composite FK to rent_agreements'
);
SELECT fk_ok(
  'public', 'rent_billing_periods', ARRAY['stay_id', 'tenant_id', 'property_id'],
  'public', 'tenant_stays', ARRAY['id', 'tenant_id', 'property_id'],
  'rent_billing_periods enforces same-stay same-tenant same-property composite FK'
);

SELECT has_index('public', 'rent_agreements', 'rent_agreements_property_number_uidx', 'rent_agreements_property_number_uidx exists');
SELECT has_index('public', 'rent_agreements', 'rent_agreements_one_active_per_stay_uidx', 'rent_agreements_one_active_per_stay_uidx exists');
SELECT has_index('public', 'rent_agreements', 'rent_agreements_one_active_per_tenant_uidx', 'rent_agreements_one_active_per_tenant_uidx exists');
SELECT has_index('public', 'rent_billing_periods', 'rent_billing_periods_active_period_uidx', 'rent_billing_periods_active_period_uidx exists');

-- ----------------------------------------------------------------------------
-- 3. Triggers Exist
-- ----------------------------------------------------------------------------

SELECT has_trigger('public', 'rent_agreements', 'set_rent_agreements_updated_at', 'set_rent_agreements_updated_at exists');
SELECT has_trigger('public', 'rent_agreements', 'guard_rent_agreement_write_trg', 'guard_rent_agreement_write_trg exists');
SELECT has_trigger('public', 'rent_agreement_terms', 'guard_rent_agreement_term_write_trg', 'guard_rent_agreement_term_write_trg exists');
SELECT has_trigger('public', 'tenant_stays', 'sync_rent_agreement_on_stay_close_trg', 'sync_rent_agreement_on_stay_close_trg exists on tenant_stays');

-- ----------------------------------------------------------------------------
-- 4. Pure Calendar & ROUND_HALF_UP Math Helpers
-- ----------------------------------------------------------------------------

SELECT is(app_private.days_in_month(2025, 2), 28, 'Non-leap Feb 2025 has 28 days');
SELECT is(app_private.days_in_month(2024, 2), 29, 'Leap Feb 2024 has 29 days');
SELECT is(app_private.days_in_month(2026, 4), 30, 'April 2026 has 30 days');
SELECT is(app_private.days_in_month(2026, 12), 31, 'December 2026 has 31 days');

SELECT is(app_private.round_half_up_paise(1::bigint, 2::bigint), 1::bigint, '0.5 rounds UP to 1');
SELECT is(app_private.round_half_up_paise(5::bigint, 2::bigint), 3::bigint, '2.5 rounds UP to 3');
SELECT is(app_private.round_half_up_paise(4::bigint, 3::bigint), 1::bigint, '1.33 rounds DOWN to 1');
SELECT is(app_private.round_half_up_paise(5::bigint, 3::bigint), 2::bigint, '1.67 rounds UP to 2');

SELECT is(
  app_private.compute_monthly_due_date(2026, 1, 5, DATE '2026-01-15', DATE '2026-01-15'),
  DATE '2026-01-15',
  'First partial month due date is agreement start date'
);
SELECT is(
  app_private.compute_monthly_due_date(2024, 2, 31, DATE '2024-02-01', DATE '2024-01-15'),
  DATE '2024-02-29',
  'Due day 31 clamps to Feb 29 in leap year'
);
SELECT is(
  app_private.compute_monthly_due_date(2025, 2, 31, DATE '2025-02-01', DATE '2025-01-15'),
  DATE '2025-02-28',
  'Due day 31 clamps to Feb 28 in non-leap year'
);

-- ----------------------------------------------------------------------------
-- 5. Deterministic Rent Period Calculations (Exact Parity With TS Engine)
-- ----------------------------------------------------------------------------

-- Full calendar month
SELECT is(
  (
    SELECT occupied_days || '|' || denominator_days || '|' || due_date::text || '|' || calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-01-01', NULL, 5, DATE '2026-01-01', DATE '2026-02-01',
      '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":1200000}]'::jsonb
    )
  ),
  '31|31|2026-01-05|1200000',
  'Full calendar month charges full 1,200,000 paise on configured due_day'
);

-- First partial month check-in (17/31 * 1,200,000 = 658,064.516 -> 658,065 paise)
SELECT is(
  (
    SELECT occupied_days || '|' || denominator_days || '|' || due_date::text || '|' || calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-01-15', NULL, 5, DATE '2026-01-15', DATE '2026-02-01',
      '[{"id":"t1","effective_from":"2026-01-15","rent_amount_paise":1200000}]'::jsonb
    )
  ),
  '17|31|2026-01-15|658065',
  'First partial month check-in prorates 17/31 and sets due_date to check-in date'
);

-- Final partial month checkout (Feb 1..11 exclusive = 10/28 * 1,200,000 = 428,571 paise)
SELECT is(
  (
    SELECT occupied_days || '|' || denominator_days || '|' || due_date::text || '|' || calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-01-01', DATE '2026-02-11', 5, DATE '2026-02-01', DATE '2026-03-01',
      '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":1200000}]'::jsonb
    )
  ),
  '10|28|2026-02-05|428571',
  'Final partial month uses exclusive checkout date (10/28 = 428,571 paise)'
);

-- Mid-month check-in and mid-month checkout inside April (10/30 * 1,500,000 = 500,000 paise)
SELECT is(
  (
    SELECT occupied_days || '|' || denominator_days || '|' || due_date::text || '|' || calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-04-10', DATE '2026-04-20', 5, DATE '2026-04-10', DATE '2026-04-20',
      '[{"id":"t1","effective_from":"2026-04-10","rent_amount_paise":1500000}]'::jsonb
    )
  ),
  '10|30|2026-04-10|500000',
  'Mid-month check-in and checkout inside same month prorates 10/30 cleanly'
);

-- Same-day check-in and check-out = 0 days and 0 paise
SELECT is(
  (
    SELECT occupied_days || '|' || calculated_amount_paise || '|' || pg_catalog.jsonb_array_length(term_slices)
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-05-12', DATE '2026-05-12', 1, DATE '2026-05-12', DATE '2026-06-01',
      '[{"id":"t1","effective_from":"2026-05-12","rent_amount_paise":1000000}]'::jsonb
    )
  ),
  '0|0|0',
  'Same-day check-in and check-out yields 0 chargeable days and 0 paise'
);

-- Leap Feb partial (15/29 * 1,400,000 = 724,137.931 -> 724,138 paise)
SELECT is(
  (
    SELECT occupied_days || '|' || denominator_days || '|' || calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2024-02-15', NULL, 31, DATE '2024-02-15', DATE '2024-03-01',
      '[{"id":"t1","effective_from":"2024-02-15","rent_amount_paise":1400000}]'::jsonb
    )
  ),
  '15|29|724138',
  'Leap February 2024 uses 29-day denominator'
);

-- Mid-period rent change without intermediate slice rounding
-- (15 * 1,000,001 + 15 * 1,000,001) / 30 = 1,000,001 (NOT 500,001 + 500,001 = 1,000,002)
SELECT is(
  (
    SELECT occupied_days || '|' || pg_catalog.jsonb_array_length(term_slices) || '|' || calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-04-01', NULL, 1, DATE '2026-04-01', DATE '2026-05-01',
      '[
        {"id":"t1","effective_from":"2026-04-01","rent_amount_paise":1000001},
        {"id":"t2","effective_from":"2026-04-16","rent_amount_paise":1000001}
      ]'::jsonb
    )
  ),
  '30|2|1000001',
  'Mid-period slices sum exact numerators before single ROUND_HALF_UP at period level'
);

-- Realistic rent hike mid-month (unsorted JSON input): 15d @ 1,000,000 + 15d @ 1,250,000 -> 1,125,000
SELECT is(
  (
    SELECT calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-04-01', NULL, 5, DATE '2026-04-01', DATE '2026-05-01',
      '[
        {"id":"t2","effective_from":"2026-04-16","rent_amount_paise":1250000},
        {"id":"t1","effective_from":"2026-04-01","rent_amount_paise":1000000}
      ]'::jsonb
    )
  ),
  1125000::bigint,
  'Mid-month rent hike computes exact weighted average across slices'
);

-- Exact .5 tie-break ROUND_HALF_UP (15/30 * 1,000,001 = 500,000.5 -> 500,001)
SELECT is(
  (
    SELECT calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'monthly', DATE '2026-04-01', DATE '2026-04-16', 1, DATE '2026-04-01', DATE '2026-05-01',
      '[{"id":"t1","effective_from":"2026-04-01","rent_amount_paise":1000001}]'::jsonb
    )
  ),
  500001::bigint,
  'Exact .5 paise tie breaks ROUND_HALF_UP'
);

-- Daily billing period
SELECT is(
  (
    SELECT occupied_days || '|' || denominator_days || '|' || due_date::text || '|' || calculated_amount_paise
    FROM public.calculate_rent_period_preview(
      'daily', DATE '2026-03-10', NULL, 1, DATE '2026-03-12', DATE '2026-03-13',
      '[
        {"id":"d1","effective_from":"2026-03-10","rent_amount_paise":45000},
        {"id":"d2","effective_from":"2026-03-12","rent_amount_paise":55000}
      ]'::jsonb
    )
  ),
  '1|1|2026-03-12|55000',
  'Daily billing period applies active term rate with denominator 1 and start due date'
);

-- Invalid inputs rejected cleanly with check_violation (23514)
SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-01-01', NULL, 1, DATE '2026-01-01', DATE '2026-02-01', '[]'::jsonb)$$,
  '23514',
  NULL,
  'Empty terms JSON rejects calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-01-01', NULL, 1, DATE '2026-01-01', DATE '2026-02-01', '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":1000000},{"id":"t2","effective_from":"2026-01-01","rent_amount_paise":1200000}]'::jsonb)$$,
  '23514',
  NULL,
  'Duplicate effective_from terms reject ambiguous calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-01-01', NULL, 1, DATE '2026-01-01', DATE '2026-02-01', '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":0}]'::jsonb)$$,
  '23514',
  NULL,
  'Zero rent_amount_paise rejects calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-01-01', NULL, 1, DATE '2026-01-01', DATE '2026-02-01', '[{"id":"t1","effective_from":"2026-01-05","rent_amount_paise":1000000}]'::jsonb)$$,
  '23514',
  NULL,
  'Uncovered agreement start_date rejects calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-01-01', NULL, 32, DATE '2026-01-01', DATE '2026-02-01', '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":1000000}]'::jsonb)$$,
  '23514',
  NULL,
  'Invalid due_day > 31 rejects calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-01-01', NULL, 1, DATE '2026-01-01', DATE '2026-03-01', '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":1000000}]'::jsonb)$$,
  '23514',
  NULL,
  'Multi-month period span rejects monthly single-period calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('weekly', DATE '2026-01-01', NULL, 1, DATE '2026-01-01', DATE '2026-02-01', '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":1000000}]'::jsonb)$$,
  '23514',
  NULL,
  'Unsupported billing_cycle rejects calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-02-01', DATE '2026-01-15', 1, DATE '2026-02-01', DATE '2026-03-01', '[{"id":"t1","effective_from":"2026-02-01","rent_amount_paise":1000000}]'::jsonb)$$,
  '23514',
  NULL,
  'Agreement end before start rejects calculation'
);

SELECT throws_ok(
  $$SELECT * FROM public.calculate_rent_period_preview('monthly', DATE '2026-01-01', NULL, 1, DATE '2026-01-15', DATE '2026-01-10', '[{"id":"t1","effective_from":"2026-01-01","rent_amount_paise":1000000}]'::jsonb)$$,
  '23514',
  NULL,
  'Period end before start rejects calculation'
);

-- Verify zero unapproved invoice/receipt/legacy-deposit tables exist from Stage 04 boundary
SELECT is(
  (
    SELECT count(*)::int
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('deposits', 'invoices', 'receipts')
  ),
  0,
  'No unapproved Stage 05+ invoice/receipt/legacy-deposit tables exist'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'calculate_rent_period_preview',
        'preview_agreement_rent_schedule',
        'create_rent_agreement',
        'generate_rent_billing_periods'
      )
  ),
  4,
  'All 4 Stage 04 public calculation and RPC functions exist'
);

SELECT * FROM finish();
ROLLBACK;
