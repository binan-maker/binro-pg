-- ============================================================================
-- BinRo PG — Stage 15E pgTAP Tests:
-- Internal Tenant Management, Inventory Summary & Bulk Excel Import Foundation
-- ============================================================================
-- Covers:
--   1..6    Schema, column-list preservation, SECURITY DEFINER metadata,
--           service_role-only ACLs, app_private isolation & Suite 10 invariant
--   7..14   anon/authenticated rejection, forged-GUC/uncontexted stay-lock
--           protection, suspended/revoked/support_admin/unlinked-admin checks
--  15..23   Target business/property policy (pending_owner + active allowed
--           even without a subscription; archived property & suspended/archived
--           business rejected), non-mutating preview validation, and commit
--           input/attestation/mode/digest guards
--  24..37   Tenant-only & tenant+stay imports on pending_owner and unsubscribed
--           active businesses (0 fabricated subscriptions/payments), write
--           context cleanup, row-isolated mixed commits, cross-property &
--           23505 protection, idempotent replay, tenant list/detail reads,
--           PII-free audit logs, financial/closed-stay immutability, batch
--           listing & owner/warden continuity
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(37);

-- ----------------------------------------------------------------------------
-- 1. Metadata, ACLs & Schema Invariants (1..6)
-- ----------------------------------------------------------------------------

-- 1: Suite 03 column-list invariant preserved (admin attribution lives in app_private)
SELECT is(
  (
    (
      SELECT string_agg(a.attname, ',' ORDER BY a.attnum)
      FROM pg_catalog.pg_attribute AS a
      JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'tenants' AND a.attnum > 0 AND NOT a.attisdropped
    ) = 'id,property_id,full_name,phone_e164,alternate_phone_e164,emergency_contact_name,emergency_contact_phone_e164,notes,status,created_by,created_at,updated_at'
  ) AND (
    (
      SELECT string_agg(a.attname, ',' ORDER BY a.attnum)
      FROM pg_catalog.pg_attribute AS a
      JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'tenant_stays' AND a.attnum > 0 AND NOT a.attisdropped
    ) = 'id,property_id,tenant_id,bed_id,previous_stay_id,check_in_date,check_out_date,status,notes,created_by,closed_by,created_at,updated_at'
  ),
  true,
  'Suite 03 invariant: public.tenants (12 cols) and public.tenant_stays (13 cols) remain unchanged'
);

-- 2: All 6 Stage 15E-A public RPCs have SECURITY DEFINER, postgres owner, empty search_path, non-PUBLIC proacl
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'admin_list_tenants',
        'admin_get_tenant_detail',
        'admin_list_property_inventory_beds',
        'admin_preview_tenant_import',
        'admin_commit_tenant_import',
        'admin_list_tenant_import_batches'
      )
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      AND p.proacl IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(p.proacl) AS a
        WHERE a.grantee = 0::oid
          AND a.privilege_type = 'EXECUTE'
      )
  ),
  6,
  'All 6 Stage 15E-A RPCs are SECURITY DEFINER owned by postgres with empty search_path and no PUBLIC execute'
);

-- 3: All 6 Stage 15E-A public RPCs deny PUBLIC/anon/authenticated and grant ONLY service_role
SELECT is(
  (
    NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS a
      WHERE p.oid IN (
        'public.admin_list_tenants(uuid,uuid,uuid,text,text,text,integer,integer)'::regprocedure,
        'public.admin_get_tenant_detail(uuid,uuid)'::regprocedure,
        'public.admin_list_property_inventory_beds(uuid,uuid,boolean)'::regprocedure,
        'public.admin_preview_tenant_import(uuid,uuid,jsonb)'::regprocedure,
        'public.admin_commit_tenant_import(uuid,uuid,text,text,jsonb,text,boolean)'::regprocedure,
        'public.admin_list_tenant_import_batches(uuid,uuid,uuid,text,integer,integer)'::regprocedure
      )
        AND a.grantee = 0::oid
        AND a.privilege_type = 'EXECUTE'
    )
    AND NOT pg_catalog.has_function_privilege('anon', 'public.admin_list_tenants(uuid,uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'public.admin_list_tenants(uuid,uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_tenants(uuid,uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', 'public.admin_get_tenant_detail(uuid,uuid)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'public.admin_get_tenant_detail(uuid,uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_get_tenant_detail(uuid,uuid)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', 'public.admin_list_property_inventory_beds(uuid,uuid,boolean)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'public.admin_list_property_inventory_beds(uuid,uuid,boolean)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_property_inventory_beds(uuid,uuid,boolean)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', 'public.admin_preview_tenant_import(uuid,uuid,jsonb)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'public.admin_preview_tenant_import(uuid,uuid,jsonb)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_preview_tenant_import(uuid,uuid,jsonb)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', 'public.admin_commit_tenant_import(uuid,uuid,text,text,jsonb,text,boolean)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'public.admin_commit_tenant_import(uuid,uuid,text,text,jsonb,text,boolean)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_commit_tenant_import(uuid,uuid,text,text,jsonb,text,boolean)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', 'public.admin_list_tenant_import_batches(uuid,uuid,uuid,text,integer,integer)', 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', 'public.admin_list_tenant_import_batches(uuid,uuid,uuid,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_tenant_import_batches(uuid,uuid,uuid,text,integer,integer)', 'EXECUTE')
  ),
  true,
  'All 6 Stage 15E-A RPCs restrict EXECUTE strictly to service_role'
);

-- 4: Private tables & helpers in app_private expose zero direct access
SELECT is(
  (
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS c
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
      ) AS a
      WHERE c.oid = 'app_private.admin_tenant_write_contexts'::regclass
        AND a.grantee = 0::oid
    )
    OR pg_catalog.has_table_privilege('anon', 'app_private.admin_tenant_write_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.admin_tenant_write_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.admin_tenant_write_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.tenant_import_batches', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.tenant_import_batch_rows', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.admin_tenant_attributions', 'SELECT')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.admin_stay_attributions', 'SELECT')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.require_active_platform_admin(uuid,boolean)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.require_active_platform_admin(uuid,boolean)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.validate_admin_tenant_target_property(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.validate_admin_tenant_target_property(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.evaluate_tenant_import_row(uuid,jsonb,integer)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.evaluate_tenant_import_row(uuid,jsonb,integer)', 'EXECUTE')
  ),
  false,
  'Private Stage 15E-A tables and helpers grant zero direct privileges to PUBLIC, anon, authenticated, or service_role'
);

-- 5: app_private schema isolation & lock_and_validate_stay_target Suite 04/14D invariants intact
SELECT is(
  (
    NOT pg_catalog.has_schema_privilege('anon', 'app_private', 'USAGE')
    AND NOT pg_catalog.has_schema_privilege('service_role', 'app_private', 'USAGE')
    AND NOT pg_catalog.has_function_privilege('anon', 'app_private.lock_and_validate_stay_target(uuid,uuid,uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('authenticated', 'app_private.lock_and_validate_stay_target(uuid,uuid,uuid)', 'EXECUTE')
    AND (
      SELECT (def ~ 'FOR SHARE')
        AND (def ~ 'serialization_failure')
        AND (def ~ 'v_bed_room_id IS DISTINCT FROM v_disc_room_id')
        AND (def ~ 'v_room_floor_id IS DISTINCT FROM v_disc_floor_id')
        AND (def ~ 'v_floor_building_id IS DISTINCT FROM v_disc_building_id')
      FROM (
        SELECT pg_catalog.pg_get_functiondef('app_private.lock_and_validate_stay_target(uuid,uuid,uuid)'::regprocedure) AS def
      ) AS q
    )
  ),
  true,
  'app_private isolation and lock_and_validate_stay_target ACL + top-down FOR SHARE / 40001 invariants remain intact'
);

-- 6: Suite 10 %invitation% invariant preserved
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
-- Seed Stage 15E Fixtures
-- ----------------------------------------------------------------------------
-- Auth users (e501..):
--   e501...-0001 : linked active platform_admin
--   e501...-0002 : linked active support_admin
--   e501...-0003 : linked suspended platform_admin
--   e501...-0004 : active business owner O1 (with entitled trial sub & financial records)
--   e501...-0005 : forged-metadata non-admin user
--   e501...-0006 : active warden W1 on active property (default occupancy_management = edit)
--   e501...-0007 : active business owner O2 (with ZERO subscription — verifies unsubscribed active business import)
-- Internal admins (e500..):
--   e500...-0001 : active platform_admin (auth_user_id e501...-0001)
--   e500...-0002 : active support_admin  (auth_user_id e501...-0002)
--   e500...-0003 : suspended platform_admin
--   e500...-0004 : active unlinked platform_admin (auth_user_id IS NULL)

INSERT INTO auth.users (
  id, aud, role, email, phone, phone_confirmed_at,
  raw_user_meta_data, raw_app_meta_data, created_at, updated_at
)
VALUES
  ('e5010000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'admin.platform.s15e@example.test', '+919877700001', now(), '{"full_name":"Platform Admin 15E"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e5010000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'admin.support.s15e@example.test', '+919877700002', now(), '{"full_name":"Support Admin 15E"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e5010000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'admin.susp.s15e@example.test', '+919877700003', now(), '{"full_name":"Suspended Admin 15E"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e5010000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'owner.active.s15e@example.test', '+919877700004', now(), '{"full_name":"Owner O1 15E"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e5010000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'attacker.s15e@example.test', '+919877700005', now(), '{"role":"platform_admin","is_admin":true}'::jsonb, '{"role":"platform_admin","is_admin":true}'::jsonb, now(), now()),
  ('e5010000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'warden.s15e@example.test', '+919877700006', now(), '{"full_name":"Warden W1 15E"}'::jsonb, '{}'::jsonb, now(), now()),
  ('e5010000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 'owner.nosub.s15e@example.test', '+919877700007', now(), '{"full_name":"Owner O2 Unsub 15E"}'::jsonb, '{}'::jsonb, now(), now());

INSERT INTO app_private.internal_admins (id, auth_user_id, admin_identifier, display_name, role, status)
VALUES
  ('e5000000-0000-0000-0000-000000000001', 'e5010000-0000-0000-0000-000000000001', 's15e-platform-admin', 'Stage 15E Platform Admin', 'platform_admin', 'active'),
  ('e5000000-0000-0000-0000-000000000002', 'e5010000-0000-0000-0000-000000000002', 's15e-support-admin', 'Stage 15E Support Admin', 'support_admin', 'active'),
  ('e5000000-0000-0000-0000-000000000003', 'e5010000-0000-0000-0000-000000000003', 's15e-suspended-admin', 'Stage 15E Suspended Admin', 'platform_admin', 'suspended'),
  ('e5000000-0000-0000-0000-000000000004', NULL, 's15e-unlinked-admin', 'Stage 15E Unlinked Admin', 'platform_admin', 'active');

DO $s15e_seed_fixtures$
DECLARE
  v_adm_plat uuid := 'e5000000-0000-0000-0000-000000000001';
  v_o1 uuid := 'e5010000-0000-0000-0000-000000000004';
  v_w1 uuid := 'e5010000-0000-0000-0000-000000000006';
  v_o2 uuid := 'e5010000-0000-0000-0000-000000000007';

  v_pending_res jsonb;
  v_biz_pending uuid;
  v_prop_pending uuid;

  v_biz_active uuid;
  v_prop_active uuid;
  v_prop_active_nosub uuid;
  v_biz_active_nosub uuid;
  v_prop_archived uuid;
  v_biz_suspended uuid;
  v_prop_of_susp_biz uuid;
  v_biz_archived uuid;
  v_prop_of_arch_biz uuid;

  v_p_bldg_act uuid;
  v_p_bldg_inact uuid;
  v_p_flr_act uuid;
  v_p_flr_inact uuid;
  v_p_flr_of_inact_bldg uuid;
  v_p_rm_act uuid;
  v_p_rm_inact uuid;
  v_p_bed_free_1 uuid;
  v_p_bed_free_2 uuid;
  v_p_bed_inact_bldg uuid;
  v_p_bed_inact_flr uuid;
  v_p_bed_inact_rm uuid;
  v_p_bed_inact_bed uuid;

  v_a_bldg uuid;
  v_a_flr uuid;
  v_a_rm uuid;
  v_a_bed_occ uuid;
  v_a_bed_free_1 uuid;
  v_a_bed_free_2 uuid;
  v_a_bed_free_3 uuid;
  v_a_bed_hist uuid;
  v_a_bed_inact uuid;

  v_ns_bldg uuid;
  v_ns_flr uuid;
  v_ns_rm uuid;
  v_ns_bed_1 uuid;

  v_arch_bldg uuid;
  v_arch_flr uuid;
  v_arch_rm uuid;
  v_arch_bed uuid;

  v_susp_bldg uuid;
  v_susp_flr uuid;
  v_susp_rm uuid;
  v_susp_bed uuid;
BEGIN
  -- Open transaction-scoped trusted DB execution context required by Stage 14H
  -- before calling privileged admin RPCs as postgres without JWT claims.
  PERFORM app_private.begin_trusted_db_admin_execution(
    v_adm_plat,
    'Stage 15E pgTAP fixture seed'
  );

  BEGIN
    -- 1) pending_owner business + active property (zero subscription/payment)
    v_pending_res := public.admin_create_business_with_owner(
    v_adm_plat,
    'Pending Onboarding PG 15E',
    'Pending Sunrise Hostel',
    '101 Alpha Street',
    'Bengaluru',
    'Karnataka',
    '560001',
    '+919877700099',
    'Pending Owner Name',
    NULL, NULL, NULL, 'Stage 15E pending owner seed'
  );
  v_biz_pending := (v_pending_res ->> 'business_id')::uuid;
  v_prop_pending := (v_pending_res ->> 'property_id')::uuid;

  -- Inventory for pending_owner property (2 active + 4 inactive-lineage beds)
  INSERT INTO public.buildings (property_id, name, is_active, created_by)
  VALUES (v_prop_pending, 'Pend Block A', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bldg_act;

  INSERT INTO public.buildings (property_id, name, is_active, created_by)
  VALUES (v_prop_pending, 'Pend Closed Block', false, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bldg_inact;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES (v_prop_pending, v_p_bldg_act, 'Floor 1', 1, true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_flr_act;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES (v_prop_pending, v_p_bldg_act, 'Closed Floor', 2, false, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_flr_inact;

  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES (v_prop_pending, v_p_bldg_inact, 'C-Floor 1', 1, true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_flr_of_inact_bldg;

  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_flr_of_inact_bldg, 'CB-101', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_rm_inact;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_rm_inact, 'CB-101-A', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bed_inact_bldg;

  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_flr_inact, 'CF-101', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_rm_inact;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_rm_inact, 'CF-101-A', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bed_inact_flr;

  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_flr_act, '101', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_rm_act;
  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_flr_act, '102-Closed', false, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_rm_inact;

  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_rm_inact, '102-A', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bed_inact_rm;

  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_rm_act, '101-A', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bed_free_1;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_rm_act, '101-B', true, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bed_free_2;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_pending, v_p_rm_act, '101-Disabled', false, 'e5010000-0000-0000-0000-000000000001')
  RETURNING id INTO v_p_bed_inact_bed;

  -- 2) Active business owned by O1 with entitled trial subscription + Warden W1 + archived sibling property
  INSERT INTO public.properties (owner_user_id, name, city, status)
  VALUES (v_o1, 'Active Metro Hostel 15E', 'Pune', 'active')
  RETURNING id INTO v_prop_active;

  SELECT bp.business_id INTO v_biz_active
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_prop_active;

  PERFORM public.admin_create_subscription(
    v_adm_plat,
    v_biz_active,
    'starter_monthly',
    'trial',
    CURRENT_DATE,
    CURRENT_DATE + 14,
    14,
    true,
    'Stage 15E entitled active business fixture'
  );

  INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
  VALUES (v_prop_active, v_w1, 'warden', 'active', v_o1);

  INSERT INTO public.buildings (property_id, name, is_active, created_by)
  VALUES (v_prop_active, 'Main Wing', true, v_o1)
  RETURNING id INTO v_a_bldg;
  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES (v_prop_active, v_a_bldg, 'Ground', 0, true, v_o1)
  RETURNING id INTO v_a_flr;
  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_active, v_a_flr, 'G-01', true, v_o1)
  RETURNING id INTO v_a_rm;

  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_active, v_a_rm, 'B1-Occ', true, v_o1)
  RETURNING id INTO v_a_bed_occ;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_active, v_a_rm, 'B2-Free', true, v_o1)
  RETURNING id INTO v_a_bed_free_1;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_active, v_a_rm, 'B3-Free', true, v_o1)
  RETURNING id INTO v_a_bed_free_2;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_active, v_a_rm, 'B4-Free', true, v_o1)
  RETURNING id INTO v_a_bed_free_3;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_active, v_a_rm, 'B5-Hist', true, v_o1)
  RETURNING id INTO v_a_bed_hist;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_active, v_a_rm, 'B6-Inact', false, v_o1)
  RETURNING id INTO v_a_bed_inact;

  -- Archived property under O1
  INSERT INTO public.properties (owner_user_id, name, city, status)
  VALUES (v_o1, 'Archived PG 15E', 'Pune', 'active')
  RETURNING id INTO v_prop_archived;
  INSERT INTO public.buildings (property_id, name, is_active, created_by)
  VALUES (v_prop_archived, 'Arch B', true, v_o1) RETURNING id INTO v_arch_bldg;
  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES (v_prop_archived, v_arch_bldg, 'F1', 1, true, v_o1) RETURNING id INTO v_arch_flr;
  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_archived, v_arch_flr, 'R1', true, v_o1) RETURNING id INTO v_arch_rm;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_archived, v_arch_rm, 'Bed-1', true, v_o1) RETURNING id INTO v_arch_bed;
  UPDATE public.properties SET status = 'archived' WHERE id = v_prop_archived;

  -- 3) Active business owned by O2 with ZERO subscription or payment
  INSERT INTO public.properties (owner_user_id, name, city, status)
  VALUES (v_o2, 'Active Unsubscribed Hostel 15E', 'Hyderabad', 'active')
  RETURNING id INTO v_prop_active_nosub;

  SELECT bp.business_id INTO v_biz_active_nosub
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_prop_active_nosub;

  INSERT INTO public.buildings (property_id, name, is_active, created_by)
  VALUES (v_prop_active_nosub, 'NS Block', true, v_o2) RETURNING id INTO v_ns_bldg;
  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES (v_prop_active_nosub, v_ns_bldg, 'NS Floor', 1, true, v_o2) RETURNING id INTO v_ns_flr;
  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_active_nosub, v_ns_flr, 'NS-101', true, v_o2) RETURNING id INTO v_ns_rm;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_active_nosub, v_ns_rm, 'NS-101-A', true, v_o2) RETURNING id INTO v_ns_bed_1;

  -- 4) Suspended business & Archived business (with active properties)
  v_pending_res := public.admin_create_business_with_owner(
    v_adm_plat, 'Suspended PG 15E', 'Suspended Prop 15E', '202 Beta Road',
    'Mumbai', 'Maharashtra', '400001', '+919877700098', 'Susp Owner', NULL, NULL, NULL, NULL
  );
  v_biz_suspended := (v_pending_res ->> 'business_id')::uuid;
  v_prop_of_susp_biz := (v_pending_res ->> 'property_id')::uuid;
  INSERT INTO public.buildings (property_id, name, is_active, created_by)
  VALUES (v_prop_of_susp_biz, 'Susp B', true, 'e5010000-0000-0000-0000-000000000001') RETURNING id INTO v_susp_bldg;
  INSERT INTO public.floors (property_id, building_id, floor_label, sort_order, is_active, created_by)
  VALUES (v_prop_of_susp_biz, v_susp_bldg, 'F1', 1, true, 'e5010000-0000-0000-0000-000000000001') RETURNING id INTO v_susp_flr;
  INSERT INTO public.rooms (property_id, floor_id, room_label, is_active, created_by)
  VALUES (v_prop_of_susp_biz, v_susp_flr, 'R1', true, 'e5010000-0000-0000-0000-000000000001') RETURNING id INTO v_susp_rm;
  INSERT INTO public.beds (property_id, room_id, bed_label, is_active, created_by)
  VALUES (v_prop_of_susp_biz, v_susp_rm, 'S-1', true, 'e5010000-0000-0000-0000-000000000001') RETURNING id INTO v_susp_bed;
  PERFORM public.admin_update_business_status(v_adm_plat, v_biz_suspended, 'suspended', 'Compliance hold');

  v_pending_res := public.admin_create_business_with_owner(
    v_adm_plat, 'Archived Biz 15E', 'Archived Biz Prop 15E', '303 Gamma Road',
    'Mumbai', 'Maharashtra', '400002', '+919877700097', 'Arch Biz Owner', NULL, NULL, NULL, NULL
  );
  v_biz_archived := (v_pending_res ->> 'business_id')::uuid;
  v_prop_of_arch_biz := (v_pending_res ->> 'property_id')::uuid;
  PERFORM public.admin_update_business_status(v_adm_plat, v_biz_archived, 'archived', 'Offboarded');

    -- Close trusted DB execution context immediately after final privileged admin RPC call.
    PERFORM app_private.end_trusted_db_admin_execution();
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM app_private.end_trusted_db_admin_execution();
      RAISE;
  END;

  -- Save config handles for subsequent setup & tests
  PERFORM pg_catalog.set_config('binro_test.s15e_biz_pending', v_biz_pending::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_prop_pending', v_prop_pending::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_p_bed_free_1', v_p_bed_free_1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_p_bed_free_2', v_p_bed_free_2::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_p_bed_inact_bldg', v_p_bed_inact_bldg::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_p_bed_inact_flr', v_p_bed_inact_flr::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_p_bed_inact_rm', v_p_bed_inact_rm::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_p_bed_inact_bed', v_p_bed_inact_bed::text, true);

  PERFORM pg_catalog.set_config('binro_test.s15e_biz_active', v_biz_active::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_prop_active', v_prop_active::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_a_bed_occ', v_a_bed_occ::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_a_bed_free_1', v_a_bed_free_1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_a_bed_free_2', v_a_bed_free_2::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_a_bed_free_3', v_a_bed_free_3::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_a_bed_hist', v_a_bed_hist::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_a_bed_inact', v_a_bed_inact::text, true);

  PERFORM pg_catalog.set_config('binro_test.s15e_biz_active_nosub', v_biz_active_nosub::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_prop_active_nosub', v_prop_active_nosub::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_ns_bed_1', v_ns_bed_1::text, true);

  PERFORM pg_catalog.set_config('binro_test.s15e_prop_archived', v_prop_archived::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_arch_bed', v_arch_bed::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_prop_susp_biz', v_prop_of_susp_biz::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_susp_bed', v_susp_bed::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_prop_arch_biz', v_prop_of_arch_biz::text, true);
END
$s15e_seed_fixtures$;

-- Seed O1's pre-existing tenant, vacated stay, active stay, rent agreement,
-- security deposit, and payment using REAL authenticated RPCs so all triggers,
-- RLS policies, and deferred financial audit constraints are exercised cleanly.
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"e5010000-0000-0000-0000-000000000004","role":"authenticated"}';

DO $s15e_seed_owner_history$
DECLARE
  v_o1 uuid := 'e5010000-0000-0000-0000-000000000004';
  v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid;
  v_bed_hist uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_hist', true)::uuid;
  v_bed_occ uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_occ', true)::uuid;
  v_t_existing_occ uuid;
  v_stay_vacated uuid;
  v_stay_active_occ uuid;
  v_agmt_id uuid;
  v_dep_id uuid;
  v_pay_id uuid;
BEGIN
  INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
  VALUES (v_prop, 'Existing Senior Tenant', '+919877700111', 'active', v_o1)
  RETURNING id INTO v_t_existing_occ;

  INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, notes, created_by)
  VALUES (v_prop, v_t_existing_occ, v_bed_hist, CURRENT_DATE - 90, 'active', 'Old stay', v_o1)
  RETURNING id INTO v_stay_vacated;

  UPDATE public.tenant_stays
  SET status = 'vacated',
      check_out_date = CURRENT_DATE - 30
  WHERE id = v_stay_vacated;

  INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, notes, created_by)
  VALUES (v_prop, v_t_existing_occ, v_bed_occ, CURRENT_DATE - 20, 'active', 'Current stay', v_o1)
  RETURNING id INTO v_stay_active_occ;

  v_agmt_id := public.create_rent_agreement(
    v_prop,
    v_stay_active_occ,
    'monthly',
    CURRENT_DATE - 20,
    850000,
    5,
    NULL,
    'AGR-15E-001',
    true
  );

  v_dep_id := public.create_security_deposit(v_stay_active_occ, 1700000);
  v_pay_id := public.record_rent_payment(v_stay_active_occ, CURRENT_DATE - 10, 850000, 'upi');

  PERFORM pg_catalog.set_config('binro_test.s15e_t_existing_occ', v_t_existing_occ::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_stay_vacated', v_stay_vacated::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_agmt_id', v_agmt_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_dep_id', v_dep_id::text, true);
  PERFORM pg_catalog.set_config('binro_test.s15e_pay_id', v_pay_id::text, true);
END
$s15e_seed_owner_history$;

RESET ROLE;
RESET "request.jwt.claims";

-- ----------------------------------------------------------------------------
-- 2. Access Control, Forged Claims, Role Separation & Uncontexted Guards (7..14)
-- ----------------------------------------------------------------------------

-- 7: anon rejected across all 6 Stage 15E-A RPCs
SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{"role":"anon"}';

SELECT throws_ok(
  $$SELECT public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      'anon.xlsx',
      pg_catalog.repeat('a', 64),
      '[{"full_name":"Anon Hacker","phone":"+919877700199"}]'::jsonb,
      'row_isolated',
      true
    )$$,
  '42501',
  NULL,
  'anon role is rejected (42501) on admin_commit_tenant_import'
);

-- 8: authenticated user (even forged-metadata attacker) rejected (42501)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"e5010000-0000-0000-0000-000000000005","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT * FROM public.admin_list_tenants('e5000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated user is rejected (42501) on admin_list_tenants'
);

-- 9: Even inside service_role context, internal body rejects client JWT role claims
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"sub":"e5010000-0000-0000-0000-000000000001","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.admin_preview_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      '[{"full_name":"Claim Spoof"}]'::jsonb
    )$$,
  '42501',
  NULL,
  'Client JWT role claim inside service_role context is rejected cleanly (42501)'
);

-- 10: Uncontexted call to lock_and_validate_stay_target even with forged custom GUC fails (42501)
RESET ROLE;
RESET "request.jwt.claims";
SELECT pg_catalog.set_config('app_private.admin_tenant_write_in_progress', 'on', true);

SELECT throws_ok(
  $$SELECT app_private.lock_and_validate_stay_target(
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      pg_catalog.current_setting('binro_test.s15e_p_bed_free_1', true)::uuid,
      pg_catalog.current_setting('binro_test.s15e_t_existing_occ', true)::uuid
    )$$,
  '42501',
  NULL,
  'Forged custom GUC without private admin_tenant_write_contexts row cannot unlock lock_and_validate_stay_target'
);

SELECT pg_catalog.set_config('app_private.admin_tenant_write_in_progress', 'off', true);

-- 11: Suspended internal admin rejected under service_role (42501)
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT throws_ok(
  $$SELECT * FROM public.admin_list_tenants('e5000000-0000-0000-0000-000000000003')$$,
  '42501',
  NULL,
  'Suspended internal admin is rejected on admin_list_tenants'
);

-- 12..13: support_admin rejected (42501) on tenant commit and tenant reads
SELECT throws_ok(
  $$SELECT public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000002',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      'support.xlsx',
      pg_catalog.repeat('b', 64),
      '[{"full_name":"Support Attempt","phone":"+919877700201"}]'::jsonb,
      'row_isolated',
      true
    )$$,
  '42501',
  NULL,
  'support_admin role is rejected (42501) from committing tenant imports'
);

SELECT throws_ok(
  $$SELECT * FROM public.admin_list_tenants('e5000000-0000-0000-0000-000000000002')$$,
  '42501',
  NULL,
  'support_admin role is rejected (42501) from Stage 15E tenant management reads'
);

-- 14: Unlinked active platform_admin (auth_user_id IS NULL) cannot commit tenant import (42501)
SELECT throws_ok(
  $$SELECT public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000004',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      'unlinked.xlsx',
      pg_catalog.repeat('c', 64),
      '[{"full_name":"Unlinked Admin Attempt","phone":"+919877700202"}]'::jsonb,
      'row_isolated',
      true
    )$$,
  '42501',
  NULL,
  'Active platform_admin with NULL auth_user_id is rejected on admin_commit_tenant_import (42501)'
);

-- ----------------------------------------------------------------------------
-- 3. Eligibility Policy, Non-Mutating Preview & Input Guards (15..23)
-- ----------------------------------------------------------------------------

-- 15..17: Archived property, suspended business, and archived business rejected cleanly (23514)
SELECT throws_ok(
  $$SELECT public.admin_preview_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_archived', true)::uuid,
      '[{"full_name":"Arch Prop Tenant","phone":"+919877700210"}]'::jsonb
    )$$,
  '23514',
  NULL,
  'Archived property is rejected by admin_preview_tenant_import (23514)'
);

SELECT throws_ok(
  $$SELECT public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_susp_biz', true)::uuid,
      'susp_biz.xlsx',
      pg_catalog.repeat('d', 64),
      '[{"full_name":"Susp Biz Tenant","phone":"+919877700211"}]'::jsonb,
      'row_isolated',
      true
    )$$,
  '23514',
  NULL,
  'Suspended business is rejected by admin_commit_tenant_import (23514)'
);

SELECT throws_ok(
  $$SELECT * FROM public.admin_list_property_inventory_beds(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_arch_biz', true)::uuid,
      true
    )$$,
  '23514',
  NULL,
  'Archived business is rejected by admin_list_property_inventory_beds (23514)'
);

-- 18: Inventory bed listing works cleanly on pending_owner business + active property (zero sub)
SELECT is(
  (
    SELECT count(*)::int || '|' || count(*) FILTER (WHERE is_effectively_active)::int
    FROM public.admin_list_property_inventory_beds(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      true
    )
  ),
  '6|2',
  'admin_list_property_inventory_beds lists all 6 beds and distinguishes 2 effectively active beds on pending_owner property'
);

-- 19: Preview classifies valid, inactive inventory, partial occupancy, invalid date, batch duplicate, and duplicate bed accurately with 0 DB mutations
DO $s15e_preview_check$
DECLARE
  v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid;
  v_b1 uuid := pg_catalog.current_setting('binro_test.s15e_p_bed_free_1', true)::uuid;
  v_b_inact_bldg uuid := pg_catalog.current_setting('binro_test.s15e_p_bed_inact_bldg', true)::uuid;
  v_b_inact_flr uuid := pg_catalog.current_setting('binro_test.s15e_p_bed_inact_flr', true)::uuid;
  v_b_inact_rm uuid := pg_catalog.current_setting('binro_test.s15e_p_bed_inact_rm', true)::uuid;
  v_b_inact_bed uuid := pg_catalog.current_setting('binro_test.s15e_p_bed_inact_bed', true)::uuid;
  v_preview jsonb;
  v_summary text;
BEGIN
  v_preview := public.admin_preview_tenant_import(
    'e5000000-0000-0000-0000-000000000001',
    v_prop,
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('row_index', 1, 'full_name', 'Valid With Bed', 'phone', '9877700301', 'bed_id', v_b1, 'check_in_date', '2026-12-01'),
      pg_catalog.jsonb_build_object('row_index', 2, 'full_name', 'Duplicate In Batch', 'phone', '+91 98777 00301'),
      pg_catalog.jsonb_build_object('row_index', 3, 'full_name', 'Duplicate Bed Row', 'phone', '9877700303', 'bed_id', v_b1, 'check_in_date', '2026-12-01'),
      pg_catalog.jsonb_build_object('row_index', 4, 'full_name', 'Inactive Bldg', 'phone', '9877700304', 'bed_id', v_b_inact_bldg, 'check_in_date', '2026-12-01'),
      pg_catalog.jsonb_build_object('row_index', 5, 'full_name', 'Inactive Floor', 'phone', '9877700305', 'bed_id', v_b_inact_flr, 'check_in_date', '2026-12-01'),
      pg_catalog.jsonb_build_object('row_index', 6, 'full_name', 'Inactive Room', 'phone', '9877700306', 'bed_id', v_b_inact_rm, 'check_in_date', '2026-12-01'),
      pg_catalog.jsonb_build_object('row_index', 7, 'full_name', 'Inactive Bed', 'phone', '9877700307', 'bed_id', v_b_inact_bed, 'check_in_date', '2026-12-01'),
      pg_catalog.jsonb_build_object('row_index', 8, 'full_name', 'Partial Missing Date', 'phone', '9877700308', 'building_name', 'Pend Block A', 'floor_label', 'Floor 1', 'room_label', '101', 'bed_label', '101-B'),
      pg_catalog.jsonb_build_object('row_index', 9, 'full_name', 'Partial Date No Bed', 'phone', '9877700309', 'check_in_date', '2026-12-01'),
      pg_catalog.jsonb_build_object('row_index', 10, 'full_name', 'Bad Date Leap', 'phone', '9877700310', 'building_name', 'Pend Block A', 'floor_label', 'Floor 1', 'room_label', '101', 'bed_label', '101-B', 'check_in_date', '2026-02-30'),
      pg_catalog.jsonb_build_object('row_index', 11, 'full_name', 'Bad Phone', 'phone', '12345')
    )
  );

  v_summary := format(
    '%s|%s|%s|%s|%s|%s|%s|%s|%s',
    v_preview ->> 'valid_count',
    v_preview ->> 'duplicate_in_batch_count',
    v_preview ->> 'invalid_count',
    (v_preview -> 'rows' -> 2 ->> 'error_code'),
    (v_preview -> 'rows' -> 3 ->> 'error_code'),
    (v_preview -> 'rows' -> 4 ->> 'error_code'),
    (v_preview -> 'rows' -> 5 ->> 'error_code'),
    (v_preview -> 'rows' -> 6 ->> 'error_code'),
    (v_preview -> 'rows' -> 7 ->> 'error_code')
  );

  PERFORM pg_catalog.set_config('binro_test.s15e_preview_summary', v_summary, true);
END
$s15e_preview_check$;

SELECT is(
  pg_catalog.current_setting('binro_test.s15e_preview_summary', true),
  '1|1|9|duplicate_bed_in_batch|inactive_building|inactive_floor|inactive_room|inactive_bed|missing_check_in_date',
  'admin_preview_tenant_import catches duplicate beds, batch duplicates, inactive hierarchy tiers, partial occupancy, invalid dates & phones'
);

-- 20: Preview flags existing DB duplicate and already-occupied bed on Active Metro Hostel
SELECT is(
  (
    SELECT
      (res ->> 'duplicate_existing_count') || '|' ||
      (res ->> 'invalid_count') || '|' ||
      (res -> 'rows' -> 0 ->> 'classification') || '|' ||
      (res -> 'rows' -> 1 ->> 'error_code')
    FROM (
      SELECT public.admin_preview_tenant_import(
        'e5000000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid,
        pg_catalog.jsonb_build_array(
          pg_catalog.jsonb_build_object('row_index', 1, 'full_name', 'Existing Senior Duplicate', 'phone', '9877700111'),
          pg_catalog.jsonb_build_object('row_index', 2, 'full_name', 'Occupied Bed Target', 'phone', '9877700320', 'bed_id', pg_catalog.current_setting('binro_test.s15e_a_bed_occ', true)::uuid, 'check_in_date', '2026-12-01')
        )
      ) AS res
    ) AS q
  ),
  '1|1|duplicate_existing|bed_already_occupied',
  'Preview identifies existing tenant duplicates and already-occupied beds accurately'
);

-- 21..23: Missing attestation, unsupported execution mode & malformed SHA-256 rejected (23514)
SELECT throws_ok(
  $$SELECT public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      'no_attest.xlsx',
      pg_catalog.repeat('1', 64),
      '[{"full_name":"No Attest","phone":"+919877700399"}]'::jsonb,
      'row_isolated',
      false
    )$$,
  '23514',
  NULL,
  'admin_commit_tenant_import rejects missing explicit authorization attestation (23514)'
);

SELECT throws_ok(
  $$SELECT public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      'bad_mode.xlsx',
      pg_catalog.repeat('2', 64),
      '[{"full_name":"Bad Mode","phone":"+919877700398"}]'::jsonb,
      'all_or_nothing',
      true
    )$$,
  '23514',
  NULL,
  'admin_commit_tenant_import rejects unsupported execution_mode (23514)'
);

SELECT throws_ok(
  $$SELECT public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid,
      'bad_sha.xlsx',
      'not-a-sha256-digest',
      '[{"full_name":"Bad SHA","phone":"+919877700397"}]'::jsonb,
      'row_isolated',
      true
    )$$,
  '23514',
  NULL,
  'admin_commit_tenant_import rejects malformed file_sha256 digest (23514)'
);

-- ----------------------------------------------------------------------------
-- 4. Commit Semantics, Isolation, Idempotency & Continuity (24..37)
-- ----------------------------------------------------------------------------

-- 24: Commit succeeds on pending_owner business + active property (tenant-only & tenant+stay via labels)
--     while fabricating zero subscriptions/payments (verified below as postgres)
DO $s15e_commit_pending$
DECLARE
  v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_pending', true)::uuid;
  v_res jsonb;
BEGIN
  v_res := public.admin_commit_tenant_import(
    'e5000000-0000-0000-0000-000000000001',
    v_prop,
    'pending_onboarding.xlsx',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    pg_catalog.jsonb_build_array(
      -- Row 1: tenant-only (no bed)
      pg_catalog.jsonb_build_object(
        'row_index', 1,
        'full_name', 'Pend Tenant Only',
        'phone', '9877700401',
        'notes', 'Needs bed later'
      ),
      -- Row 2: tenant + stay resolved via hierarchy labels (case-insensitive)
      pg_catalog.jsonb_build_object(
        'row_index', 2,
        'full_name', 'Pend Tenant With Bed',
        'phone', '+91 98777 00402',
        'building_name', 'pend block a',
        'floor_label', 'floor 1',
        'room_label', '101',
        'bed_label', '101-a',
        'check_in_date', '2026-12-05',
        'stay_notes', 'Ground onboarding check-in'
      )
    ),
    'row_isolated',
    true
  );

  PERFORM pg_catalog.set_config(
    'binro_test.s15e_pending_commit',
    format(
      '%s|%s|%s|%s|%s|%s',
      v_res ->> 'status',
      v_res ->> 'created_count',
      v_res ->> 'skipped_count',
      v_res ->> 'failed_count',
      ((v_res -> 'rows' -> 0 ->> 'stay_id') IS NULL)::text,
      ((v_res -> 'rows' -> 1 ->> 'stay_id') IS NOT NULL)::text
    ),
    true
  );
  PERFORM pg_catalog.set_config('binro_test.s15e_t_pend_bed', (v_res -> 'rows' -> 1 ->> 'tenant_id'), true);
END
$s15e_commit_pending$;

SELECT is(
  pg_catalog.current_setting('binro_test.s15e_pending_commit', true),
  'completed|2|0|0|true|true',
  'Pending-owner active property accepts tenant-only & tenant+stay imports via hierarchy labels'
);

-- 25: Unsubscribed active business + active property ALSO accepts admin tenant import with zero subscriptions/payments created
DO $s15e_commit_active_nosub$
DECLARE
  v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_active_nosub', true)::uuid;
  v_bed uuid := pg_catalog.current_setting('binro_test.s15e_ns_bed_1', true)::uuid;
  v_res jsonb;
BEGIN
  v_res := public.admin_commit_tenant_import(
    'e5000000-0000-0000-0000-000000000001',
    v_prop,
    'active_unsubscribed.xlsx',
    'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
    pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'row_index', 1,
        'full_name', 'Unsub Active Tenant',
        'phone', '9877700601',
        'bed_id', v_bed,
        'check_in_date', '2026-12-07'
      )
    ),
    'row_isolated',
    true
  );

  PERFORM pg_catalog.set_config(
    'binro_test.s15e_nosub_commit',
    format('%s|%s|%s', v_res ->> 'status', v_res ->> 'created_count', ((v_res -> 'rows' -> 0 ->> 'stay_id') IS NOT NULL)::text),
    true
  );
END
$s15e_commit_active_nosub$;

SELECT is(
  pg_catalog.current_setting('binro_test.s15e_nosub_commit', true),
  'completed|1|true',
  'Active business without subscription accepts admin tenant+stay import cleanly'
);

-- 26: Verify (as postgres) zero subscriptions fabricated for pending_owner or unsubscribed active businesses,
--     and admin_tenant_write_contexts is completely empty after commits complete
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    (SELECT count(*)::int FROM public.subscriptions
     WHERE business_id IN (
       pg_catalog.current_setting('binro_test.s15e_biz_pending', true)::uuid,
       pg_catalog.current_setting('binro_test.s15e_biz_active_nosub', true)::uuid
     ))
    || '|' ||
    (SELECT count(*)::int FROM public.subscription_payments
     WHERE business_id IN (
       pg_catalog.current_setting('binro_test.s15e_biz_pending', true)::uuid,
       pg_catalog.current_setting('binro_test.s15e_biz_active_nosub', true)::uuid
     ))
    || '|' ||
    (SELECT count(*)::int FROM app_private.admin_tenant_write_contexts)
  ),
  '0|0|0',
  'Imports never fabricate subscriptions or subscription payments, and clean up admin_tenant_write_contexts'
);

-- 27: Row-isolated mixed commit under service_role: valid rows succeed, duplicate skipped, bad rows fail with 0 orphaned tenants
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

DO $s15e_commit_active_mixed$
DECLARE
  v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid;
  v_b_occ uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_occ', true)::uuid;
  v_b_f1 uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_free_1', true)::uuid;
  v_b_f2 uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_free_2', true)::uuid;
  v_b_inact uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_inact', true)::uuid;
  v_res jsonb;
BEGIN
  v_res := public.admin_commit_tenant_import(
    'e5000000-0000-0000-0000-000000000001',
    v_prop,
    'active_mixed_batch.xlsx',
    'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    pg_catalog.jsonb_build_array(
      -- 1: Valid tenant + bed B2-Free
      pg_catalog.jsonb_build_object('row_index', 1, 'full_name', 'Active Valid One', 'phone', '9877700501', 'bed_id', v_b_f1, 'check_in_date', '2026-12-06'),
      -- 2: Duplicate existing tenant (should skip)
      pg_catalog.jsonb_build_object('row_index', 2, 'full_name', 'Existing Senior', 'phone', '9877700111'),
      -- 3: Inactive bed (should fail with 0 orphaned tenant)
      pg_catalog.jsonb_build_object('row_index', 3, 'full_name', 'Orphan Check Inactive', 'phone', '9877700503', 'bed_id', v_b_inact, 'check_in_date', '2026-12-06'),
      -- 4: Duplicate bed within same batch targeting B2-Free (should fail with 0 orphaned tenant)
      pg_catalog.jsonb_build_object('row_index', 4, 'full_name', 'Orphan Check DupBed', 'phone', '9877700504', 'bed_id', v_b_f1, 'check_in_date', '2026-12-06'),
      -- 5: Already occupied bed (should fail with 0 orphaned tenant)
      pg_catalog.jsonb_build_object('row_index', 5, 'full_name', 'Orphan Check OccBed', 'phone', '9877700505', 'bed_id', v_b_occ, 'check_in_date', '2026-12-06'),
      -- 6: Subsequent valid row after failed rows still succeeds cleanly
      pg_catalog.jsonb_build_object('row_index', 6, 'full_name', 'Active Valid Two', 'phone', '9877700506', 'bed_id', v_b_f2, 'check_in_date', '2026-12-06')
    ),
    'row_isolated',
    true
  );

  PERFORM pg_catalog.set_config(
    'binro_test.s15e_mixed_commit',
    format(
      '%s|%s|%s|%s|%s',
      v_res ->> 'status',
      v_res ->> 'created_count',
      v_res ->> 'skipped_count',
      v_res ->> 'failed_count',
      (v_res -> 'rows' -> 1 ->> 'outcome')
    ),
    true
  );
  PERFORM pg_catalog.set_config('binro_test.s15e_mixed_batch_id', v_res ->> 'batch_id', true);
  PERFORM pg_catalog.set_config('binro_test.s15e_t_active_one', (v_res -> 'rows' -> 0 ->> 'tenant_id'), true);
END
$s15e_commit_active_mixed$;

RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  pg_catalog.current_setting('binro_test.s15e_mixed_commit', true) || '|' ||
  (
    SELECT count(*)::int
    FROM public.tenants AS t
    WHERE t.property_id = pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid
      AND t.full_name IN ('Orphan Check Inactive', 'Orphan Check DupBed', 'Orphan Check OccBed')
  ),
  'completed_with_errors|2|1|3|skipped|0',
  'Row-isolated commit creates valid rows, skips duplicates, fails bad rows, and leaves ZERO orphaned tenants'
);

-- 28: Cross-property stay protection (23503) inside verified postgres admin context
SELECT throws_ok(
  $$
    DO $xprop_stay$
    DECLARE
      v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid;
      v_t_other uuid := pg_catalog.current_setting('binro_test.s15e_t_pend_bed', true)::uuid;
      v_bed uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_free_1', true)::uuid;
    BEGIN
      INSERT INTO app_private.admin_tenant_write_contexts (
        transaction_xid, backend_pid, admin_id, auth_user_id, property_id
      )
      VALUES (
        pg_catalog.pg_current_xact_id(),
        pg_catalog.pg_backend_pid(),
        'e5000000-0000-0000-0000-000000000001',
        'e5010000-0000-0000-0000-000000000001',
        v_prop
      );

      INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, created_by)
      VALUES (v_prop, v_t_other, v_bed, CURRENT_DATE, 'active', 'e5010000-0000-0000-0000-000000000001');
    END
    $xprop_stay$;
  $$,
  '23503',
  NULL,
  'Cross-property tenant stay target is blocked with 23503 even inside admin write context'
);

-- 29: Authentic owner attempt targeting an admin-imported occupied bed hits 23505 (one active stay per bed)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"e5010000-0000-0000-0000-000000000004","role":"authenticated"}';

SELECT throws_ok(
  $$
    DO $dup_stay$
    DECLARE
      v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid;
      v_bed uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_free_1', true)::uuid;
      v_t2 uuid;
    BEGIN
      INSERT INTO public.tenants (property_id, full_name, phone_e164, status, created_by)
      VALUES (v_prop, 'Concurrent Contender', '+919877700599', 'active', 'e5010000-0000-0000-0000-000000000004')
      RETURNING id INTO v_t2;

      INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status, created_by)
      VALUES (v_prop, v_t2, v_bed, CURRENT_DATE, 'active', 'e5010000-0000-0000-0000-000000000004');
    END
    $dup_stay$;
  $$,
  '23505',
  NULL,
  'Authenticated second active stay targeting an admin-imported bed is blocked with 23505'
);

-- 30: Idempotent replay of identical (property_id, file_sha256) creates ZERO extra tenants/stays/batches/audits
RESET ROLE;
RESET "request.jwt.claims";

SELECT pg_catalog.set_config(
  'binro_test.s15e_pre_replay_counts',
  (
    (SELECT count(*) FROM public.tenants)::text || '|' ||
    (SELECT count(*) FROM public.tenant_stays)::text || '|' ||
    (SELECT count(*) FROM app_private.tenant_import_batches)::text || '|' ||
    (SELECT count(*) FROM app_private.platform_audit_logs)::text
  ),
  true
);

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT pg_catalog.set_config(
  'binro_test.s15e_replay_res',
  (
    public.admin_commit_tenant_import(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid,
      'active_mixed_batch.xlsx',
      'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      '[{"full_name":"Ignored Replay Row","phone":"9877700999"}]'::jsonb,
      'row_isolated',
      true
    )
  )::text,
  true
);

RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    (
      (pg_catalog.current_setting('binro_test.s15e_replay_res', true)::jsonb ->> 'idempotent_replay')
      || '|' ||
      ((pg_catalog.current_setting('binro_test.s15e_replay_res', true)::jsonb ->> 'batch_id')
        = pg_catalog.current_setting('binro_test.s15e_mixed_batch_id', true))::text
      || '|' ||
      (pg_catalog.current_setting('binro_test.s15e_replay_res', true)::jsonb ->> 'created_count')
      || '|' ||
      (
        (
          (SELECT count(*) FROM public.tenants)::text || '|' ||
          (SELECT count(*) FROM public.tenant_stays)::text || '|' ||
          (SELECT count(*) FROM app_private.tenant_import_batches)::text || '|' ||
          (SELECT count(*) FROM app_private.platform_audit_logs)::text
        ) = pg_catalog.current_setting('binro_test.s15e_pre_replay_counts', true)
      )::text
    )
  ),
  'true|true|2|true',
  'Re-submitting same (property_id, file_sha256) performs idempotent replay with zero duplicate rows or audit entries'
);

-- 31..34: Admin Directory, Detail, PII-Free Audits & Batch Listing (as service_role)
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

-- 31: admin_list_tenants supports business/property/occupancy/search filters & exposes admin attribution
SELECT is(
  (
    SELECT
      count(*)::int || '|' ||
      max(created_by_admin_name) || '|' ||
      bool_and(has_active_stay AND bed_label = 'B2-Free')::text
    FROM public.admin_list_tenants(
      'e5000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.s15e_biz_active', true)::uuid,
      pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid,
      'active',
      'occupied',
      'Active Valid One',
      20,
      0
    )
  ),
  '1|Stage 15E Platform Admin|true',
  'admin_list_tenants filters cleanly by business, property, occupancy, and search while exposing admin attribution'
);

-- 32: admin_get_tenant_detail exposes full stay history + agreement + deposit metadata for existing tenant
SELECT is(
  (
    SELECT
      jsonb_array_length(d -> 'stays')::text || '|' ||
      jsonb_array_length(d -> 'rent_agreements')::text || '|' ||
      jsonb_array_length(d -> 'security_deposits')::text || '|' ||
      (d -> 'current_occupancy' ->> 'bed_label')
    FROM (
      SELECT public.admin_get_tenant_detail(
        'e5000000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.s15e_t_existing_occ', true)::uuid
      ) AS d
    ) AS q
  ),
  '2|1|1|B1-Occ',
  'admin_get_tenant_detail returns current occupancy, closed+active stay history, agreements, and deposits read-only'
);

-- 33: admin_get_tenant_detail for imported tenant exposes attribution & platform audit logs
SELECT is(
  (
    SELECT
      (d -> 'tenant' ->> 'created_by_admin_id') || '|' ||
      (jsonb_array_length(d -> 'audit_logs') >= 3)::text
    FROM (
      SELECT public.admin_get_tenant_detail(
        'e5000000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.s15e_t_active_one', true)::uuid
      ) AS d
    ) AS q
  ),
  'e5000000-0000-0000-0000-000000000001|true',
  'admin_get_tenant_detail exposes created_by_admin_id and related tenant/stay/batch platform audit logs'
);

-- 34: Platform audit logs contain zero raw PII (phones/names/notes) in state/metadata
SELECT is(
  (
    SELECT count(*)::int
    FROM public.admin_list_platform_audit_logs(
      'e5000000-0000-0000-0000-000000000001',
      NULL,
      NULL,
      100,
      0
    ) AS l
    WHERE l.entity_type IN ('tenant', 'tenant_stay', 'tenant_import_batch')
      AND (
        COALESCE(l.new_state::text, '') ~ '9877700|Pend Tenant|Active Valid|Unsub Active'
        OR COALESCE(l.metadata::text, '') ~ '9877700|Pend Tenant|Active Valid|Unsub Active'
      )
  ),
  0,
  'Stage 15E platform audit logs never store raw tenant PII (phones or full names)'
);

-- 35: admin_list_tenant_import_batches lists committed batches accurately (3 batches: 2 + 1 + 2 = 5 created)
SELECT is(
  (
    SELECT count(*)::int || '|' || sum(created_count)::int
    FROM public.admin_list_tenant_import_batches(
      'e5000000-0000-0000-0000-000000000001',
      NULL, NULL, NULL, 20, 0
    )
  ),
  '3|5',
  'admin_list_tenant_import_batches reports all committed import batches and aggregate created counts'
);

-- 36: Existing closed stays, rent agreements, payments, and security deposits remain untouched (verified as postgres)
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    SELECT
      (SELECT ts.status || '|' || ts.check_out_date::text FROM public.tenant_stays AS ts WHERE ts.id = pg_catalog.current_setting('binro_test.s15e_stay_vacated', true)::uuid)
      || '|' ||
      (SELECT ra.status FROM public.rent_agreements AS ra WHERE ra.id = pg_catalog.current_setting('binro_test.s15e_agmt_id', true)::uuid)
      || '|' ||
      (SELECT sd.status FROM public.security_deposits AS sd WHERE sd.id = pg_catalog.current_setting('binro_test.s15e_dep_id', true)::uuid)
      || '|' ||
      (SELECT p.status FROM public.payments AS p WHERE p.id = pg_catalog.current_setting('binro_test.s15e_pay_id', true)::uuid)
  ),
  'vacated|' || (CURRENT_DATE - 30)::text || '|active|open|posted',
  'Existing closed historical stays, active rent agreements, security deposits, and payments remain untouched'
);

-- 37: Authenticated owner/warden occupancy flow continues working cleanly alongside Stage 15E-A
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"e5010000-0000-0000-0000-000000000006","role":"authenticated"}';

SELECT lives_ok(
  $$
    DO $warden_check$
    DECLARE
      v_prop uuid := pg_catalog.current_setting('binro_test.s15e_prop_active', true)::uuid;
      v_bed uuid := pg_catalog.current_setting('binro_test.s15e_a_bed_free_3', true)::uuid;
      v_t uuid;
    BEGIN
      INSERT INTO public.tenants (property_id, full_name, phone_e164, status)
      VALUES (v_prop, 'Warden Created Tenant', '+919877700701', 'active')
      RETURNING id INTO v_t;

      INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date, status)
      VALUES (v_prop, v_t, v_bed, CURRENT_DATE, 'active');
    END
    $warden_check$;
  $$,
  'Existing authenticated warden/owner tenant + stay flow continues working normally alongside Stage 15E-A'
);

SELECT * FROM finish();

ROLLBACK;
