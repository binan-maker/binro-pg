-- ============================================================================
-- BinRo PG — Stage 02A: Targeted Database Hardening
-- ============================================================================
-- Applies after: 20261129204500_stage_02_core_foundation.sql
--
-- Scope:
--   1. Prevent inventory INSERT and UPDATE on archived properties while
--      preserving historical SELECT access and owner ability to reactivate.
--   2. Enforce active parent requirements on inventory INSERT:
--        - floors require an active building (and active property)
--        - rooms require an active floor (and active property)
--        - beds require an active room (and active property)
--   3. Preserve all existing tables, grants, composite FKs, indexes, triggers,
--      and non-cascading activation/deactivation behavior.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Buildings Write Policies (Require Active Property)
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS buildings_insert_owner ON public.buildings;
CREATE POLICY buildings_insert_owner
  ON public.buildings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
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
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );

-- ----------------------------------------------------------------------------
-- 2. Floors Write Policies (Require Active Property & Active Building on INSERT)
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS floors_insert_owner ON public.floors;
CREATE POLICY floors_insert_owner
  ON public.floors
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND EXISTS (
      SELECT 1
      FROM public.buildings AS b
      WHERE b.id = building_id
        AND b.property_id = property_id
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
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );

-- ----------------------------------------------------------------------------
-- 3. Rooms Write Policies (Require Active Property & Active Floor on INSERT)
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS rooms_insert_owner ON public.rooms;
CREATE POLICY rooms_insert_owner
  ON public.rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND EXISTS (
      SELECT 1
      FROM public.floors AS f
      WHERE f.id = floor_id
        AND f.property_id = property_id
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
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );

-- ----------------------------------------------------------------------------
-- 4. Beds Write Policies (Require Active Property & Active Room on INSERT)
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS beds_insert_owner ON public.beds;
CREATE POLICY beds_insert_owner
  ON public.beds
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
    AND EXISTS (
      SELECT 1
      FROM public.rooms AS r
      WHERE r.id = room_id
        AND r.property_id = property_id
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
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.owner_user_id = (SELECT auth.uid())
        AND p.status = 'active'
    )
  );
