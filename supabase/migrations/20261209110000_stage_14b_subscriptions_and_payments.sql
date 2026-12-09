-- ============================================================================
-- BinRo PG — Stage 14B: Subscription Plans, Subscriptions, Payment Tracking
--                      & Database-Level Entitlement Enforcement
-- ============================================================================
-- Applies after: 20261209100000_stage_14a_admin_businesses_pending_owners.sql
--
-- Scope:
--   1. `public.subscription_plans` with INR pricing in integer `bigint` paise
--      and seeded starter plans (`trial_14d`, `starter_monthly`, `growth_annual`).
--   2. `public.subscriptions` supporting `pending`, `trial`, `active`,
--      `expired`, `suspended`, and `cancelled` states, immutable-delete trigger,
--      and dynamic clock-based expiry evaluation (`end_date < CURRENT_DATE` or
--      `trial_ends_at < now()`).
--   3. `public.subscription_payments` supporting `recorded`,
--      `pending_verification`, `verified`, `rejected`, `reversed`, and
--      `refunded` states. Unverified payments CANNOT activate subscriptions;
--      explicit internal admin verification is required.
--   4. Entitlement engine (`get_business_entitlement`, `get_property_entitlement`,
--      `app_private.is_property_entitled_for_write`,
--      `app_private.is_property_entitled_for_read`) distinguishing:
--        - `full_access`
--        - `read_only_grace`
--        - `blocked`
--      while preserving zero-disruption compatibility for legacy properties
--      without a subscription record.
--   5. `public.complete_owner_onboarding(...)` updated to link the new business
--      and provision a complimentary 14-day trial while preserving exact Stage
--      07E/07E.1 arguments and return keys.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Subscription Plans (public.subscription_plans)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  price_paise bigint NOT NULL,
  currency_code text NOT NULL DEFAULT 'INR',
  billing_duration_days integer NOT NULL,
  trial_days integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  features jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT subscription_plans_code_valid_chk
    CHECK (code ~ '^[a-z0-9_]{2,64}$'),
  CONSTRAINT subscription_plans_name_not_empty_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(name)) > 0
      AND pg_catalog.char_length(name) <= 120
      AND name !~ '[[:cntrl:]]'
    ),
  CONSTRAINT subscription_plans_price_paise_chk
    CHECK (price_paise >= 0),
  CONSTRAINT subscription_plans_currency_inr_chk
    CHECK (currency_code = 'INR'),
  CONSTRAINT subscription_plans_duration_days_chk
    CHECK (billing_duration_days > 0 AND billing_duration_days <= 3660),
  CONSTRAINT subscription_plans_trial_days_chk
    CHECK (trial_days >= 0 AND trial_days <= 365),
  CONSTRAINT subscription_plans_features_obj_chk
    CHECK (pg_catalog.jsonb_typeof(features) = 'object')
);

DROP TRIGGER IF EXISTS set_subscription_plans_updated_at ON public.subscription_plans;
CREATE TRIGGER set_subscription_plans_updated_at
  BEFORE UPDATE ON public.subscription_plans
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_plans TO authenticated;

DROP POLICY IF EXISTS subscription_plans_select_authenticated ON public.subscription_plans;
CREATE POLICY subscription_plans_select_authenticated
  ON public.subscription_plans
  FOR SELECT
  TO authenticated
  USING (is_active = true);

INSERT INTO public.subscription_plans (
  code,
  name,
  description,
  price_paise,
  currency_code,
  billing_duration_days,
  trial_days,
  is_active,
  features
)
VALUES
  (
    'trial_14d',
    '14-Day Complimentary Trial',
    'Full-access 14-day trial for newly onboarded PG businesses',
    0,
    'INR',
    14,
    14,
    true,
    '{"max_properties": 5, "granular_warden_permissions": true}'::jsonb
  ),
  (
    'starter_monthly',
    'Starter Monthly (INR)',
    'Monthly subscription plan for PG operations',
    99900,
    'INR',
    30,
    14,
    true,
    '{"max_properties": 5, "granular_warden_permissions": true}'::jsonb
  ),
  (
    'growth_annual',
    'Growth Annual (INR)',
    'Annual subscription plan for multi-property PG businesses',
    999900,
    'INR',
    365,
    14,
    true,
    '{"max_properties": 25, "granular_warden_permissions": true}'::jsonb
  )
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. Subscriptions (public.subscriptions)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  property_id uuid REFERENCES public.properties(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending',
  start_date date,
  end_date date,
  trial_starts_at timestamptz,
  trial_ends_at timestamptz,
  is_complimentary_trial boolean NOT NULL DEFAULT false,
  notes text,
  created_by_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  updated_by_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT subscriptions_status_valid_chk
    CHECK (status IN ('pending', 'trial', 'active', 'expired', 'suspended', 'cancelled')),
  CONSTRAINT subscriptions_date_order_chk
    CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  CONSTRAINT subscriptions_trial_order_chk
    CHECK (trial_ends_at IS NULL OR trial_starts_at IS NULL OR trial_ends_at >= trial_starts_at),
  CONSTRAINT subscriptions_active_dates_chk
    CHECK (status <> 'active' OR (start_date IS NOT NULL AND end_date IS NOT NULL)),
  CONSTRAINT subscriptions_trial_dates_chk
    CHECK (status <> 'trial' OR (trial_starts_at IS NOT NULL AND trial_ends_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_live_business_uidx
  ON public.subscriptions (business_id)
  WHERE property_id IS NULL
    AND status IN ('pending', 'trial', 'active', 'suspended');

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_live_property_uidx
  ON public.subscriptions (property_id)
  WHERE property_id IS NOT NULL
    AND status IN ('pending', 'trial', 'active', 'suspended');

CREATE INDEX IF NOT EXISTS subscriptions_business_created_idx
  ON public.subscriptions (business_id, created_at DESC, id DESC);

DROP TRIGGER IF EXISTS set_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER set_subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

CREATE OR REPLACE FUNCTION app_private.guard_subscription_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modifications to subscriptions are not permitted; use subscription RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.subscription_write_in_progress', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Subscriptions must be modified through approved subscription RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.business_id IS DISTINCT FROM NEW.business_id
       OR OLD.property_id IS DISTINCT FROM NEW.property_id
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Subscription identity, business, property, and created_at are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status = 'cancelled' AND NEW.status IS DISTINCT FROM 'cancelled' THEN
      RAISE EXCEPTION 'Cancelled subscription is terminal and cannot be reopened'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_subscription_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_subscription_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_subscription_write_trg ON public.subscriptions;
CREATE TRIGGER guard_subscription_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_subscription_write();

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscriptions TO authenticated;

-- Only the business owner can inspect subscription records directly (never wardens).
DROP POLICY IF EXISTS subscriptions_select_owner ON public.subscriptions;
CREATE POLICY subscriptions_select_owner
  ON public.subscriptions
  FOR SELECT
  TO authenticated
  USING (app_private.is_business_owner(business_id));

-- ----------------------------------------------------------------------------
-- 3. Subscription Payments (public.subscription_payments)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.subscription_payments (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES public.subscriptions(id) ON DELETE RESTRICT,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL,
  currency_code text NOT NULL DEFAULT 'INR',
  payment_date date NOT NULL,
  payment_method text NOT NULL,
  provider text,
  provider_payment_ref text,
  transaction_reference text,
  verification_status text NOT NULL DEFAULT 'recorded',
  recorded_by_type text NOT NULL,
  recorded_by_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  recorded_by_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  verified_by_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  verified_at timestamptz,
  rejection_or_reversal_reason text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT subscription_payments_amount_positive_chk
    CHECK (amount_paise > 0),
  CONSTRAINT subscription_payments_currency_inr_chk
    CHECK (currency_code = 'INR'),
  CONSTRAINT subscription_payments_method_valid_chk
    CHECK (payment_method IN ('upi', 'bank_transfer', 'razorpay', 'stripe', 'cash', 'other')),
  CONSTRAINT subscription_payments_status_valid_chk
    CHECK (
      verification_status IN (
        'recorded',
        'pending_verification',
        'verified',
        'rejected',
        'reversed',
        'refunded'
      )
    ),
  CONSTRAINT subscription_payments_recorder_type_chk
    CHECK (recorded_by_type IN ('internal_admin', 'owner', 'system')),
  CONSTRAINT subscription_payments_recorder_coherent_chk
    CHECK (
      (recorded_by_type = 'internal_admin' AND recorded_by_admin_id IS NOT NULL)
      OR (recorded_by_type = 'owner' AND recorded_by_user_id IS NOT NULL)
      OR (recorded_by_type = 'system')
    ),
  CONSTRAINT subscription_payments_verified_coherent_chk
    CHECK (
      (
        verification_status = 'verified'
        AND verified_by_admin_id IS NOT NULL
        AND verified_at IS NOT NULL
      )
      OR (
        verification_status IN ('reversed', 'refunded')
        AND verified_by_admin_id IS NOT NULL
        AND verified_at IS NOT NULL
        AND rejection_or_reversal_reason IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(rejection_or_reversal_reason)) > 0
      )
      OR (
        verification_status = 'rejected'
        AND rejection_or_reversal_reason IS NOT NULL
        AND pg_catalog.char_length(pg_catalog.btrim(rejection_or_reversal_reason)) > 0
      )
      OR (verification_status IN ('recorded', 'pending_verification'))
    ),
  CONSTRAINT subscription_payments_ref_not_empty_chk
    CHECK (
      transaction_reference IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(transaction_reference)) > 0
        AND pg_catalog.char_length(transaction_reference) <= 140
        AND transaction_reference !~ '[[:cntrl:]]'
      )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS subscription_payments_provider_ref_uidx
  ON public.subscription_payments (provider, provider_payment_ref)
  WHERE provider IS NOT NULL AND provider_payment_ref IS NOT NULL;

CREATE INDEX IF NOT EXISTS subscription_payments_subscription_idx
  ON public.subscription_payments (subscription_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS subscription_payments_business_status_idx
  ON public.subscription_payments (business_id, verification_status, created_at DESC);

DROP TRIGGER IF EXISTS set_subscription_payments_updated_at ON public.subscription_payments;
CREATE TRIGGER set_subscription_payments_updated_at
  BEFORE UPDATE ON public.subscription_payments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

CREATE OR REPLACE FUNCTION app_private.guard_subscription_payment_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modifications to subscription_payments are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.subscription_payment_write_in_progress', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Subscription payments must execute through approved RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.verification_status = 'verified' THEN
      RAISE EXCEPTION 'Subscription payments cannot be inserted directly as verified; explicit internal admin verification is required'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.subscription_id IS DISTINCT FROM NEW.subscription_id
       OR OLD.business_id IS DISTINCT FROM NEW.business_id
       OR OLD.amount_paise IS DISTINCT FROM NEW.amount_paise
       OR OLD.currency_code IS DISTINCT FROM NEW.currency_code
       OR OLD.payment_date IS DISTINCT FROM NEW.payment_date
       OR OLD.payment_method IS DISTINCT FROM NEW.payment_method
       OR OLD.recorded_by_type IS DISTINCT FROM NEW.recorded_by_type
       OR OLD.recorded_by_user_id IS DISTINCT FROM NEW.recorded_by_user_id
       OR OLD.recorded_by_admin_id IS DISTINCT FROM NEW.recorded_by_admin_id
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Subscription payment identity, amount, method, date, and recorder are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.verification_status IN ('rejected', 'reversed', 'refunded') THEN
      RAISE EXCEPTION 'Terminal subscription payment status (%) cannot be changed', OLD.verification_status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.verification_status IN ('recorded', 'pending_verification')
       AND NEW.verification_status NOT IN ('pending_verification', 'verified', 'rejected') THEN
      RAISE EXCEPTION 'Invalid payment verification transition from % to %', OLD.verification_status, NEW.verification_status
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.verification_status = 'verified'
       AND NEW.verification_status NOT IN ('reversed', 'refunded') THEN
      RAISE EXCEPTION 'Verified subscription payments can only transition to reversed or refunded'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.verification_status = 'verified'
       AND COALESCE(pg_catalog.current_setting('app_private.admin_payment_verify_in_progress', true), 'off') <> 'on' THEN
      RAISE EXCEPTION 'Payment verification requires explicit internal admin verification RPC'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_subscription_payment_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_subscription_payment_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_subscription_payment_write_trg ON public.subscription_payments;
CREATE TRIGGER guard_subscription_payment_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.subscription_payments
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_subscription_payment_write();

ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_payments TO authenticated;

-- Only the business owner can inspect their subscription payments (never wardens).
DROP POLICY IF EXISTS subscription_payments_select_owner ON public.subscription_payments;
CREATE POLICY subscription_payments_select_owner
  ON public.subscription_payments
  FOR SELECT
  TO authenticated
  USING (app_private.is_business_owner(business_id));

-- ----------------------------------------------------------------------------
-- 4. Entitlement Engine & Operational Write Enforcement Helpers
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.compute_business_entitlement(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_business public.businesses%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_plan_code text;
  v_plan_name text;
  v_effective_status text;
  v_access_policy text;
  v_is_effectively_expired boolean := false;
  v_can_write boolean := false;
  v_can_read boolean := false;
BEGIN
  IF p_business_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'business_id', NULL,
      'has_subscription', false,
      'effective_status', 'none',
      'access_policy', 'blocked',
      'can_read', false,
      'can_write', false,
      'is_effectively_expired', false
    );
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'business_id', p_business_id,
      'has_subscription', false,
      'effective_status', 'missing',
      'access_policy', 'blocked',
      'can_read', false,
      'can_write', false,
      'is_effectively_expired', false
    );
  END IF;

  SELECT s.*, sp.code, sp.name
  INTO v_sub.id, v_sub.business_id, v_sub.property_id, v_sub.plan_id,
       v_sub.status, v_sub.start_date, v_sub.end_date,
       v_sub.trial_starts_at, v_sub.trial_ends_at, v_sub.is_complimentary_trial,
       v_sub.notes, v_sub.created_by_admin_id, v_sub.updated_by_admin_id,
       v_sub.created_at, v_sub.updated_at,
       v_plan_code, v_plan_name
  FROM public.subscriptions AS s
  JOIN public.subscription_plans AS sp ON sp.id = s.plan_id
  WHERE s.business_id = p_business_id
    AND s.property_id IS NULL
  ORDER BY
    (s.status IN ('active', 'trial', 'pending', 'suspended')) DESC,
    s.created_at DESC,
    s.id DESC
  LIMIT 1;

  IF v_business.status IN ('suspended', 'archived') THEN
    RETURN pg_catalog.jsonb_build_object(
      'business_id', p_business_id,
      'business_status', v_business.status,
      'has_subscription', (v_sub.id IS NOT NULL),
      'subscription_id', v_sub.id,
      'stored_status', v_sub.status,
      'effective_status', v_business.status,
      'access_policy', 'blocked',
      'can_read', false,
      'can_write', false,
      'is_effectively_expired', false,
      'plan_code', v_plan_code,
      'plan_name', v_plan_name,
      'start_date', v_sub.start_date,
      'end_date', v_sub.end_date,
      'trial_starts_at', v_sub.trial_starts_at,
      'trial_ends_at', v_sub.trial_ends_at,
      'is_complimentary_trial', COALESCE(v_sub.is_complimentary_trial, false)
    );
  END IF;

  -- Legacy / pre-existing fixture properties without a subscription record remain full_access.
  IF v_sub.id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'business_id', p_business_id,
      'business_status', v_business.status,
      'has_subscription', false,
      'subscription_id', NULL,
      'stored_status', NULL,
      'effective_status', 'none',
      'access_policy', 'full_access',
      'can_read', true,
      'can_write', true,
      'is_effectively_expired', false,
      'plan_code', NULL,
      'plan_name', NULL,
      'start_date', NULL,
      'end_date', NULL,
      'trial_starts_at', NULL,
      'trial_ends_at', NULL,
      'is_complimentary_trial', false
    );
  END IF;

  v_effective_status := v_sub.status;

  -- Dynamic clock-based expiration without waiting for background cron.
  IF v_sub.status = 'active' AND v_sub.end_date IS NOT NULL AND v_sub.end_date < CURRENT_DATE THEN
    v_effective_status := 'expired';
    v_is_effectively_expired := true;
  ELSIF v_sub.status = 'trial' AND (
    (v_sub.trial_ends_at IS NOT NULL AND v_sub.trial_ends_at < pg_catalog.now())
    OR (v_sub.end_date IS NOT NULL AND v_sub.end_date < CURRENT_DATE)
  ) THEN
    v_effective_status := 'expired';
    v_is_effectively_expired := true;
  ELSIF v_sub.status = 'expired' THEN
    v_is_effectively_expired := true;
  END IF;

  IF v_effective_status IN ('active', 'trial') THEN
    v_access_policy := 'full_access';
    v_can_read := true;
    v_can_write := true;
  ELSIF v_effective_status = 'expired' THEN
    v_access_policy := 'read_only_grace';
    v_can_read := true;
    v_can_write := false;
  ELSE
    -- pending, suspended, cancelled
    v_access_policy := 'blocked';
    v_can_read := false;
    v_can_write := false;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', p_business_id,
    'business_status', v_business.status,
    'has_subscription', true,
    'subscription_id', v_sub.id,
    'stored_status', v_sub.status,
    'effective_status', v_effective_status,
    'access_policy', v_access_policy,
    'can_read', v_can_read,
    'can_write', v_can_write,
    'is_effectively_expired', v_is_effectively_expired,
    'plan_code', v_plan_code,
    'plan_name', v_plan_name,
    'start_date', v_sub.start_date,
    'end_date', v_sub.end_date,
    'trial_starts_at', v_sub.trial_starts_at,
    'trial_ends_at', v_sub.trial_ends_at,
    'is_complimentary_trial', v_sub.is_complimentary_trial
  );
END;
$$;

ALTER FUNCTION app_private.compute_business_entitlement(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.compute_business_entitlement(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.is_property_entitled_for_write(p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT (app_private.compute_business_entitlement(bp.business_id) ->> 'can_write')::boolean
      FROM public.business_properties AS bp
      WHERE bp.property_id = p_property_id
    ),
    true
  );
$$;

ALTER FUNCTION app_private.is_property_entitled_for_write(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.is_property_entitled_for_write(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.is_property_entitled_for_read(p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT (app_private.compute_business_entitlement(bp.business_id) ->> 'can_read')::boolean
      FROM public.business_properties AS bp
      WHERE bp.property_id = p_property_id
    ),
    true
  );
$$;

ALTER FUNCTION app_private.is_property_entitled_for_read(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.is_property_entitled_for_read(uuid) FROM PUBLIC, anon, authenticated;

-- Propagate subscription write entitlement into Stage 04/05B/13 active-owner guard
-- while preserving signature, SECURITY DEFINER, postgres ownership, empty
-- search_path, and exact GRANT ACLs required by Suites 06 and 15.
CREATE OR REPLACE FUNCTION app_private.is_active_property_owner(p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.properties AS p
    WHERE p.id = p_property_id
      AND p.owner_user_id = (SELECT auth.uid())
      AND p.status = 'active'
      AND app_private.is_property_entitled_for_write(p.id)
  );
$$;

ALTER FUNCTION app_private.is_active_property_owner(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.is_active_property_owner(uuid) FROM PUBLIC, anon, binro_stay_close_sync;
GRANT EXECUTE ON FUNCTION app_private.is_active_property_owner(uuid) TO authenticated, binro_agreement_writer;

-- Public entitlement inspection RPCs
CREATE OR REPLACE FUNCTION public.get_business_entitlement(p_business_id uuid)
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

  IF p_business_id IS NULL OR NOT app_private.is_business_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business owner may view business entitlement details'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN app_private.compute_business_entitlement(p_business_id);
END;
$$;

ALTER FUNCTION public.get_business_entitlement(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_business_entitlement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_business_entitlement(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_property_entitlement(p_property_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_business_id uuid;
  v_entitlement jsonb;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR NOT app_private.has_property_access(p_property_id) THEN
    RAISE EXCEPTION 'Property is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT bp.business_id
  INTO v_business_id
  FROM public.business_properties AS bp
  WHERE bp.property_id = p_property_id;

  IF v_business_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'property_id', p_property_id,
      'business_id', NULL,
      'has_subscription', false,
      'effective_status', 'none',
      'access_policy', 'full_access',
      'can_read', true,
      'can_write', true,
      'is_effectively_expired', false
    );
  END IF;

  v_entitlement := app_private.compute_business_entitlement(v_business_id);

  -- Wardens receive access status/policy only, never billing/plan metadata.
  IF NOT app_private.is_property_owner(p_property_id) THEN
    RETURN pg_catalog.jsonb_build_object(
      'property_id', p_property_id,
      'business_id', v_business_id,
      'effective_status', v_entitlement ->> 'effective_status',
      'access_policy', v_entitlement ->> 'access_policy',
      'can_read', (v_entitlement -> 'can_read')::boolean,
      'can_write', (v_entitlement -> 'can_write')::boolean,
      'is_effectively_expired', (v_entitlement -> 'is_effectively_expired')::boolean
    );
  END IF;

  RETURN v_entitlement || pg_catalog.jsonb_build_object('property_id', p_property_id);
END;
$$;

ALTER FUNCTION public.get_property_entitlement(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_property_entitlement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_property_entitlement(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Internal Admin Subscription & Payment Verification RPCs (service_role only)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_create_subscription(
  p_admin_id uuid,
  p_business_id uuid,
  p_plan_code text,
  p_status text DEFAULT 'pending',
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_trial_days integer DEFAULT NULL,
  p_is_complimentary_trial boolean DEFAULT false,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_start_date date := p_start_date;
  v_end_date date := p_end_date;
  v_trial_starts timestamptz;
  v_trial_ends timestamptz;
  v_effective_trial_days integer;
  v_subscription_id uuid;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_status NOT IN ('pending', 'trial', 'active', 'expired', 'suspended') THEN
    RAISE EXCEPTION 'Invalid initial subscription status: %', p_status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business does not exist'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT sp.*
  INTO v_plan
  FROM public.subscription_plans AS sp
  WHERE sp.code = pg_catalog.btrim(p_plan_code)
    AND sp.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active subscription plan (%) not found', p_plan_code
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_status = 'trial' THEN
    v_effective_trial_days := COALESCE(p_trial_days, NULLIF(v_plan.trial_days, 0), v_plan.billing_duration_days);
    v_trial_starts := pg_catalog.now();
    v_trial_ends := v_trial_starts + pg_catalog.make_interval(days => v_effective_trial_days);
    v_start_date := COALESCE(v_start_date, CURRENT_DATE);
    v_end_date := COALESCE(v_end_date, v_start_date + v_effective_trial_days);
  ELSIF p_status = 'active' THEN
    v_start_date := COALESCE(v_start_date, CURRENT_DATE);
    v_end_date := COALESCE(v_end_date, v_start_date + v_plan.billing_duration_days);
  ELSIF p_status = 'expired' THEN
    v_start_date := COALESCE(v_start_date, CURRENT_DATE - v_plan.billing_duration_days);
    v_end_date := COALESCE(v_end_date, CURRENT_DATE - 1);
  END IF;

  BEGIN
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
      is_complimentary_trial,
      notes,
      created_by_admin_id,
      updated_by_admin_id
    )
    VALUES (
      v_business.id,
      NULL,
      v_plan.id,
      p_status,
      v_start_date,
      v_end_date,
      v_trial_starts,
      v_trial_ends,
      COALESCE(p_is_complimentary_trial, p_status = 'trial'),
      NULLIF(pg_catalog.btrim(p_notes), ''),
      v_admin.id,
      v_admin.id
    )
    RETURNING id INTO v_subscription_id;

    PERFORM app_private.append_platform_audit_log(
      'subscription',
      v_subscription_id,
      v_business.id,
      NULL,
      'subscription_created',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'plan_code', v_plan.code,
        'status', p_status,
        'start_date', v_start_date,
        'end_date', v_end_date
      ),
      NULL,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'subscription_id', v_subscription_id,
    'business_id', v_business.id,
    'plan_code', v_plan.code,
    'status', p_status,
    'start_date', v_start_date,
    'end_date', v_end_date,
    'trial_ends_at', v_trial_ends
  );
END;
$$;

ALTER FUNCTION public.admin_create_subscription(
  uuid, uuid, text, text, date, date, integer, boolean, text
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_create_subscription(
  uuid, uuid, text, text, date, date, integer, boolean, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_subscription(
  uuid, uuid, text, text, date, date, integer, boolean, text
) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_update_subscription_status(
  p_admin_id uuid,
  p_subscription_id uuid,
  p_new_status text,
  p_end_date date DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_start_date date;
  v_end_date date;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_new_status NOT IN ('pending', 'trial', 'active', 'expired', 'suspended', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid target subscription status: %', p_new_status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT s.*
  INTO v_sub
  FROM public.subscriptions AS s
  WHERE s.id = p_subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  v_start_date := COALESCE(v_sub.start_date, CASE WHEN p_new_status IN ('active', 'expired') THEN CURRENT_DATE ELSE NULL END);
  v_end_date := COALESCE(p_end_date, v_sub.end_date);

  IF p_new_status = 'active' AND v_end_date IS NULL THEN
    SELECT v_start_date + sp.billing_duration_days
    INTO v_end_date
    FROM public.subscription_plans AS sp
    WHERE sp.id = v_sub.plan_id;
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'on', true);

    UPDATE public.subscriptions
    SET status = p_new_status,
        start_date = v_start_date,
        end_date = v_end_date,
        updated_by_admin_id = v_admin.id
    WHERE id = v_sub.id;

    PERFORM app_private.append_platform_audit_log(
      'subscription',
      v_sub.id,
      v_sub.business_id,
      NULL,
      'subscription_status_changed',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      pg_catalog.jsonb_build_object('status', v_sub.status, 'end_date', v_sub.end_date),
      pg_catalog.jsonb_build_object('status', p_new_status, 'end_date', v_end_date),
      p_reason,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'subscription_id', v_sub.id,
    'business_id', v_sub.business_id,
    'previous_status', v_sub.status,
    'new_status', p_new_status,
    'end_date', v_end_date
  );
END;
$$;

ALTER FUNCTION public.admin_update_subscription_status(uuid, uuid, text, date, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_update_subscription_status(uuid, uuid, text, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_subscription_status(uuid, uuid, text, date, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_record_subscription_payment(
  p_admin_id uuid,
  p_subscription_id uuid,
  p_amount_paise bigint,
  p_payment_date date,
  p_payment_method text,
  p_transaction_reference text DEFAULT NULL,
  p_provider text DEFAULT NULL,
  p_provider_payment_ref text DEFAULT NULL,
  p_verification_status text DEFAULT 'pending_verification',
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_payment_id uuid;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_verification_status NOT IN ('recorded', 'pending_verification') THEN
    RAISE EXCEPTION 'Recorded payments must start in recorded or pending_verification status; use admin_verify_subscription_payment to verify'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'amount_paise must be greater than zero'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT s.*
  INTO v_sub
  FROM public.subscriptions AS s
  WHERE s.id = p_subscription_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'on', true);

    INSERT INTO public.subscription_payments (
      subscription_id,
      business_id,
      amount_paise,
      currency_code,
      payment_date,
      payment_method,
      provider,
      provider_payment_ref,
      transaction_reference,
      verification_status,
      recorded_by_type,
      recorded_by_admin_id,
      notes
    )
    VALUES (
      v_sub.id,
      v_sub.business_id,
      p_amount_paise,
      'INR',
      COALESCE(p_payment_date, CURRENT_DATE),
      p_payment_method,
      NULLIF(pg_catalog.btrim(p_provider), ''),
      NULLIF(pg_catalog.btrim(p_provider_payment_ref), ''),
      NULLIF(pg_catalog.btrim(p_transaction_reference), ''),
      p_verification_status,
      'internal_admin',
      v_admin.id,
      NULLIF(pg_catalog.btrim(p_notes), '')
    )
    RETURNING id INTO v_payment_id;

    PERFORM app_private.append_platform_audit_log(
      'subscription_payment',
      v_payment_id,
      v_sub.business_id,
      NULL,
      'subscription_payment_recorded',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'subscription_id', v_sub.id,
        'amount_paise', p_amount_paise,
        'verification_status', p_verification_status
      ),
      NULL,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'payment_id', v_payment_id,
    'subscription_id', v_sub.id,
    'business_id', v_sub.business_id,
    'amount_paise', p_amount_paise,
    'verification_status', p_verification_status
  );
END;
$$;

ALTER FUNCTION public.admin_record_subscription_payment(
  uuid, uuid, bigint, date, text, text, text, text, text, text
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_record_subscription_payment(
  uuid, uuid, bigint, date, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_subscription_payment(
  uuid, uuid, bigint, date, text, text, text, text, text, text
) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_verify_subscription_payment(
  p_admin_id uuid,
  p_payment_id uuid,
  p_activate_subscription boolean DEFAULT true,
  p_extend_from_date date DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_payment public.subscription_payments%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_duration_days integer;
  v_verified_at timestamptz := pg_catalog.now();
  v_new_start date;
  v_new_end date;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  SELECT sp.*
  INTO v_payment
  FROM public.subscription_payments AS sp
  WHERE sp.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription payment not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_payment.verification_status NOT IN ('recorded', 'pending_verification') THEN
    RAISE EXCEPTION 'Only recorded or pending_verification payments may be verified (current: %)', v_payment.verification_status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT s.*
  INTO v_sub
  FROM public.subscriptions AS s
  WHERE s.id = v_payment.subscription_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent subscription not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT pl.billing_duration_days
  INTO v_duration_days
  FROM public.subscription_plans AS pl
  WHERE pl.id = v_sub.plan_id;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.admin_payment_verify_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'on', true);

    UPDATE public.subscription_payments
    SET verification_status = 'verified',
        verified_by_admin_id = v_admin.id,
        verified_at = v_verified_at,
        notes = COALESCE(NULLIF(pg_catalog.btrim(p_notes), ''), notes)
    WHERE id = v_payment.id;

    PERFORM app_private.append_platform_audit_log(
      'subscription_payment',
      v_payment.id,
      v_payment.business_id,
      NULL,
      'subscription_payment_verified',
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      pg_catalog.jsonb_build_object('verification_status', v_payment.verification_status),
      pg_catalog.jsonb_build_object('verification_status', 'verified', 'verified_at', v_verified_at),
      NULL,
      '{}'::jsonb
    );

    IF COALESCE(p_activate_subscription, true) AND v_sub.status <> 'cancelled' THEN
      v_new_start := COALESCE(v_sub.start_date, COALESCE(p_extend_from_date, CURRENT_DATE));
      IF v_sub.status = 'active' AND v_sub.end_date IS NOT NULL AND v_sub.end_date >= CURRENT_DATE THEN
        v_new_end := v_sub.end_date + v_duration_days;
      ELSE
        v_new_end := COALESCE(p_extend_from_date, CURRENT_DATE) + v_duration_days;
      END IF;

      UPDATE public.subscriptions
      SET status = 'active',
          start_date = v_new_start,
          end_date = v_new_end,
          is_complimentary_trial = false,
          updated_by_admin_id = v_admin.id
      WHERE id = v_sub.id;

      PERFORM app_private.append_platform_audit_log(
        'subscription',
        v_sub.id,
        v_sub.business_id,
        NULL,
        'subscription_status_changed',
        'internal_admin',
        v_admin.id,
        v_admin.auth_user_id,
        pg_catalog.jsonb_build_object('status', v_sub.status, 'end_date', v_sub.end_date),
        pg_catalog.jsonb_build_object('status', 'active', 'end_date', v_new_end, 'verified_payment_id', v_payment.id),
        NULL,
        '{}'::jsonb
      );
    ELSE
      v_new_end := v_sub.end_date;
    END IF;

    PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.admin_payment_verify_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.admin_payment_verify_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'payment_id', v_payment.id,
    'verification_status', 'verified',
    'verified_at', v_verified_at,
    'subscription_id', v_sub.id,
    'subscription_status', CASE WHEN COALESCE(p_activate_subscription, true) AND v_sub.status <> 'cancelled' THEN 'active' ELSE v_sub.status END,
    'subscription_end_date', v_new_end
  );
END;
$$;

ALTER FUNCTION public.admin_verify_subscription_payment(uuid, uuid, boolean, date, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_verify_subscription_payment(uuid, uuid, boolean, date, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_verify_subscription_payment(uuid, uuid, boolean, date, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_reject_or_reverse_subscription_payment(
  p_admin_id uuid,
  p_payment_id uuid,
  p_new_status text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_payment public.subscription_payments%ROWTYPE;
  v_clean_reason text;
  v_action text;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_new_status NOT IN ('rejected', 'reversed', 'refunded') THEN
    RAISE EXCEPTION 'Target status must be rejected, reversed, or refunded'
      USING ERRCODE = 'check_violation';
  END IF;

  v_clean_reason := NULLIF(pg_catalog.btrim(p_reason), '');
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'A non-empty reason is required to reject, reverse, or refund a payment'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT sp.*
  INTO v_payment
  FROM public.subscription_payments AS sp
  WHERE sp.id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription payment not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  v_action := CASE
    WHEN p_new_status = 'rejected' THEN 'subscription_payment_rejected'
    ELSE 'subscription_payment_reversed'
  END;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'on', true);

    UPDATE public.subscription_payments
    SET verification_status = p_new_status,
        rejection_or_reversal_reason = v_clean_reason
    WHERE id = v_payment.id;

    PERFORM app_private.append_platform_audit_log(
      'subscription_payment',
      v_payment.id,
      v_payment.business_id,
      NULL,
      v_action,
      'internal_admin',
      v_admin.id,
      v_admin.auth_user_id,
      pg_catalog.jsonb_build_object('verification_status', v_payment.verification_status),
      pg_catalog.jsonb_build_object('verification_status', p_new_status),
      v_clean_reason,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'payment_id', v_payment.id,
    'previous_status', v_payment.verification_status,
    'new_status', p_new_status,
    'reason', v_clean_reason
  );
END;
$$;

ALTER FUNCTION public.admin_reject_or_reverse_subscription_payment(uuid, uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_reject_or_reverse_subscription_payment(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reject_or_reverse_subscription_payment(uuid, uuid, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Owner-Submitted Unverified Payment Reference RPC (Never Auto-Activates)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.submit_subscription_payment_reference(
  p_subscription_id uuid,
  p_amount_paise bigint,
  p_payment_date date,
  p_payment_method text,
  p_transaction_reference text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_sub public.subscriptions%ROWTYPE;
  v_payment_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT s.*
  INTO v_sub
  FROM public.subscriptions AS s
  WHERE s.id = p_subscription_id
  FOR SHARE;

  IF NOT FOUND OR NOT app_private.is_business_owner(v_sub.business_id) THEN
    RAISE EXCEPTION 'Only the business owner may submit a subscription payment reference'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_sub.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot submit payment for a cancelled subscription'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 THEN
    RAISE EXCEPTION 'amount_paise must be greater than zero'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'on', true);

    INSERT INTO public.subscription_payments (
      subscription_id,
      business_id,
      amount_paise,
      currency_code,
      payment_date,
      payment_method,
      transaction_reference,
      verification_status,
      recorded_by_type,
      recorded_by_user_id,
      notes
    )
    VALUES (
      v_sub.id,
      v_sub.business_id,
      p_amount_paise,
      'INR',
      COALESCE(p_payment_date, CURRENT_DATE),
      p_payment_method,
      NULLIF(pg_catalog.btrim(p_transaction_reference), ''),
      'pending_verification',
      'owner',
      v_caller_id,
      NULLIF(pg_catalog.btrim(p_notes), '')
    )
    RETURNING id INTO v_payment_id;

    PERFORM app_private.append_platform_audit_log(
      'subscription_payment',
      v_payment_id,
      v_sub.business_id,
      NULL,
      'subscription_payment_recorded',
      'owner',
      NULL,
      v_caller_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'subscription_id', v_sub.id,
        'amount_paise', p_amount_paise,
        'verification_status', 'pending_verification'
      ),
      NULL,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_payment_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'payment_id', v_payment_id,
    'subscription_id', v_sub.id,
    'business_id', v_sub.business_id,
    'amount_paise', p_amount_paise,
    'verification_status', 'pending_verification',
    'subscription_status', v_sub.status
  );
END;
$$;

ALTER FUNCTION public.submit_subscription_payment_reference(uuid, bigint, date, text, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.submit_subscription_payment_reference(uuid, bigint, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_subscription_payment_reference(uuid, bigint, date, text, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Update complete_owner_onboarding() to Provision Business + 14-Day Trial
-- ----------------------------------------------------------------------------
-- Preserves exact 8-parameter signature, strict validation, idempotency replay,
-- and exact JSON keys expected by Suite 09 (`09_owner_onboarding.sql`), while
-- provisioning a linked `businesses` row and 14-day complimentary trial.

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
  v_business_id uuid;
  v_trial_plan_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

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
-- 8. Self-Verification Checks
-- ----------------------------------------------------------------------------

DO $stage_14b_verify$
BEGIN
  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 14B verification failed: unexpected invitation-named RPC in public schema';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.subscription_plans
    WHERE code = 'trial_14d' AND currency_code = 'INR' AND price_paise = 0
  ) THEN
    RAISE EXCEPTION 'Stage 14B verification failed: seeded trial_14d plan missing';
  END IF;

  IF pg_catalog.has_function_privilege('authenticated', 'public.admin_verify_subscription_payment(uuid,uuid,boolean,date,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_create_subscription(uuid,uuid,text,text,date,date,integer,boolean,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 14B verification failed: admin subscription RPCs must not grant EXECUTE to authenticated';
  END IF;
END
$stage_14b_verify$;
