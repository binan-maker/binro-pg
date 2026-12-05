-- ============================================================================
-- BinRo PG — Stage 02: Supabase Database Foundation
-- ============================================================================
-- Scope:
--   A. User profiles linked to auth.users with secure sync triggers
--   B. Properties (single owner per property, multi-property support)
--   C. Property membership (warden access scoped per property)
--   D. Property inventory hierarchy: buildings -> floors -> rooms -> beds
--   E. Constraints, composite foreign keys, indexes, and updated_at triggers
--   F. Least-privilege table/column grants and strict Row Level Security (RLS)
--
-- Deliberately excluded from Stage 02:
--   - Tenant, stay, rent agreement, payment, deposit, refund, and audit tables
--   - Phone OTP / SMS provider configuration and invitation acceptance flows
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Private Internal Schema (NOT exposed via Supabase Data API)
-- ----------------------------------------------------------------------------

CREATE SCHEMA IF NOT EXISTS app_private;

REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
REVOKE ALL ON SCHEMA app_private FROM anon;
-- authenticated needs USAGE solely so RLS policies on public.* can invoke
-- non-recursive membership/ownership predicate functions in app_private.
GRANT USAGE ON SCHEMA app_private TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Shared Trigger & Normalization Utility Functions
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.set_updated_at() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.normalize_e164_phone(p_raw_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_trimmed text;
BEGIN
  IF p_raw_phone IS NULL THEN
    RETURN NULL;
  END IF;

  v_trimmed := pg_catalog.btrim(p_raw_phone);
  IF v_trimmed = '' THEN
    RETURN NULL;
  END IF;

  IF v_trimmed ~ '^\+[1-9][0-9]{6,14}$' THEN
    RETURN v_trimmed;
  END IF;

  IF v_trimmed ~ '^[1-9][0-9]{6,14}$' THEN
    RETURN '+' || v_trimmed;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION app_private.normalize_e164_phone(text) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. User Profiles (public.profiles)
-- ----------------------------------------------------------------------------

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  phone_e164 text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT profiles_full_name_not_empty_chk
    CHECK (full_name IS NULL OR pg_catalog.char_length(pg_catalog.btrim(full_name)) > 0),
  CONSTRAINT profiles_full_name_length_chk
    CHECK (full_name IS NULL OR pg_catalog.char_length(full_name) <= 120),
  CONSTRAINT profiles_phone_e164_format_chk
    CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{6,14}$')
);

CREATE UNIQUE INDEX profiles_phone_e164_uidx
  ON public.profiles (phone_e164)
  WHERE phone_e164 IS NOT NULL;

CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
-- Users may only edit display name; phone_e164 is synchronized from auth.users.
GRANT UPDATE (full_name) ON TABLE public.profiles TO authenticated;

CREATE POLICY profiles_select_own
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = (SELECT auth.uid()));

CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- ----------------------------------------------------------------------------
-- 4. Auth -> Profile Sync Triggers (SECURITY DEFINER in app_private)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_full_name text;
  v_full_name text;
  v_phone_e164 text;
BEGIN
  -- Treat raw_user_meta_data strictly as untrusted display input.
  -- Never derive roles or elevated permissions from user metadata.
  IF NEW.raw_user_meta_data IS NOT NULL
     AND pg_catalog.jsonb_typeof(NEW.raw_user_meta_data) = 'object' THEN
    v_raw_full_name := NEW.raw_user_meta_data ->> 'full_name';
    IF v_raw_full_name IS NOT NULL THEN
      v_raw_full_name := pg_catalog.btrim(v_raw_full_name);
      IF v_raw_full_name <> '' THEN
        v_full_name := pg_catalog.left(v_raw_full_name, 120);
      END IF;
    END IF;
  END IF;

  v_phone_e164 := app_private.normalize_e164_phone(NEW.phone);

  INSERT INTO public.profiles (id, full_name, phone_e164)
  VALUES (NEW.id, v_full_name, v_phone_e164)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION app_private.handle_new_user();

CREATE OR REPLACE FUNCTION app_private.handle_auth_user_phone_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles
  SET
    phone_e164 = app_private.normalize_e164_phone(NEW.phone),
    updated_at = pg_catalog.now()
  WHERE id = NEW.id;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.handle_auth_user_phone_sync() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_auth_user_phone_updated
  AFTER UPDATE OF phone ON auth.users
  FOR EACH ROW
  WHEN (OLD.phone IS DISTINCT FROM NEW.phone)
  EXECUTE FUNCTION app_private.handle_auth_user_phone_sync();

-- ----------------------------------------------------------------------------
-- 5. Properties (public.properties)
-- ----------------------------------------------------------------------------

CREATE TABLE public.properties (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  owner_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  name text NOT NULL,
  address_line text,
  locality text,
  city text,
  state text,
  postal_code text,
  country_code text NOT NULL DEFAULT 'IN',
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  currency_code text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT properties_name_not_empty_chk
    CHECK (pg_catalog.char_length(pg_catalog.btrim(name)) > 0 AND pg_catalog.char_length(name) <= 120),
  CONSTRAINT properties_address_line_not_empty_chk
    CHECK (address_line IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(address_line)) > 0 AND pg_catalog.char_length(address_line) <= 240)),
  CONSTRAINT properties_locality_not_empty_chk
    CHECK (locality IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(locality)) > 0 AND pg_catalog.char_length(locality) <= 120)),
  CONSTRAINT properties_city_not_empty_chk
    CHECK (city IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(city)) > 0 AND pg_catalog.char_length(city) <= 120)),
  CONSTRAINT properties_state_not_empty_chk
    CHECK (state IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(state)) > 0 AND pg_catalog.char_length(state) <= 120)),
  CONSTRAINT properties_postal_code_not_empty_chk
    CHECK (postal_code IS NULL OR (pg_catalog.char_length(pg_catalog.btrim(postal_code)) > 0 AND pg_catalog.char_length(postal_code) <= 20)),
  CONSTRAINT properties_country_code_iso2_chk
    CHECK (country_code ~ '^[A-Z]{2}$'),
  CONSTRAINT properties_timezone_not_empty_chk
    CHECK (pg_catalog.char_length(pg_catalog.btrim(timezone)) > 0 AND pg_catalog.char_length(timezone) <= 64),
  CONSTRAINT properties_currency_code_v1_inr_chk
    CHECK (currency_code = 'INR'),
  CONSTRAINT properties_status_valid_chk
    CHECK (status IN ('active', 'archived'))
);

CREATE INDEX properties_owner_user_id_idx
  ON public.properties (owner_user_id);

CREATE INDEX properties_owner_status_idx
  ON public.properties (owner_user_id, status);

CREATE TRIGGER set_properties_updated_at
  BEFORE UPDATE ON public.properties
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.properties FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.properties TO authenticated;
-- owner_user_id, id, and created_at are intentionally excluded from UPDATE grants.
GRANT UPDATE (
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
) ON TABLE public.properties TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Property Members (public.property_members — Wardens)
-- ----------------------------------------------------------------------------
-- Canonical owner is stored on public.properties.owner_user_id.
-- This table models property-scoped warden memberships only.

CREATE TABLE public.property_members (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  role text NOT NULL DEFAULT 'warden',
  status text NOT NULL DEFAULT 'active',
  invited_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT property_members_property_user_uq
    UNIQUE (property_id, user_id),
  CONSTRAINT property_members_role_valid_chk
    CHECK (role IN ('warden')),
  CONSTRAINT property_members_status_valid_chk
    CHECK (status IN ('invited', 'active', 'suspended', 'revoked'))
);

CREATE INDEX property_members_user_status_idx
  ON public.property_members (user_id, status, property_id);

CREATE INDEX property_members_property_status_idx
  ON public.property_members (property_id, status);

CREATE INDEX property_members_invited_by_idx
  ON public.property_members (invited_by);

CREATE TRIGGER set_property_members_updated_at
  BEFORE UPDATE ON public.property_members
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

-- Prevent an owner from also being inserted as a warden on their own property,
-- avoiding dual-role ambiguity.
CREATE OR REPLACE FUNCTION app_private.prevent_owner_self_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_owner_id uuid;
BEGIN
  SELECT p.owner_user_id
  INTO v_owner_id
  FROM public.properties AS p
  WHERE p.id = NEW.property_id;

  IF v_owner_id IS NOT NULL AND v_owner_id = NEW.user_id THEN
    RAISE EXCEPTION 'Property owner cannot be added as a property member on the same property'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.prevent_owner_self_membership() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER prevent_owner_self_membership_trg
  BEFORE INSERT OR UPDATE OF property_id, user_id ON public.property_members
  FOR EACH ROW
  EXECUTE FUNCTION app_private.prevent_owner_self_membership();

ALTER TABLE public.property_members ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.property_members FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.property_members TO authenticated;
-- Only status transitions are mutable by property owners; identity/property/role cannot be reassigned.
GRANT UPDATE (status) ON TABLE public.property_members TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Non-Recursive RLS Access Helper Functions (app_private)
-- ----------------------------------------------------------------------------
-- These functions break mutual RLS recursion between public.properties and
-- public.property_members while binding strictly to (SELECT auth.uid()).
-- Temporary Stage 02 baseline: owners manage inventory; active wardens read only.

CREATE OR REPLACE FUNCTION app_private.is_property_owner(p_property_id uuid)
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
  );
$$;

REVOKE ALL ON FUNCTION app_private.is_property_owner(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_property_owner(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.is_active_property_warden(p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.property_members AS pm
    WHERE pm.property_id = p_property_id
      AND pm.user_id = (SELECT auth.uid())
      AND pm.role = 'warden'
      AND pm.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION app_private.is_active_property_warden(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.is_active_property_warden(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.has_property_access(p_property_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (
    app_private.is_property_owner(p_property_id)
    OR app_private.is_active_property_warden(p_property_id)
  );
$$;

REVOKE ALL ON FUNCTION app_private.has_property_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.has_property_access(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 8. RLS Policies for properties & property_members
-- ----------------------------------------------------------------------------

CREATE POLICY properties_select_owner_or_active_warden
  ON public.properties
  FOR SELECT
  TO authenticated
  USING (
    owner_user_id = (SELECT auth.uid())
    OR app_private.is_active_property_warden(id)
  );

CREATE POLICY properties_insert_owner
  ON public.properties
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_user_id = (SELECT auth.uid()));

CREATE POLICY properties_update_owner
  ON public.properties
  FOR UPDATE
  TO authenticated
  USING (owner_user_id = (SELECT auth.uid()))
  WITH CHECK (owner_user_id = (SELECT auth.uid()));

CREATE POLICY property_members_select_owner_or_self
  ON public.property_members
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR app_private.is_property_owner(property_id)
  );

CREATE POLICY property_members_insert_owner
  ON public.property_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    app_private.is_property_owner(property_id)
    AND invited_by = (SELECT auth.uid())
    AND user_id <> (SELECT auth.uid())
    AND role = 'warden'
  );

CREATE POLICY property_members_update_owner
  ON public.property_members
  FOR UPDATE
  TO authenticated
  USING (app_private.is_property_owner(property_id))
  WITH CHECK (
    app_private.is_property_owner(property_id)
    AND role = 'warden'
  );

-- ----------------------------------------------------------------------------
-- 9. Buildings (public.buildings)
-- ----------------------------------------------------------------------------

CREATE TABLE public.buildings (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT buildings_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT buildings_name_not_empty_chk
    CHECK (pg_catalog.char_length(pg_catalog.btrim(name)) > 0 AND pg_catalog.char_length(name) <= 100)
);

CREATE UNIQUE INDEX buildings_property_lower_name_uidx
  ON public.buildings (property_id, pg_catalog.lower(pg_catalog.btrim(name)));

CREATE INDEX buildings_property_active_idx
  ON public.buildings (property_id, is_active);

CREATE INDEX buildings_created_by_idx
  ON public.buildings (created_by);

CREATE TRIGGER set_buildings_updated_at
  BEFORE UPDATE ON public.buildings
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.buildings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.buildings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.buildings TO authenticated;
GRANT UPDATE (name, is_active) ON TABLE public.buildings TO authenticated;

CREATE POLICY buildings_select_property_member
  ON public.buildings
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY buildings_insert_owner
  ON public.buildings
  FOR INSERT
  TO authenticated
  WITH CHECK (
    app_private.is_property_owner(property_id)
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY buildings_update_owner
  ON public.buildings
  FOR UPDATE
  TO authenticated
  USING (app_private.is_property_owner(property_id))
  WITH CHECK (app_private.is_property_owner(property_id));

-- ----------------------------------------------------------------------------
-- 10. Floors (public.floors)
-- ----------------------------------------------------------------------------

CREATE TABLE public.floors (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  building_id uuid NOT NULL,
  floor_label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT floors_building_property_fk
    FOREIGN KEY (building_id, property_id)
    REFERENCES public.buildings(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT floors_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT floors_label_not_empty_chk
    CHECK (pg_catalog.char_length(pg_catalog.btrim(floor_label)) > 0 AND pg_catalog.char_length(floor_label) <= 60)
);

CREATE UNIQUE INDEX floors_building_lower_label_uidx
  ON public.floors (building_id, pg_catalog.lower(pg_catalog.btrim(floor_label)));

CREATE INDEX floors_property_building_sort_idx
  ON public.floors (property_id, building_id, sort_order);

CREATE INDEX floors_building_active_idx
  ON public.floors (building_id, is_active);

CREATE INDEX floors_created_by_idx
  ON public.floors (created_by);

CREATE TRIGGER set_floors_updated_at
  BEFORE UPDATE ON public.floors
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.floors ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.floors FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.floors TO authenticated;
GRANT UPDATE (building_id, floor_label, sort_order, is_active) ON TABLE public.floors TO authenticated;

CREATE POLICY floors_select_property_member
  ON public.floors
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY floors_insert_owner
  ON public.floors
  FOR INSERT
  TO authenticated
  WITH CHECK (
    app_private.is_property_owner(property_id)
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY floors_update_owner
  ON public.floors
  FOR UPDATE
  TO authenticated
  USING (app_private.is_property_owner(property_id))
  WITH CHECK (app_private.is_property_owner(property_id));

-- ----------------------------------------------------------------------------
-- 11. Rooms (public.rooms)
-- ----------------------------------------------------------------------------

CREATE TABLE public.rooms (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  floor_id uuid NOT NULL,
  room_label text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT rooms_floor_property_fk
    FOREIGN KEY (floor_id, property_id)
    REFERENCES public.floors(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT rooms_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT rooms_label_not_empty_chk
    CHECK (pg_catalog.char_length(pg_catalog.btrim(room_label)) > 0 AND pg_catalog.char_length(room_label) <= 60)
);

CREATE UNIQUE INDEX rooms_floor_lower_label_uidx
  ON public.rooms (floor_id, pg_catalog.lower(pg_catalog.btrim(room_label)));

CREATE INDEX rooms_property_floor_active_idx
  ON public.rooms (property_id, floor_id, is_active);

CREATE INDEX rooms_created_by_idx
  ON public.rooms (created_by);

CREATE TRIGGER set_rooms_updated_at
  BEFORE UPDATE ON public.rooms
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.rooms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.rooms TO authenticated;
GRANT UPDATE (floor_id, room_label, is_active) ON TABLE public.rooms TO authenticated;

CREATE POLICY rooms_select_property_member
  ON public.rooms
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY rooms_insert_owner
  ON public.rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (
    app_private.is_property_owner(property_id)
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY rooms_update_owner
  ON public.rooms
  FOR UPDATE
  TO authenticated
  USING (app_private.is_property_owner(property_id))
  WITH CHECK (app_private.is_property_owner(property_id));

-- ----------------------------------------------------------------------------
-- 12. Beds (public.beds)
-- ----------------------------------------------------------------------------
-- Note: is_active represents inventory enablement only, NOT tenant occupancy.

CREATE TABLE public.beds (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  room_id uuid NOT NULL,
  bed_label text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT beds_room_property_fk
    FOREIGN KEY (room_id, property_id)
    REFERENCES public.rooms(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT beds_label_not_empty_chk
    CHECK (pg_catalog.char_length(pg_catalog.btrim(bed_label)) > 0 AND pg_catalog.char_length(bed_label) <= 60)
);

CREATE UNIQUE INDEX beds_room_lower_label_uidx
  ON public.beds (room_id, pg_catalog.lower(pg_catalog.btrim(bed_label)));

CREATE INDEX beds_property_room_active_idx
  ON public.beds (property_id, room_id, is_active);

CREATE INDEX beds_created_by_idx
  ON public.beds (created_by);

CREATE TRIGGER set_beds_updated_at
  BEFORE UPDATE ON public.beds
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.beds ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.beds FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.beds TO authenticated;
GRANT UPDATE (room_id, bed_label, is_active) ON TABLE public.beds TO authenticated;

CREATE POLICY beds_select_property_member
  ON public.beds
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY beds_insert_owner
  ON public.beds
  FOR INSERT
  TO authenticated
  WITH CHECK (
    app_private.is_property_owner(property_id)
    AND created_by = (SELECT auth.uid())
  );

CREATE POLICY beds_update_owner
  ON public.beds
  FOR UPDATE
  TO authenticated
  USING (app_private.is_property_owner(property_id))
  WITH CHECK (app_private.is_property_owner(property_id));
