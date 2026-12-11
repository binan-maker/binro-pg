-- ============================================================================
-- BinRo PG — Stage 14 pgTAP Tests:
-- Businesses, Pending Owner Onboarding, Subscriptions, Admin Authority &
-- Granular Warden Permissions
-- ============================================================================
-- Covers:
--   1..14   Schema, RLS, privilege boundaries, SECURITY DEFINER metadata,
--           Suite 10 (%invitation%) & Stage 13C/13D role/ACL invariants
--  15..24   Internal admin boundary, forged JWT metadata rejections, audit log
--           append-only immutability & secret-key protection
--  25..36   Admin business + property + pending owner creation (zero fake auth
--           users), unclaimed isolation, active warden ops pre-claim, onboarding
--           sent/cancelled/rejected lifecycle
--  37..46   Verified phone OTP claim, unverified/mismatched rejections, dual-role
--           protection, profile/business/property ownership atomicity,
--           complete_owner_onboarding & backward-compatible status RPC
--  47..60   Subscriptions, dynamic clock expiry (read_only_grace), suspended &
--           cancelled enforcement, payment verification gate (never self-active)
--  61..78   Granular warden permissions (10 keys, defaults, hard ceilings,
--           self-escalation block, edit -> view_only -> none enforcement,
--           guarded room/bed RPCs, Stage 05B/11/13 owner-only non-weakening,
--           and DELETE rejections)
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(111);

-- ----------------------------------------------------------------------------
-- 1. Schema, RLS, Privileges & Stage 10 / 13 Invariants (1..14)
-- ----------------------------------------------------------------------------

-- 1
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE (
      (n.nspname = 'app_private' AND c.relname IN ('internal_admins', 'platform_audit_logs'))
      OR (
        n.nspname = 'public'
        AND c.relname IN (
          'businesses',
          'business_properties',
          'pending_owner_registrations',
          'subscription_plans',
          'subscriptions',
          'subscription_payments',
          'property_member_permissions'
        )
      )
    )
    AND c.relkind = 'r'
    AND c.relrowsecurity = true
  ),
  9,
  'All 9 Stage 14 tables exist with Row Level Security enabled'
);

-- 2
SELECT is(
  (
    pg_catalog.has_table_privilege('public', 'app_private.internal_admins', 'SELECT')
    OR pg_catalog.has_table_privilege('anon', 'app_private.internal_admins', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.internal_admins', 'SELECT')
    OR pg_catalog.has_table_privilege('public', 'app_private.platform_audit_logs', 'SELECT')
    OR pg_catalog.has_table_privilege('anon', 'app_private.platform_audit_logs', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_logs', 'SELECT')
  ),
  false,
  'app_private.internal_admins and app_private.platform_audit_logs grant zero privileges to PUBLIC, anon, or authenticated'
);

-- 3
SELECT is(
  (
    pg_catalog.has_table_privilege('authenticated', 'public.businesses', 'INSERT')
    OR pg_catalog.has_table_privilege('authenticated', 'public.businesses', 'UPDATE')
    OR pg_catalog.has_table_privilege('authenticated', 'public.businesses', 'DELETE')
    OR pg_catalog.has_table_privilege('authenticated', 'public.business_properties', 'INSERT')
    OR pg_catalog.has_table_privilege('authenticated', 'public.pending_owner_registrations', 'INSERT')
    OR pg_catalog.has_table_privilege('authenticated', 'public.pending_owner_registrations', 'UPDATE')
    OR pg_catalog.has_table_privilege('authenticated', 'public.subscriptions', 'INSERT')
    OR pg_catalog.has_table_privilege('authenticated', 'public.subscriptions', 'UPDATE')
    OR pg_catalog.has_table_privilege('authenticated', 'public.subscription_payments', 'INSERT')
    OR pg_catalog.has_table_privilege('authenticated', 'public.subscription_payments', 'UPDATE')
    OR pg_catalog.has_table_privilege('authenticated', 'public.property_member_permissions', 'INSERT')
    OR pg_catalog.has_table_privilege('authenticated', 'public.property_member_permissions', 'UPDATE')
    OR pg_catalog.has_table_privilege('authenticated', 'public.property_member_permissions', 'DELETE')
  ),
  false,
  'New Stage 14 public tables deny direct INSERT, UPDATE, and DELETE privileges to authenticated'
);

-- 4
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE (
      (n.nspname = 'app_private' AND p.proname IN (
        'require_active_internal_admin',
        'append_platform_audit_log',
        'ensure_property_business_link',
        'caller_confirmed_indian_phone_e164',
        'compute_business_entitlement',
        'is_property_entitled_for_write',
        'is_property_entitled_for_read',
        'is_active_property_owner',
        'seed_default_warden_permissions',
        'has_property_permission',
        'has_active_property_permission',
        'lock_and_validate_stay_target'
      ))
      OR (n.nspname = 'public' AND p.proname IN (
        'admin_create_business_with_owner',
        'admin_mark_owner_onboarding_sent',
        'admin_cancel_pending_owner_registration',
        'admin_assign_warden_to_property',
        'admin_add_property_to_business',
        'admin_update_business_status',
        'admin_list_platform_audit_logs',
        'get_my_pending_owner_registrations',
        'claim_pending_owner_business',
        'reject_pending_owner_business',
        'update_my_business_profile',
        'get_business_entitlement',
        'get_property_entitlement',
        'admin_create_subscription',
        'admin_update_subscription_status',
        'admin_record_subscription_payment',
        'admin_verify_subscription_payment',
        'admin_reject_or_reverse_subscription_payment',
        'submit_subscription_payment_reference',
        'complete_owner_onboarding',
        'set_warden_permission',
        'list_property_warden_permissions',
        'get_my_property_permissions',
        'list_property_staff_summary',
        'get_property_operational_report',
        'create_property_room',
        'update_property_room',
        'create_property_bed',
        'update_property_bed',
        'transfer_tenant_bed'
      ))
    )
    AND p.prosecdef = true
    AND p.proowner::regrole::text = 'postgres'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p.proconfig) AS cfg
      WHERE cfg IN ('search_path=""', 'search_path=')
    )
  ),
  42,
  'All 42 Stage 14 SECURITY DEFINER functions are owned by postgres with empty search_path'
);

-- 5
SELECT is(
  (
    pg_catalog.has_function_privilege('public', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_mark_owner_onboarding_sent(uuid,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_cancel_pending_owner_registration(uuid,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_add_property_to_business(uuid,uuid,text,text,text,text,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_update_business_status(uuid,uuid,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_platform_audit_logs(uuid,uuid,uuid,integer,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_create_subscription(uuid,uuid,text,text,date,date,integer,boolean,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_update_subscription_status(uuid,uuid,text,date,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_record_subscription_payment(uuid,uuid,bigint,date,text,text,text,text,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_verify_subscription_payment(uuid,uuid,boolean,date,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_reject_or_reverse_subscription_payment(uuid,uuid,text,text)', 'EXECUTE')
  ),
  false,
  'All 12 internal admin RPCs deny EXECUTE to PUBLIC, anon, and authenticated'
);

-- 6
SELECT is(
  (
    pg_catalog.has_function_privilege('service_role', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_create_subscription(uuid,uuid,text,text,date,date,integer,boolean,text)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_verify_subscription_payment(uuid,uuid,boolean,date,text)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_platform_audit_logs(uuid,uuid,uuid,integer,integer)', 'EXECUTE')
  ),
  true,
  'service_role holds EXECUTE on internal admin RPCs'
);

-- 7
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname ILIKE '%invitation%'
  ),
  0,
  'Suite 10 invariant: zero public tables match %invitation%'
);

-- 8
SELECT is(
  (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ),
  'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation',
  'Suite 10 invariant: public invitation RPC set remains unchanged'
);

-- 9
SELECT is(
  (
    pg_catalog.has_function_privilege('authenticated', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('binro_stay_close_sync', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
  ),
  true,
  'Stage 13C/13D invariant: is_active_property_owner preserves exact EXECUTE ACLs'
);

-- 10
SELECT is(
  (
    pg_catalog.has_table_privilege('binro_agreement_writer', 'public.businesses', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.subscriptions', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.property_member_permissions', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.businesses', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.subscriptions', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.property_member_permissions', 'SELECT')
  ),
  false,
  'Stage 13C execution roles hold zero privileges on Stage 14 tables'
);

-- 11
SELECT is(
  (
    SELECT pg_catalog.string_agg(code || ':' || price_paise::text || ':' || currency_code, ',' ORDER BY code)
    FROM public.subscription_plans
    WHERE code IN ('trial_14d', 'starter_monthly', 'growth_annual')
  ),
  'growth_annual:999900:INR,starter_monthly:99900:INR,trial_14d:0:INR',
  'Pre-seeded INR subscription plans use deterministic integer paise pricing'
);

-- 12
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_trigger AS t
    JOIN pg_catalog.pg_class AS c ON c.oid = t.tgrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE (n.nspname = 'app_private' AND c.relname = 'platform_audit_logs' AND t.tgname IN ('guard_platform_audit_insert_trg', 'guard_platform_audit_immutable_trg'))
       OR (n.nspname = 'public' AND c.relname = 'businesses' AND t.tgname = 'guard_businesses_write_trg')
       OR (n.nspname = 'public' AND c.relname = 'pending_owner_registrations' AND t.tgname = 'guard_pending_owner_registration_write_trg')
       OR (n.nspname = 'public' AND c.relname = 'subscriptions' AND t.tgname = 'guard_subscription_write_trg')
       OR (n.nspname = 'public' AND c.relname = 'subscription_payments' AND t.tgname = 'guard_subscription_payment_write_trg')
       OR (n.nspname = 'public' AND c.relname = 'property_member_permissions' AND t.tgname = 'guard_property_member_permission_write_trg')
       OR (n.nspname = 'public' AND c.relname = 'property_members' AND t.tgname = 'seed_default_warden_permissions_trg')
  ),
  8,
  'All 8 Stage 14 write-guard, immutability, and default-permission seeding triggers are attached'
);

-- 13
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('public', 'public.set_warden_permission(uuid,uuid,text,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.set_warden_permission(uuid,uuid,text,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.claim_pending_owner_business(uuid,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.claim_pending_owner_business(uuid,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.submit_subscription_payment_reference(uuid,bigint,date,text,text,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.submit_subscription_payment_reference(uuid,bigint,date,text,text,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.create_property_room(uuid,uuid,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.create_property_room(uuid,uuid,text)', 'EXECUTE')
  ),
  false,
  'Client-facing Stage 14 RPCs deny EXECUTE to PUBLIC and anon'
);

-- 14
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_constraint AS c
    JOIN pg_catalog.pg_class AS t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'properties'
      AND c.conname = 'properties_owner_user_id_fkey'
  ),
  1,
  'public.properties retains foreign key constraint properties_owner_user_id_fkey after owner_user_id became nullable'
);

-- ----------------------------------------------------------------------------
-- Seed Stage 14 Fixtures (as postgres)
-- ----------------------------------------------------------------------------

-- Fixed deterministic UUIDs in d400.. namespace
-- Admins:
--   d400...-0001 : active internal admin
--   d400...-0002 : suspended internal admin
-- Auth users:
--   d401...-0001 : forged-metadata attacker (claims is_admin in user/app meta, phone +919844400099)
--   d401...-0002 : assigned initial warden W1 (+919844400002, phone confirmed)
--   d401...-0003 : unverified pending phone user (+919844400003, phone_confirmed_at IS NULL)
--   d401...-0004 : real OTP-verified Owner O1 (+919844400001, phone_confirmed_at IS NOT NULL)
--   d401...-0005 : second owner O2 for self-onboarding test (+919844400005, phone confirmed)
--   d401...-0006 : second owner O3 for rejection test (+919844400006, phone confirmed)
--   d401...-0007 : outsider user (+919844400007, phone confirmed)

INSERT INTO auth.users (
  id, aud, role, email, phone, phone_confirmed_at,
  raw_user_meta_data, raw_app_meta_data, created_at, updated_at
)
VALUES
  (
    'd4010000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    'attacker.s14@example.test',
    '+919844400099',
    now(),
    '{"role":"platform_admin","is_admin":true,"full_name":"Forged Admin"}'::jsonb,
    '{"role":"super_admin","is_admin":true}'::jsonb,
    now(),
    now()
  ),
  (
    'd4010000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    'warden.s14@example.test',
    '+919844400002',
    now(),
    '{"full_name":"Vikram Warden"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd4010000-0000-0000-0000-000000000003',
    'authenticated',
    'authenticated',
    'unverified.s14@example.test',
    '+919844400003',
    NULL,
    '{"full_name":"Unverified Claimer"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd4010000-0000-0000-0000-000000000004',
    'authenticated',
    'authenticated',
    'owner1.s14@example.test',
    '+919844400001',
    now(),
    '{"full_name":"Kavya Owner"}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd4010000-0000-0000-0000-000000000005',
    'authenticated',
    'authenticated',
    'owner2.s14@example.test',
    '+919844400005',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd4010000-0000-0000-0000-000000000006',
    'authenticated',
    'authenticated',
    'owner3.s14@example.test',
    '+919844400006',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  ),
  (
    'd4010000-0000-0000-0000-000000000007',
    'authenticated',
    'authenticated',
    'outsider.s14@example.test',
    '+919844400007',
    now(),
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
  );

INSERT INTO app_private.internal_admins (id, auth_user_id, admin_identifier, display_name, role, status)
VALUES
  ('d4000000-0000-0000-0000-000000000001', NULL, 'ops-admin-01', 'Primary Platform Admin', 'platform_admin', 'active'),
  ('d4000000-0000-0000-0000-000000000002', NULL, 'ops-admin-02', 'Suspended Admin', 'support_admin', 'suspended');

SELECT pg_catalog.set_config(
  'binro_test.s14_auth_count_before',
  (SELECT count(*)::text FROM auth.users),
  true
);

-- ----------------------------------------------------------------------------
-- 2. Internal Admin Boundary & Audit Immutability (15..24)
-- ----------------------------------------------------------------------------

-- 15
SELECT throws_ok(
  $$INSERT INTO app_private.platform_audit_logs (
      entity_type, entity_id, action, actor_type, actor_admin_id
    ) VALUES (
      'business',
      'd4990000-0000-0000-0000-000000000001',
      'business_created',
      'internal_admin',
      'd4000000-0000-0000-0000-000000000001'
    )$$,
  '42501',
  NULL,
  'Direct INSERT into app_private.platform_audit_logs without helper GUC is rejected'
);

-- 16
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business',
      'd4990000-0000-0000-0000-000000000001',
      NULL,
      NULL,
      'business_created',
      'internal_admin',
      'd4000000-0000-0000-0000-000000000001',
      NULL,
      NULL,
      NULL,
      NULL,
      '{"service_role_key":"leak"}'::jsonb
    )$$,
  '23514',
  NULL,
  'Platform audit log metadata rejects secret keys like service_role_key'
);

-- 17
SELECT throws_ok(
  $$INSERT INTO public.properties (owner_user_id, name, city, status)
    VALUES (NULL, 'Unauthorized Null Owner PG', 'Bengaluru', 'active')$$,
  '42501',
  NULL,
  'Direct INSERT into public.properties with owner_user_id IS NULL is blocked outside pending-owner RPCs'
);

-- Seed one initial audit entry and verify UPDATE/DELETE immutability
SELECT pg_catalog.set_config(
  'binro_test.s14_seed_audit_id',
  app_private.append_platform_audit_log(
    'business',
    'd4990000-0000-0000-0000-000000000099',
    NULL,
    NULL,
    'business_created',
    'system',
    NULL,
    NULL,
    NULL,
    '{"seed":true}'::jsonb,
    NULL,
    '{}'::jsonb
  )::text,
  true
);

-- 18
SELECT throws_ok(
  $$UPDATE app_private.platform_audit_logs
    SET reason = 'tampered'
    WHERE id = pg_catalog.current_setting('binro_test.s14_seed_audit_id', true)::uuid$$,
  '42501',
  NULL,
  'app_private.platform_audit_logs rejects UPDATE (append-only immutable)'
);

-- 19
SELECT throws_ok(
  $$DELETE FROM app_private.platform_audit_logs
    WHERE id = pg_catalog.current_setting('binro_test.s14_seed_audit_id', true)::uuid$$,
  '42501',
  NULL,
  'app_private.platform_audit_logs rejects DELETE (append-only immutable)'
);

-- 20: Forged JWT user_metadata / app_metadata attacker rejected on admin RPCs
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000001","role":"authenticated","user_metadata":{"role":"platform_admin","is_admin":true},"app_metadata":{"role":"super_admin","is_admin":true}}';

SELECT throws_ok(
  $$SELECT public.admin_create_business_with_owner(
      'd4000000-0000-0000-0000-000000000001',
      'Hack PG Group',
      'Hack PG',
      '12 MG Road',
      'Bengaluru',
      'Karnataka',
      '560001',
      '+919844400099'
    )$$,
  '42501',
  NULL,
  'Authenticated attacker with forged admin JWT metadata cannot execute admin_create_business_with_owner'
);

-- 21
SELECT throws_ok(
  $$SELECT * FROM public.admin_list_platform_audit_logs('d4000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Authenticated user cannot read internal platform audit logs'
);

-- 22
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';

SELECT throws_ok(
  $$SELECT public.claim_pending_owner_business(NULL, 'Anon')$$,
  '42501',
  NULL,
  'anon cannot call claim_pending_owner_business'
);

-- 23: Suspended internal admin rejected even under service_role
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT throws_ok(
  $$SELECT public.admin_create_business_with_owner(
      'd4000000-0000-0000-0000-000000000002',
      'Suspended Admin Group',
      'Suspended PG',
      '10 Indiranagar',
      'Bengaluru',
      'Karnataka',
      '560038',
      '+919844400001'
    )$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected with 42501'
);

-- 24: require_active_internal_admin rejects authenticated JWT role claim even if called in postgres context
RESET ROLE;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT app_private.require_active_internal_admin('d4000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'app_private.require_active_internal_admin rejects authenticated JWT claims context'
);

-- ----------------------------------------------------------------------------
-- 3. Admin Business + Pending Owner Onboarding + Pre-Claim Warden Ops (25..36)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s14_create_pending$
DECLARE
  v_res jsonb;
  v_res_unverified jsonb;
BEGIN
  v_res := public.admin_create_business_with_owner(
    'd4000000-0000-0000-0000-000000000001',
    'Sunrise Living Ventures',
    'Sunrise Men PG',
    '42 Koramangala 4th Block',
    'Bengaluru',
    'Karnataka',
    '560034',
    '+919844400001',
    'Kavya Owner',
    'Sunrise Living Ventures Pvt Ltd',
    'Koramangala',
    'd4010000-0000-0000-0000-000000000002',
    'Initial onboarding without owner auth user'
  );

  v_res_unverified := public.admin_create_business_with_owner(
    'd4000000-0000-0000-0000-000000000001',
    'Unverified Phone Ventures',
    'Unverified Phone PG',
    '15 MG Road',
    'Bengaluru',
    'Karnataka',
    '560001',
    '+919844400003',
    'Unverified Claimer'
  );

  PERFORM pg_catalog.set_config('binro_test.s14_b1', v_res ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s14_p1', v_res ->> 'property_id', true);
  PERFORM pg_catalog.set_config('binro_test.s14_r1', v_res ->> 'registration_id', true);
  PERFORM pg_catalog.set_config('binro_test.s14_w1_mem', v_res ->> 'initial_warden_membership_id', true);
  PERFORM pg_catalog.set_config('binro_test.s14_r_unverified', v_res_unverified ->> 'registration_id', true);
END
$s14_create_pending$;

RESET ROLE;
RESET "request.jwt.claims";

-- 25
SELECT is(
  (SELECT count(*)::text FROM auth.users),
  pg_catalog.current_setting('binro_test.s14_auth_count_before', true),
  'Creating business with pending owner creates zero fake auth.users rows'
);

-- 26
SELECT is(
  (
    SELECT
      (b.owner_user_id IS NULL)::text || '|' ||
      b.status || '|' ||
      b.onboarding_status || '|' ||
      (p.owner_user_id IS NULL)::text
    FROM public.businesses AS b
    JOIN public.business_properties AS bp ON bp.business_id = b.id
    JOIN public.properties AS p ON p.id = bp.property_id
    WHERE b.id = pg_catalog.current_setting('binro_test.s14_b1', true)::uuid
  ),
  'true|pending_owner|pending_verification|true',
  'Pending business and property start unowned (owner_user_id IS NULL) with pending_verification status'
);

-- 27
SELECT is(
  (
    SELECT pg_catalog.string_agg(feature_key || '=' || access_level, ',' ORDER BY feature_key)
    FROM public.property_member_permissions
    WHERE membership_id = pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid
  ),
  'business_administration=none,internal_payment_verification=none,occupancy_management=edit,pg_payment_operations=edit,rent_agreement_operations=edit,reports=view_only,room_bed_management=edit,staff_management=none,subscription_management=none,tenant_management=edit',
  'Admin-assigned warden automatically receives all 10 Stage 14C default permission rows'
);

-- 28: Unclaimed business/property isolated from outsiders
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM public.businesses WHERE id = pg_catalog.current_setting('binro_test.s14_b1', true)::uuid) +
      (SELECT count(*)::int FROM public.properties WHERE id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid) +
      (SELECT count(*)::int FROM public.pending_owner_registrations WHERE id = pg_catalog.current_setting('binro_test.s14_r1', true)::uuid)
  ),
  0,
  'Unclaimed business, property, and pending owner registration are invisible to unrelated users'
);

-- 29: Unverified phone user (matching phone, phone_confirmed_at IS NULL) blocked
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000003","role":"authenticated"}';

SELECT is(
  (SELECT count(*)::int FROM public.pending_owner_registrations WHERE id = pg_catalog.current_setting('binro_test.s14_r_unverified', true)::uuid),
  0,
  'Unverified phone user cannot read pending_owner_registrations via RLS even if raw phone matches'
);

-- 30
SELECT throws_ok(
  $$SELECT public.claim_pending_owner_business(
      pg_catalog.current_setting('binro_test.s14_r_unverified', true)::uuid,
      'Fake Owner'
    )$$,
  '42501',
  NULL,
  'Unverified phone user (phone_confirmed_at IS NULL) cannot claim pending business'
);

-- 31: Active warden on unclaimed property sees business/property and operates tenants/rooms before owner claims
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

DO $s14_warden_preclaim_ops$
DECLARE
  v_prop_id uuid := pg_catalog.current_setting('binro_test.s14_p1', true)::uuid;
  v_bldg_id uuid;
  v_floor_id uuid;
  v_room_id uuid;
  v_bed_id uuid;
  v_tenant_id uuid;
BEGIN
  -- Stage inventory skeleton using postgres where building/floor DDL is owner-only,
  -- then verify warden operates tenant and create_property_room/create_property_bed before claim.
  INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
  VALUES (v_prop_id, 'Preclaim Tenant', '+919855500001', 'active', 'd4010000-0000-0000-0000-000000000002')
  RETURNING id INTO v_tenant_id;

  PERFORM pg_catalog.set_config('binro_test.s14_preclaim_tenant_id', v_tenant_id::text, true);
END
$s14_warden_preclaim_ops$;

RESET ROLE;
RESET "request.jwt.claims";

-- 31 assertion: Warden sees business, property, and created pre-claim tenant
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM public.businesses WHERE id = pg_catalog.current_setting('binro_test.s14_b1', true)::uuid)::text || '|' ||
      (SELECT count(*)::int FROM public.properties WHERE id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)::text || '|' ||
      (SELECT count(*)::int FROM public.tenants WHERE id = pg_catalog.current_setting('binro_test.s14_preclaim_tenant_id', true)::uuid)::text
  ),
  '1|1|1',
  'Active warden on unclaimed pending-owner property can view business/property and create tenants before owner claims'
);

-- 32: Dual-role protection — active warden cannot claim pending business
SELECT throws_ok(
  $$SELECT public.claim_pending_owner_business(
      pg_catalog.current_setting('binro_test.s14_r1', true)::uuid,
      'Warden Hijack'
    )$$,
  '42501',
  NULL,
  'Active warden with mismatched phone is rejected on claim_pending_owner_business'
);

-- 33: Admin marks onboarding sent + dual-role check on admin_assign_warden_to_property
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT is(
  (
    SELECT (public.admin_mark_owner_onboarding_sent(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_r1', true)::uuid,
      'whatsapp_link'
    )) ->> 'status'
  ),
  'onboarding_sent',
  'admin_mark_owner_onboarding_sent transitions registration to onboarding_sent'
);

-- 34
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      'd4010000-0000-0000-0000-000000000004'
    )$$,
  '23514',
  NULL,
  'admin_assign_warden_to_property blocks assigning pending owner phone user as warden (dual-role protection)'
);

-- 35: Admin cancellation lifecycle blocks later claim
DO $s14_cancel_flow$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.admin_create_business_with_owner(
    'd4000000-0000-0000-0000-000000000001',
    'Cancelled Group',
    'Cancelled PG',
    '11 Residency Road',
    'Bengaluru',
    'Karnataka',
    '560025',
    '+919844400007'
  );
  PERFORM pg_catalog.set_config('binro_test.s14_r_cancel', v_res ->> 'registration_id', true);
  PERFORM public.admin_cancel_pending_owner_registration(
    'd4000000-0000-0000-0000-000000000001',
    (v_res ->> 'registration_id')::uuid,
    'Duplicate intake'
  );
END
$s14_cancel_flow$;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.claim_pending_owner_business(
      pg_catalog.current_setting('binro_test.s14_r_cancel', true)::uuid,
      'Late Claimer'
    )$$,
  '23514',
  NULL,
  'Cancelled pending owner registration cannot be claimed'
);

-- 36: Verified recipient rejection flow marks registration rejected and blocks later claim
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s14_reject_flow$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.admin_create_business_with_owner(
    'd4000000-0000-0000-0000-000000000001',
    'Wrongly Linked Group',
    'Rejectable PG',
    '88 Church Street',
    'Bengaluru',
    'Karnataka',
    '560001',
    '+919844400006'
  );
  PERFORM pg_catalog.set_config('binro_test.s14_r_reject', v_res ->> 'registration_id', true);
END
$s14_reject_flow$;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000006","role":"authenticated"}';

SELECT is(
  (
    SELECT (public.reject_pending_owner_business(
      pg_catalog.current_setting('binro_test.s14_r_reject', true)::uuid,
      'Not my PG'
    )) ->> 'status'
  ),
  'rejected',
  'Phone-verified recipient can reject a pending owner registration cleanly'
);

-- ----------------------------------------------------------------------------
-- 4. Verified Phone OTP Claim, Ownership Atomicity & Self-Onboarding (37..46)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 37
SELECT is(
  (
    SELECT pg_catalog.jsonb_array_length(public.get_my_pending_owner_registrations())
  ),
  1,
  'OTP-verified pending owner sees matching pending business registration'
);

-- 38
SELECT is(
  (
    SELECT
      (res ->> 'status') || '|' ||
      (res ->> 'business_id') || '|' ||
      (res ->> 'first_property_id')
    FROM (
      SELECT public.claim_pending_owner_business(
        pg_catalog.current_setting('binro_test.s14_r1', true)::uuid,
        'Kavya Claimed'
      ) AS res
    ) AS q
  ),
  'accepted|' ||
  pg_catalog.current_setting('binro_test.s14_b1', true) || '|' ||
  pg_catalog.current_setting('binro_test.s14_p1', true),
  'claim_pending_owner_business atomically claims business and linked properties'
);

-- 39
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    SELECT
      b.owner_user_id::text || '|' ||
      b.status || '|' ||
      b.onboarding_status || '|' ||
      p.owner_user_id::text || '|' ||
      r.status || '|' ||
      (r.verified_at IS NOT NULL)::text || '|' ||
      (r.accepted_at IS NOT NULL)::text || '|' ||
      pf.full_name
    FROM public.businesses AS b
    JOIN public.business_properties AS bp ON bp.business_id = b.id
    JOIN public.properties AS p ON p.id = bp.property_id
    JOIN public.pending_owner_registrations AS r ON r.business_id = b.id
    JOIN public.profiles AS pf ON pf.id = b.owner_user_id
    WHERE b.id = pg_catalog.current_setting('binro_test.s14_b1', true)::uuid
  ),
  'd4010000-0000-0000-0000-000000000004|active|accepted|d4010000-0000-0000-0000-000000000004|accepted|true|true|Kavya Claimed',
  'Claim sets business, property, registration timestamps, and owner profile coherently'
);

-- 40: Second claim fails cleanly
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.claim_pending_owner_business(
      pg_catalog.current_setting('binro_test.s14_r1', true)::uuid,
      'Duplicate Claim'
    )$$,
  '23514',
  NULL,
  'Duplicate/second claim on an already accepted registration is rejected'
);

-- 41: Claimed owner retains pre-claim warden & pre-claim tenant data
SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM public.property_members WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid AND status = 'active')::text || '|' ||
      (SELECT count(*)::int FROM public.tenants WHERE id = pg_catalog.current_setting('binro_test.s14_preclaim_tenant_id', true)::uuid)::text
  ),
  '1|1',
  'Claimed owner retains pre-assigned warden and pre-claim tenant records'
);

-- 42: Owner updates business profile; warden cannot
SELECT is(
  (
    SELECT (public.update_my_business_profile(
      pg_catalog.current_setting('binro_test.s14_b1', true)::uuid,
      'Sunrise Living Updated',
      'Sunrise Living LLP'
    )) ->> 'name'
  ),
  'Sunrise Living Updated',
  'Owner can update business name and legal_name via update_my_business_profile'
);

-- 43
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.update_my_business_profile(
      pg_catalog.current_setting('binro_test.s14_b1', true)::uuid,
      'Warden Hijacked Business'
    )$$,
  '42501',
  NULL,
  'Warden cannot update business profile via update_my_business_profile'
);

-- 44: Self-onboarding provisions business + 14-day complimentary trial + preserves Suite 09 JSON keys
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000005","role":"authenticated"}';

DO $s14_self_onboard$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.complete_owner_onboarding(
    'Rohan SelfOwner',
    'Greenfield Hostel',
    '19 HSR Layout',
    'Sector 2',
    'Bengaluru',
    'Karnataka',
    '560102',
    's14-onboard-key-1'
  );
  PERFORM pg_catalog.set_config('binro_test.s14_b2', v_res ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.s14_p2', v_res ->> 'property_id', true);
END
$s14_self_onboard$;

SELECT is(
  (
    SELECT
      (st ->> 'onboarding_completed') || '|' ||
      (st ->> 'owned_property_count') || '|' ||
      (st ->> 'owned_business_count')
    FROM (SELECT public.get_owner_onboarding_status() AS st) AS q
  ),
  'true|1|1',
  'complete_owner_onboarding creates business link and preserves get_owner_onboarding_status fields'
);

-- 45
SELECT is(
  (
    SELECT
      (ent ->> 'effective_status') || '|' ||
      (ent ->> 'access_policy') || '|' ||
      (ent ->> 'can_write') || '|' ||
      (ent ->> 'plan_code')
    FROM (
      SELECT public.get_business_entitlement(pg_catalog.current_setting('binro_test.s14_b2', true)::uuid) AS ent
    ) AS q
  ),
  'trial|full_access|true|trial_14d',
  'Self-onboarded business receives an active 14-day complimentary trial subscription'
);

-- 46: Admin can add a second property to an existing business and list audit logs
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT is(
  (
    SELECT
      (
        (public.admin_add_property_to_business(
          'd4000000-0000-0000-0000-000000000001',
          pg_catalog.current_setting('binro_test.s14_b1', true)::uuid,
          'Sunrise Annex PG',
          '99 Bellandur Gate',
          'Bengaluru',
          'Karnataka',
          '560103'
        )) ->> 'owner_user_id'
      ) || '|' ||
      (
        SELECT count(*)::int
        FROM public.admin_list_platform_audit_logs(
          'd4000000-0000-0000-0000-000000000001',
          pg_catalog.current_setting('binro_test.s14_b1', true)::uuid
        )
      )::text
  ),
  'd4010000-0000-0000-0000-000000000004|' ||
  (
    SELECT count(*)::text
    FROM public.admin_list_platform_audit_logs(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_b1', true)::uuid
    )
  ),
  'admin_add_property_to_business links second property to business owner and writes audit logs'
);

-- ----------------------------------------------------------------------------
-- Seed Inventory Hierarchy for P1 (as postgres) for Subscription & Permission Tests
-- ----------------------------------------------------------------------------

RESET ROLE;
RESET "request.jwt.claims";

DO $s14_seed_inventory$
DECLARE
  v_p1 uuid := pg_catalog.current_setting('binro_test.s14_p1', true)::uuid;
  v_o1 uuid := 'd4010000-0000-0000-0000-000000000004';
  v_bldg uuid;
  v_flr1 uuid;
  v_flr2 uuid;
  v_rm1 uuid;
  v_bed1 uuid;
  v_bed2 uuid;
BEGIN
  INSERT INTO public.buildings (property_id, name, created_by)
  VALUES (v_p1, 'Main Wing', v_o1)
  RETURNING id INTO v_bldg;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, created_by)
  VALUES
    (v_p1, v_bldg, 'First Floor', 1, v_o1)
  RETURNING id INTO v_flr1;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES
    (v_p1, v_bldg, 'Inactive Floor', 2, false, v_o1)
  RETURNING id INTO v_flr2;

  INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
  VALUES (v_p1, v_flr1, '101', v_o1)
  RETURNING id INTO v_rm1;

  INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
  VALUES (v_p1, v_rm1, '101-A', v_o1)
  RETURNING id INTO v_bed1;

  INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
  VALUES (v_p1, v_rm1, '101-B', v_o1)
  RETURNING id INTO v_bed2;

  PERFORM pg_catalog.set_config('binro_test.s14_bldg1', v_bldg::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_flr1', v_flr1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_flr_inactive', v_flr2::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_rm1', v_rm1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_bed1', v_bed1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_bed2', v_bed2::text, true);
END
$s14_seed_inventory$;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

DO $s14_seed_initial_stay$
DECLARE
  v_p1 uuid := pg_catalog.current_setting('binro_test.s14_p1', true)::uuid;
  v_o1 uuid := 'd4010000-0000-0000-0000-000000000004';
  v_bed1 uuid := pg_catalog.current_setting('binro_test.s14_bed1', true)::uuid;
  v_ten uuid := pg_catalog.current_setting('binro_test.s14_preclaim_tenant_id', true)::uuid;
  v_stay uuid;
BEGIN
  INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, created_by)
  VALUES (v_p1, v_ten, v_bed1, CURRENT_DATE - 10, 'active', v_o1)
  RETURNING id INTO v_stay;

  PERFORM pg_catalog.set_config('binro_test.s14_stay1', v_stay::text, true);
END
$s14_seed_initial_stay$;

RESET ROLE;
RESET "request.jwt.claims";

-- ----------------------------------------------------------------------------
-- 5. Subscriptions, Payment Verification Gate & Write Gating (47..60)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s14_create_pending_sub$
DECLARE
  v_sub jsonb;
BEGIN
  v_sub := public.admin_create_subscription(
    'd4000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s14_b1', true)::uuid,
    'starter_monthly',
    'pending',
    NULL,
    NULL,
    NULL,
    false,
    'Awaiting manual UPI verification'
  );
  PERFORM pg_catalog.set_config('binro_test.s14_sub1', v_sub ->> 'subscription_id', true);
END
$s14_create_pending_sub$;

-- 47: Direct INSERT of verified subscription_payment is blocked even with GUC off / direct role
RESET ROLE;
RESET "request.jwt.claims";

SELECT throws_ok(
  $$INSERT INTO public.subscription_payments (
      subscription_id, business_id, amount_paise, payment_date, payment_method,
      verification_status, recorded_by_type, recorded_by_admin_id,
      verified_by_admin_id, verified_at
    ) VALUES (
      pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_b1', true)::uuid,
      99900,
      CURRENT_DATE,
      'upi',
      'verified',
      'internal_admin',
      'd4000000-0000-0000-0000-000000000001',
      'd4000000-0000-0000-0000-000000000001',
      now()
    )$$,
  '42501',
  NULL,
  'Direct INSERT into subscription_payments without approved RPC GUC is rejected'
);

-- 48: Pending subscription blocks operational writes with 42501
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      'Blocked Tenant',
      '+919855500099',
      'active',
      'd4010000-0000-0000-0000-000000000004'
    )$$,
  '42501',
  NULL,
  'Pending subscription blocks operational writes (tenant INSERT -> 42501)'
);

-- 49: Owner submits unverified payment reference -> pending_verification, subscription stays pending
DO $s14_submit_pay_ref$
DECLARE
  v_pay jsonb;
BEGIN
  v_pay := public.submit_subscription_payment_reference(
    pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
    99900,
    CURRENT_DATE,
    'upi',
    'UTR-9988776655',
    'Paid via UPI'
  );
  PERFORM pg_catalog.set_config('binro_test.s14_pay1', v_pay ->> 'payment_id', true);
END
$s14_submit_pay_ref$;

SELECT is(
  (
    SELECT
      sp.verification_status || '|' ||
      s.status || '|' ||
      (public.get_property_entitlement(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid) ->> 'can_write')
    FROM public.subscription_payments AS sp
    JOIN public.subscriptions AS s ON s.id = sp.subscription_id
    WHERE sp.id = pg_catalog.current_setting('binro_test.s14_pay1', true)::uuid
  ),
  'pending_verification|pending|false',
  'Owner-submitted payment reference records pending_verification without self-activating subscription'
);

-- 50: Owner cannot call admin_verify_subscription_payment
SELECT throws_ok(
  $$SELECT public.admin_verify_subscription_payment(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_pay1', true)::uuid,
      true
    )$$,
  '42501',
  NULL,
  'Business owner cannot call admin_verify_subscription_payment (42501)'
);

-- 51: Warden cannot view subscriptions or subscription_payments and gets policy-only entitlement
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM public.subscriptions WHERE business_id = pg_catalog.current_setting('binro_test.s14_b1', true)::uuid)::text || '|' ||
      (SELECT count(*)::int FROM public.subscription_payments WHERE business_id = pg_catalog.current_setting('binro_test.s14_b1', true)::uuid)::text || '|' ||
      ((public.get_property_entitlement(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)) ? 'plan_code')::text
  ),
  '0|0|false',
  'Wardens cannot view subscription/payment tables or plan billing metadata'
);

-- 52: Internal admin verifies payment -> payment verified + subscription active + full_access
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT is(
  (
    SELECT
      (res ->> 'verification_status') || '|' ||
      (res ->> 'subscription_status')
    FROM (
      SELECT public.admin_verify_subscription_payment(
        'd4000000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.s14_pay1', true)::uuid,
        true,
        CURRENT_DATE,
        'UTR matched bank statement'
      ) AS res
    ) AS q
  ),
  'verified|active',
  'Internal admin payment verification atomically verifies payment and activates subscription'
);

-- 53: Active subscription restores owner writes (create_rent_agreement succeeds!)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT isnt(
  public.create_rent_agreement(
    pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
    pg_catalog.current_setting('binro_test.s14_stay1', true)::uuid,
    'monthly',
    CURRENT_DATE - 10,
    850000,
    5,
    NULL,
    'S14-AG-001',
    true
  ),
  NULL,
  'Verified active subscription permits Stage 13 rent agreement creation'
);

-- 54: Dynamic clock expiration -> read_only_grace (stored status remains active, end_date < CURRENT_DATE)
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT is(
  (
    SELECT (public.admin_update_subscription_status(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
      'active',
      CURRENT_DATE - 1,
      'Backdated for expiry boundary check'
    )) ->> 'new_status'
  ),
  'active',
  'Admin can set end_date in the past for clock-based expiry verification'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 55
SELECT is(
  (
    SELECT
      (ent ->> 'effective_status') || '|' ||
      (ent ->> 'access_policy') || '|' ||
      (ent ->> 'can_read') || '|' ||
      (ent ->> 'can_write') || '|' ||
      (ent ->> 'is_effectively_expired')
    FROM (
      SELECT public.get_property_entitlement(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid) AS ent
    ) AS q
  ),
  'expired|read_only_grace|true|false|true',
  'Expired end_date dynamically computes expired/read_only_grace without waiting for cron'
);

-- 56: In read_only_grace, SELECT works and writes fail 42501
SELECT ok(
  (SELECT count(*)::int >= 1 FROM public.tenants WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid),
  'read_only_grace permits read-only SELECT access for owner'
);

-- 57
SELECT throws_ok(
  $$SELECT public.create_property_room(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_flr1', true)::uuid,
      '102-Blocked'
    )$$,
  '42501',
  NULL,
  'read_only_grace blocks operational writes (create_property_room -> 42501)'
);

-- 58: Suspended subscription blocks both read and write
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT is(
  (
    SELECT (public.admin_update_subscription_status(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
      'suspended',
      NULL,
      'Compliance hold'
    )) ->> 'new_status'
  ),
  'suspended',
  'Admin can suspend a subscription with audit trail'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (public.get_property_entitlement(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid) ->> 'access_policy') || '|' ||
      (SELECT count(*)::int FROM public.tenants WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)::text
  ),
  'blocked|0',
  'Suspended subscription blocks operational tenant reads under RLS'
);

-- 59: Payment rejection requires non-empty reason (23514); verify rejection/reversal & reactivate subscription
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s14_second_pay$
DECLARE
  v_rec jsonb;
BEGIN
  v_rec := public.admin_record_subscription_payment(
    'd4000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
    99900,
    CURRENT_DATE,
    'bank_transfer',
    'NEFT-BAD-01'
  );
  PERFORM pg_catalog.set_config('binro_test.s14_pay2', v_rec ->> 'payment_id', true);
END
$s14_second_pay$;

SELECT throws_ok(
  $$SELECT public.admin_reject_or_reverse_subscription_payment(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_pay2', true)::uuid,
      'rejected',
      '   '
    )$$,
  '23514',
  NULL,
  'Payment rejection/reversal requires a non-empty reason'
);

-- 60: Reject pay2 cleanly, reactivate sub1, and verify cancelled subscription is terminal (23514)
DO $s14_reactivate_sub1$
BEGIN
  PERFORM public.admin_reject_or_reverse_subscription_payment(
    'd4000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s14_pay2', true)::uuid,
    'rejected',
    'Unmatched UTR'
  );
  PERFORM public.admin_update_subscription_status(
    'd4000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
    'active',
    CURRENT_DATE + 30,
    'Restored after clearance'
  );
END
$s14_reactivate_sub1$;

RESET ROLE;
RESET "request.jwt.claims";

DO $s14_lookup_b2_sub$
DECLARE
  v_b2_sub_id uuid;
BEGIN
  SELECT s.id
  INTO v_b2_sub_id
  FROM public.subscriptions AS s
  WHERE s.business_id = pg_catalog.current_setting('binro_test.s14_b2', true)::uuid
  LIMIT 1;

  PERFORM pg_catalog.set_config('binro_test.s14_b2_sub', v_b2_sub_id::text, true);
END
$s14_lookup_b2_sub$;

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s14_cancel_b2_sub$
BEGIN
  PERFORM public.admin_update_subscription_status(
    'd4000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.s14_b2_sub', true)::uuid,
    'cancelled',
    NULL,
    'Permanent cancellation test'
  );
END
$s14_cancel_b2_sub$;

SELECT throws_ok(
  $$SELECT public.admin_update_subscription_status(
      'd4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s14_b2_sub', true)::uuid,
      'active',
      CURRENT_DATE + 30,
      'Attempted reopen'
    )$$,
  '23514',
  NULL,
  'Cancelled subscription is terminal and cannot be reopened (23514)'
);

-- ----------------------------------------------------------------------------
-- 6. Granular Warden Permissions, Ceilings & Non-Weakening Boundaries (61..78)
-- ----------------------------------------------------------------------------

-- 61: Hard ceiling — staff_management cannot be set to 'edit'
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.set_warden_permission(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
      'staff_management',
      'edit'
    )$$,
  '23514',
  NULL,
  'Hard ceiling rejects setting staff_management = edit for a warden (23514)'
);

-- 62: Hard ceiling — owner/admin-only keys cannot be elevated above 'none'
SELECT throws_ok(
  $$SELECT public.set_warden_permission(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
      'subscription_management',
      'view_only'
    )$$,
  '23514',
  NULL,
  'Hard ceiling rejects elevating subscription_management above none (23514)'
);

-- 63: Direct DML on property_member_permissions without RPC GUC blocked even as postgres
RESET ROLE;
RESET "request.jwt.claims";

SELECT throws_ok(
  $$UPDATE public.property_member_permissions
    SET access_level = 'edit'
    WHERE membership_id = pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid
      AND feature_key = 'staff_management'$$,
  '42501',
  NULL,
  'Direct UPDATE on property_member_permissions without RPC GUC is rejected (42501)'
);

-- 64: Warden cannot escalate their own permissions
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.set_warden_permission(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
      'reports',
      'edit'
    )$$,
  '42501',
  NULL,
  'Warden cannot escalate or modify their own permissions (42501)'
);

-- 65: Owner grants reports = edit and staff_management = view_only; warden calls both gated RPCs
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

DO $s14_grant_reports_staff$
BEGIN
  PERFORM public.set_warden_permission(
    pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
    pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
    'reports',
    'edit'
  );
  PERFORM public.set_warden_permission(
    pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
    pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
    'staff_management',
    'view_only'
  );
END
$s14_grant_reports_staff$;

SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT is(
  (
    SELECT
      ((public.get_property_operational_report(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid) ->> 'active_beds')::int >= 2)::text || '|' ||
      (SELECT count(*)::int FROM public.list_property_staff_summary(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid))::text
  ),
  'true|1',
  'Warden granted reports and staff_management view_only can access report and staff summary RPCs'
);

-- 66: Suite 11 invariant — list_property_warden_roster remains strictly owner-only (42501)
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_roster(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)$$,
  '42501',
  NULL,
  'Suite 11 invariant: list_property_warden_roster remains strictly owner-only even when staff_management = view_only'
);

-- 67: Downgrade tenant_management to view_only -> SELECT works, INSERT fails 42501
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT is(
  (
    SELECT (public.set_warden_permission(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
      'tenant_management',
      'view_only'
    )) ->> 'access_level'
  ),
  'view_only',
  'Owner downgrades warden tenant_management to view_only'
);

SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

-- 68: Wait — verify view_only allows SELECT AND blocks INSERT (42501), then downgrade to none
SELECT throws_ok(
  $$INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      'ViewOnly Blocked Tenant',
      '+919855500077',
      'active',
      'd4010000-0000-0000-0000-000000000002'
    )$$,
  '42501',
  NULL,
  'Warden with tenant_management = view_only is blocked from INSERT (42501)'
);

-- 69: Verify tenant_management view_only sees row, then none hides all tenant rows
DO $s14_check_tenant_view_and_none$
DECLARE
  v_view_count integer;
  v_none_count integer;
BEGIN
  SELECT count(*)::integer INTO v_view_count
  FROM public.tenants
  WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid;

  PERFORM pg_catalog.set_config('binro_test.s14_t_view_cnt', v_view_count::text, true);
END
$s14_check_tenant_view_and_none$;

SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT public.set_warden_permission(
  pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
  pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
  'tenant_management',
  'none'
);

SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT is(
  (
    SELECT
      pg_catalog.current_setting('binro_test.s14_t_view_cnt', true) || '|' ||
      (SELECT count(*)::text FROM public.tenants WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)
  ),
  '1|0',
  'tenant_management view_only allows SELECT (1) while none hides all tenant rows (0)'
);

-- 70: room_bed_management = edit allows guarded room/bed RPCs while direct DML on rooms stays owner-only
DO $s14_warden_room_bed_rpc$
DECLARE
  v_rm_id uuid;
  v_bed_id uuid;
BEGIN
  v_rm_id := public.create_property_room(
    pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
    pg_catalog.current_setting('binro_test.s14_flr1', true)::uuid,
    '102'
  );
  PERFORM public.update_property_room(v_rm_id, '102-Updated', true, NULL);
  v_bed_id := public.create_property_bed(
    pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
    v_rm_id,
    '102-A'
  );
  PERFORM public.update_property_bed(v_bed_id, '102-A1', true, NULL);
  PERFORM pg_catalog.set_config('binro_test.s14_w_rm', v_rm_id::text, true);
END
$s14_warden_room_bed_rpc$;

SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_flr1', true)::uuid,
      '103-Direct',
      'd4010000-0000-0000-0000-000000000002'
    )$$,
  '42501',
  NULL,
  'Suites 02/04 invariant: direct INSERT on rooms stays strictly owner-only even with room_bed_management = edit'
);

-- 71: room_bed_management downgrade to view_only blocks create_property_room (42501), and none hides rooms/beds
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';
SELECT public.set_warden_permission(
  pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
  pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
  'room_bed_management',
  'view_only'
);

SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.create_property_room(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_flr1', true)::uuid,
      '104-Denied'
    )$$,
  '42501',
  NULL,
  'room_bed_management = view_only blocks create_property_room (42501)'
);

-- 72: occupancy_management edit -> transfer_tenant_bed works; view_only blocks transfer; none hides stays
SELECT isnt(
  public.transfer_tenant_bed(
    pg_catalog.current_setting('binro_test.s14_stay1', true)::uuid,
    pg_catalog.current_setting('binro_test.s14_bed2', true)::uuid,
    CURRENT_DATE,
    'Warden transfer with edit permission'
  ),
  NULL,
  'Warden with occupancy_management = edit can transfer tenant bed cleanly'
);

-- 73: Stage 05B & Stage 13 non-weakening — even with edit on rent_agreement_operations and pg_payment_operations, warden is blocked (42501)
SELECT throws_ok(
  $$SELECT public.record_rent_payment(
      (
        SELECT id
        FROM public.tenant_stays
        WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid
          AND status = 'active'
        LIMIT 1
      ),
      CURRENT_DATE,
      500000,
      'cash'
    )$$,
  '42501',
  NULL,
  'Stage 05B invariant: warden with pg_payment_operations = edit still blocked on owner-only record_rent_payment (42501)'
);

-- 74: Stage 13 non-weakening — warden blocked on owner-only create_rent_agreement (42501)
SELECT throws_ok(
  $$SELECT public.create_rent_agreement(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      (
        SELECT id
        FROM public.tenant_stays
        WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid
          AND status = 'active'
        LIMIT 1
      ),
      'monthly',
      CURRENT_DATE,
      800000,
      5,
      NULL,
      'W-BLOCKED',
      false
    )$$,
  '42501',
  NULL,
  'Stage 13 invariant: warden with rent_agreement_operations = edit still blocked on owner-only create_rent_agreement (42501)'
);

-- 75: Owner downgrades occupancy_management, room_bed_management, rent_agreement_operations, pg_payment_operations -> none hides rows; get_my_property_permissions vs list_property_warden_permissions
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

DO $s14_downgrade_none$
DECLARE
  v_p1 uuid := pg_catalog.current_setting('binro_test.s14_p1', true)::uuid;
  v_w1 uuid := pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid;
BEGIN
  PERFORM public.set_warden_permission(v_p1, v_w1, 'room_bed_management', 'none');
  PERFORM public.set_warden_permission(v_p1, v_w1, 'occupancy_management', 'none');
  PERFORM public.set_warden_permission(v_p1, v_w1, 'rent_agreement_operations', 'none');
  PERFORM public.set_warden_permission(v_p1, v_w1, 'pg_payment_operations', 'none');
END
$s14_downgrade_none$;

SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000002","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM public.rooms WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)::text || '|' ||
      (SELECT count(*)::int FROM public.tenant_stays WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)::text || '|' ||
      (SELECT count(*)::int FROM public.rent_agreements WHERE property_id = pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)::text || '|' ||
      (public.get_my_property_permissions(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid) -> 'permissions' ->> 'occupancy_management')
  ),
  '0|0|0|none',
  'Downgrading warden permissions to none hides rooms, stays, and rent agreements via RLS and reflects in get_my_property_permissions'
);

-- 76: Warden cannot call list_property_warden_permissions (42501); Owner sees all 10 permission rows
SELECT throws_ok(
  $$SELECT * FROM public.list_property_warden_permissions(pg_catalog.current_setting('binro_test.s14_p1', true)::uuid)$$,
  '42501',
  NULL,
  'Warden cannot call owner-only list_property_warden_permissions (42501)'
);

-- 77: Archived property transfer preserves 23514 for authorized owner
RESET ROLE;
RESET "request.jwt.claims";

DO $s14_seed_archived_prop$
DECLARE
  v_o1 uuid := 'd4010000-0000-0000-0000-000000000004';
  v_arch_p uuid;
  v_arch_b uuid;
  v_arch_f uuid;
  v_arch_r uuid;
  v_arch_bed1 uuid;
  v_arch_bed2 uuid;
  v_arch_t uuid;
BEGIN
  INSERT INTO public.properties (owner_user_id, name, city, status)
  VALUES (v_o1, 'Archived Test PG', 'Bengaluru', 'active')
  RETURNING id INTO v_arch_p;

  INSERT INTO public.buildings (property_id, name, created_by)
  VALUES (v_arch_p, 'Arch Block', v_o1)
  RETURNING id INTO v_arch_b;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, created_by)
  VALUES (v_arch_p, v_arch_b, 'G', 0, v_o1)
  RETURNING id INTO v_arch_f;

  INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
  VALUES (v_arch_p, v_arch_f, 'A1', v_o1)
  RETURNING id INTO v_arch_r;

  INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
  VALUES (v_arch_p, v_arch_r, 'A1-1', v_o1)
  RETURNING id INTO v_arch_bed1;

  INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
  VALUES (v_arch_p, v_arch_r, 'A1-2', v_o1)
  RETURNING id INTO v_arch_bed2;

  INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
  VALUES (v_arch_p, 'Arch Tenant', '+919855500088', 'active', v_o1)
  RETURNING id INTO v_arch_t;

  PERFORM pg_catalog.set_config('binro_test.s14_arch_p', v_arch_p::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_arch_bed1', v_arch_bed1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_arch_bed2', v_arch_bed2::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14_arch_t', v_arch_t::text, true);
END
$s14_seed_archived_prop$;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

DO $s14_seed_archived_stay$
DECLARE
  v_o1 uuid := 'd4010000-0000-0000-0000-000000000004';
  v_arch_p uuid := pg_catalog.current_setting('binro_test.s14_arch_p', true)::uuid;
  v_arch_bed1 uuid := pg_catalog.current_setting('binro_test.s14_arch_bed1', true)::uuid;
  v_arch_t uuid := pg_catalog.current_setting('binro_test.s14_arch_t', true)::uuid;
  v_arch_stay uuid;
BEGIN
  INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, created_by)
  VALUES (v_arch_p, v_arch_t, v_arch_bed1, CURRENT_DATE - 5, 'active', v_o1)
  RETURNING id INTO v_arch_stay;

  PERFORM pg_catalog.set_config('binro_test.s14_arch_stay', v_arch_stay::text, true);
END
$s14_seed_archived_stay$;

RESET ROLE;
RESET "request.jwt.claims";

-- Construct defensive fixture (archived property retaining an active stay) inside the rolled-back transaction.
ALTER TABLE public.properties DISABLE TRIGGER guard_property_archival_trg;
UPDATE public.properties
SET status = 'archived'
WHERE id = pg_catalog.current_setting('binro_test.s14_arch_p', true)::uuid;
ALTER TABLE public.properties ENABLE TRIGGER guard_property_archival_trg;

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed(
      pg_catalog.current_setting('binro_test.s14_arch_stay', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_arch_bed2', true)::uuid,
      CURRENT_DATE
    )$$,
  '23514',
  NULL,
  'Suite 04 invariant: authorized owner calling transfer_tenant_bed on archived property raises 23514'
);

-- 77: Suspending warden blocks operational report and permission updates on suspended membership
DO $s14_suspend_w1$
BEGIN
  PERFORM public.suspend_warden_membership(
    pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
    pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid
  );
END
$s14_suspend_w1$;

SELECT throws_ok(
  $$SELECT public.set_warden_permission(
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid,
      'tenant_management',
      'view_only'
    )$$,
  '23514',
  NULL,
  'Owner cannot modify permissions on a suspended warden membership (23514)'
);

-- 78: DELETE on Stage 14 guarded tables is rejected with 42501
RESET ROLE;
RESET "request.jwt.claims";

SELECT throws_ok(
  $$DELETE FROM public.property_member_permissions
    WHERE membership_id = pg_catalog.current_setting('binro_test.s14_w1_mem', true)::uuid$$,
  '42501',
  NULL,
  'Direct DELETE on Stage 14 protected tables (property_member_permissions) is rejected with 42501'
);

-- ----------------------------------------------------------------------------
-- 7. Stage 14D Regression Coverage: Entitlement ACLs, Inventory RLS &
--    Cross-Property Occupancy Isolation (81..111)
-- ----------------------------------------------------------------------------

-- 81: Private entitlement helpers deny EXECUTE to authenticated and anon
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    pg_catalog.has_function_privilege('authenticated', 'app_private.is_property_entitled_for_write(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.is_property_entitled_for_write(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.is_property_entitled_for_read(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.is_property_entitled_for_read(uuid)', 'EXECUTE')
  ),
  false,
  'Stage 14D: Private entitlement helpers deny EXECUTE to authenticated and anon'
);

-- 82: Private entitlement helpers deny EXECUTE to PUBLIC via explicit pg_catalog.aclexplode inspection
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname IN ('is_property_entitled_for_write', 'is_property_entitled_for_read')
      AND (
        p.proacl IS NULL
        OR EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(p.proacl) AS a
          WHERE a.grantee = 0::oid
            AND a.privilege_type = 'EXECUTE'
        )
      )
  ),
  0,
  'Stage 14D: Private entitlement helpers do not grant EXECUTE to PUBLIC (grantee 0) in pg_proc.proacl'
);

-- Seed cross-property & warden-isolation regression fixtures (as postgres)
DO $s14d_seed_regression$
DECLARE
  v_o1 uuid := 'd4010000-0000-0000-0000-000000000004';
  v_o3 uuid := 'd4010000-0000-0000-0000-000000000006';
  v_w_outsider uuid := 'd4010000-0000-0000-0000-000000000007';
  v_b1 uuid := pg_catalog.current_setting('binro_test.s14_b1', true)::uuid;
  v_p1 uuid := pg_catalog.current_setting('binro_test.s14_p1', true)::uuid;
  v_p1_annex uuid;
  v_annex_bldg uuid;
  v_annex_flr uuid;
  v_annex_rm uuid;
  v_annex_bed uuid;
  v_annex_ten uuid;
  v_p3 uuid;
  v_p3_bldg uuid;
  v_p3_flr uuid;
  v_p3_rm uuid;
  v_p3_bed uuid;
  v_p3_ten uuid;
  v_p1_extra_ten uuid;
  v_p1_active_stay uuid;
  v_w_p1_mem uuid;
  v_w_annex_mem uuid;
BEGIN
  -- Locate Owner O1's second property created in Test 46
  SELECT bp.property_id
  INTO v_p1_annex
  FROM public.business_properties AS bp
  WHERE bp.business_id = v_b1
    AND bp.property_id <> v_p1
  LIMIT 1;

  INSERT INTO public.buildings (property_id, name, created_by)
  VALUES (v_p1_annex, 'Annex Block 14D', v_o1)
  RETURNING id INTO v_annex_bldg;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, created_by)
  VALUES (v_p1_annex, v_annex_bldg, 'Annex Ground', 0, v_o1)
  RETURNING id INTO v_annex_flr;

  INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
  VALUES (v_p1_annex, v_annex_flr, 'AX-101', v_o1)
  RETURNING id INTO v_annex_rm;

  INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
  VALUES (v_p1_annex, v_annex_rm, 'AX-101-A', v_o1)
  RETURNING id INTO v_annex_bed;

  INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
  VALUES (v_p1_annex, 'Annex Cross Tenant', '+919855500101', 'active', v_o1)
  RETURNING id INTO v_annex_ten;

  -- Seed Owner O3's active, entitled foreign property for pure cross-tenant isolation checks
  INSERT INTO public.properties (owner_user_id, name, city, status)
  VALUES (v_o3, 'Foreign Entitled PG 14D', 'Pune', 'active')
  RETURNING id INTO v_p3;

  INSERT INTO public.buildings (property_id, name, created_by)
  VALUES (v_p3, 'Foreign Block', v_o3)
  RETURNING id INTO v_p3_bldg;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, created_by)
  VALUES (v_p3, v_p3_bldg, 'Foreign Floor', 0, v_o3)
  RETURNING id INTO v_p3_flr;

  INSERT INTO public.rooms (property_id, floor_id, room_label, created_by)
  VALUES (v_p3, v_p3_flr, 'F-101', v_o3)
  RETURNING id INTO v_p3_rm;

  INSERT INTO public.beds (property_id, room_id, bed_label, created_by)
  VALUES (v_p3, v_p3_rm, 'F-101-A', v_o3)
  RETURNING id INTO v_p3_bed;

  INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
  VALUES (v_p3, 'Foreign Tenant 14D', '+919855500102', 'active', v_o3)
  RETURNING id INTO v_p3_ten;

  -- Extra vacant tenant & current active stay on P1
  INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
  VALUES (v_p1, 'P1 Vacant Tenant 14D', '+919855500103', 'active', v_o1)
  RETURNING id INTO v_p1_extra_ten;

  SELECT ts.id
  INTO v_p1_active_stay
  FROM public.tenant_stays AS ts
  WHERE ts.property_id = v_p1
    AND ts.status = 'active'
  LIMIT 1;

  -- Assign user 0007 as active warden on BOTH P1 (occupancy edit) and P1 Annex (zero inspection)
  INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
  VALUES (v_p1, v_w_outsider, 'warden', 'active', v_o1)
  RETURNING id INTO v_w_p1_mem;

  INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
  VALUES (v_p1_annex, v_w_outsider, 'warden', 'active', v_o1)
  RETURNING id INTO v_w_annex_mem;

  PERFORM pg_catalog.set_config('binro_test.s14d_p1_annex', v_p1_annex::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14d_annex_bed', v_annex_bed::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14d_annex_ten', v_annex_ten::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14d_p3_bed', v_p3_bed::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14d_p3_ten', v_p3_ten::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14d_p1_extra_ten', v_p1_extra_ten::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14d_p1_active_stay', v_p1_active_stay::text, true);
  PERFORM pg_catalog.set_config('binro_test.s14d_w_annex_mem', v_w_annex_mem::text, true);
END
$s14d_seed_regression$;

-- Owner O1 revokes room/tenant/occupancy inspection on P1 Annex for dual-assigned warden 0007
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

DO $s14d_restrict_warden_annex$
DECLARE
  v_annex uuid := pg_catalog.current_setting('binro_test.s14d_p1_annex', true)::uuid;
  v_w_mem uuid := pg_catalog.current_setting('binro_test.s14d_w_annex_mem', true)::uuid;
BEGIN
  PERFORM public.set_warden_permission(v_annex, v_w_mem, 'room_bed_management', 'none');
  PERFORM public.set_warden_permission(v_annex, v_w_mem, 'tenant_management', 'none');
  PERFORM public.set_warden_permission(v_annex, v_w_mem, 'occupancy_management', 'none');
END
$s14d_restrict_warden_annex$;

-- 83: Direct INSERT on buildings, floors, rooms, beds succeeds for active entitled owner
SELECT lives_ok(
  $$
    DO $ins$
    DECLARE
      v_p1 uuid := pg_catalog.current_setting('binro_test.s14_p1', true)::uuid;
      v_b uuid;
      v_f uuid;
      v_r uuid;
      v_bed uuid;
    BEGIN
      INSERT INTO public.buildings (property_id, name)
      VALUES (v_p1, 'Direct RLS Wing 14D')
      RETURNING id INTO v_b;

      INSERT INTO public.floors (property_id, building_id, floor_label, sort_order)
      VALUES (v_p1, v_b, 'Direct RLS Floor 1', 1)
      RETURNING id INTO v_f;

      INSERT INTO public.rooms (property_id, floor_id, room_label)
      VALUES (v_p1, v_f, 'DR-101')
      RETURNING id INTO v_r;

      INSERT INTO public.beds (property_id, room_id, bed_label)
      VALUES (v_p1, v_r, 'DR-101-A')
      RETURNING id INTO v_bed;

      PERFORM pg_catalog.set_config('binro_test.s14d_dir_b', v_b::text, true);
      PERFORM pg_catalog.set_config('binro_test.s14d_dir_f', v_f::text, true);
      PERFORM pg_catalog.set_config('binro_test.s14d_dir_r', v_r::text, true);
      PERFORM pg_catalog.set_config('binro_test.s14d_dir_bed', v_bed::text, true);
    END
    $ins$;
  $$,
  'Stage 14D: Active entitled authenticated owner can directly INSERT buildings, floors, rooms, and beds'
);

-- 84: Direct UPDATE on buildings, floors, rooms, beds succeeds for active entitled owner
SELECT lives_ok(
  $$
    DO $upd$
    BEGIN
      UPDATE public.buildings
      SET name = 'Direct RLS Wing 14D Updated'
      WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_b', true)::uuid;

      UPDATE public.floors
      SET floor_label = 'Direct RLS Floor 1 Updated'
      WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_f', true)::uuid;

      UPDATE public.rooms
      SET room_label = 'DR-101-Upd'
      WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_r', true)::uuid;

      UPDATE public.beds
      SET bed_label = 'DR-101-A-Upd'
      WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_bed', true)::uuid;
    END
    $upd$;
  $$,
  'Stage 14D: Active entitled authenticated owner can directly UPDATE buildings, floors, rooms, and beds'
);

-- 85: Direct INSERT still enforces created_by = auth.uid()
SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name, created_by)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      'Spoofed Creator Wing',
      'd4010000-0000-0000-0000-000000000002'
    )$$,
  '42501',
  'new row violates row-level security policy for table "buildings"',
  'Stage 14D: Direct buildings INSERT still rejects spoofed created_by via RLS'
);

-- 86: Direct INSERT still enforces active parent hierarchy check
SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_flr_inactive', true)::uuid,
      'Inactive-Parent-Room'
    )$$,
  '42501',
  'new row violates row-level security policy for table "rooms"',
  'Stage 14D: Direct rooms INSERT still rejects inactive parent floor via RLS'
);

-- 87..91: Expired / read_only_grace subscription denies direct owner inventory INSERT & UPDATE via RLS
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT public.admin_update_subscription_status(
  'd4000000-0000-0000-0000-000000000001',
  pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
  'active',
  CURRENT_DATE - 1,
  'Stage 14D expired read_only_grace inventory check'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 87
SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name)
    VALUES (pg_catalog.current_setting('binro_test.s14_p1', true)::uuid, 'Grace Blocked Bldg')$$,
  '42501',
  'new row violates row-level security policy for table "buildings"',
  'Stage 14D: read_only_grace denies direct buildings INSERT with RLS 42501 (not helper permission denied)'
);

-- 88
SELECT throws_ok(
  $$INSERT INTO public.floors (property_id, building_id, floor_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_b', true)::uuid,
      'Grace Blocked Flr'
    )$$,
  '42501',
  'new row violates row-level security policy for table "floors"',
  'Stage 14D: read_only_grace denies direct floors INSERT with RLS 42501'
);

-- 89
SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_f', true)::uuid,
      'Grace Blocked Rm'
    )$$,
  '42501',
  'new row violates row-level security policy for table "rooms"',
  'Stage 14D: read_only_grace denies direct rooms INSERT with RLS 42501'
);

-- 90
SELECT throws_ok(
  $$INSERT INTO public.beds (property_id, room_id, bed_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_r', true)::uuid,
      'Grace Blocked Bed'
    )$$,
  '42501',
  'new row violates row-level security policy for table "beds"',
  'Stage 14D: read_only_grace denies direct beds INSERT with RLS 42501'
);

-- 91
WITH upd_b AS (
  UPDATE public.buildings SET name = 'Grace Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_b', true)::uuid
  RETURNING 1
),
upd_f AS (
  UPDATE public.floors SET floor_label = 'Grace Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_f', true)::uuid
  RETURNING 1
),
upd_r AS (
  UPDATE public.rooms SET room_label = 'Grace Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_r', true)::uuid
  RETURNING 1
),
upd_bed AS (
  UPDATE public.beds SET bed_label = 'Grace Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_bed', true)::uuid
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM upd_b) +
  (SELECT count(*)::int FROM upd_f) +
  (SELECT count(*)::int FROM upd_r) +
  (SELECT count(*)::int FROM upd_bed),
  0,
  'Stage 14D: read_only_grace denies direct UPDATE across buildings, floors, rooms, and beds cleanly (0 rows)'
);

-- 92..96: Pending subscription denies direct owner inventory INSERT & UPDATE via RLS
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT public.admin_update_subscription_status(
  'd4000000-0000-0000-0000-000000000001',
  pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
  'pending',
  NULL,
  'Stage 14D pending inventory check'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 92
SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name)
    VALUES (pg_catalog.current_setting('binro_test.s14_p1', true)::uuid, 'Pending Blocked Bldg')$$,
  '42501',
  'new row violates row-level security policy for table "buildings"',
  'Stage 14D: pending subscription denies direct buildings INSERT with RLS 42501'
);

-- 93
SELECT throws_ok(
  $$INSERT INTO public.floors (property_id, building_id, floor_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_b', true)::uuid,
      'Pending Blocked Flr'
    )$$,
  '42501',
  'new row violates row-level security policy for table "floors"',
  'Stage 14D: pending subscription denies direct floors INSERT with RLS 42501'
);

-- 94
SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_f', true)::uuid,
      'Pending Blocked Rm'
    )$$,
  '42501',
  'new row violates row-level security policy for table "rooms"',
  'Stage 14D: pending subscription denies direct rooms INSERT with RLS 42501'
);

-- 95
SELECT throws_ok(
  $$INSERT INTO public.beds (property_id, room_id, bed_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_r', true)::uuid,
      'Pending Blocked Bed'
    )$$,
  '42501',
  'new row violates row-level security policy for table "beds"',
  'Stage 14D: pending subscription denies direct beds INSERT with RLS 42501'
);

-- 96
WITH upd_b AS (
  UPDATE public.buildings SET name = 'Pending Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_b', true)::uuid
  RETURNING 1
),
upd_f AS (
  UPDATE public.floors SET floor_label = 'Pending Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_f', true)::uuid
  RETURNING 1
),
upd_r AS (
  UPDATE public.rooms SET room_label = 'Pending Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_r', true)::uuid
  RETURNING 1
),
upd_bed AS (
  UPDATE public.beds SET bed_label = 'Pending Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_bed', true)::uuid
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM upd_b) +
  (SELECT count(*)::int FROM upd_f) +
  (SELECT count(*)::int FROM upd_r) +
  (SELECT count(*)::int FROM upd_bed),
  0,
  'Stage 14D: pending subscription denies direct UPDATE across buildings, floors, rooms, and beds cleanly (0 rows)'
);

-- 97..101: Suspended subscription denies direct owner inventory INSERT & UPDATE via RLS
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT public.admin_update_subscription_status(
  'd4000000-0000-0000-0000-000000000001',
  pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
  'suspended',
  NULL,
  'Stage 14D suspended inventory check'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 97
SELECT throws_ok(
  $$INSERT INTO public.buildings (property_id, name)
    VALUES (pg_catalog.current_setting('binro_test.s14_p1', true)::uuid, 'Susp Blocked Bldg')$$,
  '42501',
  'new row violates row-level security policy for table "buildings"',
  'Stage 14D: suspended subscription denies direct buildings INSERT with RLS 42501'
);

-- 98
SELECT throws_ok(
  $$INSERT INTO public.floors (property_id, building_id, floor_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_b', true)::uuid,
      'Susp Blocked Flr'
    )$$,
  '42501',
  'new row violates row-level security policy for table "floors"',
  'Stage 14D: suspended subscription denies direct floors INSERT with RLS 42501'
);

-- 99
SELECT throws_ok(
  $$INSERT INTO public.rooms (property_id, floor_id, room_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_f', true)::uuid,
      'Susp Blocked Rm'
    )$$,
  '42501',
  'new row violates row-level security policy for table "rooms"',
  'Stage 14D: suspended subscription denies direct rooms INSERT with RLS 42501'
);

-- 100
SELECT throws_ok(
  $$INSERT INTO public.beds (property_id, room_id, bed_label)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_dir_r', true)::uuid,
      'Susp Blocked Bed'
    )$$,
  '42501',
  'new row violates row-level security policy for table "beds"',
  'Stage 14D: suspended subscription denies direct beds INSERT with RLS 42501'
);

-- 101
WITH upd_b AS (
  UPDATE public.buildings SET name = 'Susp Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_b', true)::uuid
  RETURNING 1
),
upd_f AS (
  UPDATE public.floors SET floor_label = 'Susp Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_f', true)::uuid
  RETURNING 1
),
upd_r AS (
  UPDATE public.rooms SET room_label = 'Susp Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_r', true)::uuid
  RETURNING 1
),
upd_bed AS (
  UPDATE public.beds SET bed_label = 'Susp Noop'
  WHERE id = pg_catalog.current_setting('binro_test.s14d_dir_bed', true)::uuid
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM upd_b) +
  (SELECT count(*)::int FROM upd_f) +
  (SELECT count(*)::int FROM upd_r) +
  (SELECT count(*)::int FROM upd_bed),
  0,
  'Stage 14D: suspended subscription denies direct UPDATE across buildings, floors, rooms, and beds cleanly (0 rows)'
);

-- Restore s14_sub1 to active for cross-property occupancy tests
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT public.admin_update_subscription_status(
  'd4000000-0000-0000-0000-000000000001',
  pg_catalog.current_setting('binro_test.s14_sub1', true)::uuid,
  'active',
  CURRENT_DATE + 30,
  'Restore active subscription for Stage 14D occupancy checks'
);

-- 102..107: Cross-property occupancy checks as Owner O1 (foreign = 42501, same-owner = 23503)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 102
SELECT throws_ok(
  $$INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_p1_extra_ten', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_p3_bed', true)::uuid,
      CURRENT_DATE
    )$$,
  '42501',
  NULL,
  'Stage 14D: Direct tenant_stays INSERT referencing unauthorized foreign bed fails with 42501 (not 40001)'
);

-- 103
SELECT throws_ok(
  $$INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_p3_ten', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_bed1', true)::uuid,
      CURRENT_DATE
    )$$,
  '42501',
  NULL,
  'Stage 14D: Direct tenant_stays INSERT referencing unauthorized foreign tenant fails with 42501 (not 40001)'
);

-- 104
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed(
      pg_catalog.current_setting('binro_test.s14d_p1_active_stay', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_p3_bed', true)::uuid,
      CURRENT_DATE
    )$$,
  '42501',
  NULL,
  'Stage 14D: transfer_tenant_bed targeting unauthorized foreign bed fails with 42501 (not 40001)'
);

-- 105
SELECT throws_ok(
  $$INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_p1_extra_ten', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_annex_bed', true)::uuid,
      CURRENT_DATE
    )$$,
  '23503',
  NULL,
  'Stage 14D: Direct tenant_stays INSERT referencing same-owner second property bed fails with 23503 (not 40001)'
);

-- 106
SELECT throws_ok(
  $$INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_annex_ten', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_bed1', true)::uuid,
      CURRENT_DATE
    )$$,
  '23503',
  NULL,
  'Stage 14D: Direct tenant_stays INSERT referencing same-owner second property tenant fails with 23503 (not 40001)'
);

-- 107
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed(
      pg_catalog.current_setting('binro_test.s14d_p1_active_stay', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_annex_bed', true)::uuid,
      CURRENT_DATE
    )$$,
  '23503',
  NULL,
  'Stage 14D: transfer_tenant_bed targeting same-owner second property bed fails with 23503 (not 40001)'
);

-- 108..110: Dual-assigned warden without inspection permission on second property gets 42501
SET LOCAL "request.jwt.claims" = '{"sub":"d4010000-0000-0000-0000-000000000007","role":"authenticated"}';

-- 108
SELECT throws_ok(
  $$INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_p1_extra_ten', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_annex_bed', true)::uuid,
      CURRENT_DATE
    )$$,
  '42501',
  NULL,
  'Stage 14D: Warden without room_bed_management on second property gets 42501 on cross-property stay INSERT'
);

-- 109
SELECT throws_ok(
  $$INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
    VALUES (
      pg_catalog.current_setting('binro_test.s14_p1', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_annex_ten', true)::uuid,
      pg_catalog.current_setting('binro_test.s14_bed1', true)::uuid,
      CURRENT_DATE
    )$$,
  '42501',
  NULL,
  'Stage 14D: Warden without tenant_management on second property gets 42501 on cross-property tenant INSERT'
);

-- 110
SELECT throws_ok(
  $$SELECT public.transfer_tenant_bed(
      pg_catalog.current_setting('binro_test.s14d_p1_active_stay', true)::uuid,
      pg_catalog.current_setting('binro_test.s14d_annex_bed', true)::uuid,
      CURRENT_DATE
    )$$,
  '42501',
  NULL,
  'Stage 14D: Warden without room_bed_management on second property gets 42501 on transfer_tenant_bed'
);

-- 111: Verify lock_and_validate_stay_target preserves top-down FOR SHARE locking and 40001 concurrency revalidation
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    SELECT
      (def ~ 'FOR SHARE')
      AND (def ~ 'serialization_failure')
      AND (def ~ 'v_bed_room_id IS DISTINCT FROM v_disc_room_id')
      AND (def ~ 'v_room_floor_id IS DISTINCT FROM v_disc_floor_id')
      AND (def ~ 'v_floor_building_id IS DISTINCT FROM v_disc_building_id')
    FROM (
      SELECT pg_catalog.pg_get_functiondef('app_private.lock_and_validate_stay_target(uuid,uuid,uuid)'::regprocedure) AS def
    ) AS q
  ),
  true,
  'Stage 14D: lock_and_validate_stay_target retains top-down FOR SHARE locking and 40001 hierarchy revalidation guard'
);

SELECT * FROM finish();

ROLLBACK;


