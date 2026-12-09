-- ============================================================================
-- BinRo PG — Stage 14A: Internal Admin Boundary, Businesses,
--                      Pending Owner Onboarding & Immutable Platform Audit Log
-- ============================================================================
-- Applies after: 20261208200000_stage_13d_agreement_delete_trigger_closure.sql
--
-- Scope:
--   1. Internal admin registry (`app_private.internal_admins`) completely
--      isolated from `auth.users` user metadata (`raw_user_meta_data` /
--      `app_metadata`) and inaccessible to `anon` / `authenticated`.
--   2. Append-only immutable platform audit trail
--      (`app_private.platform_audit_logs`) with GUC + role write guard and
--      BEFORE UPDATE OR DELETE immutability trigger.
--   3. Business entity (`public.businesses`) and 1:1 property mapping
--      (`public.business_properties`), preserving Stage 02–13 `public.*`
--      column sets cleanly for Suites 01–15.
--   4. Pending owner pre-registration (`public.pending_owner_registrations`)
--      allowing internal admins to create businesses, properties, and assign
--      existing verified wardens before the owner signs up, followed by real
--      phone-verified OTP claim (`public.claim_pending_owner_business`).
--   5. Backward-compatible updates to `public.get_owner_onboarding_status()`
--      and `public.complete_owner_onboarding(...)` plus auto-linking on
--      multi-property creation.
--
-- Naming invariant (Suite 10 compatibility):
--   - Zero tables, views, or functions in `public` match `%invite%` or
--     `%invitation%`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Internal Admin Registry & Guard (app_private.internal_admins)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.internal_admins (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE RESTRICT,
  admin_identifier text NOT NULL UNIQUE,
  display_name text NOT NULL,
  role text NOT NULL DEFAULT 'platform_admin',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT internal_admins_identifier_not_empty_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(admin_identifier)) >= 3
      AND pg_catalog.char_length(admin_identifier) <= 120
      AND admin_identifier !~ '[[:cntrl:]]'
    ),
  CONSTRAINT internal_admins_display_name_not_empty_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(display_name)) > 0
      AND pg_catalog.char_length(display_name) <= 120
      AND display_name !~ '[[:cntrl:]]'
    ),
  CONSTRAINT internal_admins_role_valid_chk
    CHECK (role IN ('platform_admin', 'support_admin')),
  CONSTRAINT internal_admins_status_valid_chk
    CHECK (status IN ('active', 'suspended', 'revoked'))
);

CREATE INDEX IF NOT EXISTS internal_admins_status_idx
  ON app_private.internal_admins (status);

DROP TRIGGER IF EXISTS set_internal_admins_updated_at ON app_private.internal_admins;
CREATE TRIGGER set_internal_admins_updated_at
  BEFORE UPDATE ON app_private.internal_admins
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE app_private.internal_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.internal_admins FROM PUBLIC, anon, authenticated;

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
  v_raw_claims := pg_catalog.nullif(pg_catalog.current_setting('request.jwt.claims', true), '');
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
REVOKE ALL ON FUNCTION app_private.require_active_internal_admin(uuid) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Immutable Platform Audit Logs (app_private.platform_audit_logs)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS app_private.platform_audit_logs (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  business_id uuid,
  property_id uuid,
  action text NOT NULL,
  actor_type text NOT NULL,
  actor_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  previous_state jsonb,
  new_state jsonb,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  transaction_xid xid8 NOT NULL DEFAULT pg_catalog.pg_current_xact_id(),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT platform_audit_entity_type_valid_chk
    CHECK (
      entity_type IN (
        'business',
        'property',
        'pending_owner_registration',
        'property_member',
        'property_member_permission',
        'subscription',
        'subscription_payment'
      )
    ),
  CONSTRAINT platform_audit_action_valid_chk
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
        'subscription_payment_reversed'
      )
    ),
  CONSTRAINT platform_audit_actor_type_valid_chk
    CHECK (actor_type IN ('internal_admin', 'owner', 'system')),
  CONSTRAINT platform_audit_actor_coherent_chk
    CHECK (
      (actor_type = 'internal_admin' AND actor_admin_id IS NOT NULL)
      OR (actor_type = 'owner' AND actor_user_id IS NOT NULL)
      OR (actor_type = 'system')
    ),
  CONSTRAINT platform_audit_metadata_object_chk
    CHECK (pg_catalog.jsonb_typeof(metadata) = 'object'),
  CONSTRAINT platform_audit_no_secret_keys_chk
    CHECK (
      NOT (metadata ? 'token')
      AND NOT (metadata ? 'raw_token')
      AND NOT (metadata ? 'token_hash')
      AND NOT (metadata ? 'password')
      AND NOT (metadata ? 'secret')
      AND NOT (metadata ? 'service_role_key')
      AND NOT (metadata ? 'api_key')
    )
);

CREATE INDEX IF NOT EXISTS platform_audit_logs_entity_idx
  ON app_private.platform_audit_logs (entity_type, entity_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS platform_audit_logs_business_idx
  ON app_private.platform_audit_logs (business_id, created_at DESC, id DESC)
  WHERE business_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS platform_audit_logs_property_idx
  ON app_private.platform_audit_logs (property_id, created_at DESC, id DESC)
  WHERE property_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS platform_audit_logs_action_idx
  ON app_private.platform_audit_logs (action, created_at DESC);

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

  IF COALESCE(pg_catalog.current_setting('app_private.platform_audit_write', true), 'off') <> 'on' THEN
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
REVOKE ALL ON FUNCTION app_private.guard_platform_audit_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_platform_audit_insert_trg ON app_private.platform_audit_logs;
CREATE TRIGGER guard_platform_audit_insert_trg
  BEFORE INSERT ON app_private.platform_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_platform_audit_insert();

CREATE OR REPLACE FUNCTION app_private.guard_platform_audit_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'platform_audit_logs is append-only and cannot be updated or deleted'
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

ALTER FUNCTION app_private.guard_platform_audit_immutable() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_platform_audit_immutable() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_platform_audit_immutable_trg ON app_private.platform_audit_logs;
CREATE TRIGGER guard_platform_audit_immutable_trg
  BEFORE UPDATE OR DELETE ON app_private.platform_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_platform_audit_immutable();

ALTER TABLE app_private.platform_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.platform_audit_logs FROM PUBLIC, anon, authenticated;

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
  v_audit_id uuid;
  v_safe_metadata jsonb := COALESCE(p_metadata, '{}'::jsonb);
BEGIN
  IF p_entity_type IS NULL OR p_entity_id IS NULL OR p_action IS NULL OR p_actor_type IS NULL THEN
    RAISE EXCEPTION 'entity_type, entity_id, action, and actor_type are required for audit logging'
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_catalog.set_config('app_private.platform_audit_write', 'on', true);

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
    NULLIF(pg_catalog.btrim(p_reason), ''),
    v_safe_metadata
  )
  RETURNING id INTO v_audit_id;

  PERFORM pg_catalog.set_config('app_private.platform_audit_write', 'off', true);

  RETURN v_audit_id;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.platform_audit_write', 'off', true);
    RAISE;
END;
$$;

ALTER FUNCTION app_private.append_platform_audit_log(
  text, uuid, uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, text, jsonb
) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.append_platform_audit_log(
  text, uuid, uuid, uuid, text, text, uuid, uuid, jsonb, jsonb, text, jsonb
) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Nullable Pending-Owner Support on properties & property_members
-- ----------------------------------------------------------------------------
-- Preserves exact column lists and FK targets required by Suites 01 and 09.
-- Direct authenticated INSERT on public.properties continues to require
-- owner_user_id = auth.uid() via properties_insert_owner and trigger guard.

ALTER TABLE public.properties
  ALTER COLUMN owner_user_id DROP NOT NULL;

ALTER TABLE public.property_members
  ALTER COLUMN invited_by DROP NOT NULL;

CREATE OR REPLACE FUNCTION app_private.guard_property_null_owner_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.owner_user_id IS NULL THEN
    IF current_user IS DISTINCT FROM 'postgres'
       OR COALESCE(pg_catalog.current_setting('app_private.allow_pending_owner_property', true), 'off') <> 'on' THEN
      RAISE EXCEPTION 'Unowned properties may only be created through pending owner registration RPCs'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_property_null_owner_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_property_null_owner_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_property_null_owner_write_trg ON public.properties;
CREATE TRIGGER guard_property_null_owner_write_trg
  BEFORE INSERT OR UPDATE OF owner_user_id ON public.properties
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_property_null_owner_write();

-- ----------------------------------------------------------------------------
-- 4. Businesses & Business-Property Mapping (public.businesses, public.business_properties)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.businesses (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  name text NOT NULL,
  legal_name text,
  status text NOT NULL DEFAULT 'active',
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  onboarding_status text NOT NULL DEFAULT 'active',
  created_by_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  created_by_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  claimed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT businesses_name_not_empty_chk
    CHECK (
      pg_catalog.char_length(pg_catalog.btrim(name)) > 0
      AND pg_catalog.char_length(name) <= 140
      AND name !~ '[[:cntrl:]]'
    ),
  CONSTRAINT businesses_legal_name_valid_chk
    CHECK (
      legal_name IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(legal_name)) > 0
        AND pg_catalog.char_length(legal_name) <= 200
        AND legal_name !~ '[[:cntrl:]]'
      )
    ),
  CONSTRAINT businesses_status_valid_chk
    CHECK (status IN ('pending_owner', 'active', 'suspended', 'archived')),
  CONSTRAINT businesses_onboarding_status_valid_chk
    CHECK (
      onboarding_status IN (
        'not_applicable',
        'pending_verification',
        'onboarding_sent',
        'verified',
        'accepted',
        'rejected',
        'cancelled'
      )
    ),
  CONSTRAINT businesses_owner_status_coherent_chk
    CHECK (
      (owner_user_id IS NULL AND status IN ('pending_owner', 'suspended', 'archived'))
      OR (owner_user_id IS NOT NULL AND status <> 'pending_owner')
    )
);

CREATE INDEX IF NOT EXISTS businesses_owner_user_id_idx
  ON public.businesses (owner_user_id)
  WHERE owner_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS businesses_status_idx
  ON public.businesses (status, onboarding_status);

DROP TRIGGER IF EXISTS set_businesses_updated_at ON public.businesses;
CREATE TRIGGER set_businesses_updated_at
  BEFORE UPDATE ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

CREATE TABLE IF NOT EXISTS public.business_properties (
  property_id uuid PRIMARY KEY REFERENCES public.properties(id) ON DELETE RESTRICT,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT business_properties_business_property_uq
    UNIQUE (business_id, property_id)
);

CREATE INDEX IF NOT EXISTS business_properties_business_id_idx
  ON public.business_properties (business_id);

-- Guard direct writes on public.businesses & public.business_properties
CREATE OR REPLACE FUNCTION app_private.guard_business_table_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' OR current_user IS DISTINCT FROM 'postgres' THEN
    RAISE EXCEPTION 'Direct modifications to businesses are not permitted; use approved RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF COALESCE(pg_catalog.current_setting('app_private.business_write_in_progress', true), 'off') <> 'on' THEN
    RAISE EXCEPTION 'Business modifications must execute through approved RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_business_table_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_business_table_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_businesses_write_trg ON public.businesses;
CREATE TRIGGER guard_businesses_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.businesses
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_business_table_write();

DROP TRIGGER IF EXISTS guard_business_properties_write_trg ON public.business_properties;
CREATE TRIGGER guard_business_properties_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.business_properties
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_business_table_write();

-- Non-recursive business visibility helpers
CREATE OR REPLACE FUNCTION app_private.is_business_owner(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.businesses AS b
    WHERE b.id = p_business_id
      AND b.owner_user_id = (SELECT auth.uid())
  );
$$;

ALTER FUNCTION app_private.is_business_owner(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.is_business_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_business_owner(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.is_active_warden_in_business(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_properties AS bp
    JOIN public.property_members AS pm
      ON pm.property_id = bp.property_id
    WHERE bp.business_id = p_business_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.role = 'warden'
      AND pm.status = 'active'
  );
$$;

ALTER FUNCTION app_private.is_active_warden_in_business(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.is_active_warden_in_business(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_active_warden_in_business(uuid) TO authenticated;

ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.businesses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.businesses TO authenticated;

DROP POLICY IF EXISTS businesses_select_member ON public.businesses;
CREATE POLICY businesses_select_member
  ON public.businesses
  FOR SELECT
  TO authenticated
  USING (
    owner_user_id = (SELECT auth.uid())
    OR app_private.is_active_warden_in_business(id)
  );

ALTER TABLE public.business_properties ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.business_properties FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.business_properties TO authenticated;

DROP POLICY IF EXISTS business_properties_select_member ON public.business_properties;
CREATE POLICY business_properties_select_member
  ON public.business_properties
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

-- Backfill existing owned properties into default businesses + business_properties
DO $stage_14a_backfill_businesses$
DECLARE
  v_prop RECORD;
  v_business_id uuid;
BEGIN
  PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);

  FOR v_prop IN
    SELECT p.id, p.owner_user_id, p.name, p.created_at
    FROM public.properties AS p
    LEFT JOIN public.business_properties AS bp ON bp.property_id = p.id
    WHERE bp.property_id IS NULL
      AND p.owner_user_id IS NOT NULL
    ORDER BY p.owner_user_id, p.created_at ASC, p.id ASC
  LOOP
    SELECT b.id
    INTO v_business_id
    FROM public.businesses AS b
    WHERE b.owner_user_id = v_prop.owner_user_id
    ORDER BY b.created_at ASC, b.id ASC
    LIMIT 1;

    IF v_business_id IS NULL THEN
      INSERT INTO public.businesses (
        name,
        status,
        owner_user_id,
        onboarding_status,
        created_by_user_id,
        claimed_at
      )
      VALUES (
        pg_catalog.left(v_prop.name, 140),
        'active',
        v_prop.owner_user_id,
        'accepted',
        v_prop.owner_user_id,
        pg_catalog.now()
      )
      RETURNING id INTO v_business_id;
    END IF;

    INSERT INTO public.business_properties (property_id, business_id)
    VALUES (v_prop.id, v_business_id)
    ON CONFLICT (property_id) DO NOTHING;
  END LOOP;

  PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
    RAISE;
END
$stage_14a_backfill_businesses$;

-- Auto-link any newly inserted owned property (preserving direct multi-property
-- inserts in Suites 01–15 cleanly without changing public.properties columns).
CREATE OR REPLACE FUNCTION app_private.ensure_property_business_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_business_id uuid;
BEGIN
  IF COALESCE(pg_catalog.current_setting('app_private.skip_auto_business_link', true), 'off') = 'on' THEN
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

  SELECT b.id
  INTO v_business_id
  FROM public.businesses AS b
  WHERE b.owner_user_id = NEW.owner_user_id
  ORDER BY b.created_at ASC, b.id ASC
  LIMIT 1;

  PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);

  IF v_business_id IS NULL THEN
    INSERT INTO public.businesses (
      name,
      status,
      owner_user_id,
      onboarding_status,
      created_by_user_id,
      claimed_at
    )
    VALUES (
      pg_catalog.left(NEW.name, 140),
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

  PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
    RAISE;
END;
$$;

ALTER FUNCTION app_private.ensure_property_business_link() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.ensure_property_business_link() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ensure_property_business_link_trg ON public.properties;
CREATE TRIGGER ensure_property_business_link_trg
  AFTER INSERT ON public.properties
  FOR EACH ROW
  EXECUTE FUNCTION app_private.ensure_property_business_link();

-- ----------------------------------------------------------------------------
-- 5. Pending Owner Registrations (public.pending_owner_registrations)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pending_owner_registrations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  pending_phone_e164 text NOT NULL,
  pending_owner_name text,
  status text NOT NULL DEFAULT 'pending_verification',
  onboarding_channel text,
  onboarding_sent_at timestamptz,
  verified_at timestamptz,
  accepted_at timestamptz,
  rejected_at timestamptz,
  cancelled_at timestamptz,
  claimed_by_user_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_by_admin_id uuid NOT NULL REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  cancelled_by_admin_id uuid REFERENCES app_private.internal_admins(id) ON DELETE RESTRICT,
  rejection_or_cancel_reason text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT pending_owner_reg_phone_indian_e164_chk
    CHECK (pending_phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  CONSTRAINT pending_owner_reg_name_valid_chk
    CHECK (
      pending_owner_name IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(pending_owner_name)) > 0
        AND pg_catalog.char_length(pending_owner_name) <= 120
        AND pending_owner_name !~ '[[:cntrl:]]'
      )
    ),
  CONSTRAINT pending_owner_reg_status_valid_chk
    CHECK (
      status IN (
        'pending_verification',
        'onboarding_sent',
        'verified',
        'accepted',
        'rejected',
        'cancelled'
      )
    ),
  CONSTRAINT pending_owner_reg_channel_valid_chk
    CHECK (
      onboarding_channel IS NULL
      OR onboarding_channel IN ('manual', 'sms_link', 'whatsapp_link', 'email', 'in_person')
    ),
  CONSTRAINT pending_owner_reg_lifecycle_chk
    CHECK (
      (
        status = 'pending_verification'
        AND onboarding_sent_at IS NULL
        AND accepted_at IS NULL
        AND rejected_at IS NULL
        AND cancelled_at IS NULL
        AND claimed_by_user_id IS NULL
      )
      OR (
        status = 'onboarding_sent'
        AND onboarding_sent_at IS NOT NULL
        AND accepted_at IS NULL
        AND rejected_at IS NULL
        AND cancelled_at IS NULL
        AND claimed_by_user_id IS NULL
      )
      OR (
        status = 'verified'
        AND verified_at IS NOT NULL
        AND accepted_at IS NULL
        AND rejected_at IS NULL
        AND cancelled_at IS NULL
        AND claimed_by_user_id IS NOT NULL
      )
      OR (
        status = 'accepted'
        AND verified_at IS NOT NULL
        AND accepted_at IS NOT NULL
        AND rejected_at IS NULL
        AND cancelled_at IS NULL
        AND claimed_by_user_id IS NOT NULL
      )
      OR (
        status = 'rejected'
        AND rejected_at IS NOT NULL
        AND accepted_at IS NULL
        AND cancelled_at IS NULL
      )
      OR (
        status = 'cancelled'
        AND cancelled_at IS NOT NULL
        AND cancelled_by_admin_id IS NOT NULL
        AND accepted_at IS NULL
        AND rejected_at IS NULL
      )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS pending_owner_reg_active_business_uidx
  ON public.pending_owner_registrations (business_id)
  WHERE status IN ('pending_verification', 'onboarding_sent', 'verified', 'accepted');

CREATE INDEX IF NOT EXISTS pending_owner_reg_phone_status_idx
  ON public.pending_owner_registrations (pending_phone_e164, status, created_at DESC);

CREATE INDEX IF NOT EXISTS pending_owner_reg_claimed_user_idx
  ON public.pending_owner_registrations (claimed_by_user_id)
  WHERE claimed_by_user_id IS NOT NULL;

DROP TRIGGER IF EXISTS set_pending_owner_registrations_updated_at ON public.pending_owner_registrations;
CREATE TRIGGER set_pending_owner_registrations_updated_at
  BEFORE UPDATE ON public.pending_owner_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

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

  IF COALESCE(pg_catalog.current_setting('app_private.pending_owner_write_in_progress', true), 'off') <> 'on' THEN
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
REVOKE ALL ON FUNCTION app_private.guard_pending_owner_registration_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_pending_owner_registration_write_trg ON public.pending_owner_registrations;
CREATE TRIGGER guard_pending_owner_registration_write_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.pending_owner_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_pending_owner_registration_write();

-- Helper: returns normalized Indian E.164 phone ONLY if caller's auth.users phone is confirmed.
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
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT u.phone, u.phone_confirmed_at
  INTO v_auth_phone, v_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND OR v_confirmed_at IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN app_private.normalize_indian_e164_phone(v_auth_phone);
END;
$$;

ALTER FUNCTION app_private.caller_confirmed_indian_phone_e164() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.caller_confirmed_indian_phone_e164() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.caller_confirmed_indian_phone_e164() TO authenticated;

ALTER TABLE public.pending_owner_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pending_owner_registrations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.pending_owner_registrations TO authenticated;

DROP POLICY IF EXISTS pending_owner_registrations_select_own ON public.pending_owner_registrations;
CREATE POLICY pending_owner_registrations_select_own
  ON public.pending_owner_registrations
  FOR SELECT
  TO authenticated
  USING (
    claimed_by_user_id = (SELECT auth.uid())
    OR (
      status IN ('pending_verification', 'onboarding_sent', 'verified')
      AND pending_phone_e164 = app_private.caller_confirmed_indian_phone_e164()
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Internal Admin RPCs (Revoked from PUBLIC, anon, authenticated)
-- ----------------------------------------------------------------------------

-- 6a. Create business + initial property + pending owner registration (+ optional active warden)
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
  v_warden_phone text;
  v_business_id uuid;
  v_property_id uuid;
  v_registration_id uuid;
  v_warden_membership_id uuid;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_business_name IS NULL OR p_business_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'business_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_business_name := NULLIF(pg_catalog.btrim(p_business_name), '');
  IF v_business_name IS NULL OR pg_catalog.char_length(v_business_name) > 140 THEN
    RAISE EXCEPTION 'business_name must be between 1 and 140 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_legal_name IS NOT NULL AND p_legal_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'legal_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_legal_name := NULLIF(pg_catalog.btrim(p_legal_name), '');
  IF v_legal_name IS NOT NULL AND pg_catalog.char_length(v_legal_name) > 200 THEN
    RAISE EXCEPTION 'legal_name must be 200 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_property_name IS NULL OR p_property_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'property_name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_property_name := NULLIF(pg_catalog.btrim(p_property_name), '');
  IF v_property_name IS NULL OR pg_catalog.char_length(v_property_name) > 120 THEN
    RAISE EXCEPTION 'property_name must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_address_line IS NULL OR p_address_line ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'address_line is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_address_line := NULLIF(pg_catalog.btrim(p_address_line), '');
  IF v_address_line IS NULL OR pg_catalog.char_length(v_address_line) > 240 THEN
    RAISE EXCEPTION 'address_line must be between 1 and 240 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_locality IS NOT NULL AND p_locality ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'locality contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_locality := NULLIF(pg_catalog.btrim(p_locality), '');
  IF v_locality IS NOT NULL AND pg_catalog.char_length(v_locality) > 120 THEN
    RAISE EXCEPTION 'locality must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_city IS NULL OR p_city ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'city is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_city := NULLIF(pg_catalog.btrim(p_city), '');
  IF v_city IS NULL OR pg_catalog.char_length(v_city) > 120 THEN
    RAISE EXCEPTION 'city must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_state IS NULL OR p_state ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'state is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_state := NULLIF(pg_catalog.btrim(p_state), '');
  IF v_state IS NULL OR pg_catalog.char_length(v_state) > 120 THEN
    RAISE EXCEPTION 'state must be between 1 and 120 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  v_postal_code := NULLIF(pg_catalog.btrim(p_postal_code), '');
  IF v_postal_code IS NULL OR v_postal_code !~ '^[1-9][0-9]{5}$' THEN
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
  v_owner_name := NULLIF(pg_catalog.btrim(p_pending_owner_name), '');
  IF v_owner_name IS NOT NULL AND pg_catalog.char_length(v_owner_name) > 120 THEN
    RAISE EXCEPTION 'pending_owner_name must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  -- If assigning an initial warden up front, confirm real auth user exists and
  -- ensure their verified phone does not collide with pending owner phone.
  IF p_initial_warden_user_id IS NOT NULL THEN
    SELECT app_private.normalize_indian_e164_phone(u.phone)
    INTO v_warden_phone
    FROM auth.users AS u
    WHERE u.id = p_initial_warden_user_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Initial warden user does not exist in auth.users'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_warden_phone IS NOT NULL AND v_warden_phone = v_owner_phone THEN
      RAISE EXCEPTION 'Initial warden phone cannot match pending owner phone (dual-role conflict)'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'on', true);
    PERFORM pg_catalog.set_config('app_private.allow_pending_owner_property', 'on', true);
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'on', true);

    INSERT INTO public.businesses (
      name,
      legal_name,
      status,
      owner_user_id,
      onboarding_status,
      created_by_admin_id
    )
    VALUES (
      v_business_name,
      v_legal_name,
      'pending_owner',
      NULL,
      'pending_verification',
      v_admin.id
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
      NULLIF(pg_catalog.btrim(p_notes), '')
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
      pg_catalog.jsonb_build_object('status', 'pending_owner', 'onboarding_status', 'pending_verification'),
      NULL,
      pg_catalog.jsonb_build_object('business_name', v_business_name, 'property_name', v_property_name)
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
      pg_catalog.jsonb_build_object('status', 'pending_verification'),
      NULL,
      pg_catalog.jsonb_build_object('has_initial_warden', (v_warden_membership_id IS NOT NULL))
    );

    IF v_warden_membership_id IS NOT NULL THEN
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

    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.allow_pending_owner_property', 'off', true);
    PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'off', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.allow_pending_owner_property', 'off', true);
      PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'off', true);
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
      RAISE;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'business_id', v_business_id,
    'property_id', v_property_id,
    'registration_id', v_registration_id,
    'pending_phone_e164', v_owner_phone,
    'business_status', 'pending_owner',
    'onboarding_status', 'pending_verification',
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

-- 6b. Admin: mark onboarding sent (state tracking only, no external provider call)
CREATE OR REPLACE FUNCTION public.admin_mark_owner_onboarding_sent(
  p_admin_id uuid,
  p_registration_id uuid,
  p_channel text DEFAULT 'whatsapp_link'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin app_private.internal_admins%ROWTYPE;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_sent_at timestamptz := pg_catalog.now();
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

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

  BEGIN
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);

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

    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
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
REVOKE ALL ON FUNCTION public.admin_mark_owner_onboarding_sent(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_mark_owner_onboarding_sent(uuid, uuid, text) TO service_role;

-- 6c. Admin: cancel pending owner registration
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
  v_admin app_private.internal_admins%ROWTYPE;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_cancelled_at timestamptz := pg_catalog.now();
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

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

  BEGIN
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);

    UPDATE public.pending_owner_registrations
    SET status = 'cancelled',
        cancelled_at = v_cancelled_at,
        cancelled_by_admin_id = v_admin.id,
        rejection_or_cancel_reason = NULLIF(pg_catalog.btrim(p_reason), '')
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
      p_reason,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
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
REVOKE ALL ON FUNCTION public.admin_cancel_pending_owner_registration(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_cancel_pending_owner_registration(uuid, uuid, text) TO service_role;

-- 6d. Admin: assign an existing auth user as active warden on a property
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
  v_pending_owner_phone text;
  v_warden_phone text;
  v_membership_id uuid;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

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

  SELECT app_private.normalize_indian_e164_phone(u.phone)
  INTO v_warden_phone
  FROM auth.users AS u
  WHERE u.id = p_warden_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Warden user does not exist in auth.users'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT bp.business_id
  INTO v_business_id
  FROM public.business_properties AS bp
  WHERE bp.property_id = p_property_id;

  IF v_business_id IS NOT NULL AND v_warden_phone IS NOT NULL THEN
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
REVOKE ALL ON FUNCTION public.admin_assign_warden_to_property(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_assign_warden_to_property(uuid, uuid, uuid) TO service_role;

-- 6e. Admin: add another property to an existing business (owned or pending owner)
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
  v_admin app_private.internal_admins%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_property_id uuid;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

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

  IF NULLIF(pg_catalog.btrim(p_postal_code), '') !~ '^[1-9][0-9]{5}$' THEN
    RAISE EXCEPTION 'postal_code must be a valid 6-digit Indian PIN code'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'on', true);
    IF v_business.owner_user_id IS NULL THEN
      PERFORM pg_catalog.set_config('app_private.allow_pending_owner_property', 'on', true);
    END IF;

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
      pg_catalog.btrim(p_property_name),
      pg_catalog.btrim(p_address_line),
      NULLIF(pg_catalog.btrim(p_locality), ''),
      pg_catalog.btrim(p_city),
      pg_catalog.btrim(p_state),
      pg_catalog.btrim(p_postal_code),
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

    PERFORM pg_catalog.set_config('app_private.allow_pending_owner_property', 'off', true);
    PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'off', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.allow_pending_owner_property', 'off', true);
      PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'off', true);
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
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
REVOKE ALL ON FUNCTION public.admin_add_property_to_business(uuid, uuid, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_add_property_to_business(uuid, uuid, text, text, text, text, text, text) TO service_role;

-- 6f. Admin: suspend/reactivate/archive business status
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
  v_admin app_private.internal_admins%ROWTYPE;
  v_business public.businesses%ROWTYPE;
BEGIN
  v_admin := app_private.require_active_internal_admin(p_admin_id);

  IF p_new_status NOT IN ('active', 'suspended', 'archived') THEN
    RAISE EXCEPTION 'Target business status must be active, suspended, or archived'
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

  IF p_new_status = 'active' AND v_business.owner_user_id IS NULL THEN
    RAISE EXCEPTION 'Unclaimed business without an owner cannot be marked active'
      USING ERRCODE = 'check_violation';
  END IF;

  BEGIN
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);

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
      p_reason,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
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
REVOKE ALL ON FUNCTION public.admin_update_business_status(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_business_status(uuid, uuid, text, text) TO service_role;

-- 6g. Admin: read platform audit logs (never accessible to owners/wardens)
CREATE OR REPLACE FUNCTION public.admin_list_platform_audit_logs(
  p_admin_id uuid,
  p_business_id uuid DEFAULT NULL,
  p_property_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  entity_type text,
  entity_id uuid,
  business_id uuid,
  property_id uuid,
  action text,
  actor_type text,
  actor_admin_id uuid,
  actor_user_id uuid,
  previous_state jsonb,
  new_state jsonb,
  reason text,
  metadata jsonb,
  created_at timestamptz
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
    l.id,
    l.entity_type,
    l.entity_id,
    l.business_id,
    l.property_id,
    l.action,
    l.actor_type,
    l.actor_admin_id,
    l.actor_user_id,
    l.previous_state,
    l.new_state,
    l.reason,
    l.metadata,
    l.created_at
  FROM app_private.platform_audit_logs AS l
  WHERE (p_business_id IS NULL OR l.business_id = p_business_id)
    AND (p_property_id IS NULL OR l.property_id = p_property_id)
  ORDER BY l.created_at DESC, l.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$$;

ALTER FUNCTION public.admin_list_platform_audit_logs(uuid, uuid, uuid, integer, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.admin_list_platform_audit_logs(uuid, uuid, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_platform_audit_logs(uuid, uuid, uuid, integer, integer) TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Owner Pending-Business Claim & Rejection RPCs (Authenticated)
-- ----------------------------------------------------------------------------

-- 7a. List claimable or claimed pending owner registrations for the caller's verified phone
CREATE OR REPLACE FUNCTION public.get_my_pending_owner_registrations()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_confirmed_phone text;
  v_rows jsonb;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_confirmed_phone := app_private.caller_confirmed_indian_phone_e164();

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'registration_id', r.id,
        'business_id', r.business_id,
        'business_name', b.name,
        'legal_name', b.legal_name,
        'business_status', b.status,
        'pending_owner_name', r.pending_owner_name,
        'pending_phone_e164', r.pending_phone_e164,
        'status', r.status,
        'onboarding_channel', r.onboarding_channel,
        'onboarding_sent_at', r.onboarding_sent_at,
        'verified_at', r.verified_at,
        'accepted_at', r.accepted_at,
        'property_count', (
          SELECT pg_catalog.count(*)::integer
          FROM public.business_properties AS bp
          WHERE bp.business_id = r.business_id
        ),
        'created_at', r.created_at
      )
      ORDER BY r.created_at ASC, r.id ASC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.pending_owner_registrations AS r
  JOIN public.businesses AS b ON b.id = r.business_id
  WHERE (
    r.claimed_by_user_id = v_caller_id
    OR (
      v_confirmed_phone IS NOT NULL
      AND r.pending_phone_e164 = v_confirmed_phone
      AND r.status IN ('pending_verification', 'onboarding_sent', 'verified')
    )
  );

  RETURN v_rows;
END;
$$;

ALTER FUNCTION public.get_my_pending_owner_registrations() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_my_pending_owner_registrations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_pending_owner_registrations() TO authenticated;

-- 7b. Claim / accept a pending owner business using verified auth.users phone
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
  v_caller_id uuid;
  v_auth_phone text;
  v_phone_confirmed_at timestamptz;
  v_verified_phone text;
  v_profile_phone text;
  v_clean_full_name text;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_business public.businesses%ROWTYPE;
  v_claimed_at timestamptz := pg_catalog.now();
  v_property_ids uuid[];
  v_match_count integer;
  v_first_property_id uuid;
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
  v_clean_full_name := NULLIF(pg_catalog.btrim(p_owner_full_name), '');
  IF v_clean_full_name IS NOT NULL AND pg_catalog.char_length(v_clean_full_name) > 120 THEN
    RAISE EXCEPTION 'owner_full_name must be 120 characters or fewer'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Verify authoritative auth.users phone AND confirmed timestamp.
  SELECT u.phone, u.phone_confirmed_at
  INTO v_auth_phone, v_phone_confirmed_at
  FROM auth.users AS u
  WHERE u.id = v_caller_id;

  IF NOT FOUND THEN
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

  -- Tier 0: Serialize claims by verified phone to eliminate duplicate/concurrent claim races.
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

  -- Tier 1: Lock all linked properties deterministically in ID order.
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

  -- Dual-role protection: cannot claim ownership of a business where caller is already an active/invited/suspended warden.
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
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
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

-- 7c. Reject a pending owner registration cleanly (phone-verified recipient only)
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
  v_caller_id uuid;
  v_verified_phone text;
  v_reg public.pending_owner_registrations%ROWTYPE;
  v_rejected_at timestamptz := pg_catalog.now();
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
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

  BEGIN
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'on', true);
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);

    UPDATE public.pending_owner_registrations
    SET status = 'rejected',
        rejected_at = v_rejected_at,
        rejection_or_cancel_reason = NULLIF(pg_catalog.btrim(p_reason), '')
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
      p_reason,
      '{}'::jsonb
    );

    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
    PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
      PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'off', true);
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

-- 7d. Owner business profile update RPC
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
  v_caller_id uuid;
  v_business public.businesses%ROWTYPE;
  v_clean_name text;
  v_clean_legal_name text;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_name IS NULL OR p_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'business name is required and must not contain control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_name := NULLIF(pg_catalog.btrim(p_name), '');
  IF v_clean_name IS NULL OR pg_catalog.char_length(v_clean_name) > 140 THEN
    RAISE EXCEPTION 'business name must be between 1 and 140 characters'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_legal_name IS NOT NULL AND p_legal_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'legal_name contains disallowed control characters'
      USING ERRCODE = 'check_violation';
  END IF;
  v_clean_legal_name := NULLIF(pg_catalog.btrim(p_legal_name), '');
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
    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);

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

    PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'off', true);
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

-- ----------------------------------------------------------------------------
-- 8. Backward-Compatible Onboarding Status & Self-Onboarding Business Link
-- ----------------------------------------------------------------------------
-- Preserves exact JSON keys verified by Suite 09 (`09_owner_onboarding.sql`)
-- while adding Stage 14 business and pending-claim summary fields.

CREATE OR REPLACE FUNCTION app_private.caller_pending_owner_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_confirmed_phone text;
  v_pending_count integer := 0;
  v_first_reg_id uuid;
BEGIN
  v_confirmed_phone := app_private.caller_confirmed_indian_phone_e164();
  IF v_confirmed_phone IS NULL THEN
    RETURN pg_catalog.jsonb_build_object(
      'pending_count', 0,
      'first_registration_id', NULL
    );
  END IF;

  SELECT
    pg_catalog.count(*)::integer,
    (pg_catalog.array_agg(r.id ORDER BY r.created_at ASC, r.id ASC))[1]
  INTO v_pending_count, v_first_reg_id
  FROM public.pending_owner_registrations AS r
  WHERE r.pending_phone_e164 = v_confirmed_phone
    AND r.status IN ('pending_verification', 'onboarding_sent', 'verified');

  RETURN pg_catalog.jsonb_build_object(
    'pending_count', v_pending_count,
    'first_registration_id', v_first_reg_id
  );
END;
$$;

ALTER FUNCTION app_private.caller_pending_owner_summary() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.caller_pending_owner_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.caller_pending_owner_summary() TO authenticated;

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

  RETURN pg_catalog.jsonb_build_object(
    'user_id', v_caller_id,
    'full_name', v_full_name,
    'phone_e164', v_phone_e164,
    'onboarding_completed', (v_owned_count > 0),
    'owned_property_count', v_owned_count,
    'active_warden_membership_count', v_warden_count,
    'first_property_id', v_first_property_id,
    'first_property_name', v_first_property_name,
    'owned_business_count', v_owned_business_count,
    'first_business_id', v_first_business_id,
    'pending_owner_registration_count', COALESCE((v_pending_summary ->> 'pending_count')::integer, 0),
    'first_pending_registration_id', v_pending_summary -> 'first_registration_id'
  );
END;
$$;

ALTER FUNCTION public.get_owner_onboarding_status() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_owner_onboarding_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_onboarding_status() TO authenticated;

-- ----------------------------------------------------------------------------
-- 9. Self-Verification Checks
-- ----------------------------------------------------------------------------

DO $stage_14a_verify$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname ILIKE '%invitation%'
  ) THEN
    RAISE EXCEPTION 'Stage 14A verification failed: public table matches %%invitation%%';
  END IF;

  IF (
    SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
  ) IS DISTINCT FROM 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation' THEN
    RAISE EXCEPTION 'Stage 14A verification failed: unexpected invitation-named RPC in public schema';
  END IF;

  IF pg_catalog.has_table_privilege('authenticated', 'app_private.internal_admins', 'SELECT')
     OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_logs', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'app_private.internal_admins', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'app_private.platform_audit_logs', 'SELECT') THEN
    RAISE EXCEPTION 'Stage 14A verification failed: internal admin or audit tables accessible to clients';
  END IF;

  IF pg_catalog.has_function_privilege('authenticated', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated', 'public.admin_list_platform_audit_logs(uuid,uuid,uuid,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Stage 14A verification failed: admin RPCs must not grant EXECUTE to authenticated';
  END IF;
END
$stage_14a_verify$;
