-- ============================================================================
-- BinRo PG — Stage 15E-A: Internal Tenant Management & Bulk Excel Import
--                         Database Foundation
-- ============================================================================
-- Applies after: 20261210100000_stage_15a_admin_portal_read_api.sql
--
-- Scope:
--   1. Private internal admin platform-role enforcement helper
--      (`app_private.require_active_platform_admin(uuid, boolean)`).
--   2. Transaction-scoped admin tenant write context table
--      (`app_private.admin_tenant_write_contexts`) replacing forgeable GUC-only
--      authorization for `public.tenant_stays` inserts during admin imports.
--   3. Private tenant import batch, row outcome, and admin attribution tables
--      (`app_private.tenant_import_batches`,
--       `app_private.tenant_import_batch_rows`,
--       `app_private.admin_tenant_attributions`,
--       `app_private.admin_stay_attributions`) preserving exact Suite 03
--      `columns_are` definitions on `public.tenants` and `public.tenant_stays`.
--   4. Extended `app_private.platform_audit_logs` entity_type and action CHECK
--      constraints supporting PII-free admin tenant and import batch audit logs.
--   5. Updated `app_private.lock_and_validate_stay_target(uuid, uuid, uuid)`
--      honoring verified transaction-scoped platform_admin context while
--      preserving 100% of authenticated/anon access checks, anti-probing,
--      top-down FOR SHARE locking, `40001` concurrency revalidation, and ACLs.
--   6. Six `service_role`-only internal admin RPCs:
--        - `public.admin_list_tenants(...)`
--        - `public.admin_get_tenant_detail(...)`
--        - `public.admin_list_property_inventory_beds(...)`
--        - `public.admin_preview_tenant_import(...)`
--        - `public.admin_commit_tenant_import(...)`
--        - `public.admin_list_tenant_import_batches(...)`
--
-- Invariants preserved:
--   - Exact column sets of `public.tenants` (12) and `public.tenant_stays` (13)
--     verified by Suite 03 (`03_tenant_and_occupancy_schema.sql`).
--   - Suite 10 `%invitation%` naming invariant.
--   - `app_private` schema isolation (`PUBLIC`, `anon`, `service_role` revoked).
--   - Zero mutation of rent agreements, billing periods, payments,
--     allocations, security deposits, or closed historical stays.
--   - No fabricated subscriptions or subscription payments during admin
--     tenant onboarding imports (`pending_owner` and `active` businesses with
--     `active` properties are supported even without a paid subscription).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Strict Platform Admin Helper (Role Separation + Optional Auth Link)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.require_active_platform_admin(
  p_admin_id uuid,
  p_require_auth_user boolean DEFAULT false
)
RETURNS app_private.internal_admins
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF v_admin.role IS DISTINCT FROM 'platform_admin' THEN
    RAISE EXCEPTION 'Platform admin role is required for this operation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(p_require_auth_user, false) AND v_admin.auth_user_id IS NULL THEN
    RAISE EXCEPTION 'Platform admin must be linked to an auth user to attribute created records'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN v_admin;
END;
$$;

ALTER FUNCTION app_private.require_active_platform_admin(uuid, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.require_active_platform_admin(uuid, boolean)
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Private Write Context, Import Batch & Attribution Tables (app_private)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.admin_tenant_write_contexts (
  transaction_xid xid8 NOT NULL,
  backend_pid integer NOT NULL,
  admin_id uuid NOT NULL REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (transaction_xid, backend_pid)
);

CREATE OR REPLACE FUNCTION app_private.guard_admin_tenant_write_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_user IS DISTINCT FROM 'postgres' THEN
      RAISE EXCEPTION 'Direct deletion from admin_tenant_write_contexts is not permitted'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;

  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modification of admin_tenant_write_contexts is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR NEW.backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid() THEN
    RAISE EXCEPTION 'Admin tenant write context must match current transaction and backend PID'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ia.*
  INTO v_admin
  FROM app_private.internal_admins AS ia
  WHERE ia.id = NEW.admin_id
    AND ia.status = 'active'
    AND ia.role = 'platform_admin'
    AND ia.auth_user_id IS NOT NULL
    AND ia.auth_user_id = NEW.auth_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admin tenant write context requires an active linked platform_admin'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_admin_tenant_write_context() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_admin_tenant_write_context()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_admin_tenant_write_context_trg ON app_private.admin_tenant_write_contexts;
CREATE TRIGGER guard_admin_tenant_write_context_trg
  BEFORE INSERT OR UPDATE OR DELETE ON app_private.admin_tenant_write_contexts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_admin_tenant_write_context();

ALTER TABLE app_private.admin_tenant_write_contexts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.admin_tenant_write_contexts
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS app_private.tenant_import_batches (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  imported_by_admin_id uuid NOT NULL REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  imported_by_auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  file_name text NOT NULL,
  file_sha256 text NOT NULL,
  execution_mode text NOT NULL,
  authorization_attested boolean NOT NULL,
  status text NOT NULL DEFAULT 'completed',
  total_rows integer NOT NULL,
  created_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  completed_at timestamptz,

  CONSTRAINT tenant_import_batches_file_name_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(file_name)) > 0
      AND pg_catalog.char_length(file_name) <= 255
      AND file_name !~ '[[:cntrl:]]'
    ),
  CONSTRAINT tenant_import_batches_sha256_chk
    CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT tenant_import_batches_execution_mode_chk
    CHECK (execution_mode IN ('row_isolated')),
  CONSTRAINT tenant_import_batches_attested_chk
    CHECK (authorization_attested = true),
  CONSTRAINT tenant_import_batches_status_chk
    CHECK (status IN ('completed', 'completed_with_errors', 'failed')),
  CONSTRAINT tenant_import_batches_counts_chk
    CHECK (
      total_rows > 0
      AND total_rows <= 500
      AND created_count >= 0
      AND skipped_count >= 0
      AND failed_count >= 0
      AND (created_count + skipped_count + failed_count) <= total_rows
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS tenant_import_batches_property_sha_uidx
  ON app_private.tenant_import_batches (property_id, file_sha256);

CREATE INDEX IF NOT EXISTS tenant_import_batches_business_created_idx
  ON app_private.tenant_import_batches (business_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS tenant_import_batches_property_created_idx
  ON app_private.tenant_import_batches (property_id, created_at DESC, id DESC);

ALTER TABLE app_private.tenant_import_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.tenant_import_batches
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS app_private.tenant_import_batch_rows (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES app_private.tenant_import_batches(id) ON DELETE RESTRICT,
  row_index integer NOT NULL,
  outcome text NOT NULL,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
  stay_id uuid REFERENCES public.tenant_stays(id) ON DELETE RESTRICT,
  matched_tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT tenant_import_batch_rows_batch_row_uq
    UNIQUE (batch_id, row_index),
  CONSTRAINT tenant_import_batch_rows_row_index_chk
    CHECK (row_index >= 1),
  CONSTRAINT tenant_import_batch_rows_outcome_chk
    CHECK (outcome IN ('created', 'skipped', 'failed')),
  CONSTRAINT tenant_import_batch_rows_state_chk
    CHECK (
      (outcome = 'created' AND tenant_id IS NOT NULL AND matched_tenant_id IS NULL)
      OR (outcome = 'skipped' AND tenant_id IS NULL AND stay_id IS NULL)
      OR (outcome = 'failed' AND tenant_id IS NULL AND stay_id IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS tenant_import_batch_rows_batch_idx
  ON app_private.tenant_import_batch_rows (batch_id, row_index ASC);

ALTER TABLE app_private.tenant_import_batch_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.tenant_import_batch_rows
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS app_private.admin_tenant_attributions (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  created_by_admin_id uuid NOT NULL REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES app_private.tenant_import_batches(id) ON DELETE RESTRICT,
  batch_row_id uuid REFERENCES app_private.tenant_import_batch_rows(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS admin_tenant_attributions_admin_idx
  ON app_private.admin_tenant_attributions (created_by_admin_id, created_at DESC);

CREATE INDEX IF NOT EXISTS admin_tenant_attributions_batch_idx
  ON app_private.admin_tenant_attributions (batch_id)
  WHERE batch_id IS NOT NULL;

ALTER TABLE app_private.admin_tenant_attributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.admin_tenant_attributions
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS app_private.admin_stay_attributions (
  stay_id uuid PRIMARY KEY REFERENCES public.tenant_stays(id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  created_by_admin_id uuid NOT NULL REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  batch_id uuid REFERENCES app_private.tenant_import_batches(id) ON DELETE RESTRICT,
  batch_row_id uuid REFERENCES app_private.tenant_import_batch_rows(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS admin_stay_attributions_admin_idx
  ON app_private.admin_stay_attributions (created_by_admin_id, created_at DESC);

CREATE INDEX IF NOT EXISTS admin_stay_attributions_batch_idx
  ON app_private.admin_stay_attributions (batch_id)
  WHERE batch_id IS NOT NULL;

ALTER TABLE app_private.admin_stay_attributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.admin_stay_attributions
  FROM PUBLIC, anon, authenticated, service_role;

-- Prevent any deletion of committed import batch records or attributions.
CREATE OR REPLACE FUNCTION app_private.guard_import_records_no_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Tenant import batch and attribution records are append-only and cannot be deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_import_records_no_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_import_records_no_delete()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_tenant_import_batches_no_delete_trg ON app_private.tenant_import_batches;
CREATE TRIGGER guard_tenant_import_batches_no_delete_trg
  BEFORE DELETE ON app_private.tenant_import_batches
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_import_records_no_delete();

DROP TRIGGER IF EXISTS guard_tenant_import_batch_rows_no_delete_trg ON app_private.tenant_import_batch_rows;
CREATE TRIGGER guard_tenant_import_batch_rows_no_delete_trg
  BEFORE DELETE ON app_private.tenant_import_batch_rows
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_import_records_no_delete();

DROP TRIGGER IF EXISTS guard_admin_tenant_attributions_no_delete_trg ON app_private.admin_tenant_attributions;
CREATE TRIGGER guard_admin_tenant_attributions_no_delete_trg
  BEFORE DELETE ON app_private.admin_tenant_attributions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_import_records_no_delete();

DROP TRIGGER IF EXISTS guard_admin_stay_attributions_no_delete_trg ON app_private.admin_stay_attributions;
CREATE TRIGGER guard_admin_stay_attributions_no_delete_trg
  BEFORE DELETE ON app_private.admin_stay_attributions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_import_records_no_delete();

-- ----------------------------------------------------------------------------
-- 3. Extend Platform Audit Constraints (Tenants, Stays & Import Batches)
-- ----------------------------------------------------------------------------

ALTER TABLE app_private.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_entity_type_valid_chk;

ALTER TABLE app_private.platform_audit_logs
  ADD CONSTRAINT platform_audit_entity_type_valid_chk
  CHECK (
    entity_type IN (
      'business',
      'property',
      'pending_owner_registration',
      'property_member',
      'property_member_permission',
      'subscription',
      'subscription_payment',
      'tenant',
      'tenant_stay',
      'tenant_import_batch'
    )
  );

ALTER TABLE app_private.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_action_valid_chk;

ALTER TABLE app_private.platform_audit_logs
  ADD CONSTRAINT platform_audit_action_valid_chk
  CHECK (
    action IN (
      'business_created',
      'business_updated',
      'business_status_changed',
      'property_created',
      'property_linked_to_business',
      'pending_owner_created',
      'owner_onboarding_sent',
      'owner_claimed_business',
      'owner_onboarding_rejected',
      'owner_onboarding_cancelled',
      'warden_assigned_by_admin',
      'warden_permission_changed',
      'subscription_created',
      'subscription_status_changed',
      'subscription_payment_recorded',
      'subscription_payment_verified',
      'subscription_payment_rejected',
      'subscription_payment_reversed',
      'tenant_created_by_admin',
      'tenant_stay_created_by_admin',
      'tenant_bulk_import_committed'
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Private Helper: Validate Target Property & Business Eligibility + Bed Resolution
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.validate_admin_tenant_target_property(
  p_property_id uuid
)
RETURNS TABLE (
  property_id uuid,
  property_name text,
  property_status text,
  business_id uuid,
  business_name text,
  business_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prop_id uuid;
  v_prop_name text;
  v_prop_status text;
  v_biz_id uuid;
  v_biz_name text;
  v_biz_status text;
BEGIN
  IF p_property_id IS NULL THEN
    RAISE EXCEPTION 'property_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT
    p.id,
    p.name,
    p.status,
    b.id,
    b.name,
    b.status
  INTO
    v_prop_id,
    v_prop_name,
    v_prop_status,
    v_biz_id,
    v_biz_name,
    v_biz_status
  FROM public.properties AS p
  JOIN public.business_properties AS bp
    ON bp.property_id = p.id
  JOIN public.businesses AS b
    ON b.id = bp.business_id
  WHERE p.id = p_property_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target property or linked business not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Target property must be active (current status: %)', v_prop_status
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_biz_status NOT IN ('pending_owner', 'active') THEN
    RAISE EXCEPTION 'Target business status (%) is not eligible for internal tenant operations', v_biz_status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN QUERY
  SELECT
    v_prop_id,
    v_prop_name,
    v_prop_status,
    v_biz_id,
    v_biz_name,
    v_biz_status;
END;
$$;

ALTER FUNCTION app_private.validate_admin_tenant_target_property(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.validate_admin_tenant_target_property(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Updated Stay Locking Helper Supporting Verified Admin TX Write Context
-- ----------------------------------------------------------------------------
-- Preserves exact Stage 14D authenticated behavior, lock order (Tiers 1 -> 6),
-- anti-probing (23503 vs 42501), `40001` revalidation variable structure, and
-- ACLs (`PUBLIC` and `anon` revoked; `authenticated` granted).

CREATE OR REPLACE FUNCTION app_private.lock_and_validate_stay_target(
  p_property_id uuid,
  p_bed_id uuid,
  p_tenant_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_raw_claims text;
  v_jwt_role text;
  v_admin_context_valid boolean := false;
  v_business_status text;

  v_disc_bed_property_id uuid;
  v_disc_room_id uuid;
  v_disc_floor_id uuid;
  v_disc_building_id uuid;
  v_disc_tenant_property_id uuid;

  v_property_status text;
  v_building_property_id uuid;
  v_building_is_active boolean;
  v_floor_property_id uuid;
  v_floor_building_id uuid;
  v_floor_is_active boolean;
  v_room_property_id uuid;
  v_room_floor_id uuid;
  v_room_is_active boolean;
  v_bed_property_id uuid;
  v_bed_room_id uuid;
  v_bed_is_active boolean;
  v_tenant_property_id uuid;
  v_tenant_status text;
BEGIN
  IF p_property_id IS NULL OR p_bed_id IS NULL OR p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'property_id, bed_id, and tenant_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_caller_id := (SELECT auth.uid());

  IF v_caller_id IS NOT NULL THEN
    -- Authenticated app path (Stage 14D): require occupancy_management = 'edit'
    -- and entitled subscription before inspecting any protected rows.
    IF NOT app_private.has_property_permission(p_property_id, 'occupancy_management', 'edit') THEN
      RAISE EXCEPTION 'Occupancy management edit permission and entitled subscription required for this property'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSE
    -- Unauthenticated or internal admin server path:
    -- Reject any anon/authenticated JWT claims session immediately.
    v_raw_claims := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
    IF v_raw_claims IS NOT NULL THEN
      BEGIN
        v_jwt_role := (v_raw_claims::jsonb) ->> 'role';
      EXCEPTION
        WHEN OTHERS THEN
          RAISE EXCEPTION 'Authentication required'
            USING ERRCODE = 'insufficient_privilege';
      END;

      IF v_jwt_role IN ('anon', 'authenticated') THEN
        RAISE EXCEPTION 'Authentication required'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;

    -- Internal admin path is valid ONLY when executed as postgres inside a
    -- transaction carrying a matching private write context row for an active
    -- linked platform_admin targeting p_property_id.
    IF current_user = 'postgres' THEN
      SELECT EXISTS (
        SELECT 1
        FROM app_private.admin_tenant_write_contexts AS ctx
        JOIN app_private.internal_admins AS ia
          ON ia.id = ctx.admin_id
        WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
          AND ctx.backend_pid = pg_catalog.pg_backend_pid()
          AND ctx.property_id = p_property_id
          AND ia.status = 'active'
          AND ia.role = 'platform_admin'
          AND ia.auth_user_id IS NOT NULL
          AND ia.auth_user_id = ctx.auth_user_id
      )
      INTO v_admin_context_valid;
    END IF;

    IF NOT v_admin_context_valid THEN
      RAISE EXCEPTION 'Authentication required'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- Step 1 (Lock-Free Discovery — Bed Hierarchy):
  SELECT
    bd.property_id,
    bd.room_id,
    rm.floor_id,
    fl.building_id
  INTO
    v_disc_bed_property_id,
    v_disc_room_id,
    v_disc_floor_id,
    v_disc_building_id
  FROM public.beds AS bd
  JOIN public.rooms AS rm ON rm.id = bd.room_id
  JOIN public.floors AS fl ON fl.id = rm.floor_id
  WHERE bd.id = p_bed_id;

  IF NOT FOUND THEN
    IF v_admin_context_valid THEN
      RAISE EXCEPTION 'Target bed does not exist'
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    RAISE EXCEPTION 'Target bed is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_disc_bed_property_id <> p_property_id THEN
    IF NOT v_admin_context_valid
       AND NOT app_private.has_property_permission(v_disc_bed_property_id, 'room_bed_management', 'view_only') THEN
      RAISE EXCEPTION 'Target bed is not accessible in this property'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RAISE EXCEPTION 'Target bed belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Step 1 (Lock-Free Discovery — Tenant):
  SELECT tn.property_id
  INTO v_disc_tenant_property_id
  FROM public.tenants AS tn
  WHERE tn.id = p_tenant_id;

  IF NOT FOUND THEN
    IF v_admin_context_valid THEN
      RAISE EXCEPTION 'Target tenant does not exist'
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    RAISE EXCEPTION 'Target tenant is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_disc_tenant_property_id <> p_property_id THEN
    IF NOT v_admin_context_valid
       AND NOT app_private.has_property_permission(v_disc_tenant_property_id, 'tenant_management', 'view_only') THEN
      RAISE EXCEPTION 'Target tenant is not accessible in this property'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RAISE EXCEPTION 'Target tenant belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Tier 0 (Business status check for admin import path, locked FOR SHARE above Tier 1):
  IF v_admin_context_valid THEN
    SELECT b.status
    INTO v_business_status
    FROM public.business_properties AS bp
    JOIN public.businesses AS b
      ON b.id = bp.business_id
    WHERE bp.property_id = p_property_id
    FOR SHARE OF b;

    IF NOT FOUND OR v_business_status NOT IN ('pending_owner', 'active') THEN
      RAISE EXCEPTION 'Target business is suspended, archived, or unlinked'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Step 4: Acquire FOR SHARE locks strictly top-down (Tiers 1 -> 6) and
  -- revalidate hierarchy links under locks to catch concurrent DDL/moves (40001).

  -- Tier 1: public.properties
  SELECT p.status
  INTO v_property_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 2: public.buildings
  SELECT b.property_id, b.is_active
  INTO v_building_property_id, v_building_is_active
  FROM public.buildings AS b
  WHERE b.id = v_disc_building_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target building is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 3: public.floors
  SELECT fl.property_id, fl.building_id, fl.is_active
  INTO v_floor_property_id, v_floor_building_id, v_floor_is_active
  FROM public.floors AS fl
  WHERE fl.id = v_disc_floor_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target floor is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 4: public.rooms
  SELECT rm.property_id, rm.floor_id, rm.is_active
  INTO v_room_property_id, v_room_floor_id, v_room_is_active
  FROM public.rooms AS rm
  WHERE rm.id = v_disc_room_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target room is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 5: public.beds
  SELECT bd.property_id, bd.room_id, bd.is_active
  INTO v_bed_property_id, v_bed_room_id, v_bed_is_active
  FROM public.beds AS bd
  WHERE bd.id = p_bed_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target bed is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 6: public.tenants
  SELECT tn.property_id, tn.status
  INTO v_tenant_property_id, v_tenant_status
  FROM public.tenants AS tn
  WHERE tn.id = p_tenant_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target tenant is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Revalidate hierarchy links under locks (abort with 40001 rather than locking upward).
  IF v_bed_property_id <> p_property_id
     OR v_room_property_id <> p_property_id
     OR v_floor_property_id <> p_property_id
     OR v_building_property_id <> p_property_id
     OR v_tenant_property_id <> p_property_id
     OR v_bed_room_id IS DISTINCT FROM v_disc_room_id
     OR v_room_floor_id IS DISTINCT FROM v_disc_floor_id
     OR v_floor_building_id IS DISTINCT FROM v_disc_building_id THEN
    RAISE EXCEPTION 'Inventory hierarchy changed concurrently; retry operation'
      USING ERRCODE = 'serialization_failure';
  END IF;

  -- Validate active property, active inventory lineage, and active tenant.
  IF v_property_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot create a stay in an archived property'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_building_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate bed in an inactive building'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_floor_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate bed on an inactive floor'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_room_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate bed in an inactive room'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_bed_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate an inactive bed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_tenant_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot create a stay for an archived tenant'
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

ALTER FUNCTION app_private.lock_and_validate_stay_target(uuid, uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.lock_and_validate_stay_target(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.lock_and_validate_stay_target(uuid, uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Internal Admin Tenant Read & Inventory RPCs (service_role only)
-- ----------------------------------------------------------------------------

-- 6a. List Tenants across PG businesses and properties
CREATE OR REPLACE FUNCTION public.admin_list_tenants(
  p_admin_id uuid,
  p_business_id uuid DEFAULT NULL,
  p_property_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_occupancy text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  tenant_id uuid,
  property_id uuid,
  property_name text,
  property_status text,
  business_id uuid,
  business_name text,
  business_status text,
  full_name text,
  phone_e164 text,
  alternate_phone_e164 text,
  emergency_contact_name text,
  emergency_contact_phone_e164 text,
  status text,
  has_active_stay boolean,
  active_stay_id uuid,
  check_in_date date,
  bed_id uuid,
  bed_label text,
  room_id uuid,
  room_label text,
  floor_id uuid,
  floor_label text,
  building_id uuid,
  building_name text,
  created_by uuid,
  created_by_admin_id uuid,
  created_by_admin_name text,
  import_batch_id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_status text;
  v_occupancy text;
  v_search text;
  v_search_pattern text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_status IS NOT NULL THEN
    v_status := NULLIF(pg_catalog.btrim(p_status), '');
    IF v_status IS NOT NULL AND v_status NOT IN ('active', 'archived') THEN
      RAISE EXCEPTION 'Invalid tenant status filter: %', p_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF p_occupancy IS NOT NULL THEN
    v_occupancy := NULLIF(pg_catalog.btrim(p_occupancy), '');
    IF v_occupancy IS NOT NULL AND v_occupancy NOT IN ('all', 'occupied', 'unassigned') THEN
      RAISE EXCEPTION 'Invalid occupancy filter: %', p_occupancy
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF p_search IS NOT NULL THEN
    IF p_search ~ '[[:cntrl:]]' OR pg_catalog.char_length(p_search) > 120 THEN
      RAISE EXCEPTION 'Search filter must be 120 characters or fewer without control characters'
        USING ERRCODE = 'check_violation';
    END IF;
    v_search := NULLIF(pg_catalog.btrim(p_search), '');
    IF v_search IS NOT NULL THEN
      v_search_pattern := '%' || pg_catalog.replace(
        pg_catalog.replace(
          pg_catalog.replace(v_search, '\', '\\'),
          '%',
          '\%'
        ),
        '_',
        '\_'
      ) || '%';
    END IF;
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      tn.id AS row_tenant_id,
      tn.property_id AS row_property_id,
      pr.name AS row_property_name,
      pr.status AS row_property_status,
      b.id AS row_business_id,
      b.name AS row_business_name,
      b.status AS row_business_status,
      tn.full_name AS row_full_name,
      tn.phone_e164 AS row_phone_e164,
      tn.alternate_phone_e164 AS row_alternate_phone_e164,
      tn.emergency_contact_name AS row_emergency_contact_name,
      tn.emergency_contact_phone_e164 AS row_emergency_contact_phone_e164,
      tn.status AS row_status,
      (ts.id IS NOT NULL) AS row_has_active_stay,
      ts.id AS row_active_stay_id,
      ts.check_in_date AS row_check_in_date,
      bd.id AS row_bed_id,
      bd.bed_label AS row_bed_label,
      rm.id AS row_room_id,
      rm.room_label AS row_room_label,
      fl.id AS row_floor_id,
      fl.floor_label AS row_floor_label,
      bl.id AS row_building_id,
      bl.name AS row_building_name,
      tn.created_by AS row_created_by,
      ata.created_by_admin_id AS row_created_by_admin_id,
      adm.display_name AS row_created_by_admin_name,
      ata.batch_id AS row_import_batch_id,
      tn.created_at AS row_created_at,
      tn.updated_at AS row_updated_at,
      pg_catalog.count(*) OVER()::bigint AS matched_total
    FROM public.tenants AS tn
    JOIN public.properties AS pr
      ON pr.id = tn.property_id
    LEFT JOIN public.business_properties AS bp
      ON bp.property_id = pr.id
    LEFT JOIN public.businesses AS b
      ON b.id = bp.business_id
    LEFT JOIN public.tenant_stays AS ts
      ON ts.tenant_id = tn.id
     AND ts.status = 'active'
    LEFT JOIN public.beds AS bd
      ON bd.id = ts.bed_id
    LEFT JOIN public.rooms AS rm
      ON rm.id = bd.room_id
    LEFT JOIN public.floors AS fl
      ON fl.id = rm.floor_id
    LEFT JOIN public.buildings AS bl
      ON bl.id = fl.building_id
    LEFT JOIN app_private.admin_tenant_attributions AS ata
      ON ata.tenant_id = tn.id
    LEFT JOIN app_private.internal_admins AS adm
      ON adm.id = ata.created_by_admin_id
    WHERE (p_business_id IS NULL OR b.id = p_business_id)
      AND (p_property_id IS NULL OR tn.property_id = p_property_id)
      AND (v_status IS NULL OR tn.status = v_status)
      AND (
        v_occupancy IS NULL
        OR v_occupancy = 'all'
        OR (v_occupancy = 'occupied' AND ts.id IS NOT NULL)
        OR (v_occupancy = 'unassigned' AND ts.id IS NULL)
      )
      AND (
        v_search_pattern IS NULL
        OR tn.full_name ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(tn.phone_e164, '') ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(tn.alternate_phone_e164, '') ILIKE v_search_pattern ESCAPE '\'
        OR pr.name ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(b.name, '') ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(bd.bed_label, '') ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(rm.room_label, '') ILIKE v_search_pattern ESCAPE '\'
      )
    ORDER BY tn.created_at DESC, tn.id DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    base.row_tenant_id,
    base.row_property_id,
    base.row_property_name,
    base.row_property_status,
    base.row_business_id,
    base.row_business_name,
    base.row_business_status,
    base.row_full_name,
    base.row_phone_e164,
    base.row_alternate_phone_e164,
    base.row_emergency_contact_name,
    base.row_emergency_contact_phone_e164,
    base.row_status,
    base.row_has_active_stay,
    base.row_active_stay_id,
    base.row_check_in_date,
    base.row_bed_id,
    base.row_bed_label,
    base.row_room_id,
    base.row_room_label,
    base.row_floor_id,
    base.row_floor_label,
    base.row_building_id,
    base.row_building_name,
    base.row_created_by,
    base.row_created_by_admin_id,
    base.row_created_by_admin_name,
    base.row_import_batch_id,
    base.row_created_at,
    base.row_updated_at,
    base.matched_total
  FROM base
  ORDER BY base.row_created_at DESC, base.row_tenant_id DESC;
END;
$$;

ALTER FUNCTION public.admin_list_tenants(uuid, uuid, uuid, text, text, text, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_tenants(uuid, uuid, uuid, text, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_tenants(uuid, uuid, uuid, text, text, text, integer, integer)
  TO service_role;

-- 6b. Tenant Detail (Read-Only: profile, stay history, agreements, deposits, audit history)
CREATE OR REPLACE FUNCTION public.admin_get_tenant_detail(
  p_admin_id uuid,
  p_tenant_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_tenant public.tenants%ROWTYPE;
  v_property public.properties%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_has_business boolean := false;
  v_created_by_admin_id uuid;
  v_created_by_admin_name text;
  v_import_batch_id uuid;
  v_current_occupancy jsonb := NULL;
  v_stays jsonb := '[]'::jsonb;
  v_agreements jsonb := '[]'::jsonb;
  v_deposits jsonb := '[]'::jsonb;
  v_audit_logs jsonb := '[]'::jsonb;
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT tn.*
  INTO v_tenant
  FROM public.tenants AS tn
  WHERE tn.id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT pr.*
  INTO v_property
  FROM public.properties AS pr
  WHERE pr.id = v_tenant.property_id;

  SELECT b.*
  INTO v_business
  FROM public.business_properties AS bp
  JOIN public.businesses AS b
    ON b.id = bp.business_id
  WHERE bp.property_id = v_property.id;

  v_has_business := FOUND;

  SELECT
    ata.created_by_admin_id,
    adm.display_name,
    ata.batch_id
  INTO
    v_created_by_admin_id,
    v_created_by_admin_name,
    v_import_batch_id
  FROM app_private.admin_tenant_attributions AS ata
  JOIN app_private.internal_admins AS adm
    ON adm.id = ata.created_by_admin_id
  WHERE ata.tenant_id = v_tenant.id;

  SELECT pg_catalog.jsonb_build_object(
    'stay_id', ts.id,
    'status', ts.status,
    'check_in_date', ts.check_in_date,
    'notes', ts.notes,
    'bed_id', bd.id,
    'bed_label', bd.bed_label,
    'bed_is_active', bd.is_active,
    'room_id', rm.id,
    'room_label', rm.room_label,
    'room_is_active', rm.is_active,
    'floor_id', fl.id,
    'floor_label', fl.floor_label,
    'floor_is_active', fl.is_active,
    'building_id', bl.id,
    'building_name', bl.name,
    'building_is_active', bl.is_active,
    'created_by', ts.created_by,
    'created_by_admin_id', asa.created_by_admin_id,
    'created_by_admin_name', adm.display_name,
    'import_batch_id', asa.batch_id,
    'created_at', ts.created_at
  )
  INTO v_current_occupancy
  FROM public.tenant_stays AS ts
  JOIN public.beds AS bd
    ON bd.id = ts.bed_id
  JOIN public.rooms AS rm
    ON rm.id = bd.room_id
  JOIN public.floors AS fl
    ON fl.id = rm.floor_id
  JOIN public.buildings AS bl
    ON bl.id = fl.building_id
  LEFT JOIN app_private.admin_stay_attributions AS asa
    ON asa.stay_id = ts.id
  LEFT JOIN app_private.internal_admins AS adm
    ON adm.id = asa.created_by_admin_id
  WHERE ts.tenant_id = v_tenant.id
    AND ts.status = 'active'
  LIMIT 1;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'stay_id', ts.id,
        'status', ts.status,
        'previous_stay_id', ts.previous_stay_id,
        'check_in_date', ts.check_in_date,
        'check_out_date', ts.check_out_date,
        'notes', ts.notes,
        'bed_id', bd.id,
        'bed_label', bd.bed_label,
        'room_id', rm.id,
        'room_label', rm.room_label,
        'floor_id', fl.id,
        'floor_label', fl.floor_label,
        'building_id', bl.id,
        'building_name', bl.name,
        'created_by', ts.created_by,
        'closed_by', ts.closed_by,
        'created_by_admin_id', asa.created_by_admin_id,
        'created_by_admin_name', adm.display_name,
        'import_batch_id', asa.batch_id,
        'created_at', ts.created_at,
        'updated_at', ts.updated_at
      )
      ORDER BY ts.check_in_date DESC, ts.created_at DESC, ts.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_stays
  FROM public.tenant_stays AS ts
  JOIN public.beds AS bd
    ON bd.id = ts.bed_id
  JOIN public.rooms AS rm
    ON rm.id = bd.room_id
  JOIN public.floors AS fl
    ON fl.id = rm.floor_id
  JOIN public.buildings AS bl
    ON bl.id = fl.building_id
  LEFT JOIN app_private.admin_stay_attributions AS asa
    ON asa.stay_id = ts.id
  LEFT JOIN app_private.internal_admins AS adm
    ON adm.id = asa.created_by_admin_id
  WHERE ts.tenant_id = v_tenant.id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', ra.id,
        'stay_id', ra.stay_id,
        'agreement_number', ra.agreement_number,
        'billing_cycle', ra.billing_cycle,
        'start_date', ra.start_date,
        'end_date', ra.end_date,
        'due_day', ra.due_day,
        'status', ra.status,
        'latest_rent_amount_paise', term_latest.rent_amount_paise,
        'terms_count', COALESCE(term_stats.terms_count, 0),
        'created_at', ra.created_at,
        'updated_at', ra.updated_at
      )
      ORDER BY ra.start_date DESC, ra.created_at DESC, ra.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_agreements
  FROM public.rent_agreements AS ra
  LEFT JOIN LATERAL (
    SELECT t.rent_amount_paise
    FROM public.rent_agreement_terms AS t
    WHERE t.agreement_id = ra.id
    ORDER BY t.effective_from DESC, t.created_at DESC
    LIMIT 1
  ) AS term_latest ON true
  LEFT JOIN LATERAL (
    SELECT pg_catalog.count(*)::bigint AS terms_count
    FROM public.rent_agreement_terms AS t
    WHERE t.agreement_id = ra.id
  ) AS term_stats ON true
  WHERE ra.tenant_id = v_tenant.id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', sd.id,
        'stay_id', sd.stay_id,
        'expected_amount_paise', sd.expected_amount_paise,
        'status', sd.status,
        'settled_at', sd.settled_at,
        'created_at', sd.created_at,
        'updated_at', sd.updated_at
      )
      ORDER BY sd.created_at DESC, sd.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_deposits
  FROM public.security_deposits AS sd
  WHERE sd.tenant_id = v_tenant.id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(audit_item ORDER BY created_at DESC, id DESC),
    '[]'::jsonb
  )
  INTO v_audit_logs
  FROM (
    SELECT
      l.id,
      l.entity_type,
      l.entity_id,
      l.action,
      l.actor_type,
      l.actor_admin_id,
      l.actor_user_id,
      l.previous_state,
      l.new_state,
      l.reason,
      l.metadata,
      l.created_at
    FROM app_private.platform_audit_logs AS l
    WHERE (l.entity_type = 'tenant' AND l.entity_id = v_tenant.id)
       OR (
         l.entity_type = 'tenant_stay'
         AND l.entity_id IN (
           SELECT ts.id
           FROM public.tenant_stays AS ts
           WHERE ts.tenant_id = v_tenant.id
         )
       )
       OR (
         v_import_batch_id IS NOT NULL
         AND l.entity_type = 'tenant_import_batch'
         AND l.entity_id = v_import_batch_id
       )
    ORDER BY l.created_at DESC, l.id DESC
    LIMIT 50
  ) AS audit_item;

  RETURN pg_catalog.jsonb_build_object(
    'tenant', pg_catalog.jsonb_build_object(
      'id', v_tenant.id,
      'property_id', v_tenant.property_id,
      'full_name', v_tenant.full_name,
      'phone_e164', v_tenant.phone_e164,
      'alternate_phone_e164', v_tenant.alternate_phone_e164,
      'emergency_contact_name', v_tenant.emergency_contact_name,
      'emergency_contact_phone_e164', v_tenant.emergency_contact_phone_e164,
      'notes', v_tenant.notes,
      'status', v_tenant.status,
      'created_by', v_tenant.created_by,
      'created_by_admin_id', v_created_by_admin_id,
      'created_by_admin_name', v_created_by_admin_name,
      'import_batch_id', v_import_batch_id,
      'created_at', v_tenant.created_at,
      'updated_at', v_tenant.updated_at
    ),
    'business', CASE
      WHEN v_has_business THEN pg_catalog.jsonb_build_object(
        'id', v_business.id,
        'name', v_business.name,
        'legal_name', v_business.legal_name,
        'status', v_business.status,
        'onboarding_status', v_business.onboarding_status
      )
      ELSE NULL
    END,
    'property', pg_catalog.jsonb_build_object(
      'id', v_property.id,
      'name', v_property.name,
      'city', v_property.city,
      'state', v_property.state,
      'status', v_property.status,
      'owner_user_id', v_property.owner_user_id
    ),
    'current_occupancy', v_current_occupancy,
    'stays', v_stays,
    'rent_agreements', v_agreements,
    'security_deposits', v_deposits,
    'audit_logs', v_audit_logs
  );
END;
$$;

ALTER FUNCTION public.admin_get_tenant_detail(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_get_tenant_detail(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_tenant_detail(uuid, uuid)
  TO service_role;

-- 6c. Property Inventory Beds & Occupancy Summary (for import mapping UI)
CREATE OR REPLACE FUNCTION public.admin_list_property_inventory_beds(
  p_admin_id uuid,
  p_property_id uuid,
  p_include_inactive boolean DEFAULT true
)
RETURNS TABLE (
  property_id uuid,
  property_name text,
  property_status text,
  business_id uuid,
  business_name text,
  business_status text,
  building_id uuid,
  building_name text,
  building_is_active boolean,
  floor_id uuid,
  floor_label text,
  floor_sort_order integer,
  floor_is_active boolean,
  room_id uuid,
  room_label text,
  room_is_active boolean,
  bed_id uuid,
  bed_label text,
  bed_is_active boolean,
  is_effectively_active boolean,
  is_occupied boolean,
  active_stay_id uuid,
  active_tenant_id uuid,
  active_tenant_name text,
  active_check_in_date date
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_target record;
  v_include_inactive boolean := COALESCE(p_include_inactive, true);
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  SELECT t.*
  INTO v_target
  FROM app_private.validate_admin_tenant_target_property(p_property_id) AS t;

  RETURN QUERY
  SELECT
    v_target.property_id,
    v_target.property_name,
    v_target.property_status,
    v_target.business_id,
    v_target.business_name,
    v_target.business_status,
    bl.id AS row_building_id,
    bl.name AS row_building_name,
    bl.is_active AS row_building_is_active,
    fl.id AS row_floor_id,
    fl.floor_label AS row_floor_label,
    fl.sort_order AS row_floor_sort_order,
    fl.is_active AS row_floor_is_active,
    rm.id AS row_room_id,
    rm.room_label AS row_room_label,
    rm.is_active AS row_room_is_active,
    bd.id AS row_bed_id,
    bd.bed_label AS row_bed_label,
    bd.is_active AS row_bed_is_active,
    (bl.is_active AND fl.is_active AND rm.is_active AND bd.is_active) AS row_is_effectively_active,
    (ts.id IS NOT NULL) AS row_is_occupied,
    ts.id AS row_active_stay_id,
    ts.tenant_id AS row_active_tenant_id,
    tn.full_name AS row_active_tenant_name,
    ts.check_in_date AS row_active_check_in_date
  FROM public.beds AS bd
  JOIN public.rooms AS rm
    ON rm.id = bd.room_id
   AND rm.property_id = bd.property_id
  JOIN public.floors AS fl
    ON fl.id = rm.floor_id
   AND fl.property_id = rm.property_id
  JOIN public.buildings AS bl
    ON bl.id = fl.building_id
   AND bl.property_id = fl.property_id
  LEFT JOIN public.tenant_stays AS ts
    ON ts.bed_id = bd.id
   AND ts.status = 'active'
  LEFT JOIN public.tenants AS tn
    ON tn.id = ts.tenant_id
  WHERE bd.property_id = p_property_id
    AND (
      v_include_inactive
      OR (bl.is_active AND fl.is_active AND rm.is_active AND bd.is_active)
    )
  ORDER BY
    bl.name ASC,
    fl.sort_order ASC,
    fl.floor_label ASC,
    rm.room_label ASC,
    bd.bed_label ASC,
    bd.id ASC;
END;
$$;

ALTER FUNCTION public.admin_list_property_inventory_beds(uuid, uuid, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_property_inventory_beds(uuid, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_property_inventory_beds(uuid, uuid, boolean)
  TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Internal Row Validation Helper + Preview & Commit Import RPCs
-- ----------------------------------------------------------------------------

-- Evaluates a single import row without mutating any table, returning normalized
-- fields, resolved inventory bed (if requested), existing DB duplicate match,
-- and any deterministic validation error.
CREATE OR REPLACE FUNCTION app_private.evaluate_tenant_import_row(
  p_property_id uuid,
  p_row jsonb,
  p_default_index integer
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row_index integer;
  v_raw_row_idx text;
  v_full_name text;
  v_phone_raw text;
  v_phone_e164 text;
  v_alt_raw text;
  v_alt_e164 text;
  v_em_name text;
  v_em_phone_raw text;
  v_em_phone_e164 text;
  v_notes text;

  v_bed_id_raw text;
  v_bed_id uuid;
  v_building_name text;
  v_floor_label text;
  v_room_label text;
  v_bed_label text;
  v_check_in_raw text;
  v_check_in_date date;
  v_stay_notes text;

  v_has_any_hierarchy_label boolean := false;
  v_has_all_hierarchy_labels boolean := false;
  v_wants_stay boolean := false;

  v_matched_bed record;
  v_existing_tenant_id uuid;
  v_existing_tenant_status text;
BEGIN
  IF p_row IS NULL OR pg_catalog.jsonb_typeof(p_row) <> 'object' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', p_default_index,
      'valid', false,
      'error_code', 'invalid_row_shape',
      'error_message', 'Each import row must be a JSON object'
    );
  END IF;

  v_raw_row_idx := NULLIF(pg_catalog.btrim(p_row ->> 'row_index'), '');
  IF v_raw_row_idx IS NOT NULL THEN
    IF v_raw_row_idx !~ '^[1-9][0-9]*$' THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', p_default_index,
        'valid', false,
        'error_code', 'invalid_row_index',
        'error_message', 'row_index must be a positive integer'
      );
    END IF;
    v_row_index := v_raw_row_idx::integer;
  ELSE
    v_row_index := p_default_index;
  END IF;

  -- Full name
  v_full_name := p_row ->> 'full_name';
  IF v_full_name IS NULL OR v_full_name ~ '[[:cntrl:]]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_full_name',
      'error_message', 'full_name is required and must not contain control characters'
    );
  END IF;
  v_full_name := NULLIF(pg_catalog.btrim(v_full_name), '');
  IF v_full_name IS NULL OR pg_catalog.char_length(v_full_name) > 120 THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_full_name',
      'error_message', 'full_name must be between 1 and 120 characters'
    );
  END IF;

  -- Phones (accept either phone or phone_e164, alternate_phone or alternate_phone_e164, etc.)
  v_phone_raw := COALESCE(p_row ->> 'phone', p_row ->> 'phone_e164');
  IF v_phone_raw IS NOT NULL AND v_phone_raw ~ '[[:cntrl:]]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_phone',
      'error_message', 'phone contains disallowed control characters'
    );
  END IF;
  BEGIN
    v_phone_e164 := app_private.normalize_tenant_phone_e164(v_phone_raw);
  EXCEPTION
    WHEN OTHERS THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'invalid_phone',
        'error_message', 'Primary phone number is invalid (expected 10/11-digit Indian mobile or +E.164 format)'
      );
  END;

  v_alt_raw := COALESCE(p_row ->> 'alternate_phone', p_row ->> 'alternate_phone_e164');
  IF v_alt_raw IS NOT NULL AND v_alt_raw ~ '[[:cntrl:]]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_alternate_phone',
      'error_message', 'alternate_phone contains disallowed control characters'
    );
  END IF;
  BEGIN
    v_alt_e164 := app_private.normalize_tenant_phone_e164(v_alt_raw);
  EXCEPTION
    WHEN OTHERS THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'invalid_alternate_phone',
        'error_message', 'Alternate phone number is invalid (expected 10/11-digit Indian mobile or +E.164 format)'
      );
  END;

  v_em_name := p_row ->> 'emergency_contact_name';
  IF v_em_name IS NOT NULL AND v_em_name ~ '[[:cntrl:]]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_emergency_contact_name',
      'error_message', 'emergency_contact_name contains disallowed control characters'
    );
  END IF;
  v_em_name := NULLIF(pg_catalog.btrim(v_em_name), '');
  IF v_em_name IS NOT NULL AND pg_catalog.char_length(v_em_name) > 120 THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_emergency_contact_name',
      'error_message', 'emergency_contact_name must be 120 characters or fewer'
    );
  END IF;

  v_em_phone_raw := COALESCE(p_row ->> 'emergency_contact_phone', p_row ->> 'emergency_contact_phone_e164');
  IF v_em_phone_raw IS NOT NULL AND v_em_phone_raw ~ '[[:cntrl:]]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_emergency_contact_phone',
      'error_message', 'emergency_contact_phone contains disallowed control characters'
    );
  END IF;
  BEGIN
    v_em_phone_e164 := app_private.normalize_tenant_phone_e164(v_em_phone_raw);
  EXCEPTION
    WHEN OTHERS THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'invalid_emergency_contact_phone',
        'error_message', 'Emergency contact phone number is invalid (expected 10/11-digit Indian mobile or +E.164 format)'
      );
  END;

  v_notes := p_row ->> 'notes';
  IF v_notes IS NOT NULL AND v_notes ~ E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_notes',
      'error_message', 'notes contains disallowed control characters'
    );
  END IF;
  v_notes := NULLIF(pg_catalog.btrim(v_notes), '');
  IF v_notes IS NOT NULL AND pg_catalog.char_length(v_notes) > 1000 THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_notes',
      'error_message', 'notes must be 1000 characters or fewer'
    );
  END IF;

  -- Occupancy & Inventory fields
  v_bed_id_raw := NULLIF(pg_catalog.btrim(p_row ->> 'bed_id'), '');
  v_building_name := NULLIF(pg_catalog.btrim(p_row ->> 'building_name'), '');
  v_floor_label := NULLIF(pg_catalog.btrim(p_row ->> 'floor_label'), '');
  v_room_label := NULLIF(pg_catalog.btrim(p_row ->> 'room_label'), '');
  v_bed_label := NULLIF(pg_catalog.btrim(p_row ->> 'bed_label'), '');
  v_check_in_raw := NULLIF(pg_catalog.btrim(p_row ->> 'check_in_date'), '');
  v_stay_notes := p_row ->> 'stay_notes';
  IF v_stay_notes IS NOT NULL AND v_stay_notes ~ E'[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_stay_notes',
      'error_message', 'stay_notes contains disallowed control characters'
    );
  END IF;
  v_stay_notes := NULLIF(pg_catalog.btrim(v_stay_notes), '');
  IF v_stay_notes IS NOT NULL AND pg_catalog.char_length(v_stay_notes) > 1000 THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_stay_notes',
      'error_message', 'stay_notes must be 1000 characters or fewer'
    );
  END IF;

  IF COALESCE(v_building_name, '') ~ '[[:cntrl:]]'
     OR COALESCE(v_floor_label, '') ~ '[[:cntrl:]]'
     OR COALESCE(v_room_label, '') ~ '[[:cntrl:]]'
     OR COALESCE(v_bed_label, '') ~ '[[:cntrl:]]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'row_index', v_row_index,
      'valid', false,
      'error_code', 'invalid_inventory_label',
      'error_message', 'Inventory hierarchy labels must not contain control characters'
    );
  END IF;

  v_has_any_hierarchy_label := (
    v_building_name IS NOT NULL
    OR v_floor_label IS NOT NULL
    OR v_room_label IS NOT NULL
    OR v_bed_label IS NOT NULL
  );
  v_has_all_hierarchy_labels := (
    v_building_name IS NOT NULL
    AND v_floor_label IS NOT NULL
    AND v_room_label IS NOT NULL
    AND v_bed_label IS NOT NULL
  );

  v_wants_stay := (
    v_bed_id_raw IS NOT NULL
    OR v_has_any_hierarchy_label
    OR v_check_in_raw IS NOT NULL
    OR v_stay_notes IS NOT NULL
  );

  IF v_wants_stay THEN
    -- Reject partial occupancy specification cleanly.
    IF v_bed_id_raw IS NULL AND NOT v_has_all_hierarchy_labels THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'partial_occupancy_fields',
        'error_message', 'Incomplete occupancy fields: provide bed_id or all of building_name, floor_label, room_label, and bed_label'
      );
    END IF;

    IF v_bed_id_raw IS NOT NULL AND v_has_any_hierarchy_label AND NOT v_has_all_hierarchy_labels THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'partial_occupancy_fields',
        'error_message', 'When mixing bed_id with hierarchy labels, provide complete building_name, floor_label, room_label, and bed_label'
      );
    END IF;

    IF v_check_in_raw IS NULL THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'missing_check_in_date',
        'error_message', 'check_in_date (YYYY-MM-DD) is required when assigning a bed'
      );
    END IF;

    IF v_check_in_raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'invalid_check_in_date',
        'error_message', 'check_in_date must be a valid ISO date (YYYY-MM-DD)'
      );
    END IF;

    BEGIN
      v_check_in_date := v_check_in_raw::date;
      IF pg_catalog.to_char(v_check_in_date, 'YYYY-MM-DD') IS DISTINCT FROM v_check_in_raw THEN
        RAISE EXCEPTION 'Calendar date overflow'
          USING ERRCODE = 'check_violation';
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RETURN pg_catalog.jsonb_build_object(
          'row_index', v_row_index,
          'valid', false,
          'error_code', 'invalid_check_in_date',
          'error_message', 'check_in_date is not a valid calendar date (YYYY-MM-DD)'
        );
    END;

    IF v_bed_id_raw IS NOT NULL THEN
      BEGIN
        v_bed_id := v_bed_id_raw::uuid;
      EXCEPTION
        WHEN OTHERS THEN
          RETURN pg_catalog.jsonb_build_object(
            'row_index', v_row_index,
            'valid', false,
            'error_code', 'invalid_bed_id',
            'error_message', 'bed_id must be a valid UUID'
          );
      END;

      SELECT
        bd.id AS bed_id,
        bd.property_id AS bed_property_id,
        bd.bed_label,
        bd.is_active AS bed_is_active,
        rm.id AS room_id,
        rm.room_label,
        rm.is_active AS room_is_active,
        fl.id AS floor_id,
        fl.floor_label,
        fl.is_active AS floor_is_active,
        bl.id AS building_id,
        bl.name AS building_name,
        bl.is_active AS building_is_active,
        ts.id AS active_stay_id
      INTO v_matched_bed
      FROM public.beds AS bd
      JOIN public.rooms AS rm ON rm.id = bd.room_id
      JOIN public.floors AS fl ON fl.id = rm.floor_id
      JOIN public.buildings AS bl ON bl.id = fl.building_id
      LEFT JOIN public.tenant_stays AS ts
        ON ts.bed_id = bd.id
       AND ts.status = 'active'
      WHERE bd.id = v_bed_id;

      IF NOT FOUND OR v_matched_bed.bed_property_id IS DISTINCT FROM p_property_id THEN
        RETURN pg_catalog.jsonb_build_object(
          'row_index', v_row_index,
          'valid', false,
          'error_code', 'bed_not_found',
          'error_message', 'Target bed does not belong to this property'
        );
      END IF;

      IF v_has_all_hierarchy_labels AND (
        pg_catalog.lower(pg_catalog.btrim(v_matched_bed.building_name)) IS DISTINCT FROM pg_catalog.lower(v_building_name)
        OR pg_catalog.lower(pg_catalog.btrim(v_matched_bed.floor_label)) IS DISTINCT FROM pg_catalog.lower(v_floor_label)
        OR pg_catalog.lower(pg_catalog.btrim(v_matched_bed.room_label)) IS DISTINCT FROM pg_catalog.lower(v_room_label)
        OR pg_catalog.lower(pg_catalog.btrim(v_matched_bed.bed_label)) IS DISTINCT FROM pg_catalog.lower(v_bed_label)
      ) THEN
        RETURN pg_catalog.jsonb_build_object(
          'row_index', v_row_index,
          'valid', false,
          'error_code', 'bed_hierarchy_mismatch',
          'error_message', 'Provided bed_id does not match the building, floor, room, and bed labels'
        );
      END IF;
    ELSE
      SELECT
        bd.id AS bed_id,
        bd.property_id AS bed_property_id,
        bd.bed_label,
        bd.is_active AS bed_is_active,
        rm.id AS room_id,
        rm.room_label,
        rm.is_active AS room_is_active,
        fl.id AS floor_id,
        fl.floor_label,
        fl.is_active AS floor_is_active,
        bl.id AS building_id,
        bl.name AS building_name,
        bl.is_active AS building_is_active,
        ts.id AS active_stay_id
      INTO v_matched_bed
      FROM public.buildings AS bl
      JOIN public.floors AS fl
        ON fl.building_id = bl.id
       AND fl.property_id = bl.property_id
      JOIN public.rooms AS rm
        ON rm.floor_id = fl.id
       AND rm.property_id = fl.property_id
      JOIN public.beds AS bd
        ON bd.room_id = rm.id
       AND bd.property_id = rm.property_id
      LEFT JOIN public.tenant_stays AS ts
        ON ts.bed_id = bd.id
       AND ts.status = 'active'
      WHERE bl.property_id = p_property_id
        AND pg_catalog.lower(pg_catalog.btrim(bl.name)) = pg_catalog.lower(v_building_name)
        AND pg_catalog.lower(pg_catalog.btrim(fl.floor_label)) = pg_catalog.lower(v_floor_label)
        AND pg_catalog.lower(pg_catalog.btrim(rm.room_label)) = pg_catalog.lower(v_room_label)
        AND pg_catalog.lower(pg_catalog.btrim(bd.bed_label)) = pg_catalog.lower(v_bed_label);

      IF NOT FOUND THEN
        RETURN pg_catalog.jsonb_build_object(
          'row_index', v_row_index,
          'valid', false,
          'error_code', 'bed_not_found',
          'error_message', 'Target building, floor, room, and bed combination was not found in this property'
        );
      END IF;

      v_bed_id := v_matched_bed.bed_id;
    END IF;

    IF v_matched_bed.building_is_active IS DISTINCT FROM true THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'inactive_building',
        'error_message', 'Target building is inactive'
      );
    END IF;

    IF v_matched_bed.floor_is_active IS DISTINCT FROM true THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'inactive_floor',
        'error_message', 'Target floor is inactive'
      );
    END IF;

    IF v_matched_bed.room_is_active IS DISTINCT FROM true THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'inactive_room',
        'error_message', 'Target room is inactive'
      );
    END IF;

    IF v_matched_bed.bed_is_active IS DISTINCT FROM true THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'error_code', 'inactive_bed',
        'error_message', 'Target bed is inactive'
      );
    END IF;

    IF v_matched_bed.active_stay_id IS NOT NULL THEN
      RETURN pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'valid', false,
        'resolved_bed_id', v_bed_id,
        'error_code', 'bed_already_occupied',
        'error_message', 'Target bed is already occupied by an active stay'
      );
    END IF;
  END IF;

  -- Check existing tenant duplicate signal within target property:
  -- 1) Matching normalized phone_e164 (when provided), OR
  -- 2) Matching normalized full_name (when phone_e164 is NULL).
  IF v_phone_e164 IS NOT NULL THEN
    SELECT tn.id, tn.status
    INTO v_existing_tenant_id, v_existing_tenant_status
    FROM public.tenants AS tn
    WHERE tn.property_id = p_property_id
      AND tn.phone_e164 = v_phone_e164
    ORDER BY (tn.status = 'active') DESC, tn.created_at ASC, tn.id ASC
    LIMIT 1;
  ELSE
    SELECT tn.id, tn.status
    INTO v_existing_tenant_id, v_existing_tenant_status
    FROM public.tenants AS tn
    WHERE tn.property_id = p_property_id
      AND tn.phone_e164 IS NULL
      AND pg_catalog.lower(pg_catalog.btrim(tn.full_name)) = pg_catalog.lower(v_full_name)
    ORDER BY (tn.status = 'active') DESC, tn.created_at ASC, tn.id ASC
    LIMIT 1;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'row_index', v_row_index,
    'valid', true,
    'full_name', v_full_name,
    'phone_e164', v_phone_e164,
    'alternate_phone_e164', v_alt_e164,
    'emergency_contact_name', v_em_name,
    'emergency_contact_phone_e164', v_em_phone_e164,
    'notes', v_notes,
    'wants_stay', v_wants_stay,
    'resolved_bed_id', v_bed_id,
    'check_in_date', v_check_in_date,
    'stay_notes', v_stay_notes,
    'existing_tenant_id', v_existing_tenant_id,
    'existing_tenant_status', v_existing_tenant_status
  );
END;
$$;

ALTER FUNCTION app_private.evaluate_tenant_import_row(uuid, jsonb, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.evaluate_tenant_import_row(uuid, jsonb, integer)
  FROM PUBLIC, anon, authenticated, service_role;

-- 6d. Preview Tenant Import (Strictly Non-Mutating Dry-Run Validation)
CREATE OR REPLACE FUNCTION public.admin_preview_tenant_import(
  p_admin_id uuid,
  p_property_id uuid,
  p_rows jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_target record;
  v_row_count integer;
  v_elem RECORD;
  v_eval jsonb;
  v_row_index integer;
  v_classification text;
  v_error_code text;
  v_error_message text;
  v_dedup_key text;
  v_resolved_bed_id uuid;
  v_seen_row_indices integer[] := ARRAY[]::integer[];
  v_seen_tenant_keys text[] := ARRAY[]::text[];
  v_seen_bed_ids uuid[] := ARRAY[]::uuid[];

  v_valid_count integer := 0;
  v_duplicate_existing_count integer := 0;
  v_duplicate_in_batch_count integer := 0;
  v_invalid_count integer := 0;
  v_preview_rows jsonb := '[]'::jsonb;
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  SELECT t.*
  INTO v_target
  FROM app_private.validate_admin_tenant_target_property(p_property_id) AS t;

  IF p_rows IS NULL OR pg_catalog.jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'rows must be a non-empty JSON array'
      USING ERRCODE = 'check_violation';
  END IF;

  v_row_count := pg_catalog.jsonb_array_length(p_rows);
  IF v_row_count < 1 OR v_row_count > 500 THEN
    RAISE EXCEPTION 'Tenant import batch must contain between 1 and 500 rows'
      USING ERRCODE = 'check_violation';
  END IF;

  FOR v_elem IN
    SELECT elem.value, elem.ordinality::integer AS ord
    FROM pg_catalog.jsonb_array_elements(p_rows) WITH ORDINALITY AS elem(value, ordinality)
    ORDER BY elem.ordinality ASC
  LOOP
    v_eval := app_private.evaluate_tenant_import_row(p_property_id, v_elem.value, v_elem.ord);
    v_row_index := (v_eval ->> 'row_index')::integer;

    IF v_row_index = ANY(v_seen_row_indices) THEN
      RAISE EXCEPTION 'Duplicate row_index (%) found in import payload', v_row_index
        USING ERRCODE = 'check_violation';
    END IF;
    v_seen_row_indices := pg_catalog.array_append(v_seen_row_indices, v_row_index);

    v_error_code := v_eval ->> 'error_code';
    v_error_message := v_eval ->> 'error_message';
    v_resolved_bed_id := NULLIF(v_eval ->> 'resolved_bed_id', '')::uuid;

    IF COALESCE((v_eval ->> 'valid')::boolean, false) IS NOT TRUE THEN
      v_classification := 'invalid';
      v_invalid_count := v_invalid_count + 1;
    ELSE
      IF (v_eval ->> 'phone_e164') IS NOT NULL THEN
        v_dedup_key := 'phone:' || (v_eval ->> 'phone_e164');
      ELSE
        v_dedup_key := 'name:' || pg_catalog.lower(v_eval ->> 'full_name');
      END IF;

      IF NULLIF(v_eval ->> 'existing_tenant_id', '') IS NOT NULL THEN
        v_classification := 'duplicate_existing';
        v_error_code := 'duplicate_tenant_exists';
        v_error_message := 'Matching tenant already exists in this property and will be skipped on commit';
        v_duplicate_existing_count := v_duplicate_existing_count + 1;
      ELSIF v_dedup_key = ANY(v_seen_tenant_keys) THEN
        v_classification := 'duplicate_in_batch';
        v_error_code := 'duplicate_tenant_in_batch';
        v_error_message := 'Duplicate tenant entry within this import batch (will be skipped on commit)';
        v_duplicate_in_batch_count := v_duplicate_in_batch_count + 1;
      ELSIF v_resolved_bed_id IS NOT NULL AND v_resolved_bed_id = ANY(v_seen_bed_ids) THEN
        v_classification := 'invalid';
        v_error_code := 'duplicate_bed_in_batch';
        v_error_message := 'Target bed is already assigned to an earlier row in this batch';
        v_invalid_count := v_invalid_count + 1;
      ELSE
        v_classification := 'valid';
        v_seen_tenant_keys := pg_catalog.array_append(v_seen_tenant_keys, v_dedup_key);
        IF v_resolved_bed_id IS NOT NULL THEN
          v_seen_bed_ids := pg_catalog.array_append(v_seen_bed_ids, v_resolved_bed_id);
        END IF;
        v_valid_count := v_valid_count + 1;
      END IF;
    END IF;

    v_preview_rows := v_preview_rows || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'row_index', v_row_index,
        'classification', v_classification,
        'full_name', v_eval ->> 'full_name',
        'phone_e164', v_eval ->> 'phone_e164',
        'wants_stay', COALESCE((v_eval ->> 'wants_stay')::boolean, false),
        'resolved_bed_id', v_resolved_bed_id,
        'check_in_date', v_eval ->> 'check_in_date',
        'matched_tenant_id', NULLIF(v_eval ->> 'existing_tenant_id', '')::uuid,
        'matched_tenant_status', v_eval ->> 'existing_tenant_status',
        'error_code', v_error_code,
        'error_message', v_error_message
      )
    );
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', v_target.business_id,
    'business_name', v_target.business_name,
    'business_status', v_target.business_status,
    'property_id', v_target.property_id,
    'property_name', v_target.property_name,
    'property_status', v_target.property_status,
    'total_rows', v_row_count,
    'valid_count', v_valid_count,
    'duplicate_existing_count', v_duplicate_existing_count,
    'duplicate_in_batch_count', v_duplicate_in_batch_count,
    'invalid_count', v_invalid_count,
    'rows', v_preview_rows
  );
END;
$$;

ALTER FUNCTION public.admin_preview_tenant_import(uuid, uuid, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_preview_tenant_import(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_preview_tenant_import(uuid, uuid, jsonb)
  TO service_role;

-- 6e. Commit Tenant Import (Row-Isolated Subtransactions + Idempotency + Audit)
CREATE OR REPLACE FUNCTION public.admin_commit_tenant_import(
  p_admin_id uuid,
  p_property_id uuid,
  p_file_name text,
  p_file_sha256 text,
  p_rows jsonb,
  p_execution_mode text DEFAULT 'row_isolated',
  p_authorization_attested boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_clean_file_name text;
  v_clean_sha256 text;
  v_exec_mode text;
  v_row_count integer;

  v_existing_batch app_private.tenant_import_batches%ROWTYPE;
  v_existing_rows jsonb := '[]'::jsonb;
  v_target record;
  v_batch_id uuid;
  v_batch_status text;

  v_elem RECORD;
  v_eval jsonb;
  v_row_index integer;
  v_seen_row_indices integer[] := ARRAY[]::integer[];

  v_batch_row_id uuid;
  v_outcome text;
  v_new_tenant_id uuid;
  v_new_stay_id uuid;
  v_matched_tenant_id uuid;
  v_err_code text;
  v_err_msg text;
  v_resolved_bed_id uuid;
  v_wants_stay boolean;

  v_created_count integer := 0;
  v_skipped_count integer := 0;
  v_failed_count integer := 0;
  v_result_rows jsonb := '[]'::jsonb;
BEGIN
  -- Strict platform_admin + linked auth_user_id check.
  v_admin := app_private.require_active_platform_admin(p_admin_id, true);

  IF COALESCE(p_authorization_attested, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Explicit authorization attestation is required to commit tenant import'
      USING ERRCODE = 'check_violation';
  END IF;

  v_exec_mode := NULLIF(pg_catalog.btrim(p_execution_mode), '');
  IF v_exec_mode IS DISTINCT FROM 'row_isolated' THEN
    RAISE EXCEPTION 'Unsupported execution mode (%). Supported mode: row_isolated', p_execution_mode
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_file_name IS NULL OR p_file_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'file_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_file_name := NULLIF(pg_catalog.btrim(p_file_name), '');
  IF v_clean_file_name IS NULL OR pg_catalog.char_length(v_clean_file_name) > 255 THEN
    RAISE EXCEPTION 'file_name must be between 1 and 255 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_sha256 := pg_catalog.lower(NULLIF(pg_catalog.btrim(p_file_sha256), ''));
  IF v_clean_sha256 IS NULL OR v_clean_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'file_sha256 must be a valid 64-character SHA-256 hex digest'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_rows IS NULL OR pg_catalog.jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'rows must be a non-empty JSON array'
      USING ERRCODE = 'check_violation';
  END IF;

  v_row_count := pg_catalog.jsonb_array_length(p_rows);
  IF v_row_count < 1 OR v_row_count > 500 THEN
    RAISE EXCEPTION 'Tenant import batch must contain between 1 and 500 rows'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_property_id IS NULL THEN
    RAISE EXCEPTION 'property_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Serialize concurrent re-submissions of the exact same property + file digest.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('stage15e_tenant_import'),
    pg_catalog.hashtext(p_property_id::text || ':' || v_clean_sha256)
  );

  -- Idempotency replay: if this property + file_sha256 already committed, return
  -- the exact stored batch outcome without fabricating new tenants, stays, or audits.
  SELECT b.*
  INTO v_existing_batch
  FROM app_private.tenant_import_batches AS b
  WHERE b.property_id = p_property_id
    AND b.file_sha256 = v_clean_sha256;

  IF FOUND THEN
    SELECT COALESCE(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'row_index', br.row_index,
          'outcome', br.outcome,
          'tenant_id', br.tenant_id,
          'stay_id', br.stay_id,
          'matched_tenant_id', br.matched_tenant_id,
          'error_code', br.error_code,
          'error_message', br.error_message
        )
        ORDER BY br.row_index ASC
      ),
      '[]'::jsonb
    )
    INTO v_existing_rows
    FROM app_private.tenant_import_batch_rows AS br
    WHERE br.batch_id = v_existing_batch.id;

    RETURN pg_catalog.jsonb_build_object(
      'batch_id', v_existing_batch.id,
      'idempotent_replay', true,
      'business_id', v_existing_batch.business_id,
      'property_id', v_existing_batch.property_id,
      'file_name', v_existing_batch.file_name,
      'file_sha256', v_existing_batch.file_sha256,
      'execution_mode', v_existing_batch.execution_mode,
      'status', v_existing_batch.status,
      'total_rows', v_existing_batch.total_rows,
      'created_count', v_existing_batch.created_count,
      'skipped_count', v_existing_batch.skipped_count,
      'failed_count', v_existing_batch.failed_count,
      'created_at', v_existing_batch.created_at,
      'completed_at', v_existing_batch.completed_at,
      'rows', v_existing_rows
    );
  END IF;

  -- Lock & validate target business + property FOR SHARE top-down before writes.
  SELECT
    p.id AS property_id,
    p.name AS property_name,
    p.status AS property_status,
    b.id AS business_id,
    b.name AS business_name,
    b.status AS business_status
  INTO v_target
  FROM public.properties AS p
  JOIN public.business_properties AS bp
    ON bp.property_id = p.id
  JOIN public.businesses AS b
    ON b.id = bp.business_id
  WHERE p.id = p_property_id
  FOR SHARE OF b, p;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target property or linked business not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_target.property_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Target property must be active (current status: %)', v_target.property_status
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_target.business_status NOT IN ('pending_owner', 'active') THEN
    RAISE EXCEPTION 'Target business status (%) is not eligible for internal tenant operations', v_target.business_status
      USING ERRCODE = 'check_violation';
  END IF;

  -- Pre-validate row_index uniqueness in payload before creating batch.
  FOR v_elem IN
    SELECT elem.value, elem.ordinality::integer AS ord
    FROM pg_catalog.jsonb_array_elements(p_rows) WITH ORDINALITY AS elem(value, ordinality)
    ORDER BY elem.ordinality ASC
  LOOP
    IF pg_catalog.jsonb_typeof(v_elem.value) = 'object'
       AND NULLIF(pg_catalog.btrim(v_elem.value ->> 'row_index'), '') ~ '^[1-9][0-9]*$' THEN
      v_row_index := NULLIF(pg_catalog.btrim(v_elem.value ->> 'row_index'), '')::integer;
    ELSE
      v_row_index := v_elem.ord;
    END IF;

    IF v_row_index = ANY(v_seen_row_indices) THEN
      RAISE EXCEPTION 'Duplicate row_index (%) found in import payload', v_row_index
        USING ERRCODE = 'check_violation';
    END IF;
    v_seen_row_indices := pg_catalog.array_append(v_seen_row_indices, v_row_index);
  END LOOP;

  INSERT INTO app_private.tenant_import_batches (
    business_id,
    property_id,
    imported_by_admin_id,
    imported_by_auth_user_id,
    file_name,
    file_sha256,
    execution_mode,
    authorization_attested,
    status,
    total_rows,
    created_count,
    skipped_count,
    failed_count
  )
  VALUES (
    v_target.business_id,
    v_target.property_id,
    v_admin.id,
    v_admin.auth_user_id,
    v_clean_file_name,
    v_clean_sha256,
    v_exec_mode,
    true,
    'completed',
    v_row_count,
    0,
    0,
    0
  )
  RETURNING id INTO v_batch_id;

  -- Register private transaction-scoped write context BEFORE per-row subtransactions
  -- so inner row rollbacks keep the outer transaction write context active.
  INSERT INTO app_private.admin_tenant_write_contexts (
    transaction_xid,
    backend_pid,
    admin_id,
    auth_user_id,
    property_id
  )
  VALUES (
    pg_catalog.pg_current_xact_id(),
    pg_catalog.pg_backend_pid(),
    v_admin.id,
    v_admin.auth_user_id,
    p_property_id
  )
  ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
  SET admin_id = EXCLUDED.admin_id,
      auth_user_id = EXCLUDED.auth_user_id,
      property_id = EXCLUDED.property_id,
      created_at = pg_catalog.now();

  BEGIN
    FOR v_elem IN
      SELECT elem.value, elem.ordinality::integer AS ord
      FROM pg_catalog.jsonb_array_elements(p_rows) WITH ORDINALITY AS elem(value, ordinality)
      ORDER BY elem.ordinality ASC
    LOOP
      v_new_tenant_id := NULL;
      v_new_stay_id := NULL;
      v_matched_tenant_id := NULL;
      v_err_code := NULL;
      v_err_msg := NULL;
      v_outcome := NULL;
      v_resolved_bed_id := NULL;
      v_wants_stay := false;

      -- Re-evaluate against LIVE database state for each row so earlier rows
      -- within the same batch and concurrent changes are respected immediately.
      v_eval := app_private.evaluate_tenant_import_row(p_property_id, v_elem.value, v_elem.ord);
      v_row_index := (v_eval ->> 'row_index')::integer;
      v_wants_stay := COALESCE((v_eval ->> 'wants_stay')::boolean, false);
      v_resolved_bed_id := NULLIF(v_eval ->> 'resolved_bed_id', '')::uuid;

      IF COALESCE((v_eval ->> 'valid')::boolean, false) IS NOT TRUE THEN
        v_outcome := 'failed';
        v_err_code := v_eval ->> 'error_code';
        v_err_msg := v_eval ->> 'error_message';
      ELSIF NULLIF(v_eval ->> 'existing_tenant_id', '') IS NOT NULL THEN
        v_outcome := 'skipped';
        v_matched_tenant_id := (v_eval ->> 'existing_tenant_id')::uuid;
        v_err_code := 'duplicate_tenant_exists';
        v_err_msg := 'Matching tenant already exists in this property';
      ELSE
        -- Row-isolated subtransaction: if tenant INSERT succeeds and stay INSERT
        -- fails (e.g. concurrent bed allocation or deactivated inventory), both
        -- roll back together cleanly with zero orphaned tenant row.
        BEGIN
          INSERT INTO public.tenants (
            property_id,
            full_name,
            phone_e164,
            alternate_phone_e164,
            emergency_contact_name,
            emergency_contact_phone_e164,
            notes,
            status,
            created_by
          )
          VALUES (
            p_property_id,
            v_eval ->> 'full_name',
            v_eval ->> 'phone_e164',
            v_eval ->> 'alternate_phone_e164',
            v_eval ->> 'emergency_contact_name',
            v_eval ->> 'emergency_contact_phone_e164',
            v_eval ->> 'notes',
            'active',
            v_admin.auth_user_id
          )
          RETURNING id INTO v_new_tenant_id;

          IF v_wants_stay THEN
            INSERT INTO public.tenant_stays (
              property_id,
              tenant_id,
              bed_id,
              previous_stay_id,
              check_in_date,
              status,
              notes,
              created_by
            )
            VALUES (
              p_property_id,
              v_new_tenant_id,
              v_resolved_bed_id,
              NULL,
              (v_eval ->> 'check_in_date')::date,
              'active',
              v_eval ->> 'stay_notes',
              v_admin.auth_user_id
            )
            RETURNING id INTO v_new_stay_id;
          END IF;

          v_outcome := 'created';
        EXCEPTION
          WHEN OTHERS THEN
            v_new_tenant_id := NULL;
            v_new_stay_id := NULL;
            v_outcome := 'failed';
            v_err_code := SQLSTATE;
            v_err_msg := SQLERRM;
        END;
      END IF;

      INSERT INTO app_private.tenant_import_batch_rows (
        batch_id,
        row_index,
        outcome,
        tenant_id,
        stay_id,
        matched_tenant_id,
        error_code,
        error_message
      )
      VALUES (
        v_batch_id,
        v_row_index,
        v_outcome,
        v_new_tenant_id,
        v_new_stay_id,
        v_matched_tenant_id,
        v_err_code,
        v_err_msg
      )
      RETURNING id INTO v_batch_row_id;

      IF v_outcome = 'created' THEN
        v_created_count := v_created_count + 1;

        INSERT INTO app_private.admin_tenant_attributions (
          tenant_id,
          property_id,
          created_by_admin_id,
          batch_id,
          batch_row_id
        )
        VALUES (
          v_new_tenant_id,
          p_property_id,
          v_admin.id,
          v_batch_id,
          v_batch_row_id
        );

        PERFORM app_private.append_platform_audit_log(
          'tenant',
          v_new_tenant_id,
          v_target.business_id,
          p_property_id,
          'tenant_created_by_admin',
          'internal_admin',
          v_admin.id,
          v_admin.auth_user_id,
          NULL,
          pg_catalog.jsonb_build_object(
            'status', 'active',
            'property_id', p_property_id,
            'has_initial_stay', (v_new_stay_id IS NOT NULL)
          ),
          NULL,
          pg_catalog.jsonb_build_object(
            'batch_id', v_batch_id,
            'row_index', v_row_index
          )
        );

        IF v_new_stay_id IS NOT NULL THEN
          INSERT INTO app_private.admin_stay_attributions (
            stay_id,
            property_id,
            created_by_admin_id,
            batch_id,
            batch_row_id
          )
          VALUES (
            v_new_stay_id,
            p_property_id,
            v_admin.id,
            v_batch_id,
            v_batch_row_id
          );

          PERFORM app_private.append_platform_audit_log(
            'tenant_stay',
            v_new_stay_id,
            v_target.business_id,
            p_property_id,
            'tenant_stay_created_by_admin',
            'internal_admin',
            v_admin.id,
            v_admin.auth_user_id,
            NULL,
            pg_catalog.jsonb_build_object(
              'status', 'active',
              'tenant_id', v_new_tenant_id,
              'bed_id', v_resolved_bed_id,
              'check_in_date', v_eval ->> 'check_in_date'
            ),
            NULL,
            pg_catalog.jsonb_build_object(
              'batch_id', v_batch_id,
              'row_index', v_row_index
            )
          );
        END IF;
      ELSIF v_outcome = 'skipped' THEN
        v_skipped_count := v_skipped_count + 1;
      ELSE
        v_failed_count := v_failed_count + 1;
      END IF;

      v_result_rows := v_result_rows || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'row_index', v_row_index,
          'outcome', v_outcome,
          'tenant_id', v_new_tenant_id,
          'stay_id', v_new_stay_id,
          'matched_tenant_id', v_matched_tenant_id,
          'error_code', v_err_code,
          'error_message', v_err_msg
        )
      );
    END LOOP;

    IF v_failed_count = 0 THEN
      v_batch_status := 'completed';
    ELSIF v_created_count = 0 THEN
      v_batch_status := 'failed';
    ELSE
      v_batch_status := 'completed_with_errors';
    END IF;

    UPDATE app_private.tenant_import_batches
    SET
      status = v_batch_status,
      created_count = v_created_count,
      skipped_count = v_skipped_count,
      failed_count = v_failed_count,
      completed_at = pg_catalog.now()
    WHERE id = v_batch_id;

    PERFORM app_private.append_platform_audit_log(
      'tenant_import_batch',
      v_batch_id,
      v_target.business_id,
      p_property_id,
      'tenant_bulk_import_committed',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'status', v_batch_status,
        'total_rows', v_row_count,
        'created_count', v_created_count,
        'skipped_count', v_skipped_count,
        'failed_count', v_failed_count
      ),
      NULL,
      pg_catalog.jsonb_build_object(
        'file_sha256', v_clean_sha256,
        'execution_mode', v_exec_mode,
        'authorization_attested', true
      )
    );

    DELETE FROM app_private.admin_tenant_write_contexts
    WHERE transaction_xid = pg_catalog.pg_current_xact_id()
      AND backend_pid = pg_catalog.pg_backend_pid();
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.admin_tenant_write_contexts
      WHERE transaction_xid = pg_catalog.pg_current_xact_id()
        AND backend_pid = pg_catalog.pg_backend_pid();
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'batch_id', v_batch_id,
    'idempotent_replay', false,
    'business_id', v_target.business_id,
    'property_id', v_target.property_id,
    'file_name', v_clean_file_name,
    'file_sha256', v_clean_sha256,
    'execution_mode', v_exec_mode,
    'status', v_batch_status,
    'total_rows', v_row_count,
    'created_count', v_created_count,
    'skipped_count', v_skipped_count,
    'failed_count', v_failed_count,
    'created_at', pg_catalog.now(),
    'completed_at', pg_catalog.now(),
    'rows', v_result_rows
  );
END;
$$;

ALTER FUNCTION public.admin_commit_tenant_import(uuid, uuid, text, text, jsonb, text, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_commit_tenant_import(uuid, uuid, text, text, jsonb, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_commit_tenant_import(uuid, uuid, text, text, jsonb, text, boolean)
  TO service_role;

-- 6f. List Tenant Import Batches
CREATE OR REPLACE FUNCTION public.admin_list_tenant_import_batches(
  p_admin_id uuid,
  p_business_id uuid DEFAULT NULL,
  p_property_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  business_name text,
  property_id uuid,
  property_name text,
  imported_by_admin_id uuid,
  imported_by_admin_name text,
  file_name text,
  file_sha256 text,
  execution_mode text,
  authorization_attested boolean,
  status text,
  total_rows integer,
  created_count integer,
  skipped_count integer,
  failed_count integer,
  created_at timestamptz,
  completed_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_status text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_status IS NOT NULL THEN
    v_status := NULLIF(pg_catalog.btrim(p_status), '');
    IF v_status IS NOT NULL AND v_status NOT IN ('completed', 'completed_with_errors', 'failed') THEN
      RAISE EXCEPTION 'Invalid tenant import batch status filter: %', p_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    tb.id AS row_id,
    tb.business_id AS row_business_id,
    b.name AS row_business_name,
    tb.property_id AS row_property_id,
    pr.name AS row_property_name,
    tb.imported_by_admin_id AS row_imported_by_admin_id,
    adm.display_name AS row_imported_by_admin_name,
    tb.file_name AS row_file_name,
    tb.file_sha256 AS row_file_sha256,
    tb.execution_mode AS row_execution_mode,
    tb.authorization_attested AS row_authorization_attested,
    tb.status AS row_status,
    tb.total_rows AS row_total_rows,
    tb.created_count AS row_created_count,
    tb.skipped_count AS row_skipped_count,
    tb.failed_count AS row_failed_count,
    tb.created_at AS row_created_at,
    tb.completed_at AS row_completed_at,
    pg_catalog.count(*) OVER()::bigint AS matched_total
  FROM app_private.tenant_import_batches AS tb
  JOIN public.businesses AS b
    ON b.id = tb.business_id
  JOIN public.properties AS pr
    ON pr.id = tb.property_id
  JOIN app_private.internal_admins AS adm
    ON adm.id = tb.imported_by_admin_id
  WHERE (p_business_id IS NULL OR tb.business_id = p_business_id)
    AND (p_property_id IS NULL OR tb.property_id = p_property_id)
    AND (v_status IS NULL OR tb.status = v_status)
  ORDER BY tb.created_at DESC, tb.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

ALTER FUNCTION public.admin_list_tenant_import_batches(uuid, uuid, uuid, text, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_tenant_import_batches(uuid, uuid, uuid, text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_tenant_import_batches(uuid, uuid, uuid, text, integer, integer)
  TO service_role;

-- ----------------------------------------------------------------------------
-- 8. Self-Verification Checks (Security Metadata, ACLs, Constraints, Invariants)
-- ----------------------------------------------------------------------------

DO $stage_15e_a_verify$
BEGIN
  -- 1. Confirm all 6 Stage 15E-A public admin RPCs are SECURITY DEFINER owned
  --    by postgres with empty search_path and service_role-only EXECUTE.
  IF (
    SELECT pg_catalog.count(*)::int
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
  ) <> 6 THEN
    RAISE EXCEPTION 'Stage 15E-A verification failed: missing or misconfigured SECURITY DEFINER public admin RPC';
  END IF;

  IF pg_catalog.has_function_privilege('anon', 'public.admin_list_tenants(uuid,uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_tenants(uuid,uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_list_tenants(uuid,uuid,uuid,text,text,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_get_tenant_detail(uuid,uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_get_tenant_detail(uuid,uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_get_tenant_detail(uuid,uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_list_property_inventory_beds(uuid,uuid,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_property_inventory_beds(uuid,uuid,boolean)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_list_property_inventory_beds(uuid,uuid,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_preview_tenant_import(uuid,uuid,jsonb)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_preview_tenant_import(uuid,uuid,jsonb)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_preview_tenant_import(uuid,uuid,jsonb)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_commit_tenant_import(uuid,uuid,text,text,jsonb,text,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_commit_tenant_import(uuid,uuid,text,text,jsonb,text,boolean)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_commit_tenant_import(uuid,uuid,text,text,jsonb,text,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_list_tenant_import_batches(uuid,uuid,uuid,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_tenant_import_batches(uuid,uuid,uuid,text,integer,integer)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_list_tenant_import_batches(uuid,uuid,uuid,text,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 15E-A verification failed: public admin RPC ACLs invalid';
  END IF;

  -- 2. Confirm private helpers & tables in app_private expose zero access to PUBLIC/anon/authenticated/service_role.
  IF pg_catalog.has_table_privilege('anon', 'app_private.admin_tenant_write_contexts', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.admin_tenant_write_contexts', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.admin_tenant_write_contexts', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'app_private.tenant_import_batches', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.tenant_import_batches', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.tenant_import_batches', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'app_private.tenant_import_batch_rows', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.tenant_import_batch_rows', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.tenant_import_batch_rows', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'app_private.admin_tenant_attributions', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.admin_tenant_attributions', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.admin_tenant_attributions', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'app_private.admin_stay_attributions', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.admin_stay_attributions', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.admin_stay_attributions', 'SELECT')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.require_active_platform_admin(uuid,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.require_active_platform_admin(uuid,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.validate_admin_tenant_target_property(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.validate_admin_tenant_target_property(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.evaluate_tenant_import_row(uuid,jsonb,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.evaluate_tenant_import_row(uuid,jsonb,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 15E-A verification failed: private Stage 15E-A objects expose unauthorized privileges';
  END IF;

  -- 3. Confirm Stage 14D lock_and_validate_stay_target security metadata & ACLs remain intact.
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'lock_and_validate_stay_target'
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
  ) OR pg_catalog.has_function_privilege('anon', 'app_private.lock_and_validate_stay_target(uuid,uuid,uuid)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('authenticated', 'app_private.lock_and_validate_stay_target(uuid,uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 15E-A verification failed: lock_and_validate_stay_target metadata or ACL invalid';
  END IF;

  -- 4. Confirm Suite 03 column-list invariant on public.tenants (12) and public.tenant_stays (13)
  --    and Suite 10 %invitation% RPC invariant in public.
  IF (
    SELECT pg_catalog.count(*)::int
    FROM pg_catalog.pg_attribute AS a
    JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'tenants' AND a.attnum > 0 AND NOT a.attisdropped
  ) <> 12 OR (
    SELECT pg_catalog.count(*)::int
    FROM pg_catalog.pg_attribute AS a
    JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'tenant_stays' AND a.attnum > 0 AND NOT a.attisdropped
  ) <> 13 THEN
    RAISE EXCEPTION 'Stage 15E-A verification failed: public.tenants or public.tenant_stays column count altered';
  END IF;

  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 15E-A verification failed: unexpected invitation-named RPC in public schema';
  END IF;
END
$stage_15e_a_verify$;
