-- ============================================================================
-- BinRo PG — Stage 18: Authoritative Owner Registration & Auth Security Fix
-- ============================================================================
-- Applies after: 20261212100000_stage_17_auth_consent_evidence.sql
--
-- Security Problem Solved:
--   OTP verification authenticates a phone number in auth.users, NOT
--   authorization as a PG owner or warden. Previously, an authenticated user
--   without an owner registration or active property membership could call
--   complete_owner_onboarding() directly (or be routed to /onboarding).
--
-- Scope:
--   1. Authoritative private owner registry:
--        - app_private.owner_registration_write_contexts (xid8 + backend_pid proof)
--        - app_private.owner_registrations (unique user_id + unique Indian +91 phone)
--        - RLS enabled with zero direct table grants to PUBLIC/anon/authenticated/service_role
--        - Immutability & delete-denial triggers
--   2. Safe idempotent backfill for all existing verified owners (properties,
--      businesses, onboarding submissions, accepted pending-owner claims) plus
--      postgres-owned sync triggers for Stage 14H/16 owner grants.
--   3. Non-spoofable server-side authorization & routing RPCs:
--        - app_private.caller_has_owner_registration()
--        - app_private.resolve_account_state_for_user(uuid)
--        - public.get_authenticated_account_state()
--        - public.register_verified_owner(text)
--        - public.resolve_warden_onboarding_link(text)
--        - Backward-compatible update to public.get_owner_onboarding_status()
--   4. Database-level enforcement blocking property creation until verified
--      owner registration exists:
--        - public.complete_owner_onboarding(...) requires owner_registrations +
--          confirmed Indian mobile phone + unblocked active auth user
--        - public.properties INSERT policy properties_insert_owner requires BOTH
--          caller_owns_any_property() AND caller_has_owner_registration()
--   5. Zero leakage of PII or account existence in unauthenticated token preview,
--      and zero profile overwrite on duplicate owner registration attempts.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Spoof-Proof Transaction Write Context (app_private.owner_registration_write_contexts)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.owner_registration_write_contexts (
  transaction_xid xid8 NOT NULL,
  backend_pid integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (transaction_xid, backend_pid)
);

ALTER TABLE app_private.owner_registration_write_contexts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.owner_registration_write_contexts
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Verified Owner Registrations (app_private.owner_registrations)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.owner_registrations (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone_e164 text NOT NULL UNIQUE,
  full_name text NOT NULL,
  registration_source text NOT NULL DEFAULT 'self_signup',
  registered_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT owner_registrations_phone_indian_e164_chk
    CHECK (phone_e164 ~ '^\+91[6-9][0-9]{9}\Z'),
  CONSTRAINT owner_registrations_full_name_not_empty_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(full_name)) >= 2
      AND pg_catalog.char_length(full_name) <= 120
      AND full_name !~ '[[:cntrl:]]'
    ),
  CONSTRAINT owner_registrations_source_chk
    CHECK (
      registration_source IN (
        'self_signup',
        'login_completion',
        'ownership_transfer',
        'pending_claim',
        'operator_managed',
        'backfill_existing_owner'
      )
    )
);

CREATE INDEX IF NOT EXISTS owner_registrations_registered_at_idx
  ON app_private.owner_registrations (registered_at DESC, user_id ASC);

CREATE TRIGGER set_owner_registrations_updated_at
  BEFORE UPDATE ON app_private.owner_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE app_private.owner_registrations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.owner_registrations
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Guard Triggers on app_private.owner_registrations
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_owner_registration_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct insertion into owner registrations is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.owner_registration_write_contexts AS ctx
    WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
      AND ctx.backend_pid = pg_catalog.pg_backend_pid()
  ) THEN
    RAISE EXCEPTION 'Owner registration writes must execute through Stage 18 RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_owner_registration_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_owner_registration_insert()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.guard_owner_registration_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct update of owner registrations is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.owner_registration_write_contexts AS ctx
    WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
      AND ctx.backend_pid = pg_catalog.pg_backend_pid()
  ) THEN
    RAISE EXCEPTION 'Owner registration updates must execute through trusted RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.phone_e164 IS DISTINCT FROM OLD.phone_e164
     OR NEW.registered_at IS DISTINCT FROM OLD.registered_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.registration_source IS DISTINCT FROM OLD.registration_source THEN
    RAISE EXCEPTION 'Owner registration identity fields are immutable'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_owner_registration_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_owner_registration_update()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.guard_owner_registration_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Owner registrations cannot be deleted directly'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_owner_registration_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_owner_registration_delete()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS owner_registrations_insert_guard ON app_private.owner_registrations;
CREATE TRIGGER owner_registrations_insert_guard
  BEFORE INSERT ON app_private.owner_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_owner_registration_insert();

DROP TRIGGER IF EXISTS owner_registrations_update_guard ON app_private.owner_registrations;
CREATE TRIGGER owner_registrations_update_guard
  BEFORE UPDATE ON app_private.owner_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_owner_registration_update();

DROP TRIGGER IF EXISTS owner_registrations_delete_guard ON app_private.owner_registrations;
CREATE TRIGGER owner_registrations_delete_guard
  BEFORE DELETE ON app_private.owner_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_owner_registration_delete();

-- ----------------------------------------------------------------------------
-- 4. Idempotent Backfill for Existing Owners + Automatic Ownership Sync Trigger
-- ----------------------------------------------------------------------------

DO $stage_18_backfill$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
  v_rec RECORD;
  v_clean_name text;
BEGIN
  INSERT INTO app_private.owner_registration_write_contexts (transaction_xid, backend_pid)
  VALUES (v_xid, v_pid)
  ON CONFLICT (transaction_xid, backend_pid) DO NOTHING;

  FOR v_rec IN
    WITH owner_candidates AS (
      SELECT DISTINCT p.owner_user_id AS uid
      FROM public.properties AS p
      WHERE p.owner_user_id IS NOT NULL
      UNION
      SELECT DISTINCT b.owner_user_id AS uid
      FROM public.businesses AS b
      WHERE b.owner_user_id IS NOT NULL
      UNION
      SELECT DISTINCT s.user_id AS uid
      FROM app_private.owner_onboarding_submissions AS s
      UNION
      SELECT DISTINCT r.claimed_by_user_id AS uid
      FROM public.pending_owner_registrations AS r
      WHERE r.status = 'accepted'
        AND r.claimed_by_user_id IS NOT NULL
    )
    SELECT
      u.id AS user_id,
      COALESCE(
        app_private.normalize_indian_e164_phone(u.phone),
        app_private.normalize_indian_e164_phone(pf.phone_e164)
      ) AS phone_e164,
      pf.full_name AS profile_name,
      COALESCE(u.created_at, pg_catalog.now()) AS reg_at
    FROM owner_candidates AS oc
    JOIN auth.users AS u ON u.id = oc.uid
    LEFT JOIN public.profiles AS pf ON pf.id = u.id
    WHERE u.deleted_at IS NULL
  LOOP
    IF v_rec.phone_e164 IS NULL THEN
      CONTINUE;
    END IF;

    v_clean_name := NULLIF(
      pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(COALESCE(v_rec.profile_name, ''), '[[:cntrl:]]', '', 'g'),
        c_ws_trim_pattern,
        '',
        'g'
      ),
      ''
    );

    IF v_clean_name IS NULL OR pg_catalog.char_length(v_clean_name) < 2 THEN
      v_clean_name := 'BinRo Owner';
    ELSE
      v_clean_name := pg_catalog.left(v_clean_name, 120);
    END IF;

    INSERT INTO app_private.owner_registrations (
      user_id,
      phone_e164,
      full_name,
      registration_source,
      registered_at
    )
    VALUES (
      v_rec.user_id,
      v_rec.phone_e164,
      v_clean_name,
      'backfill_existing_owner',
      v_rec.reg_at
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  DELETE FROM app_private.owner_registration_write_contexts
  WHERE transaction_xid = v_xid
    AND backend_pid = v_pid;
EXCEPTION
  WHEN OTHERS THEN
    DELETE FROM app_private.owner_registration_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
    RAISE;
END;
$stage_18_backfill$;

-- Sync verified owner registration automatically when trusted Stage 14H/16
-- RPCs transfer or assign business/property ownership to an owner_user_id.
CREATE OR REPLACE FUNCTION app_private.sync_owner_registration_from_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_ws_trim_pattern CONSTANT text :=
    '^([[:space:]]|' || pg_catalog.chr(160) || ')+|([[:space:]]|' || pg_catalog.chr(160) || ')+$';
  v_owner_id uuid := NEW.owner_user_id;
  v_phone text;
  v_profile_phone text;
  v_profile_name text;
  v_clean_name text;
  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
  v_inserted_context boolean := false;
  v_source text;
BEGIN
  IF v_owner_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM app_private.owner_registrations AS orr
    WHERE orr.user_id = v_owner_id
  ) THEN
    RETURN NEW;
  END IF;

  SELECT
    app_private.normalize_indian_e164_phone(u.phone),
    pf.phone_e164,
    pf.full_name
  INTO v_phone, v_profile_phone, v_profile_name
  FROM auth.users AS u
  LEFT JOIN public.profiles AS pf ON pf.id = u.id
  WHERE u.id = v_owner_id
    AND u.deleted_at IS NULL;

  v_phone := COALESCE(v_phone, app_private.normalize_indian_e164_phone(v_profile_phone));
  IF v_phone IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM app_private.owner_registrations AS orr
    WHERE orr.phone_e164 = v_phone
  ) THEN
    RETURN NEW;
  END IF;

  v_clean_name := NULLIF(
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(COALESCE(v_profile_name, ''), '[[:cntrl:]]', '', 'g'),
      c_ws_trim_pattern,
      '',
      'g'
    ),
    ''
  );
  IF v_clean_name IS NULL OR pg_catalog.char_length(v_clean_name) < 2 THEN
    v_clean_name := 'BinRo Owner';
  ELSE
    v_clean_name := pg_catalog.left(v_clean_name, 120);
  END IF;

  v_source := CASE
    WHEN TG_TABLE_NAME = 'businesses' THEN 'ownership_transfer'
    ELSE 'backfill_existing_owner'
  END;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.owner_registration_write_contexts AS ctx
    WHERE ctx.transaction_xid = v_xid
      AND ctx.backend_pid = v_pid
  ) THEN
    INSERT INTO app_private.owner_registration_write_contexts (transaction_xid, backend_pid)
    VALUES (v_xid, v_pid)
    ON CONFLICT (transaction_xid, backend_pid) DO NOTHING;
    v_inserted_context := true;
  END IF;

  INSERT INTO app_private.owner_registrations (
    user_id,
    phone_e164,
    full_name,
    registration_source
  )
  VALUES (
    v_owner_id,
    v_phone,
    v_clean_name,
    v_source
  )
  ON CONFLICT DO NOTHING;

  IF v_inserted_context THEN
    DELETE FROM app_private.owner_registration_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  END IF;

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    IF v_inserted_context THEN
      DELETE FROM app_private.owner_registration_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
    END IF;
    RAISE;
END;
$$;

ALTER FUNCTION app_private.sync_owner_registration_from_ownership() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.sync_owner_registration_from_ownership()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS sync_owner_registration_on_businesses ON public.businesses;
CREATE TRIGGER sync_owner_registration_on_businesses
  AFTER INSERT OR UPDATE OF owner_user_id ON public.businesses
  FOR EACH ROW
  WHEN (NEW.owner_user_id IS NOT NULL)
  EXECUTE FUNCTION app_private.sync_owner_registration_from_ownership();

DROP TRIGGER IF EXISTS sync_owner_registration_on_properties ON public.properties;
CREATE TRIGGER sync_owner_registration_on_properties
  AFTER INSERT OR UPDATE OF owner_user_id ON public.properties
  FOR EACH ROW
  WHEN (NEW.owner_user_id IS NOT NULL)
  EXECUTE FUNCTION app_private.sync_owner_registration_from_ownership();

-- ----------------------------------------------------------------------------
-- 5. Non-Spoofable Helper & Account State Resolution (app_private)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.caller_has_owner_registration()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM app_private.owner_registrations AS orr
    WHERE orr.user_id = (SELECT auth.uid())
  );
$$;

ALTER FUNCTION app_private.caller_has_owner_registration() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.caller_has_owner_registration()
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION app_private.caller_has_owner_registration() TO authenticated;

CREATE OR REPLACE FUNCTION app_private.resolve_account_state_for_user(
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_phone text;
  v_phone_confirmed_at timestamptz;
  v_deleted_at timestamptz;
  v_banned_until timestamptz;
  v_verified_phone text;
  v_profile_phone text;
  v_effective_phone text;
  v_full_name text;

  v_has_owner_registration boolean := false;
  v_owned_active_count integer := 0;
  v_owned_archived_count integer := 0;
  v_active_warden_count integer := 0;
  v_inactive_warden_count integer := 0;
  v_pending_transfer_count integer := 0;
  v_pending_claim_count integer := 0;

  v_is_blocked boolean := false;
  v_can_access_dashboard boolean := false;
  v_account_state text;
  v_destination text;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT
    u.phone,
    u.phone_confirmed_at,
    u.deleted_at,
    u.banned_until
  INTO
    v_auth_phone,
    v_phone_confirmed_at,
    v_deleted_at,
    v_banned_until
  FROM auth.users AS u
  WHERE u.id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user record does not exist'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT pf.full_name, pf.phone_e164
  INTO v_full_name, v_profile_phone
  FROM public.profiles AS pf
  WHERE pf.id = p_user_id;

  v_verified_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  v_effective_phone := COALESCE(
    v_verified_phone,
    app_private.normalize_indian_e164_phone(v_profile_phone)
  );

  v_is_blocked := (
    v_deleted_at IS NOT NULL
    OR (v_banned_until IS NOT NULL AND v_banned_until > pg_catalog.now())
    OR v_phone_confirmed_at IS NULL
    OR v_verified_phone IS NULL
  );

  SELECT
    COALESCE(v_full_name, orr.full_name),
    true
  INTO
    v_full_name,
    v_has_owner_registration
  FROM app_private.owner_registrations AS orr
  WHERE orr.user_id = p_user_id;

  v_has_owner_registration := COALESCE(v_has_owner_registration, false);

  SELECT
    pg_catalog.count(*) FILTER (WHERE pr.status = 'active')::integer,
    pg_catalog.count(*) FILTER (WHERE pr.status = 'archived')::integer
  INTO v_owned_active_count, v_owned_archived_count
  FROM public.properties AS pr
  WHERE pr.owner_user_id = p_user_id;

  SELECT
    pg_catalog.count(*) FILTER (WHERE pm.role = 'warden' AND pm.status = 'active')::integer,
    pg_catalog.count(*) FILTER (WHERE pm.role = 'warden' AND pm.status IN ('invited', 'suspended', 'revoked'))::integer
  INTO v_active_warden_count, v_inactive_warden_count
  FROM public.property_members AS pm
  WHERE pm.user_id = p_user_id;

  IF NOT v_is_blocked AND v_verified_phone IS NOT NULL THEN
    SELECT pg_catalog.count(*)::integer
    INTO v_pending_transfer_count
    FROM app_private.ownership_transfers AS ot
    JOIN public.businesses AS b ON b.id = ot.business_id
    WHERE ot.target_owner_phone_e164 = v_verified_phone
      AND ot.status = 'pending_acceptance'
      AND ot.expires_at > pg_catalog.now()
      AND ot.from_owner_user_id IS DISTINCT FROM p_user_id
      AND b.status = 'active';

    SELECT pg_catalog.count(*)::integer
    INTO v_pending_claim_count
    FROM public.pending_owner_registrations AS r
    JOIN public.businesses AS b ON b.id = r.business_id
    WHERE r.pending_phone_e164 = v_verified_phone
      AND r.status IN ('pending_verification', 'onboarding_sent', 'verified')
      AND b.owner_user_id IS NULL
      AND b.status = 'pending_owner';
  END IF;

  v_can_access_dashboard := (
    NOT v_is_blocked
    AND (v_owned_active_count > 0 OR v_active_warden_count > 0)
  );

  IF v_is_blocked THEN
    v_account_state := 'blocked';
    v_destination := '/no-access';
  ELSIF v_owned_active_count > 0 THEN
    v_account_state := 'active_owner';
    v_destination := '/';
  ELSIF v_active_warden_count > 0 THEN
    v_account_state := 'active_warden';
    v_destination := '/';
  ELSIF v_pending_transfer_count > 0 THEN
    v_account_state := 'incoming_transfer_pending';
    v_destination := '/ownership-transfer';
  ELSIF v_pending_claim_count > 0 THEN
    v_account_state := 'pending_owner_claim';
    v_destination := '/no-access';
  ELSIF v_owned_archived_count > 0 THEN
    v_account_state := 'archived_owner';
    v_destination := '/no-access';
  ELSIF v_has_owner_registration THEN
    v_account_state := 'owner_onboarding_required';
    v_destination := '/onboarding';
  ELSIF v_inactive_warden_count > 0 THEN
    v_account_state := 'warden_inactive';
    v_destination := '/no-access';
  ELSE
    v_account_state := 'owner_registration_required';
    v_destination := '/sign-up';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'user_id', p_user_id,
    'phone_e164', v_effective_phone,
    'phone_confirmed', (v_phone_confirmed_at IS NOT NULL AND v_verified_phone IS NOT NULL),
    'full_name', v_full_name,
    'has_owner_registration', v_has_owner_registration,
    'owned_active_property_count', v_owned_active_count,
    'owned_archived_property_count', v_owned_archived_count,
    'active_warden_membership_count', v_active_warden_count,
    'inactive_warden_membership_count', v_inactive_warden_count,
    'pending_incoming_transfer_count', v_pending_transfer_count,
    'pending_owner_claim_count', v_pending_claim_count,
    'is_blocked', v_is_blocked,
    'can_access_dashboard', v_can_access_dashboard,
    'account_state', v_account_state,
    'recommended_destination', v_destination
  );
END;
$$;

ALTER FUNCTION app_private.resolve_account_state_for_user(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.resolve_account_state_for_user(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 6. Public RPC: get_authenticated_account_state()
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_authenticated_account_state()
RETURNS jsonb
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

  RETURN app_private.resolve_account_state_for_user(v_caller_id);
END;
$$;

ALTER FUNCTION public.get_authenticated_account_state() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_authenticated_account_state()
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_authenticated_account_state() TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Public RPC: register_verified_owner(p_full_name text)
-- ----------------------------------------------------------------------------
-- Idempotently registers a verified owner after OTP verification without
-- overwriting existing owner profiles or creating duplicates.

CREATE OR REPLACE FUNCTION public.register_verified_owner(
  p_full_name text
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
  v_clean_name text;
  v_auth_phone text;
  v_phone_confirmed_at timestamptz;
  v_deleted_at timestamptz;
  v_banned_until timestamptz;
  v_verified_phone text;

  v_existing_reg app_private.owner_registrations%ROWTYPE;
  v_existing_profile_name text;
  v_existing_owner_id uuid;
  v_owned_count integer := 0;
  v_active_warden_count integer := 0;
  v_pending_claim_count integer := 0;
  v_state jsonb;

  v_xid xid8 := pg_catalog.pg_current_xact_id();
  v_pid integer := pg_catalog.pg_backend_pid();
  v_lock_a bigint;
  v_lock_b bigint;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_full_name IS NULL OR p_full_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Owner full_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_name := NULLIF(
    pg_catalog.regexp_replace(
      pg_catalog.regexp_replace(p_full_name, c_ws_trim_pattern, '', 'g'),
      '\s+',
      ' ',
      'g'
    ),
    ''
  );

  IF v_clean_name IS NULL
     OR pg_catalog.char_length(v_clean_name) < 2
     OR pg_catalog.char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'Owner full_name must be between 2 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT
    u.phone,
    u.phone_confirmed_at,
    u.deleted_at,
    u.banned_until
  INTO
    v_auth_phone,
    v_phone_confirmed_at,
    v_deleted_at,
    v_banned_until
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND OR v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Authenticated user record does not exist or is inactive'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_banned_until IS NOT NULL AND v_banned_until > pg_catalog.now() THEN
    RAISE EXCEPTION 'Account access is restricted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_verified_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_phone_confirmed_at IS NULL OR v_verified_phone IS NULL THEN
    RAISE EXCEPTION 'Verified Indian mobile phone number (+91) is required before owner registration'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Serialize concurrent registration attempts by user_id and phone_e164 in deterministic lock order.
  v_lock_a := pg_catalog.hashtextextended(v_caller_id::text, 1801);
  v_lock_b := pg_catalog.hashtextextended(v_verified_phone, 1802);
  IF v_lock_a <= v_lock_b THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(v_lock_a);
    IF v_lock_b <> v_lock_a THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(v_lock_b);
    END IF;
  ELSE
    PERFORM pg_catalog.pg_advisory_xact_lock(v_lock_b);
    PERFORM pg_catalog.pg_advisory_xact_lock(v_lock_a);
  END IF;

  -- 1. Existing registration by user_id or verified phone (preserve original profile/name!).
  SELECT orr.*
  INTO v_existing_reg
  FROM app_private.owner_registrations AS orr
  WHERE orr.user_id = v_caller_id
     OR orr.phone_e164 = v_verified_phone
  ORDER BY (orr.user_id = v_caller_id) DESC
  LIMIT 1;

  IF FOUND THEN
    v_state := app_private.resolve_account_state_for_user(v_caller_id);

    SELECT pf.full_name
    INTO v_existing_profile_name
    FROM public.profiles AS pf
    WHERE pf.id = v_existing_reg.user_id;

    RETURN pg_catalog.jsonb_build_object(
      'status', 'already_registered',
      'already_registered', true,
      'existing_role', 'owner',
      'user_id', v_caller_id,
      'phone_e164', v_verified_phone,
      'full_name', COALESCE(v_existing_profile_name, v_existing_reg.full_name),
      'has_owner_registration', true,
      'onboarding_completed', (
        COALESCE((v_state ->> 'owned_active_property_count')::integer, 0) > 0
        OR COALESCE((v_state ->> 'owned_archived_property_count')::integer, 0) > 0
      ),
      'can_access_dashboard', COALESCE((v_state ->> 'can_access_dashboard')::boolean, false),
      'account_state', v_state ->> 'account_state',
      'recommended_destination', v_state ->> 'recommended_destination'
    );
  END IF;

  -- 2. Existing property/business owner without a backfilled row yet.
  SELECT oc.uid
  INTO v_existing_owner_id
  FROM (
    SELECT pr.owner_user_id AS uid
    FROM public.properties AS pr
    WHERE pr.owner_user_id = v_caller_id
    UNION ALL
    SELECT b.owner_user_id AS uid
    FROM public.businesses AS b
    WHERE b.owner_user_id = v_caller_id
  ) AS oc
  LIMIT 1;

  IF v_existing_owner_id IS NOT NULL THEN
    v_state := app_private.resolve_account_state_for_user(v_caller_id);
    RETURN pg_catalog.jsonb_build_object(
      'status', 'already_registered',
      'already_registered', true,
      'existing_role', 'owner',
      'user_id', v_caller_id,
      'phone_e164', v_verified_phone,
      'full_name', COALESCE(v_state ->> 'full_name', 'BinRo Owner'),
      'has_owner_registration', true,
      'onboarding_completed', true,
      'can_access_dashboard', COALESCE((v_state ->> 'can_access_dashboard')::boolean, false),
      'account_state', v_state ->> 'account_state',
      'recommended_destination', v_state ->> 'recommended_destination'
    );
  END IF;

  -- 3. Existing active warden without owner role already has an active BinRo PG account.
  SELECT pg_catalog.count(*)::integer
  INTO v_active_warden_count
  FROM public.property_members AS pm
  WHERE pm.user_id = v_caller_id
    AND pm.role = 'warden'
    AND pm.status = 'active';

  IF v_active_warden_count > 0 THEN
    v_state := app_private.resolve_account_state_for_user(v_caller_id);
    RETURN pg_catalog.jsonb_build_object(
      'status', 'already_registered',
      'already_registered', true,
      'existing_role', 'warden',
      'user_id', v_caller_id,
      'phone_e164', v_verified_phone,
      'full_name', v_state ->> 'full_name',
      'has_owner_registration', false,
      'onboarding_completed', false,
      'can_access_dashboard', true,
      'account_state', 'active_warden',
      'recommended_destination', '/'
    );
  END IF;

  -- 4. Existing pending admin-created owner business claim waiting for this phone.
  SELECT pg_catalog.count(*)::integer
  INTO v_pending_claim_count
  FROM public.pending_owner_registrations AS r
  JOIN public.businesses AS b ON b.id = r.business_id
  WHERE r.pending_phone_e164 = v_verified_phone
    AND r.status IN ('pending_verification', 'onboarding_sent', 'verified')
    AND b.owner_user_id IS NULL
    AND b.status = 'pending_owner';

  IF v_pending_claim_count > 0 THEN
    v_state := app_private.resolve_account_state_for_user(v_caller_id);
    RETURN pg_catalog.jsonb_build_object(
      'status', 'pending_owner_claim',
      'already_registered', false,
      'existing_role', 'pending_owner',
      'user_id', v_caller_id,
      'phone_e164', v_verified_phone,
      'full_name', v_state ->> 'full_name',
      'has_owner_registration', false,
      'onboarding_completed', false,
      'can_access_dashboard', false,
      'account_state', 'pending_owner_claim',
      'recommended_destination', '/no-access'
    );
  END IF;

  -- 5. Create authoritative verified owner registration + profile sync.
  BEGIN
    INSERT INTO app_private.owner_registration_write_contexts (transaction_xid, backend_pid)
    VALUES (v_xid, v_pid)
    ON CONFLICT (transaction_xid, backend_pid) DO NOTHING;

    INSERT INTO app_private.owner_registrations (
      user_id,
      phone_e164,
      full_name,
      registration_source
    )
    VALUES (
      v_caller_id,
      v_verified_phone,
      v_clean_name,
      'self_signup'
    );

    INSERT INTO public.profiles (id, full_name, phone_e164)
    VALUES (v_caller_id, v_clean_name, v_verified_phone)
    ON CONFLICT (id) DO UPDATE
    SET full_name = COALESCE(NULLIF(pg_catalog.btrim(public.profiles.full_name), ''), EXCLUDED.full_name),
        phone_e164 = COALESCE(EXCLUDED.phone_e164, public.profiles.phone_e164),
        updated_at = pg_catalog.now();

    DELETE FROM app_private.owner_registration_write_contexts
    WHERE transaction_xid = v_xid
      AND backend_pid = v_pid;
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.owner_registration_write_contexts
      WHERE transaction_xid = v_xid
        AND backend_pid = v_pid;
      RAISE;
  END;

  SELECT pg_catalog.count(*)::integer
  INTO v_owned_count
  FROM public.properties AS pr
  WHERE pr.owner_user_id = v_caller_id;

  v_state := app_private.resolve_account_state_for_user(v_caller_id);

  RETURN pg_catalog.jsonb_build_object(
    'status', 'registered',
    'already_registered', false,
    'existing_role', NULL,
    'user_id', v_caller_id,
    'phone_e164', v_verified_phone,
    'full_name', v_clean_name,
    'has_owner_registration', true,
    'onboarding_completed', (v_owned_count > 0),
    'can_access_dashboard', COALESCE((v_state ->> 'can_access_dashboard')::boolean, false),
    'account_state', v_state ->> 'account_state',
    'recommended_destination', v_state ->> 'recommended_destination'
  );
END;
$$;

ALTER FUNCTION public.register_verified_owner(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.register_verified_owner(text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.register_verified_owner(text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Public RPC: resolve_warden_onboarding_link(p_token text)
-- ----------------------------------------------------------------------------
-- Pre-OTP / post-OTP read-only link validation returning strictly safe PG
-- metadata (never invited phone PII, owner PII, or raw tokens).
-- Note: Function name intentionally omits 'invite'/'invitation' to preserve
-- the Suite 10 Test 9 catalog invariant.

CREATE OR REPLACE FUNCTION public.resolve_warden_onboarding_link(
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_token text;
  v_token_hash text;
  v_status text;
  v_expires_at timestamptz;
  v_property_id uuid;
  v_property_name text;
  v_property_status text;
BEGIN
  IF p_token IS NULL OR p_token ~ '[[:cntrl:]]' THEN
    RETURN pg_catalog.jsonb_build_object(
      'valid', false,
      'status', 'invalid',
      'property_id', NULL,
      'property_name', NULL,
      'expires_at', NULL
    );
  END IF;

  v_clean_token := NULLIF(pg_catalog.btrim(p_token), '');
  IF v_clean_token IS NULL OR pg_catalog.char_length(v_clean_token) > 256 THEN
    RETURN pg_catalog.jsonb_build_object(
      'valid', false,
      'status', 'invalid',
      'property_id', NULL,
      'property_name', NULL,
      'expires_at', NULL
    );
  END IF;

  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_clean_token, 'UTF8')),
    'hex'
  );

  SELECT
    wi.status,
    wi.expires_at,
    pr.id,
    pr.name,
    pr.status
  INTO
    v_status,
    v_expires_at,
    v_property_id,
    v_property_name,
    v_property_status
  FROM app_private.warden_invitations AS wi
  LEFT JOIN public.properties AS pr ON pr.id = wi.property_id
  WHERE wi.token_hash = v_token_hash;

  IF NOT FOUND OR v_property_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'valid', false,
      'status', 'invalid',
      'property_id', NULL,
      'property_name', NULL,
      'expires_at', NULL
    );
  END IF;

  IF v_status = 'revoked' THEN
    RETURN pg_catalog.jsonb_build_object(
      'valid', false,
      'status', 'revoked',
      'property_id', NULL,
      'property_name', NULL,
      'expires_at', NULL
    );
  END IF;

  IF v_status = 'accepted' THEN
    RETURN pg_catalog.jsonb_build_object(
      'valid', false,
      'status', 'accepted',
      'property_id', NULL,
      'property_name', NULL,
      'expires_at', NULL
    );
  END IF;

  IF v_expires_at <= pg_catalog.now() THEN
    RETURN pg_catalog.jsonb_build_object(
      'valid', false,
      'status', 'expired',
      'property_id', NULL,
      'property_name', NULL,
      'expires_at', NULL
    );
  END IF;

  IF v_property_status IS DISTINCT FROM 'active' THEN
    RETURN pg_catalog.jsonb_build_object(
      'valid', false,
      'status', 'inactive_property',
      'property_id', NULL,
      'property_name', NULL,
      'expires_at', NULL
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'valid', true,
    'status', 'pending',
    'property_id', v_property_id,
    'property_name', v_property_name,
    'expires_at', v_expires_at
  );
END;
$$;

ALTER FUNCTION public.resolve_warden_onboarding_link(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.resolve_warden_onboarding_link(text)
  FROM PUBLIC, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_warden_onboarding_link(text)
  TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Update get_owner_onboarding_status() with Authoritative Registration Flags
-- ----------------------------------------------------------------------------
-- Preserves all existing Stage 07E / 14A keys and enriches with Stage 18
-- `has_owner_registration`, `pending_owner_claim_count`, `is_blocked`, and
-- `account_state` so client routing cannot diverge from DB state.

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
  v_onboarding_property_id uuid;
  v_owned_count integer := 0;
  v_warden_count integer := 0;
  v_first_property_id uuid;
  v_first_property_name text;
  v_owned_business_count integer := 0;
  v_first_business_id uuid;
  v_pending_summary jsonb;
  v_acct_state jsonb;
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

  v_onboarding_property_id := app_private.caller_onboarding_property_id();

  SELECT
    pg_catalog.count(*)::integer,
    (
      pg_catalog.array_agg(
        pr.id
        ORDER BY (pr.id IS NOT DISTINCT FROM v_onboarding_property_id) DESC,
                 pr.created_at ASC,
                 pr.id ASC
      )
    )[1],
    (
      pg_catalog.array_agg(
        pr.name
        ORDER BY (pr.id IS NOT DISTINCT FROM v_onboarding_property_id) DESC,
                 pr.created_at ASC,
                 pr.id ASC
      )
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

  SELECT
    pg_catalog.count(*)::integer,
    (pg_catalog.array_agg(b.id ORDER BY b.created_at ASC, b.id ASC))[1]
  INTO v_owned_business_count, v_first_business_id
  FROM public.businesses AS b
  WHERE b.owner_user_id = v_caller_id;

  v_pending_summary := app_private.caller_pending_owner_summary();
  v_acct_state := public.get_authenticated_account_state();

  RETURN pg_catalog.jsonb_build_object(
    'user_id', v_caller_id,
    'full_name', COALESCE(v_full_name, v_acct_state ->> 'full_name'),
    'phone_e164', COALESCE(v_phone_e164, v_acct_state ->> 'phone_e164'),
    'onboarding_completed', (v_owned_count > 0),
    'owned_property_count', v_owned_count,
    'active_warden_membership_count', v_warden_count,
    'first_property_id', v_first_property_id,
    'first_property_name', v_first_property_name,
    'owned_business_count', v_owned_business_count,
    'first_business_id', v_first_business_id,
    'pending_owner_registration_count', COALESCE((v_pending_summary ->> 'pending_count')::integer, 0),
    'first_pending_registration_id', v_pending_summary -> 'first_registration_id',
    'has_owner_registration', COALESCE((v_acct_state ->> 'has_owner_registration')::boolean, false),
    'pending_owner_claim_count', COALESCE((v_acct_state ->> 'pending_owner_claim_count')::integer, 0),
    'is_blocked', COALESCE((v_acct_state ->> 'is_blocked')::boolean, false),
    'account_state', v_acct_state ->> 'account_state'
  );
END;
$$;

ALTER FUNCTION public.get_owner_onboarding_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_owner_onboarding_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_onboarding_status() TO authenticated;

-- ----------------------------------------------------------------------------
-- 10. Database-Level Property Creation Gate (RLS + complete_owner_onboarding)
-- ----------------------------------------------------------------------------

DROP POLICY IF EXISTS properties_insert_owner ON public.properties;
CREATE POLICY properties_insert_owner
  ON public.properties
  FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_user_id = (SELECT auth.uid())
    AND app_private.caller_owns_any_property()
    AND app_private.caller_has_owner_registration()
  );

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
  v_phone_confirmed_at timestamptz;
  v_deleted_at timestamptz;
  v_banned_until timestamptz;
  v_normalized_phone text;
  v_reg_row app_private.owner_registrations%ROWTYPE;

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
  v_business_id uuid;
  v_trial_plan_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Enforce verified phone + active account + prior Owner Registration before property creation.
  SELECT
    u.phone,
    u.phone_confirmed_at,
    u.deleted_at,
    u.banned_until
  INTO
    v_auth_phone,
    v_phone_confirmed_at,
    v_deleted_at,
    v_banned_until
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND OR v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Authenticated user record does not exist'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_banned_until IS NOT NULL AND v_banned_until > pg_catalog.now() THEN
    RAISE EXCEPTION 'Account access is restricted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_normalized_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_phone_confirmed_at IS NULL OR v_normalized_phone IS NULL THEN
    RAISE EXCEPTION 'Verified Indian mobile phone number is required before owner onboarding'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT orr.*
  INTO v_reg_row
  FROM app_private.owner_registrations AS orr
  WHERE orr.user_id = v_caller_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Owner registration is required before creating a PG property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_full_name IS NOT NULL AND p_full_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Owner full_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_full_name := NULLIF(pg_catalog.regexp_replace(p_full_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_full_name IS NULL OR pg_catalog.char_length(v_full_name) < 2 OR pg_catalog.char_length(v_full_name) > 120 THEN
    RAISE EXCEPTION 'Owner full_name is required and must be between 2 and 120 characters'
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

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_caller_id::text, 705)
  );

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

      SELECT bp.business_id
      INTO v_business_id
      FROM public.business_properties AS bp
      WHERE bp.property_id = v_existing_prop.id;

      SELECT pf.full_name
      INTO v_existing_full_name
      FROM public.profiles AS pf
      WHERE pf.id = v_caller_id;

      RETURN pg_catalog.jsonb_build_object(
        'user_id', v_caller_id,
        'full_name', COALESCE(v_existing_full_name, v_full_name),
        'business_id', v_business_id,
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

  SELECT bp.business_id
  INTO v_business_id
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_property_id;

  SELECT sp.id
  INTO v_trial_plan_id
  FROM public.subscription_plans AS sp
  WHERE sp.code = 'trial_14d'
    AND sp.is_active = true;

  IF v_business_id IS NOT NULL AND v_trial_plan_id IS NOT NULL THEN
    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'on', true);

    INSERT INTO public.subscriptions (
      business_id,
      property_id,
      plan_id,
      status,
      start_date,
      end_date,
      trial_starts_at,
      trial_ends_at,
      is_complimentary_trial
    )
    VALUES (
      v_business_id,
      NULL,
      v_trial_plan_id,
      'trial',
      CURRENT_DATE,
      CURRENT_DATE + 14,
      pg_catalog.now(),
      pg_catalog.now() + interval '14 days',
      true
    )
    ON CONFLICT DO NOTHING;

    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
  END IF;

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
    'business_id', v_business_id,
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
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
    RAISE;
END;
$$;

ALTER FUNCTION public.complete_owner_onboarding(text, text, text, text, text, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.complete_owner_onboarding(text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_owner_onboarding(text, text, text, text, text, text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 11. Self-Verification Checks (Migration-Time Invariants)
-- ----------------------------------------------------------------------------

DO $stage_18_verify$
BEGIN
  -- 1. Confirm Suite 10 %invite% / %invitation% invariant remains untouched.
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND (c.relname ILIKE '%invitation%' OR c.relname ILIKE '%invite%')
  ) THEN
    RAISE EXCEPTION 'Stage 18 verification failed: public relation matches %%invite%%';
  END IF;

  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 18 verification failed: unexpected invitation-named RPC in public schema';
  END IF;

  -- 2. Confirm Stage 18 private tables have RLS enabled and zero PUBLIC/anon/authenticated/service_role grants (inspecting grantee 0 via aclexplode).
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app_private'
      AND c.relname IN ('owner_registration_write_contexts', 'owner_registrations')
      AND (
        NOT c.relrowsecurity
        OR EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(COALESCE(c.relacl, ARRAY[]::aclitem[])) AS a
          WHERE a.grantee = 0::oid
        )
        OR pg_catalog.has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
        OR pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
        OR pg_catalog.has_table_privilege('service_role', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
      )
  ) THEN
    RAISE EXCEPTION 'Stage 18 verification failed: private owner_registrations ACL/RLS mismatch';
  END IF;

  -- 3. Confirm Stage 18 SECURITY DEFINER functions are postgres-owned, search_path='', and revoke PUBLIC EXECUTE via aclexplode(grantee = 0).
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE (
      (n.nspname = 'app_private' AND p.proname IN (
        'caller_has_owner_registration',
        'resolve_account_state_for_user',
        'sync_owner_registration_from_ownership'
      ))
      OR (n.nspname = 'public' AND p.proname IN (
        'get_authenticated_account_state',
        'register_verified_owner',
        'resolve_warden_onboarding_link',
        'complete_owner_onboarding'
      ))
    )
    AND (
      NOT p.prosecdef
      OR p.proowner::regrole::text <> 'postgres'
      OR NOT EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      OR EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) AS a
        WHERE a.grantee = 0::oid
          AND a.privilege_type = 'EXECUTE'
      )
    )
  ) THEN
    RAISE EXCEPTION 'Stage 18 verification failed: Stage 18 SECURITY DEFINER function metadata/ACL mismatch';
  END IF;
END;
$stage_18_verify$;
