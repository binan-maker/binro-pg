-- ============================================================================
-- BinRo PG — Stage 02A.1: Inventory UPDATE Policy Verification & Correction
-- ============================================================================
-- Applies after: 20261129210000_stage_02a_hardening.sql
--
-- Corrections:
--   1. Explicitly qualify all outer table column references in inventory
--      INSERT/UPDATE RLS policies (fixing inner-table shadowing of property_id
--      in floors_insert_owner, rooms_insert_owner, and beds_insert_owner).
--   2. Preserve legitimate edits to existing children whose current parent was
--      subsequently deactivated, while blocking parent reassignment (via
--      client-updatable building_id / floor_id / room_id) to an inactive parent
--      or a different property using SECURITY INVOKER BEFORE UPDATE triggers.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Re-affirm Correlated Column Qualification on Inventory Policies
-- ----------------------------------------------------------------------------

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
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.buildings.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );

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
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.floors.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );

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
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.rooms.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );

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
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = public.beds.property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );

-- ----------------------------------------------------------------------------
-- 2. Guard Parent Reassignment on UPDATE (SECURITY INVOKER Triggers)
-- ----------------------------------------------------------------------------
-- building_id (floors), floor_id (rooms), and room_id (beds) remain updatable
-- for same-property reorganization, while harmless edits to non-parent fields
-- on rows whose current parent was later deactivated remain allowed.
-- When a parent ID actually changes, the target parent must belong to the same
-- property and be active.

CREATE OR REPLACE FUNCTION app_private.guard_floor_building_reassignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_building_property_id uuid;
  v_building_is_active boolean;
BEGIN
  SELECT b.property_id, b.is_active
  INTO v_building_property_id, v_building_is_active
  FROM public.buildings AS b
  WHERE b.id = NEW.building_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target building is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_building_property_id <> NEW.property_id THEN
    RAISE EXCEPTION 'Target building belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_building_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot reassign floor to an inactive building'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_floor_building_reassignment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_floor_building_reassignment_trg ON public.floors;
CREATE TRIGGER guard_floor_building_reassignment_trg
  BEFORE UPDATE OF building_id ON public.floors
  FOR EACH ROW
  WHEN (OLD.building_id IS DISTINCT FROM NEW.building_id)
  EXECUTE FUNCTION app_private.guard_floor_building_reassignment();

CREATE OR REPLACE FUNCTION app_private.guard_room_floor_reassignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_floor_property_id uuid;
  v_floor_is_active boolean;
BEGIN
  SELECT f.property_id, f.is_active
  INTO v_floor_property_id, v_floor_is_active
  FROM public.floors AS f
  WHERE f.id = NEW.floor_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target floor is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_floor_property_id <> NEW.property_id THEN
    RAISE EXCEPTION 'Target floor belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_floor_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot reassign room to an inactive floor'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_room_floor_reassignment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_room_floor_reassignment_trg ON public.rooms;
CREATE TRIGGER guard_room_floor_reassignment_trg
  BEFORE UPDATE OF floor_id ON public.rooms
  FOR EACH ROW
  WHEN (OLD.floor_id IS DISTINCT FROM NEW.floor_id)
  EXECUTE FUNCTION app_private.guard_room_floor_reassignment();

CREATE OR REPLACE FUNCTION app_private.guard_bed_room_reassignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_room_property_id uuid;
  v_room_is_active boolean;
BEGIN
  SELECT r.property_id, r.is_active
  INTO v_room_property_id, v_room_is_active
  FROM public.rooms AS r
  WHERE r.id = NEW.room_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target room is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_room_property_id <> NEW.property_id THEN
    RAISE EXCEPTION 'Target room belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_room_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot reassign bed to an inactive room'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.guard_bed_room_reassignment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_bed_room_reassignment_trg ON public.beds;
CREATE TRIGGER guard_bed_room_reassignment_trg
  BEFORE UPDATE OF room_id ON public.beds
  FOR EACH ROW
  WHEN (OLD.room_id IS DISTINCT FROM NEW.room_id)
  EXECUTE FUNCTION app_private.guard_bed_room_reassignment();
