-- ============================================================================
-- BinRo PG — Stage 07F: Warden Invitation Database & Security
-- ============================================================================
-- Applies after: 20261205050000_stage_07e_2_deterministic_first_property.sql
--
-- Scope:
--   1. Ensure pgcrypto is installed in extensions schema for CSPRNG token bytes.
--   2. Close direct client INSERT into public.property_members (revoke INSERT
--      from PUBLIC/anon/authenticated and drop property_members_insert_owner)
--      while preserving legitimate SELECT/UPDATE(status) isolation and owner
--      representation via public.properties.owner_user_id.
--   3. Add BEFORE UPDATE identity/property/role immutability guard on
--      public.property_members.
--   4. Create private tables in unexposed app_private schema:
--        - app_private.warden_invitations (token hashes only, never raw tokens)
--        - app_private.warden_invitation_audit_logs (append-only audit trail)
--   5. Create internal helpers:
--        - app_private.normalize_indian_e164_phone(text)
--        - app_private.guard_warden_invitation_transition()
--        - app_private.guard_warden_invitation_no_delete()
--        - app_private.guard_warden_invitation_audit_insert()
--        - app_private.guard_warden_invitation_audit_immutable()
--        - app_private.append_warden_invitation_audit_log(...)
--   6. Create owner/invitee RPCs in public schema (revoked from PUBLIC/anon,
--      granted to authenticated):
--        - public.create_warden_invitation(uuid, text, integer DEFAULT 168)
--        - public.list_property_warden_invitations(uuid)
--        - public.revoke_warden_invitation(uuid)
--        - public.accept_warden_invitation(text)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------------------
-- 1. Harden public.property_members Against Direct Client Membership Creation
-- ----------------------------------------------------------------------------

REVOKE INSERT ON TABLE public.property_members FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS property_members_insert_owner ON public.property_members;

CREATE OR REPLACE FUNCTION app_private.guard_property_member_identity_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.property_id IS DISTINCT FROM NEW.property_id
     OR OLD.user_id IS DISTINCT FROM NEW.user_id
     OR OLD.role IS DISTINCT FROM NEW.role
     OR OLD.invited_by IS DISTINCT FROM NEW.invited_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
    RAISE EXCEPTION 'property_members identity, property, role, and audit fields are immutable'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_member_identity_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_member_identity_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_property_member_identity_immutable_trg ON public.property_members;
CREATE TRIGGER guard_property_member_identity_immutable_trg
  BEFORE UPDATE ON public.property_members
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_property_member_identity_immutable();

-- ----------------------------------------------------------------------------
-- 2. Strict Indian Mobile E.164 Normalizer (app_private)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.normalize_indian_e164_phone(p_raw_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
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

  -- Reject any characters outside digits, +, whitespace (ASCII/NBSP), and hyphen.
  IF p_raw_phone ~ ('[^0-9+[:space:]' || pg_catalog.chr(160) || '-]') THEN
    RETURN NULL;
  END IF;

  v_compact := pg_catalog.regexp_replace(
    p_raw_phone,
    '([[:space:]]|' || pg_catalog.chr(160) || '|-)+',
    '',
    'g'
  );

  IF v_compact ~ '^\+91[6-9][0-9]{9}$' THEN
    RETURN v_compact;
  END IF;

  IF v_compact ~ '^91[6-9][0-9]{9}$' THEN
    RETURN '+' || v_compact;
  END IF;

  IF v_compact ~ '^[6-9][0-9]{9}$' THEN
    RETURN '+91' || v_compact;
  END IF;

  RETURN NULL;
END;
$$;

ALTER FUNCTION app_private.normalize_indian_e164_phone(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.normalize_indian_e164_phone(text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Warden Invitations Table (app_private.warden_invitations)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.warden_invitations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  invited_phone_e164 text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending',
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT warden_invitations_phone_indian_e164_chk
    CHECK (invited_phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  CONSTRAINT warden_invitations_token_hash_sha256_chk
    CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT warden_invitations_status_valid_chk
    CHECK (status IN ('pending', 'accepted', 'revoked')),
  CONSTRAINT warden_invitations_expiry_bounds_chk
    CHECK (
      expires_at > created_at
      AND expires_at <= created_at + interval '30 days'
    ),
  CONSTRAINT warden_invitations_lifecycle_chk
    CHECK (
      (
        status = 'pending'
        AND accepted_at IS NULL
        AND accepted_by IS NULL
        AND revoked_at IS NULL
        AND revoked_by IS NULL
      )
      OR (
        status = 'accepted'
        AND accepted_at IS NOT NULL
        AND accepted_by IS NOT NULL
        AND accepted_by <> created_by
        AND revoked_at IS NULL
        AND revoked_by IS NULL
      )
      OR (
        status = 'revoked'
        AND revoked_at IS NOT NULL
        AND revoked_by IS NOT NULL
        AND accepted_at IS NULL
        AND accepted_by IS NULL
      )
    )
);

CREATE INDEX warden_invitations_property_created_idx
  ON app_private.warden_invitations (property_id, created_at DESC, id DESC);

CREATE INDEX warden_invitations_property_phone_pending_idx
  ON app_private.warden_invitations (property_id, invited_phone_e164, expires_at)
  WHERE status = 'pending';

CREATE INDEX warden_invitations_created_by_idx
  ON app_private.warden_invitations (created_by);

CREATE INDEX warden_invitations_accepted_by_idx
  ON app_private.warden_invitations (accepted_by)
  WHERE accepted_by IS NOT NULL;

CREATE INDEX warden_invitations_revoked_by_idx
  ON app_private.warden_invitations (revoked_by)
  WHERE revoked_by IS NOT NULL;

CREATE TRIGGER set_warden_invitations_updated_at
  BEFORE UPDATE ON app_private.warden_invitations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

CREATE OR REPLACE FUNCTION app_private.guard_warden_invitation_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF OLD.id IS DISTINCT FROM NEW.id
     OR OLD.property_id IS DISTINCT FROM NEW.property_id
     OR OLD.invited_phone_e164 IS DISTINCT FROM NEW.invited_phone_e164
     OR OLD.token_hash IS DISTINCT FROM NEW.token_hash
     OR OLD.created_by IS DISTINCT FROM NEW.created_by
     OR OLD.created_at IS DISTINCT FROM NEW.created_at
     OR OLD.expires_at IS DISTINCT FROM NEW.expires_at THEN
    RAISE EXCEPTION 'Warden invitation core attributes are immutable after creation'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'Terminal warden invitation status (%) cannot be modified', OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status NOT IN ('accepted', 'revoked') THEN
    RAISE EXCEPTION 'Invalid warden invitation state transition from % to %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_warden_invitation_transition() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_warden_invitation_transition() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_warden_invitation_transition_trg ON app_private.warden_invitations;
CREATE TRIGGER guard_warden_invitation_transition_trg
  BEFORE UPDATE ON app_private.warden_invitations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_warden_invitation_transition();

CREATE OR REPLACE FUNCTION app_private.guard_warden_invitation_no_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'warden_invitations records cannot be deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_warden_invitation_no_delete() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_warden_invitation_no_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_warden_invitation_no_delete_trg ON app_private.warden_invitations;
CREATE TRIGGER guard_warden_invitation_no_delete_trg
  BEFORE DELETE ON app_private.warden_invitations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_warden_invitation_no_delete();

ALTER TABLE app_private.warden_invitations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.warden_invitations FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Warden Invitation Audit Trail (app_private.warden_invitation_audit_logs)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.warden_invitation_audit_logs (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  invitation_id uuid NOT NULL REFERENCES app_private.warden_invitations(id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  action text NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  transaction_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT warden_invitation_audit_action_valid_chk
    CHECK (action IN ('created', 'accepted', 'revoked')),
  CONSTRAINT warden_invitation_audit_metadata_object_chk
    CHECK (pg_catalog.jsonb_typeof(metadata) = 'object'),
  CONSTRAINT warden_invitation_audit_no_secret_keys_chk
    CHECK (NOT (metadata ? 'token') AND NOT (metadata ? 'raw_token') AND NOT (metadata ? 'token_hash'))
);

CREATE INDEX warden_invitation_audit_invitation_idx
  ON app_private.warden_invitation_audit_logs (invitation_id, created_at ASC, id ASC);

CREATE INDEX warden_invitation_audit_property_idx
  ON app_private.warden_invitation_audit_logs (property_id, created_at DESC, id DESC);

CREATE INDEX warden_invitation_audit_actor_idx
  ON app_private.warden_invitation_audit_logs (actor_user_id);

CREATE OR REPLACE FUNCTION app_private.guard_warden_invitation_audit_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct insertion into warden_invitation_audit_logs is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.warden_invite_audit_write', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Audit writes must execute through app_private.append_warden_invitation_audit_log()'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id() THEN
    RAISE EXCEPTION 'Audit log transaction_xid must match active transaction'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_warden_invitation_audit_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_warden_invitation_audit_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_warden_invitation_audit_insert_trg ON app_private.warden_invitation_audit_logs;
CREATE TRIGGER guard_warden_invitation_audit_insert_trg
  BEFORE INSERT ON app_private.warden_invitation_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_warden_invitation_audit_insert();

CREATE OR REPLACE FUNCTION app_private.guard_warden_invitation_audit_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'warden_invitation_audit_logs is append-only and cannot be updated or deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_warden_invitation_audit_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_warden_invitation_audit_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_warden_invitation_audit_immutable_trg ON app_private.warden_invitation_audit_logs;
CREATE TRIGGER guard_warden_invitation_audit_immutable_trg
  BEFORE UPDATE OR DELETE ON app_private.warden_invitation_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_warden_invitation_audit_immutable();

ALTER TABLE app_private.warden_invitation_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE app_private.warden_invitation_audit_logs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.append_warden_invitation_audit_log(
  p_invitation_id uuid,
  p_property_id uuid,
  p_action text,
  p_actor_user_id uuid,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_audit_id uuid;
  v_safe_metadata jsonb;
BEGIN
  IF p_invitation_id IS NULL
     OR p_property_id IS NULL
     OR p_action IS NULL
     OR p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'invitation_id, property_id, action, and actor_user_id are required for audit logging'
      USING ERRCODE = 'check_violation';
  END IF;

  v_safe_metadata := COALESCE(p_metadata, '{}'::jsonb);

  PERFORM pg_catalog.set_config('app_private.warden_invite_audit_write', 'on', true);

  INSERT INTO app_private.warden_invitation_audit_logs (
    invitation_id,
    property_id,
    action,
    actor_user_id,
    metadata
  )
  VALUES (
    p_invitation_id,
    p_property_id,
    p_action,
    p_actor_user_id,
    v_safe_metadata
  )
  RETURNING id INTO v_audit_id;

  PERFORM pg_catalog.set_config('app_private.warden_invite_audit_write', 'off', true);

  RETURN v_audit_id;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.warden_invite_audit_write', 'off', true);
    RAISE;
END;
$$;

ALTER FUNCTION app_private.append_warden_invitation_audit_log(uuid, uuid, text, uuid, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.append_warden_invitation_audit_log(uuid, uuid, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Public RPC A: create_warden_invitation
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_warden_invitation(
  p_property_id uuid,
  p_invited_phone text,
  p_expires_in_hours integer DEFAULT 168
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_auth_phone text;
  v_caller_phone_e164 text;
  v_invited_phone_e164 text;
  v_now timestamptz := pg_catalog.now();
  v_expires_at timestamptz;
  v_raw_token text;
  v_token_hash text;
  v_invitation_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL THEN
    RAISE EXCEPTION 'property_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_invited_phone_e164 := app_private.normalize_indian_e164_phone(p_invited_phone);
  IF v_invited_phone_e164 IS NULL THEN
    RAISE EXCEPTION 'Invited phone must be a valid Indian mobile number (+91XXXXXXXXXX)'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_expires_in_hours IS NULL
     OR p_expires_in_hours < 1
     OR p_expires_in_hours > 720 THEN
    RAISE EXCEPTION 'expires_in_hours must be between 1 and 720 hours (30 days maximum)'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock and verify property ownership via canonical owner_user_id.
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_prop_owner_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the property owner may create warden invitations'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Cannot create warden invitations for an inactive or archived property'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Prevent owner from inviting their own verified phone number.
  SELECT u.phone
  INTO v_auth_phone
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user record does not exist'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_caller_phone_e164 := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_caller_phone_e164 IS NOT NULL AND v_caller_phone_e164 = v_invited_phone_e164 THEN
    RAISE EXCEPTION 'Property owner cannot invite their own phone number as a warden'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Generate 256-bit CSPRNG token and store only its one-way SHA-256 hex hash.
  v_raw_token := 'binro_inv_' || pg_catalog.encode(extensions.gen_random_bytes(32), 'hex');
  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_raw_token, 'UTF8')),
    'hex'
  );
  v_expires_at := v_now + pg_catalog.make_interval(hours => p_expires_in_hours);

  INSERT INTO app_private.warden_invitations (
    property_id,
    invited_phone_e164,
    token_hash,
    status,
    created_by,
    created_at,
    expires_at
  )
  VALUES (
    p_property_id,
    v_invited_phone_e164,
    v_token_hash,
    'pending',
    v_caller_id,
    v_now,
    v_expires_at
  )
  RETURNING id INTO v_invitation_id;

  PERFORM app_private.append_warden_invitation_audit_log(
    v_invitation_id,
    p_property_id,
    'created',
    v_caller_id,
    pg_catalog.jsonb_build_object(
      'invited_phone_e164', v_invited_phone_e164,
      'expires_at', v_expires_at
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'invitation_id', v_invitation_id,
    'property_id', p_property_id,
    'invited_phone_e164', v_invited_phone_e164,
    'status', 'pending',
    'token', v_raw_token,
    'created_at', v_now,
    'expires_at', v_expires_at
  );
END;
$$;

ALTER FUNCTION public.create_warden_invitation(uuid, text, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_warden_invitation(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_warden_invitation(uuid, text, integer) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Public RPC B: list_property_warden_invitations
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.list_property_warden_invitations(
  p_property_id uuid
)
RETURNS TABLE (
  id uuid,
  property_id uuid,
  invited_phone_e164 text,
  status text,
  is_expired boolean,
  created_by uuid,
  created_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  revoked_by uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL THEN
    RAISE EXCEPTION 'property_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p.owner_user_id
  INTO v_prop_owner_id
  FROM public.properties AS p
  WHERE p.id = p_property_id;

  IF NOT FOUND OR v_prop_owner_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the property owner may view warden invitations'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT
    wi.id,
    wi.property_id,
    wi.invited_phone_e164,
    CASE
      WHEN wi.status = 'pending' AND wi.expires_at <= pg_catalog.now() THEN 'expired'
      ELSE wi.status
    END AS status,
    (wi.status = 'pending' AND wi.expires_at <= pg_catalog.now()) AS is_expired,
    wi.created_by,
    wi.created_at,
    wi.expires_at,
    wi.accepted_at,
    wi.accepted_by,
    wi.revoked_at,
    wi.revoked_by
  FROM app_private.warden_invitations AS wi
  WHERE wi.property_id = p_property_id
  ORDER BY wi.created_at DESC, wi.id DESC;
END;
$$;

ALTER FUNCTION public.list_property_warden_invitations(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_property_warden_invitations(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_property_warden_invitations(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Public RPC C: revoke_warden_invitation
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.revoke_warden_invitation(
  p_invitation_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_property_id uuid;
  v_prop_owner_id uuid;
  v_inv app_private.warden_invitations%ROWTYPE;
  v_revoked_at timestamptz := pg_catalog.now();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'invitation_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT wi.property_id
  INTO v_property_id
  FROM app_private.warden_invitations AS wi
  WHERE wi.id = p_invitation_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warden invitation is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Lock order: public.properties (FOR SHARE) -> app_private.warden_invitations (FOR UPDATE).
  SELECT p.owner_user_id
  INTO v_prop_owner_id
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND OR v_prop_owner_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the property owner may revoke this warden invitation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT wi.*
  INTO v_inv
  FROM app_private.warden_invitations AS wi
  WHERE wi.id = p_invitation_id
  FOR UPDATE;

  IF NOT FOUND OR v_inv.property_id IS DISTINCT FROM v_property_id THEN
    RAISE EXCEPTION 'Warden invitation is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_inv.status = 'accepted' THEN
    RAISE EXCEPTION 'Accepted warden invitation cannot be revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.status = 'revoked' THEN
    RAISE EXCEPTION 'Warden invitation has already been revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'Expired warden invitation cannot be revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE app_private.warden_invitations
  SET status = 'revoked',
      revoked_at = v_revoked_at,
      revoked_by = v_caller_id
  WHERE id = p_invitation_id;

  PERFORM app_private.append_warden_invitation_audit_log(
    p_invitation_id,
    v_property_id,
    'revoked',
    v_caller_id,
    pg_catalog.jsonb_build_object(
      'invited_phone_e164', v_inv.invited_phone_e164,
      'revoked_at', v_revoked_at
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'invitation_id', p_invitation_id,
    'property_id', v_property_id,
    'invited_phone_e164', v_inv.invited_phone_e164,
    'status', 'revoked',
    'revoked_at', v_revoked_at,
    'revoked_by', v_caller_id
  );
END;
$$;

ALTER FUNCTION public.revoke_warden_invitation(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.revoke_warden_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_warden_invitation(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Public RPC D: accept_warden_invitation
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.accept_warden_invitation(
  p_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_clean_token text;
  v_token_hash text;

  v_auth_phone text;
  v_verified_phone text;
  v_profile_phone text;
  v_profile_phone_norm text;

  v_invitation_id uuid;
  v_property_id uuid;
  v_prop_owner_id uuid;
  v_prop_name text;
  v_prop_status text;

  v_inv app_private.warden_invitations%ROWTYPE;
  v_existing_member_id uuid;
  v_member_id uuid;
  v_accepted_at timestamptz := pg_catalog.now();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_token IS NULL OR p_token ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Valid invitation token is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_token := NULLIF(pg_catalog.btrim(p_token), '');
  IF v_clean_token IS NULL OR pg_catalog.char_length(v_clean_token) > 256 THEN
    RAISE EXCEPTION 'Valid invitation token is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_token_hash := pg_catalog.encode(
    pg_catalog.sha256(pg_catalog.convert_to(v_clean_token, 'UTF8')),
    'hex'
  );

  -- Read authoritative verified phone from auth.users (never client-supplied).
  SELECT u.phone
  INTO v_auth_phone
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authenticated user record does not exist'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_verified_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_verified_phone IS NULL THEN
    RAISE EXCEPTION 'Verified Indian mobile phone number is required to accept an invitation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Cross-check synced profile phone if present.
  SELECT pf.phone_e164
  INTO v_profile_phone
  FROM public.profiles AS pf
  WHERE pf.id = v_caller_id;

  IF v_profile_phone IS NOT NULL THEN
    v_profile_phone_norm := app_private.normalize_indian_e164_phone(v_profile_phone);
    IF v_profile_phone_norm IS DISTINCT FROM v_verified_phone THEN
      RAISE EXCEPTION 'Profile phone synchronization mismatch prevents invitation acceptance'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  SELECT wi.id, wi.property_id
  INTO v_invitation_id, v_property_id
  FROM app_private.warden_invitations AS wi
  WHERE wi.token_hash = v_token_hash;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or unrecognized warden invitation token'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock order: public.properties (FOR SHARE) -> advisory membership lock ->
  --             app_private.warden_invitations (FOR UPDATE) -> public.property_members (FOR UPDATE).
  SELECT p.owner_user_id, p.name, p.status
  INTO v_prop_owner_id, v_prop_name, v_prop_status
  FROM public.properties AS p
  WHERE p.id = v_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target property does not exist'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_prop_owner_id = v_caller_id THEN
    RAISE EXCEPTION 'Property owner cannot accept a warden invitation for their own property'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Cannot accept warden invitation for an inactive or archived property'
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_property_id::text || ':' || v_caller_id::text, 706)
  );

  SELECT wi.*
  INTO v_inv
  FROM app_private.warden_invitations AS wi
  WHERE wi.id = v_invitation_id
  FOR UPDATE;

  IF NOT FOUND OR v_inv.property_id IS DISTINCT FROM v_property_id THEN
    RAISE EXCEPTION 'Invalid or unrecognized warden invitation token'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.status = 'revoked' THEN
    RAISE EXCEPTION 'Warden invitation has been revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.status = 'accepted' THEN
    RAISE EXCEPTION 'Warden invitation has already been accepted'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_inv.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'Warden invitation has expired'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_verified_phone IS DISTINCT FROM v_inv.invited_phone_e164 THEN
    RAISE EXCEPTION 'Verified phone number does not match the invited phone number'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_inv.created_by = v_caller_id THEN
    RAISE EXCEPTION 'Invitation creator cannot accept their own warden invitation'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pm.id
  INTO v_existing_member_id
  FROM public.property_members AS pm
  WHERE pm.property_id = v_property_id
    AND pm.user_id = v_caller_id
  FOR UPDATE;

  IF FOUND THEN
    RAISE EXCEPTION 'User already has an existing membership for this property'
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
    v_property_id,
    v_caller_id,
    'warden',
    'active',
    v_inv.created_by
  )
  RETURNING id INTO v_member_id;

  UPDATE app_private.warden_invitations
  SET status = 'accepted',
      accepted_at = v_accepted_at,
      accepted_by = v_caller_id
  WHERE id = v_invitation_id;

  PERFORM app_private.append_warden_invitation_audit_log(
    v_invitation_id,
    v_property_id,
    'accepted',
    v_caller_id,
    pg_catalog.jsonb_build_object(
      'property_member_id', v_member_id,
      'invited_phone_e164', v_inv.invited_phone_e164,
      'accepted_at', v_accepted_at
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'invitation_id', v_invitation_id,
    'property_id', v_property_id,
    'property_name', v_prop_name,
    'property_member_id', v_member_id,
    'user_id', v_caller_id,
    'role', 'warden',
    'status', 'active',
    'accepted_at', v_accepted_at
  );
END;
$$;

ALTER FUNCTION public.accept_warden_invitation(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.accept_warden_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_warden_invitation(text) TO authenticated;
