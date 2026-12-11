-- ============================================================================
-- BinRo PG — Stage 15A pgTAP Tests:
-- Internal Admin Identity Resolution & Read-Only Portal RPCs
-- ============================================================================
-- Covers:
--   1..6    Schema, SECURITY DEFINER metadata, service_role-only ACLs,
--           app_private isolation & Suite 10 (%invitation%) invariant
--   7..13   admin_get_internal_admin_by_auth_user identity lookup & guards
--  14..23   anon & authenticated rejection across all 8 Stage 15A RPCs
--  24..38   Suspended, revoked & missing admin rejection on all 7 read RPCs
--  39..40   Strict read-only verification (zero table or audit log mutations)
--  41..42   Portal overview counts & dynamic clock expiry accounting
--  43..50   Business directory filtering/pagination/no-duplication & detail RPC
--  51..53   Pending owner registration directory filtering & pagination
--  54..58   Subscription plans & subscriptions listing + clock expiry flags
--  59..64   Subscription payments listing, audit log RPC & Stage 14 continuity
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(64);

-- ----------------------------------------------------------------------------
-- 1. Metadata, ACLs & Security Boundary Invariants (1..6)
-- ----------------------------------------------------------------------------

-- 1
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'admin_get_internal_admin_by_auth_user',
        'admin_get_portal_overview',
        'admin_list_businesses',
        'admin_get_business_detail',
        'admin_list_pending_owner_registrations',
        'admin_list_subscription_plans',
        'admin_list_subscriptions',
        'admin_list_subscription_payments'
      )
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
  ),
  8,
  'All 8 Stage 15A internal admin RPCs are SECURITY DEFINER owned by postgres with empty search_path'
);

-- 2
SELECT is(
  (
    pg_catalog.has_function_privilege('public', 'public.admin_get_internal_admin_by_auth_user(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_get_internal_admin_by_auth_user(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_get_internal_admin_by_auth_user(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('public', 'public.admin_get_portal_overview(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_get_portal_overview(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_get_portal_overview(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('public', 'public.admin_list_businesses(uuid,text,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_list_businesses(uuid,text,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_businesses(uuid,text,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('public', 'public.admin_get_business_detail(uuid,uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_get_business_detail(uuid,uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_get_business_detail(uuid,uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('public', 'public.admin_list_pending_owner_registrations(uuid,text,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_list_pending_owner_registrations(uuid,text,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_pending_owner_registrations(uuid,text,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('public', 'public.admin_list_subscription_plans(uuid,boolean)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_list_subscription_plans(uuid,boolean)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_subscription_plans(uuid,boolean)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('public', 'public.admin_list_subscriptions(uuid,uuid,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_list_subscriptions(uuid,uuid,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_subscriptions(uuid,uuid,text,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('public', 'public.admin_list_subscription_payments(uuid,text,uuid,uuid,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_list_subscription_payments(uuid,text,uuid,uuid,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_subscription_payments(uuid,text,uuid,uuid,integer,integer)', 'EXECUTE')
  ),
  false,
  'All 8 Stage 15A RPCs deny EXECUTE to PUBLIC, anon, and authenticated'
);

-- 3
SELECT is(
  (
    pg_catalog.has_function_privilege('service_role', 'public.admin_get_internal_admin_by_auth_user(uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_get_portal_overview(uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_businesses(uuid,text,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_get_business_detail(uuid,uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_pending_owner_registrations(uuid,text,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_subscription_plans(uuid,boolean)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_subscriptions(uuid,uuid,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_subscription_payments(uuid,text,uuid,uuid,integer,integer)', 'EXECUTE')
  ),
  true,
  'service_role holds EXECUTE on all 8 Stage 15A admin RPCs'
);

-- 4
SELECT is(
  (
    pg_catalog.has_table_privilege('public', 'app_private.internal_admins', 'SELECT')
    OR pg_catalog.has_table_privilege('anon', 'app_private.internal_admins', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.internal_admins', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.internal_admins', 'SELECT')
    OR pg_catalog.has_table_privilege('public', 'app_private.platform_audit_logs', 'SELECT')
    OR pg_catalog.has_table_privilege('anon', 'app_private.platform_audit_logs', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_logs', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.platform_audit_logs', 'SELECT')
  ),
  false,
  'app_private.internal_admins and app_private.platform_audit_logs still grant zero direct SELECT privileges'
);

-- 5
SELECT is(
  (
    pg_catalog.has_schema_privilege('anon', 'app_private', 'USAGE')
    OR pg_catalog.has_schema_privilege('service_role', 'app_private', 'USAGE')
  ),
  false,
  'app_private schema grants zero USAGE to anon or service_role'
);

-- 6
SELECT is(
  (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ),
  'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation',
  'Suite 10 invariant: invitation RPC set remains unchanged'
);

-- ----------------------------------------------------------------------------
-- Seed Stage 15A Fixtures (as postgres)
-- ----------------------------------------------------------------------------
-- Admins (d500..):
--   d500...-0001 : active platform_admin linked to auth user d501...-0001
--   d500...-0002 : suspended platform_admin linked to auth user d501...-0002
--   d500...-0003 : revoked platform_admin linked to auth user d501...-0003
--   d500...-0004 : unlinked active platform_admin (auth_user_id IS NULL)
-- Auth users (d501..):
--   d501...-0001 : linked active admin auth user
--   d501...-0002 : linked suspended admin auth user
--   d501...-0003 : linked revoked admin auth user
--   d501...-0004 : forged-metadata non-admin user (not in internal_admins)
--   d501...-0005 : verified owner for Business A (+919866600001)
--   d501...-0006 : verified owner for Business B (+919866600002)
--   d501...-0007 : verified owner for Business C (+919866600003)

INSERT INTO auth.users (
  id, aud, role, email, phone, phone_confirmed_at,
  raw_user_meta_data, raw_app_meta_data, created_at, updated_at
)
VALUES
  (
    'd5010000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    'admin.active.s15@example.test',
    '+919866600011',
    now(),
    '{"full_name":"Active Internal Admin"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd5010000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    'admin.suspended.s15@example.test',
    '+919866600012',
    now(),
    '{"full_name":"Suspended Internal Admin"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd5010000-0000-0000-0000-000000000003',
    'authenticated',
    'authenticated',
    'admin.revoked.s15@example.test',
    '+919866600013',
    now(),
    '{"full_name":"Revoked Internal Admin"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd5010000-0000-0000-0000-000000000004',
    'authenticated',
    'authenticated',
    'attacker.s15@example.test',
    '+919866600014',
    now(),
    '{"role":"platform_admin","is_admin":true}'::jsonb,
    '{"role":"platform_admin","is_admin":true}'::jsonb,
    now(),
    now()
  ),
  (
    'd5010000-0000-0000-0000-000000000005',
    'authenticated',
    'authenticated',
    'ownerA.s15@example.test',
    '+919866600001',
    now(),
    '{"full_name":"Asha Owner"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd5010000-0000-0000-0000-000000000006',
    'authenticated',
    'authenticated',
    'ownerB.s15@example.test',
    '+919866600002',
    now(),
    '{"full_name":"Bala Owner"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd5010000-0000-0000-0000-000000000007',
    'authenticated',
    'authenticated',
    'ownerC.s15@example.test',
    '+919866600003',
    now(),
    '{"full_name":"Chitra Owner"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  );

INSERT INTO app_private.internal_admins (id, auth_user_id, admin_identifier, display_name, role, status)
VALUES
  ('d5000000-0000-0000-0000-000000000001', 'd5010000-0000-0000-0000-000000000001', 's15-active-admin', 'Stage 15 Active Admin', 'platform_admin', 'active'),
  ('d5000000-0000-0000-0000-000000000002', 'd5010000-0000-0000-0000-000000000002', 's15-suspended-admin', 'Stage 15 Suspended Admin', 'platform_admin', 'suspended'),
  ('d5000000-0000-0000-0000-000000000003', 'd5010000-0000-0000-0000-000000000003', 's15-revoked-admin', 'Stage 15 Revoked Admin', 'platform_admin', 'revoked'),
  ('d5000000-0000-0000-0000-000000000004', NULL, 's15-unlinked-admin', 'Stage 15 Unlinked Admin', 'platform_admin', 'active');

-- Capture baseline overview snapshot before seeding controlled businesses/subscriptions/payments
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT pg_catalog.set_config(
  'binro_test.s15_base_overview',
  public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000001')::text,
  true
);

-- ----------------------------------------------------------------------------
-- 2. Internal Admin Identity Lookup Tests (7..13)
-- ----------------------------------------------------------------------------

-- 7
SELECT is(
  (
    SELECT id::text || '|' || auth_user_id::text || '|' || display_name || '|' || role || '|' || status
    FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000001')
  ),
  'd5000000-0000-0000-0000-000000000001|d5010000-0000-0000-0000-000000000001|Stage 15 Active Admin|platform_admin|active',
  'admin_get_internal_admin_by_auth_user resolves linked active internal admin with exact minimal columns'
);

-- 8
SELECT is(
  (
    SELECT status
    FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000002')
  ),
  'suspended',
  'admin_get_internal_admin_by_auth_user reports suspended status for linked suspended admin'
);

-- 9
SELECT is(
  (
    SELECT status
    FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000003')
  ),
  'revoked',
  'admin_get_internal_admin_by_auth_user reports revoked status for linked revoked admin'
);

-- 10
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_get_internal_admin_by_auth_user('d5990000-0000-0000-0000-000000000999')
  ),
  0,
  'Unknown Auth user UUID returns zero internal admin records'
);

-- 11
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_get_internal_admin_by_auth_user(NULL)
  ),
  0,
  'NULL Auth user ID returns zero internal admin records'
);

-- 12
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000004')
  ),
  0,
  'Non-admin Auth user with forged metadata returns zero records and unlinked admins are never matched'
);

-- 13
RESET ROLE;
SET LOCAL "request.jwt.claims" = '{"sub":"d5010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT * FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'admin_get_internal_admin_by_auth_user rejects authenticated JWT role claims even inside postgres context'
);

-- ----------------------------------------------------------------------------
-- 3. Client & Inactive Admin Authorization Rejections (14..38)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d5010000-0000-0000-0000-000000000004","role":"authenticated","user_metadata":{"role":"platform_admin"},"app_metadata":{"role":"platform_admin"}}';

-- 14
SELECT throws_ok(
  $$SELECT * FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_get_internal_admin_by_auth_user'
);

-- 15
SELECT throws_ok(
  $$SELECT public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_get_portal_overview'
);

-- 16
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_list_businesses'
);

-- 17
SELECT throws_ok(
  $$SELECT public.admin_get_business_detail('d5000000-0000-0000-0000-000000000001', 'd5990000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_get_business_detail'
);

-- 18
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_pending_owner_registrations('d5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_list_pending_owner_registrations'
);

-- 19
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscription_plans('d5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_list_subscription_plans'
);

-- 20
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscriptions('d5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_list_subscriptions'
);

-- 21
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscription_payments('d5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated role cannot call admin_list_subscription_payments'
);

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';

-- 22
SELECT throws_ok(
  $$SELECT * FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'anon role cannot call admin_get_internal_admin_by_auth_user'
);

-- 23
SELECT throws_ok(
  $$SELECT public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'anon role cannot call admin_get_portal_overview'
);

-- Suspended admin rejected under service_role across all 7 read RPCs (24..30)
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

-- 24
SELECT throws_ok(
  $$SELECT public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_get_portal_overview'
);

-- 25
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_list_businesses'
);

-- 26
SELECT throws_ok(
  $$SELECT public.admin_get_business_detail('d5000000-0000-0000-0000-000000000002', 'd5990000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_get_business_detail'
);

-- 27
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_pending_owner_registrations('d5000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_list_pending_owner_registrations'
);

-- 28
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscription_plans('d5000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_list_subscription_plans'
);

-- 29
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscriptions('d5000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_list_subscriptions'
);

-- 30
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscription_payments('d5000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_list_subscription_payments'
);

-- Revoked admin rejected under service_role across all 7 read RPCs (31..37)
-- 31
SELECT throws_ok(
  $$SELECT public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Revoked internal admin is rejected on admin_get_portal_overview'
);

-- 32
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Revoked internal admin is rejected on admin_list_businesses'
);

-- 33
SELECT throws_ok(
  $$SELECT public.admin_get_business_detail('d5000000-0000-0000-0000-000000000003', 'd5990000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Revoked internal admin is rejected on admin_get_business_detail'
);

-- 34
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_pending_owner_registrations('d5000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Revoked internal admin is rejected on admin_list_pending_owner_registrations'
);

-- 35
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscription_plans('d5000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Revoked internal admin is rejected on admin_list_subscription_plans'
);

-- 36
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscriptions('d5000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Revoked internal admin is rejected on admin_list_subscriptions'
);

-- 37
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscription_payments('d5000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Revoked internal admin is rejected on admin_list_subscription_payments'
);

-- 38
SELECT throws_ok(
  $$SELECT public.admin_get_portal_overview(NULL)$$,
  '42501',
  NULL,
  'NULL admin ID is rejected on admin_get_portal_overview'
);

-- ----------------------------------------------------------------------------
-- 4. Seed Controlled Business, Onboarding, Subscription & Payment Fixtures
-- ----------------------------------------------------------------------------

DO $s15_seed_fixtures$
DECLARE
  v_admin_id uuid := 'd5000000-0000-0000-0000-000000000001';
  v_b_active jsonb;
  v_b_pending jsonb;
  v_b_susp jsonb;
  v_b_arch jsonb;
  v_prop2 jsonb;
  v_sub_active jsonb;
  v_sub_expired jsonb;
  v_sub_trial jsonb;
  v_sub_susp jsonb;
  v_pay_pending jsonb;
  v_pay_recorded jsonb;
  v_pay_verified jsonb;
  v_pay_rejected jsonb;
BEGIN
  -- Business A: multi-property active business (claimed by ownerA)
  v_b_active := public.admin_create_business_with_owner(
    v_admin_id,
    'S15_Alpha Living 100%',
    'S15 Alpha Wing 1',
    '10 Residency Road',
    'Jaipur',
    'Rajasthan',
    '302001',
    '+919866600001',
    'Asha Owner',
    'Alpha Living Hospitality LLP'
  );
  v_prop2 := public.admin_add_property_to_business(
    v_admin_id,
    (v_b_active ->> 'business_id')::uuid,
    'S15 Alpha Wing 2',
    '12 MI Road',
    'Jaipur',
    'Rajasthan',
    '302002',
    'C-Scheme'
  );

  -- Business B: stays pending_owner with onboarding_sent
  v_b_pending := public.admin_create_business_with_owner(
    v_admin_id,
    'S15_Beta Stays',
    'S15 Beta PG',
    '22 FC Road',
    'Pune',
    'Maharashtra',
    '411004',
    '+919866600002',
    'Bala Owner'
  );
  PERFORM public.admin_mark_owner_onboarding_sent(
    v_admin_id,
    (v_b_pending ->> 'registration_id')::uuid,
    'whatsapp_link'
  );

  -- Business C: claimed then suspended
  v_b_susp := public.admin_create_business_with_owner(
    v_admin_id,
    'S15_Gamma Homes',
    'S15 Gamma PG',
    '5 Park Street',
    'Kolkata',
    'West Bengal',
    '700016',
    '+919866600003',
    'Chitra Owner'
  );

  -- Business D: cancelled registration -> archived business
  v_b_arch := public.admin_create_business_with_owner(
    v_admin_id,
    'S15_Delta Cancelled',
    'S15 Delta PG',
    '9 Banjara Hills',
    'Hyderabad',
    'Telangana',
    '500034',
    '+919866600099',
    'Delta Owner'
  );
  PERFORM public.admin_cancel_pending_owner_registration(
    v_admin_id,
    (v_b_arch ->> 'registration_id')::uuid,
    'Stage 15A cancelled fixture'
  );

  -- Subscriptions across Businesses A, B, C, D
  v_sub_active := public.admin_create_subscription(
    v_admin_id,
    (v_b_active ->> 'business_id')::uuid,
    'starter_monthly',
    'active',
    CURRENT_DATE - 5,
    CURRENT_DATE + 25,
    NULL,
    false,
    'S15 active sub'
  );

  v_sub_trial := public.admin_create_subscription(
    v_admin_id,
    (v_b_pending ->> 'business_id')::uuid,
    'trial_14d',
    'trial',
    NULL,
    NULL,
    14,
    true,
    'S15 trial sub'
  );

  -- Stored active but end_date < CURRENT_DATE => dynamically expired!
  v_sub_expired := public.admin_create_subscription(
    v_admin_id,
    (v_b_susp ->> 'business_id')::uuid,
    'starter_monthly',
    'active',
    CURRENT_DATE - 31,
    CURRENT_DATE - 1,
    NULL,
    false,
    'S15 clock-expired sub'
  );

  v_sub_susp := public.admin_create_subscription(
    v_admin_id,
    (v_b_arch ->> 'business_id')::uuid,
    'growth_annual',
    'suspended',
    NULL,
    NULL,
    NULL,
    false,
    'S15 suspended sub'
  );

  -- Payments across verification statuses
  v_pay_pending := public.admin_record_subscription_payment(
    v_admin_id,
    (v_sub_active ->> 'subscription_id')::uuid,
    99900,
    CURRENT_DATE,
    'upi',
    'S15-UTR-PEND-01',
    NULL,
    NULL,
    'pending_verification',
    'Awaiting admin check'
  );
  v_pay_recorded := public.admin_record_subscription_payment(
    v_admin_id,
    (v_sub_active ->> 'subscription_id')::uuid,
    99900,
    CURRENT_DATE - 1,
    'bank_transfer',
    'S15-UTR-REC-02',
    NULL,
    NULL,
    'recorded',
    'Recorded offline transfer'
  );
  v_pay_verified := public.admin_record_subscription_payment(
    v_admin_id,
    (v_sub_active ->> 'subscription_id')::uuid,
    99900,
    CURRENT_DATE - 5,
    'upi',
    'S15-UTR-VER-03',
    NULL,
    NULL,
    'pending_verification',
    'Verified payment'
  );
  PERFORM public.admin_verify_subscription_payment(
    v_admin_id,
    (v_pay_verified ->> 'payment_id')::uuid,
    true,
    NULL,
    'Confirmed on bank statement'
  );
  v_pay_rejected := public.admin_record_subscription_payment(
    v_admin_id,
    (v_sub_expired ->> 'subscription_id')::uuid,
    99900,
    CURRENT_DATE - 2,
    'upi',
    'S15-UTR-REJ-04',
    NULL,
    NULL,
    'pending_verification',
    'Bad UTR'
  );
  PERFORM public.admin_reject_or_reverse_subscription_payment(
    v_admin_id,
    (v_pay_rejected ->> 'payment_id')::uuid,
    'rejected',
    'Invalid transaction reference'
  );

  PERFORM pg_catalog.set_config('binro_test.s15_b_active', v_b_active ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_r_active', v_b_active ->> 'registration_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_p1', v_b_active ->> 'property_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_p2', v_prop2 ->> 'property_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_b_pending', v_b_pending ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_r_pending', v_b_pending ->> 'registration_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_b_susp', v_b_susp ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_r_susp', v_b_susp ->> 'registration_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_b_arch', v_b_arch ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_sub_active', v_sub_active ->> 'subscription_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_sub_expired', v_sub_expired ->> 'subscription_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_pay_pending', v_pay_pending ->> 'payment_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15_pay_verified', v_pay_verified ->> 'payment_id', true);
END
$s15_seed_fixtures$;

-- Owner A and Owner C claim their businesses via real authenticated phone flow
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d5010000-0000-0000-0000-000000000005","role":"authenticated"}';
SELECT public.claim_pending_owner_business(
  pg_catalog.current_setting('binro_test.s15_r_active', true)::uuid,
  'Asha Owner'
);

SET LOCAL "request.jwt.claims" = '{"sub":"d5010000-0000-0000-0000-000000000007","role":"authenticated"}';
SELECT public.claim_pending_owner_business(
  pg_catalog.current_setting('binro_test.s15_r_susp', true)::uuid,
  'Chitra Owner'
);

-- Admin suspends Business C
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';
SELECT public.admin_update_business_status(
  'd5000000-0000-0000-0000-000000000001',
  pg_catalog.current_setting('binro_test.s15_b_susp', true)::uuid,
  'suspended',
  'Compliance hold'
);

-- ----------------------------------------------------------------------------
-- 5. Strict Read-Only Guarantee Verification (39..40)
-- ----------------------------------------------------------------------------

RESET ROLE;
RESET "request.jwt.claims";

SELECT pg_catalog.set_config(
  'binro_test.s15_counts_before_reads',
  (
    SELECT
      (SELECT count(*)::text FROM public.businesses) || '|' ||
      (SELECT count(*)::text FROM public.properties) || '|' ||
      (SELECT count(*)::text FROM public.pending_owner_registrations) || '|' ||
      (SELECT count(*)::text FROM public.subscriptions) || '|' ||
      (SELECT count(*)::text FROM public.subscription_payments) || '|' ||
      (SELECT count(*)::text FROM app_private.internal_admins) || '|' ||
      (SELECT count(*)::text FROM app_private.platform_audit_logs)
  ),
  true
);

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s15_exercise_all_reads$
DECLARE
  v_dummy jsonb;
BEGIN
  PERFORM * FROM public.admin_get_internal_admin_by_auth_user('d5010000-0000-0000-0000-000000000001');
  v_dummy := public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000001');
  PERFORM * FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', 'S15_', NULL, 50, 0);
  v_dummy := public.admin_get_business_detail(
    'd5000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid
  );
  PERFORM * FROM public.admin_list_pending_owner_registrations('d5000000-0000-0000-0000-000000000001', NULL, 'S15_', 50, 0);
  PERFORM * FROM public.admin_list_subscription_plans('d5000000-0000-0000-0000-000000000001', true);
  PERFORM * FROM public.admin_list_subscriptions(
    'd5000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid,
    NULL,
    50,
    0
  );
  PERFORM * FROM public.admin_list_subscription_payments(
    'd5000000-0000-0000-0000-000000000001',
    NULL,
    pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid,
    NULL,
    50,
    0
  );
END
$s15_exercise_all_reads$;

RESET ROLE;
RESET "request.jwt.claims";

-- 39
SELECT is(
  (
    SELECT
      (SELECT count(*)::text FROM public.businesses) || '|' ||
      (SELECT count(*)::text FROM public.properties) || '|' ||
      (SELECT count(*)::text FROM public.pending_owner_registrations) || '|' ||
      (SELECT count(*)::text FROM public.subscriptions) || '|' ||
      (SELECT count(*)::text FROM public.subscription_payments) || '|' ||
      (SELECT count(*)::text FROM app_private.internal_admins) || '|' ||
      (SELECT count(*)::text FROM app_private.platform_audit_logs)
  ),
  pg_catalog.current_setting('binro_test.s15_counts_before_reads', true),
  'Executing all 8 Stage 15A RPCs performs zero mutations across business, subscription, admin, and audit tables'
);

-- 40
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT is(
  (
    SELECT (public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000001') ? 'generated_at')
  ),
  true,
  'admin_get_portal_overview includes generated_at timestamp'
);

-- ----------------------------------------------------------------------------
-- 6. Portal Overview Accurate Delta Verification (41..42)
-- ----------------------------------------------------------------------------

-- 41
SELECT is(
  (
    WITH base AS (
      SELECT pg_catalog.current_setting('binro_test.s15_base_overview', true)::jsonb AS j
    ),
    curr AS (
      SELECT public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000001') AS j
    )
    SELECT
      ((curr.j ->> 'total_businesses')::bigint - (base.j ->> 'total_businesses')::bigint)::text || '|' ||
      ((curr.j ->> 'pending_owner_businesses')::bigint - (base.j ->> 'pending_owner_businesses')::bigint)::text || '|' ||
      ((curr.j ->> 'active_businesses')::bigint - (base.j ->> 'active_businesses')::bigint)::text || '|' ||
      ((curr.j ->> 'suspended_businesses')::bigint - (base.j ->> 'suspended_businesses')::bigint)::text || '|' ||
      ((curr.j ->> 'archived_businesses')::bigint - (base.j ->> 'archived_businesses')::bigint)::text || '|' ||
      ((curr.j ->> 'pending_owner_onboarding')::bigint - (base.j ->> 'pending_owner_onboarding')::bigint)::text
    FROM base, curr
  ),
  '4|1|1|1|1|1',
  'admin_get_portal_overview business and pending onboarding count deltas match controlled fixtures exactly'
);

-- 42
SELECT is(
  (
    WITH base AS (
      SELECT pg_catalog.current_setting('binro_test.s15_base_overview', true)::jsonb AS j
    ),
    curr AS (
      SELECT public.admin_get_portal_overview('d5000000-0000-0000-0000-000000000001') AS j
    )
    SELECT
      ((curr.j ->> 'active_subscriptions')::bigint - (base.j ->> 'active_subscriptions')::bigint)::text || '|' ||
      ((curr.j ->> 'trial_subscriptions')::bigint - (base.j ->> 'trial_subscriptions')::bigint)::text || '|' ||
      ((curr.j ->> 'expired_subscriptions')::bigint - (base.j ->> 'expired_subscriptions')::bigint)::text || '|' ||
      ((curr.j ->> 'suspended_subscriptions')::bigint - (base.j ->> 'suspended_subscriptions')::bigint)::text || '|' ||
      ((curr.j ->> 'payments_awaiting_verification')::bigint - (base.j ->> 'payments_awaiting_verification')::bigint)::text
    FROM base, curr
  ),
  '1|1|1|1|2',
  'admin_get_portal_overview subscription (including clock-expired) and awaiting-verification payment deltas match fixtures'
);

-- ----------------------------------------------------------------------------
-- 7. Business Directory & Business Detail Verification (43..50)
-- ----------------------------------------------------------------------------

-- 43
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', 'S15_Alpha Living 100%', NULL, 50, 0)
  ),
  1,
  'admin_list_businesses returns 1 deduplicated business row even when business owns 2 properties'
);

-- 44
SELECT is(
  (
    SELECT
      property_count::text || '|' ||
      active_property_count::text || '|' ||
      status || '|' ||
      owner_full_name || '|' ||
      effective_subscription_status || '|' ||
      access_policy || '|' ||
      plan_code
    FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', 'S15_Alpha Living 100%', 'active', 50, 0)
  ),
  '2|2|active|Asha Owner|active|full_access|starter_monthly',
  'admin_list_businesses returns accurate property counts, owner name, and subscription entitlement summary'
);

-- 45: LIKE wildcard characters (% and _) are escaped safely and do not match unrelated businesses
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', '100%', NULL, 50, 0)
    WHERE name LIKE 'S15_%'
  ),
  1,
  'admin_list_businesses escapes % wildcard literally instead of matching all businesses'
);

-- 46: Deterministic pagination (total_count = 4 for S15_, limit = 2, offset = 2 returns 2 distinct non-overlapping rows)
SELECT is(
  (
    WITH page1 AS (
      SELECT id, total_count
      FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', 'S15_', NULL, 2, 0)
    ),
    page2 AS (
      SELECT id, total_count
      FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', 'S15_', NULL, 2, 2)
    )
    SELECT
      (SELECT count(*)::int FROM page1)::text || '|' ||
      (SELECT count(*)::int FROM page2)::text || '|' ||
      (SELECT count(*)::int FROM (SELECT id FROM page1 INTERSECT SELECT id FROM page2) x)::text || '|' ||
      (SELECT max(total_count)::text FROM page1)
  ),
  '2|2|0|4',
  'admin_list_businesses paginates deterministically without page overlap'
);

-- 47
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', NULL, 'bogus_status')$$,
  '23514',
  NULL,
  'admin_list_businesses rejects invalid status filter with 23514'
);

-- 48
SELECT is(
  (
    WITH d AS (
      SELECT public.admin_get_business_detail(
        'd5000000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid
      ) AS payload
    )
    SELECT
      (payload -> 'business' ->> 'name') || '|' ||
      (payload -> 'owner' ->> 'full_name') || '|' ||
      (payload -> 'entitlement' ->> 'access_policy') || '|' ||
      pg_catalog.jsonb_array_length(payload -> 'properties')::text || '|' ||
      (
        SELECT pg_catalog.string_agg(elem ->> 'name', ',' ORDER BY elem ->> 'name')
        FROM pg_catalog.jsonb_array_elements(payload -> 'properties') AS elem
      ) || '|' ||
      pg_catalog.jsonb_array_length(payload -> 'pending_registrations')::text || '|' ||
      (payload -> 'latest_subscription' ->> 'plan_code')
    FROM d
  ),
  'S15_Alpha Living 100%|Asha Owner|full_access|2|S15 Alpha Wing 1,S15 Alpha Wing 2|1|starter_monthly',
  'admin_get_business_detail returns business, owner, entitlement, linked properties, registrations, and subscription'
);

-- 49
SELECT throws_ok(
  $$SELECT public.admin_get_business_detail('d5000000-0000-0000-0000-000000000001', 'd5990000-0000-0000-0000-000000000888')$$,
  '23503',
  NULL,
  'admin_get_business_detail raises 23503 when target business does not exist'
);

-- 50
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_list_businesses('d5000000-0000-0000-0000-000000000001', 'Jaipur', 'active', 50, 0)
    WHERE id = pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid
  ),
  1,
  'admin_list_businesses matches businesses by linked property city'
);

-- ----------------------------------------------------------------------------
-- 8. Pending Owner Registrations Directory (51..53)
-- ----------------------------------------------------------------------------

-- 51
SELECT is(
  (
    SELECT
      status || '|' ||
      onboarding_channel || '|' ||
      pending_phone_e164 || '|' ||
      primary_property_name || '|' ||
      property_count::text
    FROM public.admin_list_pending_owner_registrations(
      'd5000000-0000-0000-0000-000000000001',
      'onboarding_sent',
      '+919866600002',
      50,
      0
    )
  ),
  'onboarding_sent|whatsapp_link|+919866600002|S15 Beta PG|1',
  'admin_list_pending_owner_registrations filters by status and search and returns primary property details'
);

-- 52
SELECT is(
  (
    SELECT count(*)::int || '|' || COALESCE(max(total_count)::text, '0')
    FROM public.admin_list_pending_owner_registrations(
      'd5000000-0000-0000-0000-000000000001',
      'accepted',
      'S15_',
      50,
      0
    )
  ),
  '2|2',
  'admin_list_pending_owner_registrations accurately lists accepted registrations'
);

-- 53
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_pending_owner_registrations('d5000000-0000-0000-0000-000000000001', 'bad_status')$$,
  '23514',
  NULL,
  'admin_list_pending_owner_registrations rejects invalid status filter with 23514'
);

-- ----------------------------------------------------------------------------
-- 9. Subscription Plans & Subscriptions Listing (54..58)
-- ----------------------------------------------------------------------------

-- 54
SELECT is(
  (
    SELECT pg_catalog.string_agg(code || ':' || price_paise::text || ':' || billing_duration_days::text, ',' ORDER BY code)
    FROM public.admin_list_subscription_plans('d5000000-0000-0000-0000-000000000001', true)
    WHERE code IN ('trial_14d', 'starter_monthly', 'growth_annual')
  ),
  'growth_annual:999900:365,starter_monthly:99900:30,trial_14d:0:14',
  'admin_list_subscription_plans returns seeded plans with exact INR paise pricing and durations'
);

-- 55
SELECT is(
  (
    SELECT bool_and(is_active)
    FROM public.admin_list_subscription_plans('d5000000-0000-0000-0000-000000000001', false)
  ),
  true,
  'admin_list_subscription_plans respects p_include_inactive = false'
);

-- 56
SELECT is(
  (
    SELECT
      status || '|' ||
      effective_status || '|' ||
      is_effectively_expired::text || '|' ||
      plan_code
    FROM public.admin_list_subscriptions(
      'd5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15_b_susp', true)::uuid,
      'active',
      50,
      0
    )
  ),
  'active|suspended|true|starter_monthly',
  'admin_list_subscriptions surfaces stored active status, suspended business effective_status, and is_effectively_expired = true'
);

-- 57
SELECT is(
  (
    SELECT
      status || '|' ||
      effective_status || '|' ||
      is_effectively_expired::text || '|' ||
      plan_code
    FROM public.admin_list_subscriptions(
      'd5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid,
      NULL,
      50,
      0
    )
  ),
  'active|active|false|starter_monthly',
  'admin_list_subscriptions accurately reports live active subscription'
);

-- 58
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscriptions('d5000000-0000-0000-0000-000000000001', NULL, 'bad_sub_status')$$,
  '23514',
  NULL,
  'admin_list_subscriptions rejects invalid status filter with 23514'
);

-- ----------------------------------------------------------------------------
-- 10. Subscription Payments Listing, Audit Logs & Stage 14 Continuity (59..64)
-- ----------------------------------------------------------------------------

-- 59
SELECT is(
  (
    SELECT
      verification_status || '|' ||
      amount_paise::text || '|' ||
      payment_method || '|' ||
      transaction_reference || '|' ||
      recorded_by_admin_name || '|' ||
      (verified_by_admin_name IS NULL)::text
    FROM public.admin_list_subscription_payments(
      'd5000000-0000-0000-0000-000000000001',
      'pending_verification',
      pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid,
      pg_catalog.current_setting('binro_test.s15_sub_active', true)::uuid,
      50,
      0
    )
  ),
  'pending_verification|99900|upi|S15-UTR-PEND-01|Stage 15 Active Admin|true',
  'admin_list_subscription_payments filters pending_verification payments with admin recorder attribution'
);

-- 60
SELECT is(
  (
    SELECT
      verification_status || '|' ||
      transaction_reference || '|' ||
      verified_by_admin_name || '|' ||
      (verified_at IS NOT NULL)::text
    FROM public.admin_list_subscription_payments(
      'd5000000-0000-0000-0000-000000000001',
      'verified',
      pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid,
      NULL,
      50,
      0
    )
  ),
  'verified|S15-UTR-VER-03|Stage 15 Active Admin|true',
  'admin_list_subscription_payments returns verification details for verified payments'
);

-- 61
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_list_subscription_payments(
      'd5000000-0000-0000-0000-000000000001',
      'rejected',
      pg_catalog.current_setting('binro_test.s15_b_susp', true)::uuid,
      NULL,
      50,
      0
    )
  ),
  1,
  'admin_list_subscription_payments filters rejected payments accurately'
);

-- 62
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_subscription_payments('d5000000-0000-0000-0000-000000000001', 'bad_pay_status')$$,
  '23514',
  NULL,
  'admin_list_subscription_payments rejects invalid verification status filter with 23514'
);

-- 63
SELECT is(
  (
    SELECT count(*)::int >= 3
    FROM public.admin_list_platform_audit_logs(
      'd5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15_b_active', true)::uuid,
      NULL,
      50,
      0
    )
  ),
  true,
  'Existing public.admin_list_platform_audit_logs continues returning Stage 14 immutable audit logs'
);

-- 64: Stage 14 write RPC remains fully operational without regression
SELECT is(
  (
    SELECT (public.admin_create_business_with_owner(
      'd5000000-0000-0000-0000-000000000001',
      'S15_Continuity Check Group',
      'S15 Continuity PG',
      '1 MG Road',
      'Bengaluru',
      'Karnataka',
      '560001',
      '+919866600088'
    )) ->> 'business_status'
  ),
  'pending_owner',
  'Existing Stage 14 admin write RPCs remain intact and operational alongside Stage 15A read APIs'
);

SELECT * FROM finish();

ROLLBACK;
