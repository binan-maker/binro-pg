-- ============================================================================
-- BinRo PG — Stage 05 (Phase 5B): Financial RPCs & Billing Reconciliation
-- ============================================================================
-- Applies after: 20261201100000_stage_05a_financial_schema_and_security.sql
--
-- Scope (Phase 5B ONLY):
--   A. Additive idempotency columns, CHECK pairing/bounds, property-scoped
--      partial unique indexes, and UPDATE immutability triggers on:
--        - public.payments (payments_property_idempotency_uidx)
--        - public.security_deposit_transactions
--          (security_deposit_txns_property_idempotency_uidx)
--   B. Billing-period write/delete guards and DEFERRABLE INITIALLY DEFERRED
--      audit completeness trigger on public.rent_billing_periods
--   C. 12 SECURITY DEFINER owner-only financial RPCs (11 new + additive
--      CREATE OR REPLACE of public.generate_rent_billing_periods(uuid, date))
--      with strict Tier 0 -> 1 -> 7 -> 8 -> 9 -> 10 -> 11 -> 12 locking,
--      post-lock revalidation, bigint paise arithmetic, deterministic FIFO
--      reconciliation, and mandatory Stage 05A audit emission
--
-- Deliberately excluded from Phase 5B:
--   - Financial reporting views (Phase 5C)
--   - Warden financial write permissions (wardens remain strictly read-only)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Additive Idempotency Schema & Immutability Guards (Payments & Receipts)
-- ----------------------------------------------------------------------------

ALTER TABLE public.payments
  ADD COLUMN idempotency_key text,
  ADD COLUMN idempotency_request_hash text,
  ADD CONSTRAINT payments_idempotency_pair_chk
    CHECK ((idempotency_key IS NULL) = (idempotency_request_hash IS NULL)),
  ADD CONSTRAINT payments_idempotency_key_valid_chk
    CHECK (
      idempotency_key IS NULL
      OR (
        idempotency_key = pg_catalog.btrim(idempotency_key)
        AND pg_catalog.char_length(idempotency_key) BETWEEN 1 AND 128
      )
    ),
  ADD CONSTRAINT payments_idempotency_hash_valid_chk
    CHECK (
      idempotency_request_hash IS NULL
      OR idempotency_request_hash ~ '^[0-9a-f]{64}$'
    ),
  ADD CONSTRAINT payments_idempotency_not_supersedes_chk
    CHECK (supersedes_payment_id IS NULL OR idempotency_key IS NULL);

CREATE UNIQUE INDEX payments_property_idempotency_uidx
  ON public.payments (property_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.security_deposit_transactions
  ADD COLUMN idempotency_key text,
  ADD COLUMN idempotency_request_hash text,
  ADD CONSTRAINT security_deposit_txns_idempotency_pair_chk
    CHECK ((idempotency_key IS NULL) = (idempotency_request_hash IS NULL)),
  ADD CONSTRAINT security_deposit_txns_idempotency_key_valid_chk
    CHECK (
      idempotency_key IS NULL
      OR (
        idempotency_key = pg_catalog.btrim(idempotency_key)
        AND pg_catalog.char_length(idempotency_key) BETWEEN 1 AND 128
      )
    ),
  ADD CONSTRAINT security_deposit_txns_idempotency_hash_valid_chk
    CHECK (
      idempotency_request_hash IS NULL
      OR idempotency_request_hash ~ '^[0-9a-f]{64}$'
    ),
  ADD CONSTRAINT security_deposit_txns_idempotency_receipt_only_chk
    CHECK (transaction_type = 'receipt' OR idempotency_key IS NULL);

CREATE UNIQUE INDEX security_deposit_txns_property_idempotency_uidx
  ON public.security_deposit_transactions (property_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE OR REPLACE FUNCTION app_private.guard_payment_idempotency_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF OLD.idempotency_key IS DISTINCT FROM NEW.idempotency_key
     OR OLD.idempotency_request_hash IS DISTINCT FROM NEW.idempotency_request_hash THEN
    RAISE EXCEPTION 'Payment idempotency metadata is immutable after creation'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_payment_idempotency_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_payment_idempotency_immutable() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_payment_idempotency_immutable_trg
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_payment_idempotency_immutable();

CREATE OR REPLACE FUNCTION app_private.guard_deposit_txn_idempotency_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF OLD.idempotency_key IS DISTINCT FROM NEW.idempotency_key
     OR OLD.idempotency_request_hash IS DISTINCT FROM NEW.idempotency_request_hash THEN
    RAISE EXCEPTION 'Deposit transaction idempotency metadata is immutable after creation'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_deposit_txn_idempotency_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_deposit_txn_idempotency_immutable() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_deposit_txn_idempotency_immutable_trg
  BEFORE UPDATE ON public.security_deposit_transactions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_deposit_txn_idempotency_immutable();

-- ----------------------------------------------------------------------------
-- 2. Billing-Period Write Guards & Deferred Audit Completeness Trigger
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_rent_billing_period_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct writes to public.rent_billing_periods are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'superseded' THEN
    RAISE EXCEPTION 'Superseded billing periods are immutable and cannot be modified'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.property_id IS DISTINCT FROM NEW.property_id
     OR OLD.agreement_id IS DISTINCT FROM NEW.agreement_id
     OR OLD.stay_id IS DISTINCT FROM NEW.stay_id
     OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
     OR OLD.billing_cycle IS DISTINCT FROM NEW.billing_cycle
     OR OLD.period_start IS DISTINCT FROM NEW.period_start
     OR OLD.period_end_exclusive IS DISTINCT FROM NEW.period_end_exclusive
     OR OLD.due_date IS DISTINCT FROM NEW.due_date
     OR OLD.occupied_days IS DISTINCT FROM NEW.occupied_days
     OR OLD.denominator_days IS DISTINCT FROM NEW.denominator_days
     OR OLD.calculated_amount_paise IS DISTINCT FROM NEW.calculated_amount_paise
     OR OLD.term_slices IS DISTINCT FROM NEW.term_slices
     OR OLD.created_by IS DISTINCT FROM NEW.created_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'Billing period core fields are immutable; supersede and recalculate instead'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> 'superseded' THEN
    RAISE EXCEPTION 'Calculated billing periods are immutable except when transitioning to superseded'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_rent_billing_period_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_rent_billing_period_write() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_rent_billing_period_write_trg
  BEFORE INSERT OR UPDATE ON public.rent_billing_periods
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_rent_billing_period_write();

CREATE TRIGGER guard_rent_billing_period_delete_trg
  BEFORE DELETE ON public.rent_billing_periods
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_financial_row_delete();

CREATE OR REPLACE FUNCTION app_private.verify_billing_period_audit_logged()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expected_action text;
  v_txid xid8;
  v_audit_exists boolean;
BEGIN
  IF TG_TABLE_SCHEMA <> 'public' OR TG_TABLE_NAME <> 'rent_billing_periods' THEN
    RAISE EXCEPTION 'Unexpected table %.% in verify_billing_period_audit_logged', TG_TABLE_SCHEMA, TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;

  v_txid := pg_catalog.pg_current_xact_id();

  IF TG_OP = 'INSERT' THEN
    v_expected_action := 'billing_period_calculated';
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'calculated' AND NEW.status = 'superseded' THEN
    v_expected_action := 'billing_period_superseded';
  ELSE
    RAISE EXCEPTION 'Unsupported rent_billing_periods mutation state without audit mapping'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.financial_audit_logs AS fal
    WHERE fal.entity_type = 'billing_period'
      AND fal.entity_id = NEW.id
      AND fal.action = v_expected_action
      AND fal.transaction_xid = v_txid
      AND fal.actor_id IS NOT NULL
  )
  INTO v_audit_exists;

  IF NOT v_audit_exists THEN
    RAISE EXCEPTION 'Billing period mutation (%) cannot commit without matching audit event (%) in transaction %',
      NEW.id,
      v_expected_action,
      v_txid
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION app_private.verify_billing_period_audit_logged() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.verify_billing_period_audit_logged() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER verify_billing_period_audit_trg
  AFTER INSERT OR UPDATE ON public.rent_billing_periods
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION app_private.verify_billing_period_audit_logged();

-- ----------------------------------------------------------------------------
-- 3. Internal Allocation Payload Parser (app_private)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.parse_payment_allocations_payload(
  p_allocations jsonb,
  p_payment_amount_paise bigint,
  OUT period_ids uuid[],
  OUT amount_paise_list bigint[],
  OUT canonical_allocations jsonb
)
RETURNS record
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_elem jsonb;
  v_bp_text text;
  v_amt_text text;
  v_bp_id uuid;
  v_amt bigint;
  v_raw_ids uuid[] := ARRAY[]::uuid[];
  v_raw_amts bigint[] := ARRAY[]::bigint[];
  v_total_alloc bigint := 0;
BEGIN
  period_ids := ARRAY[]::uuid[];
  amount_paise_list := ARRAY[]::bigint[];
  canonical_allocations := '[]'::jsonb;

  IF p_payment_amount_paise IS NULL OR p_payment_amount_paise <= 0 THEN
    RAISE EXCEPTION 'Payment amount_paise must be positive'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_allocations IS NULL THEN
    RETURN;
  END IF;

  IF pg_catalog.jsonb_typeof(p_allocations) <> 'array' THEN
    RAISE EXCEPTION 'allocations payload must be a JSON array'
      USING ERRCODE = 'check_violation';
  END IF;

  FOR v_elem IN
    SELECT value
    FROM pg_catalog.jsonb_array_elements(p_allocations)
  LOOP
    IF pg_catalog.jsonb_typeof(v_elem) <> 'object'
       OR NOT (v_elem ? 'billing_period_id')
       OR NOT (v_elem ? 'amount_paise') THEN
      RAISE EXCEPTION 'Each allocation item must be an object with billing_period_id and amount_paise'
        USING ERRCODE = 'check_violation';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_object_keys(v_elem) AS k(key_name)
      WHERE k.key_name NOT IN ('billing_period_id', 'amount_paise')
    ) THEN
      RAISE EXCEPTION 'Allocation item contains unexpected keys; only billing_period_id and amount_paise are allowed'
        USING ERRCODE = 'check_violation';
    END IF;

    IF pg_catalog.jsonb_typeof(v_elem -> 'billing_period_id') <> 'string' THEN
      RAISE EXCEPTION 'Allocation billing_period_id must be a UUID string'
        USING ERRCODE = 'check_violation';
    END IF;

    v_bp_text := v_elem ->> 'billing_period_id';
    IF v_bp_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Allocation billing_period_id is not a valid UUID'
        USING ERRCODE = 'check_violation';
    END IF;
    v_bp_id := v_bp_text::uuid;

    IF pg_catalog.jsonb_typeof(v_elem -> 'amount_paise') <> 'number' THEN
      RAISE EXCEPTION 'Allocation amount_paise must be a positive integer'
        USING ERRCODE = 'check_violation';
    END IF;

    v_amt_text := v_elem ->> 'amount_paise';
    IF v_amt_text !~ '^[1-9][0-9]*$' THEN
      RAISE EXCEPTION 'Allocation amount_paise must be a positive integer in paise'
        USING ERRCODE = 'check_violation';
    END IF;

    BEGIN
      v_amt := v_amt_text::bigint;
    EXCEPTION
      WHEN numeric_value_out_of_range THEN
        RAISE EXCEPTION 'Allocation amount_paise exceeds supported bigint range'
          USING ERRCODE = 'check_violation';
    END;

    IF v_amt <= 0 THEN
      RAISE EXCEPTION 'Allocation amount_paise must be strictly positive'
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_bp_id = ANY (v_raw_ids) THEN
      RAISE EXCEPTION 'Duplicate billing_period_id (%) in allocations payload', v_bp_id
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_amt > (p_payment_amount_paise - v_total_alloc) THEN
      RAISE EXCEPTION 'Total requested allocation amount exceeds payment amount (%)', p_payment_amount_paise
        USING ERRCODE = 'check_violation';
    END IF;

    BEGIN
      v_total_alloc := v_total_alloc + v_amt;
    EXCEPTION
      WHEN numeric_value_out_of_range THEN
        RAISE EXCEPTION 'Total requested allocation amount exceeds supported bigint range'
          USING ERRCODE = 'check_violation';
    END;

    IF v_total_alloc > p_payment_amount_paise THEN
      RAISE EXCEPTION 'Total requested allocation amount (%) exceeds payment amount (%)', v_total_alloc, p_payment_amount_paise
        USING ERRCODE = 'check_violation';
    END IF;

    v_raw_ids := pg_catalog.array_append(v_raw_ids, v_bp_id);
    v_raw_amts := pg_catalog.array_append(v_raw_amts, v_amt);
  END LOOP;

  IF pg_catalog.cardinality(v_raw_ids) > 0 THEN
    SELECT
      pg_catalog.array_agg(t.bp_id ORDER BY t.bp_id ASC),
      pg_catalog.array_agg(t.amt ORDER BY t.bp_id ASC),
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'billing_period_id', t.bp_id::text,
          'amount_paise', t.amt
        )
        ORDER BY t.bp_id ASC
      )
    INTO period_ids, amount_paise_list, canonical_allocations
    FROM pg_catalog.unnest(v_raw_ids, v_raw_amts) AS t(bp_id, amt);
  END IF;
END;
$$;

ALTER FUNCTION app_private.parse_payment_allocations_payload(jsonb, bigint) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.parse_payment_allocations_payload(jsonb, bigint) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Rent Payment, Allocation, Reversal & Replacement RPCs (1..5)
-- ----------------------------------------------------------------------------

-- RPC 1: record_rent_payment
CREATE OR REPLACE FUNCTION public.record_rent_payment(
  p_stay_id uuid,
  p_payment_date date,
  p_amount_paise bigint,
  p_payment_method_code text,
  p_reference text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_allocations jsonb DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_method text;
  v_clean_reference text;
  v_clean_notes text;
  v_clean_idem_key text;
  v_period_ids uuid[];
  v_period_amounts bigint[];
  v_canonical_allocs jsonb;
  v_canonical_payload jsonb;
  v_request_hash text;

  v_property_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_existing_id uuid;
  v_existing_hash text;

  v_locked_prop_id uuid;
  v_locked_tenant_id uuid;
  v_locked_period_count integer;
  v_idx integer;
  v_bp_id uuid;
  v_req_amt bigint;
  v_per_calc bigint;
  v_per_status text;
  v_per_allocated bigint;

  v_correlation_id uuid := pg_catalog.gen_random_uuid();
  v_payment_id uuid;
  v_alloc_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 1: Validate inputs, parse allocations & canonical hash, discover property lock-free.
  IF p_stay_id IS NULL OR p_payment_date IS NULL OR p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'stay_id, payment_date, and positive amount_paise are required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_method := NULLIF(pg_catalog.btrim(p_payment_method_code), '');
  IF v_clean_method IS NULL THEN
    RAISE EXCEPTION 'payment_method_code is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_reference := NULLIF(pg_catalog.btrim(p_reference), '');
  v_clean_notes := NULLIF(pg_catalog.btrim(p_notes), '');

  IF p_idempotency_key IS NOT NULL THEN
    v_clean_idem_key := pg_catalog.btrim(p_idempotency_key);
    IF pg_catalog.char_length(v_clean_idem_key) < 1 OR pg_catalog.char_length(v_clean_idem_key) > 128 THEN
      RAISE EXCEPTION 'idempotency_key must be between 1 and 128 characters after trimming'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    v_clean_idem_key := NULL;
  END IF;

  SELECT p.period_ids, p.amount_paise_list, p.canonical_allocations
  INTO v_period_ids, v_period_amounts, v_canonical_allocs
  FROM app_private.parse_payment_allocations_payload(p_allocations, p_amount_paise) AS p;

  SELECT ts.property_id, ts.tenant_id
  INTO v_property_id, v_tenant_id
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may record rent payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_clean_idem_key IS NOT NULL THEN
    v_canonical_payload := pg_catalog.jsonb_build_object(
      'stay_id', p_stay_id::text,
      'payment_date', p_payment_date::text,
      'amount_paise', p_amount_paise,
      'payment_method_code', v_clean_method,
      'reference', v_clean_reference,
      'notes', v_clean_notes,
      'allocations', v_canonical_allocs
    );
    v_request_hash := pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(v_canonical_payload::text, 'UTF8')),
      'hex'
    );

    -- Step 2: Acquire property-scoped advisory transaction lock before any table row lock.
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('payments:' || v_property_id::text || ':' || v_clean_idem_key, 0)
    );
  END IF;

  -- Step 3: Acquire Tier 1 property row lock FOR SHARE.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  -- Step 4: Recheck active property ownership after acquiring Tier 1 lock.
  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may record rent payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Steps 5 & 6: Look up idempotency key and decide replay/mismatch BEFORE Tier 7+ locks.
  IF v_clean_idem_key IS NOT NULL THEN
    SELECT pay.id, pay.idempotency_request_hash
    INTO v_existing_id, v_existing_hash
    FROM public.payments AS pay
    WHERE pay.property_id = v_property_id
      AND pay.idempotency_key = v_clean_idem_key;

    IF FOUND THEN
      IF v_existing_hash IS DISTINCT FROM v_request_hash THEN
        RAISE EXCEPTION 'Idempotency key already used with a different rent payment payload'
          USING ERRCODE = 'check_violation';
      END IF;

      RETURN v_existing_id;
    END IF;
  END IF;

  -- Step 7: New request — acquire Tier 7 and Tier 10 locks in strict ascending order.
  SELECT ts.property_id, ts.tenant_id
  INTO v_locked_prop_id, v_locked_tenant_id
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id
  FOR SHARE;

  IF NOT FOUND
     OR v_locked_prop_id IS DISTINCT FROM v_property_id
     OR v_locked_tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent stay identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF pg_catalog.cardinality(v_period_ids) > 0 THEN
    -- Lock matching same-stay/tenant/property periods strictly ordered by id ASC.
    SELECT pg_catalog.count(*)::integer
    INTO v_locked_period_count
    FROM (
      SELECT rbp.id
      FROM public.rent_billing_periods AS rbp
      WHERE rbp.id = ANY (v_period_ids)
        AND rbp.property_id = v_property_id
        AND rbp.stay_id = p_stay_id
        AND rbp.tenant_id = v_tenant_id
      ORDER BY rbp.id ASC
      FOR UPDATE
    ) AS locked_periods;

    IF v_locked_period_count <> pg_catalog.cardinality(v_period_ids) THEN
      RAISE EXCEPTION 'Referenced billing period does not belong to target stay, tenant, and property'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    FOR v_idx IN 1..pg_catalog.cardinality(v_period_ids) LOOP
      v_bp_id := v_period_ids[v_idx];
      v_req_amt := v_period_amounts[v_idx];

      SELECT rbp.status, rbp.calculated_amount_paise
      INTO v_per_status, v_per_calc
      FROM public.rent_billing_periods AS rbp
      WHERE rbp.id = v_bp_id;

      IF v_per_status <> 'calculated' THEN
        RAISE EXCEPTION 'Cannot allocate payment to superseded billing period %', v_bp_id
          USING ERRCODE = 'check_violation';
      END IF;

      SELECT COALESCE(pg_catalog.sum(pa.amount_paise), 0)::bigint
      INTO v_per_allocated
      FROM public.payment_allocations AS pa
      WHERE pa.billing_period_id = v_bp_id
        AND pa.status = 'active';

      IF (v_per_calc - v_per_allocated)::bigint < v_req_amt THEN
        RAISE EXCEPTION 'Allocation amount % exceeds remaining outstanding balance (%) on billing period %',
          v_req_amt, (v_per_calc - v_per_allocated)::bigint, v_bp_id
          USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
  END IF;

  INSERT INTO public.payments (
    property_id,
    stay_id,
    tenant_id,
    payment_date,
    amount_paise,
    payment_method_code,
    reference,
    notes,
    status,
    idempotency_key,
    idempotency_request_hash,
    recorded_by
  )
  VALUES (
    v_property_id,
    p_stay_id,
    v_tenant_id,
    p_payment_date,
    p_amount_paise,
    v_clean_method,
    v_clean_reference,
    v_clean_notes,
    'posted',
    v_clean_idem_key,
    v_request_hash,
    v_caller_id
  )
  RETURNING id INTO v_payment_id;

  PERFORM app_private.append_financial_audit_log(
    'payment',
    v_payment_id,
    'payment_recorded',
    v_correlation_id,
    NULL,
    NULL
  );

  IF pg_catalog.cardinality(v_period_ids) > 0 THEN
    FOR v_idx IN 1..pg_catalog.cardinality(v_period_ids) LOOP
      INSERT INTO public.payment_allocations (
        payment_id,
        billing_period_id,
        stay_id,
        tenant_id,
        property_id,
        amount_paise,
        status,
        allocation_source,
        reconciled_from_allocation_id,
        created_by,
        created_at
      )
      VALUES (
        v_payment_id,
        v_period_ids[v_idx],
        p_stay_id,
        v_tenant_id,
        v_property_id,
        v_period_amounts[v_idx],
        'active',
        'manual',
        NULL,
        v_caller_id,
        pg_catalog.clock_timestamp()
      )
      RETURNING id INTO v_alloc_id;

      PERFORM app_private.append_financial_audit_log(
        'payment_allocation',
        v_alloc_id,
        'allocation_created',
        v_correlation_id,
        NULL,
        NULL
      );
    END LOOP;
  END IF;

  RETURN v_payment_id;
END;
$$;

ALTER FUNCTION public.record_rent_payment(uuid, date, bigint, text, text, text, jsonb, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_rent_payment(uuid, date, bigint, text, text, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_rent_payment(uuid, date, bigint, text, text, text, jsonb, text) TO authenticated;

-- RPC 2: allocate_payment_to_period
CREATE OR REPLACE FUNCTION public.allocate_payment_to_period(
  p_payment_id uuid,
  p_billing_period_id uuid,
  p_amount_paise bigint
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_per_row public.rent_billing_periods%ROWTYPE;
  v_pay_row public.payments%ROWTYPE;
  v_per_allocated bigint;
  v_pay_allocated bigint;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
  v_alloc_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_payment_id IS NULL OR p_billing_period_id IS NULL OR p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'payment_id, billing_period_id, and positive amount_paise are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock-free property lookup & owner check first.
  SELECT pay.property_id, pay.stay_id, pay.tenant_id
  INTO v_property_id, v_stay_id, v_tenant_id
  FROM public.payments AS pay
  WHERE pay.id = p_payment_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may allocate rent payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 10 -> Tier 11 strictly ascending.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may allocate rent payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = v_property_id
    AND ts.tenant_id = v_tenant_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent stay identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  -- Tier 10 BEFORE Tier 11; match composite identity so foreign properties are never locked.
  SELECT rbp.*
  INTO v_per_row
  FROM public.rent_billing_periods AS rbp
  WHERE rbp.id = p_billing_period_id
    AND rbp.property_id = v_property_id
    AND rbp.stay_id = v_stay_id
    AND rbp.tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced billing period does not belong to payment stay, tenant, and property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_per_row.status <> 'calculated' THEN
    RAISE EXCEPTION 'Cannot allocate payment to a superseded billing period'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Tier 11 FOR UPDATE
  SELECT pay.*
  INTO v_pay_row
  FROM public.payments AS pay
  WHERE pay.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_pay_row.property_id IS DISTINCT FROM v_property_id
     OR v_pay_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_pay_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent payment identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_pay_row.status <> 'posted' THEN
    RAISE EXCEPTION 'Cannot allocate funds from a reversed payment'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(pg_catalog.sum(pa.amount_paise), 0)::bigint
  INTO v_per_allocated
  FROM public.payment_allocations AS pa
  WHERE pa.billing_period_id = p_billing_period_id
    AND pa.status = 'active';

  IF (v_per_row.calculated_amount_paise - v_per_allocated)::bigint < p_amount_paise THEN
    RAISE EXCEPTION 'Allocation amount % exceeds billing period remaining balance (%)',
      p_amount_paise, (v_per_row.calculated_amount_paise - v_per_allocated)::bigint
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(pg_catalog.sum(pa.amount_paise), 0)::bigint
  INTO v_pay_allocated
  FROM public.payment_allocations AS pa
  WHERE pa.payment_id = p_payment_id
    AND pa.status = 'active';

  IF (v_pay_row.amount_paise - v_pay_allocated)::bigint < p_amount_paise THEN
    RAISE EXCEPTION 'Allocation amount % exceeds payment unallocated balance (%)',
      p_amount_paise, (v_pay_row.amount_paise - v_pay_allocated)::bigint
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.payment_allocations (
    payment_id,
    billing_period_id,
    stay_id,
    tenant_id,
    property_id,
    amount_paise,
    status,
    allocation_source,
    reconciled_from_allocation_id,
    created_by,
    created_at
  )
  VALUES (
    p_payment_id,
    p_billing_period_id,
    v_stay_id,
    v_tenant_id,
    v_property_id,
    p_amount_paise,
    'active',
    'manual',
    NULL,
    v_caller_id,
    pg_catalog.clock_timestamp()
  )
  RETURNING id INTO v_alloc_id;

  PERFORM app_private.append_financial_audit_log(
    'payment_allocation',
    v_alloc_id,
    'allocation_created',
    v_correlation_id,
    NULL,
    NULL
  );

  RETURN v_alloc_id;
END;
$$;

ALTER FUNCTION public.allocate_payment_to_period(uuid, uuid, bigint) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.allocate_payment_to_period(uuid, uuid, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.allocate_payment_to_period(uuid, uuid, bigint) TO authenticated;

-- RPC 3: reverse_payment_allocation
CREATE OR REPLACE FUNCTION public.reverse_payment_allocation(
  p_allocation_id uuid,
  p_reversal_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_reason text;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_period_id uuid;
  v_payment_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_alloc_row public.payment_allocations%ROWTYPE;
  v_before_data jsonb;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean_reason := NULLIF(pg_catalog.btrim(p_reversal_reason), '');
  IF p_allocation_id IS NULL
     OR v_clean_reason IS NULL
     OR pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'allocation_id and non-empty reversal_reason (<= 500 chars) are required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pa.property_id, pa.stay_id, pa.tenant_id, pa.billing_period_id, pa.payment_id
  INTO v_property_id, v_stay_id, v_tenant_id, v_period_id, v_payment_id
  FROM public.payment_allocations AS pa
  WHERE pa.id = p_allocation_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may reverse payment allocations'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 10 -> Tier 11 -> Tier 12 strictly ascending.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may reverse payment allocations'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
  FOR SHARE;

  PERFORM 1
  FROM public.rent_billing_periods AS rbp
  WHERE rbp.id = v_period_id
  FOR SHARE;

  PERFORM 1
  FROM public.payments AS pay
  WHERE pay.id = v_payment_id
  FOR SHARE;

  SELECT pa.*
  INTO v_alloc_row
  FROM public.payment_allocations AS pa
  WHERE pa.id = p_allocation_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_alloc_row.property_id IS DISTINCT FROM v_property_id
     OR v_alloc_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_alloc_row.tenant_id IS DISTINCT FROM v_tenant_id
     OR v_alloc_row.billing_period_id IS DISTINCT FROM v_period_id
     OR v_alloc_row.payment_id IS DISTINCT FROM v_payment_id THEN
    RAISE EXCEPTION 'Concurrent allocation identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_alloc_row.status <> 'active' THEN
    RAISE EXCEPTION 'Payment allocation % is already reversed', p_allocation_id
      USING ERRCODE = 'check_violation';
  END IF;

  v_before_data := pg_catalog.to_jsonb(v_alloc_row);

  UPDATE public.payment_allocations
  SET status = 'reversed',
      reversed_at = pg_catalog.now(),
      reversed_by = v_caller_id,
      reversal_reason = v_clean_reason
  WHERE id = p_allocation_id;

  PERFORM app_private.append_financial_audit_log(
    'payment_allocation',
    p_allocation_id,
    'allocation_reversed',
    v_correlation_id,
    v_clean_reason,
    v_before_data
  );
END;
$$;

ALTER FUNCTION public.reverse_payment_allocation(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reverse_payment_allocation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_payment_allocation(uuid, text) TO authenticated;

-- RPC 4: reverse_rent_payment
CREATE OR REPLACE FUNCTION public.reverse_rent_payment(
  p_payment_id uuid,
  p_reversal_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_reason text;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_pay_row public.payments%ROWTYPE;
  v_has_active_alloc boolean;
  v_before_data jsonb;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean_reason := NULLIF(pg_catalog.btrim(p_reversal_reason), '');
  IF p_payment_id IS NULL
     OR v_clean_reason IS NULL
     OR pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'payment_id and non-empty reversal_reason (<= 500 chars) are required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pay.property_id, pay.stay_id, pay.tenant_id
  INTO v_property_id, v_stay_id, v_tenant_id
  FROM public.payments AS pay
  WHERE pay.id = p_payment_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may reverse rent payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 11 (FOR UPDATE) -> Tier 12 (FOR SHARE ordered by id ASC).
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may reverse rent payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
  FOR SHARE;

  SELECT pay.*
  INTO v_pay_row
  FROM public.payments AS pay
  WHERE pay.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_pay_row.property_id IS DISTINCT FROM v_property_id
     OR v_pay_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_pay_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent payment identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_pay_row.status <> 'posted' THEN
    RAISE EXCEPTION 'Payment % is already reversed', p_payment_id
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM 1
  FROM public.payment_allocations AS pa
  WHERE pa.payment_id = p_payment_id
    AND pa.status = 'active'
  ORDER BY pa.id ASC
  FOR SHARE;

  SELECT EXISTS (
    SELECT 1
    FROM public.payment_allocations AS pa
    WHERE pa.payment_id = p_payment_id
      AND pa.status = 'active'
  )
  INTO v_has_active_alloc;

  IF v_has_active_alloc THEN
    RAISE EXCEPTION 'Cannot reverse payment % while active allocations still exist; reverse active allocations first', p_payment_id
      USING ERRCODE = 'check_violation';
  END IF;

  v_before_data := pg_catalog.to_jsonb(v_pay_row);

  UPDATE public.payments
  SET status = 'reversed',
      reversed_at = pg_catalog.now(),
      reversed_by = v_caller_id,
      reversal_reason = v_clean_reason
  WHERE id = p_payment_id;

  PERFORM app_private.append_financial_audit_log(
    'payment',
    p_payment_id,
    'payment_reversed',
    v_correlation_id,
    v_clean_reason,
    v_before_data
  );
END;
$$;

ALTER FUNCTION public.reverse_rent_payment(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reverse_rent_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_rent_payment(uuid, text) TO authenticated;

-- RPC 5: record_replacement_payment
CREATE OR REPLACE FUNCTION public.record_replacement_payment(
  p_supersedes_payment_id uuid,
  p_payment_date date,
  p_amount_paise bigint,
  p_payment_method_code text,
  p_reference text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_allocations jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_method text;
  v_clean_reference text;
  v_clean_notes text;
  v_period_ids uuid[];
  v_period_amounts bigint[];

  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_sup_row public.payments%ROWTYPE;
  v_has_active_alloc boolean;
  v_locked_period_count integer;
  v_idx integer;
  v_bp_id uuid;
  v_req_amt bigint;
  v_per_status text;
  v_per_calc bigint;
  v_per_allocated bigint;

  v_correlation_id uuid := pg_catalog.gen_random_uuid();
  v_new_payment_id uuid;
  v_alloc_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_supersedes_payment_id IS NULL OR p_payment_date IS NULL OR p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'supersedes_payment_id, payment_date, and positive amount_paise are required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_method := NULLIF(pg_catalog.btrim(p_payment_method_code), '');
  IF v_clean_method IS NULL THEN
    RAISE EXCEPTION 'payment_method_code is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_reference := NULLIF(pg_catalog.btrim(p_reference), '');
  v_clean_notes := NULLIF(pg_catalog.btrim(p_notes), '');

  SELECT p.period_ids, p.amount_paise_list
  INTO v_period_ids, v_period_amounts
  FROM app_private.parse_payment_allocations_payload(p_allocations, p_amount_paise) AS p;

  -- Lock-free parent payment discovery + owner check BEFORE acquiring any lock.
  SELECT pay.property_id, pay.stay_id, pay.tenant_id
  INTO v_property_id, v_stay_id, v_tenant_id
  FROM public.payments AS pay
  WHERE pay.id = p_supersedes_payment_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may record replacement payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 10 (if allocations requested) -> Tier 11 -> Tier 12.
  -- Critical: NEVER lock Tier 11 before Tier 10.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may record replacement payments'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
    AND ts.property_id = v_property_id
    AND ts.tenant_id = v_tenant_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Concurrent stay identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF pg_catalog.cardinality(v_period_ids) > 0 THEN
    SELECT pg_catalog.count(*)::integer
    INTO v_locked_period_count
    FROM (
      SELECT rbp.id
      FROM public.rent_billing_periods AS rbp
      WHERE rbp.id = ANY (v_period_ids)
        AND rbp.property_id = v_property_id
        AND rbp.stay_id = v_stay_id
        AND rbp.tenant_id = v_tenant_id
      ORDER BY rbp.id ASC
      FOR UPDATE
    ) AS locked_periods;

    IF v_locked_period_count <> pg_catalog.cardinality(v_period_ids) THEN
      RAISE EXCEPTION 'Referenced billing period does not belong to target stay, tenant, and property'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    FOR v_idx IN 1..pg_catalog.cardinality(v_period_ids) LOOP
      v_bp_id := v_period_ids[v_idx];
      v_req_amt := v_period_amounts[v_idx];

      SELECT rbp.status, rbp.calculated_amount_paise
      INTO v_per_status, v_per_calc
      FROM public.rent_billing_periods AS rbp
      WHERE rbp.id = v_bp_id;

      IF v_per_status <> 'calculated' THEN
        RAISE EXCEPTION 'Cannot allocate replacement payment to superseded billing period %', v_bp_id
          USING ERRCODE = 'check_violation';
      END IF;

      SELECT COALESCE(pg_catalog.sum(pa.amount_paise), 0)::bigint
      INTO v_per_allocated
      FROM public.payment_allocations AS pa
      WHERE pa.billing_period_id = v_bp_id
        AND pa.status = 'active';

      IF (v_per_calc - v_per_allocated)::bigint < v_req_amt THEN
        RAISE EXCEPTION 'Allocation amount % exceeds remaining outstanding balance (%) on billing period %',
          v_req_amt, (v_per_calc - v_per_allocated)::bigint, v_bp_id
          USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
  END IF;

  -- Tier 11: Lock superseded payment FOR UPDATE and revalidate discovery fields.
  SELECT pay.*
  INTO v_sup_row
  FROM public.payments AS pay
  WHERE pay.id = p_supersedes_payment_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_sup_row.property_id IS DISTINCT FROM v_property_id
     OR v_sup_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_sup_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent superseded payment identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_sup_row.status <> 'reversed' THEN
    RAISE EXCEPTION 'Replacement payment may only supersede an already reversed payment'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Tier 12: Verify zero active allocations remain on superseded payment.
  PERFORM 1
  FROM public.payment_allocations AS pa
  WHERE pa.payment_id = p_supersedes_payment_id
    AND pa.status = 'active'
  ORDER BY pa.id ASC
  FOR SHARE;

  SELECT EXISTS (
    SELECT 1
    FROM public.payment_allocations AS pa
    WHERE pa.payment_id = p_supersedes_payment_id
      AND pa.status = 'active'
  )
  INTO v_has_active_alloc;

  IF v_has_active_alloc THEN
    RAISE EXCEPTION 'Superseded payment must have zero active allocations'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.payments (
    property_id,
    stay_id,
    tenant_id,
    payment_date,
    amount_paise,
    payment_method_code,
    reference,
    notes,
    status,
    supersedes_payment_id,
    idempotency_key,
    idempotency_request_hash,
    recorded_by
  )
  VALUES (
    v_property_id,
    v_stay_id,
    v_tenant_id,
    p_payment_date,
    p_amount_paise,
    v_clean_method,
    v_clean_reference,
    v_clean_notes,
    'posted',
    p_supersedes_payment_id,
    NULL,
    NULL,
    v_caller_id
  )
  RETURNING id INTO v_new_payment_id;

  PERFORM app_private.append_financial_audit_log(
    'payment',
    v_new_payment_id,
    'payment_recorded',
    v_correlation_id,
    NULL,
    NULL
  );

  IF pg_catalog.cardinality(v_period_ids) > 0 THEN
    FOR v_idx IN 1..pg_catalog.cardinality(v_period_ids) LOOP
      INSERT INTO public.payment_allocations (
        payment_id,
        billing_period_id,
        stay_id,
        tenant_id,
        property_id,
        amount_paise,
        status,
        allocation_source,
        reconciled_from_allocation_id,
        created_by,
        created_at
      )
      VALUES (
        v_new_payment_id,
        v_period_ids[v_idx],
        v_stay_id,
        v_tenant_id,
        v_property_id,
        v_period_amounts[v_idx],
        'active',
        'manual',
        NULL,
        v_caller_id,
        pg_catalog.clock_timestamp()
      )
      RETURNING id INTO v_alloc_id;

      PERFORM app_private.append_financial_audit_log(
        'payment_allocation',
        v_alloc_id,
        'allocation_created',
        v_correlation_id,
        NULL,
        NULL
      );
    END LOOP;
  END IF;

  RETURN v_new_payment_id;
END;
$$;

ALTER FUNCTION public.record_replacement_payment(uuid, date, bigint, text, text, text, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_replacement_payment(uuid, date, bigint, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_replacement_payment(uuid, date, bigint, text, text, text, jsonb) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Additive Replacement of Billing Period Generation + Reconciliation (RPC 6)
-- ----------------------------------------------------------------------------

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
  v_prop_owner_id uuid;
  v_prop_status text;

  v_ag_init public.rent_agreements%ROWTYPE;
  v_ag public.rent_agreements%ROWTYPE;
  v_stay_prop_id uuid;
  v_stay_tenant_id uuid;
  v_stay_check_out date;
  v_effective_end date;

  v_superseded_period_ids uuid[] := ARRAY[]::uuid[];
  v_reconcile_payment_ids uuid[] := ARRAY[]::uuid[];

  v_existing public.rent_billing_periods%ROWTYPE;
  v_rec record;
  v_alloc record;
  v_old_allocs public.payment_allocations[];
  v_old_alloc public.payment_allocations;

  v_before_period jsonb;
  v_before_alloc jsonb;
  v_new_period_id uuid;
  v_new_alloc_id uuid;
  v_remaining_capacity bigint;
  v_reconcile_paise bigint;

  v_correlation_id uuid := pg_catalog.gen_random_uuid();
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

  -- Lock-free property lookup & initial owner check BEFORE acquiring any lock.
  SELECT ra.*
  INTO v_ag_init
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_ag_init.property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may generate rent billing periods'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Lock strictly top-down: Tier 1 -> Tier 7 -> Tier 8 -> Tier 9 -> Tier 10.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_ag_init.property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may generate rent billing periods'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ts.property_id, ts.tenant_id, ts.check_out_date
  INTO v_stay_prop_id, v_stay_tenant_id, v_stay_check_out
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_ag_init.stay_id
  FOR SHARE;

  IF NOT FOUND
     OR v_stay_prop_id IS DISTINCT FROM v_ag_init.property_id
     OR v_stay_tenant_id IS DISTINCT FROM v_ag_init.tenant_id THEN
    RAISE EXCEPTION 'Concurrent stay identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  SELECT ra.*
  INTO v_ag
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
  FOR SHARE;

  IF NOT FOUND
     OR v_ag.property_id IS DISTINCT FROM v_ag_init.property_id
     OR v_ag.stay_id IS DISTINCT FROM v_ag_init.stay_id
     OR v_ag.tenant_id IS DISTINCT FROM v_ag_init.tenant_id THEN
    RAISE EXCEPTION 'Concurrent agreement identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_ag.status NOT IN ('active', 'ended') THEN
    RAISE EXCEPTION 'Billing periods can only be generated for active or ended agreements'
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM 1
  FROM public.rent_agreement_terms AS rt
  WHERE rt.agreement_id = v_ag.id
  ORDER BY rt.id ASC
  FOR SHARE;

  PERFORM 1
  FROM public.rent_billing_periods AS rbp
  WHERE rbp.agreement_id = v_ag.id
    AND rbp.status = 'calculated'
  ORDER BY rbp.id ASC
  FOR UPDATE;

  v_effective_end := p_through_date_exclusive;
  IF v_ag.end_date IS NOT NULL THEN
    v_effective_end := LEAST(v_effective_end, v_ag.end_date);
  END IF;
  IF v_stay_check_out IS NOT NULL THEN
    v_effective_end := LEAST(v_effective_end, v_stay_check_out);
  END IF;

  -- Identify all existing calculated periods that will transition to superseded.
  SELECT COALESCE(pg_catalog.array_agg(rbp.id ORDER BY rbp.id ASC), ARRAY[]::uuid[])
  INTO v_superseded_period_ids
  FROM public.rent_billing_periods AS rbp
  WHERE rbp.agreement_id = v_ag.id
    AND rbp.status = 'calculated'
    AND (
      rbp.period_start >= v_effective_end
      OR EXISTS (
        SELECT 1
        FROM public.preview_agreement_rent_schedule(v_ag.id, p_through_date_exclusive) AS ps
        WHERE ps.period_start = rbp.period_start
          AND (
            rbp.period_end_exclusive IS DISTINCT FROM ps.period_end_exclusive
            OR rbp.due_date IS DISTINCT FROM ps.due_date
            OR rbp.occupied_days IS DISTINCT FROM ps.occupied_days
            OR rbp.denominator_days IS DISTINCT FROM ps.denominator_days
            OR rbp.calculated_amount_paise IS DISTINCT FROM ps.calculated_amount_paise
            OR rbp.term_slices IS DISTINCT FROM ps.term_slices
          )
      )
    );

  -- When any superseded period has active allocations, lock Tier 11 (payments FOR SHARE)
  -- BEFORE Tier 12 (payment_allocations FOR UPDATE), ordered by id ASC.
  IF pg_catalog.cardinality(v_superseded_period_ids) > 0 THEN
    SELECT COALESCE(pg_catalog.array_agg(DISTINCT pa.payment_id ORDER BY pa.payment_id ASC), ARRAY[]::uuid[])
    INTO v_reconcile_payment_ids
    FROM public.payment_allocations AS pa
    WHERE pa.billing_period_id = ANY (v_superseded_period_ids)
      AND pa.status = 'active';

    IF pg_catalog.cardinality(v_reconcile_payment_ids) > 0 THEN
      PERFORM 1
      FROM public.payments AS pay
      WHERE pay.id = ANY (v_reconcile_payment_ids)
      ORDER BY pay.id ASC
      FOR SHARE;

      PERFORM 1
      FROM public.payment_allocations AS pa
      WHERE pa.billing_period_id = ANY (v_superseded_period_ids)
        AND pa.status = 'active'
      ORDER BY pa.id ASC
      FOR UPDATE;
    END IF;
  END IF;

  -- 1) Truncate periods on or after v_effective_end (no replacement period exists:
  --    100% of active allocations reverse back to payment unallocated balance).
  FOR v_existing IN
    SELECT rbp.*
    FROM public.rent_billing_periods AS rbp
    WHERE rbp.agreement_id = v_ag.id
      AND rbp.status = 'calculated'
      AND rbp.period_start >= v_effective_end
    ORDER BY rbp.period_start ASC, rbp.id ASC
  LOOP
    FOR v_alloc IN
      SELECT pa.*
      FROM public.payment_allocations AS pa
      WHERE pa.billing_period_id = v_existing.id
        AND pa.status = 'active'
      ORDER BY pa.created_at ASC, pa.id ASC
    LOOP
      v_before_alloc := pg_catalog.to_jsonb(v_alloc);

      UPDATE public.payment_allocations
      SET status = 'reversed',
          reversed_at = pg_catalog.now(),
          reversed_by = v_caller_id,
          reversal_reason = 'Period truncated during billing recalculation'
      WHERE id = v_alloc.id;

      PERFORM app_private.append_financial_audit_log(
        'payment_allocation',
        v_alloc.id,
        'allocation_reconciliation_reversed',
        v_correlation_id,
        'Period truncated during billing recalculation',
        v_before_alloc
      );
    END LOOP;

    v_before_period := pg_catalog.to_jsonb(v_existing);

    UPDATE public.rent_billing_periods
    SET status = 'superseded'
    WHERE id = v_existing.id;

    PERFORM app_private.append_financial_audit_log(
      'billing_period',
      v_existing.id,
      'billing_period_superseded',
      v_correlation_id,
      'Period truncated during billing recalculation',
      v_before_period
    );
  END LOOP;

  -- 2) Generate or recalculate schedule periods and reconcile allocations FIFO.
  FOR v_rec IN
    SELECT ps.*
    FROM public.preview_agreement_rent_schedule(v_ag.id, p_through_date_exclusive) AS ps
  LOOP
    v_old_allocs := ARRAY[]::public.payment_allocations[];

    SELECT rbp.*
    INTO v_existing
    FROM public.rent_billing_periods AS rbp
    WHERE rbp.agreement_id = v_ag.id
      AND rbp.period_start = v_rec.period_start
      AND rbp.status = 'calculated';

    IF FOUND THEN
      IF v_existing.period_end_exclusive IS NOT DISTINCT FROM v_rec.period_end_exclusive
         AND v_existing.due_date IS NOT DISTINCT FROM v_rec.due_date
         AND v_existing.occupied_days IS NOT DISTINCT FROM v_rec.occupied_days
         AND v_existing.denominator_days IS NOT DISTINCT FROM v_rec.denominator_days
         AND v_existing.calculated_amount_paise IS NOT DISTINCT FROM v_rec.calculated_amount_paise
         AND v_existing.term_slices IS NOT DISTINCT FROM v_rec.term_slices THEN
        v_count := v_count + 1;
        CONTINUE;
      END IF;

      -- Capture and reverse active allocations FIFO BEFORE inserting replacement period/allocations.
      SELECT COALESCE(
        pg_catalog.array_agg(pa ORDER BY pa.created_at ASC, pa.id ASC),
        ARRAY[]::public.payment_allocations[]
      )
      INTO v_old_allocs
      FROM public.payment_allocations AS pa
      WHERE pa.billing_period_id = v_existing.id
        AND pa.status = 'active';

      IF pg_catalog.cardinality(v_old_allocs) > 0 THEN
        FOREACH v_old_alloc IN ARRAY v_old_allocs LOOP
          v_before_alloc := pg_catalog.to_jsonb(v_old_alloc);

          UPDATE public.payment_allocations
          SET status = 'reversed',
              reversed_at = pg_catalog.now(),
              reversed_by = v_caller_id,
              reversal_reason = 'Period charge reconciled'
          WHERE id = v_old_alloc.id;

          PERFORM app_private.append_financial_audit_log(
            'payment_allocation',
            v_old_alloc.id,
            'allocation_reconciliation_reversed',
            v_correlation_id,
            'Period charge reconciled',
            v_before_alloc
          );
        END LOOP;
      END IF;

      v_before_period := pg_catalog.to_jsonb(v_existing);

      UPDATE public.rent_billing_periods
      SET status = 'superseded'
      WHERE id = v_existing.id;

      PERFORM app_private.append_financial_audit_log(
        'billing_period',
        v_existing.id,
        'billing_period_superseded',
        v_correlation_id,
        'Period charge recalculated',
        v_before_period
      );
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
    )
    RETURNING id INTO v_new_period_id;

    PERFORM app_private.append_financial_audit_log(
      'billing_period',
      v_new_period_id,
      'billing_period_calculated',
      v_correlation_id,
      NULL,
      NULL
    );

    -- Deterministic FIFO reallocation up to replacement period remaining capacity.
    IF pg_catalog.cardinality(v_old_allocs) > 0 THEN
      v_remaining_capacity := v_rec.calculated_amount_paise::bigint;

      FOREACH v_old_alloc IN ARRAY v_old_allocs LOOP
        EXIT WHEN v_remaining_capacity <= 0;

        v_reconcile_paise := LEAST(v_old_alloc.amount_paise, v_remaining_capacity)::bigint;

        INSERT INTO public.payment_allocations (
          payment_id,
          billing_period_id,
          stay_id,
          tenant_id,
          property_id,
          amount_paise,
          status,
          allocation_source,
          reconciled_from_allocation_id,
          created_by,
          created_at
        )
        VALUES (
          v_old_alloc.payment_id,
          v_new_period_id,
          v_ag.stay_id,
          v_ag.tenant_id,
          v_ag.property_id,
          v_reconcile_paise,
          'active',
          'reconciliation',
          v_old_alloc.id,
          v_caller_id,
          pg_catalog.clock_timestamp()
        )
        RETURNING id INTO v_new_alloc_id;

        PERFORM app_private.append_financial_audit_log(
          'payment_allocation',
          v_new_alloc_id,
          'allocation_reconciled',
          v_correlation_id,
          'Re-allocated after billing period recalculation',
          NULL
        );

        v_remaining_capacity := (v_remaining_capacity - v_reconcile_paise)::bigint;
      END LOOP;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

ALTER FUNCTION public.generate_rent_billing_periods(uuid, date) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.generate_rent_billing_periods(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_rent_billing_periods(uuid, date) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Security Deposit Lifecycle RPCs (7..12)
-- ----------------------------------------------------------------------------

-- RPC 7: create_security_deposit (active stay only)
CREATE OR REPLACE FUNCTION public.create_security_deposit(
  p_stay_id uuid,
  p_expected_amount_paise bigint DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_notes text;
  v_property_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_row public.tenant_stays%ROWTYPE;

  v_correlation_id uuid := pg_catalog.gen_random_uuid();
  v_deposit_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_stay_id IS NULL THEN
    RAISE EXCEPTION 'stay_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_expected_amount_paise IS NOT NULL AND p_expected_amount_paise < 0 THEN
    RAISE EXCEPTION 'expected_amount_paise cannot be negative'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_notes := NULLIF(pg_catalog.btrim(p_notes), '');

  SELECT ts.property_id, ts.tenant_id
  INTO v_property_id, v_tenant_id
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may create security deposits'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may create security deposits'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ts.*
  INTO v_stay_row
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id
  FOR SHARE;

  IF NOT FOUND
     OR v_stay_row.property_id IS DISTINCT FROM v_property_id
     OR v_stay_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent stay identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_stay_row.status <> 'active' THEN
    RAISE EXCEPTION 'New security deposits can only be created for active stays'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.security_deposits (
    property_id,
    stay_id,
    tenant_id,
    expected_amount_paise,
    status,
    notes,
    created_by
  )
  VALUES (
    v_property_id,
    p_stay_id,
    v_tenant_id,
    p_expected_amount_paise,
    'open',
    v_clean_notes,
    v_caller_id
  )
  RETURNING id INTO v_deposit_id;

  PERFORM app_private.append_financial_audit_log(
    'security_deposit',
    v_deposit_id,
    'deposit_created',
    v_correlation_id,
    NULL,
    NULL
  );

  RETURN v_deposit_id;
END;
$$;

ALTER FUNCTION public.create_security_deposit(uuid, bigint, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_security_deposit(uuid, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_security_deposit(uuid, bigint, text) TO authenticated;

-- RPC 8: record_security_deposit_receipt
CREATE OR REPLACE FUNCTION public.record_security_deposit_receipt(
  p_deposit_id uuid,
  p_transaction_date date,
  p_amount_paise bigint,
  p_payment_method_code text,
  p_reference text DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_method text;
  v_clean_reference text;
  v_clean_reason text;
  v_clean_idem_key text;
  v_canonical_payload jsonb;
  v_request_hash text;

  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_existing_id uuid;
  v_existing_hash text;

  v_dep_row public.security_deposits%ROWTYPE;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
  v_txn_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 1: Validate inputs, compute hash, discover property lock-free & check owner.
  IF p_deposit_id IS NULL OR p_transaction_date IS NULL OR p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'deposit_id, transaction_date, and positive amount_paise are required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_method := NULLIF(pg_catalog.btrim(p_payment_method_code), '');
  IF v_clean_method IS NULL THEN
    RAISE EXCEPTION 'payment_method_code is required for deposit receipt'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_reference := NULLIF(pg_catalog.btrim(p_reference), '');
  v_clean_reason := NULLIF(pg_catalog.btrim(p_reason), '');

  IF p_idempotency_key IS NOT NULL THEN
    v_clean_idem_key := pg_catalog.btrim(p_idempotency_key);
    IF pg_catalog.char_length(v_clean_idem_key) < 1 OR pg_catalog.char_length(v_clean_idem_key) > 128 THEN
      RAISE EXCEPTION 'idempotency_key must be between 1 and 128 characters after trimming'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    v_clean_idem_key := NULL;
  END IF;

  SELECT sd.property_id, sd.stay_id, sd.tenant_id
  INTO v_property_id, v_stay_id, v_tenant_id
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may record security deposit receipts'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_clean_idem_key IS NOT NULL THEN
    v_canonical_payload := pg_catalog.jsonb_build_object(
      'deposit_id', p_deposit_id::text,
      'transaction_date', p_transaction_date::text,
      'amount_paise', p_amount_paise,
      'payment_method_code', v_clean_method,
      'reference', v_clean_reference,
      'reason', v_clean_reason
    );
    v_request_hash := pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(v_canonical_payload::text, 'UTF8')),
      'hex'
    );

    -- Step 2: Acquire property-scoped advisory transaction lock before any table row lock.
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('deposit_receipt:' || v_property_id::text || ':' || v_clean_idem_key, 0)
    );
  END IF;

  -- Step 3: Acquire Tier 1 property row lock FOR SHARE.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  -- Step 4: Recheck active property ownership after acquiring Tier 1 lock.
  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may record security deposit receipts'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Steps 5 & 6: Look up idempotency key and decide replay/mismatch BEFORE Tier 7+ locks.
  IF v_clean_idem_key IS NOT NULL THEN
    SELECT sdt.id, sdt.idempotency_request_hash
    INTO v_existing_id, v_existing_hash
    FROM public.security_deposit_transactions AS sdt
    WHERE sdt.property_id = v_property_id
      AND sdt.idempotency_key = v_clean_idem_key;

    IF FOUND THEN
      IF v_existing_hash IS DISTINCT FROM v_request_hash THEN
        RAISE EXCEPTION 'Idempotency key already used with a different security deposit receipt payload'
          USING ERRCODE = 'check_violation';
      END IF;

      RETURN v_existing_id;
    END IF;
  END IF;

  -- Step 7: New request — Tier 7 -> Tier 11 strictly ascending.
  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
  FOR SHARE;

  SELECT sd.*
  INTO v_dep_row
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_dep_row.property_id IS DISTINCT FROM v_property_id
     OR v_dep_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_dep_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent security deposit identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_dep_row.status <> 'open' THEN
    RAISE EXCEPTION 'Cannot record deposit receipt on a settled security deposit'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.security_deposit_transactions (
    deposit_id,
    property_id,
    stay_id,
    tenant_id,
    transaction_type,
    transaction_date,
    amount_paise,
    payment_method_code,
    reference,
    reason,
    status,
    idempotency_key,
    idempotency_request_hash,
    recorded_by
  )
  VALUES (
    p_deposit_id,
    v_property_id,
    v_stay_id,
    v_tenant_id,
    'receipt',
    p_transaction_date,
    p_amount_paise,
    v_clean_method,
    v_clean_reference,
    v_clean_reason,
    'posted',
    v_clean_idem_key,
    v_request_hash,
    v_caller_id
  )
  RETURNING id INTO v_txn_id;

  PERFORM app_private.append_financial_audit_log(
    'security_deposit_transaction',
    v_txn_id,
    'deposit_receipt_recorded',
    v_correlation_id,
    v_clean_reason,
    NULL
  );

  RETURN v_txn_id;
END;
$$;

ALTER FUNCTION public.record_security_deposit_receipt(uuid, date, bigint, text, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_security_deposit_receipt(uuid, date, bigint, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_security_deposit_receipt(uuid, date, bigint, text, text, text, text) TO authenticated;

-- RPC 9: record_security_deposit_deduction
CREATE OR REPLACE FUNCTION public.record_security_deposit_deduction(
  p_deposit_id uuid,
  p_transaction_date date,
  p_amount_paise bigint,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_reason text;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_dep_row public.security_deposits%ROWTYPE;
  v_held_balance bigint;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
  v_txn_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean_reason := NULLIF(pg_catalog.btrim(p_reason), '');
  IF p_deposit_id IS NULL
     OR p_transaction_date IS NULL
     OR p_amount_paise IS NULL
     OR p_amount_paise <= 0
     OR v_clean_reason IS NULL
     OR pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'deposit_id, transaction_date, positive amount_paise, and non-empty reason (<= 500 chars) are required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT sd.property_id, sd.stay_id, sd.tenant_id
  INTO v_property_id, v_stay_id, v_tenant_id
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may record security deposit deductions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 11 (FOR UPDATE serializes held-balance check).
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may record security deposit deductions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
  FOR SHARE;

  SELECT sd.*
  INTO v_dep_row
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_dep_row.property_id IS DISTINCT FROM v_property_id
     OR v_dep_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_dep_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent security deposit identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_dep_row.status <> 'open' THEN
    RAISE EXCEPTION 'Cannot record deduction on a settled security deposit'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(
    pg_catalog.sum(
      CASE
        WHEN sdt.transaction_type = 'receipt' THEN sdt.amount_paise
        ELSE -sdt.amount_paise
      END
    ),
    0
  )::bigint
  INTO v_held_balance
  FROM public.security_deposit_transactions AS sdt
  WHERE sdt.deposit_id = p_deposit_id
    AND sdt.status = 'posted';

  IF (v_held_balance - p_amount_paise)::bigint < 0 THEN
    RAISE EXCEPTION 'Security deposit deduction (%) exceeds held balance (% paise)', p_amount_paise, v_held_balance
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.security_deposit_transactions (
    deposit_id,
    property_id,
    stay_id,
    tenant_id,
    transaction_type,
    transaction_date,
    amount_paise,
    payment_method_code,
    reference,
    reason,
    status,
    recorded_by
  )
  VALUES (
    p_deposit_id,
    v_property_id,
    v_stay_id,
    v_tenant_id,
    'deduction',
    p_transaction_date,
    p_amount_paise,
    NULL,
    NULL,
    v_clean_reason,
    'posted',
    v_caller_id
  )
  RETURNING id INTO v_txn_id;

  PERFORM app_private.append_financial_audit_log(
    'security_deposit_transaction',
    v_txn_id,
    'deposit_deduction_recorded',
    v_correlation_id,
    v_clean_reason,
    NULL
  );

  RETURN v_txn_id;
END;
$$;

ALTER FUNCTION public.record_security_deposit_deduction(uuid, date, bigint, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_security_deposit_deduction(uuid, date, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_security_deposit_deduction(uuid, date, bigint, text) TO authenticated;

-- RPC 10: record_security_deposit_refund
CREATE OR REPLACE FUNCTION public.record_security_deposit_refund(
  p_deposit_id uuid,
  p_transaction_date date,
  p_amount_paise bigint,
  p_payment_method_code text,
  p_reference text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_method text;
  v_clean_reference text;
  v_clean_reason text;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_dep_row public.security_deposits%ROWTYPE;
  v_held_balance bigint;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
  v_txn_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_deposit_id IS NULL OR p_transaction_date IS NULL OR p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'deposit_id, transaction_date, and positive amount_paise are required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_method := NULLIF(pg_catalog.btrim(p_payment_method_code), '');
  IF v_clean_method IS NULL THEN
    RAISE EXCEPTION 'payment_method_code is required for deposit refund'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_reference := NULLIF(pg_catalog.btrim(p_reference), '');
  v_clean_reason := NULLIF(pg_catalog.btrim(p_reason), '');

  SELECT sd.property_id, sd.stay_id, sd.tenant_id
  INTO v_property_id, v_stay_id, v_tenant_id
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may record security deposit refunds'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 11 (FOR UPDATE serializes held-balance check).
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may record security deposit refunds'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
  FOR SHARE;

  SELECT sd.*
  INTO v_dep_row
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_dep_row.property_id IS DISTINCT FROM v_property_id
     OR v_dep_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_dep_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent security deposit identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_dep_row.status <> 'open' THEN
    RAISE EXCEPTION 'Cannot record refund on a settled security deposit'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT COALESCE(
    pg_catalog.sum(
      CASE
        WHEN sdt.transaction_type = 'receipt' THEN sdt.amount_paise
        ELSE -sdt.amount_paise
      END
    ),
    0
  )::bigint
  INTO v_held_balance
  FROM public.security_deposit_transactions AS sdt
  WHERE sdt.deposit_id = p_deposit_id
    AND sdt.status = 'posted';

  IF (v_held_balance - p_amount_paise)::bigint < 0 THEN
    RAISE EXCEPTION 'Security deposit refund (%) exceeds held balance (% paise)', p_amount_paise, v_held_balance
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.security_deposit_transactions (
    deposit_id,
    property_id,
    stay_id,
    tenant_id,
    transaction_type,
    transaction_date,
    amount_paise,
    payment_method_code,
    reference,
    reason,
    status,
    recorded_by
  )
  VALUES (
    p_deposit_id,
    v_property_id,
    v_stay_id,
    v_tenant_id,
    'refund',
    p_transaction_date,
    p_amount_paise,
    v_clean_method,
    v_clean_reference,
    v_clean_reason,
    'posted',
    v_caller_id
  )
  RETURNING id INTO v_txn_id;

  PERFORM app_private.append_financial_audit_log(
    'security_deposit_transaction',
    v_txn_id,
    'deposit_refund_recorded',
    v_correlation_id,
    v_clean_reason,
    NULL
  );

  RETURN v_txn_id;
END;
$$;

ALTER FUNCTION public.record_security_deposit_refund(uuid, date, bigint, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_security_deposit_refund(uuid, date, bigint, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_security_deposit_refund(uuid, date, bigint, text, text, text) TO authenticated;

-- RPC 11: reverse_security_deposit_transaction
CREATE OR REPLACE FUNCTION public.reverse_security_deposit_transaction(
  p_transaction_id uuid,
  p_reversal_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_reason text;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_deposit_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_dep_status text;
  v_txn_row public.security_deposit_transactions%ROWTYPE;
  v_remaining_held bigint;
  v_before_data jsonb;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_clean_reason := NULLIF(pg_catalog.btrim(p_reversal_reason), '');
  IF p_transaction_id IS NULL
     OR v_clean_reason IS NULL
     OR pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'transaction_id and non-empty reversal_reason (<= 500 chars) are required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT sdt.property_id, sdt.stay_id, sdt.tenant_id, sdt.deposit_id
  INTO v_property_id, v_stay_id, v_tenant_id, v_deposit_id
  FROM public.security_deposit_transactions AS sdt
  WHERE sdt.id = p_transaction_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may reverse security deposit transactions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 11 (FOR UPDATE on deposit) -> Tier 12 (FOR UPDATE on txn).
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may reverse security deposit transactions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
  FOR SHARE;

  SELECT sd.status
  INTO v_dep_status
  FROM public.security_deposits AS sd
  WHERE sd.id = v_deposit_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced security deposit not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_dep_status <> 'open' THEN
    RAISE EXCEPTION 'Cannot reverse transactions on a settled security deposit'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT sdt.*
  INTO v_txn_row
  FROM public.security_deposit_transactions AS sdt
  WHERE sdt.id = p_transaction_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_txn_row.property_id IS DISTINCT FROM v_property_id
     OR v_txn_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_txn_row.tenant_id IS DISTINCT FROM v_tenant_id
     OR v_txn_row.deposit_id IS DISTINCT FROM v_deposit_id THEN
    RAISE EXCEPTION 'Concurrent security deposit transaction identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_txn_row.status <> 'posted' THEN
    RAISE EXCEPTION 'Security deposit transaction % is already reversed', p_transaction_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_txn_row.transaction_type = 'receipt' THEN
    SELECT COALESCE(
      pg_catalog.sum(
        CASE
          WHEN sdt.transaction_type = 'receipt' THEN sdt.amount_paise
          ELSE -sdt.amount_paise
        END
      ),
      0
    )::bigint
    INTO v_remaining_held
    FROM public.security_deposit_transactions AS sdt
    WHERE sdt.deposit_id = v_deposit_id
      AND sdt.status = 'posted'
      AND sdt.id <> p_transaction_id;

    IF v_remaining_held < 0 THEN
      RAISE EXCEPTION 'Cannot reverse deposit receipt: remaining held balance would become negative (% paise)', v_remaining_held
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  v_before_data := pg_catalog.to_jsonb(v_txn_row);

  UPDATE public.security_deposit_transactions
  SET status = 'reversed',
      reversed_at = pg_catalog.now(),
      reversed_by = v_caller_id,
      reversal_reason = v_clean_reason
  WHERE id = p_transaction_id;

  PERFORM app_private.append_financial_audit_log(
    'security_deposit_transaction',
    p_transaction_id,
    'deposit_transaction_reversed',
    v_correlation_id,
    v_clean_reason,
    v_before_data
  );
END;
$$;

ALTER FUNCTION public.reverse_security_deposit_transaction(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reverse_security_deposit_transaction(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_security_deposit_transaction(uuid, text) TO authenticated;

-- RPC 12: settle_security_deposit
CREATE OR REPLACE FUNCTION public.settle_security_deposit(
  p_deposit_id uuid,
  p_settlement_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_notes text;
  v_audit_reason text;
  v_property_id uuid;
  v_stay_id uuid;
  v_tenant_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;

  v_dep_row public.security_deposits%ROWTYPE;
  v_held_balance bigint;
  v_before_data jsonb;
  v_correlation_id uuid := pg_catalog.gen_random_uuid();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_deposit_id IS NULL THEN
    RAISE EXCEPTION 'deposit_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_notes := NULLIF(pg_catalog.btrim(p_settlement_notes), '');
  IF v_clean_notes IS NOT NULL AND pg_catalog.char_length(v_clean_notes) > 1000 THEN
    RAISE EXCEPTION 'settlement_notes cannot exceed 1000 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Preserve complete notes (<= 1000 chars) in security_deposits / audit after_data,
  -- while bounding financial_audit_logs.reason to its 500-character CHECK limit.
  v_audit_reason := NULLIF(pg_catalog.btrim(pg_catalog.left(v_clean_notes, 500)), '');

  SELECT sd.property_id, sd.stay_id, sd.tenant_id
  INTO v_property_id, v_stay_id, v_tenant_id
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id;

  IF NOT FOUND OR NOT app_private.is_active_property_owner(v_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may settle security deposits'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 11 (FOR UPDATE on deposit) -> Tier 12 (FOR SHARE ordered by id ASC).
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may settle security deposits'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM 1
  FROM public.tenant_stays AS ts
  WHERE ts.id = v_stay_id
  FOR SHARE;

  SELECT sd.*
  INTO v_dep_row
  FROM public.security_deposits AS sd
  WHERE sd.id = p_deposit_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_dep_row.property_id IS DISTINCT FROM v_property_id
     OR v_dep_row.stay_id IS DISTINCT FROM v_stay_id
     OR v_dep_row.tenant_id IS DISTINCT FROM v_tenant_id THEN
    RAISE EXCEPTION 'Concurrent security deposit identity modification detected'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_dep_row.status <> 'open' THEN
    RAISE EXCEPTION 'Security deposit % is already settled', p_deposit_id
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM 1
  FROM public.security_deposit_transactions AS sdt
  WHERE sdt.deposit_id = p_deposit_id
    AND sdt.status = 'posted'
  ORDER BY sdt.id ASC
  FOR SHARE;

  SELECT COALESCE(
    pg_catalog.sum(
      CASE
        WHEN sdt.transaction_type = 'receipt' THEN sdt.amount_paise
        ELSE -sdt.amount_paise
      END
    ),
    0
  )::bigint
  INTO v_held_balance
  FROM public.security_deposit_transactions AS sdt
  WHERE sdt.deposit_id = p_deposit_id
    AND sdt.status = 'posted';

  IF v_held_balance <> 0 THEN
    RAISE EXCEPTION 'Security deposit cannot be settled with non-zero held balance (% paise)', v_held_balance
      USING ERRCODE = 'check_violation';
  END IF;

  v_before_data := pg_catalog.to_jsonb(v_dep_row);

  UPDATE public.security_deposits
  SET status = 'settled',
      settled_at = pg_catalog.now(),
      settled_by = v_caller_id,
      settlement_notes = v_clean_notes
  WHERE id = p_deposit_id;

  PERFORM app_private.append_financial_audit_log(
    'security_deposit',
    p_deposit_id,
    'deposit_settled',
    v_correlation_id,
    v_audit_reason,
    v_before_data
  );
END;
$$;

ALTER FUNCTION public.settle_security_deposit(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.settle_security_deposit(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_security_deposit(uuid, text) TO authenticated;
