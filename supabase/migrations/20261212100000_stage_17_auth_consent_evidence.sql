-- ============================================================================
-- BinRo PG — Stage 17: Unified Phone Auth Consent Evidence & Verification
-- ============================================================================
-- Applies after: 20261211100000_stage_14h_stage14a_security_audit_repairs.sql
--
-- Scope:
--   1. Append-only private consent evidence storage in unexposed `app_private`:
--        - app_private.auth_consent_write_contexts (spoof-proof tx/PID context)
--        - app_private.auth_consent_attempts (pre-OTP consent acceptance)
--        - app_private.user_consent_records (immutable post-OTP user association)
--   2. Server-side timestamps, per-phone rate limiting, one-time SHA-256 hashed
--      claim tokens, and strict immutability triggers (never overwrite history).
--   3. Narrowly scoped public RPCs:
--        - public.record_pre_auth_consent(...)       (anon, authenticated)
--        - public.link_verified_auth_consent(...)    (authenticated only)
--        - public.get_my_consent_records()           (authenticated only)
--
-- Security notes:
--   - Neither `anon` nor `authenticated` receives direct table privileges on
--     any consent table.
--   - Client-supplied timestamps or user IDs are never trusted; acceptance and
--     link timestamps are generated server-side via pg_catalog.now().
--   - Responses from `record_pre_auth_consent` reveal zero account existence.
--   - Verification requires a real authenticated user with `phone_confirmed_at`
--     set in `auth.users`, a matching E.164 Indian mobile number, and the
--     SHA-256 claim secret generated when consent was recorded.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 1. Spoof-Proof Transaction Write Context (app_private.auth_consent_write_contexts)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.auth_consent_write_contexts (
  transaction_xid xid8 NOT NULL,
  backend_pid integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (transaction_xid, backend_pid)
);

ALTER TABLE app_private.auth_consent_write_contexts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.auth_consent_write_contexts
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Pre-Auth Consent Attempts (app_private.auth_consent_attempts)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.auth_consent_attempts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  phone_e164 text NOT NULL,
  consent_category text NOT NULL,
  terms_version text NOT NULL,
  privacy_version text NOT NULL,
  consent_accepted boolean NOT NULL,
  claim_token_hash text NOT NULL UNIQUE,
  client_context jsonb NOT NULL DEFAULT '{}'::jsonb,
  accepted_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  expires_at timestamptz NOT NULL,

  CONSTRAINT auth_consent_attempts_phone_chk
    CHECK (phone_e164 ~ '^\+91[6-9][0-9]{9}\Z'),
  CONSTRAINT auth_consent_attempts_category_chk
    CHECK (consent_category IN ('auth_otp_terms_privacy')),
  CONSTRAINT auth_consent_attempts_terms_ver_chk
    CHECK (terms_version ~ '^[a-zA-Z0-9._-]{1,40}\Z'),
  CONSTRAINT auth_consent_attempts_privacy_ver_chk
    CHECK (privacy_version ~ '^[a-zA-Z0-9._-]{1,40}\Z'),
  CONSTRAINT auth_consent_attempts_accepted_true_chk
    CHECK (consent_accepted IS TRUE),
  CONSTRAINT auth_consent_attempts_claim_hash_chk
    CHECK (claim_token_hash ~ '^[0-9a-f]{64}\Z'),
  CONSTRAINT auth_consent_attempts_context_object_chk
    CHECK (pg_catalog.jsonb_typeof(client_context) = 'object'),
  CONSTRAINT auth_consent_attempts_expiry_bounds_chk
    CHECK (
      expires_at > accepted_at
      AND expires_at <= accepted_at + interval '1 hour'
    )
);

CREATE INDEX auth_consent_attempts_phone_accepted_idx
  ON app_private.auth_consent_attempts (phone_e164, accepted_at DESC);

CREATE INDEX auth_consent_attempts_accepted_idx
  ON app_private.auth_consent_attempts (accepted_at DESC);

ALTER TABLE app_private.auth_consent_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.auth_consent_attempts
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Verified User Consent Evidence (app_private.user_consent_records)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.user_consent_records (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  auth_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  consent_attempt_id uuid NOT NULL UNIQUE
    REFERENCES app_private.auth_consent_attempts(id) ON DELETE RESTRICT,
  verified_phone_e164 text NOT NULL,
  consent_category text NOT NULL,
  terms_version text NOT NULL,
  privacy_version text NOT NULL,
  pre_auth_accepted_at timestamptz NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT user_consent_records_phone_chk
    CHECK (verified_phone_e164 ~ '^\+91[6-9][0-9]{9}\Z'),
  CONSTRAINT user_consent_records_category_chk
    CHECK (consent_category IN ('auth_otp_terms_privacy')),
  CONSTRAINT user_consent_records_terms_ver_chk
    CHECK (terms_version ~ '^[a-zA-Z0-9._-]{1,40}\Z'),
  CONSTRAINT user_consent_records_privacy_ver_chk
    CHECK (privacy_version ~ '^[a-zA-Z0-9._-]{1,40}\Z'),
  CONSTRAINT user_consent_records_chronology_chk
    CHECK (linked_at >= pre_auth_accepted_at)
);

CREATE INDEX user_consent_records_user_linked_idx
  ON app_private.user_consent_records (auth_user_id, linked_at DESC, id DESC);

CREATE INDEX user_consent_records_phone_linked_idx
  ON app_private.user_consent_records (verified_phone_e164, linked_at DESC);

ALTER TABLE app_private.user_consent_records ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.user_consent_records
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Append-Only & Trusted-Context Guard Triggers (app_private)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_auth_consent_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct insertion into consent evidence tables is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.auth_consent_write_contexts AS ctx
    WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
      AND ctx.backend_pid = pg_catalog.pg_backend_pid()
  ) THEN
    RAISE EXCEPTION 'Consent evidence writes must execute through Stage 17 RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_auth_consent_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_auth_consent_insert()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.guard_auth_consent_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Consent evidence tables are strictly append-only and cannot be updated or deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_auth_consent_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_auth_consent_immutable()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_auth_consent_attempts_insert_trg
  ON app_private.auth_consent_attempts;
CREATE TRIGGER guard_auth_consent_attempts_insert_trg
  BEFORE INSERT ON app_private.auth_consent_attempts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_auth_consent_insert();

DROP TRIGGER IF EXISTS guard_auth_consent_attempts_immutable_trg
  ON app_private.auth_consent_attempts;
CREATE TRIGGER guard_auth_consent_attempts_immutable_trg
  BEFORE UPDATE OR DELETE ON app_private.auth_consent_attempts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_auth_consent_immutable();

DROP TRIGGER IF EXISTS guard_user_consent_records_insert_trg
  ON app_private.user_consent_records;
CREATE TRIGGER guard_user_consent_records_insert_trg
  BEFORE INSERT ON app_private.user_consent_records
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_auth_consent_insert();

DROP TRIGGER IF EXISTS guard_user_consent_records_immutable_trg
  ON app_private.user_consent_records;
CREATE TRIGGER guard_user_consent_records_immutable_trg
  BEFORE UPDATE OR DELETE ON app_private.user_consent_records
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_auth_consent_immutable();

-- ----------------------------------------------------------------------------
-- 5. Public RPC A: record_pre_auth_consent (anon & authenticated)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_pre_auth_consent(
  p_phone text,
  p_consent_accepted boolean,
  p_terms_version text,
  p_privacy_version text,
  p_consent_category text DEFAULT 'auth_otp_terms_privacy',
  p_platform text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_phone_e164 text;
  v_terms_version text;
  v_privacy_version text;
  v_category text;
  v_platform text;
  v_now timestamptz := pg_catalog.now();
  v_expires_at timestamptz;
  v_recent_phone_count bigint;
  v_daily_phone_count bigint;
  v_global_burst_count bigint;
  v_claim_secret text;
  v_claim_hash text;
  v_consent_id uuid;
  v_client_context jsonb;
BEGIN
  IF p_consent_accepted IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Explicit acceptance of Terms of Service and Privacy Policy is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_phone_e164 := app_private.normalize_indian_e164_phone(p_phone);
  IF v_phone_e164 IS NULL THEN
    RAISE EXCEPTION 'Enter a valid 10-digit Indian mobile number (+91)'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_terms_version IS NULL OR p_terms_version ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Valid terms_version is required'
      USING ERRCODE = 'check_violation';
  END IF;
  v_terms_version := pg_catalog.btrim(p_terms_version);
  IF v_terms_version !~ '^[a-zA-Z0-9._-]{1,40}\Z' THEN
    RAISE EXCEPTION 'Valid terms_version is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_privacy_version IS NULL OR p_privacy_version ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Valid privacy_version is required'
      USING ERRCODE = 'check_violation';
  END IF;
  v_privacy_version := pg_catalog.btrim(p_privacy_version);
  IF v_privacy_version !~ '^[a-zA-Z0-9._-]{1,40}\Z' THEN
    RAISE EXCEPTION 'Valid privacy_version is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_consent_category IS NULL OR p_consent_category ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Valid consent_category is required'
      USING ERRCODE = 'check_violation';
  END IF;
  v_category := pg_catalog.btrim(p_consent_category);
  IF v_category NOT IN ('auth_otp_terms_privacy') THEN
    RAISE EXCEPTION 'Unsupported consent_category'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_platform IS NOT NULL THEN
    IF p_platform ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'Invalid platform value'
        USING ERRCODE = 'check_violation';
    END IF;
    v_platform := NULLIF(pg_catalog.btrim(p_platform), '');
    IF v_platform IS NOT NULL AND v_platform NOT IN ('android', 'ios', 'web') THEN
      RAISE EXCEPTION 'Unsupported platform value'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Serialize consent rate-limit enforcement per normalized phone number.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_phone_e164, 1701)
  );

  SELECT pg_catalog.count(*)
  INTO v_recent_phone_count
  FROM app_private.auth_consent_attempts AS aca
  WHERE aca.phone_e164 = v_phone_e164
    AND aca.accepted_at >= (v_now - interval '10 minutes');

  IF v_recent_phone_count >= 6 THEN
    RAISE EXCEPTION 'Too many verification requests. Please wait a few minutes before trying again.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT pg_catalog.count(*)
  INTO v_daily_phone_count
  FROM app_private.auth_consent_attempts AS aca
  WHERE aca.phone_e164 = v_phone_e164
    AND aca.accepted_at >= (v_now - interval '24 hours');

  IF v_daily_phone_count >= 25 THEN
    RAISE EXCEPTION 'Too many verification requests today. Please try again later.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT pg_catalog.count(*)
  INTO v_global_burst_count
  FROM app_private.auth_consent_attempts AS aca
  WHERE aca.accepted_at >= (v_now - interval '1 minute');

  IF v_global_burst_count >= 200 THEN
    RAISE EXCEPTION 'Verification service is busy. Please try again shortly.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_claim_secret := 'binro_cns_' || pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  v_claim_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_claim_secret, 'UTF8')),
    'hex'
  );
  v_expires_at := v_now + interval '30 minutes';
  v_client_context := pg_catalog.jsonb_strip_nulls(
    pg_catalog.jsonb_build_object(
      'flow', 'unified_phone_otp',
      'platform', v_platform
    )
  );

  INSERT INTO app_private.auth_consent_write_contexts (
    transaction_xid,
    backend_pid
  )
  VALUES (
    pg_catalog.pg_current_xact_id(),
    pg_catalog.pg_backend_pid()
  )
  ON CONFLICT (transaction_xid, backend_pid) DO NOTHING;

  INSERT INTO app_private.auth_consent_attempts (
    phone_e164,
    consent_category,
    terms_version,
    privacy_version,
    consent_accepted,
    claim_token_hash,
    client_context,
    accepted_at,
    expires_at
  )
  VALUES (
    v_phone_e164,
    v_category,
    v_terms_version,
    v_privacy_version,
    true,
    v_claim_hash,
    v_client_context,
    v_now,
    v_expires_at
  )
  RETURNING id INTO v_consent_id;

  DELETE FROM app_private.auth_consent_write_contexts
  WHERE transaction_xid = pg_catalog.pg_current_xact_id()
    AND backend_pid = pg_catalog.pg_backend_pid();

  -- Generic response payload revealing zero account-existence state.
  RETURN pg_catalog.jsonb_build_object(
    'consent_id', v_consent_id,
    'claim_secret', v_claim_secret,
    'consent_category', v_category,
    'terms_version', v_terms_version,
    'privacy_version', v_privacy_version,
    'accepted_at', v_now,
    'expires_at', v_expires_at
  );
EXCEPTION
  WHEN OTHERS THEN
    DELETE FROM app_private.auth_consent_write_contexts
    WHERE transaction_xid = pg_catalog.pg_current_xact_id()
      AND backend_pid = pg_catalog.pg_backend_pid();
    RAISE;
END;
$$;

ALTER FUNCTION public.record_pre_auth_consent(text, boolean, text, text, text, text)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_pre_auth_consent(text, boolean, text, text, text, text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_pre_auth_consent(text, boolean, text, text, text, text)
  TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. Public RPC B: link_verified_auth_consent (authenticated only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.link_verified_auth_consent(
  p_consent_id uuid,
  p_claim_secret text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_auth_phone text;
  v_phone_confirmed_at timestamptz;
  v_deleted_at timestamptz;
  v_verified_phone text;

  v_clean_secret text;
  v_claim_hash text;
  v_now timestamptz := pg_catalog.now();

  v_attempt app_private.auth_consent_attempts%ROWTYPE;
  v_existing app_private.user_consent_records%ROWTYPE;
  v_record_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_consent_id IS NULL THEN
    RAISE EXCEPTION 'consent_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_claim_secret IS NULL OR p_claim_secret ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Valid consent verification token is required'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_secret := NULLIF(pg_catalog.btrim(p_claim_secret), '');
  IF v_clean_secret IS NULL OR pg_catalog.char_length(v_clean_secret) > 128 THEN
    RAISE EXCEPTION 'Valid consent verification token is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT u.phone, u.phone_confirmed_at, u.deleted_at
  INTO v_auth_phone, v_phone_confirmed_at, v_deleted_at
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND OR v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Authenticated user record does not exist'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_phone_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verified phone number is required to link consent'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_verified_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_verified_phone IS NULL THEN
    RAISE EXCEPTION 'Verified Indian mobile number (+91) is required to link consent'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_claim_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_clean_secret, 'UTF8')),
    'hex'
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_consent_id::text, 1702)
  );

  SELECT aca.*
  INTO v_attempt
  FROM app_private.auth_consent_attempts AS aca
  WHERE aca.id = p_consent_id
  FOR SHARE;

  IF NOT FOUND OR v_attempt.claim_token_hash IS DISTINCT FROM v_claim_hash THEN
    RAISE EXCEPTION 'Consent reference could not be verified'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ucr.*
  INTO v_existing
  FROM app_private.user_consent_records AS ucr
  WHERE ucr.consent_attempt_id = p_consent_id;

  IF FOUND THEN
    IF v_existing.auth_user_id <> v_caller_id THEN
      RAISE EXCEPTION 'Consent reference is already associated with another account'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'consent_record_id', v_existing.id,
      'consent_attempt_id', v_existing.consent_attempt_id,
      'auth_user_id', v_existing.auth_user_id,
      'consent_category', v_existing.consent_category,
      'terms_version', v_existing.terms_version,
      'privacy_version', v_existing.privacy_version,
      'pre_auth_accepted_at', v_existing.pre_auth_accepted_at,
      'linked_at', v_existing.linked_at,
      'idempotent_replay', true
    );
  END IF;

  IF v_attempt.expires_at <= v_now THEN
    RAISE EXCEPTION 'Consent verification window has expired'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_attempt.phone_e164 IS DISTINCT FROM v_verified_phone THEN
    RAISE EXCEPTION 'Consent mobile number does not match verified account number'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO app_private.auth_consent_write_contexts (
    transaction_xid,
    backend_pid
  )
  VALUES (
    pg_catalog.pg_current_xact_id(),
    pg_catalog.pg_backend_pid()
  )
  ON CONFLICT (transaction_xid, backend_pid) DO NOTHING;

  INSERT INTO app_private.user_consent_records (
    auth_user_id,
    consent_attempt_id,
    verified_phone_e164,
    consent_category,
    terms_version,
    privacy_version,
    pre_auth_accepted_at,
    linked_at
  )
  VALUES (
    v_caller_id,
    v_attempt.id,
    v_verified_phone,
    v_attempt.consent_category,
    v_attempt.terms_version,
    v_attempt.privacy_version,
    v_attempt.accepted_at,
    v_now
  )
  RETURNING id INTO v_record_id;

  DELETE FROM app_private.auth_consent_write_contexts
  WHERE transaction_xid = pg_catalog.pg_current_xact_id()
    AND backend_pid = pg_catalog.pg_backend_pid();

  RETURN pg_catalog.jsonb_build_object(
    'consent_record_id', v_record_id,
    'consent_attempt_id', v_attempt.id,
    'auth_user_id', v_caller_id,
    'consent_category', v_attempt.consent_category,
    'terms_version', v_attempt.terms_version,
    'privacy_version', v_attempt.privacy_version,
    'pre_auth_accepted_at', v_attempt.accepted_at,
    'linked_at', v_now,
    'idempotent_replay', false
  );
EXCEPTION
  WHEN OTHERS THEN
    DELETE FROM app_private.auth_consent_write_contexts
    WHERE transaction_xid = pg_catalog.pg_current_xact_id()
      AND backend_pid = pg_catalog.pg_backend_pid();
    RAISE;
END;
$$;

ALTER FUNCTION public.link_verified_auth_consent(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.link_verified_auth_consent(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_verified_auth_consent(uuid, text)
  TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Public RPC C: get_my_consent_records (authenticated only, own history)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_my_consent_records()
RETURNS TABLE (
  id uuid,
  consent_category text,
  terms_version text,
  privacy_version text,
  pre_auth_accepted_at timestamptz,
  linked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT
    ucr.id,
    ucr.consent_category,
    ucr.terms_version,
    ucr.privacy_version,
    ucr.pre_auth_accepted_at,
    ucr.linked_at
  FROM app_private.user_consent_records AS ucr
  WHERE ucr.auth_user_id = v_caller_id
  ORDER BY ucr.linked_at DESC, ucr.id DESC;
END;
$$;

ALTER FUNCTION public.get_my_consent_records() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_consent_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_consent_records() TO authenticated;
