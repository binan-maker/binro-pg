-- ============================================================================
-- BinRo PG — Stage 14E: Fix NULLIF Qualification in require_active_internal_admin
-- ============================================================================
-- Applies after: 20261209130000_stage_14d_rls_and_stay_lock_repairs.sql
--
-- Forward-only repair:
--   Replace `pg_catalog.nullif(...)` (invalid schema qualification of PostgreSQL
--   special SQL expression `NULLIF`) with unqualified `NULLIF(...)` inside
--   `app_private.require_active_internal_admin(uuid)` while preserving exact
--   function behavior, ownership (`postgres`), `SECURITY DEFINER`, empty
--   `search_path`, and least-privilege ACL (`PUBLIC`, `anon`, `authenticated`,
--   `service_role` all revoked).
-- ============================================================================

-- Strict internal admin verification:
--   1. Rejects any JWT context carrying `anon` or `authenticated` role claims.
--   2. Requires `p_admin_id` to exist in `app_private.internal_admins` with `status = 'active'`.
--   3. Never inspects `auth.users.raw_user_meta_data` or `raw_app_meta_data`.
CREATE OR REPLACE FUNCTION app_private.require_active_internal_admin(p_admin_id uuid)
RETURNS app_private.internal_admins
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_claims text;
  v_jwt_role text;
  v_admin app_private.internal_admins%ROWTYPE;
BEGIN
  v_raw_claims := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
  IF v_raw_claims IS NOT NULL THEN
    BEGIN
      v_jwt_role := (v_raw_claims::jsonb) ->> 'role';
    EXCEPTION
      WHEN OTHERS THEN
        RAISE EXCEPTION 'Invalid JWT claims context'
          USING ERRCODE = 'insufficient_privilege';
    END;

    IF v_jwt_role IN ('anon', 'authenticated') THEN
      RAISE EXCEPTION 'Internal admin operations are not permitted from client sessions'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF p_admin_id IS NULL THEN
    RAISE EXCEPTION 'Active internal admin identity is required'
      USING ERRCODE = 'insufficient_privilege';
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
REVOKE ALL ON FUNCTION app_private.require_active_internal_admin(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Self-Verification Checks (Security Metadata, ACLs & Source Repair)
-- ----------------------------------------------------------------------------

DO $stage_14e_verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'require_active_internal_admin'
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      AND p.prosrc !~* 'pg_catalog\.nullif'
  ) THEN
    RAISE EXCEPTION 'Stage 14E verification failed: require_active_internal_admin metadata or source repair invalid';
  END IF;

  IF pg_catalog.has_function_privilege('anon', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
     OR EXISTS (
       SELECT 1
       FROM pg_catalog.pg_proc AS p
       JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
       WHERE n.nspname = 'app_private'
         AND p.proname = 'require_active_internal_admin'
         AND (
           p.proacl IS NULL
           OR EXISTS (
             SELECT 1
             FROM pg_catalog.aclexplode(p.proacl) AS a
             WHERE a.grantee = 0::oid
               AND a.privilege_type = 'EXECUTE'
           )
         )
     ) THEN
    RAISE EXCEPTION 'Stage 14E verification failed: require_active_internal_admin ACL exposes EXECUTE to PUBLIC, anon, authenticated, or service_role';
  END IF;
END
$stage_14e_verify$;
