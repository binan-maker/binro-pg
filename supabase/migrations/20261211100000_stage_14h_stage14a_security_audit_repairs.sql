-- ============================================================================
-- BinRo PG — Stage 14H: Forward-Only Stage 14A Security, Correctness &
--                      PostgreSQL 15/17 Audit Remediation
-- ============================================================================
-- Applies after: 20261210130000_stage_16a1_read_rpcs.sql
--
-- Remediates all genuine security, authorization, validation, concurrency,
-- data-integrity, and PostgreSQL 15/17 compatibility findings identified during
-- the full audit of `20261209100000_stage_14a_admin_businesses_pending_owners.sql`:
--
--   1. Admin Auth & Role Separation:
--      - Enforce strict JWT claim validation in
--        `app_private.require_active_internal_admin(uuid)`: reject missing,
--        blank, malformed, non-object, empty-object (`{}`), and non-`service_role`
--        `request.jwt.claims` (accepting only an explicit `service_role` JSON
--        object role claim for API execution), and preserve unqualified
--        `NULLIF` normalization helpers.
--      - Provide a separate, narrowly controlled trusted DB-only execution
--        mechanism (`app_private.trusted_db_admin_execution_contexts` +
--        `postgres`-only `app_private.begin_trusted_db_admin_execution(uuid, text)`
--        / `end_trusted_db_admin_execution()`) requiring `session_user = 'postgres'`,
--        zero JWT claims, an explicit reason, and exact transaction/PID/admin
--        binding (never silently accepting missing JWT claims).
--      - Enforce `app_private.require_active_platform_admin(p_admin_id, false)`
--        (`role = 'platform_admin'`) on all 6 Stage 14A privileged write RPCs
--        so `support_admin` cannot mutate businesses, wardens, or pending
--        registrations.
--      - Explicitly revoke privileges on `app_private.internal_admins`,
--        `app_private.platform_audit_logs`, `app_private` context tables, and
--        all `app_private` helper/trigger functions from `PUBLIC`, `anon`,
--        `authenticated`, and `service_role`.
--
--   2. GUC Spoofing Elimination (Transaction-Scoped Private Context Tables):
--      - Add `app_private.platform_audit_write_contexts` and
--        `app_private.business_property_write_contexts` (keyed by
--        `(transaction_xid, backend_pid)` with `current_user = 'postgres'`
--        guards).
--      - Remove reliance on client-spoofable session GUCs
--        (`app_private.skip_auto_business_link`,
--         `app_private.allow_pending_owner_property`,
--         `app_private.business_write_in_progress`,
--         `app_private.pending_owner_write_in_progress`,
--         `app_private.platform_audit_write`) across Stage 14A triggers/RPCs
--        and Stage 16's `create_operator_managed_business` (closing the
--        unlinked free-forever subscription & suspension bypass).
--
--   3. Audit Log Secret-Key & Actor Integrity:
--      - Add `IMMUTABLE` recursive JSONB secret-key scanner
--        `app_private.jsonb_contains_forbidden_secret_key(jsonb)` inspecting
--        nested objects/arrays across `metadata`, `previous_state`, and
--        `new_state`.
--      - Tighten `platform_audit_actor_coherent_chk`, validate `reason` length
--        & control characters, and add `platform_audit_logs_actor_admin_idx`.
--
--   4. Businesses, Business-Properties & Pending-Owner Hardening:
--      - Fix `app_private.ensure_property_business_link()` to exclude
--        `status = 'archived'` businesses, serialize per-owner via advisory
--        lock, and ignore spoofable GUCs.
--      - Add cross-table owner coherence trigger on `public.business_properties`.
--      - Restrict `authenticated` `SELECT` on `public.pending_owner_registrations`
--        to safe owner-visible columns only (hiding `notes`,
--        `created_by_admin_id`, `cancelled_by_admin_id`,
--        `rejection_or_cancel_reason`).
--      - Enforce `u.deleted_at IS NULL` and `u.phone_confirmed_at IS NOT NULL`
--        on pending-owner OTP claims/rejections and admin warden assignment.
--      - Fix 3-valued logic `NULL` PIN bypass in
--        `public.admin_add_property_to_business`, enforce `\Z` regex anchors,
--        NBSP-aware trimming, `[[:cntrl:]]` checks, top-down locking, and
--        lifecycle state-machine guards across all Stage 14A RPCs.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Close Residual `app_private` ACL Exposures to `service_role`
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE app_private.internal_admins
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE app_private.platform_audit_logs
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION app_private.normalize_indian_e164_phone(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.require_active_internal_admin(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.append_platform_audit_log(
  text, uuid, uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, text, jsonb
) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.guard_platform_audit_insert()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.guard_platform_audit_immutable()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.guard_property_null_owner_write()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.guard_business_table_write()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.ensure_property_business_link()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION app_private.guard_pending_owner_registration_write()
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Trusted DB-Only Admin Context, Internal Admin Auth & Verified Phone Helpers
-- ----------------------------------------------------------------------------

-- Narrowly controlled trusted database-only execution mechanism:
--   - Usable ONLY from a direct `postgres` session (`session_user = 'postgres'`)
--     with NO active `request.jwt.claims` (never usable over PostgREST).
--   - Requires an explicit transaction-scoped binding to `(xid, pid, admin_id)`
--     and a validated non-empty operational reason.
CREATE TABLE IF NOT EXISTS app_private.trusted_db_admin_execution_contexts (
  transaction_xid xid8 NOT NULL,
  backend_pid integer NOT NULL,
  admin_id uuid NOT NULL REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  operation_reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (transaction_xid, backend_pid),
  CONSTRAINT trusted_db_admin_ctx_reason_valid_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(operation_reason)) > 0
      AND pg_catalog.char_length(operation_reason) <= 500
      AND operation_reason !~ '[[:cntrl:]]'
    )
);

CREATE OR REPLACE FUNCTION app_private.guard_trusted_db_admin_execution_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';
BEGIN
  IF current_user IS DISTINCT FROM 'postgres'
     OR session_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modification of trusted_db_admin_execution_contexts is restricted to postgres DB sessions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NULLIF(
    pg_catalog.regexp_replace(
      COALESCE(pg_catalog.current_setting('request.jwt.claims', true), ''),
      c_ws_trim_pattern,
      '',
      'g'
    ),
    ''
  ) IS NOT NULL THEN
    RAISE EXCEPTION 'Trusted DB-only admin execution context cannot be opened inside JWT claim sessions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR NEW.backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid() THEN
    RAISE EXCEPTION 'Trusted DB-only admin execution context must match active transaction and backend PID'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_trusted_db_admin_execution_context() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_trusted_db_admin_execution_context()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_trusted_db_admin_execution_context_trg
  ON app_private.trusted_db_admin_execution_contexts;
CREATE TRIGGER guard_trusted_db_admin_execution_context_trg
  BEFORE INSERT OR UPDATE OR DELETE ON app_private.trusted_db_admin_execution_contexts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_trusted_db_admin_execution_context();

ALTER TABLE app_private.trusted_db_admin_execution_contexts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.trusted_db_admin_execution_contexts
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.begin_trusted_db_admin_execution(
  p_admin_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_clean_reason text;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  IF session_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Trusted DB-only admin execution context may only be opened by postgres DB sessions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NULLIF(
    pg_catalog.regexp_replace(
      COALESCE(pg_catalog.current_setting('request.jwt.claims', true), ''),
      c_ws_trim_pattern,
      '',
      'g'
    ),
    ''
  ) IS NOT NULL THEN
    RAISE EXCEPTION 'Trusted DB-only admin execution cannot be combined with request.jwt.claims'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_admin_id IS NULL THEN
    RAISE EXCEPTION 'Active internal admin identity is required for trusted DB-only execution'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_reason IS NULL OR p_reason ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Trusted DB-only admin execution requires a valid reason without control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_reason := NULLIF(pg_catalog.regexp_replace(p_reason, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_reason IS NULL OR pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'Trusted DB-only admin execution reason must be between 1 and 500 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.internal_admins AS ia
    WHERE ia.id = p_admin_id
      AND ia.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Internal admin record is missing or inactive'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO app_private.trusted_db_admin_execution_contexts (
    transaction_xid,
    backend_pid,
    admin_id,
    operation_reason
  )
  VALUES (
    v_xid,
    v_pid,
    p_admin_id,
    v_clean_reason
  )
  ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
  SET admin_id = EXCLUDED.admin_id,
      operation_reason = EXCLUDED.operation_reason,
      created_at = pg_catalog.now();
END;
$$;

ALTER FUNCTION app_private.begin_trusted_db_admin_execution(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.begin_trusted_db_admin_execution(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.end_trusted_db_admin_execution()
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF session_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Trusted DB-only admin execution context may only be closed by postgres DB sessions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  DELETE FROM app_private.trusted_db_admin_execution_contexts
  WHERE transaction_xid = pg_catalog.pg_current_xact_id()
    AND backend_pid = pg_catalog.pg_backend_pid();
END;
$$;

ALTER FUNCTION app_private.end_trusted_db_admin_execution() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.end_trusted_db_admin_execution()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.normalize_indian_e164_phone(p_raw_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_compact text;
BEGIN
  IF p_raw_phone IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_raw_phone ~ '[[:cntrl:]]' THEN
    RETURN NULL;
  END IF;

  IF p_raw_phone ~ ('[^0-9+[:space:]' || pg_catalog.chr(160) || '()-]') THEN
    RETURN NULL;
  END IF;

  v_compact := pg_catalog.regexp_replace(
    p_raw_phone,
    '([[:space:]]|' || pg_catalog.chr(160) || '|[()-])+',
    '',
    'g'
  );

  IF v_compact ~ '^\+91[6-9][0-9]{9}\Z' THEN
    RETURN v_compact;
  END IF;

  IF v_compact ~ '^91[6-9][0-9]{9}\Z' THEN
    RETURN '+' || v_compact;
  END IF;

  IF v_compact ~ '^[6-9][0-9]{9}\Z' THEN
    RETURN '+91' || v_compact;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION app_private.normalize_indian_e164_phone(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.normalize_indian_e164_phone(text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.require_active_internal_admin(p_admin_id uuid)
RETURNS app_private.internal_admins
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_raw_claims text;
  v_trimmed_claims text;
  v_claims_json jsonb;
  v_jwt_role text;
  v_admin app_private.internal_admins%ROWTYPE;
BEGIN
  IF p_admin_id IS NULL THEN
    RAISE EXCEPTION 'Active internal admin identity is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_raw_claims := pg_catalog.current_setting('request.jwt.claims', true);
  v_trimmed_claims := NULLIF(
    pg_catalog.regexp_replace(COALESCE(v_raw_claims, ''), c_ws_trim_pattern, '', 'g'),
    ''
  );

  IF v_trimmed_claims IS NULL THEN
    -- Never silently accept missing/blank JWT claims. Only an explicitly opened
    -- transaction-scoped postgres-only context row for (xid, pid, p_admin_id)
    -- is permitted for trusted DB-only execution.
    IF session_user IS DISTINCT FROM 'postgres'
       OR current_user IS DISTINCT FROM 'postgres'
       OR NOT EXISTS (
         SELECT 1
         FROM app_private.trusted_db_admin_execution_contexts AS ctx
         WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
           AND ctx.backend_pid = pg_catalog.pg_backend_pid()
           AND ctx.admin_id = p_admin_id
       ) THEN
      RAISE EXCEPTION 'Internal admin operations require verified service_role JWT claims'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSE
    BEGIN
      v_claims_json := v_trimmed_claims::jsonb;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE EXCEPTION 'Invalid JWT claims context'
          USING ERRCODE = 'insufficient_privilege';
    END;

    IF pg_catalog.jsonb_typeof(v_claims_json) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'JWT claims context must be a JSON object'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF pg_catalog.jsonb_typeof(v_claims_json -> 'role') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Internal admin operations require verified service_role context'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    v_jwt_role := NULLIF(
      pg_catalog.regexp_replace(v_claims_json ->> 'role', c_ws_trim_pattern, '', 'g'),
      ''
    );

    IF v_jwt_role IS DISTINCT FROM 'service_role' THEN
      RAISE EXCEPTION 'Internal admin operations require verified service_role context'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  SELECT ia.*
  INTO v_admin
  FROM app_private.internal_admins AS ia
  WHERE ia.id = p_admin_id
    AND ia.status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Internal admin record is missing or inactive'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN v_admin;
END;
$$;

ALTER FUNCTION app_private.require_active_internal_admin(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.require_active_internal_admin(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.caller_confirmed_indian_phone_e164()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_auth_phone text;
  v_confirmed_at timestamptz;
  v_deleted_at timestamptz;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT u.phone, u.phone_confirmed_at, u.deleted_at
  INTO v_auth_phone, v_confirmed_at, v_deleted_at
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND OR v_confirmed_at IS NULL OR v_deleted_at IS NOT NULL THEN
    RETURN NULL;
  END IF;

  RETURN app_private.normalize_indian_e164_phone(v_auth_phone);
END;
$$;

ALTER FUNCTION app_private.caller_confirmed_indian_phone_e164() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.caller_confirmed_indian_phone_e164()
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION app_private.caller_confirmed_indian_phone_e164() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Private Transaction-Scoped Write Context Tables (Anti-GUC-Spoofing)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.platform_audit_write_contexts (
  transaction_xid xid8 NOT NULL,
  backend_pid integer NOT NULL,
  audit_nonce uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (transaction_xid, backend_pid)
);

CREATE OR REPLACE FUNCTION app_private.guard_platform_audit_write_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modification of platform_audit_write_contexts is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR NEW.backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid() THEN
    RAISE EXCEPTION 'Audit write context must match active transaction and backend PID'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_platform_audit_write_context() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_platform_audit_write_context()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_platform_audit_write_context_trg ON app_private.platform_audit_write_contexts;
CREATE TRIGGER guard_platform_audit_write_context_trg
  BEFORE INSERT OR UPDATE OR DELETE ON app_private.platform_audit_write_contexts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_platform_audit_write_context();

ALTER TABLE app_private.platform_audit_write_contexts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.platform_audit_write_contexts
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS app_private.business_property_write_contexts (
  transaction_xid xid8 NOT NULL,
  backend_pid integer NOT NULL,
  allow_business_write boolean NOT NULL DEFAULT false,
  allow_pending_owner_write boolean NOT NULL DEFAULT false,
  allow_pending_owner_property boolean NOT NULL DEFAULT false,
  skip_auto_business_link boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (transaction_xid, backend_pid)
);

CREATE OR REPLACE FUNCTION app_private.guard_business_property_write_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modification of business_property_write_contexts is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR NEW.backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid() THEN
    RAISE EXCEPTION 'Business/property write context must match active transaction and backend PID'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_business_property_write_context() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_business_property_write_context()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_business_property_write_context_trg ON app_private.business_property_write_contexts;
CREATE TRIGGER guard_business_property_write_context_trg
  BEFORE INSERT OR UPDATE OR DELETE ON app_private.business_property_write_contexts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_business_property_write_context();

ALTER TABLE app_private.business_property_write_contexts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.business_property_write_contexts
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Platform Audit Log Recursive Secret Scanner, Constraints & Guards
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.jsonb_contains_forbidden_secret_key(p_value jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
DECLARE
  v_queue jsonb[] := ARRAY[p_value];
  v_idx integer := 1;
  v_curr jsonb;
  v_type text;
  v_kv RECORD;
  v_elem jsonb;
BEGIN
  WHILE v_idx <= COALESCE(pg_catalog.array_length(v_queue, 1), 0) LOOP
    v_curr := v_queue[v_idx];
    v_idx := v_idx + 1;
    v_type := pg_catalog.jsonb_typeof(v_curr);

    IF v_type = 'object' THEN
      FOR v_kv IN
        SELECT key, value
        FROM pg_catalog.jsonb_each(v_curr)
      LOOP
        IF pg_catalog.lower(pg_catalog.btrim(v_kv.key)) = ANY (ARRAY[
          'token',
          'raw_token',
          'token_hash',
          'access_token',
          'refresh_token',
          'id_token',
          'auth_token',
          'session_token',
          'bearer_token',
          'password',
          'passcode',
          'otp',
          'otp_code',
          'secret',
          'secret_key',
          'service_role_key',
          'supabase_service_role_key',
          'anon_key',
          'api_key',
          'private_key',
          'authorization'
        ]) THEN
          RETURN true;
        END IF;

        IF pg_catalog.jsonb_typeof(v_kv.value) IN ('object', 'array') THEN
          v_queue := pg_catalog.array_append(v_queue, v_kv.value);
        END IF;
      END LOOP;
    ELSIF v_type = 'array' THEN
      FOR v_elem IN
        SELECT value
        FROM pg_catalog.jsonb_array_elements(v_curr)
      LOOP
        IF pg_catalog.jsonb_typeof(v_elem) IN ('object', 'array') THEN
          v_queue := pg_catalog.array_append(v_queue, v_elem);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  RETURN false;
END;
$$;

ALTER FUNCTION app_private.jsonb_contains_forbidden_secret_key(jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.jsonb_contains_forbidden_secret_key(jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE app_private.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_actor_coherent_chk;

ALTER TABLE app_private.platform_audit_logs
  ADD CONSTRAINT platform_audit_actor_coherent_chk
  CHECK (
    (actor_type = 'internal_admin' AND actor_admin_id IS NOT NULL)
    OR (actor_type = 'owner' AND actor_user_id IS NOT NULL AND actor_admin_id IS NULL)
    OR (actor_type = 'system' AND actor_admin_id IS NULL AND actor_user_id IS NULL)
  );

ALTER TABLE app_private.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_no_secret_keys_chk;

ALTER TABLE app_private.platform_audit_logs
  ADD CONSTRAINT platform_audit_no_secret_keys_chk
  CHECK (
    NOT app_private.jsonb_contains_forbidden_secret_key(metadata)
    AND NOT COALESCE(app_private.jsonb_contains_forbidden_secret_key(previous_state), false)
    AND NOT COALESCE(app_private.jsonb_contains_forbidden_secret_key(new_state), false)
  );

ALTER TABLE app_private.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_reason_valid_chk;

ALTER TABLE app_private.platform_audit_logs
  ADD CONSTRAINT platform_audit_reason_valid_chk
  CHECK (
    reason IS NULL
    OR (
      pg_catalog.char_length(pg_catalog.btrim(reason)) > 0
      AND pg_catalog.char_length(reason) <= 500
      AND reason !~ '[[:cntrl:]]'
    )
  );

CREATE INDEX IF NOT EXISTS platform_audit_logs_actor_admin_idx
  ON app_private.platform_audit_logs (actor_admin_id, created_at DESC, id DESC)
  WHERE actor_admin_id IS NOT NULL;

CREATE OR REPLACE FUNCTION app_private.guard_platform_audit_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct insertion into platform_audit_logs is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.platform_audit_write_contexts AS ctx
    WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
      AND ctx.backend_pid = pg_catalog.pg_backend_pid()
  ) THEN
    RAISE EXCEPTION 'Platform audit writes must execute through app_private.append_platform_audit_log()'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id() THEN
    RAISE EXCEPTION 'Audit log transaction_xid must match active transaction'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_platform_audit_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_platform_audit_insert()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.append_platform_audit_log(
  p_entity_type text,
  p_entity_id uuid,
  p_business_id uuid,
  p_property_id uuid,
  p_action text,
  p_actor_type text,
  p_actor_admin_id uuid DEFAULT NULL,
  p_actor_user_id uuid DEFAULT NULL,
  p_previous_state jsonb DEFAULT NULL,
  p_new_state jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_audit_id uuid;
  v_safe_metadata jsonb := COALESCE(p_metadata, '{}'::jsonb);
  v_clean_reason text;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
  v_had_ctx boolean := false;
BEGIN
  IF p_entity_type IS NULL OR p_entity_id IS NULL OR p_action IS NULL OR p_actor_type IS NULL THEN
    RAISE EXCEPTION 'entity_type, entity_id, action, and actor_type are required for audit logging'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_reason IS NOT NULL AND p_reason ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Audit reason contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_reason := NULLIF(pg_catalog.regexp_replace(p_reason, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_reason IS NOT NULL AND pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'Audit reason must be 500 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF app_private.jsonb_contains_forbidden_secret_key(v_safe_metadata)
     OR COALESCE(app_private.jsonb_contains_forbidden_secret_key(p_previous_state), false)
     OR COALESCE(app_private.jsonb_contains_forbidden_secret_key(p_new_state), false) THEN
    RAISE EXCEPTION 'Platform audit log payloads cannot contain secret or credential keys'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM app_private.platform_audit_write_contexts AS ctx
    WHERE ctx.transaction_xid = v_xid
      AND ctx.backend_pid = v_pid
  )
  INTO v_had_ctx;

  IF NOT v_had_ctx THEN
    INSERT INTO app_private.platform_audit_write_contexts (transaction_xid, backend_pid)
    VALUES (v_xid, v_pid);
  END IF;

  INSERT INTO app_private.platform_audit_logs (
    entity_type,
    entity_id,
    business_id,
    property_id,
    action,
    actor_type,
    actor_admin_id,
    actor_user_id,
    previous_state,
    new_state,
    reason,
    metadata
  )
  VALUES (
    p_entity_type,
    p_entity_id,
    p_business_id,
    p_property_id,
    p_action,
    p_actor_type,
    p_actor_admin_id,
    p_actor_user_id,
    p_previous_state,
    p_new_state,
    v_clean_reason,
    v_safe_metadata
  )
  RETURNING id INTO v_audit_id;

  IF NOT v_had_ctx THEN
    DELETE FROM app_private.platform_audit_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  END IF;

  RETURN v_audit_id;
EXCEPTION
  WHEN OTHERS THEN
    IF NOT v_had_ctx THEN
      DELETE FROM app_private.platform_audit_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
    END IF;
    RAISE;
END;
$$;

ALTER FUNCTION app_private.append_platform_audit_log(
  text, uuid, uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, text, jsonb
) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.append_platform_audit_log(
  text, uuid, uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, text, jsonb
) FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. Context-Verified Guards for `properties`, `businesses`,
--    `business_properties` & `pending_owner_registrations`
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_property_null_owner_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.owner_user_id IS NULL THEN
    IF current_user IS DISTINCT FROM 'postgres'
       OR NOT EXISTS (
         SELECT 1
         FROM app_private.business_property_write_contexts AS ctx
         WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
           AND ctx.backend_pid = pg_catalog.pg_backend_pid()
           AND ctx.allow_pending_owner_property = true
       ) THEN
      RAISE EXCEPTION 'Unowned properties may only be created through pending owner registration RPCs'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_null_owner_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_null_owner_write()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.guard_business_table_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modifications to businesses are not permitted; use approved RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT (
    EXISTS (
      SELECT 1
      FROM app_private.business_property_write_contexts AS ctx
      WHERE ctx.transaction_xid = v_xid
        AND ctx.backend_pid = v_pid
        AND ctx.allow_business_write = true
    )
    OR (
      TG_TABLE_NAME = 'businesses'
      AND TG_OP = 'UPDATE'
      AND EXISTS (
        SELECT 1
        FROM app_private.ownership_transfer_contexts AS otc
        WHERE otc.transaction_xid = v_xid
          AND otc.backend_pid = v_pid
          AND otc.business_id = OLD.id
      )
    )
  ) THEN
    RAISE EXCEPTION 'Business modifications must execute through approved RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_business_table_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_business_table_write()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.guard_business_property_owner_coherence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_prop_owner uuid;
  v_biz_owner uuid;
BEGIN
  SELECT p.owner_user_id
  INTO v_prop_owner
  FROM public.properties AS p
  WHERE p.id = NEW.property_id;

  SELECT b.owner_user_id
  INTO v_biz_owner
  FROM public.businesses AS b
  WHERE b.id = NEW.business_id;

  IF v_prop_owner IS DISTINCT FROM v_biz_owner THEN
    RAISE EXCEPTION 'Property owner and linked business owner must match'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_business_property_owner_coherence() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_business_property_owner_coherence()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_business_property_owner_coherence_trg ON public.business_properties;
CREATE TRIGGER guard_business_property_owner_coherence_trg
  BEFORE INSERT OR UPDATE ON public.business_properties
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_business_property_owner_coherence();

CREATE OR REPLACE FUNCTION app_private.ensure_property_business_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
  v_prev_ctx app_private.business_property_write_contexts%ROWTYPE;
  v_had_ctx boolean := false;
  v_business_id uuid;
  v_biz_name text;
BEGIN
  -- Honor skip ONLY when set via non-spoofable private transaction context;
  -- ignore client-settable `app_private.skip_auto_business_link` GUCs.
  IF EXISTS (
    SELECT 1
    FROM app_private.business_property_write_contexts AS ctx
    WHERE ctx.transaction_xid = v_xid
      AND ctx.backend_pid = v_pid
      AND ctx.skip_auto_business_link = true
  ) THEN
    RETURN NEW;
  END IF;

  IF NEW.owner_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.business_properties AS bp
    WHERE bp.property_id = NEW.id
  ) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(NEW.owner_user_id::text, 1410)
  );

  SELECT b.id
  INTO v_business_id
  FROM public.businesses AS b
  WHERE b.owner_user_id = NEW.owner_user_id
    AND b.status <> 'archived'
  ORDER BY (b.status = 'active') DESC, b.created_at ASC, b.id ASC
  LIMIT 1;

  SELECT ctx.*
  INTO v_prev_ctx
  FROM app_private.business_property_write_contexts AS ctx
  WHERE ctx.transaction_xid = v_xid
    AND ctx.backend_pid = v_pid;
  v_had_ctx := FOUND;

  INSERT INTO app_private.business_property_write_contexts (
    transaction_xid,
    backend_pid,
    allow_business_write,
    allow_pending_owner_write,
    allow_pending_owner_property,
    skip_auto_business_link
  )
  VALUES (v_xid, v_pid, true, false, false, false)
  ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
  SET allow_business_write = true;

  IF v_business_id IS NULL THEN
    v_biz_name := COALESCE(
      NULLIF(
        pg_catalog.regexp_replace(pg_catalog.left(NEW.name, 140), c_ws_trim_pattern, '', 'g'),
        ''
      ),
      'PG Business'
    );

    INSERT INTO public.businesses (
      name,
      status,
      owner_user_id,
      onboarding_status,
      created_by_user_id,
      claimed_at
    )
    VALUES (
      v_biz_name,
      'active',
      NEW.owner_user_id,
      'accepted',
      NEW.owner_user_id,
      pg_catalog.now()
    )
    RETURNING id INTO v_business_id;
  END IF;

  INSERT INTO public.business_properties (property_id, business_id)
  VALUES (NEW.id, v_business_id)
  ON CONFLICT (property_id) DO NOTHING;

  IF v_had_ctx THEN
    UPDATE app_private.business_property_write_contexts
    SET allow_business_write = v_prev_ctx.allow_business_write
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  ELSE
    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  END IF;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    IF v_had_ctx THEN
      UPDATE app_private.business_property_write_contexts
      SET allow_business_write = v_prev_ctx.allow_business_write
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
    ELSE
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
    END IF;
    RAISE;
END;
$$;

ALTER FUNCTION app_private.ensure_property_business_link() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.ensure_property_business_link()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.guard_pending_owner_registration_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modifications to pending_owner_registrations are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.business_property_write_contexts AS ctx
    WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
      AND ctx.backend_pid = pg_catalog.pg_backend_pid()
      AND ctx.allow_pending_owner_write = true
  ) THEN
    RAISE EXCEPTION 'Pending owner registrations must execute through approved onboarding RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.business_id IS DISTINCT FROM NEW.business_id
       OR OLD.pending_phone_e164 IS DISTINCT FROM NEW.pending_phone_e164
       OR OLD.created_by_admin_id IS DISTINCT FROM NEW.created_by_admin_id
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Pending owner registration identity, business, phone, and creator are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status IN ('accepted', 'rejected', 'cancelled') THEN
      RAISE EXCEPTION 'Terminal pending owner registration status (%) cannot be modified', OLD.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'pending_verification'
       AND NEW.status NOT IN ('onboarding_sent', 'verified', 'accepted', 'rejected', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid pending owner transition from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'onboarding_sent'
       AND NEW.status NOT IN ('verified', 'accepted', 'rejected', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid pending owner transition from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'verified'
       AND NEW.status NOT IN ('accepted', 'rejected', 'cancelled') THEN
      RAISE EXCEPTION 'Invalid pending owner transition from % to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_pending_owner_registration_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_pending_owner_registration_write()
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. Pending Owner Table Constraints & Column-Level `SELECT` Hardening
-- ----------------------------------------------------------------------------

ALTER TABLE public.pending_owner_registrations
  DROP CONSTRAINT IF EXISTS pending_owner_reg_phone_indian_e164_chk;

ALTER TABLE public.pending_owner_registrations
  ADD CONSTRAINT pending_owner_reg_phone_indian_e164_chk
  CHECK (pending_phone_e164 ~ '^\+91[6-9][0-9]{9}\Z');

ALTER TABLE public.pending_owner_registrations
  DROP CONSTRAINT IF EXISTS pending_owner_reg_notes_valid_chk;

ALTER TABLE public.pending_owner_registrations
  ADD CONSTRAINT pending_owner_reg_notes_valid_chk
  CHECK (
    notes IS NULL
    OR (
      pg_catalog.char_length(pg_catalog.btrim(notes)) > 0
      AND pg_catalog.char_length(notes) <= 1000
      AND pg_catalog.regexp_replace(notes, pg_catalog.chr(10) || '|' || pg_catalog.chr(13), '', 'g') !~ '[[:cntrl:]]'
    )
  );

ALTER TABLE public.pending_owner_registrations
  DROP CONSTRAINT IF EXISTS pending_owner_reg_reason_valid_chk;

ALTER TABLE public.pending_owner_registrations
  ADD CONSTRAINT pending_owner_reg_reason_valid_chk
  CHECK (
    rejection_or_cancel_reason IS NULL
    OR (
      pg_catalog.char_length(pg_catalog.btrim(rejection_or_cancel_reason)) > 0
      AND pg_catalog.char_length(rejection_or_cancel_reason) <= 500
      AND rejection_or_cancel_reason !~ '[[:cntrl:]]'
    )
  );

-- Never expose `notes`, `created_by_admin_id`, `cancelled_by_admin_id`, or
-- `rejection_or_cancel_reason` via direct `authenticated` SELECT.
REVOKE SELECT ON TABLE public.pending_owner_registrations FROM authenticated;
GRANT SELECT (
  id,
  business_id,
  pending_phone_e164,
  pending_owner_name,
  status,
  onboarding_channel,
  onboarding_sent_at,
  verified_at,
  accepted_at,
  rejected_at,
  cancelled_at,
  claimed_by_user_id,
  created_at,
  updated_at
) ON TABLE public.pending_owner_registrations TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Corrected Internal Admin Write RPCs (`platform_admin` + Full Validation)
-- ----------------------------------------------------------------------------

-- 7a. Admin: create business + initial property + pending owner (+ optional active warden)
CREATE OR REPLACE FUNCTION public.admin_create_business_with_owner(
  p_admin_id uuid,
  p_business_name text,
  p_property_name text,
  p_address_line text,
  p_city text,
  p_state text,
  p_postal_code text,
  p_pending_owner_phone text,
  p_pending_owner_name text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_locality text DEFAULT NULL,
  p_initial_warden_user_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_admin app_private.internal_admins%ROWTYPE;
  v_business_name text;
  v_legal_name text;
  v_property_name text;
  v_address_line text;
  v_locality text;
  v_city text;
  v_state text;
  v_postal_code text;
  v_owner_phone text;
  v_owner_name text;
  v_notes text;
  v_warden_phone text;
  v_warden_confirmed_at timestamptz;
  v_warden_deleted_at timestamptz;
  v_business_id uuid;
  v_property_id uuid;
  v_registration_id uuid;
  v_warden_membership_id uuid;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_business_name IS NULL OR p_business_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'business_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_business_name := NULLIF(pg_catalog.regexp_replace(p_business_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_business_name IS NULL OR pg_catalog.char_length(v_business_name) > 140 THEN
    RAISE EXCEPTION 'business_name must be between 1 and 140 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_legal_name IS NOT NULL AND p_legal_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'legal_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_legal_name := NULLIF(pg_catalog.regexp_replace(p_legal_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_legal_name IS NOT NULL AND pg_catalog.char_length(v_legal_name) > 200 THEN
    RAISE EXCEPTION 'legal_name must be 200 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_property_name IS NULL OR p_property_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'property_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_property_name := NULLIF(pg_catalog.regexp_replace(p_property_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_property_name IS NULL OR pg_catalog.char_length(v_property_name) > 120 THEN
    RAISE EXCEPTION 'property_name must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_address_line IS NULL OR p_address_line ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'address_line is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_address_line := NULLIF(pg_catalog.regexp_replace(p_address_line, c_ws_trim_pattern, '', 'g'), '');
  IF v_address_line IS NULL OR pg_catalog.char_length(v_address_line) > 240 THEN
    RAISE EXCEPTION 'address_line must be between 1 and 240 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_locality IS NOT NULL AND p_locality ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'locality contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_locality := NULLIF(pg_catalog.regexp_replace(p_locality, c_ws_trim_pattern, '', 'g'), '');
  IF v_locality IS NOT NULL AND pg_catalog.char_length(v_locality) > 120 THEN
    RAISE EXCEPTION 'locality must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_city IS NULL OR p_city ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'city is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_city := NULLIF(pg_catalog.regexp_replace(p_city, c_ws_trim_pattern, '', 'g'), '');
  IF v_city IS NULL OR pg_catalog.char_length(v_city) > 120 THEN
    RAISE EXCEPTION 'city must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_state IS NULL OR p_state ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'state is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_state := NULLIF(pg_catalog.regexp_replace(p_state, c_ws_trim_pattern, '', 'g'), '');
  IF v_state IS NULL OR pg_catalog.char_length(v_state) > 120 THEN
    RAISE EXCEPTION 'state must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_postal_code IS NULL OR p_postal_code ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;
  v_postal_code := NULLIF(pg_catalog.regexp_replace(p_postal_code, c_ws_trim_pattern, '', 'g'), '');
  IF v_postal_code IS NULL OR v_postal_code !~ '^[1-9][0-9]{5}\Z' THEN
    RAISE EXCEPTION 'postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;

  v_owner_phone := app_private.normalize_indian_e164_phone(p_pending_owner_phone);
  IF v_owner_phone IS NULL THEN
    RAISE EXCEPTION 'Valid Indian mobile phone number is required for pending owner'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_pending_owner_name IS NOT NULL AND p_pending_owner_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'pending_owner_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_owner_name := NULLIF(pg_catalog.regexp_replace(p_pending_owner_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_owner_name IS NOT NULL AND pg_catalog.char_length(v_owner_name) > 120 THEN
    RAISE EXCEPTION 'pending_owner_name must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_notes IS NOT NULL
     AND pg_catalog.regexp_replace(p_notes, pg_catalog.chr(10) || '|' || pg_catalog.chr(13), '', 'g') ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'notes contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_notes := NULLIF(pg_catalog.regexp_replace(p_notes, c_ws_trim_pattern, '', 'g'), '');
  IF v_notes IS NOT NULL AND pg_catalog.char_length(v_notes) > 1000 THEN
    RAISE EXCEPTION 'notes must be 1000 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_initial_warden_user_id IS NOT NULL THEN
    SELECT app_private.normalize_indian_e164_phone(u.phone), u.phone_confirmed_at, u.deleted_at
    INTO v_warden_phone, v_warden_confirmed_at, v_warden_deleted_at
    FROM auth.users AS u
    WHERE u.id = p_initial_warden_user_id;

    IF NOT FOUND OR v_warden_deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Initial warden user does not exist or is deleted in auth.users'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_warden_confirmed_at IS NULL OR v_warden_phone IS NULL THEN
      RAISE EXCEPTION 'Initial warden must have a confirmed Indian mobile phone number'
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_warden_phone = v_owner_phone THEN
      RAISE EXCEPTION 'Pending owner phone cannot match assigned initial warden phone (dual-role protection)'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid,
      backend_pid,
      allow_business_write,
      allow_pending_owner_write,
      allow_pending_owner_property,
      skip_auto_business_link
    )
    VALUES (v_xid, v_pid, true, true, true, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true,
        allow_pending_owner_write = true,
        allow_pending_owner_property = true,
        skip_auto_business_link = true;

    INSERT INTO public.businesses (
      name,
      legal_name,
      status,
      owner_user_id,
      onboarding_status,
      created_by_admin_id,
      created_by_user_id
    )
    VALUES (
      v_business_name,
      v_legal_name,
      'pending_owner',
      NULL,
      'pending_verification',
      v_admin.id,
      v_admin.auth_user_id
    )
    RETURNING id INTO v_business_id;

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
      NULL,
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

    INSERT INTO public.business_properties (property_id, business_id)
    VALUES (v_property_id, v_business_id);

    INSERT INTO public.pending_owner_registrations (
      business_id,
      pending_phone_e164,
      pending_owner_name,
      status,
      created_by_admin_id,
      notes
    )
    VALUES (
      v_business_id,
      v_owner_phone,
      v_owner_name,
      'pending_verification',
      v_admin.id,
      v_notes
    )
    RETURNING id INTO v_registration_id;

    IF p_initial_warden_user_id IS NOT NULL THEN
      INSERT INTO public.property_members (
        property_id,
        user_id,
        role,
        status,
        invited_by
      )
      VALUES (
        v_property_id,
        p_initial_warden_user_id,
        'warden',
        'active',
        v_admin.auth_user_id
      )
      RETURNING id INTO v_warden_membership_id;

      PERFORM app_private.append_platform_audit_log(
        'property_member',
        v_warden_membership_id,
        v_business_id,
        v_property_id,
        'warden_assigned_by_admin',
        'internal_admin',
        v_admin.id,
        v_admin.auth_user_id,
        NULL,
        pg_catalog.jsonb_build_object('role', 'warden', 'status', 'active', 'user_id', p_initial_warden_user_id),
        NULL,
        '{}'::jsonb
      );
    END IF;

    PERFORM app_private.append_platform_audit_log(
      'business',
      v_business_id,
      v_business_id,
      v_property_id,
      'business_created',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'status', 'pending_owner',
        'onboarding_status', 'pending_verification',
        'business_name', v_business_name
      ),
      NULL,
      pg_catalog.jsonb_build_object('property_id', v_property_id, 'registration_id', v_registration_id)
    );

    PERFORM app_private.append_platform_audit_log(
      'pending_owner_registration',
      v_registration_id,
      v_business_id,
      v_property_id,
      'pending_owner_created',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'status', 'pending_verification',
        'pending_phone_e164', v_owner_phone
      ),
      NULL,
      '{}'::jsonb
    );

    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', v_business_id,
    'property_id', v_property_id,
    'registration_id', v_registration_id,
    'business_status', 'pending_owner',
    'onboarding_status', 'pending_verification',
    'pending_phone_e164', v_owner_phone,
    'initial_warden_membership_id', v_warden_membership_id
  );
END;
$$;

ALTER FUNCTION public.admin_create_business_with_owner(
  uuid, text, text, text, text, text, text, text, text, text, text, uuid, text
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_create_business_with_owner(
  uuid, text, text, text, text, text, text, text, text, text, text, uuid, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_business_with_owner(
  uuid, text, text, text, text, text, text, text, text, text, text, uuid, text
) TO service_role;

-- 7b. Admin: mark onboarding sent
CREATE OR REPLACE FUNCTION public.admin_mark_owner_onboarding_sent(
  p_admin_id uuid,
  p_registration_id uuid,
  p_channel text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_sent_at timestamptz := pg_catalog.now();
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'registration_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_channel IS NULL OR p_channel NOT IN ('manual', 'sms_link', 'whatsapp_link', 'email', 'in_person') THEN
    RAISE EXCEPTION 'Unsupported onboarding channel'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT r.*
  INTO v_reg
  FROM public.pending_owner_registrations AS r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending owner registration not found'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_reg.status <> 'pending_verification' THEN
    RAISE EXCEPTION 'Onboarding can only be marked sent from pending_verification (current: %)', v_reg.status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = v_reg.business_id
  FOR UPDATE;

  IF NOT FOUND OR v_business.owner_user_id IS NOT NULL OR v_business.status = 'archived' THEN
    RAISE EXCEPTION 'Pending owner registration business is not eligible for onboarding dispatch'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, allow_business_write, allow_pending_owner_write
    )
    VALUES (v_xid, v_pid, true, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true,
        allow_pending_owner_write = true;

    UPDATE public.pending_owner_registrations
    SET status = 'onboarding_sent',
        onboarding_channel = p_channel,
        onboarding_sent_at = v_sent_at
    WHERE id = v_reg.id;

    UPDATE public.businesses
    SET onboarding_status = 'onboarding_sent'
    WHERE id = v_reg.business_id;

    PERFORM app_private.append_platform_audit_log(
      'pending_owner_registration',
      v_reg.id,
      v_reg.business_id,
      NULL,
      'owner_onboarding_sent',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      pg_catalog.jsonb_build_object('status', v_reg.status),
      pg_catalog.jsonb_build_object('status', 'onboarding_sent', 'channel', p_channel),
      NULL,
      '{}'::jsonb
    );

    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'registration_id', v_reg.id,
    'business_id', v_reg.business_id,
    'status', 'onboarding_sent',
    'onboarding_channel', p_channel,
    'onboarding_sent_at', v_sent_at
  );
END;
$$;

ALTER FUNCTION public.admin_mark_owner_onboarding_sent(uuid, uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_mark_owner_onboarding_sent(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_mark_owner_onboarding_sent(uuid, uuid, text) TO service_role;

-- 7c. Admin: cancel pending owner registration
CREATE OR REPLACE FUNCTION public.admin_cancel_pending_owner_registration(
  p_admin_id uuid,
  p_registration_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_admin app_private.internal_admins%ROWTYPE;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_clean_reason text;
  v_cancelled_at timestamptz := pg_catalog.now();
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'registration_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_reason IS NOT NULL AND p_reason ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'reason contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_reason := NULLIF(pg_catalog.regexp_replace(p_reason, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_reason IS NOT NULL AND pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'reason must be 500 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT r.*
  INTO v_reg
  FROM public.pending_owner_registrations AS r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending owner registration not found'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_reg.status IN ('accepted', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot cancel pending owner registration in terminal status %', v_reg.status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = v_reg.business_id
  FOR UPDATE;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, allow_business_write, allow_pending_owner_write
    )
    VALUES (v_xid, v_pid, true, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true,
        allow_pending_owner_write = true;

    UPDATE public.pending_owner_registrations
    SET status = 'cancelled',
        cancelled_at = v_cancelled_at,
        cancelled_by_admin_id = v_admin.id,
        rejection_or_cancel_reason = v_clean_reason
    WHERE id = v_reg.id;

    UPDATE public.businesses
    SET onboarding_status = 'cancelled',
        status = 'archived'
    WHERE id = v_reg.business_id
      AND owner_user_id IS NULL;

    PERFORM app_private.append_platform_audit_log(
      'pending_owner_registration',
      v_reg.id,
      v_reg.business_id,
      NULL,
      'owner_onboarding_cancelled',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      pg_catalog.jsonb_build_object('status', v_reg.status),
      pg_catalog.jsonb_build_object('status', 'cancelled'),
      v_clean_reason,
      '{}'::jsonb
    );

    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'registration_id', v_reg.id,
    'business_id', v_reg.business_id,
    'status', 'cancelled',
    'cancelled_at', v_cancelled_at
  );
END;
$$;

ALTER FUNCTION public.admin_cancel_pending_owner_registration(uuid, uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_cancel_pending_owner_registration(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_pending_owner_registration(uuid, uuid, text) TO service_role;

-- 7d. Admin: assign active warden to property
CREATE OR REPLACE FUNCTION public.admin_assign_warden_to_property(
  p_admin_id uuid,
  p_property_id uuid,
  p_warden_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_prop public.properties%ROWTYPE;
  v_business_id uuid;
  v_business_status text;
  v_pending_owner_phone text;
  v_warden_phone text;
  v_warden_confirmed_at timestamptz;
  v_warden_deleted_at timestamptz;
  v_membership_id uuid;
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_property_id IS NULL OR p_warden_user_id IS NULL THEN
    RAISE EXCEPTION 'property_id and warden_user_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p.*
  INTO v_prop
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target property does not exist'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_prop.status <> 'active' THEN
    RAISE EXCEPTION 'Cannot assign warden to an archived property'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_prop.owner_user_id IS NOT NULL AND v_prop.owner_user_id = p_warden_user_id THEN
    RAISE EXCEPTION 'Property owner cannot be assigned as warden on their own property'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT app_private.normalize_indian_e164_phone(u.phone), u.phone_confirmed_at, u.deleted_at
  INTO v_warden_phone, v_warden_confirmed_at, v_warden_deleted_at
  FROM auth.users AS u
  WHERE u.id = p_warden_user_id;

  IF NOT FOUND OR v_warden_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Warden user does not exist or is deleted in auth.users'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_warden_confirmed_at IS NULL OR v_warden_phone IS NULL THEN
    RAISE EXCEPTION 'Warden user must have a confirmed Indian mobile phone number'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.id, b.status
  INTO v_business_id, v_business_status
  FROM public.business_properties AS bp
  JOIN public.businesses AS b ON b.id = bp.business_id
  WHERE bp.property_id = p_property_id
  FOR SHARE OF b;

  IF v_business_status = 'archived' THEN
    RAISE EXCEPTION 'Cannot assign warden to an archived business property'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_business_id IS NOT NULL THEN
    SELECT r.pending_phone_e164
    INTO v_pending_owner_phone
    FROM public.pending_owner_registrations AS r
    WHERE r.business_id = v_business_id
      AND r.status IN ('pending_verification', 'onboarding_sent', 'verified');

    IF v_pending_owner_phone IS NOT NULL AND v_pending_owner_phone = v_warden_phone THEN
      RAISE EXCEPTION 'User matching pending owner phone cannot be assigned as warden on the same business'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_property_id::text || ':' || p_warden_user_id::text, 1402)
  );

  IF EXISTS (
    SELECT 1
    FROM public.property_members AS pm
    WHERE pm.property_id = p_property_id
      AND pm.user_id = p_warden_user_id
  ) THEN
    RAISE EXCEPTION 'User already has a membership record on this property'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.property_members (
    property_id,
    user_id,
    role,
    status,
    invited_by
  )
  VALUES (
    p_property_id,
    p_warden_user_id,
    'warden',
    'active',
    v_admin.auth_user_id
  )
  RETURNING id INTO v_membership_id;

  PERFORM app_private.append_platform_audit_log(
    'property_member',
    v_membership_id,
    v_business_id,
    p_property_id,
    'warden_assigned_by_admin',
    'internal_admin',
    v_admin.id,
    v_admin.auth_user_id,
    NULL,
    pg_catalog.jsonb_build_object('role', 'warden', 'status', 'active', 'user_id', p_warden_user_id),
    NULL,
    '{}'::jsonb
  );

  RETURN pg_catalog.jsonb_build_object(
    'membership_id', v_membership_id,
    'property_id', p_property_id,
    'business_id', v_business_id,
    'user_id', p_warden_user_id,
    'role', 'warden',
    'status', 'active'
  );
END;
$$;

ALTER FUNCTION public.admin_assign_warden_to_property(uuid, uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_assign_warden_to_property(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_warden_to_property(uuid, uuid, uuid) TO service_role;

-- 7e. Admin: add another property to an existing business
CREATE OR REPLACE FUNCTION public.admin_add_property_to_business(
  p_admin_id uuid,
  p_business_id uuid,
  p_property_name text,
  p_address_line text,
  p_city text,
  p_state text,
  p_postal_code text,
  p_locality text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_admin app_private.internal_admins%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_property_name text;
  v_address_line text;
  v_locality text;
  v_city text;
  v_state text;
  v_postal_code text;
  v_property_id uuid;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_property_name IS NULL OR p_property_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'property_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_property_name := NULLIF(pg_catalog.regexp_replace(p_property_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_property_name IS NULL OR pg_catalog.char_length(v_property_name) > 120 THEN
    RAISE EXCEPTION 'property_name must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_address_line IS NULL OR p_address_line ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'address_line is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_address_line := NULLIF(pg_catalog.regexp_replace(p_address_line, c_ws_trim_pattern, '', 'g'), '');
  IF v_address_line IS NULL OR pg_catalog.char_length(v_address_line) > 240 THEN
    RAISE EXCEPTION 'address_line must be between 1 and 240 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_locality IS NOT NULL AND p_locality ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'locality contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_locality := NULLIF(pg_catalog.regexp_replace(p_locality, c_ws_trim_pattern, '', 'g'), '');
  IF v_locality IS NOT NULL AND pg_catalog.char_length(v_locality) > 120 THEN
    RAISE EXCEPTION 'locality must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_city IS NULL OR p_city ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'city is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_city := NULLIF(pg_catalog.regexp_replace(p_city, c_ws_trim_pattern, '', 'g'), '');
  IF v_city IS NULL OR pg_catalog.char_length(v_city) > 120 THEN
    RAISE EXCEPTION 'city must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_state IS NULL OR p_state ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'state is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_state := NULLIF(pg_catalog.regexp_replace(p_state, c_ws_trim_pattern, '', 'g'), '');
  IF v_state IS NULL OR pg_catalog.char_length(v_state) > 120 THEN
    RAISE EXCEPTION 'state must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_postal_code IS NULL OR p_postal_code ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;
  v_postal_code := NULLIF(pg_catalog.regexp_replace(p_postal_code, c_ws_trim_pattern, '', 'g'), '');
  IF v_postal_code IS NULL OR v_postal_code !~ '^[1-9][0-9]{5}\Z' THEN
    RAISE EXCEPTION 'postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target business does not exist'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_business.status = 'archived' THEN
    RAISE EXCEPTION 'Cannot add property to an archived business'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_business.owner_user_id IS NULL
     AND v_business.onboarding_status IN ('rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot add property to a rejected or cancelled unclaimed business'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid,
      backend_pid,
      allow_business_write,
      allow_pending_owner_write,
      allow_pending_owner_property,
      skip_auto_business_link
    )
    VALUES (v_xid, v_pid, true, false, (v_business.owner_user_id IS NULL), true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true,
        allow_pending_owner_property = (v_business.owner_user_id IS NULL),
        skip_auto_business_link = true;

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
      v_business.owner_user_id,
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

    INSERT INTO public.business_properties (property_id, business_id)
    VALUES (v_property_id, v_business.id);

    PERFORM app_private.append_platform_audit_log(
      'property',
      v_property_id,
      v_business.id,
      v_property_id,
      'property_linked_to_business',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      NULL,
      pg_catalog.jsonb_build_object('business_id', v_business.id, 'owner_user_id', v_business.owner_user_id),
      NULL,
      '{}'::jsonb
    );

    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', v_business.id,
    'property_id', v_property_id,
    'owner_user_id', v_business.owner_user_id
  );
END;
$$;

ALTER FUNCTION public.admin_add_property_to_business(uuid, uuid, text, text, text, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_add_property_to_business(uuid, uuid, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_add_property_to_business(uuid, uuid, text, text, text, text, text, text) TO service_role;

-- 7f. Admin: suspend/reactivate/archive business status
CREATE OR REPLACE FUNCTION public.admin_update_business_status(
  p_admin_id uuid,
  p_business_id uuid,
  p_new_status text,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_admin app_private.internal_admins%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_clean_reason text;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_admin := app_private.require_active_platform_admin(p_admin_id, false);

  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_new_status IS NULL OR p_new_status NOT IN ('active', 'suspended', 'archived') THEN
    RAISE EXCEPTION 'Target business status must be active, suspended, or archived'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_reason IS NOT NULL AND p_reason ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'reason contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_reason := NULLIF(pg_catalog.regexp_replace(p_reason, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_reason IS NOT NULL AND pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'reason must be 500 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_business.status = 'archived' AND p_new_status <> 'archived' THEN
    RAISE EXCEPTION 'Archived business cannot be transitioned to %', p_new_status
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_new_status = 'active' AND v_business.owner_user_id IS NULL THEN
    RAISE EXCEPTION 'Unclaimed business without an owner cannot be marked active'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_business.status = p_new_status THEN
    RETURN pg_catalog.jsonb_build_object(
      'business_id', v_business.id,
      'previous_status', v_business.status,
      'new_status', p_new_status
    );
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, allow_business_write
    )
    VALUES (v_xid, v_pid, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true;

    UPDATE public.businesses
    SET status = p_new_status
    WHERE id = v_business.id;

    PERFORM app_private.append_platform_audit_log(
      'business',
      v_business.id,
      v_business.id,
      NULL,
      'business_status_changed',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      pg_catalog.jsonb_build_object('status', v_business.status),
      pg_catalog.jsonb_build_object('status', p_new_status),
      v_clean_reason,
      '{}'::jsonb
    );

    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', v_business.id,
    'previous_status', v_business.status,
    'new_status', p_new_status
  );
END;
$$;

ALTER FUNCTION public.admin_update_business_status(uuid, uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_update_business_status(uuid, uuid, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_business_status(uuid, uuid, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 8. Corrected Authenticated Client RPCs & Stage 16 Interop Update
-- ----------------------------------------------------------------------------

-- 8a. Claim / accept pending owner business
CREATE OR REPLACE FUNCTION public.claim_pending_owner_business(
  p_registration_id uuid DEFAULT NULL,
  p_owner_full_name text DEFAULT NULL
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
  v_phone_confirmed_at timestamptz;
  v_deleted_at timestamptz;
  v_verified_phone text;
  v_profile_phone text;
  v_clean_full_name text;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_claimed_at timestamptz := pg_catalog.now();
  v_property_ids uuid[];
  v_match_count integer;
  v_first_property_id uuid;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_owner_full_name IS NOT NULL AND p_owner_full_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'owner_full_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_full_name := NULLIF(pg_catalog.regexp_replace(p_owner_full_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_full_name IS NOT NULL AND pg_catalog.char_length(v_clean_full_name) > 120 THEN
    RAISE EXCEPTION 'owner_full_name must be 120 characters or fewer'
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
    RAISE EXCEPTION 'Confirmed OTP phone verification is required to claim a business'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_verified_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_verified_phone IS NULL THEN
    RAISE EXCEPTION 'Verified Indian mobile phone number is required to claim a business'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT pf.phone_e164
  INTO v_profile_phone
  FROM public.profiles AS pf
  WHERE pf.id = v_caller_id;

  IF v_profile_phone IS NOT NULL
     AND app_private.normalize_indian_e164_phone(v_profile_phone) IS DISTINCT FROM v_verified_phone THEN
    RAISE EXCEPTION 'Profile phone mismatch prevents business claim'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_verified_phone, 1401)
  );

  IF p_registration_id IS NOT NULL THEN
    SELECT r.*
    INTO v_reg
    FROM public.pending_owner_registrations AS r
    WHERE r.id = p_registration_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Pending owner registration is missing or inaccessible'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSE
    SELECT pg_catalog.count(*)::integer
    INTO v_match_count
    FROM public.pending_owner_registrations AS r
    WHERE r.pending_phone_e164 = v_verified_phone
      AND r.status IN ('pending_verification', 'onboarding_sent', 'verified');

    IF v_match_count = 0 THEN
      RAISE EXCEPTION 'No pending owner registration found for your verified phone number'
        USING ERRCODE = 'check_violation';
    ELSIF v_match_count > 1 THEN
      RAISE EXCEPTION 'Multiple pending owner registrations match your phone; specify registration_id'
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT r.*
    INTO v_reg
    FROM public.pending_owner_registrations AS r
    WHERE r.pending_phone_e164 = v_verified_phone
      AND r.status IN ('pending_verification', 'onboarding_sent', 'verified')
    FOR UPDATE;
  END IF;

  IF v_reg.pending_phone_e164 IS DISTINCT FROM v_verified_phone THEN
    RAISE EXCEPTION 'Verified phone number does not match this pending owner registration'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_reg.claimed_by_user_id IS NOT NULL AND v_reg.claimed_by_user_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Pending owner registration is bound to another account'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_reg.status = 'accepted' THEN
    RAISE EXCEPTION 'Pending owner registration has already been claimed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_reg.status IN ('rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Pending owner registration in status % cannot be claimed', v_reg.status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = v_reg.business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target business record is missing'
      USING ERRCODE = 'internal_error';
  END IF;

  IF v_business.owner_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'Target business already has an assigned owner'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_business.status = 'archived' THEN
    RAISE EXCEPTION 'Archived business cannot be claimed'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pg_catalog.array_agg(locked_prop.id ORDER BY locked_prop.id ASC)
  INTO v_property_ids
  FROM (
    SELECT p.id
    FROM public.properties AS p
    JOIN public.business_properties AS bp ON bp.property_id = p.id
    WHERE bp.business_id = v_business.id
    ORDER BY p.id ASC
    FOR UPDATE OF p
  ) AS locked_prop;

  IF COALESCE(pg_catalog.array_length(v_property_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Pending business has no linked properties'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.properties AS p
    WHERE p.id = ANY(v_property_ids)
      AND p.owner_user_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'One or more business properties are already owned'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.property_members AS pm
    WHERE pm.property_id = ANY(v_property_ids)
      AND pm.user_id = v_caller_id
      AND pm.status IN ('invited', 'active', 'suspended')
  ) THEN
    RAISE EXCEPTION 'User holding a warden membership on a business property cannot claim owner role'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, allow_business_write, allow_pending_owner_write
    )
    VALUES (v_xid, v_pid, true, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true,
        allow_pending_owner_write = true;

    -- Retain internal transition flags inside transaction for Stage 16 owner-transfer triggers.
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'on', true);

    INSERT INTO public.profiles (id, full_name, phone_e164)
    VALUES (
      v_caller_id,
      COALESCE(v_clean_full_name, v_reg.pending_owner_name),
      v_verified_phone
    )
    ON CONFLICT (id) DO UPDATE
    SET full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        phone_e164 = COALESCE(EXCLUDED.phone_e164, public.profiles.phone_e164),
        updated_at = pg_catalog.now();

    UPDATE public.businesses
    SET owner_user_id = v_caller_id,
        status = CASE WHEN status = 'pending_owner' THEN 'active' ELSE status END,
        onboarding_status = 'accepted',
        claimed_at = v_claimed_at
    WHERE id = v_business.id;

    UPDATE public.properties
    SET owner_user_id = v_caller_id
    WHERE id = ANY(v_property_ids);

    UPDATE public.pending_owner_registrations
    SET status = 'accepted',
        verified_at = COALESCE(verified_at, v_claimed_at),
        accepted_at = v_claimed_at,
        claimed_by_user_id = v_caller_id
    WHERE id = v_reg.id;

    v_first_property_id := v_property_ids[1];

    PERFORM app_private.append_platform_audit_log(
      'pending_owner_registration',
      v_reg.id,
      v_business.id,
      v_first_property_id,
      'owner_claimed_business',
      'owner',
      NULL,
      v_caller_id,
      pg_catalog.jsonb_build_object('status', v_reg.status, 'business_status', v_business.status),
      pg_catalog.jsonb_build_object('status', 'accepted', 'business_status', CASE WHEN v_business.status = 'pending_owner' THEN 'active' ELSE v_business.status END),
      NULL,
      pg_catalog.jsonb_build_object('property_count', pg_catalog.array_length(v_property_ids, 1))
    );

    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'registration_id', v_reg.id,
    'business_id', v_business.id,
    'business_name', v_business.name,
    'owner_user_id', v_caller_id,
    'property_ids', v_property_ids,
    'first_property_id', v_first_property_id,
    'status', 'accepted',
    'claimed_at', v_claimed_at
  );
END;
$$;

ALTER FUNCTION public.claim_pending_owner_business(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_pending_owner_business(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_pending_owner_business(uuid, text) TO authenticated;

-- 8b. Reject pending owner registration (verified phone recipient only)
CREATE OR REPLACE FUNCTION public.reject_pending_owner_business(
  p_registration_id uuid,
  p_reason text DEFAULT NULL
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
  v_verified_phone text;
  v_clean_reason text;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_rejected_at timestamptz := pg_catalog.now();
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'registration_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_reason IS NOT NULL AND p_reason ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'reason contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_reason := NULLIF(pg_catalog.regexp_replace(p_reason, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_reason IS NOT NULL AND pg_catalog.char_length(v_clean_reason) > 500 THEN
    RAISE EXCEPTION 'reason must be 500 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  v_verified_phone := app_private.caller_confirmed_indian_phone_e164();
  IF v_verified_phone IS NULL THEN
    RAISE EXCEPTION 'Confirmed OTP phone verification is required to reject a registration'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT r.*
  INTO v_reg
  FROM public.pending_owner_registrations AS r
  WHERE r.id = p_registration_id
  FOR UPDATE;

  IF NOT FOUND OR v_reg.pending_phone_e164 IS DISTINCT FROM v_verified_phone THEN
    RAISE EXCEPTION 'Pending owner registration is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_reg.status IN ('accepted', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot reject pending owner registration in terminal status %', v_reg.status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = v_reg.business_id
  FOR UPDATE;

  IF NOT FOUND OR v_business.owner_user_id IS NOT NULL OR v_business.status = 'archived' THEN
    RAISE EXCEPTION 'Pending owner registration business is not eligible for rejection'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, allow_business_write, allow_pending_owner_write
    )
    VALUES (v_xid, v_pid, true, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true,
        allow_pending_owner_write = true;

    UPDATE public.pending_owner_registrations
    SET status = 'rejected',
        rejected_at = v_rejected_at,
        rejection_or_cancel_reason = v_clean_reason
    WHERE id = v_reg.id;

    UPDATE public.businesses
    SET onboarding_status = 'rejected'
    WHERE id = v_reg.business_id;

    PERFORM app_private.append_platform_audit_log(
      'pending_owner_registration',
      v_reg.id,
      v_reg.business_id,
      NULL,
      'owner_onboarding_rejected',
      'owner',
      NULL,
      v_caller_id,
      pg_catalog.jsonb_build_object('status', v_reg.status),
      pg_catalog.jsonb_build_object('status', 'rejected'),
      v_clean_reason,
      '{}'::jsonb
    );

    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'registration_id', v_reg.id,
    'business_id', v_reg.business_id,
    'status', 'rejected',
    'rejected_at', v_rejected_at
  );
END;
$$;

ALTER FUNCTION public.reject_pending_owner_business(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reject_pending_owner_business(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_pending_owner_business(uuid, text) TO authenticated;

-- 8c. Owner business profile update RPC
CREATE OR REPLACE FUNCTION public.update_my_business_profile(
  p_business_id uuid,
  p_name text,
  p_legal_name text DEFAULT NULL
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
  v_business public.businesses%ROWTYPE;
  v_clean_name text;
  v_clean_legal_name text;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_name IS NULL OR p_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'business name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_name := NULLIF(pg_catalog.regexp_replace(p_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_name IS NULL OR pg_catalog.char_length(v_clean_name) > 140 THEN
    RAISE EXCEPTION 'business name must be between 1 and 140 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_legal_name IS NOT NULL AND p_legal_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'legal_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_legal_name := NULLIF(pg_catalog.regexp_replace(p_legal_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_clean_legal_name IS NOT NULL AND pg_catalog.char_length(v_clean_legal_name) > 200 THEN
    RAISE EXCEPTION 'legal_name must be 200 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id
  FOR UPDATE;

  IF NOT FOUND OR v_business.owner_user_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the business owner may update business profile'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_business.status <> 'active' THEN
    RAISE EXCEPTION 'Business must be active to update profile'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, allow_business_write
    )
    VALUES (v_xid, v_pid, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true;

    UPDATE public.businesses
    SET name = v_clean_name,
        legal_name = v_clean_legal_name
    WHERE id = v_business.id;

    PERFORM app_private.append_platform_audit_log(
      'business',
      v_business.id,
      v_business.id,
      NULL,
      'business_updated',
      'owner',
      NULL,
      v_caller_id,
      pg_catalog.jsonb_build_object('name', v_business.name, 'legal_name', v_business.legal_name),
      pg_catalog.jsonb_build_object('name', v_clean_name, 'legal_name', v_clean_legal_name),
      NULL,
      '{}'::jsonb
    );

    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', v_business.id,
    'name', v_clean_name,
    'legal_name', v_clean_legal_name
  );
END;
$$;

ALTER FUNCTION public.update_my_business_profile(uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_my_business_profile(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_business_profile(uuid, text, text) TO authenticated;

-- 8d. Stage 16 interoperability: bind `create_operator_managed_business` to private context table
CREATE OR REPLACE FUNCTION public.create_operator_managed_business(
  p_business_name text,
  p_property_name text,
  p_address_line text,
  p_city text,
  p_state text,
  p_postal_code text,
  p_locality text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_operator_full_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';

  v_admin app_private.internal_admins%ROWTYPE;
  v_caller_id uuid;
  v_confirmed_phone text;

  v_business_name text;
  v_legal_name text;
  v_property_name text;
  v_address_line text;
  v_locality text;
  v_city text;
  v_state text;
  v_postal_code text;
  v_operator_full_name text;

  v_now timestamptz := pg_catalog.now();
  v_business_id uuid;
  v_property_id uuid;
  v_trial_plan_id uuid;
  v_subscription_id uuid;
  v_trial_ends_at timestamptz := v_now + interval '14 days';
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
BEGIN
  v_admin := app_private.require_authenticated_platform_admin_operator();
  v_caller_id := v_admin.auth_user_id;
  v_confirmed_phone := app_private.caller_confirmed_indian_phone_e164();

  IF v_caller_id IS NULL OR v_confirmed_phone IS NULL THEN
    RAISE EXCEPTION 'Verified platform admin operator session is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_business_name IS NULL OR p_business_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'business_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_business_name := NULLIF(pg_catalog.regexp_replace(p_business_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_business_name IS NULL OR pg_catalog.char_length(v_business_name) > 140 THEN
    RAISE EXCEPTION 'business_name must be between 1 and 140 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_legal_name IS NOT NULL AND p_legal_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'legal_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_legal_name := NULLIF(pg_catalog.regexp_replace(p_legal_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_legal_name IS NOT NULL AND pg_catalog.char_length(v_legal_name) > 200 THEN
    RAISE EXCEPTION 'legal_name must be 200 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_property_name IS NULL OR p_property_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'property_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_property_name := NULLIF(pg_catalog.regexp_replace(p_property_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_property_name IS NULL OR pg_catalog.char_length(v_property_name) > 120 THEN
    RAISE EXCEPTION 'property_name must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_address_line IS NULL OR p_address_line ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'address_line is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_address_line := NULLIF(pg_catalog.regexp_replace(p_address_line, c_ws_trim_pattern, '', 'g'), '');
  IF v_address_line IS NULL OR pg_catalog.char_length(v_address_line) > 240 THEN
    RAISE EXCEPTION 'address_line must be between 1 and 240 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_locality IS NOT NULL AND p_locality ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'locality contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_locality := NULLIF(pg_catalog.regexp_replace(p_locality, c_ws_trim_pattern, '', 'g'), '');
  IF v_locality IS NOT NULL AND pg_catalog.char_length(v_locality) > 120 THEN
    RAISE EXCEPTION 'locality must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_city IS NULL OR p_city ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'city is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_city := NULLIF(pg_catalog.regexp_replace(p_city, c_ws_trim_pattern, '', 'g'), '');
  IF v_city IS NULL OR pg_catalog.char_length(v_city) > 120 THEN
    RAISE EXCEPTION 'city must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_state IS NULL OR p_state ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'state is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_state := NULLIF(pg_catalog.regexp_replace(p_state, c_ws_trim_pattern, '', 'g'), '');
  IF v_state IS NULL OR pg_catalog.char_length(v_state) > 120 THEN
    RAISE EXCEPTION 'state must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_postal_code IS NULL OR p_postal_code ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'postal_code contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_postal_code := NULLIF(pg_catalog.regexp_replace(p_postal_code, c_ws_trim_pattern, '', 'g'), '');
  IF v_postal_code IS NULL OR v_postal_code !~ '^[1-9][0-9]{5}\Z' THEN
    RAISE EXCEPTION 'postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_operator_full_name IS NOT NULL AND p_operator_full_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'operator_full_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_operator_full_name := NULLIF(pg_catalog.regexp_replace(p_operator_full_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_operator_full_name IS NOT NULL AND pg_catalog.char_length(v_operator_full_name) > 120 THEN
    RAISE EXCEPTION 'operator_full_name must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT sp.id
  INTO v_trial_plan_id
  FROM public.subscription_plans AS sp
  WHERE sp.code = 'trial_14d'
    AND sp.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active trial_14d subscription plan is missing'
      USING ERRCODE = 'internal_error';
  END IF;

  BEGIN
    INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, allow_business_write, skip_auto_business_link
    )
    VALUES (v_xid, v_pid, true, true)
    ON CONFLICT (transaction_xid, backend_pid) DO UPDATE
    SET allow_business_write = true,
        skip_auto_business_link = true;

    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'on', true);

    INSERT INTO public.profiles (id, full_name, phone_e164)
    VALUES (
      v_caller_id,
      COALESCE(v_operator_full_name, NULLIF(pg_catalog.btrim(v_admin.display_name), ''), 'BinRo Operator'),
      v_confirmed_phone
    )
    ON CONFLICT (id) DO UPDATE
    SET full_name = COALESCE(v_operator_full_name, public.profiles.full_name, EXCLUDED.full_name),
        phone_e164 = COALESCE(v_confirmed_phone, public.profiles.phone_e164),
        updated_at = v_now;

    INSERT INTO public.businesses (
      name,
      legal_name,
      status,
      owner_user_id,
      onboarding_status,
      created_by_admin_id,
      created_by_user_id,
      claimed_at
    )
    VALUES (
      v_business_name,
      v_legal_name,
      'active',
      v_caller_id,
      'accepted',
      v_admin.id,
      v_caller_id,
      v_now
    )
    RETURNING id INTO v_business_id;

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

    INSERT INTO public.business_properties (property_id, business_id)
    VALUES (v_property_id, v_business_id);

    INSERT INTO public.subscriptions (
      business_id,
      property_id,
      plan_id,
      status,
      start_date,
      end_date,
      trial_starts_at,
      trial_ends_at,
      is_complimentary_trial,
      created_by_admin_id
    )
    VALUES (
      v_business_id,
      NULL,
      v_trial_plan_id,
      'trial',
      CURRENT_DATE,
      CURRENT_DATE + 14,
      v_now,
      v_trial_ends_at,
      true,
      v_admin.id
    )
    RETURNING id INTO v_subscription_id;

    PERFORM app_private.append_platform_audit_log(
      'business',
      v_business_id,
      v_business_id,
      v_property_id,
      'operator_managed_business_created',
      'internal_admin',
      v_admin.id,
      v_caller_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'status', 'active',
        'onboarding_status', 'accepted',
        'operator_managed', true
      ),
      NULL,
      pg_catalog.jsonb_build_object(
        'business_name', v_business_name,
        'property_name', v_property_name,
        'subscription_id', v_subscription_id
      )
    );

    PERFORM app_private.append_platform_audit_log(
      'subscription',
      v_subscription_id,
      v_business_id,
      NULL,
      'subscription_created',
      'internal_admin',
      v_admin.id,
      v_caller_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'status', 'trial',
        'plan_code', 'trial_14d',
        'is_complimentary_trial', true
      ),
      NULL,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
    DELETE FROM app_private.business_property_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
      DELETE FROM app_private.business_property_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', v_business_id,
    'business_name', v_business_name,
    'legal_name', v_legal_name,
    'property_id', v_property_id,
    'property_name', v_property_name,
    'owner_user_id', v_caller_id,
    'subscription_id', v_subscription_id,
    'subscription_status', 'trial',
    'plan_code', 'trial_14d',
    'trial_ends_at', v_trial_ends_at,
    'created_at', v_now,
    'operator_managed', true
  );
END;
$$;

ALTER FUNCTION public.create_operator_managed_business(
  text, text, text, text, text, text, text, text, text
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_operator_managed_business(
  text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.create_operator_managed_business(
  text, text, text, text, text, text, text, text, text
) TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. Self-Verification Checks
-- ----------------------------------------------------------------------------

DO $stage_14h_verify$
BEGIN
  -- 1. Confirm Suite 10 %invitation% / %invite% invariant remains intact.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND (c.relname ILIKE '%invitation%' OR c.relname ILIKE '%invite%')
  ) THEN
    RAISE EXCEPTION 'Stage 14H verification failed: unexpected public table matching %%invite%%';
  END IF;

  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 14H verification failed: unexpected invitation-named RPC in public schema';
  END IF;

  -- 2. Confirm all 16 Stage 14H SECURITY DEFINER functions remain postgres-owned,
  --    search_path-pinned, and revoke PUBLIC EXECUTE via aclexplode(grantee = 0).
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE (
      (n.nspname = 'app_private' AND p.proname IN (
        'begin_trusted_db_admin_execution',
        'end_trusted_db_admin_execution',
        'require_active_internal_admin',
        'caller_confirmed_indian_phone_e164',
        'append_platform_audit_log',
        'ensure_property_business_link'
      ))
      OR (n.nspname = 'public' AND p.proname IN (
        'admin_create_business_with_owner',
        'admin_mark_owner_onboarding_sent',
        'admin_cancel_pending_owner_registration',
        'admin_assign_warden_to_property',
        'admin_add_property_to_business',
        'admin_update_business_status',
        'claim_pending_owner_business',
        'reject_pending_owner_business',
        'update_my_business_profile',
        'create_operator_managed_business'
      ))
    )
    AND (
      p.prosecdef IS DISTINCT FROM true
      OR p.proowner::regrole::text <> 'postgres'
      OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      OR EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(
          COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
        ) AS a
        WHERE a.grantee = 0::oid
      )
    )
  ) THEN
    RAISE EXCEPTION 'Stage 14H verification failed: SECURITY DEFINER, owner, search_path, or PUBLIC EXECUTE invariant broken';
  END IF;

  -- 3. Confirm app_private tables grant zero privileges to PUBLIC (grantee 0),
  --    anon, authenticated, and service_role separately.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) AS a
    WHERE n.nspname = 'app_private'
      AND c.relname IN (
        'internal_admins',
        'platform_audit_logs',
        'platform_audit_write_contexts',
        'business_property_write_contexts',
        'trusted_db_admin_execution_contexts'
      )
      AND a.grantee = 0::oid
  ) THEN
    RAISE EXCEPTION 'Stage 14H verification failed: app_private tables expose privileges to PUBLIC';
  END IF;

  IF pg_catalog.has_table_privilege('anon', 'app_private.internal_admins', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('anon', 'app_private.platform_audit_logs', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('anon', 'app_private.platform_audit_write_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('anon', 'app_private.business_property_write_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('anon', 'app_private.trusted_db_admin_execution_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.internal_admins', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_logs', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_write_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.business_property_write_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.trusted_db_admin_execution_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.internal_admins', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.platform_audit_logs', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.platform_audit_write_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.business_property_write_contexts', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.trusted_db_admin_execution_contexts', 'SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'Stage 14H verification failed: app_private tables expose privileges to anon, authenticated, or service_role';
  END IF;

  -- 4. Confirm app_private security/trigger helpers expose zero EXECUTE to PUBLIC,
  --    anon, authenticated, and service_role.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
    ) AS a
    WHERE n.nspname = 'app_private'
      AND p.proname IN (
        'normalize_indian_e164_phone',
        'require_active_internal_admin',
        'begin_trusted_db_admin_execution',
        'end_trusted_db_admin_execution',
        'append_platform_audit_log',
        'jsonb_contains_forbidden_secret_key',
        'guard_platform_audit_insert',
        'guard_platform_audit_immutable',
        'guard_platform_audit_write_context',
        'guard_business_property_write_context',
        'guard_trusted_db_admin_execution_context',
        'guard_property_null_owner_write',
        'guard_business_table_write',
        'guard_business_property_owner_coherence',
        'ensure_property_business_link',
        'guard_pending_owner_registration_write',
        'caller_confirmed_indian_phone_e164'
      )
      AND a.grantee = 0::oid
  ) THEN
    RAISE EXCEPTION 'Stage 14H verification failed: app_private helpers expose privileges to PUBLIC';
  END IF;

  IF pg_catalog.has_function_privilege('anon', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'app_private.begin_trusted_db_admin_execution(uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.begin_trusted_db_admin_execution(uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.begin_trusted_db_admin_execution(uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'app_private.end_trusted_db_admin_execution()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.end_trusted_db_admin_execution()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.end_trusted_db_admin_execution()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'app_private.append_platform_audit_log(text,uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,text,jsonb)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.append_platform_audit_log(text,uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,text,jsonb)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.append_platform_audit_log(text,uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,text,jsonb)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'app_private.jsonb_contains_forbidden_secret_key(jsonb)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.jsonb_contains_forbidden_secret_key(jsonb)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.jsonb_contains_forbidden_secret_key(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 14H verification failed: app_private security helpers expose EXECUTE privileges';
  END IF;

  -- 5. Confirm pending_owner_registrations denies PUBLIC (grantee 0) and anon, and
  --    restricts authenticated SELECT to safe columns only.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) AS a
    WHERE n.nspname = 'public'
      AND c.relname = 'pending_owner_registrations'
      AND a.grantee = 0::oid
  )
     OR pg_catalog.has_table_privilege('anon', 'public.pending_owner_registrations', 'SELECT,INSERT,UPDATE,DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.pending_owner_registrations', 'INSERT,UPDATE,DELETE')
     OR pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'notes', 'SELECT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'created_by_admin_id', 'SELECT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'cancelled_by_admin_id', 'SELECT')
     OR pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'rejection_or_cancel_reason', 'SELECT')
     OR NOT pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'pending_phone_e164', 'SELECT') THEN
    RAISE EXCEPTION 'Stage 14H verification failed: pending_owner_registrations ACL invalid';
  END IF;

  -- 6. Confirm all 6 admin write RPCs deny PUBLIC (grantee 0), anon, and authenticated,
  --    and grant EXECUTE to service_role.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
    ) AS a
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'admin_create_business_with_owner',
        'admin_mark_owner_onboarding_sent',
        'admin_cancel_pending_owner_registration',
        'admin_assign_warden_to_property',
        'admin_add_property_to_business',
        'admin_update_business_status'
      )
      AND a.grantee = 0::oid
  )
     OR pg_catalog.has_function_privilege('anon', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_mark_owner_onboarding_sent(uuid,uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_cancel_pending_owner_registration(uuid,uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_add_property_to_business(uuid,uuid,text,text,text,text,text,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_update_business_status(uuid,uuid,text,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_mark_owner_onboarding_sent(uuid,uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_cancel_pending_owner_registration(uuid,uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_add_property_to_business(uuid,uuid,text,text,text,text,text,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_update_business_status(uuid,uuid,text,text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_mark_owner_onboarding_sent(uuid,uuid,text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_cancel_pending_owner_registration(uuid,uuid,text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_add_property_to_business(uuid,uuid,text,text,text,text,text,text)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_update_business_status(uuid,uuid,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 14H verification failed: admin write RPC ACL invalid';
  END IF;
END
$stage_14h_verify$;
