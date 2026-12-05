-- ============================================================================
-- BinRo PG — Stage 04: Rent Agreements & Deterministic Rent Calculation Engine
-- ============================================================================
-- Applies after: 20261130080000_stage_03a_occupied_reassignment_guards.sql
--
-- Scope:
--   A. Active owner helper (app_private.is_active_property_owner) and pure
--      Gregorian calendar / ROUND_HALF_UP paise math helpers
--   B. Rent agreements (public.rent_agreements) bound strictly to a single
--      public.tenant_stays row via composite FK (stay_id, tenant_id, property_id)
--   C. Immutable versioned rent terms (public.rent_agreement_terms) supporting
--      mid-period effective-date changes without overlap or silent overwrites
--   D. Persisted billing period snapshots (public.rent_billing_periods) with
--      per-slice calculation breakdown for reproducible auditability
--   E. Additive stay-close synchronization trigger on public.tenant_stays
--      (checkout / transfer automatically ends active agreement at check_out_date)
--   F. Authoritative deterministic SQL calculation functions and owner RPCs
--   G. Least-privilege grants & RLS:
--        - Owner: full active-property agreement/term/period management
--        - Active Warden: SELECT-only on agreements, terms, and billing periods
--        - Zero DELETE, zero anon access, zero cross-property access
--
-- Deliberately excluded from Stage 04:
--   - Payments, payment allocations, deposits, refunds, reminders, or GST
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Private Access & Exact Arithmetic Helpers (app_private)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.is_active_property_owner(p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties AS p
    WHERE p.id = p_property_id
      AND p.owner_user_id = (SELECT auth.uid())
      AND p.status = 'active'
  );
$$;

ALTER FUNCTION app_private.is_active_property_owner(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.is_active_property_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_active_property_owner(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.days_in_month(p_year integer, p_month integer)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_month_start date;
  v_next_month_start date;
BEGIN
  IF p_year IS NULL OR p_month IS NULL OR p_month < 1 OR p_month > 12 THEN
    RAISE EXCEPTION 'Invalid year or month for calendar calculation'
      USING ERRCODE = 'check_violation';
  END IF;

  v_month_start := pg_catalog.make_date(p_year, p_month, 1);
  v_next_month_start := pg_catalog.make_date(
    CASE WHEN p_month = 12 THEN p_year + 1 ELSE p_year END,
    CASE WHEN p_month = 12 THEN 1 ELSE p_month + 1 END,
    1
  );

  RETURN (v_next_month_start - v_month_start);
END;
$$;

ALTER FUNCTION app_private.days_in_month(integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.days_in_month(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.days_in_month(integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.round_half_up_paise(
  p_numerator bigint,
  p_denominator bigint
)
RETURNS bigint
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_quotient bigint;
  v_remainder bigint;
BEGIN
  IF p_numerator IS NULL OR p_denominator IS NULL OR p_denominator <= 0 OR p_numerator < 0 THEN
    RAISE EXCEPTION 'Invalid rational operands for paise rounding'
      USING ERRCODE = 'check_violation';
  END IF;

  v_quotient := p_numerator / p_denominator;
  v_remainder := p_numerator % p_denominator;

  IF (2 * v_remainder) >= p_denominator THEN
    v_quotient := v_quotient + 1;
  END IF;

  RETURN v_quotient;
END;
$$;

ALTER FUNCTION app_private.round_half_up_paise(bigint, bigint) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.round_half_up_paise(bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.round_half_up_paise(bigint, bigint) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.compute_monthly_due_date(
  p_year integer,
  p_month integer,
  p_due_day integer,
  p_period_start date,
  p_agreement_start date
)
RETURNS date
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_month_start date;
  v_days integer;
BEGIN
  IF p_due_day IS NULL OR p_due_day < 1 OR p_due_day > 31 THEN
    RAISE EXCEPTION 'due_day must be between 1 and 31'
      USING ERRCODE = 'check_violation';
  END IF;

  v_month_start := pg_catalog.make_date(p_year, p_month, 1);

  -- First partial period (mid-month start after the 1st) is due on check-in / agreement start.
  IF p_period_start = p_agreement_start AND p_agreement_start > v_month_start THEN
    RETURN p_agreement_start;
  END IF;

  v_days := app_private.days_in_month(p_year, p_month);
  RETURN pg_catalog.make_date(p_year, p_month, LEAST(p_due_day, v_days));
END;
$$;

ALTER FUNCTION app_private.compute_monthly_due_date(integer, integer, integer, date, date) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.compute_monthly_due_date(integer, integer, integer, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.compute_monthly_due_date(integer, integer, integer, date, date) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Rent Agreements (public.rent_agreements)
-- ----------------------------------------------------------------------------
-- start_date is INCLUSIVE; end_date is EXCLUSIVE (matching stay.check_out_date).

CREATE TABLE public.rent_agreements (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  stay_id uuid NOT NULL,
  agreement_number text,
  billing_cycle text NOT NULL,
  start_date date NOT NULL,
  end_date date,
  due_day integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft',
  notes text,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT rent_agreements_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT rent_agreements_stay_tenant_property_fk
    FOREIGN KEY (stay_id, tenant_id, property_id)
    REFERENCES public.tenant_stays(id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT rent_agreements_number_not_empty_chk
    CHECK (
      agreement_number IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(agreement_number)) > 0
        AND pg_catalog.char_length(agreement_number) <= 40
      )
    ),
  CONSTRAINT rent_agreements_billing_cycle_valid_chk
    CHECK (billing_cycle IN ('monthly', 'daily')),
  CONSTRAINT rent_agreements_dates_order_chk
    CHECK (end_date IS NULL OR end_date >= start_date),
  CONSTRAINT rent_agreements_due_day_range_chk
    CHECK (due_day BETWEEN 1 AND 31),
  CONSTRAINT rent_agreements_status_valid_chk
    CHECK (status IN ('draft', 'active', 'ended', 'cancelled')),
  CONSTRAINT rent_agreements_ended_has_end_date_chk
    CHECK (status <> 'ended' OR end_date IS NOT NULL),
  CONSTRAINT rent_agreements_notes_not_empty_chk
    CHECK (
      notes IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(notes)) > 0
        AND pg_catalog.char_length(notes) <= 1000
      )
    )
);

CREATE UNIQUE INDEX rent_agreements_property_number_uidx
  ON public.rent_agreements (property_id, pg_catalog.lower(pg_catalog.btrim(agreement_number)))
  WHERE agreement_number IS NOT NULL;

CREATE UNIQUE INDEX rent_agreements_one_active_per_stay_uidx
  ON public.rent_agreements (stay_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX rent_agreements_one_active_per_tenant_uidx
  ON public.rent_agreements (tenant_id)
  WHERE status = 'active';

CREATE INDEX rent_agreements_property_status_idx
  ON public.rent_agreements (property_id, status, start_date DESC);

CREATE INDEX rent_agreements_stay_status_idx
  ON public.rent_agreements (stay_id, status);

CREATE INDEX rent_agreements_tenant_status_idx
  ON public.rent_agreements (tenant_id, status);

CREATE INDEX rent_agreements_created_by_idx
  ON public.rent_agreements (created_by);

CREATE INDEX rent_agreements_updated_by_idx
  ON public.rent_agreements (updated_by);

CREATE TRIGGER set_rent_agreements_updated_at
  BEFORE UPDATE ON public.rent_agreements
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.rent_agreements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rent_agreements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.rent_agreements TO authenticated;
-- id, property_id, tenant_id, stay_id, created_by, updated_by, created_at, updated_at
-- are excluded from direct client UPDATE grants; zero DELETE privileges.
GRANT UPDATE (
  agreement_number,
  billing_cycle,
  start_date,
  end_date,
  due_day,
  status,
  notes
) ON TABLE public.rent_agreements TO authenticated;

-- Rule 8: Active wardens may SELECT agreements for assigned properties; only owners mutate.
CREATE POLICY rent_agreements_select_member
  ON public.rent_agreements
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY rent_agreements_insert_owner
  ON public.rent_agreements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND updated_by = (SELECT auth.uid())
    AND app_private.is_active_property_owner(property_id)
  );

CREATE POLICY rent_agreements_update_owner
  ON public.rent_agreements
  FOR UPDATE
  TO authenticated
  USING (app_private.is_active_property_owner(property_id))
  WITH CHECK (app_private.is_active_property_owner(property_id));

-- ----------------------------------------------------------------------------
-- 3. Versioned Rent Terms (public.rent_agreement_terms)
-- ----------------------------------------------------------------------------
-- Each row represents a rent rate in integer paise effective inclusively from
-- effective_from until the day before the next term's effective_from.

CREATE TABLE public.rent_agreement_terms (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  agreement_id uuid NOT NULL,
  effective_from date NOT NULL,
  rent_amount_paise bigint NOT NULL,
  notes text,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT rent_agreement_terms_agreement_property_fk
    FOREIGN KEY (agreement_id, property_id)
    REFERENCES public.rent_agreements(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT rent_agreement_terms_agreement_effective_uq
    UNIQUE (agreement_id, effective_from),
  CONSTRAINT rent_agreement_terms_amount_positive_chk
    CHECK (rent_amount_paise > 0),
  CONSTRAINT rent_agreement_terms_notes_not_empty_chk
    CHECK (
      notes IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(notes)) > 0
        AND pg_catalog.char_length(notes) <= 500
      )
    )
);

CREATE INDEX rent_agreement_terms_agreement_effective_idx
  ON public.rent_agreement_terms (agreement_id, effective_from ASC);

CREATE INDEX rent_agreement_terms_property_idx
  ON public.rent_agreement_terms (property_id, agreement_id);

CREATE INDEX rent_agreement_terms_created_by_idx
  ON public.rent_agreement_terms (created_by);

ALTER TABLE public.rent_agreement_terms ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rent_agreement_terms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.rent_agreement_terms TO authenticated;
-- Draft terms may be corrected prior to activation; post-activation updates are
-- blocked by guard_rent_agreement_term_write_trg. Zero DELETE privileges.
GRANT UPDATE (
  effective_from,
  rent_amount_paise,
  notes
) ON TABLE public.rent_agreement_terms TO authenticated;

CREATE POLICY rent_agreement_terms_select_member
  ON public.rent_agreement_terms
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY rent_agreement_terms_insert_owner
  ON public.rent_agreement_terms
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND app_private.is_active_property_owner(property_id)
  );

CREATE POLICY rent_agreement_terms_update_owner
  ON public.rent_agreement_terms
  FOR UPDATE
  TO authenticated
  USING (app_private.is_active_property_owner(property_id))
  WITH CHECK (app_private.is_active_property_owner(property_id));

-- ----------------------------------------------------------------------------
-- 4. Persisted Billing Period Calculations (public.rent_billing_periods)
-- ----------------------------------------------------------------------------
-- Populated exclusively by public.generate_rent_billing_periods() (SECURITY
-- DEFINER, OWNER TO postgres) so clients cannot fabricate due amounts.

CREATE TABLE public.rent_billing_periods (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  agreement_id uuid NOT NULL,
  stay_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  billing_cycle text NOT NULL,
  period_start date NOT NULL,
  period_end_exclusive date NOT NULL,
  due_date date NOT NULL,
  occupied_days integer NOT NULL,
  denominator_days integer NOT NULL,
  calculated_amount_paise bigint NOT NULL,
  term_slices jsonb NOT NULL,
  status text NOT NULL DEFAULT 'calculated',
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT rent_billing_periods_agreement_property_fk
    FOREIGN KEY (agreement_id, property_id)
    REFERENCES public.rent_agreements(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT rent_billing_periods_stay_tenant_property_fk
    FOREIGN KEY (stay_id, tenant_id, property_id)
    REFERENCES public.tenant_stays(id, tenant_id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT rent_billing_periods_cycle_valid_chk
    CHECK (billing_cycle IN ('monthly', 'daily')),
  CONSTRAINT rent_billing_periods_dates_order_chk
    CHECK (period_end_exclusive > period_start),
  CONSTRAINT rent_billing_periods_days_positive_chk
    CHECK (occupied_days > 0 AND denominator_days > 0),
  CONSTRAINT rent_billing_periods_amount_non_negative_chk
    CHECK (calculated_amount_paise >= 0),
  CONSTRAINT rent_billing_periods_slices_array_chk
    CHECK (pg_catalog.jsonb_typeof(term_slices) = 'array'),
  CONSTRAINT rent_billing_periods_status_valid_chk
    CHECK (status IN ('calculated', 'superseded'))
);

CREATE UNIQUE INDEX rent_billing_periods_active_period_uidx
  ON public.rent_billing_periods (agreement_id, period_start)
  WHERE status = 'calculated';

CREATE INDEX rent_billing_periods_property_due_idx
  ON public.rent_billing_periods (property_id, status, due_date);

CREATE INDEX rent_billing_periods_agreement_idx
  ON public.rent_billing_periods (agreement_id, period_start ASC, created_at DESC);

CREATE INDEX rent_billing_periods_tenant_idx
  ON public.rent_billing_periods (tenant_id, status, period_start DESC);

CREATE INDEX rent_billing_periods_created_by_idx
  ON public.rent_billing_periods (created_by);

ALTER TABLE public.rent_billing_periods ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rent_billing_periods FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.rent_billing_periods TO authenticated;

CREATE POLICY rent_billing_periods_select_member
  ON public.rent_billing_periods
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

-- ----------------------------------------------------------------------------
-- 5. Agreement, Term & Stay-Close Synchronization Triggers
-- ----------------------------------------------------------------------------

-- 5a. Enforce rent_agreements lifecycle, stay bounds, non-overlap & immutability.
-- Lock order: Tier 7 (tenant_stays FOR SHARE) -> Tier 8 (rent_agreements).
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

DROP TRIGGER IF EXISTS guard_rent_agreement_write_trg ON public.rent_agreements;
CREATE TRIGGER guard_rent_agreement_write_trg
  BEFORE INSERT OR UPDATE ON public.rent_agreements
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_rent_agreement_write();

-- 5b. Enforce versioned rent term bounds and post-activation immutability.
-- Lock order: Tier 8 (rent_agreements FOR SHARE) -> Tier 9 (rent_agreement_terms).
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

DROP TRIGGER IF EXISTS guard_rent_agreement_term_write_trg ON public.rent_agreement_terms;
CREATE TRIGGER guard_rent_agreement_term_write_trg
  BEFORE INSERT OR UPDATE ON public.rent_agreement_terms
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_rent_agreement_term_write();

-- 5c. Additive Stage 03 checkout/transfer integration trigger on public.tenant_stays.
-- SECURITY DEFINER (OWNER TO postgres) so warden checkouts and transfer_tenant_bed()
-- cleanly close active agreements without granting wardens rent_agreements UPDATE rights.
-- Lock order: Tier 7 (already FOR UPDATE on tenant_stays) -> Tier 8 (rent_agreements FOR UPDATE).
CREATE OR REPLACE FUNCTION app_private.sync_rent_agreement_on_stay_close()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invalid_start_exists boolean;
  v_actor_id uuid;
BEGIN
  IF NEW.check_out_date IS NULL THEN
    RAISE EXCEPTION 'Closed stay requires non-null check_out_date'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.rent_agreements AS ra
    WHERE ra.stay_id = NEW.id
      AND ra.status IN ('draft', 'active')
      AND ra.start_date > NEW.check_out_date
  )
  INTO v_invalid_start_exists;

  IF v_invalid_start_exists THEN
    RAISE EXCEPTION 'Cannot close or transfer stay before an attached rent agreement start_date'
      USING ERRCODE = 'check_violation';
  END IF;

  v_actor_id := COALESCE(NEW.closed_by, (SELECT auth.uid()));

  BEGIN
    PERFORM pg_catalog.set_config('app_private.stay_close_sync_in_progress', 'on', true);

    UPDATE public.rent_agreements
    SET
      status = 'ended',
      end_date = LEAST(COALESCE(end_date, NEW.check_out_date), NEW.check_out_date),
      updated_by = COALESCE(v_actor_id, updated_by)
    WHERE stay_id = NEW.id
      AND status = 'active';

    UPDATE public.rent_agreements
    SET
      status = 'cancelled',
      updated_by = COALESCE(v_actor_id, updated_by)
    WHERE stay_id = NEW.id
      AND status = 'draft';

    PERFORM pg_catalog.set_config('app_private.stay_close_sync_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.stay_close_sync_in_progress', 'off', true);
      RAISE;
  END;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.sync_rent_agreement_on_stay_close() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.sync_rent_agreement_on_stay_close() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_rent_agreement_on_stay_close_trg ON public.tenant_stays;
CREATE TRIGGER sync_rent_agreement_on_stay_close_trg
  AFTER UPDATE OF status ON public.tenant_stays
  FOR EACH ROW
  WHEN (OLD.status = 'active' AND NEW.status IN ('vacated', 'transferred'))
  EXECUTE FUNCTION app_private.sync_rent_agreement_on_stay_close();

-- ----------------------------------------------------------------------------
-- 6. Deterministic Rent Calculation Functions (Authoritative SQL Engine)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.calculate_rent_period_preview(
  p_billing_cycle text,
  p_agreement_start date,
  p_agreement_end_exclusive date,
  p_due_day integer,
  p_period_start date,
  p_period_end_exclusive date,
  p_terms jsonb
)
RETURNS TABLE (
  occupied_days integer,
  denominator_days integer,
  due_date date,
  calculated_amount_paise bigint,
  term_slices jsonb
)
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_month_start date;
  v_next_month_start date;
  v_eff_start date;
  v_eff_end date;
  v_occ_days integer;
  v_den_days integer;
  v_due_date date;

  v_idx integer;
  v_len integer;
  v_prev_eff date;
  v_cur_eff date;
  v_cur_amt bigint;

  v_sorted_ids text[];
  v_sorted_effs date[];
  v_sorted_amts bigint[];

  v_slice_start date;
  v_slice_end date;
  v_next_eff date;
  v_slice_days integer;
  v_slice_num bigint;
  v_total_num bigint := 0;
  v_slices jsonb := '[]'::jsonb;
BEGIN
  IF p_billing_cycle IS NULL OR p_billing_cycle NOT IN ('monthly', 'daily') THEN
    RAISE EXCEPTION 'billing_cycle must be monthly or daily'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_agreement_start IS NULL OR p_period_start IS NULL OR p_period_end_exclusive IS NULL THEN
    RAISE EXCEPTION 'Agreement start and billing period boundaries are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_agreement_end_exclusive IS NOT NULL AND p_agreement_end_exclusive < p_agreement_start THEN
    RAISE EXCEPTION 'agreement_end_exclusive cannot precede agreement_start'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_period_end_exclusive < p_period_start THEN
    RAISE EXCEPTION 'period_end_exclusive cannot precede period_start'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_due_day IS NULL OR p_due_day < 1 OR p_due_day > 31 THEN
    RAISE EXCEPTION 'due_day must be between 1 and 31'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_terms IS NULL
     OR pg_catalog.jsonb_typeof(p_terms) <> 'array'
     OR pg_catalog.jsonb_array_length(p_terms) = 0 THEN
    RAISE EXCEPTION 'At least one rent term is required for calculation'
      USING ERRCODE = 'check_violation';
  END IF;

  v_len := pg_catalog.jsonb_array_length(p_terms);

  -- Validate and sort terms deterministically by effective_from ASC.
  SELECT
    pg_catalog.array_agg(t.term_id ORDER BY t.eff_date ASC),
    pg_catalog.array_agg(t.eff_date ORDER BY t.eff_date ASC),
    pg_catalog.array_agg(t.amt_paise ORDER BY t.eff_date ASC)
  INTO v_sorted_ids, v_sorted_effs, v_sorted_amts
  FROM (
    SELECT
      NULLIF(elem ->> 'id', '') AS term_id,
      (elem ->> 'effective_from')::date AS eff_date,
      (elem ->> 'rent_amount_paise')::bigint AS amt_paise
    FROM pg_catalog.jsonb_array_elements(p_terms) AS elem
  ) AS t;

  v_prev_eff := NULL;
  FOR v_idx IN 1..v_len LOOP
    v_cur_eff := v_sorted_effs[v_idx];
    v_cur_amt := v_sorted_amts[v_idx];

    IF v_cur_eff IS NULL OR v_cur_amt IS NULL OR v_cur_amt <= 0 THEN
      RAISE EXCEPTION 'Every rent term must have a valid effective_from date and positive rent_amount_paise'
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_prev_eff IS NOT NULL AND v_cur_eff = v_prev_eff THEN
      RAISE EXCEPTION 'Ambiguous overlapping rent terms sharing effective_from %', v_cur_eff
        USING ERRCODE = 'check_violation';
    END IF;

    v_prev_eff := v_cur_eff;
  END LOOP;

  -- Require coverage from agreement start_date.
  IF v_sorted_effs[1] > p_agreement_start THEN
    RAISE EXCEPTION 'Missing rent term covering agreement start_date %', p_agreement_start
      USING ERRCODE = 'check_violation';
  END IF;

  v_eff_start := GREATEST(p_period_start, p_agreement_start);
  v_eff_end := p_period_end_exclusive;
  IF p_agreement_end_exclusive IS NOT NULL THEN
    v_eff_end := LEAST(v_eff_end, p_agreement_end_exclusive);
  END IF;

  IF p_billing_cycle = 'monthly' THEN
    v_month_start := pg_catalog.date_trunc('month', p_period_start)::date;
    v_next_month_start := pg_catalog.make_date(
      CASE WHEN EXTRACT(MONTH FROM v_month_start)::int = 12
           THEN EXTRACT(YEAR FROM v_month_start)::int + 1
           ELSE EXTRACT(YEAR FROM v_month_start)::int END,
      CASE WHEN EXTRACT(MONTH FROM v_month_start)::int = 12
           THEN 1
           ELSE EXTRACT(MONTH FROM v_month_start)::int + 1 END,
      1
    );

    IF p_period_end_exclusive > v_next_month_start THEN
      RAISE EXCEPTION 'Monthly billing period cannot span multiple calendar months'
        USING ERRCODE = 'check_violation';
    END IF;

    v_den_days := app_private.days_in_month(
      EXTRACT(YEAR FROM v_month_start)::int,
      EXTRACT(MONTH FROM v_month_start)::int
    );
    v_due_date := app_private.compute_monthly_due_date(
      EXTRACT(YEAR FROM v_month_start)::int,
      EXTRACT(MONTH FROM v_month_start)::int,
      p_due_day,
      v_eff_start,
      p_agreement_start
    );
  ELSE
    v_den_days := 1;
    v_due_date := v_eff_start;
  END IF;

  IF v_eff_end <= v_eff_start THEN
    occupied_days := 0;
    denominator_days := v_den_days;
    due_date := v_due_date;
    calculated_amount_paise := 0;
    term_slices := '[]'::jsonb;
    RETURN NEXT;
    RETURN;
  END IF;

  v_occ_days := (v_eff_end - v_eff_start);

  IF v_sorted_effs[1] > v_eff_start THEN
    RAISE EXCEPTION 'Missing rent term covering period start %', v_eff_start
      USING ERRCODE = 'check_violation';
  END IF;

  -- Sum exact rational numerators across daily slices without intermediate rounding.
  FOR v_idx IN 1..v_len LOOP
    v_cur_eff := v_sorted_effs[v_idx];
    v_cur_amt := v_sorted_amts[v_idx];
    v_next_eff := CASE WHEN v_idx < v_len THEN v_sorted_effs[v_idx + 1] ELSE NULL END;

    v_slice_start := GREATEST(v_eff_start, v_cur_eff);
    v_slice_end := CASE
      WHEN v_next_eff IS NULL THEN v_eff_end
      ELSE LEAST(v_eff_end, v_next_eff)
    END;

    IF v_slice_end > v_slice_start THEN
      v_slice_days := (v_slice_end - v_slice_start);
      v_slice_num := v_slice_days::bigint * v_cur_amt;
      v_total_num := v_total_num + v_slice_num;

      v_slices := v_slices || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'term_id', v_sorted_ids[v_idx],
          'effective_from', v_cur_eff,
          'slice_start', v_slice_start,
          'slice_end_exclusive', v_slice_end,
          'days', v_slice_days,
          'rent_amount_paise', v_cur_amt,
          'exact_numerator_paise', v_slice_num
        )
      );
    END IF;
  END LOOP;

  occupied_days := v_occ_days;
  denominator_days := v_den_days;
  due_date := v_due_date;
  calculated_amount_paise := app_private.round_half_up_paise(v_total_num, v_den_days::bigint);
  term_slices := v_slices;
  RETURN NEXT;
END;
$$;

ALTER FUNCTION public.calculate_rent_period_preview(text, date, date, integer, date, date, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.calculate_rent_period_preview(text, date, date, integer, date, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_rent_period_preview(text, date, date, integer, date, date, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.preview_agreement_rent_schedule(
  p_agreement_id uuid,
  p_through_date_exclusive date
)
RETURNS TABLE (
  period_start date,
  period_end_exclusive date,
  due_date date,
  occupied_days integer,
  denominator_days integer,
  calculated_amount_paise bigint,
  term_slices jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_ag public.rent_agreements%ROWTYPE;
  v_stay_check_out date;
  v_effective_end date;
  v_terms jsonb;

  v_cursor date;
  v_next_cursor date;
  v_month_start date;
  v_next_month_start date;
  v_rec record;
BEGIN
  IF p_agreement_id IS NULL OR p_through_date_exclusive IS NULL THEN
    RAISE EXCEPTION 'agreement_id and through_date_exclusive are required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ra.*
  INTO v_ag
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rent agreement is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_ag.status = 'cancelled' THEN
    RETURN;
  END IF;

  SELECT ts.check_out_date
  INTO v_stay_check_out
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_ag.stay_id;

  v_effective_end := p_through_date_exclusive;
  IF v_ag.end_date IS NOT NULL THEN
    v_effective_end := LEAST(v_effective_end, v_ag.end_date);
  END IF;
  IF v_stay_check_out IS NOT NULL THEN
    v_effective_end := LEAST(v_effective_end, v_stay_check_out);
  END IF;

  SELECT pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', rt.id::text,
      'effective_from', rt.effective_from,
      'rent_amount_paise', rt.rent_amount_paise
    )
    ORDER BY rt.effective_from ASC
  )
  INTO v_terms
  FROM public.rent_agreement_terms AS rt
  WHERE rt.agreement_id = v_ag.id;

  IF v_terms IS NULL OR pg_catalog.jsonb_array_length(v_terms) = 0 THEN
    RAISE EXCEPTION 'Rent agreement has no rent terms'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_effective_end <= v_ag.start_date THEN
    RETURN;
  END IF;

  v_cursor := v_ag.start_date;

  IF v_ag.billing_cycle = 'monthly' THEN
    WHILE v_cursor < v_effective_end LOOP
      v_month_start := pg_catalog.date_trunc('month', v_cursor)::date;
      v_next_month_start := pg_catalog.make_date(
        CASE WHEN EXTRACT(MONTH FROM v_month_start)::int = 12
             THEN EXTRACT(YEAR FROM v_month_start)::int + 1
             ELSE EXTRACT(YEAR FROM v_month_start)::int END,
        CASE WHEN EXTRACT(MONTH FROM v_month_start)::int = 12
             THEN 1
             ELSE EXTRACT(MONTH FROM v_month_start)::int + 1 END,
        1
      );
      v_next_cursor := LEAST(v_next_month_start, v_effective_end);

      SELECT cp.*
      INTO v_rec
      FROM public.calculate_rent_period_preview(
        v_ag.billing_cycle,
        v_ag.start_date,
        v_effective_end,
        v_ag.due_day,
        v_cursor,
        v_next_cursor,
        v_terms
      ) AS cp;

      period_start := v_cursor;
      period_end_exclusive := v_next_cursor;
      due_date := v_rec.due_date;
      occupied_days := v_rec.occupied_days;
      denominator_days := v_rec.denominator_days;
      calculated_amount_paise := v_rec.calculated_amount_paise;
      term_slices := v_rec.term_slices;
      RETURN NEXT;

      v_cursor := v_next_cursor;
    END LOOP;
  ELSE
    WHILE v_cursor < v_effective_end LOOP
      v_next_cursor := v_cursor + 1;

      SELECT cp.*
      INTO v_rec
      FROM public.calculate_rent_period_preview(
        v_ag.billing_cycle,
        v_ag.start_date,
        v_effective_end,
        v_ag.due_day,
        v_cursor,
        v_next_cursor,
        v_terms
      ) AS cp;

      period_start := v_cursor;
      period_end_exclusive := v_next_cursor;
      due_date := v_rec.due_date;
      occupied_days := v_rec.occupied_days;
      denominator_days := v_rec.denominator_days;
      calculated_amount_paise := v_rec.calculated_amount_paise;
      term_slices := v_rec.term_slices;
      RETURN NEXT;

      v_cursor := v_next_cursor;
    END LOOP;
  END IF;
END;
$$;

ALTER FUNCTION public.preview_agreement_rent_schedule(uuid, date) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.preview_agreement_rent_schedule(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_agreement_rent_schedule(uuid, date) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Owner Atomic Agreement Creation & Billing Period Generation RPCs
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

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may create rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ts.tenant_id, ts.status
  INTO v_tenant_id, v_stay_status
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id
    AND ts.property_id = p_property_id;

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

CREATE OR REPLACE FUNCTION public.generate_rent_billing_periods(
  p_agreement_id uuid,
  p_through_date_exclusive date
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_ag public.rent_agreements%ROWTYPE;
  v_stay_check_out date;
  v_effective_end date;
  v_rec record;
  v_existing public.rent_billing_periods%ROWTYPE;
  v_count integer := 0;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_agreement_id IS NULL OR p_through_date_exclusive IS NULL THEN
    RAISE EXCEPTION 'agreement_id and through_date_exclusive are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock-free property lookup & owner check first (anti-probing 42501).
  SELECT ra.*
  INTO v_ag
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_ag.property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may generate rent billing periods'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Lock strictly top-down: Tier 7 -> Tier 8 -> Tier 9 -> Tier 10.
  SELECT ts.check_out_date
  INTO v_stay_check_out
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_ag.stay_id
  FOR SHARE;

  SELECT ra.*
  INTO v_ag
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
  FOR SHARE;

  IF v_ag.status NOT IN ('active', 'ended') THEN
    RAISE EXCEPTION 'Billing periods can only be generated for active or ended agreements'
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM 1
  FROM public.rent_agreement_terms AS rt
  WHERE rt.agreement_id = v_ag.id
  FOR SHARE;

  PERFORM 1
  FROM public.rent_billing_periods AS rbp
  WHERE rbp.agreement_id = v_ag.id
    AND rbp.status = 'calculated'
  FOR UPDATE;

  v_effective_end := p_through_date_exclusive;
  IF v_ag.end_date IS NOT NULL THEN
    v_effective_end := LEAST(v_effective_end, v_ag.end_date);
  END IF;
  IF v_stay_check_out IS NOT NULL THEN
    v_effective_end := LEAST(v_effective_end, v_stay_check_out);
  END IF;

  -- Supersede any previously calculated periods starting on or after effective end.
  UPDATE public.rent_billing_periods
  SET status = 'superseded'
  WHERE agreement_id = v_ag.id
    AND status = 'calculated'
    AND period_start >= v_effective_end;

  FOR v_rec IN
    SELECT ps.*
    FROM public.preview_agreement_rent_schedule(v_ag.id, p_through_date_exclusive) AS ps
  LOOP
    SELECT rbp.*
    INTO v_existing
    FROM public.rent_billing_periods AS rbp
    WHERE rbp.agreement_id = v_ag.id
      AND rbp.period_start = v_rec.period_start
      AND rbp.status = 'calculated';

    IF FOUND THEN
      IF v_existing.period_end_exclusive IS DISTINCT FROM v_rec.period_end_exclusive
         OR v_existing.due_date IS DISTINCT FROM v_rec.due_date
         OR v_existing.occupied_days IS DISTINCT FROM v_rec.occupied_days
         OR v_existing.denominator_days IS DISTINCT FROM v_rec.denominator_days
         OR v_existing.calculated_amount_paise IS DISTINCT FROM v_rec.calculated_amount_paise
         OR v_existing.term_slices IS DISTINCT FROM v_rec.term_slices THEN
        UPDATE public.rent_billing_periods
        SET status = 'superseded'
        WHERE id = v_existing.id;
      ELSE
        v_count := v_count + 1;
        CONTINUE;
      END IF;
    END IF;

    INSERT INTO public.rent_billing_periods (
      property_id,
      agreement_id,
      stay_id,
      tenant_id,
      billing_cycle,
      period_start,
      period_end_exclusive,
      due_date,
      occupied_days,
      denominator_days,
      calculated_amount_paise,
      term_slices,
      status,
      created_by
    )
    VALUES (
      v_ag.property_id,
      v_ag.id,
      v_ag.stay_id,
      v_ag.tenant_id,
      v_ag.billing_cycle,
      v_rec.period_start,
      v_rec.period_end_exclusive,
      v_rec.due_date,
      v_rec.occupied_days,
      v_rec.denominator_days,
      v_rec.calculated_amount_paise,
      v_rec.term_slices,
      'calculated',
      v_caller_id
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

ALTER FUNCTION public.generate_rent_billing_periods(uuid, date) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.generate_rent_billing_periods(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_rent_billing_periods(uuid, date) TO authenticated;
