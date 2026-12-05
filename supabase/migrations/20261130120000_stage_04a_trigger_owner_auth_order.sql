-- ============================================================================
-- BinRo PG — Stage 04A: Trigger Owner Authorization Ordering Fix
-- ============================================================================
-- Applies after: 20261130100000_stage_04_rent_agreements_and_calculations.sql
--
-- Purpose:
--   In PostgreSQL, BEFORE INSERT OR UPDATE row triggers execute BEFORE RLS
--   WITH CHECK policies. Consequently, unauthorized callers (e.g., Wardens)
--   attempting direct INSERTs into public.rent_agreements or
--   public.rent_agreement_terms previously hit trigger parent lookups or
--   business invariant checks (23503 / 23514) instead of 42501
--   (insufficient_privilege).
--
--   This additive migration updates app_private.guard_rent_agreement_write()
--   and app_private.guard_rent_agreement_term_write() as SECURITY INVOKER
--   functions to enforce active property owner authorization BEFORE any
--   parent-table FOR SHARE probing or business validation, while preserving:
--     - app_private.sync_rent_agreement_on_stay_close() (SECURITY DEFINER,
--       OWNER TO postgres, stay_close_sync_in_progress = 'on')
--     - privileged postgres fixture/maintenance writes (current_user = 'postgres')
--     - composite FK 23503 checks for legitimate owners mixing properties
--     - all Stage 04 validation rules, immutability, and search_path hardening
-- ============================================================================

CREATE OR REPLACE FUNCTION app_private.guard_rent_agreement_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_stay_check_in date;
  v_stay_check_out date;
  v_stay_status text;
  v_has_initial_term boolean;
  v_has_orphaned_term boolean;
  v_overlap_exists boolean;
  v_is_stay_close_sync boolean;
  v_actor_id uuid;
BEGIN
  v_is_stay_close_sync := (
    TG_OP = 'UPDATE'
    AND current_user = 'postgres'
    AND COALESCE(pg_catalog.current_setting('app_private.stay_close_sync_in_progress', true), 'off') = 'on'
  );

  -- Enforce active property owner authorization before any parent-table lock,
  -- sibling overlap check, or business invariant check (anti-probing 42501).
  IF NOT v_is_stay_close_sync AND current_user <> 'postgres' THEN
    IF (TG_OP = 'UPDATE' AND NOT app_private.is_active_property_owner(OLD.property_id))
       OR NOT app_private.is_active_property_owner(NEW.property_id) THEN
      RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- Auto-assign deterministic readable agreement_number when omitted on INSERT.
  IF TG_OP = 'INSERT' THEN
    IF NEW.agreement_number IS NULL OR pg_catalog.btrim(NEW.agreement_number) = '' THEN
      NEW.agreement_number := 'AGR-' || pg_catalog.upper(pg_catalog.substr(NEW.id::text, 1, 8));
    ELSE
      NEW.agreement_number := pg_catalog.btrim(NEW.agreement_number);
    END IF;
  ELSIF NEW.agreement_number IS NOT NULL THEN
    NEW.agreement_number := pg_catalog.btrim(NEW.agreement_number);
  END IF;

  -- Tier 7 lock: acquire FOR SHARE on parent stay before checking sibling Tier 8 rows.
  SELECT ts.check_in_date, ts.check_out_date, ts.status
  INTO v_stay_check_in, v_stay_check_out, v_stay_status
  FROM public.tenant_stays AS ts
  WHERE ts.id = NEW.stay_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced tenant stay is not accessible'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'New rent agreements must be created in draft status'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('ended', 'cancelled') THEN
      RAISE EXCEPTION 'Closed rent agreements are immutable and cannot be modified'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.property_id IS DISTINCT FROM NEW.property_id
       OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
       OR OLD.stay_id IS DISTINCT FROM NEW.stay_id
       OR OLD.created_by IS DISTINCT FROM NEW.created_by
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Agreement identity, property, tenant, stay, and creator are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'active' THEN
      IF NEW.billing_cycle IS DISTINCT FROM OLD.billing_cycle
         OR NEW.start_date IS DISTINCT FROM OLD.start_date
         OR NEW.due_day IS DISTINCT FROM OLD.due_day
         OR NEW.agreement_number IS DISTINCT FROM OLD.agreement_number THEN
        RAISE EXCEPTION 'Active rent agreements cannot alter agreement_number, billing_cycle, start_date, or due_day'
          USING ERRCODE = 'check_violation';
      END IF;

      IF NEW.status NOT IN ('active', 'ended') THEN
        RAISE EXCEPTION 'Active rent agreements may only remain active or transition to ended'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF OLD.status = 'draft' THEN
      IF NEW.status NOT IN ('draft', 'active', 'ended', 'cancelled') THEN
        RAISE EXCEPTION 'Unsupported draft rent agreement transition'
          USING ERRCODE = 'check_violation';
      END IF;

      IF NEW.start_date IS DISTINCT FROM OLD.start_date THEN
        SELECT EXISTS (
          SELECT 1
          FROM public.rent_agreement_terms AS rt
          WHERE rt.agreement_id = NEW.id
            AND rt.effective_from < NEW.start_date
        )
        INTO v_has_orphaned_term;

        IF v_has_orphaned_term THEN
          RAISE EXCEPTION 'Cannot move draft start_date after an existing rent term effective_from'
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    END IF;

    IF NOT v_is_stay_close_sync THEN
      v_actor_id := (SELECT auth.uid());
      IF v_actor_id IS NOT NULL THEN
        NEW.updated_by := v_actor_id;
      END IF;
    END IF;
  END IF;

  -- Stay date alignment invariants (start inclusive, end/checkout exclusive).
  IF NEW.start_date < v_stay_check_in THEN
    RAISE EXCEPTION 'Agreement start_date cannot precede tenant stay check_in_date'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_stay_check_out IS NOT NULL THEN
    IF NEW.start_date > v_stay_check_out THEN
      RAISE EXCEPTION 'Agreement start_date cannot exceed closed stay check_out_date'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.end_date IS NOT NULL AND NEW.end_date > v_stay_check_out THEN
      RAISE EXCEPTION 'Agreement end_date cannot exceed closed stay check_out_date'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Status-specific stay & term requirements.
  IF NEW.status = 'active' THEN
    IF v_stay_status <> 'active' THEN
      RAISE EXCEPTION 'Active rent agreements require an active tenant stay'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.status = 'ended' AND TG_OP = 'UPDATE' AND OLD.status = 'draft' THEN
    IF v_stay_status = 'active' THEN
      RAISE EXCEPTION 'Draft agreement on an active stay must be activated before ending'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.status IN ('active', 'ended') THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.rent_agreement_terms AS rt
      WHERE rt.agreement_id = NEW.id
        AND rt.effective_from = NEW.start_date
    )
    INTO v_has_initial_term;

    IF NOT v_has_initial_term THEN
      RAISE EXCEPTION 'Rent agreement requires an initial rent term with effective_from equal to start_date'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Prevent overlapping non-cancelled agreements on the same stay.
  IF NEW.status <> 'cancelled' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.rent_agreements AS ra
      WHERE ra.stay_id = NEW.stay_id
        AND ra.id <> NEW.id
        AND ra.status <> 'cancelled'
        AND (
          -- Positive-length half-open interval overlap [start_date, COALESCE(end_date, infinity))
          (
            ra.start_date < COALESCE(ra.end_date, 'infinity'::date)
            AND NEW.start_date < COALESCE(NEW.end_date, 'infinity'::date)
            AND ra.start_date < COALESCE(NEW.end_date, 'infinity'::date)
            AND COALESCE(ra.end_date, 'infinity'::date) > NEW.start_date
          )
          -- Also block two simultaneous open/draft agreements sharing the exact same start_date
          OR (
            ra.status IN ('draft', 'active')
            AND NEW.status IN ('draft', 'active')
          )
        )
    )
    INTO v_overlap_exists;

    IF v_overlap_exists THEN
      RAISE EXCEPTION 'Overlapping non-cancelled rent agreement already exists for this stay'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_rent_agreement_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_rent_agreement_write() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.guard_rent_agreement_term_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_ag_status text;
  v_ag_start_date date;
  v_ag_end_date date;
BEGIN
  -- Enforce active property owner authorization before locking parent agreement
  -- (FOR SHARE) or raising 23503/23514 (anti-probing 42501).
  IF current_user <> 'postgres' THEN
    IF (TG_OP = 'UPDATE' AND NOT app_private.is_active_property_owner(OLD.property_id))
       OR NOT app_private.is_active_property_owner(NEW.property_id) THEN
      RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  SELECT ra.status, ra.start_date, ra.end_date
  INTO v_ag_status, v_ag_start_date, v_ag_end_date
  FROM public.rent_agreements AS ra
  WHERE ra.id = NEW.agreement_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced rent agreement is not accessible'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF v_ag_status <> 'draft' THEN
      RAISE EXCEPTION 'Rent terms cannot be modified once an agreement is active, ended, or cancelled; insert a new versioned term instead'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.property_id IS DISTINCT FROM NEW.property_id
       OR OLD.agreement_id IS DISTINCT FROM NEW.agreement_id
       OR OLD.created_by IS DISTINCT FROM NEW.created_by
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Rent term identity, property, agreement, and creator are immutable'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_ag_status IN ('ended', 'cancelled') THEN
      RAISE EXCEPTION 'Cannot add rent terms to an ended or cancelled rent agreement'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.effective_from < v_ag_start_date THEN
    RAISE EXCEPTION 'Rent term effective_from cannot precede agreement start_date'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ag_end_date IS NOT NULL AND NEW.effective_from > v_ag_end_date THEN
    RAISE EXCEPTION 'Rent term effective_from cannot exceed agreement end_date'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_rent_agreement_term_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_rent_agreement_term_write() FROM PUBLIC, anon, authenticated;
