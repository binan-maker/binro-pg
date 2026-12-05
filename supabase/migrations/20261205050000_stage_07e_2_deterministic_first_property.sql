-- ============================================================================
-- BinRo PG — Stage 07E.2: Deterministic First-Property Ordering
-- ============================================================================
-- Applies after: 20261205035000_stage_07e_1_onboarding_hardening.sql
--
-- Scope:
--   1. Add app_private.caller_onboarding_property_id() helper so
--      public.get_owner_onboarding_status() (SECURITY INVOKER) prioritizes the
--      canonical onboarding property recorded in
--      app_private.owner_onboarding_submissions even when multiple properties
--      share an identical transaction timestamp.
--   2. Preserve chronological (created_at ASC, id ASC) fallback for pre-existing
--      owners without an onboarding submission row.
-- ============================================================================

CREATE OR REPLACE FUNCTION app_private.caller_onboarding_property_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT s.property_id
  FROM app_private.owner_onboarding_submissions AS s
  WHERE s.user_id = (SELECT auth.uid())
  LIMIT 1;
$$;

ALTER FUNCTION app_private.caller_onboarding_property_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.caller_onboarding_property_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.caller_onboarding_property_id() TO authenticated;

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
