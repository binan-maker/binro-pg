-- ============================================================================
-- BinRo PG — Stage 12 Phase 5: Active Warden Roster & Lifecycle Management
-- ============================================================================
-- Forward-only additive migration introducing:
--   1. Table-level status-transition guard trigger on public.property_members
--      enforcing terminal 'revoked' state and blocking invalid jumps
--      (e.g. revoked -> active/suspended, invited -> active/suspended,
--      active/suspended -> invited) while preserving all existing Stage 02
--      and Stage 07F RLS policies, column grants, and active <-> suspended
--      transitions.
--   2. Append-only private audit table `app_private.property_member_audit_logs`
--      with RLS enabled, zero client privileges, GUC-gated insert trigger,
--      immutability trigger, and `app_private.append_property_member_audit_log`.
--   3. Private atomic transition helper
--      `app_private.transition_warden_membership_status(uuid, uuid, text)`.
--   4. Four narrowly scoped owner-only SECURITY DEFINER RPCs in `public`:
--      - `public.list_property_warden_roster(uuid, integer, integer)`
--      - `public.suspend_warden_membership(uuid, uuid)`
--      - `public.reactivate_warden_membership(uuid, uuid)`
--      - `public.revoke_warden_membership(uuid, uuid)`
--
-- Security invariants:
--   - Does NOT drop, rename, or weaken any existing table, column, policy,
--     grant, or RPC.
--   - Does NOT expose `app_private` objects or `auth.users` secrets/emails/
--     tokens/hashes.
--   - Every SECURITY DEFINER function is owned by `postgres`, pins
--     `SET search_path = ''`, fully qualifies all identifiers, revokes execute
--     from PUBLIC and anon, and verifies `auth.uid()` + property ownership.
--   - Consistent lock ordering (`properties FOR SHARE` ->
--     `property_members FOR UPDATE`) aligns with Stage 07F to avoid deadlocks.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Terminal-State & Valid-Transition Guard on public.property_members
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_property_member_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'Revoked warden membership is terminal and cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'invited' AND NEW.status <> 'revoked' THEN
    RAISE EXCEPTION 'Invited warden membership can only be revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'active' AND NEW.status NOT IN ('suspended', 'revoked') THEN
    RAISE EXCEPTION 'Active warden membership can only be suspended or revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'suspended' AND NEW.status NOT IN ('active', 'revoked') THEN
    RAISE EXCEPTION 'Suspended warden membership can only be reactivated or revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_member_status_transition() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_member_status_transition() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_property_member_status_transition_trg ON public.property_members;
CREATE TRIGGER guard_property_member_status_transition_trg
  BEFORE UPDATE OF status ON public.property_members
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_property_member_status_transition();

-- Supporting index for roster listing by property + status + recency
CREATE INDEX IF NOT EXISTS property_members_property_status_created_idx
  ON public.property_members (property_id, status, created_at DESC, id DESC);

-- Supporting index for correlating latest accepted invitation per (property, user)
CREATE INDEX IF NOT EXISTS warden_invitations_property_accepted_by_idx
  ON app_private.warden_invitations (property_id, accepted_by, accepted_at DESC, id DESC)
  WHERE status = 'accepted' AND accepted_by IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. Append-Only Private Audit Trail (app_private.property_member_audit_logs)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.property_member_audit_logs (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_member_id uuid NOT NULL REFERENCES public.property_members(id) ON DELETE RESTRICT,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  action text NOT NULL,
  previous_status text NOT NULL,
  new_status text NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  transaction_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT property_member_audit_action_valid_chk
    CHECK (action IN ('suspended', 'reactivated', 'revoked')),
  CONSTRAINT property_member_audit_prev_status_valid_chk
    CHECK (previous_status IN ('invited', 'active', 'suspended', 'revoked')),
  CONSTRAINT property_member_audit_new_status_valid_chk
    CHECK (new_status IN ('active', 'suspended', 'revoked')),
  CONSTRAINT property_member_audit_transition_coherent_chk
    CHECK (
      (action = 'suspended' AND previous_status = 'active' AND new_status = 'suspended')
      OR (action = 'reactivated' AND previous_status = 'suspended' AND new_status = 'active')
      OR (action = 'revoked' AND previous_status IN ('invited', 'active', 'suspended') AND new_status = 'revoked')
    ),
  CONSTRAINT property_member_audit_metadata_object_chk
    CHECK (pg_catalog.jsonb_typeof(metadata) = 'object'),
  CONSTRAINT property_member_audit_no_secret_keys_chk
    CHECK (
      NOT (metadata ? 'token')
      AND NOT (metadata ? 'raw_token')
      AND NOT (metadata ? 'token_hash')
      AND NOT (metadata ? 'password')
      AND NOT (metadata ? 'secret')
      AND NOT (metadata ? 'email')
      AND NOT (metadata ? 'phone')
      AND NOT (metadata ? 'phone_e164')
    )
);

CREATE INDEX IF NOT EXISTS property_member_audit_member_idx
  ON app_private.property_member_audit_logs (property_member_id, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS property_member_audit_property_idx
  ON app_private.property_member_audit_logs (property_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS property_member_audit_actor_idx
  ON app_private.property_member_audit_logs (actor_user_id);

CREATE INDEX IF NOT EXISTS property_member_audit_target_idx
  ON app_private.property_member_audit_logs (target_user_id);

CREATE OR REPLACE FUNCTION app_private.guard_property_member_audit_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct insertion into property_member_audit_logs is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.property_member_audit_write', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Audit writes must execute through app_private.append_property_member_audit_log()'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id() THEN
    RAISE EXCEPTION 'Audit log transaction_xid must match active transaction'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_member_audit_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_member_audit_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_property_member_audit_insert_trg ON app_private.property_member_audit_logs;
CREATE TRIGGER guard_property_member_audit_insert_trg
  BEFORE INSERT ON app_private.property_member_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_property_member_audit_insert();

CREATE OR REPLACE FUNCTION app_private.guard_property_member_audit_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'property_member_audit_logs is append-only and cannot be updated or deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_property_member_audit_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_member_audit_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_property_member_audit_immutable_trg ON app_private.property_member_audit_logs;
CREATE TRIGGER guard_property_member_audit_immutable_trg
  BEFORE UPDATE OR DELETE ON app_private.property_member_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_property_member_audit_immutable();

ALTER TABLE app_private.property_member_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.property_member_audit_logs FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.append_property_member_audit_log(
  p_property_member_id uuid,
  p_property_id uuid,
  p_target_user_id uuid,
  p_action text,
  p_previous_status text,
  p_new_status text,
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
  IF p_property_member_id IS NULL
     OR p_property_id IS NULL
     OR p_target_user_id IS NULL
     OR p_action IS NULL
     OR p_previous_status IS NULL
     OR p_new_status IS NULL
     OR p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'All required fields must be provided for property member audit logging'
      USING ERRCODE = 'check_violation';
  END IF;

  v_safe_metadata := COALESCE(p_metadata, '{}'::jsonb);

  PERFORM pg_catalog.set_config('app_private.property_member_audit_write', 'on', true);

  INSERT INTO app_private.property_member_audit_logs (
    property_member_id,
    property_id,
    target_user_id,
    action,
    previous_status,
    new_status,
    actor_user_id,
    metadata
  )
  VALUES (
    p_property_member_id,
    p_property_id,
    p_target_user_id,
    p_action,
    p_previous_status,
    p_new_status,
    p_actor_user_id,
    v_safe_metadata
  )
  RETURNING id INTO v_audit_id;

  PERFORM pg_catalog.set_config('app_private.property_member_audit_write', 'off', true);

  RETURN v_audit_id;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.property_member_audit_write', 'off', true);
    RAISE;
END;
$$;

ALTER FUNCTION app_private.append_property_member_audit_log(uuid, uuid, uuid, text, text, text, uuid, jsonb)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.append_property_member_audit_log(uuid, uuid, uuid, text, text, text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Private Atomic Lifecycle Transition Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.transition_warden_membership_status(
  p_property_id uuid,
  p_membership_id uuid,
  p_target_status text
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
  v_member RECORD;
  v_action text;
  v_updated_at timestamptz;
  v_audit_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_membership_id IS NULL THEN
    RAISE EXCEPTION 'property_id and membership_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_status NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'Unsupported target warden membership status'
      USING ERRCODE = 'check_violation';
  END IF;

  v_action := CASE p_target_status
    WHEN 'suspended' THEN 'suspended'
    WHEN 'active' THEN 'reactivated'
    ELSE 'revoked'
  END;

  -- Lock order: properties (FOR SHARE) -> property_members (FOR UPDATE)
  SELECT p.owner_user_id, p.status
  INTO v_prop_owner_id, v_prop_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_prop_owner_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the property owner can manage wardens for this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Cannot update warden access for an inactive property'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pm.id, pm.property_id, pm.user_id, pm.role, pm.status, pm.updated_at
  INTO v_member
  FROM public.property_members AS pm
  WHERE pm.id = p_membership_id
    AND pm.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the property owner can manage wardens for this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_member.role IS DISTINCT FROM 'warden' THEN
    RAISE EXCEPTION 'Only warden memberships can be managed through this action'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_member.user_id = v_caller_id OR v_member.user_id = v_prop_owner_id THEN
    RAISE EXCEPTION 'Property owner access cannot be modified through warden management'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Deterministic idempotent outcome for repeated identical target status requests
  IF v_member.status = p_target_status THEN
    RETURN pg_catalog.jsonb_build_object(
      'membership_id', v_member.id,
      'property_id', v_member.property_id,
      'user_id', v_member.user_id,
      'role', v_member.role,
      'previous_status', v_member.status,
      'status', v_member.status,
      'action', v_action,
      'changed', false,
      'updated_at', v_member.updated_at,
      'audit_log_id', NULL
    );
  END IF;

  -- Strict transition validation
  IF v_member.status = 'revoked' THEN
    RAISE EXCEPTION 'Revoked warden membership is terminal and cannot be reactivated or modified'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_member.status = 'invited' AND p_target_status <> 'revoked' THEN
    RAISE EXCEPTION 'Invited warden membership can only be revoked'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_status = 'suspended' AND v_member.status <> 'active' THEN
    RAISE EXCEPTION 'Only active warden memberships can be suspended'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_status = 'active' AND v_member.status <> 'suspended' THEN
    RAISE EXCEPTION 'Only suspended warden memberships can be reactivated'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.property_members
  SET status = p_target_status
  WHERE id = v_member.id
    AND property_id = p_property_id
  RETURNING updated_at INTO v_updated_at;

  v_audit_id := app_private.append_property_member_audit_log(
    v_member.id,
    v_member.property_id,
    v_member.user_id,
    v_action,
    v_member.status,
    p_target_status,
    v_caller_id,
    pg_catalog.jsonb_build_object('source', 'owner_roster_rpc')
  );

  RETURN pg_catalog.jsonb_build_object(
    'membership_id', v_member.id,
    'property_id', v_member.property_id,
    'user_id', v_member.user_id,
    'role', v_member.role,
    'previous_status', v_member.status,
    'status', p_target_status,
    'action', v_action,
    'changed', true,
    'updated_at', v_updated_at,
    'audit_log_id', v_audit_id
  );
END;
$$;

ALTER FUNCTION app_private.transition_warden_membership_status(uuid, uuid, text)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.transition_warden_membership_status(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Public Owner-Only RPCs
-- ----------------------------------------------------------------------------

-- 4A. List property warden roster (minimal safe identity & contact fields only)
CREATE OR REPLACE FUNCTION public.list_property_warden_roster(
  p_property_id uuid,
  p_limit integer DEFAULT 100,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  membership_id uuid,
  property_id uuid,
  user_id uuid,
  role text,
  status text,
  full_name text,
  phone_e164 text,
  invited_by uuid,
  joined_at timestamptz,
  updated_at timestamptz,
  invitation_accepted_at timestamptz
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

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 200 THEN
    RAISE EXCEPTION 'limit must be between 1 and 200'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_offset IS NULL OR p_offset < 0 THEN
    RAISE EXCEPTION 'offset must be greater than or equal to 0'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p.owner_user_id
  INTO v_prop_owner_id
  FROM public.properties AS p
  WHERE p.id = p_property_id;

  IF NOT FOUND OR v_prop_owner_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the property owner can view the warden roster for this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  SELECT
    pm.id AS membership_id,
    pm.property_id,
    pm.user_id,
    pm.role,
    pm.status,
    NULLIF(pg_catalog.btrim(pf.full_name), '') AS full_name,
    COALESCE(
      NULLIF(pg_catalog.btrim(pf.phone_e164), ''),
      NULLIF(pg_catalog.btrim(wi.invited_phone_e164), '')
    ) AS phone_e164,
    pm.invited_by,
    pm.created_at AS joined_at,
    pm.updated_at,
    wi.accepted_at AS invitation_accepted_at
  FROM public.property_members AS pm
  LEFT JOIN public.profiles AS pf
    ON pf.id = pm.user_id
  LEFT JOIN LATERAL (
    SELECT
      inv.invited_phone_e164,
      inv.accepted_at
    FROM app_private.warden_invitations AS inv
    WHERE inv.property_id = pm.property_id
      AND inv.accepted_by = pm.user_id
      AND inv.status = 'accepted'
    ORDER BY inv.accepted_at DESC NULLS LAST, inv.id DESC
    LIMIT 1
  ) AS wi ON true
  WHERE pm.property_id = p_property_id
    AND pm.role = 'warden'
    AND pm.user_id <> v_prop_owner_id
  ORDER BY
    CASE pm.status
      WHEN 'active' THEN 0
      WHEN 'suspended' THEN 1
      WHEN 'invited' THEN 2
      ELSE 3
    END ASC,
    COALESCE(pg_catalog.lower(NULLIF(pg_catalog.btrim(pf.full_name), '')), '~') ASC,
    pm.created_at DESC,
    pm.id DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$$;

ALTER FUNCTION public.list_property_warden_roster(uuid, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_property_warden_roster(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_property_warden_roster(uuid, integer, integer) TO authenticated;

-- 4B. Suspend an active warden membership (active -> suspended; repeated suspended is idempotent)
CREATE OR REPLACE FUNCTION public.suspend_warden_membership(
  p_property_id uuid,
  p_membership_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN app_private.transition_warden_membership_status(
    p_property_id,
    p_membership_id,
    'suspended'
  );
END;
$$;

ALTER FUNCTION public.suspend_warden_membership(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.suspend_warden_membership(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suspend_warden_membership(uuid, uuid) TO authenticated;

-- 4C. Reactivate a suspended warden membership (suspended -> active; repeated active is idempotent)
CREATE OR REPLACE FUNCTION public.reactivate_warden_membership(
  p_property_id uuid,
  p_membership_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN app_private.transition_warden_membership_status(
    p_property_id,
    p_membership_id,
    'active'
  );
END;
$$;

ALTER FUNCTION public.reactivate_warden_membership(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.reactivate_warden_membership(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivate_warden_membership(uuid, uuid) TO authenticated;

-- 4D. Permanently revoke a warden membership (active/suspended/invited -> revoked; terminal)
CREATE OR REPLACE FUNCTION public.revoke_warden_membership(
  p_property_id uuid,
  p_membership_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN app_private.transition_warden_membership_status(
    p_property_id,
    p_membership_id,
    'revoked'
  );
END;
$$;

ALTER FUNCTION public.revoke_warden_membership(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.revoke_warden_membership(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_warden_membership(uuid, uuid) TO authenticated;
