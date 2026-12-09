-- ============================================================================
-- BinRo PG — Stage 13B pgTAP Tests: Agreement Write-Path Security & Concurrency Closure
-- ============================================================================
-- Validates Stage 13B security, privilege revocation, RLS, RPC contracts,
-- role/property isolation, immutability invariants, and strict top-down
-- lock ordering:
--   Tier 1 (properties FOR SHARE)
--     -> Tier 7 (tenant_stays FOR SHARE)
--     -> Tier 8 (rent_agreements FOR UPDATE / FOR SHARE)
--     -> Tier 9 (rent_agreement_terms FOR UPDATE / INSERT)
--
-- Covered assertions (59 tests):
--   1..4   Table privilege revocation (SELECT-only for authenticated, none for
--          anon) and removal of obsolete client INSERT/UPDATE RLS policies.
--   5..9   Security metadata for all 7 write RPCs (SECURITY DEFINER owned by
--          postgres, empty search_path, authenticated-only EXECUTE), guard
--          trigger security, and structural top-down lock-order checks (zero
--          Tier 7 <-> Tier 8, Tier 9 <-> Tier 8, or lower-tier -> Tier 1).
--  10..16  Direct DML bypass rejection (42501) on rent_agreements and
--          rent_agreement_terms, including status transitions and GUC spoofing.
--  17..27  Authorized owner RPC lifecycle: create draft, edit draft & clear
--          nullable fields, edit draft term & clear notes, activate draft,
--          add versioned term, post-activation immutability, end agreement,
--          closed-agreement immutability, and cancel draft.
--  28..32  Cross-property isolation and stale-record 0-row / 23503 parity.
--  33..59  Warden read-only + full write denial, other-owner, outsider
--          anti-probing, archived-property owner denial, and anon denial across
--          every Stage 13B RPC.
--
-- Note on Two-Session Concurrency Races (Run via Two psql Sessions on D:\pg):
--   pgTAP runs inside a single transaction, so multi-session blocking must be
--   executed with two separate psql sessions for:
--     R1. Activation vs Stay Checkout race:
--         - Session 1 holds Tier 7 FOR UPDATE on active stay (checkout started);
--         - Session 2 calls activate_rent_agreement() -> acquires Tier 1 FOR
--           SHARE cleanly, then blocks on Tier 7 tenant_stays FOR SHARE (zero
--           Tier 7 <-> Tier 8 deadlock). After S1 commits checkout, S2 sees
--           cancelled/vacated stay and returns 0 rows or raises 23514.
--     R2. Draft/Active Creation vs Property Archival race:
--         - Session 1 holds Tier 1 FOR UPDATE on active property;
--         - Session 2 calls create_rent_agreement() -> blocks on Tier 1 FOR SHARE.
--           Once S1 commits archive, S2 re-reads archived status and raises 42501.
--     R3. Activation / Term Mutation vs Property Archival race:
--         - Session 1 holds Tier 1 FOR SHARE via activate_rent_agreement /
--           add_rent_agreement_term / end_rent_agreement;
--         - Session 2 updates properties.status = 'archived' -> blocks on Tier 1
--           until S1 commits; once S1 commits active agreement, S2 guard sees
--           active agreement and raises 23514.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(59);

-- ----------------------------------------------------------------------------
-- 1. Privilege Revocation & RLS Policy Closure (1..4)
-- ----------------------------------------------------------------------------

-- 1
SELECT is(
  (
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'SELECT')::text || '|' ||
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'INSERT')::text || '|' ||
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'UPDATE')::text || '|' ||
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'DELETE')::text
  ),
  'true|false|false|false',
  'authenticated has SELECT-only privilege on public.rent_agreements (INSERT/UPDATE/DELETE revoked)'
);

-- 2
SELECT is(
  (
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'SELECT')::text || '|' ||
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'INSERT')::text || '|' ||
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'UPDATE')::text || '|' ||
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'DELETE')::text
  ),
  'true|false|false|false',
  'authenticated has SELECT-only privilege on public.rent_agreement_terms (INSERT/UPDATE/DELETE revoked)'
);

-- 3
SELECT is(
  (
    pg_catalog.has_table_privilege('anon', 'public.rent_agreements', 'SELECT')
    OR pg_catalog.has_table_privilege('anon', 'public.rent_agreements', 'INSERT')
    OR pg_catalog.has_table_privilege('anon', 'public.rent_agreements', 'UPDATE')
    OR pg_catalog.has_table_privilege('anon', 'public.rent_agreements', 'DELETE')
    OR pg_catalog.has_table_privilege('anon', 'public.rent_agreement_terms', 'SELECT')
    OR pg_catalog.has_table_privilege('anon', 'public.rent_agreement_terms', 'INSERT')
    OR pg_catalog.has_table_privilege('anon', 'public.rent_agreement_terms', 'UPDATE')
    OR pg_catalog.has_table_privilege('anon', 'public.rent_agreement_terms', 'DELETE')
  ),
  false,
  'anon has zero table privileges on public.rent_agreements and public.rent_agreement_terms'
);

-- 4
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('rent_agreements', 'rent_agreement_terms')
      AND policyname IN (
        'rent_agreements_insert_owner',
        'rent_agreements_update_owner',
        'rent_agreement_terms_insert_owner',
        'rent_agreement_terms_update_owner'
      )
  ),
  0,
  'Obsolete client INSERT/UPDATE RLS policies on rent_agreements and rent_agreement_terms are removed'
);

-- ----------------------------------------------------------------------------
-- 2. RPC Security Metadata, Trigger Guards & Strict Lock Ordering (5..9)
-- ----------------------------------------------------------------------------

-- 5
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'create_rent_agreement',
        'activate_rent_agreement',
        'update_draft_rent_agreement',
        'cancel_draft_rent_agreement',
        'end_rent_agreement',
        'add_rent_agreement_term',
        'update_draft_rent_agreement_term'
      )
      AND p.provolatile = 'v'
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'binro_agreement_writer'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  7,
  'All 7 agreement and term write RPCs are VOLATILE SECURITY DEFINER owned by binro_agreement_writer with empty search_path and authenticated-only EXECUTE'
);

-- 6
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname IN ('guard_rent_agreement_write', 'guard_rent_agreement_term_write')
      AND p.prosecdef = false
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  2,
  'Agreement and term guard triggers remain SECURITY INVOKER owned by postgres with empty search_path and zero client EXECUTE'
);

-- 7
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'create_rent_agreement',
        'activate_rent_agreement',
        'update_draft_rent_agreement',
        'cancel_draft_rent_agreement',
        'end_rent_agreement',
        'add_rent_agreement_term',
        'update_draft_rent_agreement_term'
      )
      AND (p.prosrc ~* 'app_private\.lock_property_for_share_for_agreement\(p_property_id\)')
      AND (p.prosrc ~* 'app_private\.lock_stay_for_share_for_agreement\(')
      AND NOT (p.prosrc ~* 'FROM\s+public\.properties')
      AND NOT (p.prosrc ~* 'FROM\s+public\.tenant_stays')
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_property_for_share_for_agreement') > 0
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement') > 0
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_property_for_share_for_agreement')
          < pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement')
  ),
  7,
  'All 7 agreement and term RPCs acquire Tier 1 properties FOR SHARE before Tier 7 tenant_stays FOR SHARE via postgres helpers'
);

-- 8
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'activate_rent_agreement',
        'update_draft_rent_agreement',
        'cancel_draft_rent_agreement',
        'end_rent_agreement',
        'add_rent_agreement_term',
        'update_draft_rent_agreement_term'
      )
      AND pg_catalog.strpos(p.prosrc, 'app_private.lock_stay_for_share_for_agreement')
          < pg_catalog.strpos(
              p.prosrc,
              CASE
                WHEN p.proname IN ('add_rent_agreement_term', 'update_draft_rent_agreement_term')
                  THEN 'INTO v_agreement'
                ELSE 'FOR UPDATE'
              END
            )
  ) + (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'update_draft_rent_agreement_term'
      AND pg_catalog.strpos(p.prosrc, 'INTO v_agreement') > 0
      AND pg_catalog.strpos(p.prosrc, 'FROM public.rent_agreement_terms AS rt') > 0
      AND pg_catalog.strpos(p.prosrc, 'INTO v_agreement')
          < pg_catalog.strpos(p.prosrc, 'FROM public.rent_agreement_terms AS rt')
      AND pg_catalog.strpos(p.prosrc, 'FROM public.rent_agreement_terms AS rt')
          < pg_catalog.strpos(p.prosrc, 'UPDATE public.rent_agreement_terms AS rt')
  ),
  7,
  'All 6 agreement/term RPCs follow Tier 7 -> Tier 8 -> Tier 9 lock order with zero Tier 7 <-> Tier 8 or Tier 9 <-> Tier 8 inversion'
);

-- 9
SELECT is(
  (
    SELECT
      (NOT (ag.prosrc ~* 'public\.properties'))
      AND (NOT (ag.prosrc ~* 'FROM\s+public\.tenant_stays'))
      AND (ag.prosrc ~* 'app_private\.lock_stay_for_share_for_agreement')
      AND (NOT (tm.prosrc ~* 'public\.properties'))
      AND (NOT (tm.prosrc ~* 'public\.tenant_stays'))
      AND (tm.prosrc ~* 'ra\.id\s*=\s*NEW\.agreement_id[\s\S]*ra\.property_id\s*=\s*NEW\.property_id[\s\S]*FOR\s+SHARE')
      AND (sync_fn.proowner::regrole::text = 'binro_stay_close_sync')
      AND (ag.prosrc ~* 'binro_agreement_writer')
      AND (ag.prosrc ~* 'binro_stay_close_sync')
      AND (tm.prosrc ~* 'binro_agreement_writer')
      AND NOT (ag.prosrc ~* 'agreement_write_rpc_in_progress|stay_close_sync_in_progress')
      AND NOT (tm.prosrc ~* 'agreement_write_rpc_in_progress|stay_close_sync_in_progress')
      AND NOT (sync_fn.prosrc ~* 'stay_close_sync_in_progress')
    FROM pg_catalog.pg_proc AS ag
    JOIN pg_catalog.pg_namespace AS n1 ON n1.oid = ag.pronamespace AND n1.nspname = 'app_private' AND ag.proname = 'guard_rent_agreement_write'
    CROSS JOIN pg_catalog.pg_proc AS tm
    JOIN pg_catalog.pg_namespace AS n2 ON n2.oid = tm.pronamespace AND n2.nspname = 'app_private' AND tm.proname = 'guard_rent_agreement_term_write'
    CROSS JOIN pg_catalog.pg_proc AS sync_fn
    JOIN pg_catalog.pg_namespace AS n3 ON n3.oid = sync_fn.pronamespace AND n3.nspname = 'app_private' AND sync_fn.proname = 'sync_rent_agreement_on_stay_close'
  ),
  true,
  'Trigger guards acquire no Tier 1 locks, term guard acquires no Tier 7 locks, and Stage 13C role-identity + helper boundary replaces GUCs'
);

-- ----------------------------------------------------------------------------
-- 3. Isolated Fixture Setup (Stage 13B Namespace: 13b)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa13b000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919132000001', '{"full_name":"Owner A13B"}'::jsonb, now(), now()),
  ('aa13b000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919132000002', '{"full_name":"Owner B13B"}'::jsonb, now(), now()),
  ('aa13b000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919132000003', '{"full_name":"Warden A13B"}'::jsonb, now(), now()),
  ('aa13b000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', '919132000004', '{"full_name":"Outsider 13B"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('bb13b000-0000-0000-0000-000000000001', 'aa13b000-0000-0000-0000-000000000001', 'PG 13B Active', 'Bengaluru', 'active'),
  ('bb13b000-0000-0000-0000-000000000002', 'aa13b000-0000-0000-0000-000000000001', 'PG 13B Secondary', 'Bengaluru', 'active'),
  ('bb13b000-0000-0000-0000-000000000003', 'aa13b000-0000-0000-0000-000000000001', 'PG 13B Archived', 'Bengaluru', 'active');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb13b000-0000-0000-0000-000000000001', 'aa13b000-0000-0000-0000-000000000003', 'warden', 'active', 'aa13b000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc13b000-0000-0000-0000-000000000001', 'bb13b000-0000-0000-0000-000000000001', 'Block 13B', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('cc13b000-0000-0000-0000-000000000002', 'bb13b000-0000-0000-0000-000000000002', 'Block 13B-2', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('cc13b000-0000-0000-0000-000000000003', 'bb13b000-0000-0000-0000-000000000003', 'Block 13B-Arch', true, 'aa13b000-0000-0000-0000-000000000001');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd13b000-0000-0000-0000-000000000001', 'bb13b000-0000-0000-0000-000000000001', 'cc13b000-0000-0000-0000-000000000001', 'F1', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('dd13b000-0000-0000-0000-000000000002', 'bb13b000-0000-0000-0000-000000000002', 'cc13b000-0000-0000-0000-000000000002', 'F1', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('dd13b000-0000-0000-0000-000000000003', 'bb13b000-0000-0000-0000-000000000003', 'cc13b000-0000-0000-0000-000000000003', 'F1', true, 'aa13b000-0000-0000-0000-000000000001');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee13b000-0000-0000-0000-000000000001', 'bb13b000-0000-0000-0000-000000000001', 'dd13b000-0000-0000-0000-000000000001', '101', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('ee13b000-0000-0000-0000-000000000002', 'bb13b000-0000-0000-0000-000000000002', 'dd13b000-0000-0000-0000-000000000002', '201', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('ee13b000-0000-0000-0000-000000000003', 'bb13b000-0000-0000-0000-000000000003', 'dd13b000-0000-0000-0000-000000000003', '301', true, 'aa13b000-0000-0000-0000-000000000001');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  ('ff13b000-0000-0000-0000-000000000001', 'bb13b000-0000-0000-0000-000000000001', 'ee13b000-0000-0000-0000-000000000001', '101-A', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('ff13b000-0000-0000-0000-000000000002', 'bb13b000-0000-0000-0000-000000000001', 'ee13b000-0000-0000-0000-000000000001', '101-B', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('ff13b000-0000-0000-0000-000000000003', 'bb13b000-0000-0000-0000-000000000002', 'ee13b000-0000-0000-0000-000000000002', '201-A', true, 'aa13b000-0000-0000-0000-000000000001'),
  ('ff13b000-0000-0000-0000-000000000004', 'bb13b000-0000-0000-0000-000000000003', 'ee13b000-0000-0000-0000-000000000003', '301-A', true, 'aa13b000-0000-0000-0000-000000000001');

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('1113b000-0000-0000-0000-000000000001', 'bb13b000-0000-0000-0000-000000000001', 'Tenant 13B-1', '9813200001', 'aa13b000-0000-0000-0000-000000000001'),
  ('1113b000-0000-0000-0000-000000000002', 'bb13b000-0000-0000-0000-000000000001', 'Tenant 13B-2', '9813200002', 'aa13b000-0000-0000-0000-000000000001'),
  ('1113b000-0000-0000-0000-000000000003', 'bb13b000-0000-0000-0000-000000000002', 'Tenant 13B-Sec', '9813200003', 'aa13b000-0000-0000-0000-000000000001'),
  ('1113b000-0000-0000-0000-000000000004', 'bb13b000-0000-0000-0000-000000000003', 'Tenant 13B-Arch', '9813200004', 'aa13b000-0000-0000-0000-000000000001');

INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('2213b000-0000-0000-0000-000000000001', 'bb13b000-0000-0000-0000-000000000001', '1113b000-0000-0000-0000-000000000001', 'ff13b000-0000-0000-0000-000000000001', DATE '2026-02-01', 'active', 'aa13b000-0000-0000-0000-000000000001'),
  ('2213b000-0000-0000-0000-000000000002', 'bb13b000-0000-0000-0000-000000000001', '1113b000-0000-0000-0000-000000000002', 'ff13b000-0000-0000-0000-000000000002', DATE '2026-02-01', 'active', 'aa13b000-0000-0000-0000-000000000001'),
  ('2213b000-0000-0000-0000-000000000003', 'bb13b000-0000-0000-0000-000000000002', '1113b000-0000-0000-0000-000000000003', 'ff13b000-0000-0000-0000-000000000003', DATE '2026-02-01', 'active', 'aa13b000-0000-0000-0000-000000000001');

-- Vacated stay + draft agreement seeded under binro_agreement_writer before archiving PG 13B Archived
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, check_out_date, status, created_by, closed_by)
VALUES
  ('2213b000-0000-0000-0000-000000000004', 'bb13b000-0000-0000-0000-000000000003', '1113b000-0000-0000-0000-000000000004', 'ff13b000-0000-0000-0000-000000000004', DATE '2026-01-01', DATE '2026-01-20', 'vacated', 'aa13b000-0000-0000-0000-000000000001', 'aa13b000-0000-0000-0000-000000000001');

SET LOCAL ROLE binro_agreement_writer;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13b000-0000-0000-0000-000000000001","role":"authenticated"}';

INSERT INTO public.rent_agreements (id, property_id, tenant_id, stay_id, agreement_number, billing_cycle, start_date, due_day, status, created_by, updated_by)
VALUES
  ('3313b000-0000-0000-0000-000000000099', 'bb13b000-0000-0000-0000-000000000003', '1113b000-0000-0000-0000-000000000004', '2213b000-0000-0000-0000-000000000004', '13B-ARCH-DRAFT', 'monthly', DATE '2026-01-01', 5, 'draft', 'aa13b000-0000-0000-0000-000000000001', 'aa13b000-0000-0000-0000-000000000001');

INSERT INTO public.rent_agreement_terms (id, property_id, agreement_id, effective_from, rent_amount_paise, created_by)
VALUES
  ('4413b000-0000-0000-0000-000000000099', 'bb13b000-0000-0000-0000-000000000003', '3313b000-0000-0000-0000-000000000099', DATE '2026-01-01', 900000, 'aa13b000-0000-0000-0000-000000000001');

RESET ROLE;

UPDATE public.properties
SET status = 'archived'
WHERE id = 'bb13b000-0000-0000-0000-000000000003';

-- ----------------------------------------------------------------------------
-- 4. Direct DML Bypass Rejection & GUC Spoof Rejection (10..16)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13b000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Seed two drafts via approved RPC before direct-DML negative checks
DO $seed_13b_agreements$
DECLARE
  v_ag1 uuid;
  v_ag2 uuid;
  v_ag_sec uuid;
  v_term1 uuid;
BEGIN
  v_ag1 := public.create_rent_agreement(
    'bb13b000-0000-0000-0000-000000000001',
    '2213b000-0000-0000-0000-000000000001',
    'monthly',
    DATE '2026-02-01',
    1000000,
    5,
    DATE '2026-06-01',
    '13B-DRAFT-1',
    false,
    'Initial draft note',
    'Initial term note'
  );
  v_ag2 := public.create_rent_agreement(
    'bb13b000-0000-0000-0000-000000000001',
    '2213b000-0000-0000-0000-000000000002',
    'monthly',
    DATE '2026-02-01',
    1100000,
    5,
    NULL,
    '13B-DRAFT-2',
    false
  );
  v_ag_sec := public.create_rent_agreement(
    'bb13b000-0000-0000-0000-000000000002',
    '2213b000-0000-0000-0000-000000000003',
    'monthly',
    DATE '2026-02-01',
    1200000,
    5,
    NULL,
    '13B-SEC-1',
    false
  );
  SELECT id INTO v_term1 FROM public.rent_agreement_terms WHERE agreement_id = v_ag1 LIMIT 1;

  PERFORM pg_catalog.set_config('binro_test.s13b_ag1', v_ag1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13b_ag2', v_ag2::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13b_ag_sec', v_ag_sec::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13b_term1', v_term1::text, true);
END $seed_13b_agreements$;

-- 10
SELECT throws_ok(
  $$INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status)
    VALUES ('bb13b000-0000-0000-0000-000000000002', '1113b000-0000-0000-0000-000000000003', '2213b000-0000-0000-0000-000000000003', 'monthly', DATE '2026-02-01', 'draft')$$,
  '42501',
  NULL,
  'Direct authenticated draft INSERT into rent_agreements is rejected (42501)'
);

-- 11
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET notes = 'direct bypass' WHERE id = pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid$$,
  '42501',
  NULL,
  'Direct authenticated draft UPDATE on rent_agreements is rejected (42501)'
);

-- 12
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET status = 'active' WHERE id = pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid$$,
  '42501',
  NULL,
  'Direct authenticated status = active UPDATE on rent_agreements is rejected (42501)'
);

-- 13
SELECT throws_ok(
  $$UPDATE public.rent_agreements SET status = 'ended', end_date = DATE '2026-03-01' WHERE id = pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid$$,
  '42501',
  NULL,
  'Direct authenticated status = ended UPDATE on rent_agreements is rejected (42501)'
);

-- 14
SELECT throws_ok(
  $$INSERT INTO public.rent_agreement_terms (property_id, agreement_id, effective_from, rent_amount_paise)
    VALUES ('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, DATE '2026-03-01', 1250000)$$,
  '42501',
  NULL,
  'Direct authenticated INSERT into rent_agreement_terms is rejected (42501)'
);

-- 15
SELECT throws_ok(
  $$UPDATE public.rent_agreement_terms SET rent_amount_paise = 999900 WHERE id = pg_catalog.current_setting('binro_test.s13b_term1', true)::uuid$$,
  '42501',
  NULL,
  'Direct authenticated UPDATE on rent_agreement_terms is rejected (42501)'
);

-- 16: Attempting to spoof app_private.agreement_write_rpc_in_progress as authenticated still fails at privilege check (42501)
SELECT throws_ok(
  $$
    DO $spoof$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);
      UPDATE public.rent_agreements
      SET status = 'cancelled'
      WHERE id = pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid;
    END $spoof$
  $$,
  '42501',
  NULL,
  'Session GUC spoofing by authenticated caller cannot bypass revoked table write privileges (42501)'
);

-- ----------------------------------------------------------------------------
-- 5. Authorized Owner RPC Lifecycle (17..27)
-- ----------------------------------------------------------------------------

-- 17
SELECT is(
  (
    SELECT status || '|' || agreement_number || '|' || due_day::text
    FROM public.rent_agreements
    WHERE id = pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid
  ),
  'draft|13B-DRAFT-1|5',
  'Owner created draft agreement cleanly via create_rent_agreement RPC'
);

-- 18: Edit draft header & explicitly clear end_date and notes using p_clear_* flags
SELECT is(
  (
    SELECT
      r.due_day::text || '|' ||
      r.agreement_number || '|' ||
      COALESCE(r.end_date::text, '<null>') || '|' ||
      COALESCE(r.notes, '<null>') || '|' ||
      (r.updated_by = 'aa13b000-0000-0000-0000-000000000001')::text
    FROM public.update_draft_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid,
      'monthly',
      DATE '2026-02-01',
      NULL,
      true,
      7,
      '13B-DRAFT-1-REV',
      false,
      NULL,
      true
    ) AS r
  ),
  '7|13B-DRAFT-1-REV|<null>|<null>|true',
  'Owner edits draft header and clears end_date and notes via update_draft_rent_agreement RPC'
);

-- 19: Edit draft term & clear term notes via update_draft_rent_agreement_term RPC
SELECT is(
  (
    SELECT t.rent_amount_paise::text || '|' || COALESCE(t.notes, '<null>')
    FROM public.update_draft_rent_agreement_term(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid,
      pg_catalog.current_setting('binro_test.s13b_term1', true)::uuid,
      NULL,
      1050000,
      NULL,
      true
    ) AS t
  ),
  '1050000|<null>',
  'Owner edits draft rent term and clears notes via update_draft_rent_agreement_term RPC'
);

-- 20: Activate draft agreement via activate_rent_agreement RPC
SELECT is(
  (
    SELECT r.status || '|' || (r.updated_by = 'aa13b000-0000-0000-0000-000000000001')::text
    FROM public.activate_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid
    ) AS r
  ),
  'active|true',
  'Owner activates draft agreement cleanly via activate_rent_agreement RPC'
);

-- 21: Add versioned rent term on active agreement via add_rent_agreement_term RPC
SELECT is(
  (
    SELECT t.effective_from::text || '|' || t.rent_amount_paise::text || '|' || (t.created_by = 'aa13b000-0000-0000-0000-000000000001')::text
    FROM public.add_rent_agreement_term(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid,
      DATE '2026-03-01',
      1150000,
      'March revision'
    ) AS t
  ),
  '2026-03-01|1150000|true',
  'Owner adds versioned rent term on active agreement cleanly via add_rent_agreement_term RPC'
);

-- 22: Post-activation existing term immutability enforced (23514)
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, pg_catalog.current_setting('binro_test.s13b_term1', true)::uuid, NULL, 1999900)$$,
  '23514',
  'Rent terms cannot be modified once an agreement is active, ended, or cancelled; insert a new versioned term instead',
  'update_draft_rent_agreement_term rejects updates once agreement is active (23514)'
);

-- 23: Post-activation update_draft_rent_agreement returns 0 rows
SELECT is(
  (
    SELECT count(*)::int
    FROM public.update_draft_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid,
      NULL,
      NULL,
      NULL,
      false,
      9
    )
  ),
  0,
  'update_draft_rent_agreement returns 0 rows cleanly on an active agreement'
);

-- 24: Ending active agreement with NULL end_date is rejected (23514)
SELECT throws_ok(
  $$SELECT * FROM public.end_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, NULL)$$,
  '23514',
  'Ending active agreement requires non-null end_date',
  'end_rent_agreement rejects NULL end_date (23514)'
);

-- 25: End active agreement via end_rent_agreement RPC
SELECT is(
  (
    SELECT r.status || '|' || r.end_date::text || '|' || (r.updated_by = 'aa13b000-0000-0000-0000-000000000001')::text
    FROM public.end_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid,
      DATE '2026-03-15'
    ) AS r
  ),
  'ended|2026-03-15|true',
  'Owner ends active agreement cleanly via end_rent_agreement RPC'
);

-- 26: Closed (ended) agreement rejects new terms (23514)
SELECT throws_ok(
  $$SELECT * FROM public.add_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, DATE '2026-04-01', 1200000)$$,
  '23514',
  'Cannot add rent terms to an ended or cancelled rent agreement',
  'add_rent_agreement_term rejects adding a term to an ended agreement (23514)'
);

-- 27: Second draft cancels cleanly via cancel_draft_rent_agreement RPC
SELECT is(
  (
    SELECT r.status || '|' || (r.updated_by = 'aa13b000-0000-0000-0000-000000000001')::text
    FROM public.cancel_draft_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag2', true)::uuid
    ) AS r
  ),
  'cancelled|true',
  'Owner cancels draft agreement cleanly via cancel_draft_rent_agreement RPC'
);

-- ----------------------------------------------------------------------------
-- 6. Cross-Property Scope & Stale Semantics (28..32)
-- ----------------------------------------------------------------------------

-- 28
SELECT is(
  (
    SELECT count(*)::int
    FROM public.update_draft_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid,
      NULL,
      NULL,
      NULL,
      false,
      12
    )
  ),
  0,
  'update_draft_rent_agreement returns 0 rows cleanly on cross-property agreement UUID'
);

-- 29
SELECT is(
  (
    SELECT count(*)::int
    FROM public.cancel_draft_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid
    )
  ),
  0,
  'cancel_draft_rent_agreement returns 0 rows cleanly on cross-property agreement UUID'
);

-- 30
SELECT is(
  (
    SELECT count(*)::int
    FROM public.end_rent_agreement(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid,
      DATE '2026-03-01'
    )
  ),
  0,
  'end_rent_agreement returns 0 rows cleanly on cross-property agreement UUID'
);

-- 31
SELECT is(
  (
    SELECT count(*)::int
    FROM public.update_draft_rent_agreement_term(
      'bb13b000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid,
      pg_catalog.current_setting('binro_test.s13b_term1', true)::uuid,
      NULL,
      1500000
    )
  ),
  0,
  'update_draft_rent_agreement_term returns 0 rows cleanly on cross-property agreement/term UUID'
);

-- 32
SELECT throws_ok(
  $$SELECT * FROM public.add_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid, DATE '2026-02-15', 1300000)$$,
  '23503',
  'Target rent agreement does not belong to this property',
  'add_rent_agreement_term rejects cross-property agreement UUID with 23503'
);

-- ----------------------------------------------------------------------------
-- 7. Warden Read-Only + Role & Archived Property Rejections (33..59)
-- ----------------------------------------------------------------------------

-- Active Warden: reads succeed, all 7 write RPCs denied (42501)
SET LOCAL "request.jwt.claims" = '{"sub":"aa13b000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 33
SELECT is(
  (
    SELECT
      ((SELECT count(*) FROM public.rent_agreements WHERE property_id = 'bb13b000-0000-0000-0000-000000000001') >= 2)::text || '|' ||
      ((SELECT count(*) FROM public.rent_agreement_terms WHERE property_id = 'bb13b000-0000-0000-0000-000000000001') >= 3)::text
  ),
  'true|true',
  'Active warden retains SELECT visibility on PG 13B agreements and terms'
);

-- 34
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb13b000-0000-0000-0000-000000000001', '2213b000-0000-0000-0000-000000000001', 'monthly', DATE '2026-04-01', 1000000)$$,
  '42501',
  'Only the owner of an active property may create rent agreements',
  'Warden denied on create_rent_agreement (42501)'
);

-- 35
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag2', true)::uuid, NULL, NULL, NULL, false, 8)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Warden denied on update_draft_rent_agreement (42501)'
);

-- 36
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag2', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Warden denied on activate_rent_agreement (42501)'
);

-- 37
SELECT throws_ok(
  $$SELECT * FROM public.cancel_draft_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag2', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Warden denied on cancel_draft_rent_agreement (42501)'
);

-- 38
SELECT throws_ok(
  $$SELECT * FROM public.end_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, DATE '2026-03-20')$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Warden denied on end_rent_agreement (42501)'
);

-- 39
SELECT throws_ok(
  $$SELECT * FROM public.add_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, DATE '2026-03-10', 1200000)$$,
  '42501',
  'Only the owner of an active property may manage rent agreement terms',
  'Warden denied on add_rent_agreement_term (42501)'
);

-- 40
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, pg_catalog.current_setting('binro_test.s13b_term1', true)::uuid, NULL, 1200000)$$,
  '42501',
  'Only the owner of an active property may manage rent agreement terms',
  'Warden denied on update_draft_rent_agreement_term (42501)'
);

-- Other Property Owner B denied across all 5 new RPCs (41..45)
SET LOCAL "request.jwt.claims" = '{"sub":"aa13b000-0000-0000-0000-000000000002","role":"authenticated"}';

-- 41
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement('bb13b000-0000-0000-0000-000000000002', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid, NULL, NULL, NULL, false, 8)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Other property owner denied on update_draft_rent_agreement (42501)'
);

-- 42
SELECT throws_ok(
  $$SELECT * FROM public.cancel_draft_rent_agreement('bb13b000-0000-0000-0000-000000000002', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Other property owner denied on cancel_draft_rent_agreement (42501)'
);

-- 43
SELECT throws_ok(
  $$SELECT * FROM public.end_rent_agreement('bb13b000-0000-0000-0000-000000000002', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid, DATE '2026-03-01')$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Other property owner denied on end_rent_agreement (42501)'
);

-- 44
SELECT throws_ok(
  $$SELECT * FROM public.add_rent_agreement_term('bb13b000-0000-0000-0000-000000000002', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid, DATE '2026-02-15', 1300000)$$,
  '42501',
  'Only the owner of an active property may manage rent agreement terms',
  'Other property owner denied on add_rent_agreement_term (42501)'
);

-- 45
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, pg_catalog.current_setting('binro_test.s13b_term1', true)::uuid, NULL, 1200000)$$,
  '42501',
  'Only the owner of an active property may manage rent agreement terms',
  'Other property owner denied on update_draft_rent_agreement_term (42501)'
);

-- Outsider anti-probing checks with non-existent UUIDs (46..47)
SET LOCAL "request.jwt.claims" = '{"sub":"aa13b000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 46
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement('bb13b000-0000-0000-0000-000000000001', '99999999-9999-4999-8999-999999999999', NULL, NULL, NULL, false, 8)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Outsider receives 42501 anti-probing response on update_draft_rent_agreement'
);

-- 47
SELECT throws_ok(
  $$SELECT * FROM public.add_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', '99999999-9999-4999-8999-999999999999', DATE '2026-03-01', 1200000)$$,
  '42501',
  'Only the owner of an active property may manage rent agreement terms',
  'Outsider receives 42501 anti-probing response on add_rent_agreement_term'
);

-- Archived Property Owner denied across all 7 write RPCs (48..54)
SET LOCAL "request.jwt.claims" = '{"sub":"aa13b000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 48
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb13b000-0000-0000-0000-000000000003', '2213b000-0000-0000-0000-000000000004', 'monthly', DATE '2026-01-01', 900000)$$,
  '42501',
  'Only the owner of an active property may create rent agreements',
  'Archived property owner rejected on create_rent_agreement (42501)'
);

-- 49
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement('bb13b000-0000-0000-0000-000000000003', '3313b000-0000-0000-0000-000000000099', NULL, NULL, NULL, false, 8)$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Archived property owner rejected on update_draft_rent_agreement (42501)'
);

-- 50
SELECT throws_ok(
  $$SELECT * FROM public.activate_rent_agreement('bb13b000-0000-0000-0000-000000000003', '3313b000-0000-0000-0000-000000000099')$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Archived property owner rejected on activate_rent_agreement (42501)'
);

-- 51
SELECT throws_ok(
  $$SELECT * FROM public.cancel_draft_rent_agreement('bb13b000-0000-0000-0000-000000000003', '3313b000-0000-0000-0000-000000000099')$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Archived property owner rejected on cancel_draft_rent_agreement (42501)'
);

-- 52
SELECT throws_ok(
  $$SELECT * FROM public.end_rent_agreement('bb13b000-0000-0000-0000-000000000003', '3313b000-0000-0000-0000-000000000099', DATE '2026-01-15')$$,
  '42501',
  'Only the owner of an active property may manage rent agreements',
  'Archived property owner rejected on end_rent_agreement (42501)'
);

-- 53
SELECT throws_ok(
  $$SELECT * FROM public.add_rent_agreement_term('bb13b000-0000-0000-0000-000000000003', '3313b000-0000-0000-0000-000000000099', DATE '2026-01-10', 950000)$$,
  '42501',
  'Only the owner of an active property may manage rent agreement terms',
  'Archived property owner rejected on add_rent_agreement_term (42501)'
);

-- 54
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement_term('bb13b000-0000-0000-0000-000000000003', '3313b000-0000-0000-0000-000000000099', '4413b000-0000-0000-0000-000000000099', NULL, 950000)$$,
  '42501',
  'Only the owner of an active property may manage rent agreement terms',
  'Archived property owner rejected on update_draft_rent_agreement_term (42501)'
);

-- Unauthenticated (anon) denied across all 5 new RPCs (55..59)
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

-- 55
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid, NULL, NULL, NULL, false, 8)$$,
  '42501',
  NULL,
  'anon denied on update_draft_rent_agreement (42501)'
);

-- 56
SELECT throws_ok(
  $$SELECT * FROM public.cancel_draft_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid)$$,
  '42501',
  NULL,
  'anon denied on cancel_draft_rent_agreement (42501)'
);

-- 57
SELECT throws_ok(
  $$SELECT * FROM public.end_rent_agreement('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag1', true)::uuid, DATE '2026-03-01')$$,
  '42501',
  NULL,
  'anon denied on end_rent_agreement (42501)'
);

-- 58
SELECT throws_ok(
  $$SELECT * FROM public.add_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid, DATE '2026-02-15', 1200000)$$,
  '42501',
  NULL,
  'anon denied on add_rent_agreement_term (42501)'
);

-- 59
SELECT throws_ok(
  $$SELECT * FROM public.update_draft_rent_agreement_term('bb13b000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13b_ag_sec', true)::uuid, pg_catalog.current_setting('binro_test.s13b_term1', true)::uuid, NULL, 1200000)$$,
  '42501',
  NULL,
  'anon denied on update_draft_rent_agreement_term (42501)'
);

SELECT * FROM finish();

ROLLBACK;
