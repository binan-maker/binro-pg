-- ============================================================================
-- BinRo PG — Stage 07E: Owner Onboarding & First Property Creation
-- ============================================================================
-- Applies after: 20261201130000_stage_05b_1_allocation_parser_runtime_fix.sql
--
-- Scope:
--   1. Internal idempotency & one-time onboarding submission tracking table
--      in unexposed app_private schema (preserves Stage 02 public.profiles and
--      public.properties column contracts).
--   2. public.get_owner_onboarding_status() (SECURITY INVOKER, STABLE):
--      Derives caller from auth.uid() and reports verified profile, owned
--      property count, and active warden membership count.
--   3. public.complete_owner_onboarding(...) (SECURITY DEFINER, OWNER postgres):
--      Atomically validates inputs, acquires a per-user advisory transaction
--      lock, supports safe idempotent retries, prevents duplicate first-property
--      creation, upserts caller's public.profiles row, and creates caller's
--      first public.properties record in one transaction.
--
-- Security notes:
--   - Owners are represented canonically via public.properties.owner_user_id
--     per Stage 02 (owners are never inserted into public.property_members).
--   - Caller identity is strictly derived from auth.uid(); no owner_user_id
--     or role parameters are accepted from clients.
--   - Execution is revoked from PUBLIC and anon; granted only to authenticated.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Internal Idempotency Tracking (app_private.owner_onboarding_submissions)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.owner_onboarding_submissions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  property_id uuid NOT NULL UNIQUE REFERENCES public.properties(id) ON DELETE RESTRICT,
  idempotency_key text,
  request_hash text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT owner_onboarding_submissions_idem_pair_chk
    CHECK ((idempotency_key IS NULL) = (request_hash IS NULL)),
  CONSTRAINT owner_onboarding_submissions_idem_key_valid_chk
    CHECK (
      idempotency_key IS NULL
      OR (
        idempotency_key = pg_catalog.btrim(idempotency_key)
        AND pg_catalog.char_length(idempotency_key) BETWEEN 1 AND 128
      )
    ),
  CONSTRAINT owner_onboarding_submissions_hash_valid_chk
    CHECK (
      request_hash IS NULL
      OR request_hash ~ '^[0-9a-f]{64}$'
    )
);

ALTER TABLE app_private.owner_onboarding_submissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.owner_onboarding_submissions FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Onboarding Status Query RPC (SECURITY INVOKER)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_owner_onboarding_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_full_name text;
  v_phone_e164 text;
  v_owned_count integer := 0;
  v_warden_count integer := 0;
  v_first_property_id uuid;
  v_first_property_name text;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT p.full_name, p.phone_e164
  INTO v_full_name, v_phone_e164
  FROM public.profiles AS p
  WHERE p.id = v_caller_id;

  SELECT
    pg_catalog.count(*)::integer,
    (
      ARRAY_AGG(pr.id ORDER BY pr.created_at ASC, pr.id ASC)
    )[1],
    (
      ARRAY_AGG(pr.name ORDER BY pr.created_at ASC, pr.id ASC)
    )[1]
  INTO v_owned_count, v_first_property_id, v_first_property_name
  FROM public.properties AS pr
  WHERE pr.owner_user_id = v_caller_id;

  SELECT pg_catalog.count(*)::integer
  INTO v_warden_count
  FROM public.property_members AS pm
  WHERE pm.user_id = v_caller_id
    AND pm.role = 'warden'
    AND pm.status = 'active';

  RETURN pg_catalog.jsonb_build_object(
    'user_id', v_caller_id,
    'full_name', v_full_name,
    'phone_e164', v_phone_e164,
    'onboarding_completed', (v_owned_count > 0),
    'owned_property_count', v_owned_count,
    'active_warden_membership_count', v_warden_count,
    'first_property_id', v_first_property_id,
    'first_property_name', v_first_property_name
  );
END;
$$;

ALTER FUNCTION public.get_owner_onboarding_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_owner_onboarding_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_onboarding_status() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Atomic Owner Onboarding & First Property Creation RPC (SECURITY DEFINER)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.complete_owner_onboarding(
  p_full_name text,
  p_property_name text,
  p_address_line text,
  p_locality text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_postal_code text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_auth_phone text;
  v_normalized_phone text;

  v_full_name text;
  v_property_name text;
  v_address_line text;
  v_locality text;
  v_city text;
  v_state text;
  v_postal_code text;
  v_clean_idem_key text;

  v_canonical_payload jsonb;
  v_request_hash text;

  v_existing_sub app_private.owner_onboarding_submissions%ROWTYPE;
  v_existing_prop public.properties%ROWTYPE;
  v_existing_full_name text;
  v_property_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 1: Validate and sanitize all inputs strictly before locking or writes.
  v_full_name := NULLIF(pg_catalog.btrim(p_full_name), '');
  IF v_full_name IS NULL OR pg_catalog.char_length(v_full_name) > 120 THEN
    RAISE EXCEPTION 'Owner full_name is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_property_name := NULLIF(pg_catalog.btrim(p_property_name), '');
  IF v_property_name IS NULL OR pg_catalog.char_length(v_property_name) > 120 THEN
    RAISE EXCEPTION 'Property name is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_address_line := NULLIF(pg_catalog.btrim(p_address_line), '');
  IF v_address_line IS NULL OR pg_catalog.char_length(v_address_line) > 240 THEN
    RAISE EXCEPTION 'Property address_line is required and must be between 1 and 240 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_locality := NULLIF(pg_catalog.btrim(p_locality), '');
  IF v_locality IS NOT NULL AND pg_catalog.char_length(v_locality) > 120 THEN
    RAISE EXCEPTION 'Property locality must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  v_city := NULLIF(pg_catalog.btrim(p_city), '');
  IF v_city IS NULL OR pg_catalog.char_length(v_city) > 120 THEN
    RAISE EXCEPTION 'Property city is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_state := NULLIF(pg_catalog.btrim(p_state), '');
  IF v_state IS NULL OR pg_catalog.char_length(v_state) > 120 THEN
    RAISE EXCEPTION 'Property state is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_postal_code := NULLIF(pg_catalog.btrim(p_postal_code), '');
  IF v_postal_code IS NULL OR v_postal_code !~ '^[1-9][0-9]{5}$' THEN
    RAISE EXCEPTION 'Property postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    v_clean_idem_key := NULLIF(pg_catalog.btrim(p_idempotency_key), '');
    IF v_clean_idem_key IS NULL OR pg_catalog.char_length(v_clean_idem_key) > 128 THEN
      RAISE EXCEPTION 'idempotency_key must be between 1 and 128 non-whitespace characters'
        USING ERRCODE = 'check_violation';
    END IF;

    v_canonical_payload := pg_catalog.jsonb_build_object(
      'full_name', v_full_name,
      'property_name', v_property_name,
      'address_line', v_address_line,
      'locality', v_locality,
      'city', v_city,
      'state', v_state,
      'postal_code', v_postal_code
    );

    v_request_hash := pg_catalog.encode(
      pg_catalog.sha256(pg_catalog.convert_to(v_canonical_payload::text, 'UTF8')),
      'hex'
    );
  END IF;

  -- Step 2: Confirm authenticated user exists in auth.users and serialize per user.
  SELECT u.phone
  INTO v_auth_phone
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user record does not exist'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_caller_id::text, 705)
  );

  -- Step 3: Enforce idempotent replay vs duplicate first-property prevention.
  SELECT s.*
  INTO v_existing_sub
  FROM app_private.owner_onboarding_submissions AS s
  WHERE s.user_id = v_caller_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_clean_idem_key IS NOT NULL
       AND v_existing_sub.idempotency_key IS NOT NULL
       AND v_existing_sub.idempotency_key = v_clean_idem_key THEN
      IF v_existing_sub.request_hash IS DISTINCT FROM v_request_hash THEN
        RAISE EXCEPTION 'Idempotency key reused with a different onboarding payload'
          USING ERRCODE = 'check_violation';
      END IF;

      SELECT pr.*
      INTO v_existing_prop
      FROM public.properties AS pr
      WHERE pr.id = v_existing_sub.property_id
        AND pr.owner_user_id = v_caller_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Recorded onboarding property is missing or inaccessible'
          USING ERRCODE = 'internal_error';
      END IF;

      SELECT pf.full_name
      INTO v_existing_full_name
      FROM public.profiles AS pf
      WHERE pf.id = v_caller_id;

      RETURN pg_catalog.jsonb_build_object(
        'user_id', v_caller_id,
        'full_name', COALESCE(v_existing_full_name, v_full_name),
        'property_id', v_existing_prop.id,
        'property_name', v_existing_prop.name,
        'city', v_existing_prop.city,
        'state', v_existing_prop.state,
        'postal_code', v_existing_prop.postal_code,
        'country_code', v_existing_prop.country_code,
        'currency_code', v_existing_prop.currency_code,
        'onboarding_completed', true,
        'idempotent_replay', true
      );
    END IF;

    RAISE EXCEPTION 'Owner onboarding is already completed for this account'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.properties AS pr
    WHERE pr.owner_user_id = v_caller_id
  ) THEN
    RAISE EXCEPTION 'Owner onboarding is already completed for this account'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Step 4: Atomic profile upsert + first property insert + submission record.
  v_normalized_phone := app_private.normalize_e164_phone(v_auth_phone);

  INSERT INTO public.profiles (id, full_name, phone_e164)
  VALUES (v_caller_id, v_full_name, v_normalized_phone)
  ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      phone_e164 = COALESCE(public.profiles.phone_e164, EXCLUDED.phone_e164),
      updated_at = pg_catalog.now();

  INSERT INTO public.properties (
    owner_user_id,
    name,
    address_line,
    locality,
    city,
    state,
    postal_code,
    country_code,
    timezone,
    currency_code,
    status
  )
  VALUES (
    v_caller_id,
    v_property_name,
    v_address_line,
    v_locality,
    v_city,
    v_state,
    v_postal_code,
    'IN',
    'Asia/Kolkata',
    'INR',
    'active'
  )
  RETURNING id INTO v_property_id;

  INSERT INTO app_private.owner_onboarding_submissions (
    user_id,
    property_id,
    idempotency_key,
    request_hash
  )
  VALUES (
    v_caller_id,
    v_property_id,
    v_clean_idem_key,
    v_request_hash
  );

  RETURN pg_catalog.jsonb_build_object(
    'user_id', v_caller_id,
    'full_name', v_full_name,
    'property_id', v_property_id,
    'property_name', v_property_name,
    'city', v_city,
    'state', v_state,
    'postal_code', v_postal_code,
    'country_code', 'IN',
    'currency_code', 'INR',
    'onboarding_completed', true,
    'idempotent_replay', false
  );
END;
$$;

ALTER FUNCTION public.complete_owner_onboarding(text, text, text, text, text, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.complete_owner_onboarding(text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_owner_onboarding(text, text, text, text, text, text, text, text) TO authenticated;
