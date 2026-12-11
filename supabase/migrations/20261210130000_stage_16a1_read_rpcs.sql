-- ============================================================================
-- BinRo PG — Stage 16A.1: Narrow Read-Only RPCs for Stage 16B Integration
-- ============================================================================
-- Applies after: 20261210120000_stage_16_ownership_transfer.sql
--
-- Scope:
--   1. `public.get_my_operator_status()`:
--      Returns whether the authenticated caller is an active `platform_admin`
--      operator with a confirmed Indian mobile phone (matching
--      `app_private.require_authenticated_platform_admin_operator()`), without
--      exposing `app_private.internal_admins` rows or personal details.
--   2. `public.get_my_business_ownership_transfer(p_business_id uuid)`:
--      Allows the current verified business owner (including an operator
--      currently holding an operator-managed business prior to transfer
--      completion) to recover the latest outgoing ownership transfer state for
--      that business after app restarts or device switches, while preventing
--      unrelated users, wardens, other operators, or former owners from
--      inspecting transfer metadata, and never presenting expired pending
--      transfers as actionable.
--
-- Security invariants preserved:
--   - Zero direct client access to `app_private.internal_admins` or
--     `app_private.ownership_transfers`.
--   - Both RPCs are `STABLE SECURITY DEFINER`, `OWNER TO postgres`,
--     `SET search_path = ''`, and grant `EXECUTE` strictly to `authenticated`
--     (explicitly revoked from `PUBLIC`, `anon`, and `service_role`).
--   - Suite 10 (%invite% / %invitation%) and Stage 13C/16A invariants intact.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Authenticated Operator Eligibility Read RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_my_operator_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_is_active_platform_admin boolean := false;
  v_confirmed_phone text;
  v_is_operator boolean := false;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM app_private.internal_admins AS ia
    WHERE ia.auth_user_id IS NOT NULL
      AND ia.auth_user_id = v_caller_id
      AND ia.role = 'platform_admin'
      AND ia.status = 'active'
  )
  INTO v_is_active_platform_admin;

  IF v_is_active_platform_admin THEN
    v_confirmed_phone := app_private.caller_confirmed_indian_phone_e164();
    v_is_operator := (v_confirmed_phone IS NOT NULL);
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'is_operator', v_is_operator
  );
END;
$$;

ALTER FUNCTION public.get_my_operator_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_operator_status()
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_operator_status()
  TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Business Ownership Transfer Recovery Read RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_my_business_ownership_transfer(
  p_business_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_business public.businesses%ROWTYPE;
  v_transfer app_private.ownership_transfers%ROWTYPE;
  v_now timestamptz := pg_catalog.now();
  v_effective_status text;
  v_is_expired boolean := false;
  v_is_actionable_pending boolean := false;
  v_can_cancel boolean := false;
  v_property_count integer := 0;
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

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id;

  IF NOT FOUND OR v_business.owner_user_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the current business owner may view ownership transfer details'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT COALESCE(pg_catalog.count(*)::integer, 0)
  INTO v_property_count
  FROM public.business_properties AS bp
  WHERE bp.business_id = v_business.id;

  SELECT ot.*
  INTO v_transfer
  FROM app_private.ownership_transfers AS ot
  WHERE ot.business_id = v_business.id
  ORDER BY
    (ot.status = 'pending_acceptance') DESC,
    ot.created_at DESC,
    ot.id DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'has_transfer', false,
      'business_id', v_business.id,
      'business_name', v_business.name,
      'business_status', v_business.status,
      'property_count', v_property_count,
      'transfer_id', NULL,
      'status', NULL,
      'is_actionable_pending', false,
      'is_expired', false,
      'can_cancel', false,
      'target_owner_phone_e164', NULL,
      'target_owner_name', NULL,
      'reason', NULL,
      'expires_at', NULL,
      'accepted_at', NULL,
      'cancelled_at', NULL,
      'created_at', NULL,
      'updated_at', NULL
    );
  END IF;

  v_effective_status := v_transfer.status;
  IF v_transfer.status = 'pending_acceptance' AND v_transfer.expires_at <= v_now THEN
    v_effective_status := 'expired';
  END IF;

  v_is_expired := (v_effective_status = 'expired');
  v_is_actionable_pending := (
    v_effective_status = 'pending_acceptance'
    AND v_business.status = 'active'
  );
  v_can_cancel := (
    v_effective_status = 'pending_acceptance'
    AND v_transfer.from_owner_user_id = v_caller_id
  );

  RETURN pg_catalog.jsonb_build_object(
    'has_transfer', true,
    'business_id', v_business.id,
    'business_name', v_business.name,
    'business_status', v_business.status,
    'property_count', v_property_count,
    'transfer_id', v_transfer.id,
    'status', v_effective_status,
    'is_actionable_pending', v_is_actionable_pending,
    'is_expired', v_is_expired,
    'can_cancel', v_can_cancel,
    'target_owner_phone_e164', v_transfer.target_owner_phone_e164,
    'target_owner_name', v_transfer.target_owner_name,
    'reason', v_transfer.reason,
    'expires_at', v_transfer.expires_at,
    'accepted_at', v_transfer.accepted_at,
    'cancelled_at', v_transfer.cancelled_at,
    'created_at', v_transfer.created_at,
    'updated_at', v_transfer.updated_at
  );
END;
$$;

ALTER FUNCTION public.get_my_business_ownership_transfer(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_business_ownership_transfer(uuid)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_business_ownership_transfer(uuid)
  TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Self-Verification Checks
-- ----------------------------------------------------------------------------

DO $stage_16a1_verify$
DECLARE
  v_fn regprocedure;
  v_proc record;
BEGIN
  -- Suite 10 relation/RPC invariant
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (c.relname ILIKE '%invitation%' OR c.relname ILIKE '%invite%')
  ) THEN
    RAISE EXCEPTION 'Stage 16A.1 verification failed: public relation matches %%invite%%/%%invitation%%';
  END IF;

  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 16A.1 verification failed: public invitation RPC set altered';
  END IF;

  FOREACH v_fn IN ARRAY ARRAY[
    'public.get_my_operator_status()'::regprocedure,
    'public.get_my_business_ownership_transfer(uuid)'::regprocedure
  ] LOOP
    SELECT p.prosecdef, p.provolatile, p.proowner, p.proconfig, p.proacl
    INTO v_proc
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid = v_fn;

    IF NOT v_proc.prosecdef
       OR v_proc.provolatile <> 's'
       OR v_proc.proowner::regrole::text <> 'postgres'
       OR NOT EXISTS (
         SELECT 1
         FROM pg_catalog.unnest(v_proc.proconfig) AS cfg
         WHERE cfg IN ('search_path=""', 'search_path=')
       )
       OR EXISTS (
         SELECT 1
         FROM pg_catalog.aclexplode(
           COALESCE(v_proc.proacl, pg_catalog.acldefault('f', v_proc.proowner))
         ) AS a
         WHERE a.grantee = 0::oid
           AND a.privilege_type = 'EXECUTE'
       )
       OR pg_catalog.has_function_privilege('anon', v_fn, 'EXECUTE')
       OR pg_catalog.has_function_privilege('service_role', v_fn, 'EXECUTE')
       OR NOT pg_catalog.has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Stage 16A.1 verification failed: invalid metadata or ACL on %', v_fn;
    END IF;
  END LOOP;
END
$stage_16a1_verify$;
