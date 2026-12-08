-- ============================================================================
-- BinRo PG — Stage 04 pgTAP Tests: RLS, Lifecycle, Stay Close & Period Engine
-- ============================================================================
-- Runs assertions under actual PostgreSQL roles (anon, authenticated) with
-- simulated JWT claims (request.jwt.claims -> auth.uid()).
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(80);

-- ----------------------------------------------------------------------------
-- 1. RLS Enablement & Security Execution-Context Metadata
-- ----------------------------------------------------------------------------

SELECT ok(
  (SELECT c.relrowsecurity FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'rent_agreements'),
  'RLS enabled on public.rent_agreements'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'rent_agreement_terms'),
  'RLS enabled on public.rent_agreement_terms'
);
SELECT ok(
  (SELECT c.relrowsecurity FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'rent_billing_periods'),
  'RLS enabled on public.rent_billing_periods'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE (
      (n.nspname = 'app_private' AND p.proname IN ('is_active_property_owner', 'sync_rent_agreement_on_stay_close'))
      OR (n.nspname = 'public' AND p.proname = 'generate_rent_billing_periods')
    )
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
  ),
  3,
  'Stage 04 SECURITY DEFINER functions are explicitly owned by postgres'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE (
      (n.nspname = 'app_private' AND p.proname IN ('guard_rent_agreement_write', 'guard_rent_agreement_term_write'))
      OR (n.nspname = 'public' AND p.proname IN ('calculate_rent_period_preview', 'preview_agreement_rent_schedule', 'create_rent_agreement'))
    )
      AND p.prosecdef = false
  ),
  5,
  'Stage 04 guard triggers, calculators, and create_rent_agreement execute as SECURITY INVOKER'
);

-- ----------------------------------------------------------------------------
-- 2. Fixture Setup (Privileged Test Setup Before Role Switching)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa100000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919844100001', '{"full_name":"Owner A"}'::jsonb, now(), now()),
  ('aa100000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919844100002', '{"full_name":"Owner B"}'::jsonb, now(), now()),
  ('aa100000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919844100003', '{"full_name":"Warden A"}'::jsonb, now(), now()),
  ('aa100000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919844100004', '{"full_name":"Suspended Warden"}'::jsonb, now(), now()),
  ('aa100000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', '919844100005', '{"full_name":"Revoked Warden"}'::jsonb, now(), now()),
  ('aa100000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', '919844100006', '{"full_name":"Outsider"}'::jsonb, now(), now()),
  ('aa100000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', '919844100007', '{"full_name":"Invited Warden"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('bb100000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000001', 'Emerald PG A', 'Bengaluru', 'active'),
  ('bb100000-0000-0000-0000-000000000002', 'aa100000-0000-0000-0000-000000000002', 'Sapphire PG B', 'Pune', 'active'),
  ('bb100000-0000-0000-0000-000000000003', 'aa100000-0000-0000-0000-000000000001', 'Archived PG A3', 'Bengaluru', 'active');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb100000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000003', 'warden', 'active', 'aa100000-0000-0000-0000-000000000001'),
  ('bb100000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000004', 'warden', 'suspended', 'aa100000-0000-0000-0000-000000000001'),
  ('bb100000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000005', 'warden', 'revoked', 'aa100000-0000-0000-0000-000000000001'),
  ('bb100000-0000-0000-0000-000000000001', 'aa100000-0000-0000-0000-000000000007', 'warden', 'invited', 'aa100000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc100000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', 'Block A', true, 'aa100000-0000-0000-0000-000000000001'),
  ('cc100000-0000-0000-0000-000000000002', 'bb100000-0000-0000-0000-000000000002', 'Block B', true, 'aa100000-0000-0000-0000-000000000002'),
  ('cc100000-0000-0000-0000-000000000003', 'bb100000-0000-0000-0000-000000000003', 'Block Arch', true, 'aa100000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd100000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', 'cc100000-0000-0000-0000-000000000001', 'Floor 1', true, 'aa100000-0000-0000-0000-000000000001'),
  ('dd100000-0000-0000-0000-000000000002', 'bb100000-0000-0000-0000-000000000002', 'cc100000-0000-0000-0000-000000000002', 'Floor 1', true, 'aa100000-0000-0000-0000-000000000002'),
  ('dd100000-0000-0000-0000-000000000003', 'bb100000-0000-0000-0000-000000000003', 'cc100000-0000-0000-0000-000000000003', 'Floor Arch', true, 'aa100000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee100000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', 'dd100000-0000-0000-0000-000000000001', '101', true, 'aa100000-0000-0000-0000-000000000001'),
  ('ee100000-0000-0000-0000-000000000002', 'bb100000-0000-0000-0000-000000000002', 'dd100000-0000-0000-0000-000000000002', '201', true, 'aa100000-0000-0000-0000-000000000002'),
  ('ee100000-0000-0000-0000-000000000003', 'bb100000-0000-0000-0000-000000000003', 'dd100000-0000-0000-0000-000000000003', '301', true, 'aa100000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  ('ff100000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', '101-A', true, 'aa100000-0000-0000-0000-000000000001'),
  ('ff100000-0000-0000-0000-000000000002', 'bb100000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', '101-B', true, 'aa100000-0000-0000-0000-000000000001'),
  ('ff100000-0000-0000-0000-000000000003', 'bb100000-0000-0000-0000-000000000001', 'ee100000-0000-0000-0000-000000000001', '101-C', true, 'aa100000-0000-0000-0000-000000000001'),
  ('ff100000-0000-0000-0000-000000000004', 'bb100000-0000-0000-0000-000000000002', 'ee100000-0000-0000-0000-000000000002', '201-A', true, 'aa100000-0000-0000-0000-000000000002'),
  ('ff100000-0000-0000-0000-000000000005', 'bb100000-0000-0000-0000-000000000003', 'ee100000-0000-0000-0000-000000000003', '301-A', true, 'aa100000-0000-0000-0000-000000000001');

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('77100000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', 'Rohan Sharma', '9845100001', 'aa100000-0000-0000-0000-000000000001'),
  ('77100000-0000-0000-0000-000000000002', 'bb100000-0000-0000-0000-000000000001', 'Kiran Nair', '9845100002', 'aa100000-0000-0000-0000-000000000001'),
  ('77100000-0000-0000-0000-000000000003', 'bb100000-0000-0000-0000-000000000001', 'Vikram Rao', '9845100003', 'aa100000-0000-0000-0000-000000000001'),
  ('77100000-0000-0000-0000-000000000004', 'bb100000-0000-0000-0000-000000000002', 'Sneha Kulkarni', '9845100004', 'aa100000-0000-0000-0000-000000000002'),
  ('77100000-0000-0000-0000-000000000005', 'bb100000-0000-0000-0000-000000000003', 'Arch Tenant', '9845100005', 'aa100000-0000-0000-0000-000000000001');

-- Stays must start as active; historical closed stays are vacated via normal checkout UPDATE.
SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000001","role":"authenticated"}';
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('88100000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000001', 'ff100000-0000-0000-0000-000000000001', DATE '2026-01-15', 'active', 'aa100000-0000-0000-0000-000000000001'),
  ('88100000-0000-0000-0000-000000000002', 'bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000002', 'ff100000-0000-0000-0000-000000000002', DATE '2026-03-01', 'active', 'aa100000-0000-0000-0000-000000000001'),
  ('88100000-0000-0000-0000-000000000003', 'bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000003', 'ff100000-0000-0000-0000-000000000003', DATE '2026-04-10', 'active', 'aa100000-0000-0000-0000-000000000001');

-- Closed historical stay on Property A (Tenant 3: Apr 10 -> Apr 20, 2026)
UPDATE public.tenant_stays
SET
  status = 'vacated',
  check_out_date = DATE '2026-04-20',
  closed_by = 'aa100000-0000-0000-0000-000000000001'
WHERE id = '88100000-0000-0000-0000-000000000003';

-- Property B stay + agreement seeded by Owner B
SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000002","role":"authenticated"}';
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('88100000-0000-0000-0000-000000000004', 'bb100000-0000-0000-0000-000000000002', '77100000-0000-0000-0000-000000000004', 'ff100000-0000-0000-0000-000000000004', DATE '2026-02-01', 'active', 'aa100000-0000-0000-0000-000000000002');

INSERT INTO public.rent_agreements (id, property_id, tenant_id, stay_id, agreement_number, billing_cycle, start_date, due_day, status, created_by, updated_by)
VALUES ('99100000-0000-0000-0000-000000000099', 'bb100000-0000-0000-0000-000000000002', '77100000-0000-0000-0000-000000000004', '88100000-0000-0000-0000-000000000004', 'PB-AGR-01', 'monthly', DATE '2026-02-01', 5, 'draft', 'aa100000-0000-0000-0000-000000000002', 'aa100000-0000-0000-0000-000000000002');

INSERT INTO public.rent_agreement_terms (property_id, agreement_id, effective_from, rent_amount_paise, created_by)
VALUES ('bb100000-0000-0000-0000-000000000002', '99100000-0000-0000-0000-000000000099', DATE '2026-02-01', 1100000, 'aa100000-0000-0000-0000-000000000002');

SELECT lives_ok(
  $$UPDATE public.rent_agreements SET status = 'active' WHERE id = '99100000-0000-0000-0000-000000000099'$$,
  'Owner B creates Property B agreement fixture cleanly'
);

-- Seed stay on PG A3 as Owner A while property is active, close it cleanly,
-- then archive PG A3 for archived-property negative tests.
SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000001","role":"authenticated"}';
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('88100000-0000-0000-0000-000000000005', 'bb100000-0000-0000-0000-000000000003', '77100000-0000-0000-0000-000000000005', 'ff100000-0000-0000-0000-000000000005', DATE '2026-01-01', 'active', 'aa100000-0000-0000-0000-000000000001');

UPDATE public.tenant_stays
SET status = 'vacated', check_out_date = DATE '2026-01-15'
WHERE id = '88100000-0000-0000-0000-000000000005';

UPDATE public.properties
SET status = 'archived'
WHERE id = 'bb100000-0000-0000-0000-000000000003';

-- ----------------------------------------------------------------------------
-- 3. Unauthenticated Role (anon) Must Be Denied
-- ----------------------------------------------------------------------------

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

SELECT throws_ok('SELECT count(*) FROM public.rent_agreements', '42501', NULL, 'anon cannot read rent_agreements');
SELECT throws_ok('SELECT count(*) FROM public.rent_agreement_terms', '42501', NULL, 'anon cannot read rent_agreement_terms');
SELECT throws_ok('SELECT count(*) FROM public.rent_billing_periods', '42501', NULL, 'anon cannot read rent_billing_periods');
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', 'monthly', DATE '2026-01-15', 1200000)$$,
  '42501',
  NULL,
  'anon cannot execute create_rent_agreement()'
);
SELECT throws_ok(
  $$SELECT public.generate_rent_billing_periods('99100000-0000-0000-0000-000000000099', DATE '2026-03-01')$$,
  '42501',
  NULL,
  'anon cannot execute generate_rent_billing_periods()'
);

-- ----------------------------------------------------------------------------
-- 4. Owner Creates Agreements, Tests Lifecycle, Terms, Snapshots & Edge Rules
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Direct INSERT in active status must fail (must start as draft)
SELECT throws_ok(
  $$INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status)
    VALUES ('bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', 'monthly', DATE '2026-01-15', 'active')$$,
  '23514',
  NULL,
  'Cannot insert rent_agreements directly in active status'
);

-- Agreement start_date before stay check_in_date fails
SELECT throws_ok(
  $$INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status)
    VALUES ('bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', 'monthly', DATE '2026-01-10', 'draft')$$,
  '23514',
  NULL,
  'Agreement start_date cannot precede stay check_in_date'
);

-- Draft agreement without term cannot be activated
INSERT INTO public.rent_agreements (id, property_id, tenant_id, stay_id, agreement_number, billing_cycle, start_date, due_day, status)
VALUES ('99100000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', 'PA-AGR-01', 'monthly', DATE '2026-01-15', 5, 'draft');

SELECT throws_ok(
  $$UPDATE public.rent_agreements SET status = 'active' WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Draft agreement without initial rent term at start_date cannot be activated'
);

-- Draft term insertion + draft edit works before activation
INSERT INTO public.rent_agreement_terms (id, property_id, agreement_id, effective_from, rent_amount_paise)
VALUES ('99200000-0000-0000-0000-000000000001', 'bb100000-0000-0000-0000-000000000001', '99100000-0000-0000-0000-000000000001', DATE '2026-01-15', 1150000);

SELECT lives_ok(
  $$UPDATE public.rent_agreement_terms SET rent_amount_paise = 1200000 WHERE id = '99200000-0000-0000-0000-000000000001'$$,
  'Owner can correct a rent term while agreement is still draft'
);

-- Moving draft start_date past existing term fails
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET start_date = DATE '2026-01-20' WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Cannot move draft start_date after existing term effective_from'
);

-- Overlapping second draft on same stay is blocked
SELECT throws_ok(
  $$INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status)
    VALUES ('bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', 'monthly', DATE '2026-01-15', 'draft')$$,
  '23514',
  NULL,
  'Cannot create a second simultaneous draft/active agreement on the same stay'
);

-- Activate draft agreement
SELECT lives_ok(
  $$UPDATE public.rent_agreements SET status = 'active' WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  'Owner activates draft agreement once initial term covers start_date'
);

-- Active agreement immutable core fields cannot be altered
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET start_date = DATE '2026-01-16' WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Active agreement cannot change start_date'
);
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET billing_cycle = 'daily' WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Active agreement cannot change billing_cycle'
);
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET due_day = 10 WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Active agreement cannot change due_day'
);
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET status = 'cancelled' WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Active agreement cannot transition to cancelled'
);
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET status = 'ended' WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Ending active agreement requires non-null end_date'
);

-- Historical rent terms are immutable post-activation
SELECT throws_ok(
  $$UPDATE public.rent_agreement_terms SET rent_amount_paise = 999900 WHERE id = '99200000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Historical rent term cannot be updated after agreement activation'
);

-- Duplicate effective_from date on active agreement rejected (23505)
SELECT throws_ok(
  $$INSERT INTO public.rent_agreement_terms (property_id, agreement_id, effective_from, rent_amount_paise)
    VALUES ('bb100000-0000-0000-0000-000000000001', '99100000-0000-0000-0000-000000000001', DATE '2026-01-15', 1300000)$$,
  '23505',
  NULL,
  'Cannot insert duplicate effective_from rent term'
);

-- Term before agreement start_date rejected (23514)
SELECT throws_ok(
  $$INSERT INTO public.rent_agreement_terms (property_id, agreement_id, effective_from, rent_amount_paise)
    VALUES ('bb100000-0000-0000-0000-000000000001', '99100000-0000-0000-0000-000000000001', DATE '2026-01-14', 1300000)$$,
  '23514',
  NULL,
  'Cannot insert rent term preceding agreement start_date'
);

-- Generate billing periods BEFORE mid-month hike (Jan 15..Mar 1 = Jan partial + Feb full)
SELECT is(
  public.generate_rent_billing_periods('99100000-0000-0000-0000-000000000001', DATE '2026-03-01'),
  2,
  'generate_rent_billing_periods generates 2 periods (Jan partial + Feb full)'
);

SELECT is(
  (
    SELECT string_agg(period_start::text || ':' || calculated_amount_paise::text, '|' ORDER BY period_start)
    FROM public.rent_billing_periods
    WHERE agreement_id = '99100000-0000-0000-0000-000000000001'
      AND status = 'calculated'
  ),
  '2026-01-15:658065|2026-02-01:1200000',
  'Generated snapshots match exact paise calculation (Jan 17/31 = 658065, Feb 28/28 = 1200000)'
);

-- Add mid-February rent hike (effective 2026-02-15 -> ₹13,500 = 1,350,000 paise)
SELECT lives_ok(
  $$INSERT INTO public.rent_agreement_terms (id, property_id, agreement_id, effective_from, rent_amount_paise)
    VALUES ('99200000-0000-0000-0000-000000000002', 'bb100000-0000-0000-0000-000000000001', '99100000-0000-0000-0000-000000000001', DATE '2026-02-15', 1350000)$$,
  'Owner inserts mid-period rent change term effective 2026-02-15'
);

-- Re-generate billing periods: Feb period supersedes cleanly and stores 2 slices!
-- Feb 1..15 (14d) @ 1,200,000 + Feb 15..Mar 1 (14d) @ 1,350,000 = (16,800,000 + 18,900,000) / 28 = 1,275,000 paise
SELECT is(
  public.generate_rent_billing_periods('99100000-0000-0000-0000-000000000001', DATE '2026-03-01'),
  2,
  'Re-running generate_rent_billing_periods refreshes periods cleanly'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM public.rent_billing_periods
    WHERE agreement_id = '99100000-0000-0000-0000-000000000001'
      AND status = 'superseded'
      AND period_start = DATE '2026-02-01'
  ),
  1,
  'Previous February period snapshot is marked superseded when rent term changes'
);

SELECT is(
  (
    SELECT calculated_amount_paise || '|' || pg_catalog.jsonb_array_length(term_slices)
    FROM public.rent_billing_periods
    WHERE agreement_id = '99100000-0000-0000-0000-000000000001'
      AND status = 'calculated'
      AND period_start = DATE '2026-02-01'
  ),
  '1275000|2',
  'Updated February snapshot stores exact prorated sum (1,275,000 paise) and 2 slice breakdowns'
);

-- Direct client INSERT / UPDATE / DELETE on rent_billing_periods must fail (42501)
SELECT throws_ok(
  $$INSERT INTO public.rent_billing_periods (property_id, agreement_id, stay_id, tenant_id, billing_cycle, period_start, period_end_exclusive, due_date, occupied_days, denominator_days, calculated_amount_paise, term_slices, created_by)
    VALUES ('bb100000-0000-0000-0000-000000000001', '99100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000001', 'monthly', DATE '2026-03-01', DATE '2026-04-01', DATE '2026-03-05', 31, 31, 100, '[]'::jsonb, 'aa100000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Owner cannot directly INSERT fabricated rows into rent_billing_periods'
);
SELECT throws_ok(
  $$UPDATE public.rent_billing_periods SET calculated_amount_paise = 1 WHERE agreement_id = '99100000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner cannot directly UPDATE rent_billing_periods'
);
SELECT throws_ok(
  $$DELETE FROM public.rent_billing_periods WHERE agreement_id = '99100000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner cannot DELETE rent_billing_periods'
);
SELECT throws_ok(
  $$DELETE FROM public.rent_agreements WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner cannot DELETE rent_agreements'
);
SELECT throws_ok(
  $$DELETE FROM public.rent_agreement_terms WHERE id = '99200000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Owner cannot DELETE rent_agreement_terms'
);

-- Historical backfill on closed stay (Apr 10 -> Apr 20, ₹15,000 = 1,500,000 -> 500,000 paise)
DO $$
BEGIN
  PERFORM public.create_rent_agreement(
    'bb100000-0000-0000-0000-000000000001',
    '88100000-0000-0000-0000-000000000003',
    'monthly',
    DATE '2026-04-10',
    1500000,
    5,
    DATE '2026-04-20',
    'PA-HIST-03',
    true
  );
END $$;

SELECT is(
  (SELECT status || '|' || end_date::text FROM public.rent_agreements WHERE agreement_number = 'PA-HIST-03'),
  'ended|2026-04-20',
  'Historical closed-stay agreement activates directly to ended status cleanly'
);

SELECT is(
  public.generate_rent_billing_periods(
    (SELECT id FROM public.rent_agreements WHERE agreement_number = 'PA-HIST-03'),
    DATE '2026-05-01'
  ),
  1,
  'Historical backfill agreement generates 1 billing period'
);

SELECT is(
  (
    SELECT calculated_amount_paise
    FROM public.rent_billing_periods
    WHERE agreement_id = (SELECT id FROM public.rent_agreements WHERE agreement_number = 'PA-HIST-03')
      AND status = 'calculated'
  ),
  500000::bigint,
  'Historical backfill calculates exact 10/30 * 1,500,000 = 500,000 paise'
);

-- Ended agreement is immutable
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET notes = 'tamper' WHERE agreement_number = 'PA-HIST-03'$$,
  '23514',
  NULL,
  'Ended agreement cannot be modified'
);

-- Case-insensitive duplicate agreement_number within same property fails (23505)
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000002', 'monthly', DATE '2026-03-01', 1000000, 1, NULL, ' pa-agr-01 ', false)$$,
  '23505',
  NULL,
  'Duplicate case-insensitive agreement_number on same property is rejected'
);

-- Create active agreement for Stay 2 (Kiran Nair) so Warden transfer test can exercise stay close sync!
SELECT is(
  public.create_rent_agreement(
    'bb100000-0000-0000-0000-000000000001',
    '88100000-0000-0000-0000-000000000002',
    'monthly',
    DATE '2026-03-01',
    1000000,
    1,
    NULL,
    'PA-AGR-02',
    true
  ) IS NOT NULL,
  true,
  'Owner creates active agreement PA-AGR-02 on Stay 2'
);

-- Inactive property owner cannot create agreement (42501)
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb100000-0000-0000-0000-000000000003', '88100000-0000-0000-0000-000000000005', 'monthly', DATE '2026-01-01', 1000000)$$,
  '42501',
  NULL,
  'Owner cannot create rent agreement on an inactive property'
);

-- ----------------------------------------------------------------------------
-- 5. Cross-Property Isolation (Owner A vs Property B)
-- ----------------------------------------------------------------------------

SELECT is(
  (SELECT count(*)::int FROM public.rent_agreements WHERE property_id = 'bb100000-0000-0000-0000-000000000002'),
  0,
  'Owner A cannot see Property B rent_agreements'
);
SELECT is(
  (SELECT count(*)::int FROM public.rent_agreement_terms WHERE property_id = 'bb100000-0000-0000-0000-000000000002'),
  0,
  'Owner A cannot see Property B rent_agreement_terms'
);
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb100000-0000-0000-0000-000000000002', '88100000-0000-0000-0000-000000000004', 'monthly', DATE '2026-02-01', 1100000)$$,
  '42501',
  NULL,
  'Owner A cannot create agreement on Property B'
);
SELECT throws_ok(
  $$SELECT public.generate_rent_billing_periods('99100000-0000-0000-0000-000000000099', DATE '2026-03-01')$$,
  '42501',
  NULL,
  'Owner A cannot generate billing periods for Property B agreement'
);
SELECT throws_ok(
  $$INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date)
    VALUES ('bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000004', '88100000-0000-0000-0000-000000000004', 'monthly', DATE '2026-02-01')$$,
  '23503',
  NULL,
  'Owner A cannot link Property A agreement to Property B stay/tenant via composite FK'
);

-- ----------------------------------------------------------------------------
-- 6. Rule 8: Active Warden Read-Only + Stay Checkout & Transfer Integration
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000003","role":"authenticated"}';

-- Warden CAN read Property A agreements, terms, billing periods & preview schedule
SELECT ok(
  (SELECT count(*) FROM public.rent_agreements WHERE property_id = 'bb100000-0000-0000-0000-000000000001') >= 3,
  'Active Warden A can SELECT rent_agreements for Property A'
);
SELECT ok(
  (SELECT count(*) FROM public.rent_agreement_terms WHERE property_id = 'bb100000-0000-0000-0000-000000000001') >= 3,
  'Active Warden A can SELECT rent_agreement_terms for Property A'
);
SELECT ok(
  (SELECT count(*) FROM public.rent_billing_periods WHERE property_id = 'bb100000-0000-0000-0000-000000000001' AND status = 'calculated') >= 3,
  'Active Warden A can SELECT rent_billing_periods for Property A'
);
SELECT is(
  (SELECT count(*)::int FROM public.preview_agreement_rent_schedule('99100000-0000-0000-0000-000000000001', DATE '2026-03-01')),
  2,
  'Active Warden A can preview rent schedule for Property A agreement'
);

-- Warden CANNOT see Property B agreements
SELECT is(
  (SELECT count(*)::int FROM public.rent_agreements WHERE property_id = 'bb100000-0000-0000-0000-000000000002'),
  0,
  'Active Warden A cannot see Property B rent_agreements'
);

-- Warden has ZERO mutation privileges (42501)
SELECT throws_ok(
  $$INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date)
    VALUES ('bb100000-0000-0000-0000-000000000001', '77100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', 'monthly', DATE '2026-01-15')$$,
  '42501',
  NULL,
  'Warden cannot INSERT rent_agreements'
);
DO $$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.rent_agreements
  SET notes = 'warden edit'
  WHERE id = '99100000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  PERFORM pg_catalog.set_config('binro_test.ra_upd_rows', v_rows::text, true);
END $$;

SELECT is(
  pg_catalog.current_setting('binro_test.ra_upd_rows', true)
  || '|'
  || COALESCE((SELECT notes FROM public.rent_agreements WHERE id = '99100000-0000-0000-0000-000000000001'), '<null>'),
  '0|<null>',
  'Warden UPDATE on rent_agreements affects 0 rows and leaves agreement unchanged'
);

SELECT throws_ok(
  $$DELETE FROM public.rent_agreements WHERE id = '99100000-0000-0000-0000-000000000001'$$,
  '42501',
  NULL,
  'Warden cannot DELETE rent_agreements'
);
SELECT throws_ok(
  $$INSERT INTO public.rent_agreement_terms (property_id, agreement_id, effective_from, rent_amount_paise)
    VALUES ('bb100000-0000-0000-0000-000000000001', '99100000-0000-0000-0000-000000000001', DATE '2026-03-01', 1400000)$$,
  '42501',
  NULL,
  'Warden cannot INSERT rent_agreement_terms'
);

DO $$
DECLARE
  v_rows integer;
BEGIN
  UPDATE public.rent_agreement_terms
  SET rent_amount_paise = 1
  WHERE id = '99200000-0000-0000-0000-000000000001';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  PERFORM pg_catalog.set_config('binro_test.rat_upd_rows', v_rows::text, true);
END $$;

SELECT is(
  pg_catalog.current_setting('binro_test.rat_upd_rows', true)
  || '|'
  || (SELECT rent_amount_paise::text FROM public.rent_agreement_terms WHERE id = '99200000-0000-0000-0000-000000000001'),
  '0|1200000',
  'Warden UPDATE on rent_agreement_terms affects 0 rows and leaves term unchanged'
);
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000002', 'monthly', DATE '2026-03-01', 1000000)$$,
  '42501',
  NULL,
  'Warden cannot execute create_rent_agreement()'
);
SELECT throws_ok(
  $$SELECT public.generate_rent_billing_periods('99100000-0000-0000-0000-000000000001', DATE '2026-03-01')$$,
  '42501',
  NULL,
  'Warden cannot execute generate_rent_billing_periods()'
);

-- Warden closing Stay 1 via checkout BEFORE agreement start_date is rejected (23514)
SELECT throws_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-01-14' WHERE id = '88100000-0000-0000-0000-000000000001'$$,
  '23514',
  NULL,
  'Cannot close stay to check_out_date earlier than attached agreement start_date'
);

-- Warden checking out Stay 1 cleanly closes PA-AGR-01 automatically at check_out_date!
SELECT lives_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-02-20' WHERE id = '88100000-0000-0000-0000-000000000001'$$,
  'Warden stay checkout succeeds and triggers stay-close rent agreement closure'
);

SELECT is(
  (SELECT status || '|' || end_date::text FROM public.rent_agreements WHERE id = '99100000-0000-0000-0000-000000000001'),
  'ended|2026-02-20',
  'Active agreement PA-AGR-01 automatically ended at stay checkout date 2026-02-20'
);

-- Warden transferring Stay 2 to freed Bed 101-A closes PA-AGR-02 without cloning onto replacement stay!
DO $$
DECLARE
  v_replacement_stay_id uuid;
BEGIN
  v_replacement_stay_id := public.transfer_tenant_bed(
    '88100000-0000-0000-0000-000000000002',
    'ff100000-0000-0000-0000-000000000001',
    DATE '2026-03-16'
  );
  PERFORM pg_catalog.set_config('binro_test.replacement_stay_id', v_replacement_stay_id::text, true);
END $$;

SELECT is(
  (
    SELECT count(*)::int
    FROM public.rent_agreements
    WHERE stay_id = pg_catalog.current_setting('binro_test.replacement_stay_id', true)::uuid
  ),
  0,
  'transfer_tenant_bed() creates replacement stay with ZERO silently cloned rent agreements'
);

SELECT is(
  (SELECT status || '|' || end_date::text FROM public.rent_agreements WHERE agreement_number = 'PA-AGR-02'),
  'ended|2026-03-16',
  'Old stay agreement PA-AGR-02 automatically ends at transfer check_out_date 2026-03-16'
);

-- Owner re-runs generate_rent_billing_periods after checkout to ensure Feb supersedes cleanly from 28d to 19d
SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT is(
  public.generate_rent_billing_periods('99100000-0000-0000-0000-000000000001', DATE '2026-03-01'),
  2,
  'Owner regenerates billing periods on ended agreement after checkout'
);
SELECT is(
  (
    SELECT occupied_days || '|' || period_end_exclusive::text || '|' || calculated_amount_paise
    FROM public.rent_billing_periods
    WHERE agreement_id = '99100000-0000-0000-0000-000000000001'
      AND status = 'calculated'
      AND period_start = DATE '2026-02-01'
  ),
  '19|2026-02-20|841071',
  'Post-checkout Feb period recalculates 14d@12k + 5d@13.5k / 28 = 841,071 paise'
);
-- Verify exact calculation: (14*1200000 + 5*1350000) / 28 = (16800000 + 6750000)/28 = 23550000/28 = 841071.428 -> 841071!

-- ----------------------------------------------------------------------------
-- 7. Suspended, Revoked, Invited Wardens & Outsider Denied Completely
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.rent_agreements), 0, 'Suspended warden reads 0 rent_agreements');
SELECT is((SELECT count(*)::int FROM public.rent_agreement_terms), 0, 'Suspended warden reads 0 rent_agreement_terms');
SELECT is((SELECT count(*)::int FROM public.rent_billing_periods), 0, 'Suspended warden reads 0 rent_billing_periods');
SELECT throws_ok(
  $$SELECT * FROM public.preview_agreement_rent_schedule('99100000-0000-0000-0000-000000000001', DATE '2026-03-01')$$,
  '42501',
  NULL,
  'Suspended warden cannot preview_agreement_rent_schedule()'
);

SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.rent_agreements), 0, 'Revoked warden reads 0 rent_agreements');
SELECT is((SELECT count(*)::int FROM public.rent_billing_periods), 0, 'Revoked warden reads 0 rent_billing_periods');

SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.rent_agreements), 0, 'Invited warden reads 0 rent_agreements');

SET LOCAL "request.jwt.claims" = '{"sub":"aa100000-0000-0000-0000-000000000006","role":"authenticated"}';
SELECT is((SELECT count(*)::int FROM public.rent_agreements), 0, 'Outsider reads 0 rent_agreements');
SELECT is((SELECT count(*)::int FROM public.rent_agreement_terms), 0, 'Outsider reads 0 rent_agreement_terms');
SELECT is((SELECT count(*)::int FROM public.rent_billing_periods), 0, 'Outsider reads 0 rent_billing_periods');
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb100000-0000-0000-0000-000000000001', '88100000-0000-0000-0000-000000000001', 'monthly', DATE '2026-01-15', 1200000)$$,
  '42501',
  NULL,
  'Outsider cannot call create_rent_agreement()'
);
SELECT throws_ok(
  $$SELECT public.generate_rent_billing_periods('99100000-0000-0000-0000-000000000001', DATE '2026-03-01')$$,
  '42501',
  NULL,
  'Outsider cannot call generate_rent_billing_periods()'
);

SELECT * FROM finish();
ROLLBACK;
