-- ============================================================================
-- BinRo PG — Stage 13D: Close BEFORE DELETE Trigger Boundary on Agreements
-- ============================================================================
-- Applies after: 20261208180000_stage_13c_agreement_role_security_boundary.sql
--
-- Purpose:
--   Close the missing BEFORE DELETE trigger coverage on:
--     - public.rent_agreements (guard_rent_agreement_write_trg)
--     - public.rent_agreement_terms (guard_rent_agreement_term_write_trg)
--   Stage 04 registered both triggers as BEFORE INSERT OR UPDATE only. While
--   non-owner roles lack DELETE table privileges, postgres/superuser (or any
--   table owner) passes ACL checks and could trigger FK errors (23503) or
--   delete rows without hitting the 42501 write-guard boundary.
--
--   This additive migration preserves every Stage 13C security invariant:
--     - Both trigger functions remain SECURITY INVOKER, OWNER TO postgres,
--       with SET search_path = '' and zero EXECUTE grants to PUBLIC/anon/authenticated.
--     - All Stage 13C INSERT/UPDATE role boundaries, column checks, and
--       app_private.current_actor_id() resolution remain unchanged.
--     - Direct or indirect DELETE attempts on either table are rejected before
--       row deletion or FK checks with SQLSTATE 42501.
-- ============================================================================

CREATE OR REPLACE FUNCTION app_private.guard_rent_agreement_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_stay_property_id uuid;
  v_stay_check_in date;
  v_stay_check_out date;
  v_stay_status text;
  v_stay_closed_by uuid;
  v_has_initial_term boolean;
  v_has_orphaned_term boolean;
  v_overlap_exists boolean;
  v_is_stay_close_sync boolean;
  v_is_agreement_rpc boolean;
  v_actor_id uuid;
  v_expected_sync_updated_by uuid;
  v_expected_end_date date;
BEGIN
  v_is_stay_close_sync := (
    TG_OP = 'UPDATE'
    AND current_user = 'binro_stay_close_sync'
  );

  v_is_agreement_rpc := (
    TG_OP IN ('INSERT', 'UPDATE')
    AND current_user = 'binro_agreement_writer'
  );

  -- Strict role-identity and operation boundary: reject all DELETE attempts and
  -- all writes from any other role (including table owner, unrelated owner
  -- SECURITY DEFINER functions, authenticated, and anon).
  IF NOT v_is_stay_close_sync AND NOT v_is_agreement_rpc THEN
    RAISE EXCEPTION 'Direct writes to public.rent_agreements are not permitted; use rent agreement RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Active property owner verification for agreement RPC writes.
  IF v_is_agreement_rpc THEN
    v_actor_id := (SELECT app_private.current_actor_id());
    IF v_actor_id IS NULL THEN
      RAISE EXCEPTION 'Authentication required to manage rent agreements'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF (TG_OP = 'UPDATE' AND NOT app_private.is_active_property_owner(OLD.property_id))
       OR NOT app_private.is_active_property_owner(NEW.property_id) THEN
      RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF TG_OP = 'INSERT' THEN
      IF NEW.created_by IS DISTINCT FROM v_actor_id OR NEW.updated_by IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'Agreement creator and updater must match authenticated caller'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.updated_by := v_actor_id;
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

  -- Tier 7 lock: acquire FOR SHARE on parent stay via owner-owned helper (already locked by RPC/sync).
  SELECT
    ls.property_id,
    ls.check_in_date,
    ls.check_out_date,
    ls.status,
    ls.closed_by
  INTO
    v_stay_property_id,
    v_stay_check_in,
    v_stay_check_out,
    v_stay_status,
    v_stay_closed_by
  FROM app_private.lock_stay_for_share_for_agreement(NEW.stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM NEW.property_id THEN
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

    -- F-02 closure: constrain stay-close sync strictly to the two permitted
    -- stay-closing transitions, validate updated_by against closing actor,
    -- and freeze all unrelated agreement fields.
    IF v_is_stay_close_sync THEN
      IF v_stay_status NOT IN ('vacated', 'transferred') OR v_stay_check_out IS NULL THEN
        RAISE EXCEPTION 'Stay-close synchronization requires a closed parent stay with non-null check_out_date'
          USING ERRCODE = 'check_violation';
      END IF;

      IF NEW.agreement_number IS DISTINCT FROM OLD.agreement_number
         OR NEW.billing_cycle IS DISTINCT FROM OLD.billing_cycle
         OR NEW.start_date IS DISTINCT FROM OLD.start_date
         OR NEW.due_day IS DISTINCT FROM OLD.due_day
         OR NEW.notes IS DISTINCT FROM OLD.notes THEN
        RAISE EXCEPTION 'Stay-close synchronization cannot modify agreement_number, billing_cycle, start_date, due_day, or notes'
          USING ERRCODE = 'check_violation';
      END IF;

      v_expected_sync_updated_by := COALESCE(v_stay_closed_by, (SELECT app_private.current_actor_id()), OLD.updated_by);
      IF NEW.updated_by IS DISTINCT FROM v_expected_sync_updated_by THEN
        RAISE EXCEPTION 'Stay-close synchronization updated_by must match closing actor'
          USING ERRCODE = 'insufficient_privilege';
      END IF;

      IF OLD.status = 'active' THEN
        v_expected_end_date := LEAST(COALESCE(OLD.end_date, v_stay_check_out), v_stay_check_out);
        IF NEW.status IS DISTINCT FROM 'ended'
           OR NEW.end_date IS DISTINCT FROM v_expected_end_date THEN
          RAISE EXCEPTION 'Stay-close synchronization may only transition active agreements to ended at stay check_out_date'
            USING ERRCODE = 'check_violation';
        END IF;
      ELSIF OLD.status = 'draft' THEN
        IF NEW.status IS DISTINCT FROM 'cancelled'
           OR NEW.end_date IS DISTINCT FROM OLD.end_date THEN
          RAISE EXCEPTION 'Stay-close synchronization may only transition draft agreements to cancelled without altering end_date'
            USING ERRCODE = 'check_violation';
        END IF;
      ELSE
        RAISE EXCEPTION 'Unsupported stay-close agreement state transition'
          USING ERRCODE = 'check_violation';
      END IF;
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

    -- Preserve historical planned end_date unchanged when cancelling a draft
    -- agreement whose stay closed early, while enforcing check_out_date bounds
    -- on all non-cancelled states (draft, active, ended).
    IF NEW.status <> 'cancelled'
       AND NEW.end_date IS NOT NULL
       AND NEW.end_date > v_stay_check_out THEN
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

DROP TRIGGER IF EXISTS guard_rent_agreement_write_trg ON public.rent_agreements;
CREATE TRIGGER guard_rent_agreement_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.rent_agreements
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_rent_agreement_write();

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
  v_actor_id uuid;
BEGIN
  -- Strict role-identity and operation boundary: only binro_agreement_writer may INSERT/UPDATE terms; DELETE is always rejected.
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'binro_agreement_writer' THEN
    RAISE EXCEPTION 'Direct writes to public.rent_agreement_terms are not permitted; use rent agreement RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_actor_id := (SELECT app_private.current_actor_id());
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF (TG_OP = 'UPDATE' AND NOT app_private.is_active_property_owner(OLD.property_id))
     OR NOT app_private.is_active_property_owner(NEW.property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' AND NEW.created_by IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Rent term creator must match authenticated caller'
      USING ERRCODE = 'insufficient_privilege';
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

DROP TRIGGER IF EXISTS guard_rent_agreement_term_write_trg ON public.rent_agreement_terms;
CREATE TRIGGER guard_rent_agreement_term_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.rent_agreement_terms
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_rent_agreement_term_write();

-- ----------------------------------------------------------------------------
-- Fail-Fast Verification Checks
-- ----------------------------------------------------------------------------

DO $stage_13d_verify$
DECLARE
  v_guard_ok boolean;
  v_trigger_ok boolean;
BEGIN
  SELECT (count(*)::int = 2)
  INTO v_guard_ok
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'app_private'
    AND p.proname IN ('guard_rent_agreement_write', 'guard_rent_agreement_term_write')
    AND p.prosecdef = false
    AND p.proowner::regrole::text = 'postgres'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p.proconfig) AS cfg
      WHERE cfg IN ('search_path=""', 'search_path=')
    )
    AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND NOT (p.prosrc ~* 'agreement_write_rpc_in_progress|stay_close_sync_in_progress')
    AND NOT (p.prosrc ~* '''postgres''')
    AND NOT (p.prosrc ~* 'FROM\s+public\.tenant_stays')
    AND NOT (p.prosrc ~* 'auth\.uid\(')
    AND (p.prosrc ~* 'app_private\.current_actor_id\(\)');

  IF NOT COALESCE(v_guard_ok, false) THEN
    RAISE EXCEPTION 'Stage 13D verification failed: guard function security invariant check failed';
  END IF;

  SELECT (count(*)::int = 2)
  INTO v_trigger_ok
  FROM pg_catalog.pg_trigger AS t
  JOIN pg_catalog.pg_class AS c ON c.oid = t.tgrelid
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND NOT t.tgisinternal
    AND t.tgenabled = 'O'
    AND (t.tgtype & 1) = 1   -- FOR EACH ROW
    AND (t.tgtype & 2) = 2   -- BEFORE
    AND (t.tgtype & 4) = 4   -- INSERT
    AND (t.tgtype & 8) = 8   -- DELETE
    AND (t.tgtype & 16) = 16 -- UPDATE
    AND (
      (c.relname = 'rent_agreements' AND t.tgname = 'guard_rent_agreement_write_trg')
      OR (c.relname = 'rent_agreement_terms' AND t.tgname = 'guard_rent_agreement_term_write_trg')
    );

  IF NOT COALESCE(v_trigger_ok, false) THEN
    RAISE EXCEPTION 'Stage 13D verification failed: BEFORE INSERT OR UPDATE OR DELETE triggers not active on both tables';
  END IF;
END
$stage_13d_verify$;
