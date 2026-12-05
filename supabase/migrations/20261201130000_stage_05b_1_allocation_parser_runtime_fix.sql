-- ============================================================================
-- BinRo PG — Stage 05 (Phase 5B.1): Allocation Parser Runtime Fix
-- ============================================================================
-- Applies after: 20261201120000_stage_05b_financial_rpcs_and_reconciliation.sql
--
-- Root Cause:
--   app_private.parse_payment_allocations_payload(jsonb, bigint) invoked
--   pg_catalog.unnest(v_raw_ids, v_raw_amts). In PostgreSQL, multi-argument
--   UNNEST(...) is only valid as an un-schema-qualified SQL grammar form in
--   FROM, whereas schema-qualifying pg_catalog.unnest(uuid[], bigint[])
--   resolves to an ordinary function lookup that does not exist (42883).
--
-- Fix:
--   Replace only app_private.parse_payment_allocations_payload(jsonb, bigint)
--   using pg_catalog.generate_subscripts(v_raw_ids, 1) with indexed array
--   access (v_raw_ids[s.i], v_raw_amts[s.i]), preserving pairing, deterministic
--   ORDER BY bp_id ASC ordering, all Stage 05B parser validations/overflow
--   normalization (23514), signature, security mode, owner, search_path, and
--   revoked grants.
-- ============================================================================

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
    FROM (
      SELECT
        v_raw_ids[s.i] AS bp_id,
        v_raw_amts[s.i] AS amt
      FROM pg_catalog.generate_subscripts(v_raw_ids, 1) AS s(i)
    ) AS t;
  END IF;
END;
$$;

ALTER FUNCTION app_private.parse_payment_allocations_payload(jsonb, bigint) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.parse_payment_allocations_payload(jsonb, bigint) FROM PUBLIC, anon, authenticated;
