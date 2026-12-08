-- ============================================================================
-- BinRo PG — Stage 13: Property Archival Guard & Concurrency Hardening
-- ============================================================================
-- Applies after: 20261208100000_stage_12_phase5_warden_roster_and_lifecycle.sql
--
-- Scope (Option A — Unbypassable Database Guard):
--   1. Implement app_private.guard_property_archival() attached BEFORE UPDATE
--      OF status ON public.properties FOR EACH ROW WHEN (OLD.status = 'active'
--      AND NEW.status = 'archived').
--      Rejects archival with SQLSTATE 23514 (check_violation) if any exist for
--      the property:
--        - public.tenant_stays.status = 'active'
--        - public.rent_agreements.status = 'active'
--        - public.security_deposits.status = 'open'
--      Reactivation (archived -> active) remains permitted cleanly.
--   2. Update public.create_rent_agreement() to acquire Tier 1
--      SELECT ... FROM public.properties WHERE id = p_property_id FOR SHARE
--      before touching lower-tier operational rows (Tier 7 tenant_stays ->
--      Tier 8 rent_agreements -> Tier 9 rent_agreement_terms), re-verifying
--      active ownership under the Tier 1 lock.
--   3. Lock-order & draft->active concurrency note:
--      app_private.guard_rent_agreement_write() (Tier 8 BEFORE UPDATE trigger)
--      intentionally does NOT lock public.properties (Tier 1) directly, because
--      PostgreSQL acquires the Tier 8 FOR NO KEY UPDATE row lock before firing
--      the BEFORE UPDATE trigger; locking Tier 1 there would invert Tier 1 ->
--      Tier 7 -> Tier 8 into Tier 8 -> Tier 1 and introduce a deadlock hazard.
--      Instead, guard_rent_agreement_write() is VOLATILE, acquires Tier 7
--      public.tenant_stays FOR SHARE, and requires v_stay_status = 'active'
--      for NEW.status = 'active'. Combined with Tier 1 FOR SHARE on
--      lock_and_validate_stay_target() and create_rent_agreement() plus
--      sync_rent_agreement_on_stay_close_trg (Tier 7 -> Tier 8), a concurrent
--      draft->active transition cannot commit an active agreement on an
--      archived property under READ COMMITTED or stricter isolation.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Unbypassable Property Archival Guard (Tier 1 -> lock-free lower-tier read)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_property_archival()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_active_stays boolean;
  v_has_active_agreements boolean;
  v_has_open_deposits boolean;
  v_reasons text[];
BEGIN
  -- NOTE: Executed AFTER PostgreSQL acquires FOR NO KEY UPDATE on the target
  -- public.properties row. Any concurrent child-creation transaction holding
  -- Tier 1 FOR SHARE on this property finishes and commits before this
  -- VOLATILE trigger takes its fresh READ COMMITTED snapshot for EXISTS checks.
  v_has_active_stays := EXISTS (
    SELECT 1
    FROM public.tenant_stays AS ts
    WHERE ts.property_id = OLD.id
      AND ts.status = 'active'
  );

  v_has_active_agreements := EXISTS (
    SELECT 1
    FROM public.rent_agreements AS ra
    WHERE ra.property_id = OLD.id
      AND ra.status = 'active'
  );

  v_has_open_deposits := EXISTS (
    SELECT 1
    FROM public.security_deposits AS sd
    WHERE sd.property_id = OLD.id
      AND sd.status = 'open'
  );

  IF v_has_active_stays OR v_has_active_agreements OR v_has_open_deposits THEN
    v_reasons := ARRAY[]::text[];

    IF v_has_active_stays THEN
      v_reasons := pg_catalog.array_append(v_reasons, 'active tenant stays');
    END IF;

    IF v_has_active_agreements THEN
      v_reasons := pg_catalog.array_append(v_reasons, 'active rent agreements');
    END IF;

    IF v_has_open_deposits THEN
      v_reasons := pg_catalog.array_append(v_reasons, 'open security deposits');
    END IF;

    RAISE EXCEPTION 'Cannot archive property while % exist',
      pg_catalog.array_to_string(v_reasons, ', ')
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_archival() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_archival() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_property_archival_trg ON public.properties;
CREATE TRIGGER guard_property_archival_trg
  BEFORE UPDATE OF status ON public.properties
  FOR EACH ROW
  WHEN (OLD.status = 'active' AND NEW.status = 'archived')
  EXECUTE FUNCTION app_private.guard_property_archival();

-- ----------------------------------------------------------------------------
-- 2. Harden public.create_rent_agreement() with Tier 1 Property FOR SHARE Lock
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_rent_agreement(
  p_property_id uuid,
  p_stay_id uuid,
  p_billing_cycle text,
  p_start_date date,
  p_rent_amount_paise bigint,
  p_due_day integer DEFAULT 1,
  p_end_date date DEFAULT NULL,
  p_agreement_number text DEFAULT NULL,
  p_activate boolean DEFAULT true,
  p_notes text DEFAULT NULL,
  p_term_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_tenant_id uuid;
  v_stay_status text;
  v_agreement_id uuid;
  v_target_status text;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_stay_id IS NULL THEN
    RAISE EXCEPTION 'property_id and stay_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock-free anti-probing authorization check before acquiring row locks.
  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may create rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 8 -> Tier 9:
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
    RAISE EXCEPTION 'Only the owner of an active property may create rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 7: Lock target stay FOR SHARE before inserting agreement/term rows.
  SELECT ts.tenant_id, ts.status
  INTO v_tenant_id, v_stay_status
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id
    AND ts.property_id = p_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target tenant stay does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  INSERT INTO public.rent_agreements (
    property_id,
    tenant_id,
    stay_id,
    agreement_number,
    billing_cycle,
    start_date,
    end_date,
    due_day,
    status,
    notes,
    created_by,
    updated_by
  )
  VALUES (
    p_property_id,
    v_tenant_id,
    p_stay_id,
    p_agreement_number,
    p_billing_cycle,
    p_start_date,
    p_end_date,
    p_due_day,
    'draft',
    p_notes,
    v_caller_id,
    v_caller_id
  )
  RETURNING id INTO v_agreement_id;

  INSERT INTO public.rent_agreement_terms (
    property_id,
    agreement_id,
    effective_from,
    rent_amount_paise,
    notes,
    created_by
  )
  VALUES (
    p_property_id,
    v_agreement_id,
    p_start_date,
    p_rent_amount_paise,
    p_term_notes,
    v_caller_id
  );

  IF p_activate THEN
    v_target_status := CASE
      WHEN v_stay_status IN ('vacated', 'transferred') THEN 'ended'
      ELSE 'active'
    END;

    UPDATE public.rent_agreements
    SET status = v_target_status
    WHERE id = v_agreement_id;
  END IF;

  RETURN v_agreement_id;
END;
$$;

ALTER FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) TO authenticated;
