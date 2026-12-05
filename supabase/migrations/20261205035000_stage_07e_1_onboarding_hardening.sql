-- ============================================================================
-- BinRo PG — Stage 07E.1: Owner Onboarding Security & Validation Hardening
-- ============================================================================
-- Applies after: 20261205020000_stage_07e_owner_onboarding.sql
--
-- Scope:
--   1. F1: Prevent first-property onboarding bypass via direct INSERT on
--      public.properties using a non-recursive app_private helper and updated
--      properties_insert_owner RLS policy, while preserving multi-property
--      owner creation and Stage 02 tests.
--   2. F4: Qualify pg_catalog.array_agg in public.get_owner_onboarding_status().
--   3. F3 / F5 / Mandatory Idempotency Key: Reject NULL/empty idempotency keys
--      and control/non-ASCII whitespace-only inputs in
--      public.complete_owner_onboarding(...), and prefer current verified
--      auth.users phone on profile upsert without overwriting non-null values
--      with NULL.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Non-Recursive Ownership Helper & Direct-Insert Policy Hardening (F1)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.caller_owns_any_property()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties AS p
    WHERE p.owner_user_id = (SELECT auth.uid())
  );
$$;

ALTER FUNCTION app_private.caller_owns_any_property() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.caller_owns_any_property() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.caller_owns_any_property() TO authenticated;

DROP POLICY IF EXISTS properties_insert_owner ON public.properties;
CREATE POLICY properties_insert_owner
  ON public.properties
  FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_user_id = (SELECT auth.uid())
    AND app_private.caller_owns_any_property()
  );

-- ----------------------------------------------------------------------------
-- 2. Onboarding Status Query RPC Qualification Fix (F4)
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
      pg_catalog.array_agg(pr.id ORDER BY pr.created_at ASC, pr.id ASC)
    )[1],
    (
      pg_catalog.array_agg(pr.name ORDER BY pr.created_at ASC, pr.id ASC)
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
-- 3. Onboarding Completion RPC Validation & Phone Sync Hardening (F3, F5)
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
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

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

  -- Step 1: Reject control characters and trim all whitespace strictly before locking.
  IF p_full_name IS NOT NULL AND p_full_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Owner full_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_full_name := NULLIF(pg_catalog.regexp_replace(p_full_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_full_name IS NULL OR pg_catalog.char_length(v_full_name) > 120 THEN
    RAISE EXCEPTION 'Owner full_name is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_property_name IS NOT NULL AND p_property_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Property name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_property_name := NULLIF(pg_catalog.regexp_replace(p_property_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_property_name IS NULL OR pg_catalog.char_length(v_property_name) > 120 THEN
    RAISE EXCEPTION 'Property name is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_address_line IS NOT NULL AND p_address_line ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Property address_line contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_address_line := NULLIF(pg_catalog.regexp_replace(p_address_line, c_ws_trim_pattern, '', 'g'), '');
  IF v_address_line IS NULL OR pg_catalog.char_length(v_address_line) > 240 THEN
    RAISE EXCEPTION 'Property address_line is required and must be between 1 and 240 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_locality IS NOT NULL AND p_locality ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Property locality contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_locality := NULLIF(pg_catalog.regexp_replace(p_locality, c_ws_trim_pattern, '', 'g'), '');
  IF v_locality IS NOT NULL AND pg_catalog.char_length(v_locality) > 120 THEN
    RAISE EXCEPTION 'Property locality must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_city IS NOT NULL AND p_city ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Property city contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_city := NULLIF(pg_catalog.regexp_replace(p_city, c_ws_trim_pattern, '', 'g'), '');
  IF v_city IS NULL OR pg_catalog.char_length(v_city) > 120 THEN
    RAISE EXCEPTION 'Property city is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_state IS NOT NULL AND p_state ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Property state contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_state := NULLIF(pg_catalog.regexp_replace(p_state, c_ws_trim_pattern, '', 'g'), '');
  IF v_state IS NULL OR pg_catalog.char_length(v_state) > 120 THEN
    RAISE EXCEPTION 'Property state is required and must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_postal_code IS NOT NULL AND p_postal_code ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Property postal_code contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_postal_code := NULLIF(pg_catalog.regexp_replace(p_postal_code, c_ws_trim_pattern, '', 'g'), '');
  IF v_postal_code IS NULL OR v_postal_code !~ '^[1-9][0-9]{5}$' THEN
    RAISE EXCEPTION 'Property postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_idempotency_key IS NOT NULL AND p_idempotency_key ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'idempotency_key contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_idem_key := NULLIF(
    pg_catalog.regexp_replace(p_idempotency_key, c_ws_trim_pattern, '', 'g'),
    ''
  );
  IF v_clean_idem_key IS NULL OR pg_catalog.char_length(v_clean_idem_key) > 128 THEN
    RAISE EXCEPTION 'idempotency_key is required and must be between 1 and 128 non-whitespace characters'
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
    IF v_existing_sub.idempotency_key IS NOT NULL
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

  -- Step 4: Atomic profile upsert (prefer verified auth.users phone when non-null)
  -- + first property insert + submission record.
  v_normalized_phone := app_private.normalize_e164_phone(v_auth_phone);

  INSERT INTO public.profiles (id, full_name, phone_e164)
  VALUES (v_caller_id, v_full_name, v_normalized_phone)
  ON CONFLICT (id) DO UPDATE
  SET full_name = EXCLUDED.full_name,
      phone_e164 = COALESCE(EXCLUDED.phone_e164, public.profiles.phone_e164),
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
