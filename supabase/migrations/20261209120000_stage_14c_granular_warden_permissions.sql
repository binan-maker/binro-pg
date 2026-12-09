-- ============================================================================
-- BinRo PG — Stage 14C: Granular Warden Permissions, Guarded Room/Bed RPCs
--                      & Database-Level Permission + Entitlement Enforcement
-- ============================================================================
-- Applies after: 20261209110000_stage_14b_subscriptions_and_payments.sql
--
-- Scope:
--   1. `public.property_member_permissions` covering all 10 feature keys
--      with per-feature default seeding on `property_members` INSERT and hard
--      maximum ceiling constraints:
--        A. tenant_management             -> default 'edit'      (edit/view_only/none)
--        B. room_bed_management           -> default 'edit'      (edit/view_only/none)
--        C. occupancy_management          -> default 'edit'      (edit/view_only/none)
--        D. rent_agreement_operations     -> default 'edit'      (edit/view_only/none)
--        E. pg_payment_operations         -> default 'edit'      (edit/view_only/none)
--        F. reports                       -> default 'view_only' (edit/view_only/none)
--        G. staff_management              -> default 'none'      (view_only/none; NEVER edit)
--        H. subscription_management       -> default 'none'      (ONLY none)
--        I. internal_payment_verification -> default 'none'      (ONLY none)
--        J. business_administration       -> default 'none'      (ONLY none)
--   2. Central PostgreSQL enforcement helpers:
--        - `app_private.has_property_permission(uuid, text, text)`
--        - `app_private.has_active_property_permission(uuid, text, text)`
--   3. Owner-only permission management RPCs & self-permission read RPC:
--        - `public.set_warden_permission(uuid, uuid, text, text)`
--        - `public.list_property_warden_permissions(uuid, uuid DEFAULT NULL)`
--        - `public.get_my_property_permissions(uuid)`
--        - `public.list_property_staff_summary(uuid)` (gated by staff_management >= view_only)
--        - `public.get_property_operational_report(uuid)` (gated by reports >= view_only)
--   4. Guarded Room/Bed RPCs honoring `room_bed_management = 'edit'` while
--      preserving Suites 02/04 direct-DML owner-only boundary on
--      `buildings` / `floors` / `rooms` / `beds`.
--   5. RLS & RPC updates wiring granular warden permissions and subscription
--      entitlement into `buildings`, `floors`, `rooms`, `beds`, `tenants`,
--      `tenant_stays`, `transfer_tenant_bed`, `lock_and_validate_stay_target`,
--      `rent_agreements`, `rent_agreement_terms`, `rent_billing_periods`,
--      `payments`, `payment_allocations`, `security_deposits`, and
--      `security_deposit_transactions`, without weakening Stage 05B or Stage 13.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Composite Key on property_members & Permissions Table
-- ----------------------------------------------------------------------------

DO $stage_14c_pm_uq$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS c
    JOIN pg_catalog.pg_class AS t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'property_members'
      AND c.conname = 'property_members_id_property_id_uq'
  ) THEN
    ALTER TABLE public.property_members
      ADD CONSTRAINT property_members_id_property_id_uq UNIQUE (id, property_id);
  END IF;
END
$stage_14c_pm_uq$;

CREATE TABLE IF NOT EXISTS public.property_member_permissions (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  membership_id uuid NOT NULL,
  feature_key text NOT NULL,
  access_level text NOT NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT property_member_permissions_member_property_fk
    FOREIGN KEY (membership_id, property_id)
    REFERENCES public.property_members(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT property_member_permissions_member_feature_uq
    UNIQUE (membership_id, feature_key),
  CONSTRAINT property_member_permissions_feature_valid_chk
    CHECK (
      feature_key IN (
        'tenant_management',
        'room_bed_management',
        'occupancy_management',
        'rent_agreement_operations',
        'pg_payment_operations',
        'reports',
        'staff_management',
        'subscription_management',
        'internal_payment_verification',
        'business_administration'
      )
    ),
  CONSTRAINT property_member_permissions_level_valid_chk
    CHECK (access_level IN ('edit', 'view_only', 'none')),
  CONSTRAINT property_member_permissions_hard_ceiling_chk
    CHECK (
      (
        feature_key IN (
          'tenant_management',
          'room_bed_management',
          'occupancy_management',
          'rent_agreement_operations',
          'pg_payment_operations',
          'reports'
        )
        AND access_level IN ('edit', 'view_only', 'none')
      )
      OR (
        feature_key = 'staff_management'
        AND access_level IN ('view_only', 'none')
      )
      OR (
        feature_key IN (
          'subscription_management',
          'internal_payment_verification',
          'business_administration'
        )
        AND access_level = 'none'
      )
    )
);

CREATE INDEX IF NOT EXISTS property_member_permissions_property_feature_idx
  ON public.property_member_permissions (property_id, feature_key, access_level);

CREATE INDEX IF NOT EXISTS property_member_permissions_membership_idx
  ON public.property_member_permissions (membership_id);

DROP TRIGGER IF EXISTS set_property_member_permissions_updated_at ON public.property_member_permissions;
CREATE TRIGGER set_property_member_permissions_updated_at
  BEFORE UPDATE ON public.property_member_permissions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

CREATE OR REPLACE FUNCTION app_private.guard_property_member_permission_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modifications to property_member_permissions are not permitted; use permission RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.permission_write_in_progress', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Permission changes must execute through approved RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.property_id IS DISTINCT FROM NEW.property_id
       OR OLD.membership_id IS DISTINCT FROM NEW.membership_id
       OR OLD.feature_key IS DISTINCT FROM NEW.feature_key
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Permission identity, property, membership, feature_key, and created_at are immutable'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_member_permission_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_member_permission_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_property_member_permission_write_trg ON public.property_member_permissions;
CREATE TRIGGER guard_property_member_permission_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.property_member_permissions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_property_member_permission_write();

-- Auto-seed default granular permissions whenever a property_members row is inserted
CREATE OR REPLACE FUNCTION app_private.seed_default_warden_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'on', true);

  INSERT INTO public.property_member_permissions (
    property_id,
    membership_id,
    feature_key,
    access_level,
    updated_by
  )
  VALUES
    (NEW.property_id, NEW.id, 'tenant_management', 'edit', NEW.invited_by),
    (NEW.property_id, NEW.id, 'room_bed_management', 'edit', NEW.invited_by),
    (NEW.property_id, NEW.id, 'occupancy_management', 'edit', NEW.invited_by),
    (NEW.property_id, NEW.id, 'rent_agreement_operations', 'edit', NEW.invited_by),
    (NEW.property_id, NEW.id, 'pg_payment_operations', 'edit', NEW.invited_by),
    (NEW.property_id, NEW.id, 'reports', 'view_only', NEW.invited_by),
    (NEW.property_id, NEW.id, 'staff_management', 'none', NEW.invited_by),
    (NEW.property_id, NEW.id, 'subscription_management', 'none', NEW.invited_by),
    (NEW.property_id, NEW.id, 'internal_payment_verification', 'none', NEW.invited_by),
    (NEW.property_id, NEW.id, 'business_administration', 'none', NEW.invited_by)
  ON CONFLICT (membership_id, feature_key) DO NOTHING;

  PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'off', true);
  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'off', true);
    RAISE;
END;
$$;

ALTER FUNCTION app_private.seed_default_warden_permissions() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.seed_default_warden_permissions() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS seed_default_warden_permissions_trg ON public.property_members;
CREATE TRIGGER seed_default_warden_permissions_trg
  AFTER INSERT ON public.property_members
  FOR EACH ROW
  EXECUTE FUNCTION app_private.seed_default_warden_permissions();

-- Backfill default permissions for all pre-existing property_members rows
DO $stage_14c_backfill_permissions$
DECLARE
  v_pm RECORD;
BEGIN
  PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'on', true);

  FOR v_pm IN
    SELECT pm.id, pm.property_id, pm.invited_by
    FROM public.property_members AS pm
  LOOP
    INSERT INTO public.property_member_permissions (
      property_id,
      membership_id,
      feature_key,
      access_level,
      updated_by
    )
    VALUES
      (v_pm.property_id, v_pm.id, 'tenant_management', 'edit', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'room_bed_management', 'edit', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'occupancy_management', 'edit', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'rent_agreement_operations', 'edit', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'pg_payment_operations', 'edit', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'reports', 'view_only', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'staff_management', 'none', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'subscription_management', 'none', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'internal_payment_verification', 'none', v_pm.invited_by),
      (v_pm.property_id, v_pm.id, 'business_administration', 'none', v_pm.invited_by)
    ON CONFLICT (membership_id, feature_key) DO NOTHING;
  END LOOP;

  PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'off', true);
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'off', true);
    RAISE;
END
$stage_14c_backfill_permissions$;

-- Non-recursive self-membership helper for permission RLS
CREATE OR REPLACE FUNCTION app_private.is_membership_holder(p_membership_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.property_members AS pm
    WHERE pm.id = p_membership_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.status = 'active'
  );
$$;

ALTER FUNCTION app_private.is_membership_holder(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.is_membership_holder(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_membership_holder(uuid) TO authenticated;

ALTER TABLE public.property_member_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.property_member_permissions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.property_member_permissions TO authenticated;

DROP POLICY IF EXISTS property_member_permissions_select_owner_or_self ON public.property_member_permissions;
CREATE POLICY property_member_permissions_select_owner_or_self
  ON public.property_member_permissions
  FOR SELECT
  TO authenticated
  USING (
    app_private.is_property_owner(property_id)
    OR app_private.is_membership_holder(membership_id)
  );

-- ----------------------------------------------------------------------------
-- 2. Central Permission & Subscription Entitlement Helpers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.has_property_permission(
  p_property_id uuid,
  p_feature_key text,
  p_required_level text DEFAULT 'view_only'
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_owner_id uuid;
  v_granted_level text;
  v_granted_rank integer;
  v_required_rank integer;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL OR p_property_id IS NULL THEN
    RETURN false;
  END IF;

  IF p_required_level = 'view_only' THEN
    v_required_rank := 1;
  ELSIF p_required_level = 'edit' THEN
    v_required_rank := 2;
  ELSE
    RETURN false;
  END IF;

  IF p_feature_key NOT IN (
    'tenant_management',
    'room_bed_management',
    'occupancy_management',
    'rent_agreement_operations',
    'pg_payment_operations',
    'reports',
    'staff_management',
    'subscription_management',
    'internal_payment_verification',
    'business_administration'
  ) THEN
    RETURN false;
  END IF;

  -- Enforce subscription read/write entitlement at the DB boundary.
  IF v_required_rank >= 2 AND NOT app_private.is_property_entitled_for_write(p_property_id) THEN
    RETURN false;
  END IF;

  IF NOT app_private.is_property_entitled_for_read(p_property_id) THEN
    RETURN false;
  END IF;

  SELECT p.owner_user_id
  INTO v_owner_id
  FROM public.properties AS p
  WHERE p.id = p_property_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Property owners hold access to business/property features (A..H),
  -- NEVER internal admin-only features (I, J).
  IF v_owner_id = v_caller_id THEN
    RETURN p_feature_key NOT IN ('internal_payment_verification', 'business_administration');
  END IF;

  -- Active warden membership + feature permission lookup.
  SELECT pmp.access_level
  INTO v_granted_level
  FROM public.property_members AS pm
  JOIN public.property_member_permissions AS pmp
    ON pmp.membership_id = pm.id
   AND pmp.property_id = pm.property_id
  WHERE pm.property_id = p_property_id
    AND pm.user_id = v_caller_id
    AND pm.role = 'warden'
    AND pm.status = 'active'
    AND pmp.feature_key = p_feature_key;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  v_granted_rank := CASE v_granted_level
    WHEN 'edit' THEN 2
    WHEN 'view_only' THEN 1
    ELSE 0
  END;

  RETURN v_granted_rank >= v_required_rank;
END;
$$;

ALTER FUNCTION app_private.has_property_permission(uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.has_property_permission(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.has_property_permission(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.has_active_property_permission(
  p_property_id uuid,
  p_feature_key text,
  p_required_level text DEFAULT 'edit'
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = p_property_id
        AND p.status = 'active'
    )
    AND app_private.has_property_permission(p_property_id, p_feature_key, p_required_level)
  );
$$;

ALTER FUNCTION app_private.has_active_property_permission(uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.has_active_property_permission(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.has_active_property_permission(uuid, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Granular Warden Permission RPCs (Owner-Only Mutation, Safe Read)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_warden_permission(
  p_property_id uuid,
  p_membership_id uuid,
  p_feature_key text,
  p_access_level text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_business_id uuid;
  v_pm public.property_members%ROWTYPE;
  v_perm public.property_member_permissions%ROWTYPE;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_membership_id IS NULL OR p_feature_key IS NULL OR p_access_level IS NULL THEN
    RAISE EXCEPTION 'property_id, membership_id, feature_key, and access_level are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Tier 1 -> Tier 2 -> Permission row lock
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_prop_owner_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the property owner may modify warden permissions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT app_private.is_property_entitled_for_write(p_property_id) THEN
    RAISE EXCEPTION 'Active or trial subscription is required to modify warden permissions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_prop_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot modify warden permissions on an archived property'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pm.*
  INTO v_pm
  FROM public.property_members AS pm
  WHERE pm.id = p_membership_id
    AND pm.property_id = p_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target warden membership does not exist in this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_pm.user_id = v_caller_id THEN
    RAISE EXCEPTION 'Self-permission modification is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_pm.status IN ('revoked', 'suspended') THEN
    RAISE EXCEPTION 'Cannot update permissions for a % warden membership', v_pm.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_feature_key NOT IN (
    'tenant_management',
    'room_bed_management',
    'occupancy_management',
    'rent_agreement_operations',
    'pg_payment_operations',
    'reports',
    'staff_management',
    'subscription_management',
    'internal_payment_verification',
    'business_administration'
  ) THEN
    RAISE EXCEPTION 'Unsupported permission feature_key: %', p_feature_key
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_access_level NOT IN ('edit', 'view_only', 'none') THEN
    RAISE EXCEPTION 'Unsupported access_level: %', p_access_level
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_feature_key = 'staff_management' AND p_access_level = 'edit' THEN
    RAISE EXCEPTION 'Wardens cannot be granted edit access to staff_management'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_feature_key IN (
    'subscription_management',
    'internal_payment_verification',
    'business_administration'
  ) AND p_access_level <> 'none' THEN
    RAISE EXCEPTION 'Feature % is strictly forbidden for wardens and must remain none', p_feature_key
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pmp.*
  INTO v_perm
  FROM public.property_member_permissions AS pmp
  WHERE pmp.membership_id = p_membership_id
    AND pmp.property_id = p_property_id
    AND pmp.feature_key = p_feature_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permission record is missing for membership % and feature %', p_membership_id, p_feature_key
      USING ERRCODE = 'internal_error';
  END IF;

  SELECT bp.business_id
  INTO v_business_id
  FROM public.business_properties AS bp
  WHERE bp.property_id = p_property_id;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'on', true);

    UPDATE public.property_member_permissions
    SET access_level = p_access_level,
        updated_by = v_caller_id
    WHERE id = v_perm.id;

    PERFORM app_private.append_platform_audit_log(
      'property_member_permission',
      v_perm.id,
      v_business_id,
      p_property_id,
      'warden_permission_changed',
      'owner',
      NULL,
      v_caller_id,
      pg_catalog.jsonb_build_object('feature_key', p_feature_key, 'access_level', v_perm.access_level),
      pg_catalog.jsonb_build_object('feature_key', p_feature_key, 'access_level', p_access_level, 'target_user_id', v_pm.user_id),
      NULL,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.permission_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'permission_id', v_perm.id,
    'property_id', p_property_id,
    'membership_id', p_membership_id,
    'feature_key', p_feature_key,
    'previous_access_level', v_perm.access_level,
    'access_level', p_access_level,
    'updated_by', v_caller_id
  );
END;
$$;

ALTER FUNCTION public.set_warden_permission(uuid, uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_warden_permission(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_warden_permission(uuid, uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_property_warden_permissions(
  p_property_id uuid,
  p_membership_id uuid DEFAULT NULL
)
RETURNS TABLE (
  permission_id uuid,
  property_id uuid,
  membership_id uuid,
  user_id uuid,
  member_status text,
  feature_key text,
  access_level text,
  updated_by uuid,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR NOT app_private.is_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the property owner may list property warden permissions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT
    pmp.id AS permission_id,
    pmp.property_id,
    pmp.membership_id,
    pm.user_id,
    pm.status AS member_status,
    pmp.feature_key,
    pmp.access_level,
    pmp.updated_by,
    pmp.updated_at
  FROM public.property_member_permissions AS pmp
  JOIN public.property_members AS pm
    ON pm.id = pmp.membership_id
   AND pm.property_id = pmp.property_id
  WHERE pmp.property_id = p_property_id
    AND (p_membership_id IS NULL OR pmp.membership_id = p_membership_id)
  ORDER BY pm.created_at ASC, pmp.feature_key ASC;
END;
$$;

ALTER FUNCTION public.list_property_warden_permissions(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_property_warden_permissions(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_property_warden_permissions(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_property_permissions(p_property_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_owner_id uuid;
  v_pm_id uuid;
  v_perms jsonb;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT p.owner_user_id
  INTO v_owner_id
  FROM public.properties AS p
  WHERE p.id = p_property_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_owner_id = v_caller_id THEN
    RETURN pg_catalog.jsonb_build_object(
      'property_id', p_property_id,
      'role', 'owner',
      'membership_id', NULL,
      'permissions', pg_catalog.jsonb_build_object(
        'tenant_management', 'edit',
        'room_bed_management', 'edit',
        'occupancy_management', 'edit',
        'rent_agreement_operations', 'edit',
        'pg_payment_operations', 'edit',
        'reports', 'edit',
        'staff_management', 'edit',
        'subscription_management', 'edit',
        'internal_payment_verification', 'none',
        'business_administration', 'none'
      )
    );
  END IF;

  SELECT pm.id
  INTO v_pm_id
  FROM public.property_members AS pm
  WHERE pm.property_id = p_property_id
    AND pm.user_id = v_caller_id
    AND pm.role = 'warden'
    AND pm.status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT pg_catalog.jsonb_object_agg(pmp.feature_key, pmp.access_level ORDER BY pmp.feature_key)
  INTO v_perms
  FROM public.property_member_permissions AS pmp
  WHERE pmp.membership_id = v_pm_id
    AND pmp.property_id = p_property_id;

  RETURN pg_catalog.jsonb_build_object(
    'property_id', p_property_id,
    'role', 'warden',
    'membership_id', v_pm_id,
    'permissions', COALESCE(v_perms, '{}'::jsonb)
  );
END;
$$;

ALTER FUNCTION public.get_my_property_permissions(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_property_permissions(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_property_permissions(uuid) TO authenticated;

-- View-only staff summary gated by `staff_management` >= 'view_only'
-- (preserves Suite 11 owner-only contract on `list_property_warden_roster`).
CREATE OR REPLACE FUNCTION public.list_property_staff_summary(p_property_id uuid)
RETURNS TABLE (
  membership_id uuid,
  role text,
  status text,
  full_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL
     OR NOT app_private.has_property_permission(p_property_id, 'staff_management', 'view_only') THEN
    RAISE EXCEPTION 'Insufficient permission to view property staff summary'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT
    pm.id AS membership_id,
    pm.role,
    pm.status,
    pf.full_name
  FROM public.property_members AS pm
  LEFT JOIN public.profiles AS pf ON pf.id = pm.user_id
  WHERE pm.property_id = p_property_id
    AND pm.status IN ('active', 'suspended')
  ORDER BY pm.created_at ASC, pm.id ASC;
END;
$$;

ALTER FUNCTION public.list_property_staff_summary(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_property_staff_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_property_staff_summary(uuid) TO authenticated;

-- Operational property report gated strictly by `reports` >= 'view_only'
CREATE OR REPLACE FUNCTION public.get_property_operational_report(p_property_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_active_beds integer := 0;
  v_occupied_beds integer := 0;
  v_active_tenants integer := 0;
  v_active_agreements integer := 0;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL
     OR NOT app_private.has_property_permission(p_property_id, 'reports', 'view_only') THEN
    RAISE EXCEPTION 'Insufficient permission to view operational reports for this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT pg_catalog.count(*)::integer
  INTO v_active_beds
  FROM public.beds AS b
  WHERE b.property_id = p_property_id
    AND b.is_active = true;

  SELECT pg_catalog.count(*)::integer
  INTO v_occupied_beds
  FROM public.tenant_stays AS ts
  WHERE ts.property_id = p_property_id
    AND ts.status = 'active';

  SELECT pg_catalog.count(*)::integer
  INTO v_active_tenants
  FROM public.tenants AS t
  WHERE t.property_id = p_property_id
    AND t.status = 'active';

  SELECT pg_catalog.count(*)::integer
  INTO v_active_agreements
  FROM public.rent_agreements AS ra
  WHERE ra.property_id = p_property_id
    AND ra.status = 'active';

  RETURN pg_catalog.jsonb_build_object(
    'property_id', p_property_id,
    'active_beds', v_active_beds,
    'occupied_beds', v_occupied_beds,
    'vacant_active_beds', GREATEST(v_active_beds - v_occupied_beds, 0),
    'active_tenants', v_active_tenants,
    'active_agreements', v_active_agreements
  );
END;
$$;

ALTER FUNCTION public.get_property_operational_report(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_property_operational_report(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_property_operational_report(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Guarded Room & Bed Mutation RPCs (Honoring `room_bed_management = 'edit'`)
-- ----------------------------------------------------------------------------
-- Direct INSERT/UPDATE on public.buildings/floors/rooms/beds remains strictly
-- owner-only to preserve Suites 02 and 04; wardens with `room_bed_management =
-- 'edit'` mutate rooms and beds exclusively through these RPCs.

CREATE OR REPLACE FUNCTION public.create_property_room(
  p_property_id uuid,
  p_floor_id uuid,
  p_room_label text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_status text;
  v_floor_prop_id uuid;
  v_floor_active boolean;
  v_clean_label text;
  v_room_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_floor_id IS NULL THEN
    RAISE EXCEPTION 'property_id and floor_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.has_active_property_permission(p_property_id, 'room_bed_management', 'edit') THEN
    RAISE EXCEPTION 'Insufficient permission or inactive subscription/property for room creation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean_label := NULLIF(pg_catalog.btrim(p_room_label), '');
  IF v_clean_label IS NULL OR pg_catalog.char_length(v_clean_label) > 60 OR v_clean_label ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'room_label is required and must be between 1 and 60 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p.status
  INTO v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_prop_status <> 'active' THEN
    RAISE EXCEPTION 'Property must be active to create a room'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT f.property_id, f.is_active
  INTO v_floor_prop_id, v_floor_active
  FROM public.floors AS f
  WHERE f.id = p_floor_id
  FOR SHARE;

  IF NOT FOUND OR v_floor_prop_id IS DISTINCT FROM p_property_id THEN
    RAISE EXCEPTION 'Floor does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_floor_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot create room on an inactive floor'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.rooms (
    property_id,
    floor_id,
    room_label,
    is_active,
    created_by
  )
  VALUES (
    p_property_id,
    p_floor_id,
    v_clean_label,
    true,
    v_caller_id
  )
  RETURNING id INTO v_room_id;

  RETURN v_room_id;
END;
$$;

ALTER FUNCTION public.create_property_room(uuid, uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_property_room(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_property_room(uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_property_room(
  p_room_id uuid,
  p_room_label text DEFAULT NULL,
  p_is_active boolean DEFAULT NULL,
  p_floor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_room public.rooms%ROWTYPE;
  v_clean_label text;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.*
  INTO v_room
  FROM public.rooms AS r
  WHERE r.id = p_room_id;

  IF NOT FOUND OR NOT app_private.has_active_property_permission(v_room.property_id, 'room_bed_management', 'edit') THEN
    RAISE EXCEPTION 'Insufficient permission or inactive subscription/property for room update'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.properties AS p
  WHERE p.id = v_room.property_id
  FOR SHARE;

  SELECT r.*
  INTO v_room
  FROM public.rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF p_room_label IS NOT NULL THEN
    v_clean_label := NULLIF(pg_catalog.btrim(p_room_label), '');
    IF v_clean_label IS NULL OR pg_catalog.char_length(v_clean_label) > 60 OR v_clean_label ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'room_label must be between 1 and 60 characters'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    v_clean_label := v_room.room_label;
  END IF;

  IF p_floor_id IS NOT NULL AND p_floor_id IS DISTINCT FROM v_room.floor_id THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.floors AS f
      WHERE f.id = p_floor_id
        AND f.property_id = v_room.property_id
        AND f.is_active = true
    ) THEN
      RAISE EXCEPTION 'Target floor must belong to this property and be active'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  UPDATE public.rooms
  SET room_label = v_clean_label,
      is_active = COALESCE(p_is_active, v_room.is_active),
      floor_id = COALESCE(p_floor_id, v_room.floor_id)
  WHERE id = v_room.id;

  RETURN pg_catalog.jsonb_build_object(
    'room_id', v_room.id,
    'property_id', v_room.property_id,
    'floor_id', COALESCE(p_floor_id, v_room.floor_id),
    'room_label', v_clean_label,
    'is_active', COALESCE(p_is_active, v_room.is_active)
  );
END;
$$;

ALTER FUNCTION public.update_property_room(uuid, text, boolean, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_property_room(uuid, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_property_room(uuid, text, boolean, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_property_bed(
  p_property_id uuid,
  p_room_id uuid,
  p_bed_label text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_status text;
  v_room_prop_id uuid;
  v_room_active boolean;
  v_clean_label text;
  v_bed_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_room_id IS NULL THEN
    RAISE EXCEPTION 'property_id and room_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.has_active_property_permission(p_property_id, 'room_bed_management', 'edit') THEN
    RAISE EXCEPTION 'Insufficient permission or inactive subscription/property for bed creation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean_label := NULLIF(pg_catalog.btrim(p_bed_label), '');
  IF v_clean_label IS NULL OR pg_catalog.char_length(v_clean_label) > 60 OR v_clean_label ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'bed_label is required and must be between 1 and 60 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p.status
  INTO v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_prop_status <> 'active' THEN
    RAISE EXCEPTION 'Property must be active to create a bed'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT r.property_id, r.is_active
  INTO v_room_prop_id, v_room_active
  FROM public.rooms AS r
  WHERE r.id = p_room_id
  FOR SHARE;

  IF NOT FOUND OR v_room_prop_id IS DISTINCT FROM p_property_id THEN
    RAISE EXCEPTION 'Room does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_room_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot create bed in an inactive room'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.beds (
    property_id,
    room_id,
    bed_label,
    is_active,
    created_by
  )
  VALUES (
    p_property_id,
    p_room_id,
    v_clean_label,
    true,
    v_caller_id
  )
  RETURNING id INTO v_bed_id;

  RETURN v_bed_id;
END;
$$;

ALTER FUNCTION public.create_property_bed(uuid, uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_property_bed(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_property_bed(uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_property_bed(
  p_bed_id uuid,
  p_bed_label text DEFAULT NULL,
  p_is_active boolean DEFAULT NULL,
  p_room_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_bed public.beds%ROWTYPE;
  v_clean_label text;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT b.*
  INTO v_bed
  FROM public.beds AS b
  WHERE b.id = p_bed_id;

  IF NOT FOUND OR NOT app_private.has_active_property_permission(v_bed.property_id, 'room_bed_management', 'edit') THEN
    RAISE EXCEPTION 'Insufficient permission or inactive subscription/property for bed update'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.properties AS p
  WHERE p.id = v_bed.property_id
  FOR SHARE;

  SELECT b.*
  INTO v_bed
  FROM public.beds AS b
  WHERE b.id = p_bed_id
  FOR UPDATE;

  IF p_bed_label IS NOT NULL THEN
    v_clean_label := NULLIF(pg_catalog.btrim(p_bed_label), '');
    IF v_clean_label IS NULL OR pg_catalog.char_length(v_clean_label) > 60 OR v_clean_label ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'bed_label must be between 1 and 60 characters'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    v_clean_label := v_bed.bed_label;
  END IF;

  IF p_room_id IS NOT NULL AND p_room_id IS DISTINCT FROM v_bed.room_id THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.rooms AS r
      WHERE r.id = p_room_id
        AND r.property_id = v_bed.property_id
        AND r.is_active = true
    ) THEN
      RAISE EXCEPTION 'Target room must belong to this property and be active'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  UPDATE public.beds
  SET bed_label = v_clean_label,
      is_active = COALESCE(p_is_active, v_bed.is_active),
      room_id = COALESCE(p_room_id, v_bed.room_id)
  WHERE id = v_bed.id;

  RETURN pg_catalog.jsonb_build_object(
    'bed_id', v_bed.id,
    'property_id', v_bed.property_id,
    'room_id', COALESCE(p_room_id, v_bed.room_id),
    'bed_label', v_clean_label,
    'is_active', COALESCE(p_is_active, v_bed.is_active)
  );
END;
$$;

ALTER FUNCTION public.update_property_bed(uuid, text, boolean, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_property_bed(uuid, text, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_property_bed(uuid, text, boolean, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Wire Granular Permissions & Subscription Entitlement into Existing RLS/RPCs
-- ----------------------------------------------------------------------------

-- 5a. Inventory SELECT policies (`room_bed_management` >= 'view_only') and
--     owner-only INSERT/UPDATE policies (+ subscription write entitlement).
DROP POLICY IF EXISTS buildings_select_property_member ON public.buildings;
CREATE POLICY buildings_select_property_member
  ON public.buildings
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'room_bed_management', 'view_only'));

DROP POLICY IF EXISTS buildings_insert_owner ON public.buildings;
CREATE POLICY buildings_insert_owner
  ON public.buildings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.buildings.created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.buildings.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.buildings.property_id)
  );

DROP POLICY IF EXISTS buildings_update_owner ON public.buildings;
CREATE POLICY buildings_update_owner
  ON public.buildings
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.buildings.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.buildings.property_id)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.buildings.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.buildings.property_id)
  );

DROP POLICY IF EXISTS floors_select_property_member ON public.floors;
CREATE POLICY floors_select_property_member
  ON public.floors
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'room_bed_management', 'view_only'));

DROP POLICY IF EXISTS floors_insert_owner ON public.floors;
CREATE POLICY floors_insert_owner
  ON public.floors
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.floors.created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.floors.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.floors.property_id)
    AND EXISTS (
      SELECT 1
      FROM public.buildings AS b
      WHERE b.id = public.floors.building_id
        AND b.property_id = public.floors.property_id
        AND b.is_active = true
    )
  );

DROP POLICY IF EXISTS floors_update_owner ON public.floors;
CREATE POLICY floors_update_owner
  ON public.floors
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.floors.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.floors.property_id)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.floors.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.floors.property_id)
  );

DROP POLICY IF EXISTS rooms_select_property_member ON public.rooms;
CREATE POLICY rooms_select_property_member
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'room_bed_management', 'view_only'));

DROP POLICY IF EXISTS rooms_insert_owner ON public.rooms;
CREATE POLICY rooms_insert_owner
  ON public.rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.rooms.created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.rooms.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.rooms.property_id)
    AND EXISTS (
      SELECT 1
      FROM public.floors AS f
      WHERE f.id = public.rooms.floor_id
        AND f.property_id = public.rooms.property_id
        AND f.is_active = true
    )
  );

DROP POLICY IF EXISTS rooms_update_owner ON public.rooms;
CREATE POLICY rooms_update_owner
  ON public.rooms
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.rooms.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.rooms.property_id)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.rooms.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.rooms.property_id)
  );

DROP POLICY IF EXISTS beds_select_property_member ON public.beds;
CREATE POLICY beds_select_property_member
  ON public.beds
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'room_bed_management', 'view_only'));

DROP POLICY IF EXISTS beds_insert_owner ON public.beds;
CREATE POLICY beds_insert_owner
  ON public.beds
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.beds.created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.beds.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.beds.property_id)
    AND EXISTS (
      SELECT 1
      FROM public.rooms AS r
      WHERE r.id = public.beds.room_id
        AND r.property_id = public.beds.property_id
        AND r.is_active = true
    )
  );

DROP POLICY IF EXISTS beds_update_owner ON public.beds;
CREATE POLICY beds_update_owner
  ON public.beds
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.beds.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.beds.property_id)
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.beds.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND app_private.is_property_entitled_for_write(public.beds.property_id)
  );

-- 5b. Tenants (`tenant_management`)
DROP POLICY IF EXISTS tenants_select_member ON public.tenants;
CREATE POLICY tenants_select_member
  ON public.tenants
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'tenant_management', 'view_only'));

DROP POLICY IF EXISTS tenants_insert_member ON public.tenants;
CREATE POLICY tenants_insert_member
  ON public.tenants
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND app_private.has_active_property_permission(property_id, 'tenant_management', 'edit')
  );

DROP POLICY IF EXISTS tenants_update_member ON public.tenants;
CREATE POLICY tenants_update_member
  ON public.tenants
  FOR UPDATE
  TO authenticated
  USING (app_private.has_active_property_permission(property_id, 'tenant_management', 'edit'))
  WITH CHECK (app_private.has_active_property_permission(property_id, 'tenant_management', 'edit'));

-- 5c. Tenant stays (`occupancy_management`)
DROP POLICY IF EXISTS tenant_stays_select_member ON public.tenant_stays;
CREATE POLICY tenant_stays_select_member
  ON public.tenant_stays
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'occupancy_management', 'view_only'));

DROP POLICY IF EXISTS tenant_stays_insert_member ON public.tenant_stays;
CREATE POLICY tenant_stays_insert_member
  ON public.tenant_stays
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND app_private.has_active_property_permission(property_id, 'occupancy_management', 'edit')
  );

DROP POLICY IF EXISTS tenant_stays_update_member ON public.tenant_stays;
CREATE POLICY tenant_stays_update_member
  ON public.tenant_stays
  FOR UPDATE
  TO authenticated
  USING (app_private.has_active_property_permission(property_id, 'occupancy_management', 'edit'))
  WITH CHECK (app_private.has_active_property_permission(property_id, 'occupancy_management', 'edit'));

-- 5d. Update `app_private.lock_and_validate_stay_target` and `public.transfer_tenant_bed`
-- to enforce `occupancy_management = 'edit'` + subscription write entitlement (`42501`)
-- while preserving `23514` (`check_violation`) for archived properties (Suite 04 Line 1015).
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
  v_disc_room_id uuid;
  v_disc_floor_id uuid;
  v_disc_building_id uuid;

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
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_bed_id IS NULL OR p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'property_id, bed_id, and tenant_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.has_property_permission(p_property_id, 'occupancy_management', 'edit') THEN
    RAISE EXCEPTION 'Occupancy management edit permission and entitled subscription required for this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT bd.room_id, rm.floor_id, fl.building_id
  INTO v_disc_room_id, v_disc_floor_id, v_disc_building_id
  FROM public.beds AS bd
  JOIN public.rooms AS rm ON rm.id = bd.room_id
  JOIN public.floors AS fl ON fl.id = rm.floor_id
  WHERE bd.id = p_bed_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target bed is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT p.status
  INTO v_property_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT b.property_id, b.is_active
  INTO v_building_property_id, v_building_is_active
  FROM public.buildings AS b
  WHERE b.id = v_disc_building_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target building is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT fl.property_id, fl.building_id, fl.is_active
  INTO v_floor_property_id, v_floor_building_id, v_floor_is_active
  FROM public.floors AS fl
  WHERE fl.id = v_disc_floor_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target floor is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT rm.property_id, rm.floor_id, rm.is_active
  INTO v_room_property_id, v_room_floor_id, v_room_is_active
  FROM public.rooms AS rm
  WHERE rm.id = v_disc_room_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target room is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT bd.property_id, bd.room_id, bd.is_active
  INTO v_bed_property_id, v_bed_room_id, v_bed_is_active
  FROM public.beds AS bd
  WHERE bd.id = p_bed_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target bed is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT tn.property_id, tn.status
  INTO v_tenant_property_id, v_tenant_status
  FROM public.tenants AS tn
  WHERE tn.id = p_tenant_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target tenant is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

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

CREATE OR REPLACE FUNCTION public.transfer_tenant_bed(
  p_stay_id uuid,
  p_target_bed_id uuid,
  p_transfer_date date,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_disc_property_id uuid;
  v_disc_tenant_id uuid;
  v_disc_bed_id uuid;
  v_disc_status text;
  v_disc_check_in_date date;
  v_locked_stay public.tenant_stays%ROWTYPE;
  v_new_stay_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_stay_id IS NULL OR p_target_bed_id IS NULL OR p_transfer_date IS NULL THEN
    RAISE EXCEPTION 'stay_id, target_bed_id, and transfer_date are required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ts.property_id, ts.tenant_id, ts.bed_id, ts.status, ts.check_in_date
  INTO v_disc_property_id, v_disc_tenant_id, v_disc_bed_id, v_disc_status, v_disc_check_in_date
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id;

  IF NOT FOUND
     OR NOT app_private.has_property_permission(v_disc_property_id, 'occupancy_management', 'edit') THEN
    RAISE EXCEPTION 'Stay is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_disc_status <> 'active' THEN
    RAISE EXCEPTION 'Only an active stay can be transferred'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_bed_id = v_disc_bed_id THEN
    RAISE EXCEPTION 'Target bed must be different from the current bed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_transfer_date < v_disc_check_in_date THEN
    RAISE EXCEPTION 'Transfer date cannot precede stay check-in date'
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM app_private.lock_and_validate_stay_target(
    v_disc_property_id,
    p_target_bed_id,
    v_disc_tenant_id
  );

  SELECT ts.*
  INTO v_locked_stay
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stay is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_locked_stay.property_id IS DISTINCT FROM v_disc_property_id
     OR v_locked_stay.tenant_id IS DISTINCT FROM v_disc_tenant_id THEN
    RAISE EXCEPTION 'Stay identity changed concurrently; retry transfer'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_locked_stay.status <> 'active' THEN
    RAISE EXCEPTION 'Only an active stay can be transferred'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_bed_id = v_locked_stay.bed_id THEN
    RAISE EXCEPTION 'Target bed must be different from the current bed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_transfer_date < v_locked_stay.check_in_date THEN
    RAISE EXCEPTION 'Transfer date cannot precede stay check-in date'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tenant_stays AS occ
    WHERE occ.bed_id = p_target_bed_id
      AND occ.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Target bed already has an active stay'
      USING ERRCODE = 'unique_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'on', true);

    UPDATE public.tenant_stays
    SET
      status = 'transferred',
      check_out_date = p_transfer_date,
      closed_by = v_caller_id
    WHERE id = p_stay_id;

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
      v_locked_stay.property_id,
      v_locked_stay.tenant_id,
      p_target_bed_id,
      p_stay_id,
      p_transfer_date,
      'active',
      p_notes,
      v_caller_id
    )
    RETURNING id INTO v_new_stay_id;

    PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'off', true);
      RAISE;
  END;

  RETURN v_new_stay_id;
END;
$$;

ALTER FUNCTION public.transfer_tenant_bed(uuid, uuid, date, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transfer_tenant_bed(uuid, uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_tenant_bed(uuid, uuid, date, text) TO authenticated;

-- 5e. Agreements & Billing Periods SELECT (`rent_agreement_operations` >= 'view_only')
-- Note: Stage 13 write restrictions remain strictly owner-only via binro_agreement_writer.
DROP POLICY IF EXISTS rent_agreements_select_member ON public.rent_agreements;
CREATE POLICY rent_agreements_select_member
  ON public.rent_agreements
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'rent_agreement_operations', 'view_only'));

DROP POLICY IF EXISTS rent_agreement_terms_select_member ON public.rent_agreement_terms;
CREATE POLICY rent_agreement_terms_select_member
  ON public.rent_agreement_terms
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'rent_agreement_operations', 'view_only'));

DROP POLICY IF EXISTS rent_billing_periods_select_member ON public.rent_billing_periods;
CREATE POLICY rent_billing_periods_select_member
  ON public.rent_billing_periods
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'rent_agreement_operations', 'view_only'));

-- 5f. Operational Payments & Deposits SELECT (`pg_payment_operations` >= 'view_only')
-- Note: Stage 05B write RPCs remain strictly owner-only; `financial_audit_logs`
-- remains strictly owner-only.
DROP POLICY IF EXISTS payments_select_member ON public.payments;
CREATE POLICY payments_select_member
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'pg_payment_operations', 'view_only'));

DROP POLICY IF EXISTS payment_allocations_select_member ON public.payment_allocations;
CREATE POLICY payment_allocations_select_member
  ON public.payment_allocations
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'pg_payment_operations', 'view_only'));

DROP POLICY IF EXISTS security_deposits_select_member ON public.security_deposits;
CREATE POLICY security_deposits_select_member
  ON public.security_deposits
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'pg_payment_operations', 'view_only'));

DROP POLICY IF EXISTS security_deposit_transactions_select_member ON public.security_deposit_transactions;
CREATE POLICY security_deposit_transactions_select_member
  ON public.security_deposit_transactions
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_permission(property_id, 'pg_payment_operations', 'view_only'));

-- ----------------------------------------------------------------------------
-- 6. Self-Verification Checks (Stage 14C & Stage 13C/13D Preservation)
-- ----------------------------------------------------------------------------

DO $stage_14c_verify$
BEGIN
  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 14C verification failed: unexpected invitation-named RPC in public schema';
  END IF;

  -- Confirm every existing property_members row has all 10 permission rows.
  IF EXISTS (
    SELECT 1
    FROM public.property_members AS pm
    WHERE (
      SELECT pg_catalog.count(*)::integer
      FROM public.property_member_permissions AS pmp
      WHERE pmp.membership_id = pm.id
    ) <> 10
  ) THEN
    RAISE EXCEPTION 'Stage 14C verification failed: missing default permission rows on property_members';
  END IF;

  -- Confirm Stage 13C/13D trigger and role boundaries remain intact.
  IF NOT pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'app_private.is_active_property_owner(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 14C verification failed: Stage 13C is_active_property_owner ACL boundary altered';
  END IF;
END
$stage_14c_verify$;
