-- ============================================================================
-- BinRo PG — Stage 16A: Operator-Managed PG Creation & Secure Ownership Transfer
-- ============================================================================
-- Applies after: 20261210110000_stage_15e_a_admin_tenants_and_import.sql
--
-- Scope:
--   1. Verified authenticated operator authorization helper
--      (`app_private.require_authenticated_platform_admin_operator()`) bound
--      strictly to `auth.uid()`, confirmed OTP Indian mobile phone in
--      `auth.users`, and `app_private.internal_admins` (`role = 'platform_admin'`,
--      `status = 'active'`). Leaves `service_role` portal helpers untouched.
--   2. Private ownership transfer workflow table
--      (`app_private.ownership_transfers`) with at-most-one live pending
--      transfer partial unique index per business, immutable state guards, and
--      transaction-scoped transfer proof (`app_private.ownership_transfer_contexts`).
--   3. Dedicated owner-transfer write-guard triggers on `public.businesses`
--      and `public.properties` blocking direct `owner_user_id` reassignment
--      while preserving Stage 14A `claim_pending_owner_business` behavior.
--   4. Extended `app_private.platform_audit_logs` CHECK constraints supporting
--      PII-free operator-managed business and ownership transfer audit records.
--   5. Five authenticated client RPCs (`SECURITY DEFINER`, `OWNER TO postgres`,
--      `SET search_path = ''`):
--        - `public.create_operator_managed_business(...)`
--        - `public.initiate_business_ownership_transfer(...)`
--        - `public.cancel_business_ownership_transfer(...)`
--        - `public.get_my_pending_ownership_transfers()`
--        - `public.accept_business_ownership_transfer(...)`
--
-- Invariants preserved:
--   - Every operator-managed PG gets its own dedicated `business_id`,
--     `property_id`, `business_properties` link, and `subscriptions` trial row.
--   - Suite 10 (`%invite%` / `%invitation%`), Stage 13C/13D, Stage 14A-G, and
--     Stage 15A/15E-A constraints, ACLs, and data stay intact.
--   - Existing tenants, tenant_stays, rent_agreements, billing periods,
--     payments, allocations, security deposits, and non-owner wardens remain
--     completely intact across ownership transfers.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Authenticated Platform Admin Operator Authorization Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.require_authenticated_platform_admin_operator()
RETURNS app_private.internal_admins
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_auth_phone text;
  v_phone_confirmed_at timestamptz;
  v_confirmed_phone text;
  v_admin app_private.internal_admins%ROWTYPE;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT u.phone, u.phone_confirmed_at
  INTO v_auth_phone, v_phone_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND OR v_phone_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirmed OTP phone verification is required for operator actions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_confirmed_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_confirmed_phone IS NULL THEN
    RAISE EXCEPTION 'Verified Indian mobile phone number is required for operator actions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ia.*
  INTO v_admin
  FROM app_private.internal_admins AS ia
  WHERE ia.auth_user_id IS NOT NULL
    AND ia.auth_user_id = v_caller_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active platform_admin operator authorization is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_admin.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Operator internal admin account is not active'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_admin.role IS DISTINCT FROM 'platform_admin' THEN
    RAISE EXCEPTION 'Platform admin role is required for operator actions'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN v_admin;
END;
$$;

ALTER FUNCTION app_private.require_authenticated_platform_admin_operator() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.require_authenticated_platform_admin_operator()
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Private Ownership Transfers Table & Write Guard (app_private)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.ownership_transfers (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  from_owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  target_owner_phone_e164 text NOT NULL,
  target_owner_name text,
  status text NOT NULL DEFAULT 'pending_acceptance',
  accepted_by_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  initiated_by_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  cancelled_by_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reason text,
  expires_at timestamptz NOT NULL DEFAULT (pg_catalog.now() + interval '14 days'),
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT ownership_transfers_phone_e164_chk
    CHECK (target_owner_phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  CONSTRAINT ownership_transfers_target_name_chk
    CHECK (
      target_owner_name IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(target_owner_name)) > 0
        AND pg_catalog.char_length(target_owner_name) <= 120
        AND target_owner_name !~ '[[:cntrl:]]'
      )
    ),
  CONSTRAINT ownership_transfers_reason_chk
    CHECK (
      reason IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(reason)) > 0
        AND pg_catalog.char_length(reason) <= 500
        AND reason !~ '[[:cntrl:]]'
      )
    ),
  CONSTRAINT ownership_transfers_status_valid_chk
    CHECK (status IN ('pending_acceptance', 'accepted', 'cancelled', 'expired')),
  CONSTRAINT ownership_transfers_expires_after_create_chk
    CHECK (expires_at > created_at),
  CONSTRAINT ownership_transfers_state_coherent_chk
    CHECK (
      (
        status = 'pending_acceptance'
        AND accepted_by_user_id IS NULL
        AND accepted_at IS NULL
        AND cancelled_by_user_id IS NULL
        AND cancelled_at IS NULL
      )
      OR (
        status = 'accepted'
        AND accepted_by_user_id IS NOT NULL
        AND accepted_by_user_id <> from_owner_user_id
        AND accepted_at IS NOT NULL
        AND cancelled_by_user_id IS NULL
        AND cancelled_at IS NULL
      )
      OR (
        status = 'cancelled'
        AND cancelled_by_user_id IS NOT NULL
        AND cancelled_at IS NOT NULL
        AND accepted_by_user_id IS NULL
        AND accepted_at IS NULL
      )
      OR (
        status = 'expired'
        AND accepted_by_user_id IS NULL
        AND accepted_at IS NULL
        AND cancelled_by_user_id IS NULL
        AND cancelled_at IS NULL
      )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS ownership_transfers_one_live_business_uidx
  ON app_private.ownership_transfers (business_id)
  WHERE status = 'pending_acceptance';

CREATE INDEX IF NOT EXISTS ownership_transfers_phone_status_idx
  ON app_private.ownership_transfers (target_owner_phone_e164, status, expires_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS ownership_transfers_from_owner_idx
  ON app_private.ownership_transfers (from_owner_user_id, created_at DESC);

DROP TRIGGER IF EXISTS set_ownership_transfers_updated_at ON app_private.ownership_transfers;
CREATE TRIGGER set_ownership_transfers_updated_at
  BEFORE UPDATE ON app_private.ownership_transfers
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

CREATE OR REPLACE FUNCTION app_private.guard_ownership_transfer_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modifications to ownership_transfers are not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.ownership_transfer_write_in_progress', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Ownership transfer records must be modified through approved transfer RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.business_id IS DISTINCT FROM NEW.business_id
       OR OLD.from_owner_user_id IS DISTINCT FROM NEW.from_owner_user_id
       OR OLD.target_owner_phone_e164 IS DISTINCT FROM NEW.target_owner_phone_e164
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Ownership transfer identity, business, source owner, target phone, and created_at are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.status IN ('accepted', 'cancelled', 'expired')
       AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Ownership transfer in terminal status % cannot transition to %', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_ownership_transfer_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_ownership_transfer_write()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_ownership_transfer_write_trg ON app_private.ownership_transfers;
CREATE TRIGGER guard_ownership_transfer_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON app_private.ownership_transfers
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_ownership_transfer_write();

ALTER TABLE app_private.ownership_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.ownership_transfers
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Transaction-Scoped Ownership Transfer Proof Context (app_private)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.ownership_transfer_contexts (
  transaction_xid xid8 NOT NULL,
  backend_pid integer NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  transfer_id uuid NOT NULL REFERENCES app_private.ownership_transfers(id) ON DELETE RESTRICT,
  from_owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  to_owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  PRIMARY KEY (transaction_xid, backend_pid, business_id),
  CONSTRAINT ownership_transfer_contexts_distinct_owners_chk
    CHECK (from_owner_user_id <> to_owner_user_id)
);

CREATE OR REPLACE FUNCTION app_private.guard_ownership_transfer_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modification of ownership_transfer_contexts is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.ownership_transfer_write_in_progress', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Ownership transfer context requires an approved transfer RPC'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.transaction_xid IS DISTINCT FROM pg_catalog.pg_current_xact_id()
     OR NEW.backend_pid IS DISTINCT FROM pg_catalog.pg_backend_pid() THEN
    RAISE EXCEPTION 'Ownership transfer context must match current transaction and backend PID'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM app_private.ownership_transfers AS ot
    WHERE ot.id = NEW.transfer_id
      AND ot.business_id = NEW.business_id
      AND ot.from_owner_user_id = NEW.from_owner_user_id
      AND ot.status = 'pending_acceptance'
      AND ot.expires_at > pg_catalog.now()
  ) THEN
    RAISE EXCEPTION 'Ownership transfer context requires a live pending_acceptance transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_ownership_transfer_context() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_ownership_transfer_context()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_ownership_transfer_context_trg ON app_private.ownership_transfer_contexts;
CREATE TRIGGER guard_ownership_transfer_context_trg
  BEFORE INSERT OR UPDATE OR DELETE ON app_private.ownership_transfer_contexts
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_ownership_transfer_context();

ALTER TABLE app_private.ownership_transfer_contexts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.ownership_transfer_contexts
  FROM PUBLIC, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Owner-Transfer Guards on public.businesses and public.properties
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.guard_business_owner_transfer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.owner_user_id IS NOT DISTINCT FROM OLD.owner_user_id THEN
    RETURN NEW;
  END IF;

  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct reassignment of business owner_user_id is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.owner_user_id IS NULL THEN
    RAISE EXCEPTION 'Owned business owner_user_id cannot be cleared'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF OLD.owner_user_id IS NULL THEN
    -- Preserve Stage 14A claim_pending_owner_business flow cleanly.
    IF COALESCE(pg_catalog.current_setting('app_private.business_write_in_progress', true), 'off') = 'on'
       AND COALESCE(pg_catalog.current_setting('app_private.pending_owner_write_in_progress', true), 'off') = 'on'
       AND EXISTS (
         SELECT 1
         FROM public.pending_owner_registrations AS por
         WHERE por.business_id = OLD.id
           AND por.status IN ('pending_verification', 'onboarding_sent', 'verified')
       ) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Unowned business may only be claimed through pending owner claim RPC'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.ownership_transfer_write_in_progress', true), 'off') <> 'on'
     OR NOT EXISTS (
       SELECT 1
       FROM app_private.ownership_transfer_contexts AS ctx
       WHERE ctx.transaction_xid = pg_catalog.pg_current_xact_id()
         AND ctx.backend_pid = pg_catalog.pg_backend_pid()
         AND ctx.business_id = OLD.id
         AND ctx.from_owner_user_id = OLD.owner_user_id
         AND ctx.to_owner_user_id = NEW.owner_user_id
     ) THEN
    RAISE EXCEPTION 'Business owner_user_id may only change through accept_business_ownership_transfer()'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_business_owner_transfer() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_business_owner_transfer()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_business_owner_transfer_trg ON public.businesses;
CREATE TRIGGER guard_business_owner_transfer_trg
  BEFORE UPDATE OF owner_user_id ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_business_owner_transfer();

CREATE OR REPLACE FUNCTION app_private.guard_property_owner_transfer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.owner_user_id IS NOT DISTINCT FROM OLD.owner_user_id THEN
    RETURN NEW;
  END IF;

  IF current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct reassignment of property owner_user_id is not permitted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.owner_user_id IS NULL THEN
    RAISE EXCEPTION 'Property owner_user_id cannot be cleared'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Enforce strict single-role invariant: incoming owner cannot hold live warden membership.
  IF EXISTS (
    SELECT 1
    FROM public.property_members AS pm
    WHERE pm.property_id = OLD.id
      AND pm.user_id = NEW.owner_user_id
      AND pm.status IN ('invited', 'active', 'suspended')
  ) THEN
    RAISE EXCEPTION 'Incoming owner cannot hold an active, invited, or suspended warden membership on this property'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.owner_user_id IS NULL THEN
    -- Preserve Stage 14A claim_pending_owner_business flow cleanly.
    IF COALESCE(pg_catalog.current_setting('app_private.business_write_in_progress', true), 'off') = 'on'
       AND COALESCE(pg_catalog.current_setting('app_private.pending_owner_write_in_progress', true), 'off') = 'on'
       AND EXISTS (
         SELECT 1
         FROM public.business_properties AS bp
         JOIN public.businesses AS b
           ON b.id = bp.business_id
         JOIN public.pending_owner_registrations AS por
           ON por.business_id = b.id
         WHERE bp.property_id = OLD.id
           AND b.owner_user_id = NEW.owner_user_id
           AND por.status IN ('pending_verification', 'onboarding_sent', 'verified')
       ) THEN
      RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Unowned property may only be claimed through pending owner claim RPC'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.ownership_transfer_write_in_progress', true), 'off') <> 'on'
     OR NOT EXISTS (
       SELECT 1
       FROM public.business_properties AS bp
       JOIN app_private.ownership_transfer_contexts AS ctx
         ON ctx.business_id = bp.business_id
       WHERE bp.property_id = OLD.id
         AND ctx.transaction_xid = pg_catalog.pg_current_xact_id()
         AND ctx.backend_pid = pg_catalog.pg_backend_pid()
         AND ctx.from_owner_user_id = OLD.owner_user_id
         AND ctx.to_owner_user_id = NEW.owner_user_id
     ) THEN
    RAISE EXCEPTION 'Property owner_user_id may only change through accept_business_ownership_transfer()'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_owner_transfer() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_owner_transfer()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS guard_property_owner_transfer_trg ON public.properties;
CREATE TRIGGER guard_property_owner_transfer_trg
  BEFORE UPDATE OF owner_user_id ON public.properties
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_property_owner_transfer();

-- ----------------------------------------------------------------------------
-- 5. Extend Platform Audit Constraints (Ownership Transfers & Operator PGs)
-- ----------------------------------------------------------------------------

ALTER TABLE app_private.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_entity_type_valid_chk;

ALTER TABLE app_private.platform_audit_logs
  ADD CONSTRAINT platform_audit_entity_type_valid_chk
  CHECK (
    entity_type IN (
      'business',
      'property',
      'pending_owner_registration',
      'property_member',
      'property_member_permission',
      'subscription',
      'subscription_payment',
      'tenant',
      'tenant_stay',
      'tenant_import_batch',
      'ownership_transfer'
    )
  );

ALTER TABLE app_private.platform_audit_logs
  DROP CONSTRAINT IF EXISTS platform_audit_action_valid_chk;

ALTER TABLE app_private.platform_audit_logs
  ADD CONSTRAINT platform_audit_action_valid_chk
  CHECK (
    action IN (
      'business_created',
      'business_updated',
      'business_status_changed',
      'property_created',
      'property_linked_to_business',
      'pending_owner_created',
      'owner_onboarding_sent',
      'owner_claimed_business',
      'owner_onboarding_rejected',
      'owner_onboarding_cancelled',
      'warden_assigned_by_admin',
      'warden_permission_changed',
      'subscription_created',
      'subscription_status_changed',
      'subscription_payment_recorded',
      'subscription_payment_verified',
      'subscription_payment_rejected',
      'subscription_payment_reversed',
      'tenant_created_by_admin',
      'tenant_stay_created_by_admin',
      'tenant_bulk_import_committed',
      'operator_managed_business_created',
      'ownership_transfer_initiated',
      'ownership_transfer_cancelled',
      'ownership_transferred'
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Authenticated Operator RPC: Dedicated Customer Business + PG Creation
-- ----------------------------------------------------------------------------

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

  IF p_postal_code IS NOT NULL AND p_postal_code ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'postal_code contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_postal_code := NULLIF(pg_catalog.regexp_replace(p_postal_code, c_ws_trim_pattern, '', 'g'), '');
  IF v_postal_code IS NULL OR v_postal_code !~ '^[1-9][0-9]{5}$' THEN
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
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'on', true);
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

    -- Always allocate a brand-new dedicated business_id isolated from any other PG.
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
    PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'off', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.subscription_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'off', true);
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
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
    'created_at', v_now
  );
END;
$$;

ALTER FUNCTION public.create_operator_managed_business(text, text, text, text, text, text, text, text, text)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_operator_managed_business(text, text, text, text, text, text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_operator_managed_business(text, text, text, text, text, text, text, text, text)
  TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Authenticated Ownership Transfer RPCs
-- ----------------------------------------------------------------------------

-- 7a. Initiate ownership transfer from current verified owner to target phone
CREATE OR REPLACE FUNCTION public.initiate_business_ownership_transfer(
  p_business_id uuid,
  p_target_owner_phone text,
  p_target_owner_name text DEFAULT NULL,
  p_expires_in_days integer DEFAULT 14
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
  v_caller_phone text;
  v_target_phone text;
  v_target_name text;
  v_expires_in_days integer;
  v_now timestamptz := pg_catalog.now();
  v_expires_at timestamptz;

  v_business public.businesses%ROWTYPE;
  v_property_ids uuid[];
  v_existing_transfer app_private.ownership_transfers%ROWTYPE;
  v_admin_id uuid;
  v_actor_type text := 'owner';
  v_transfer_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_caller_phone := app_private.caller_confirmed_indian_phone_e164();
  IF v_caller_phone IS NULL THEN
    RAISE EXCEPTION 'Confirmed OTP Indian phone verification is required to initiate an ownership transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_business_id IS NULL THEN
    RAISE EXCEPTION 'business_id is required'
      USING ERRCODE = 'check_violation';
  END IF;

  v_target_phone := app_private.normalize_indian_e164_phone(p_target_owner_phone);
  IF v_target_phone IS NULL THEN
    RAISE EXCEPTION 'Valid Indian mobile phone number is required for target owner'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_target_phone = v_caller_phone THEN
    RAISE EXCEPTION 'Target owner phone cannot match the current owner phone'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_owner_name IS NOT NULL AND p_target_owner_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'target_owner_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_target_name := NULLIF(pg_catalog.regexp_replace(p_target_owner_name, c_ws_trim_pattern, '', 'g'), '');
  IF v_target_name IS NOT NULL AND pg_catalog.char_length(v_target_name) > 120 THEN
    RAISE EXCEPTION 'target_owner_name must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  v_expires_in_days := COALESCE(p_expires_in_days, 14);
  IF v_expires_in_days < 1 OR v_expires_in_days > 90 THEN
    RAISE EXCEPTION 'expires_in_days must be between 1 and 90 days'
      USING ERRCODE = 'check_violation';
  END IF;
  v_expires_at := v_now + pg_catalog.make_interval(days => v_expires_in_days);

  -- Canonical serialization & lock order: advisory -> businesses -> ownership_transfers -> properties
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_business_id::text, 1601)
  );

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = p_business_id
  FOR UPDATE;

  IF NOT FOUND OR v_business.owner_user_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the current business owner may initiate an ownership transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_business.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Business must be active to initiate an ownership transfer (current status: %)', v_business.status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ot.*
  INTO v_existing_transfer
  FROM app_private.ownership_transfers AS ot
  WHERE ot.business_id = v_business.id
    AND ot.status = 'pending_acceptance'
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_transfer.expires_at > v_now THEN
      RAISE EXCEPTION 'A pending ownership transfer already exists for this business'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT pg_catalog.array_agg(locked_prop.id ORDER BY locked_prop.id ASC)
  INTO v_property_ids
  FROM (
    SELECT p.id
    FROM public.properties AS p
    JOIN public.business_properties AS bp
      ON bp.property_id = p.id
    WHERE bp.business_id = v_business.id
    ORDER BY p.id ASC
    FOR UPDATE OF p
  ) AS locked_prop;

  IF COALESCE(pg_catalog.array_length(v_property_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Business must have at least one linked property to transfer ownership'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.properties AS p
    WHERE p.id = ANY(v_property_ids)
      AND p.owner_user_id IS DISTINCT FROM v_caller_id
  ) THEN
    RAISE EXCEPTION 'All business properties must belong to the current business owner before transfer'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ia.id
  INTO v_admin_id
  FROM app_private.internal_admins AS ia
  WHERE ia.auth_user_id = v_caller_id
    AND ia.status = 'active'
    AND ia.role = 'platform_admin';

  IF v_admin_id IS NOT NULL THEN
    v_actor_type := 'internal_admin';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);

    IF v_existing_transfer.id IS NOT NULL AND v_existing_transfer.expires_at <= v_now THEN
      UPDATE app_private.ownership_transfers
      SET status = 'expired'
      WHERE id = v_existing_transfer.id;
    END IF;

    INSERT INTO app_private.ownership_transfers (
      business_id,
      from_owner_user_id,
      target_owner_phone_e164,
      target_owner_name,
      status,
      initiated_by_admin_id,
      expires_at
    )
    VALUES (
      v_business.id,
      v_caller_id,
      v_target_phone,
      v_target_name,
      'pending_acceptance',
      v_admin_id,
      v_expires_at
    )
    RETURNING id INTO v_transfer_id;

    PERFORM app_private.append_platform_audit_log(
      'ownership_transfer',
      v_transfer_id,
      v_business.id,
      v_property_ids[1],
      'ownership_transfer_initiated',
      v_actor_type,
      v_admin_id,
      v_caller_id,
      NULL,
      pg_catalog.jsonb_build_object(
        'status', 'pending_acceptance',
        'from_owner_user_id', v_caller_id
      ),
      NULL,
      pg_catalog.jsonb_build_object(
        'property_count', pg_catalog.array_length(v_property_ids, 1),
        'expires_at', v_expires_at
      )
    );

    PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'transfer_id', v_transfer_id,
    'business_id', v_business.id,
    'business_name', v_business.name,
    'from_owner_user_id', v_caller_id,
    'target_owner_phone_e164', v_target_phone,
    'target_owner_name', v_target_name,
    'property_count', pg_catalog.array_length(v_property_ids, 1),
    'status', 'pending_acceptance',
    'expires_at', v_expires_at
  );
END;
$$;

ALTER FUNCTION public.initiate_business_ownership_transfer(uuid, text, text, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.initiate_business_ownership_transfer(uuid, text, text, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.initiate_business_ownership_transfer(uuid, text, text, integer)
  TO authenticated;

-- 7b. Cancel a pending ownership transfer (current business owner only)
CREATE OR REPLACE FUNCTION public.cancel_business_ownership_transfer(
  p_transfer_id uuid,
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
  v_clean_reason text;
  v_disc_business_id uuid;
  v_business public.businesses%ROWTYPE;
  v_transfer app_private.ownership_transfers%ROWTYPE;
  v_admin_id uuid;
  v_actor_type text := 'owner';
  v_now timestamptz := pg_catalog.now();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_transfer_id IS NULL THEN
    RAISE EXCEPTION 'transfer_id is required'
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

  SELECT ot.business_id
  INTO v_disc_business_id
  FROM app_private.ownership_transfers AS ot
  WHERE ot.id = p_transfer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ownership transfer is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_disc_business_id::text, 1601)
  );

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = v_disc_business_id
  FOR UPDATE;

  SELECT ot.*
  INTO v_transfer
  FROM app_private.ownership_transfers AS ot
  WHERE ot.id = p_transfer_id
    AND ot.business_id = v_disc_business_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_business.owner_user_id IS DISTINCT FROM v_caller_id
     OR v_transfer.from_owner_user_id IS DISTINCT FROM v_caller_id THEN
    RAISE EXCEPTION 'Only the initiating current business owner may cancel this ownership transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_transfer.status IS DISTINCT FROM 'pending_acceptance' THEN
    RAISE EXCEPTION 'Cannot cancel ownership transfer in status %', v_transfer.status
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT ia.id
  INTO v_admin_id
  FROM app_private.internal_admins AS ia
  WHERE ia.auth_user_id = v_caller_id
    AND ia.status = 'active'
    AND ia.role = 'platform_admin';

  IF v_admin_id IS NOT NULL THEN
    v_actor_type := 'internal_admin';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);

    UPDATE app_private.ownership_transfers
    SET status = 'cancelled',
        cancelled_by_user_id = v_caller_id,
        cancelled_at = v_now,
        reason = v_clean_reason
    WHERE id = v_transfer.id;

    PERFORM app_private.append_platform_audit_log(
      'ownership_transfer',
      v_transfer.id,
      v_business.id,
      NULL,
      'ownership_transfer_cancelled',
      v_actor_type,
      v_admin_id,
      v_caller_id,
      pg_catalog.jsonb_build_object('status', v_transfer.status),
      pg_catalog.jsonb_build_object('status', 'cancelled'),
      v_clean_reason,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'transfer_id', v_transfer.id,
    'business_id', v_business.id,
    'status', 'cancelled',
    'cancelled_at', v_now
  );
END;
$$;

ALTER FUNCTION public.cancel_business_ownership_transfer(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cancel_business_ownership_transfer(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_business_ownership_transfer(uuid, text)
  TO authenticated;

-- 7c. Discover live pending ownership transfers matching caller's OTP-verified phone
CREATE OR REPLACE FUNCTION public.get_my_pending_ownership_transfers()
RETURNS TABLE (
  transfer_id uuid,
  business_id uuid,
  business_name text,
  legal_name text,
  target_owner_name text,
  target_owner_phone_e164 text,
  status text,
  property_count integer,
  property_names text[],
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_confirmed_phone text;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_confirmed_phone := app_private.caller_confirmed_indian_phone_e164();
  IF v_confirmed_phone IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ot.id AS transfer_id,
    b.id AS business_id,
    b.name AS business_name,
    b.legal_name,
    ot.target_owner_name,
    ot.target_owner_phone_e164,
    ot.status,
    COALESCE(
      (
        SELECT pg_catalog.count(*)::integer
        FROM public.business_properties AS bp
        WHERE bp.business_id = b.id
      ),
      0
    ) AS property_count,
    COALESCE(
      (
        SELECT pg_catalog.array_agg(p.name ORDER BY p.created_at ASC, p.id ASC)
        FROM public.business_properties AS bp
        JOIN public.properties AS p ON p.id = bp.property_id
        WHERE bp.business_id = b.id
      ),
      ARRAY[]::text[]
    ) AS property_names,
    ot.expires_at,
    ot.created_at
  FROM app_private.ownership_transfers AS ot
  JOIN public.businesses AS b
    ON b.id = ot.business_id
  WHERE ot.target_owner_phone_e164 = v_confirmed_phone
    AND ot.status = 'pending_acceptance'
    AND ot.expires_at > pg_catalog.now()
    AND ot.from_owner_user_id IS DISTINCT FROM v_caller_id
    AND b.status = 'active'
  ORDER BY ot.created_at DESC, ot.id DESC;
END;
$$;

ALTER FUNCTION public.get_my_pending_ownership_transfers() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_pending_ownership_transfers()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_pending_ownership_transfers()
  TO authenticated;

-- 7d. Accept ownership transfer atomically (phone-verified recipient only)
CREATE OR REPLACE FUNCTION public.accept_business_ownership_transfer(
  p_transfer_id uuid,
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
  v_verified_phone text;
  v_profile_phone text;
  v_clean_full_name text;

  v_disc_business_id uuid;
  v_business public.businesses%ROWTYPE;
  v_transfer app_private.ownership_transfers%ROWTYPE;
  v_property_ids uuid[];
  v_warden_row RECORD;
  v_revoked_warden_count integer := 0;
  v_now timestamptz := pg_catalog.now();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_transfer_id IS NULL THEN
    RAISE EXCEPTION 'transfer_id is required'
      USING ERRCODE = 'check_violation';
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

  -- Verify authoritative auth.users phone AND phone_confirmed_at.
  SELECT u.phone, u.phone_confirmed_at
  INTO v_auth_phone, v_phone_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND OR v_phone_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirmed OTP phone verification is required to accept ownership transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_verified_phone := app_private.normalize_indian_e164_phone(v_auth_phone);
  IF v_verified_phone IS NULL THEN
    RAISE EXCEPTION 'Verified Indian mobile phone number is required to accept ownership transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT pf.phone_e164
  INTO v_profile_phone
  FROM public.profiles AS pf
  WHERE pf.id = v_caller_id;

  IF v_profile_phone IS NOT NULL
     AND app_private.normalize_indian_e164_phone(v_profile_phone) IS DISTINCT FROM v_verified_phone THEN
    RAISE EXCEPTION 'Profile phone mismatch prevents ownership transfer acceptance'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ot.business_id
  INTO v_disc_business_id
  FROM app_private.ownership_transfers AS ot
  WHERE ot.id = p_transfer_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ownership transfer is missing or inaccessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Canonical serialization & lock order: advisory -> businesses -> ownership_transfers -> properties -> property_members
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_disc_business_id::text, 1601)
  );

  SELECT b.*
  INTO v_business
  FROM public.businesses AS b
  WHERE b.id = v_disc_business_id
  FOR UPDATE;

  SELECT ot.*
  INTO v_transfer
  FROM app_private.ownership_transfers AS ot
  WHERE ot.id = p_transfer_id
    AND ot.business_id = v_disc_business_id
  FOR UPDATE;

  IF NOT FOUND OR v_transfer.target_owner_phone_e164 IS DISTINCT FROM v_verified_phone THEN
    RAISE EXCEPTION 'Verified phone number does not match this ownership transfer'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_transfer.from_owner_user_id = v_caller_id
     OR v_business.owner_user_id = v_caller_id THEN
    RAISE EXCEPTION 'Current owner cannot accept an ownership transfer to self'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_transfer.status IS DISTINCT FROM 'pending_acceptance' THEN
    RAISE EXCEPTION 'Ownership transfer in status % cannot be accepted', v_transfer.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_transfer.expires_at <= v_now THEN
    RAISE EXCEPTION 'Ownership transfer has expired'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_business.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Target business is not active and cannot be transferred (status: %)', v_business.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_business.owner_user_id IS DISTINCT FROM v_transfer.from_owner_user_id THEN
    RAISE EXCEPTION 'Business ownership changed after this transfer was initiated'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pg_catalog.array_agg(locked_prop.id ORDER BY locked_prop.id ASC)
  INTO v_property_ids
  FROM (
    SELECT p.id
    FROM public.properties AS p
    JOIN public.business_properties AS bp
      ON bp.property_id = p.id
    WHERE bp.business_id = v_business.id
    ORDER BY p.id ASC
    FOR UPDATE OF p
  ) AS locked_prop;

  IF COALESCE(pg_catalog.array_length(v_property_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Target business has no linked properties'
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.properties AS p
    WHERE p.id = ANY(v_property_ids)
      AND p.owner_user_id IS DISTINCT FROM v_transfer.from_owner_user_id
  ) THEN
    RAISE EXCEPTION 'Property ownership is inconsistent with business owner'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);

    -- Record verified transaction-scoped context proof before mutating ownership.
    INSERT INTO app_private.ownership_transfer_contexts (
      transaction_xid,
      backend_pid,
      business_id,
      transfer_id,
      from_owner_user_id,
      to_owner_user_id
    )
    VALUES (
      pg_catalog.pg_current_xact_id(),
      pg_catalog.pg_backend_pid(),
      v_business.id,
      v_transfer.id,
      v_transfer.from_owner_user_id,
      v_caller_id
    );

    -- Upsert recipient profile with verified phone and owner full name.
    INSERT INTO public.profiles (id, full_name, phone_e164)
    VALUES (
      v_caller_id,
      COALESCE(v_clean_full_name, v_transfer.target_owner_name),
      v_verified_phone
    )
    ON CONFLICT (id) DO UPDATE
    SET full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name),
        phone_e164 = COALESCE(EXCLUDED.phone_e164, public.profiles.phone_e164),
        updated_at = v_now;

    -- Atomically revoke any pre-existing warden membership held by the new owner
    -- on any transferred property so dual-role ownership/warden state never exists,
    -- while leaving all other wardens completely untouched.
    FOR v_warden_row IN
      SELECT pm.id, pm.property_id, pm.status
      FROM public.property_members AS pm
      WHERE pm.property_id = ANY(v_property_ids)
        AND pm.user_id = v_caller_id
        AND pm.status IN ('invited', 'active', 'suspended')
      ORDER BY pm.id ASC
      FOR UPDATE OF pm
    LOOP
      UPDATE public.property_members
      SET status = 'revoked'
      WHERE id = v_warden_row.id
        AND property_id = v_warden_row.property_id;

      PERFORM app_private.append_property_member_audit_log(
        v_warden_row.id,
        v_warden_row.property_id,
        v_caller_id,
        'revoked',
        v_warden_row.status,
        'revoked',
        v_caller_id,
        pg_catalog.jsonb_build_object('source', 'ownership_transfer_acceptance')
      );

      v_revoked_warden_count := v_revoked_warden_count + 1;
    END LOOP;

    UPDATE public.businesses
    SET owner_user_id = v_caller_id,
        onboarding_status = 'accepted',
        claimed_at = COALESCE(claimed_at, v_now)
    WHERE id = v_business.id;

    UPDATE public.properties
    SET owner_user_id = v_caller_id
    WHERE id = ANY(v_property_ids);

    UPDATE app_private.ownership_transfers
    SET status = 'accepted',
        accepted_by_user_id = v_caller_id,
        accepted_at = v_now
    WHERE id = v_transfer.id;

    PERFORM app_private.append_platform_audit_log(
      'ownership_transfer',
      v_transfer.id,
      v_business.id,
      v_property_ids[1],
      'ownership_transferred',
      'owner',
      NULL,
      v_caller_id,
      pg_catalog.jsonb_build_object(
        'status', v_transfer.status,
        'owner_user_id', v_transfer.from_owner_user_id
      ),
      pg_catalog.jsonb_build_object(
        'status', 'accepted',
        'owner_user_id', v_caller_id
      ),
      NULL,
      pg_catalog.jsonb_build_object(
        'property_count', pg_catalog.array_length(v_property_ids, 1),
        'revoked_warden_membership_count', v_revoked_warden_count
      )
    );

    DELETE FROM app_private.ownership_transfer_contexts
    WHERE transaction_xid = pg_catalog.pg_current_xact_id()
      AND backend_pid = pg_catalog.pg_backend_pid()
      AND business_id = v_business.id;

    PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      DELETE FROM app_private.ownership_transfer_contexts
      WHERE transaction_xid = pg_catalog.pg_current_xact_id()
        AND backend_pid = pg_catalog.pg_backend_pid()
        AND business_id = v_business.id;

      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'transfer_id', v_transfer.id,
    'business_id', v_business.id,
    'business_name', v_business.name,
    'previous_owner_user_id', v_transfer.from_owner_user_id,
    'owner_user_id', v_caller_id,
    'property_ids', v_property_ids,
    'first_property_id', v_property_ids[1],
    'revoked_warden_membership_count', v_revoked_warden_count,
    'status', 'accepted',
    'accepted_at', v_now
  );
END;
$$;

ALTER FUNCTION public.accept_business_ownership_transfer(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.accept_business_ownership_transfer(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_business_ownership_transfer(uuid, text)
  TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. Self-Verification Checks
-- ----------------------------------------------------------------------------

DO $stage_16_verify$
DECLARE
  v_fn regprocedure;
BEGIN
  -- Suite 10 invariant: zero %invitation%/%invite% tables/views and exact 4 warden invitation RPCs
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND (c.relname ILIKE '%invitation%' OR c.relname ILIKE '%invite%')
  ) THEN
    RAISE EXCEPTION 'Stage 16 verification failed: public relation matches %%invite%%/%%invitation%%';
  END IF;

  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 16 verification failed: public invitation RPC set altered';
  END IF;

  -- app_private isolation checks
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app_private'
      AND c.relname IN ('ownership_transfers', 'ownership_transfer_contexts')
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(
          COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
        ) AS a
        WHERE a.grantee = 0::oid
          AND a.privilege_type = 'SELECT'
      )
  )
     OR pg_catalog.has_table_privilege('anon', 'app_private.ownership_transfers', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.ownership_transfers', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.ownership_transfers', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'app_private.ownership_transfer_contexts', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.ownership_transfer_contexts', 'SELECT')
     OR pg_catalog.has_table_privilege('service_role', 'app_private.ownership_transfer_contexts', 'SELECT') THEN
    RAISE EXCEPTION 'Stage 16 verification failed: app_private tables must grant zero client/service privileges';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid = 'app_private.require_authenticated_platform_admin_operator()'::regprocedure
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.aclexplode(
          COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
        ) AS a
        WHERE a.grantee = 0::oid
          AND a.privilege_type = 'EXECUTE'
      )
  )
     OR pg_catalog.has_function_privilege('anon', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE')
     OR pg_catalog.has_function_privilege('service_role', 'app_private.require_authenticated_platform_admin_operator()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 16 verification failed: operator auth helper must grant zero direct EXECUTE privileges';
  END IF;

  -- Public RPC metadata & ACL verification
  FOREACH v_fn IN ARRAY ARRAY[
    'public.create_operator_managed_business(text,text,text,text,text,text,text,text,text)'::regprocedure,
    'public.initiate_business_ownership_transfer(uuid,text,text,integer)'::regprocedure,
    'public.cancel_business_ownership_transfer(uuid,text)'::regprocedure,
    'public.get_my_pending_ownership_transfers()'::regprocedure,
    'public.accept_business_ownership_transfer(uuid,text)'::regprocedure
  ] LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      WHERE p.oid = v_fn::oid
        AND EXISTS (
          SELECT 1
          FROM pg_catalog.aclexplode(
            COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
          ) AS a
          WHERE a.grantee = 0::oid
            AND a.privilege_type = 'EXECUTE'
        )
    )
       OR pg_catalog.has_function_privilege('anon', v_fn, 'EXECUTE')
       OR NOT pg_catalog.has_function_privilege('authenticated', v_fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'Stage 16 verification failed: invalid EXECUTE ACL on %', v_fn;
    END IF;
  END LOOP;

  -- Stage 13C execution roles must remain isolated from Stage 16 objects
  IF pg_catalog.has_table_privilege('binro_agreement_writer', 'app_private.ownership_transfers', 'SELECT')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'app_private.ownership_transfers', 'SELECT') THEN
    RAISE EXCEPTION 'Stage 16 verification failed: Stage 13C execution roles must hold zero privileges on Stage 16 tables';
  END IF;
END
$stage_16_verify$;
