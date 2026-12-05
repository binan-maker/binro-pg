-- ============================================================================
-- BinRo PG — Stage 03A: Occupied Inventory Reassignment Guards
-- ============================================================================
-- Applies after: 20261130052000_stage_03_tenants_and_occupancy.sql
--
-- Purpose:
--   Enforce at the PostgreSQL database level that an owner cannot move a bed,
--   room, or floor to a new parent while any bed in that subtree holds an
--   active tenant stay (status = 'active').
--
-- Design & Concurrency Notes:
--   1. All three guard functions are explicitly VOLATILE, SECURITY INVOKER,
--      owned by postgres, pinned to SET search_path = '', and revoke EXECUTE
--      from PUBLIC, anon, and authenticated.
--   2. Each BEFORE UPDATE trigger uses WHEN (OLD.<parent_id> IS DISTINCT FROM
--      NEW.<parent_id>) so idempotent same-parent updates, label/sort_order
--      edits, and non-cascading is_active = false ancestor deactivation remain
--      permitted.
--   3. Trigger names (guard_active_stay_*) sort alphabetically before Stage
--      02A.1 parent-validation triggers (guard_bed_room_reassignment_trg,
--      guard_room_floor_reassignment_trg, guard_floor_building_reassignment_trg).
--   4. Under PostgreSQL 15 READ COMMITTED, GetTupleForTrigger() acquires
--      FOR NO KEY UPDATE on the target bed/room/floor row before firing
--      BEFORE UPDATE triggers. A concurrent check-in/transfer holds FOR SHARE
--      on that row until COMMIT; once the owner UPDATE acquires the row lock,
--      the VOLATILE non-simple EXISTS query takes a fresh transaction snapshot
--      and sees the newly committed active stay.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Prevent Moving an Occupied Bed to Another Room (Tier 5 -> Tier 7 read)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_active_stay_bed_reassignment()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.tenant_stays AS ts
    WHERE ts.bed_id = OLD.id
      AND ts.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Cannot move a bed to another room while it has an active stay'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_active_stay_bed_reassignment() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_active_stay_bed_reassignment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_active_stay_bed_reassignment_trg ON public.beds;
CREATE TRIGGER guard_active_stay_bed_reassignment_trg
  BEFORE UPDATE OF room_id ON public.beds
  FOR EACH ROW
  WHEN (OLD.room_id IS DISTINCT FROM NEW.room_id)
  EXECUTE FUNCTION app_private.guard_active_stay_bed_reassignment();

-- ----------------------------------------------------------------------------
-- 2. Prevent Moving a Room With an Active Stay to Another Floor (Tier 4 -> 7)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_active_stay_room_reassignment()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.beds AS b
    JOIN public.tenant_stays AS ts
      ON ts.bed_id = b.id
    WHERE b.room_id = OLD.id
      AND ts.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Cannot move a room to another floor while it contains a bed with an active stay'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_active_stay_room_reassignment() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_active_stay_room_reassignment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_active_stay_room_reassignment_trg ON public.rooms;
CREATE TRIGGER guard_active_stay_room_reassignment_trg
  BEFORE UPDATE OF floor_id ON public.rooms
  FOR EACH ROW
  WHEN (OLD.floor_id IS DISTINCT FROM NEW.floor_id)
  EXECUTE FUNCTION app_private.guard_active_stay_room_reassignment();

-- ----------------------------------------------------------------------------
-- 3. Prevent Moving a Floor With an Active Stay to Another Building (Tier 3 -> 7)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_active_stay_floor_reassignment()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.rooms AS r
    JOIN public.beds AS b
      ON b.room_id = r.id
    JOIN public.tenant_stays AS ts
      ON ts.bed_id = b.id
    WHERE r.floor_id = OLD.id
      AND ts.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Cannot move a floor to another building while it contains a bed with an active stay'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_active_stay_floor_reassignment() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_active_stay_floor_reassignment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_active_stay_floor_reassignment_trg ON public.floors;
CREATE TRIGGER guard_active_stay_floor_reassignment_trg
  BEFORE UPDATE OF building_id ON public.floors
  FOR EACH ROW
  WHEN (OLD.building_id IS DISTINCT FROM NEW.building_id)
  EXECUTE FUNCTION app_private.guard_active_stay_floor_reassignment();
