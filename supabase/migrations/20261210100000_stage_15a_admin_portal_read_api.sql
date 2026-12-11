-- ============================================================================
-- BinRo PG — Stage 15A: Internal Admin API Foundation
--                      (Identity Resolution & Read-Only Portal RPCs)
-- ============================================================================
-- Applies after: 20261209150000_stage_14g_fix_subscription_date_order.sql
--
-- Scope:
--   1. Narrowly scoped internal admin identity resolution RPC:
--      - `public.admin_get_internal_admin_by_auth_user(uuid)`
--   2. Minimal read-only internal admin portal RPCs (`service_role` only,
--      enforcing `app_private.require_active_internal_admin(p_admin_id)`):
--      - `public.admin_get_portal_overview(uuid)`
--      - `public.admin_list_businesses(uuid, text, text, integer, integer)`
--      - `public.admin_get_business_detail(uuid, uuid)`
--      - `public.admin_list_pending_owner_registrations(uuid, text, text, integer, integer)`
--      - `public.admin_list_subscription_plans(uuid, boolean)`
--      - `public.admin_list_subscriptions(uuid, uuid, text, integer, integer)`
--      - `public.admin_list_subscription_payments(uuid, text, uuid, uuid, integer, integer)`
--   3. Reuses existing `public.admin_list_platform_audit_logs(...)` unchanged.
--   4. Preserves all Stage 14 tables, triggers, RLS policies, grants,
--      unexposed `app_private` schema, and existing write RPC behavior.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Internal Admin Identity Resolution (Auth User -> Internal Admin)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_get_internal_admin_by_auth_user(
  p_auth_user_id uuid
)
RETURNS TABLE (
  id uuid,
  auth_user_id uuid,
  display_name text,
  role text,
  status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_claims text;
  v_jwt_role text;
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

  IF p_auth_user_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ia.id,
    ia.auth_user_id,
    ia.display_name,
    ia.role,
    ia.status
  FROM app_private.internal_admins AS ia
  WHERE ia.auth_user_id IS NOT NULL
    AND ia.auth_user_id = p_auth_user_id;
END;
$$;

ALTER FUNCTION public.admin_get_internal_admin_by_auth_user(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_get_internal_admin_by_auth_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_internal_admin_by_auth_user(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Portal Dashboard Overview (Read-Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_get_portal_overview(
  p_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_total_businesses bigint := 0;
  v_pending_owner_businesses bigint := 0;
  v_active_businesses bigint := 0;
  v_suspended_businesses bigint := 0;
  v_archived_businesses bigint := 0;
  v_pending_owner_onboarding bigint := 0;
  v_active_subscriptions bigint := 0;
  v_trial_subscriptions bigint := 0;
  v_expired_subscriptions bigint := 0;
  v_pending_subscriptions bigint := 0;
  v_suspended_subscriptions bigint := 0;
  v_payments_awaiting_verification bigint := 0;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  SELECT
    pg_catalog.count(*)::bigint,
    pg_catalog.count(*) FILTER (WHERE b.status = 'pending_owner')::bigint,
    pg_catalog.count(*) FILTER (WHERE b.status = 'active')::bigint,
    pg_catalog.count(*) FILTER (WHERE b.status = 'suspended')::bigint,
    pg_catalog.count(*) FILTER (WHERE b.status = 'archived')::bigint
  INTO
    v_total_businesses,
    v_pending_owner_businesses,
    v_active_businesses,
    v_suspended_businesses,
    v_archived_businesses
  FROM public.businesses AS b;

  SELECT pg_catalog.count(*)::bigint
  INTO v_pending_owner_onboarding
  FROM public.pending_owner_registrations AS r
  WHERE r.status IN ('pending_verification', 'onboarding_sent', 'verified');

  SELECT
    pg_catalog.count(*) FILTER (
      WHERE s.status = 'active'
        AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
    )::bigint,
    pg_catalog.count(*) FILTER (
      WHERE s.status = 'trial'
        AND (s.trial_ends_at IS NULL OR s.trial_ends_at >= pg_catalog.now())
        AND (s.end_date IS NULL OR s.end_date >= CURRENT_DATE)
    )::bigint,
    pg_catalog.count(*) FILTER (
      WHERE s.status = 'expired'
        OR (s.status = 'active' AND s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE)
        OR (
          s.status = 'trial'
          AND (
            (s.trial_ends_at IS NOT NULL AND s.trial_ends_at < pg_catalog.now())
            OR (s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE)
          )
        )
    )::bigint,
    pg_catalog.count(*) FILTER (WHERE s.status = 'pending')::bigint,
    pg_catalog.count(*) FILTER (WHERE s.status = 'suspended')::bigint
  INTO
    v_active_subscriptions,
    v_trial_subscriptions,
    v_expired_subscriptions,
    v_pending_subscriptions,
    v_suspended_subscriptions
  FROM public.subscriptions AS s;

  SELECT pg_catalog.count(*)::bigint
  INTO v_payments_awaiting_verification
  FROM public.subscription_payments AS sp
  WHERE sp.verification_status IN ('recorded', 'pending_verification');

  RETURN pg_catalog.jsonb_build_object(
    'total_businesses', v_total_businesses,
    'pending_owner_businesses', v_pending_owner_businesses,
    'active_businesses', v_active_businesses,
    'suspended_businesses', v_suspended_businesses,
    'archived_businesses', v_archived_businesses,
    'pending_owner_onboarding', v_pending_owner_onboarding,
    'active_subscriptions', v_active_subscriptions,
    'trial_subscriptions', v_trial_subscriptions,
    'expired_subscriptions', v_expired_subscriptions,
    'pending_subscriptions', v_pending_subscriptions,
    'suspended_subscriptions', v_suspended_subscriptions,
    'payments_awaiting_verification', v_payments_awaiting_verification,
    'generated_at', pg_catalog.now()
  );
END;
$$;

ALTER FUNCTION public.admin_get_portal_overview(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_get_portal_overview(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_portal_overview(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Business Directory (Read-Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_list_businesses(
  p_admin_id uuid,
  p_search text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  name text,
  legal_name text,
  status text,
  onboarding_status text,
  owner_user_id uuid,
  owner_full_name text,
  pending_registration_id uuid,
  pending_registration_status text,
  property_count bigint,
  active_property_count bigint,
  subscription_id uuid,
  subscription_status text,
  effective_subscription_status text,
  access_policy text,
  plan_code text,
  plan_name text,
  claimed_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_status text;
  v_search text;
  v_search_pattern text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_status IS NOT NULL THEN
    v_status := NULLIF(pg_catalog.btrim(p_status), '');
    IF v_status IS NOT NULL AND v_status NOT IN ('pending_owner', 'active', 'suspended', 'archived') THEN
      RAISE EXCEPTION 'Invalid business status filter: %', p_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF p_search IS NOT NULL THEN
    IF p_search ~ '[[:cntrl:]]' OR pg_catalog.char_length(p_search) > 120 THEN
      RAISE EXCEPTION 'Search filter must be 120 characters or fewer without control characters'
        USING ERRCODE = 'check_violation';
    END IF;
    v_search := NULLIF(pg_catalog.btrim(p_search), '');
    IF v_search IS NOT NULL THEN
      v_search_pattern := '%' || pg_catalog.replace(
        pg_catalog.replace(
          pg_catalog.replace(v_search, '\', '\\'),
          '%',
          '\%'
        ),
        '_',
        '\_'
      ) || '%';
    END IF;
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT
      b.id AS business_id,
      b.name AS business_name,
      b.legal_name AS business_legal_name,
      b.status AS business_status,
      b.onboarding_status AS business_onboarding_status,
      b.owner_user_id AS business_owner_user_id,
      pf.full_name AS business_owner_full_name,
      b.claimed_at AS business_claimed_at,
      b.created_at AS business_created_at,
      b.updated_at AS business_updated_at,
      pg_catalog.count(*) OVER()::bigint AS matched_total
    FROM public.businesses AS b
    LEFT JOIN public.profiles AS pf
      ON pf.id = b.owner_user_id
    WHERE (v_status IS NULL OR b.status = v_status)
      AND (
        v_search_pattern IS NULL
        OR b.name ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(b.legal_name, '') ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(pf.full_name, '') ILIKE v_search_pattern ESCAPE '\'
        OR EXISTS (
          SELECT 1
          FROM public.business_properties AS bp
          JOIN public.properties AS pr
            ON pr.id = bp.property_id
          WHERE bp.business_id = b.id
            AND (
              pr.name ILIKE v_search_pattern ESCAPE '\'
              OR COALESCE(pr.city, '') ILIKE v_search_pattern ESCAPE '\'
            )
        )
      )
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    f.business_id AS id,
    f.business_name AS name,
    f.business_legal_name AS legal_name,
    f.business_status AS status,
    f.business_onboarding_status AS onboarding_status,
    f.business_owner_user_id AS owner_user_id,
    f.business_owner_full_name AS owner_full_name,
    reg.id AS pending_registration_id,
    reg.status AS pending_registration_status,
    COALESCE(prop_stats.total_properties, 0)::bigint AS property_count,
    COALESCE(prop_stats.active_properties, 0)::bigint AS active_property_count,
    NULLIF(ent.payload ->> 'subscription_id', '')::uuid AS subscription_id,
    ent.payload ->> 'stored_status' AS subscription_status,
    ent.payload ->> 'effective_status' AS effective_subscription_status,
    ent.payload ->> 'access_policy' AS access_policy,
    ent.payload ->> 'plan_code' AS plan_code,
    ent.payload ->> 'plan_name' AS plan_name,
    f.business_claimed_at AS claimed_at,
    f.business_created_at AS created_at,
    f.business_updated_at AS updated_at,
    f.matched_total AS total_count
  FROM filtered AS f
  LEFT JOIN LATERAL (
    SELECT
      pg_catalog.count(*)::bigint AS total_properties,
      pg_catalog.count(*) FILTER (WHERE pr.status = 'active')::bigint AS active_properties
    FROM public.business_properties AS bp
    JOIN public.properties AS pr
      ON pr.id = bp.property_id
    WHERE bp.business_id = f.business_id
  ) AS prop_stats ON true
  LEFT JOIN LATERAL (
    SELECT r.id, r.status
    FROM public.pending_owner_registrations AS r
    WHERE r.business_id = f.business_id
    ORDER BY
      (r.status IN ('pending_verification', 'onboarding_sent', 'verified')) DESC,
      r.created_at DESC,
      r.id DESC
    LIMIT 1
  ) AS reg ON true
  LEFT JOIN LATERAL (
    SELECT app_private.compute_business_entitlement(f.business_id) AS payload
  ) AS ent ON true
  ORDER BY f.business_created_at DESC, f.business_id DESC;
END;
$$;

ALTER FUNCTION public.admin_list_businesses(uuid, text, text, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_businesses(uuid, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_businesses(uuid, text, text, integer, integer) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Business Detail (Read-Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_get_business_detail(
  p_admin_id uuid,
  p_business_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_owner_json jsonb := NULL;
  v_properties_json jsonb := '[]'::jsonb;
  v_registrations_json jsonb := '[]'::jsonb;
  v_subscription_json jsonb := NULL;
  v_entitlement jsonb;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_business.owner_user_id IS NOT NULL THEN
    SELECT pg_catalog.jsonb_build_object(
      'user_id', pf.id,
      'full_name', pf.full_name,
      'phone_e164', pf.phone_e164
    )
    INTO v_owner_json
    FROM public.profiles AS pf
    WHERE pf.id = v_business.owner_user_id;

    IF v_owner_json IS NULL THEN
      v_owner_json := pg_catalog.jsonb_build_object(
        'user_id', v_business.owner_user_id,
        'full_name', NULL,
        'phone_e164', NULL
      );
    END IF;
  END IF;

  v_entitlement := app_private.compute_business_entitlement(v_business.id);

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'address_line', p.address_line,
        'locality', p.locality,
        'city', p.city,
        'state', p.state,
        'postal_code', p.postal_code,
        'country_code', p.country_code,
        'timezone', p.timezone,
        'currency_code', p.currency_code,
        'status', p.status,
        'owner_user_id', p.owner_user_id,
        'active_warden_count', COALESCE(w.active_count, 0),
        'created_at', p.created_at,
        'updated_at', p.updated_at
      )
      ORDER BY p.created_at ASC, p.id ASC
    ),
    '[]'::jsonb
  )
  INTO v_properties_json
  FROM public.business_properties AS bp
  JOIN public.properties AS p
    ON p.id = bp.property_id
  LEFT JOIN LATERAL (
    SELECT pg_catalog.count(*)::bigint AS active_count
    FROM public.property_members AS pm
    WHERE pm.property_id = p.id
      AND pm.role = 'warden'
      AND pm.status = 'active'
  ) AS w ON true
  WHERE bp.business_id = v_business.id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', r.id,
        'pending_phone_e164', r.pending_phone_e164,
        'pending_owner_name', r.pending_owner_name,
        'status', r.status,
        'onboarding_channel', r.onboarding_channel,
        'onboarding_sent_at', r.onboarding_sent_at,
        'verified_at', r.verified_at,
        'accepted_at', r.accepted_at,
        'rejected_at', r.rejected_at,
        'cancelled_at', r.cancelled_at,
        'claimed_by_user_id', r.claimed_by_user_id,
        'rejection_or_cancel_reason', r.rejection_or_cancel_reason,
        'notes', r.notes,
        'created_at', r.created_at,
        'updated_at', r.updated_at
      )
      ORDER BY r.created_at DESC, r.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_registrations_json
  FROM public.pending_owner_registrations AS r
  WHERE r.business_id = v_business.id;

  SELECT pg_catalog.jsonb_build_object(
    'id', s.id,
    'plan_id', s.plan_id,
    'plan_code', sp.code,
    'plan_name', sp.name,
    'price_paise', sp.price_paise,
    'status', s.status,
    'start_date', s.start_date,
    'end_date', s.end_date,
    'trial_starts_at', s.trial_starts_at,
    'trial_ends_at', s.trial_ends_at,
    'is_complimentary_trial', s.is_complimentary_trial,
    'notes', s.notes,
    'created_at', s.created_at,
    'updated_at', s.updated_at
  )
  INTO v_subscription_json
  FROM public.subscriptions AS s
  JOIN public.subscription_plans AS sp
    ON sp.id = s.plan_id
  WHERE s.business_id = v_business.id
    AND s.property_id IS NULL
  ORDER BY
    (s.status IN ('active', 'trial', 'pending', 'suspended')) DESC,
    s.created_at DESC,
    s.id DESC
  LIMIT 1;

  RETURN pg_catalog.jsonb_build_object(
    'business', pg_catalog.jsonb_build_object(
      'id', v_business.id,
      'name', v_business.name,
      'legal_name', v_business.legal_name,
      'status', v_business.status,
      'onboarding_status', v_business.onboarding_status,
      'owner_user_id', v_business.owner_user_id,
      'created_by_admin_id', v_business.created_by_admin_id,
      'created_by_user_id', v_business.created_by_user_id,
      'claimed_at', v_business.claimed_at,
      'created_at', v_business.created_at,
      'updated_at', v_business.updated_at
    ),
    'owner', v_owner_json,
    'entitlement', v_entitlement,
    'properties', v_properties_json,
    'pending_registrations', v_registrations_json,
    'latest_subscription', v_subscription_json
  );
END;
$$;

ALTER FUNCTION public.admin_get_business_detail(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_get_business_detail(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_business_detail(uuid, uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Pending Owner Registrations Directory (Read-Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_list_pending_owner_registrations(
  p_admin_id uuid,
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  business_name text,
  business_status text,
  pending_phone_e164 text,
  pending_owner_name text,
  status text,
  onboarding_channel text,
  onboarding_sent_at timestamptz,
  verified_at timestamptz,
  accepted_at timestamptz,
  rejected_at timestamptz,
  cancelled_at timestamptz,
  claimed_by_user_id uuid,
  created_by_admin_id uuid,
  cancelled_by_admin_id uuid,
  rejection_or_cancel_reason text,
  notes text,
  primary_property_id uuid,
  primary_property_name text,
  primary_property_city text,
  property_count bigint,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_status text;
  v_search text;
  v_search_pattern text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_status IS NOT NULL THEN
    v_status := NULLIF(pg_catalog.btrim(p_status), '');
    IF v_status IS NOT NULL AND v_status NOT IN (
      'pending_verification',
      'onboarding_sent',
      'verified',
      'accepted',
      'rejected',
      'cancelled'
    ) THEN
      RAISE EXCEPTION 'Invalid pending owner registration status filter: %', p_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF p_search IS NOT NULL THEN
    IF p_search ~ '[[:cntrl:]]' OR pg_catalog.char_length(p_search) > 120 THEN
      RAISE EXCEPTION 'Search filter must be 120 characters or fewer without control characters'
        USING ERRCODE = 'check_violation';
    END IF;
    v_search := NULLIF(pg_catalog.btrim(p_search), '');
    IF v_search IS NOT NULL THEN
      v_search_pattern := '%' || pg_catalog.replace(
        pg_catalog.replace(
          pg_catalog.replace(v_search, '\', '\\'),
          '%',
          '\%'
        ),
        '_',
        '\_'
      ) || '%';
    END IF;
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT
      r.id AS reg_id,
      r.business_id AS reg_business_id,
      b.name AS reg_business_name,
      b.status AS reg_business_status,
      r.pending_phone_e164 AS reg_phone_e164,
      r.pending_owner_name AS reg_owner_name,
      r.status AS reg_status,
      r.onboarding_channel AS reg_onboarding_channel,
      r.onboarding_sent_at AS reg_onboarding_sent_at,
      r.verified_at AS reg_verified_at,
      r.accepted_at AS reg_accepted_at,
      r.rejected_at AS reg_rejected_at,
      r.cancelled_at AS reg_cancelled_at,
      r.claimed_by_user_id AS reg_claimed_by_user_id,
      r.created_by_admin_id AS reg_created_by_admin_id,
      r.cancelled_by_admin_id AS reg_cancelled_by_admin_id,
      r.rejection_or_cancel_reason AS reg_reason,
      r.notes AS reg_notes,
      r.created_at AS reg_created_at,
      r.updated_at AS reg_updated_at,
      pg_catalog.count(*) OVER()::bigint AS matched_total
    FROM public.pending_owner_registrations AS r
    JOIN public.businesses AS b
      ON b.id = r.business_id
    WHERE (v_status IS NULL OR r.status = v_status)
      AND (
        v_search_pattern IS NULL
        OR b.name ILIKE v_search_pattern ESCAPE '\'
        OR COALESCE(r.pending_owner_name, '') ILIKE v_search_pattern ESCAPE '\'
        OR r.pending_phone_e164 ILIKE v_search_pattern ESCAPE '\'
      )
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    f.reg_id AS id,
    f.reg_business_id AS business_id,
    f.reg_business_name AS business_name,
    f.reg_business_status AS business_status,
    f.reg_phone_e164 AS pending_phone_e164,
    f.reg_owner_name AS pending_owner_name,
    f.reg_status AS status,
    f.reg_onboarding_channel AS onboarding_channel,
    f.reg_onboarding_sent_at AS onboarding_sent_at,
    f.reg_verified_at AS verified_at,
    f.reg_accepted_at AS accepted_at,
    f.reg_rejected_at AS rejected_at,
    f.reg_cancelled_at AS cancelled_at,
    f.reg_claimed_by_user_id AS claimed_by_user_id,
    f.reg_created_by_admin_id AS created_by_admin_id,
    f.reg_cancelled_by_admin_id AS cancelled_by_admin_id,
    f.reg_reason AS rejection_or_cancel_reason,
    f.reg_notes AS notes,
    prim.property_id AS primary_property_id,
    prim.property_name AS primary_property_name,
    prim.property_city AS primary_property_city,
    COALESCE(pcount.total_properties, 0)::bigint AS property_count,
    f.reg_created_at AS created_at,
    f.reg_updated_at AS updated_at,
    f.matched_total AS total_count
  FROM filtered AS f
  LEFT JOIN LATERAL (
    SELECT
      pr.id AS property_id,
      pr.name AS property_name,
      pr.city AS property_city
    FROM public.business_properties AS bp
    JOIN public.properties AS pr
      ON pr.id = bp.property_id
    WHERE bp.business_id = f.reg_business_id
    ORDER BY pr.created_at ASC, pr.id ASC
    LIMIT 1
  ) AS prim ON true
  LEFT JOIN LATERAL (
    SELECT pg_catalog.count(*)::bigint AS total_properties
    FROM public.business_properties AS bp
    WHERE bp.business_id = f.reg_business_id
  ) AS pcount ON true
  ORDER BY f.reg_created_at DESC, f.reg_id DESC;
END;
$$;

ALTER FUNCTION public.admin_list_pending_owner_registrations(uuid, text, text, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_pending_owner_registrations(uuid, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_pending_owner_registrations(uuid, text, text, integer, integer) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Subscription Plans Directory (Read-Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_list_subscription_plans(
  p_admin_id uuid,
  p_include_inactive boolean DEFAULT true
)
RETURNS TABLE (
  id uuid,
  code text,
  name text,
  description text,
  price_paise bigint,
  currency_code text,
  billing_duration_days integer,
  trial_days integer,
  is_active boolean,
  features jsonb,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  RETURN QUERY
  SELECT
    sp.id,
    sp.code,
    sp.name,
    sp.description,
    sp.price_paise,
    sp.currency_code,
    sp.billing_duration_days,
    sp.trial_days,
    sp.is_active,
    sp.features,
    sp.created_at,
    sp.updated_at
  FROM public.subscription_plans AS sp
  WHERE COALESCE(p_include_inactive, true) OR sp.is_active = true
  ORDER BY sp.is_active DESC, sp.price_paise ASC, sp.code ASC;
END;
$$;

ALTER FUNCTION public.admin_list_subscription_plans(uuid, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_subscription_plans(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_subscription_plans(uuid, boolean) TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Subscriptions Directory (Read-Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_list_subscriptions(
  p_admin_id uuid,
  p_business_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  business_id uuid,
  business_name text,
  business_status text,
  property_id uuid,
  property_name text,
  plan_id uuid,
  plan_code text,
  plan_name text,
  price_paise bigint,
  status text,
  effective_status text,
  is_effectively_expired boolean,
  start_date date,
  end_date date,
  trial_starts_at timestamptz,
  trial_ends_at timestamptz,
  is_complimentary_trial boolean,
  notes text,
  created_by_admin_id uuid,
  updated_by_admin_id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_status text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_status IS NOT NULL THEN
    v_status := NULLIF(pg_catalog.btrim(p_status), '');
    IF v_status IS NOT NULL AND v_status NOT IN (
      'pending',
      'trial',
      'active',
      'expired',
      'suspended',
      'cancelled'
    ) THEN
      RAISE EXCEPTION 'Invalid subscription status filter: %', p_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.business_id,
    b.name AS business_name,
    b.status AS business_status,
    s.property_id,
    p.name AS property_name,
    s.plan_id,
    sp.code AS plan_code,
    sp.name AS plan_name,
    sp.price_paise,
    s.status,
    CASE
      WHEN b.status IN ('suspended', 'archived') THEN b.status
      WHEN s.status = 'active' AND s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE THEN 'expired'
      WHEN s.status = 'trial' AND (
        (s.trial_ends_at IS NOT NULL AND s.trial_ends_at < pg_catalog.now())
        OR (s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE)
      ) THEN 'expired'
      ELSE s.status
    END AS effective_status,
    (
      s.status = 'expired'
      OR (s.status = 'active' AND s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE)
      OR (
        s.status = 'trial'
        AND (
          (s.trial_ends_at IS NOT NULL AND s.trial_ends_at < pg_catalog.now())
          OR (s.end_date IS NOT NULL AND s.end_date < CURRENT_DATE)
        )
      )
    ) AS is_effectively_expired,
    s.start_date,
    s.end_date,
    s.trial_starts_at,
    s.trial_ends_at,
    s.is_complimentary_trial,
    s.notes,
    s.created_by_admin_id,
    s.updated_by_admin_id,
    s.created_at,
    s.updated_at,
    pg_catalog.count(*) OVER()::bigint AS total_count
  FROM public.subscriptions AS s
  JOIN public.businesses AS b
    ON b.id = s.business_id
  JOIN public.subscription_plans AS sp
    ON sp.id = s.plan_id
  LEFT JOIN public.properties AS p
    ON p.id = s.property_id
  WHERE (p_business_id IS NULL OR s.business_id = p_business_id)
    AND (v_status IS NULL OR s.status = v_status)
  ORDER BY s.created_at DESC, s.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

ALTER FUNCTION public.admin_list_subscriptions(uuid, uuid, text, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_subscriptions(uuid, uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_subscriptions(uuid, uuid, text, integer, integer) TO service_role;

-- ----------------------------------------------------------------------------
-- 8. Subscription Payments Directory (Read-Only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_list_subscription_payments(
  p_admin_id uuid,
  p_verification_status text DEFAULT NULL,
  p_business_id uuid DEFAULT NULL,
  p_subscription_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  subscription_id uuid,
  business_id uuid,
  business_name text,
  plan_code text,
  plan_name text,
  subscription_status text,
  amount_paise bigint,
  currency_code text,
  payment_date date,
  payment_method text,
  provider text,
  provider_payment_ref text,
  transaction_reference text,
  verification_status text,
  recorded_by_type text,
  recorded_by_admin_id uuid,
  recorded_by_admin_name text,
  verified_by_admin_id uuid,
  verified_by_admin_name text,
  verified_at timestamptz,
  rejection_or_reversal_reason text,
  notes text,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_verification_status text;
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_verification_status IS NOT NULL THEN
    v_verification_status := NULLIF(pg_catalog.btrim(p_verification_status), '');
    IF v_verification_status IS NOT NULL AND v_verification_status NOT IN (
      'recorded',
      'pending_verification',
      'verified',
      'rejected',
      'reversed',
      'refunded'
    ) THEN
      RAISE EXCEPTION 'Invalid payment verification status filter: %', p_verification_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    spay.id,
    spay.subscription_id,
    spay.business_id,
    b.name AS business_name,
    spl.code AS plan_code,
    spl.name AS plan_name,
    sub.status AS subscription_status,
    spay.amount_paise,
    spay.currency_code,
    spay.payment_date,
    spay.payment_method,
    spay.provider,
    spay.provider_payment_ref,
    spay.transaction_reference,
    spay.verification_status,
    spay.recorded_by_type,
    spay.recorded_by_admin_id,
    rec_adm.display_name AS recorded_by_admin_name,
    spay.verified_by_admin_id,
    ver_adm.display_name AS verified_by_admin_name,
    spay.verified_at,
    spay.rejection_or_reversal_reason,
    spay.notes,
    spay.created_at,
    spay.updated_at,
    pg_catalog.count(*) OVER()::bigint AS total_count
  FROM public.subscription_payments AS spay
  JOIN public.businesses AS b
    ON b.id = spay.business_id
  JOIN public.subscriptions AS sub
    ON sub.id = spay.subscription_id
  JOIN public.subscription_plans AS spl
    ON spl.id = sub.plan_id
  LEFT JOIN app_private.internal_admins AS rec_adm
    ON rec_adm.id = spay.recorded_by_admin_id
  LEFT JOIN app_private.internal_admins AS ver_adm
    ON ver_adm.id = spay.verified_by_admin_id
  WHERE (v_verification_status IS NULL OR spay.verification_status = v_verification_status)
    AND (p_business_id IS NULL OR spay.business_id = p_business_id)
    AND (p_subscription_id IS NULL OR spay.subscription_id = p_subscription_id)
  ORDER BY spay.payment_date DESC, spay.created_at DESC, spay.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

ALTER FUNCTION public.admin_list_subscription_payments(uuid, text, uuid, uuid, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_subscription_payments(uuid, text, uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_subscription_payments(uuid, text, uuid, uuid, integer, integer) TO service_role;

-- ----------------------------------------------------------------------------
-- 9. Self-Verification Checks (Security Metadata, ACLs & Invariants)
-- ----------------------------------------------------------------------------

DO $stage_15a_verify$
BEGIN
  IF (
    SELECT pg_catalog.count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'admin_get_internal_admin_by_auth_user',
        'admin_get_portal_overview',
        'admin_list_businesses',
        'admin_get_business_detail',
        'admin_list_pending_owner_registrations',
        'admin_list_subscription_plans',
        'admin_list_subscriptions',
        'admin_list_subscription_payments'
      )
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
  ) <> 8 THEN
    RAISE EXCEPTION 'Stage 15A verification failed: missing or misconfigured SECURITY DEFINER admin read RPC';
  END IF;

  IF pg_catalog.has_function_privilege('anon', 'public.admin_get_internal_admin_by_auth_user(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_get_internal_admin_by_auth_user(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_get_portal_overview(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_get_portal_overview(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_list_businesses(uuid,text,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_businesses(uuid,text,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_get_business_detail(uuid,uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_get_business_detail(uuid,uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_list_pending_owner_registrations(uuid,text,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_pending_owner_registrations(uuid,text,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_list_subscription_plans(uuid,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_subscription_plans(uuid,boolean)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_list_subscriptions(uuid,uuid,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_subscriptions(uuid,uuid,text,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('anon', 'public.admin_list_subscription_payments(uuid,text,uuid,uuid,integer,integer)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_subscription_payments(uuid,text,uuid,uuid,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 15A verification failed: admin read RPCs must not grant EXECUTE to anon or authenticated';
  END IF;

  IF NOT (
    pg_catalog.has_function_privilege('service_role', 'public.admin_get_internal_admin_by_auth_user(uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_get_portal_overview(uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_businesses(uuid,text,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_get_business_detail(uuid,uuid)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_pending_owner_registrations(uuid,text,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_subscription_plans(uuid,boolean)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_subscriptions(uuid,uuid,text,integer,integer)', 'EXECUTE')
    AND pg_catalog.has_function_privilege('service_role', 'public.admin_list_subscription_payments(uuid,text,uuid,uuid,integer,integer)', 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'Stage 15A verification failed: service_role must hold EXECUTE on all 8 Stage 15A admin RPCs';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'admin_get_internal_admin_by_auth_user',
        'admin_get_portal_overview',
        'admin_list_businesses',
        'admin_get_business_detail',
        'admin_list_pending_owner_registrations',
        'admin_list_subscription_plans',
        'admin_list_subscriptions',
        'admin_list_subscription_payments'
      )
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
    RAISE EXCEPTION 'Stage 15A verification failed: PUBLIC must not hold EXECUTE on any Stage 15A admin RPC';
  END IF;

  IF pg_catalog.has_table_privilege('authenticated', 'app_private.internal_admins', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.internal_admins', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_logs', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.platform_audit_logs', 'SELECT') THEN
    RAISE EXCEPTION 'Stage 15A verification failed: internal admin or audit tables expose direct SELECT privileges';
  END IF;

  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 15A verification failed: unexpected invitation-named RPC in public schema';
  END IF;
END
$stage_15a_verify$;
