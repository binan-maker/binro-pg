-- ============================================================================
-- BinRo PG — Stage 14D: RLS, Occupancy Security & Stay Lock Repairs
-- ============================================================================
-- Applies after: 20261209120000_stage_14c_granular_warden_permissions.sql
--
-- Forward-only repairs:
--   1. Repair A — Inventory RLS Policies:
--      Replace direct invocations of private `app_private.is_property_entitled_for_write(uuid)`
--      in the 8 owner inventory INSERT/UPDATE RLS policies (`buildings`, `floors`,
--      `rooms`, `beds`) with `app_private.is_active_property_owner(property_id)`,
--      which is `SECURITY DEFINER` (`OWNER TO postgres`), verifies active owner
--      identity (`owner_user_id = auth.uid() AND status = 'active'`) before
--      checking subscription write entitlement, and is already granted cleanly
--      to `authenticated`. Both `app_private.is_property_entitled_for_write(uuid)`
--      and `app_private.is_property_entitled_for_read(uuid)` remain strictly
--      revoked from `PUBLIC`, `anon`, and `authenticated`.
--   2. Repair B — Occupancy Anti-Probing & Lock Ordering:
--      Restore Stage 03 lock-free discovery, anti-probing (`42501`), and
--      cross-property (`23503`) validations inside
--      `app_private.lock_and_validate_stay_target(uuid, uuid, uuid)` prior to
--      acquiring any `FOR SHARE` locks, while preserving Stage 14C's
--      `occupancy_management = 'edit'` + subscription entitlement enforcement,
--      granular foreign-property inspection gating (`room_bed_management` /
--      `tenant_management` >= `'view_only'`), top-down lock order, `40001`
--      concurrency revalidation, and `23514` archived-property checks.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Repair A: Inventory Owner INSERT/UPDATE RLS Policies
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS buildings_insert_owner ON public.buildings;
CREATE POLICY buildings_insert_owner
  ON public.buildings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.buildings.created_by = (SELECT auth.uid())
    AND app_private.is_active_property_owner(public.buildings.property_id)
  );

DROP POLICY IF EXISTS buildings_update_owner ON public.buildings;
CREATE POLICY buildings_update_owner
  ON public.buildings
  FOR UPDATE
  TO authenticated
  USING (app_private.is_active_property_owner(public.buildings.property_id))
  WITH CHECK (app_private.is_active_property_owner(public.buildings.property_id));

DROP POLICY IF EXISTS floors_insert_owner ON public.floors;
CREATE POLICY floors_insert_owner
  ON public.floors
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.floors.created_by = (SELECT auth.uid())
    AND app_private.is_active_property_owner(public.floors.property_id)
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
  USING (app_private.is_active_property_owner(public.floors.property_id))
  WITH CHECK (app_private.is_active_property_owner(public.floors.property_id));

DROP POLICY IF EXISTS rooms_insert_owner ON public.rooms;
CREATE POLICY rooms_insert_owner
  ON public.rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.rooms.created_by = (SELECT auth.uid())
    AND app_private.is_active_property_owner(public.rooms.property_id)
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
  USING (app_private.is_active_property_owner(public.rooms.property_id))
  WITH CHECK (app_private.is_active_property_owner(public.rooms.property_id));

DROP POLICY IF EXISTS beds_insert_owner ON public.beds;
CREATE POLICY beds_insert_owner
  ON public.beds
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.beds.created_by = (SELECT auth.uid())
    AND app_private.is_active_property_owner(public.beds.property_id)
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
  USING (app_private.is_active_property_owner(public.beds.property_id))
  WITH CHECK (app_private.is_active_property_owner(public.beds.property_id));

-- ----------------------------------------------------------------------------
-- 2. Repair B: Restore Lock-Free Discovery, Anti-Probing & Cross-Property Checks
-- ----------------------------------------------------------------------------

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
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_bed_id IS NULL OR p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'property_id, bed_id, and tenant_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Step 1 & 2 (Destination Authorization): Require occupancy_management = 'edit'
  -- and active/trial write entitlement on the destination property before inspecting
  -- any protected rows. (Archived property status falls through to Step 4 -> 23514.)
  IF NOT app_private.has_property_permission(p_property_id, 'occupancy_management', 'edit') THEN
    RAISE EXCEPTION 'Occupancy management edit permission and entitled subscription required for this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 1 (Lock-Free Discovery — Bed Hierarchy):
  -- Inspect bed and its parent hierarchy without acquiring FOR SHARE locks so
  -- unauthorized foreign references are rejected before touching foreign locks.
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
    RAISE EXCEPTION 'Target bed is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 2 & 3 (Anti-Probing & Cross-Property Validation — Bed):
  -- Disclose 23503 only if caller also holds legitimate permission to inspect
  -- inventory on the bed's actual property; otherwise return generic 42501.
  IF v_disc_bed_property_id <> p_property_id THEN
    IF NOT app_private.has_property_permission(v_disc_bed_property_id, 'room_bed_management', 'view_only') THEN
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
    RAISE EXCEPTION 'Target tenant is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 2 & 3 (Anti-Probing & Cross-Property Validation — Tenant):
  -- Disclose 23503 only if caller also holds legitimate permission to inspect
  -- tenants on the tenant's actual property; otherwise return generic 42501.
  IF v_disc_tenant_property_id <> p_property_id THEN
    IF NOT app_private.has_property_permission(v_disc_tenant_property_id, 'tenant_management', 'view_only') THEN
      RAISE EXCEPTION 'Target tenant is not accessible in this property'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RAISE EXCEPTION 'Target tenant belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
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
-- 3. Self-Verification Checks
-- ----------------------------------------------------------------------------

DO $stage_14d_verify$
BEGIN
  -- Private entitlement helpers must never grant EXECUTE to PUBLIC, anon, or authenticated.
  IF pg_catalog.has_function_privilege('anon', 'app_private.is_property_entitled_for_write(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.is_property_entitled_for_write(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'app_private.is_property_entitled_for_read(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.is_property_entitled_for_read(uuid)', 'EXECUTE')
     OR EXISTS (
       SELECT 1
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
     ) THEN
    RAISE EXCEPTION 'Stage 14D verification failed: private entitlement helper exposed to PUBLIC, anon, or authenticated';
  END IF;

  -- Confirm Stage 13C/13D is_active_property_owner ACL boundary remains intact.
  IF NOT pg_catalog.has_function_privilege('authenticated', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'app_private.is_active_property_owner(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 14D verification failed: is_active_property_owner ACL boundary altered';
  END IF;

  -- Confirm lock_and_validate_stay_target security metadata and ACLs.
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
    OR NOT pg_catalog.has_function_privilege('authenticated', 'app_private.lock_and_validate_stay_target(uuid,uuid,uuid)', 'EXECUTE')
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
      WHERE n.nspname = 'app_private'
        AND p.proname = 'lock_and_validate_stay_target'
        AND (
          p.proacl IS NULL
          OR EXISTS (
            SELECT 1
            FROM pg_catalog.aclexplode(p.proacl) AS a
            WHERE a.grantee = 0::oid
              AND a.privilege_type = 'EXECUTE'
          )
        )
    ) THEN
    RAISE EXCEPTION 'Stage 14D verification failed: lock_and_validate_stay_target security metadata or ACL invalid';
  END IF;
END
$stage_14d_verify$;
