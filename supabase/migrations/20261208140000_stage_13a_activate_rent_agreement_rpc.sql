-- ============================================================================
-- BinRo PG — Stage 13A: Lock-Ordered Draft Rent Agreement Activation RPC
-- ============================================================================
-- Applies after: 20261208120000_stage_13_property_archival_guard.sql
--
-- Purpose:
--   Eliminate the PostgreSQL row-lock ordering inversion on draft -> active
--   rent agreement transitions.
--
--   Previously, direct PostgREST UPDATE public.rent_agreements SET status =
--   'active' acquired Tier 8 (rent_agreements FOR NO KEY UPDATE) via
--   ModifyTable BEFORE app_private.guard_rent_agreement_write() ran and
--   acquired Tier 7 (tenant_stays FOR SHARE). Meanwhile, stay checkout/transfer
--   (UPDATE tenant_stays -> sync_rent_agreement_on_stay_close_trg) acquires
--   Tier 7 -> Tier 8, creating a potential Tier 7 <-> Tier 8 deadlock (40P01)
--   under concurrent checkout and agreement activation, and bypassing Tier 1
--   (public.properties FOR SHARE) serialization against property archival.
--
--   This additive migration introduces a narrowly scoped, owner-authorized
--   SECURITY INVOKER RPC public.activate_rent_agreement(p_property_id,
--   p_agreement_id) that acquires locks strictly in global lock hierarchy order:
--     1. Lock-free anti-probing active-owner verification
--     2. Tier 1: public.properties FOR SHARE (re-verifying active ownership)
--     3. Lock-free immutable stay_id discovery on the target agreement
--     4. Tier 7: public.tenant_stays FOR SHARE
--     5. Tier 8: public.rent_agreements FOR UPDATE
--     6. Validation & UPDATE public.rent_agreements SET status = 'active'
--        (with guard_rent_agreement_write_trg & set_rent_agreements_updated_at
--        still firing as defense-in-depth and maintaining updated_by/updated_at).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.activate_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_stay_status text;
  v_agreement public.rent_agreements%ROWTYPE;
  v_updated public.rent_agreements%ROWTYPE;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_agreement_id IS NULL THEN
    RAISE EXCEPTION 'property_id and agreement_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock-free anti-probing authorization check before acquiring any row locks.
  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 8:
  -- Acquire FOR SHARE on public.properties and re-verify active ownership under
  -- the lock so concurrent archival cannot slip in after the check above.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Lock-free discovery of the immutable stay_id link before acquiring Tier 8
  -- so Tier 7 is always locked prior to Tier 8.
  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE before locking rent_agreements.
  SELECT ts.status
  INTO v_stay_status
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = p_property_id
  FOR SHARE;

  -- Tier 8: Lock target rent agreement FOR UPDATE under fresh READ COMMITTED state.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND OR v_agreement.status IS DISTINCT FROM 'draft' THEN
    -- Agreement was closed, activated elsewhere, or belongs to another scope.
    -- Return 0 rows so PostgREST .single() surfaces PGRST116 (stale_record).
    RETURN;
  END IF;

  IF v_stay_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Active rent agreements require an active tenant stay'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.rent_agreements AS ra
  SET status = 'active'
  WHERE ra.id = v_agreement.id
    AND ra.property_id = p_property_id
    AND ra.status = 'draft'
  RETURNING ra.*
  INTO v_updated;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

ALTER FUNCTION public.activate_rent_agreement(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.activate_rent_agreement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_rent_agreement(uuid, uuid) TO authenticated;
