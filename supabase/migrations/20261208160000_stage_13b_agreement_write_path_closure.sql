-- ============================================================================
-- BinRo PG — Stage 13B: Agreement Write-Path Security & Concurrency Closure
-- ============================================================================
-- Applies after: 20261208140000_stage_13a_activate_rent_agreement_rpc.sql
--
-- Purpose:
--   Close the remaining direct-write bypasses on public.rent_agreements and
--   public.rent_agreement_terms so every permitted agreement and term write
--   enforces:
--     - Explicit caller authentication ((SELECT auth.uid())) & active-property
--       owner authorization (lock-free anti-probing + re-check under Tier 1)
--     - Strict top-down locking:
--         Tier 1 (public.properties FOR SHARE)
--           -> Tier 7 (public.tenant_stays FOR SHARE)
--           -> Tier 8 (public.rent_agreements FOR UPDATE / FOR SHARE)
--           -> Tier 9 (public.rent_agreement_terms FOR UPDATE / INSERT)
--     - Zero Tier 8 -> Tier 7, Tier 9 -> Tier 8, or lower-tier -> Tier 1
--       lock inversions, and zero direct authenticated INSERT/UPDATE bypasses
--       that skip Tier 1 property-archival serialization.
--
-- Architecture:
--   1. Convert public.create_rent_agreement() and public.activate_rent_agreement()
--      from SECURITY INVOKER to SECURITY DEFINER (OWNER TO postgres,
--      SET search_path = ''), scoping transaction-local GUC
--      app_private.agreement_write_rpc_in_progress = 'on' around writes.
--   2. Add 5 SECURITY DEFINER (OWNER TO postgres, SET search_path = '') RPCs
--      for the remaining owner agreement and term operations:
--        - public.update_draft_rent_agreement(...)
--        - public.cancel_draft_rent_agreement(...)
--        - public.end_rent_agreement(...)
--        - public.add_rent_agreement_term(...)
--        - public.update_draft_rent_agreement_term(...)
--   3. Update app_private.guard_rent_agreement_write() and
--      app_private.guard_rent_agreement_term_write() (kept SECURITY INVOKER)
--      to reject direct client writes unless invoked from postgres with the
--      authorized stay-close sync or agreement write RPC context.
--   4. Revoke authenticated INSERT and UPDATE privileges on
--      public.rent_agreements and public.rent_agreement_terms (retaining
--      SELECT for owner + active warden) and drop the obsolete client
--      INSERT/UPDATE RLS policies so direct PostgREST/SQL DML fails cleanly
--      at privilege check before ModifyTable acquires any Tier 8/9 row lock.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Trigger Guards: Close Direct Client Writes (Keep Security Mode INVOKER)
-- ----------------------------------------------------------------------------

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
  v_is_agreement_rpc boolean;
  v_actor_id uuid;
BEGIN
  v_is_stay_close_sync := (
    TG_OP = 'UPDATE'
    AND current_user = 'postgres'
    AND COALESCE(pg_catalog.current_setting('app_private.stay_close_sync_in_progress', true), 'off') = 'on'
  );

  v_is_agreement_rpc := (
    current_user = 'postgres'
    AND COALESCE(pg_catalog.current_setting('app_private.agreement_write_rpc_in_progress', true), 'off') = 'on'
  );

  -- Block direct authenticated/non-privileged writes so callers cannot bypass
  -- Tier 1 -> Tier 7 -> Tier 8 lock ordering or archival serialization.
  IF NOT v_is_stay_close_sync AND NOT v_is_agreement_rpc AND current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct writes to public.rent_agreements are not permitted; use rent agreement RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Preserve active property owner authorization when invoked outside stay-close sync.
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

  -- Tier 7 lock: acquire FOR SHARE on parent stay (already locked by RPC/sync).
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
          (
            ra.start_date < COALESCE(ra.end_date, 'infinity'::date)
            AND NEW.start_date < COALESCE(NEW.end_date, 'infinity'::date)
            AND ra.start_date < COALESCE(NEW.end_date, 'infinity'::date)
            AND COALESCE(ra.end_date, 'infinity'::date) > NEW.start_date
          )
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
  v_is_agreement_rpc boolean;
BEGIN
  v_is_agreement_rpc := (
    current_user = 'postgres'
    AND COALESCE(pg_catalog.current_setting('app_private.agreement_write_rpc_in_progress', true), 'off') = 'on'
  );

  -- Block direct authenticated/non-privileged writes so callers cannot bypass
  -- Tier 1 -> Tier 7 -> Tier 8 -> Tier 9 lock ordering or parent validation.
  IF NOT v_is_agreement_rpc AND current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct writes to public.rent_agreement_terms are not permitted; use rent agreement RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF current_user <> 'postgres' THEN
    IF (TG_OP = 'UPDATE' AND NOT app_private.is_active_property_owner(OLD.property_id))
       OR NOT app_private.is_active_property_owner(NEW.property_id) THEN
      RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- Tier 8 lock scoped strictly by both agreement_id and property_id.
  SELECT ra.status, ra.start_date, ra.end_date
  INTO v_ag_status, v_ag_start_date, v_ag_end_date
  FROM public.rent_agreements AS ra
  WHERE ra.id = NEW.agreement_id
    AND ra.property_id = NEW.property_id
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

-- ----------------------------------------------------------------------------
-- 2. Harden Existing Agreement RPCs as SECURITY DEFINER (OWNER TO postgres)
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
VOLATILE
SECURITY DEFINER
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
  -- Acquire FOR SHARE on public.properties and re-verify active ownership.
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

  BEGIN
    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);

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
      SET
        status = v_target_status,
        updated_by = v_caller_id
      WHERE id = v_agreement_id;
    END IF;

    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
      RAISE;
  END;

  RETURN v_agreement_id;
END;
$$;

ALTER FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.activate_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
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
  -- Acquire FOR SHARE on public.properties and re-verify active ownership.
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

  -- Lock-free discovery of immutable stay_id link before acquiring Tier 8.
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

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'draft' THEN
    RETURN;
  END IF;

  IF v_stay_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Active rent agreements require an active tenant stay'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);

    UPDATE public.rent_agreements AS ra
    SET
      status = 'active',
      updated_by = v_caller_id
    WHERE ra.id = v_agreement.id
      AND ra.property_id = p_property_id
      AND ra.status = 'draft'
    RETURNING ra.*
    INTO v_updated;

    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
      RAISE;
  END;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

ALTER FUNCTION public.activate_rent_agreement(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.activate_rent_agreement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_rent_agreement(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. New Lock-Ordered RPCs for Remaining Agreement & Term Mutations
-- ----------------------------------------------------------------------------

-- 3a. Draft Agreement Header Editing (Tier 1 -> Tier 7 -> Tier 8)
CREATE OR REPLACE FUNCTION public.update_draft_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid,
  p_billing_cycle text DEFAULT NULL,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_clear_end_date boolean DEFAULT false,
  p_due_day integer DEFAULT NULL,
  p_agreement_number text DEFAULT NULL,
  p_clear_agreement_number boolean DEFAULT false,
  p_notes text DEFAULT NULL,
  p_clear_notes boolean DEFAULT false
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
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

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE and re-verify active owner.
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

  -- Lock-free stay discovery before acquiring Tier 7 / Tier 8 locks.
  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE.
  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = p_property_id
  FOR SHARE;

  -- Tier 8: Lock target agreement FOR UPDATE.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'draft' THEN
    RETURN;
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);

    UPDATE public.rent_agreements AS ra
    SET
      billing_cycle = COALESCE(p_billing_cycle, ra.billing_cycle),
      start_date = COALESCE(p_start_date, ra.start_date),
      end_date = CASE
        WHEN p_end_date IS NOT NULL THEN p_end_date
        WHEN COALESCE(p_clear_end_date, false) THEN NULL
        ELSE ra.end_date
      END,
      due_day = COALESCE(p_due_day, ra.due_day),
      agreement_number = CASE
        WHEN p_agreement_number IS NOT NULL THEN p_agreement_number
        WHEN COALESCE(p_clear_agreement_number, false) THEN NULL
        ELSE ra.agreement_number
      END,
      notes = CASE
        WHEN p_notes IS NOT NULL THEN p_notes
        WHEN COALESCE(p_clear_notes, false) THEN NULL
        ELSE ra.notes
      END,
      updated_by = v_caller_id
    WHERE ra.id = v_agreement.id
      AND ra.property_id = p_property_id
      AND ra.status = 'draft'
    RETURNING ra.*
    INTO v_updated;

    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
      RAISE;
  END;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

ALTER FUNCTION public.update_draft_rent_agreement(uuid, uuid, text, date, date, boolean, integer, text, boolean, text, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_draft_rent_agreement(uuid, uuid, text, date, date, boolean, integer, text, boolean, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_draft_rent_agreement(uuid, uuid, text, date, date, boolean, integer, text, boolean, text, boolean) TO authenticated;

-- 3b. Draft Agreement Cancellation (Tier 1 -> Tier 7 -> Tier 8)
CREATE OR REPLACE FUNCTION public.cancel_draft_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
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

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE and re-verify active owner.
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

  -- Lock-free stay discovery before acquiring Tier 7 / Tier 8 locks.
  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE.
  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = p_property_id
  FOR SHARE;

  -- Tier 8: Lock target agreement FOR UPDATE.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'draft' THEN
    RETURN;
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);

    UPDATE public.rent_agreements AS ra
    SET
      status = 'cancelled',
      updated_by = v_caller_id
    WHERE ra.id = v_agreement.id
      AND ra.property_id = p_property_id
      AND ra.status = 'draft'
    RETURNING ra.*
    INTO v_updated;

    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
      RAISE;
  END;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

ALTER FUNCTION public.cancel_draft_rent_agreement(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cancel_draft_rent_agreement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_draft_rent_agreement(uuid, uuid) TO authenticated;

-- 3c. Active Agreement Ending (Tier 1 -> Tier 7 -> Tier 8)
CREATE OR REPLACE FUNCTION public.end_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid,
  p_end_date date
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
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

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE and re-verify active owner.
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

  -- Lock-free stay discovery before acquiring Tier 7 / Tier 8 locks.
  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE.
  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = p_property_id
  FOR SHARE;

  -- Tier 8: Lock target agreement FOR UPDATE.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'active' THEN
    RETURN;
  END IF;

  IF p_end_date IS NULL THEN
    RAISE EXCEPTION 'Ending active agreement requires non-null end_date'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);

    UPDATE public.rent_agreements AS ra
    SET
      status = 'ended',
      end_date = p_end_date,
      updated_by = v_caller_id
    WHERE ra.id = v_agreement.id
      AND ra.property_id = p_property_id
      AND ra.status = 'active'
    RETURNING ra.*
    INTO v_updated;

    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
      RAISE;
  END;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

ALTER FUNCTION public.end_rent_agreement(uuid, uuid, date) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.end_rent_agreement(uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_rent_agreement(uuid, uuid, date) TO authenticated;

-- 3d. Versioned Rent Term Insertion (Tier 1 -> Tier 7 -> Tier 8 -> Tier 9)
CREATE OR REPLACE FUNCTION public.add_rent_agreement_term(
  p_property_id uuid,
  p_agreement_id uuid,
  p_effective_from date,
  p_rent_amount_paise bigint,
  p_notes text DEFAULT NULL
)
RETURNS SETOF public.rent_agreement_terms
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_agreement public.rent_agreements%ROWTYPE;
  v_inserted public.rent_agreement_terms%ROWTYPE;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL
     OR p_agreement_id IS NULL
     OR p_effective_from IS NULL
     OR p_rent_amount_paise IS NULL THEN
    RAISE EXCEPTION 'property_id, agreement_id, effective_from, and rent_amount_paise are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE and re-verify active owner.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Lock-free stay discovery; reject cross-property / unknown agreement with 23503.
  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target rent agreement does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE.
  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = p_property_id
  FOR SHARE;

  -- Tier 8: Lock parent rent agreement FOR SHARE before Tier 9 term insert.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_agreement.stay_id IS DISTINCT FROM v_stay_id THEN
    RAISE EXCEPTION 'Target rent agreement does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);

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
      v_agreement.id,
      p_effective_from,
      p_rent_amount_paise,
      p_notes,
      v_caller_id
    )
    RETURNING *
    INTO v_inserted;

    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
      RAISE;
  END;

  IF FOUND THEN
    RETURN NEXT v_inserted;
  END IF;

  RETURN;
END;
$$;

ALTER FUNCTION public.add_rent_agreement_term(uuid, uuid, date, bigint, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.add_rent_agreement_term(uuid, uuid, date, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_rent_agreement_term(uuid, uuid, date, bigint, text) TO authenticated;

-- 3e. Draft Rent Term Editing (Tier 1 -> Tier 7 -> Tier 8 -> Tier 9)
CREATE OR REPLACE FUNCTION public.update_draft_rent_agreement_term(
  p_property_id uuid,
  p_agreement_id uuid,
  p_term_id uuid,
  p_effective_from date DEFAULT NULL,
  p_rent_amount_paise bigint DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_clear_notes boolean DEFAULT false
)
RETURNS SETOF public.rent_agreement_terms
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_agreement public.rent_agreements%ROWTYPE;
  v_term public.rent_agreement_terms%ROWTYPE;
  v_updated public.rent_agreement_terms%ROWTYPE;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_agreement_id IS NULL OR p_term_id IS NULL THEN
    RAISE EXCEPTION 'property_id, agreement_id, and term_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE and re-verify active owner.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Lock-free stay discovery before acquiring Tier 7 / Tier 8 / Tier 9 locks.
  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE.
  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = p_property_id
  FOR SHARE;

  -- Tier 8: Lock parent rent agreement FOR SHARE before locking Tier 9 term.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_agreement.stay_id IS DISTINCT FROM v_stay_id THEN
    RETURN;
  END IF;

  -- Tier 9: Lock target rent term FOR UPDATE.
  SELECT rt.*
  INTO v_term
  FROM public.rent_agreement_terms AS rt
  WHERE rt.id = p_term_id
    AND rt.agreement_id = p_agreement_id
    AND rt.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);

    UPDATE public.rent_agreement_terms AS rt
    SET
      effective_from = COALESCE(p_effective_from, rt.effective_from),
      rent_amount_paise = COALESCE(p_rent_amount_paise, rt.rent_amount_paise),
      notes = CASE
        WHEN p_notes IS NOT NULL THEN p_notes
        WHEN COALESCE(p_clear_notes, false) THEN NULL
        ELSE rt.notes
      END
    WHERE rt.id = v_term.id
      AND rt.agreement_id = v_agreement.id
      AND rt.property_id = p_property_id
    RETURNING rt.*
    INTO v_updated;

    PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'off', true);
      RAISE;
  END;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

ALTER FUNCTION public.update_draft_rent_agreement_term(uuid, uuid, uuid, date, bigint, text, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_draft_rent_agreement_term(uuid, uuid, uuid, date, bigint, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_draft_rent_agreement_term(uuid, uuid, uuid, date, bigint, text, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. Revoke Direct Client Table Write Privileges & Obsolete Write Policies
-- ----------------------------------------------------------------------------
-- Executed AFTER converting create_rent_agreement and activate_rent_agreement
-- to SECURITY DEFINER so zero authenticated RPCs depend on direct table grants.

DROP POLICY IF EXISTS rent_agreements_insert_owner ON public.rent_agreements;
DROP POLICY IF EXISTS rent_agreements_update_owner ON public.rent_agreements;
DROP POLICY IF EXISTS rent_agreement_terms_insert_owner ON public.rent_agreement_terms;
DROP POLICY IF EXISTS rent_agreement_terms_update_owner ON public.rent_agreement_terms;

REVOKE ALL ON TABLE public.rent_agreements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.rent_agreements TO authenticated;

REVOKE ALL ON TABLE public.rent_agreement_terms FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.rent_agreement_terms TO authenticated;
