-- ============================================================================
-- BinRo PG — Stage 03: Tenant & Occupancy Database Foundation
-- ============================================================================
-- Applies after: 20261129211500_stage_02a_1_update_and_correlation_fix.sql
--
-- Scope:
--   A. Composite uniqueness on public.beds (id, property_id) for stay FKs
--   B. Active property membership helper (app_private.has_active_property_access)
--   C. Tenant phone normalization helper (app_private.normalize_tenant_phone_e164)
--   D. Tenants directory (public.tenants) with Decision B3 (nullable, non-unique phones)
--   E. Tenant stays & occupancy lineage (public.tenant_stays) with Decision C1
--      (one active stay per bed AND one active stay per tenant via partial UIDXs)
--   F. Top-down locking & validation helper (app_private.lock_and_validate_stay_target)
--   G. Lifecycle & immutability triggers (check-in, checkout, closed immutability,
--      bed deactivation guard, tenant archival guard)
--   H. Atomic bed transfer RPC (public.transfer_tenant_bed) with explicit
--      postgres ownership, unforgeable current_user check, and secondary GUC guard
--   I. Least-privilege table/column grants and property-scoped RLS policies
--      preserving Decisions A1 & D1 (zero DELETE, owner-only inventory writes)
--
-- Deliberately excluded from Stage 03:
--   - Rent agreements, rent cycles, rent charges, payments, allocations,
--     security deposits, refunds, correction requests, and financial audit logs
--   - Aadhaar, PAN, KYC document storage, or tenant-facing login
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Inventory Prerequisite: Composite Unique Key on public.beds
-- ----------------------------------------------------------------------------
-- Allows public.tenant_stays to enforce same-property composite FK (bed_id, property_id).
-- Does not grant UPDATE on id or property_id, preserving FOR NO KEY UPDATE on room_id/is_active.

ALTER TABLE public.beds
  ADD CONSTRAINT beds_id_property_id_uq UNIQUE (id, property_id);

-- ----------------------------------------------------------------------------
-- 2. Private Helper: Active Property Access & Tenant Phone Normalizer
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.has_active_property_access(p_property_id uuid)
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
      AND p.status = 'active'
      AND (
        p.owner_user_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1
          FROM public.property_members AS pm
          WHERE pm.property_id = p.id
            AND pm.user_id = (SELECT auth.uid())
            AND pm.role = 'warden'
            AND pm.status = 'active'
        )
      )
  );
$$;

ALTER FUNCTION app_private.has_active_property_access(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.has_active_property_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.has_active_property_access(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION app_private.normalize_tenant_phone_e164(p_raw_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_trimmed text;
  v_cleaned text;
BEGIN
  IF p_raw_phone IS NULL THEN
    RETURN NULL;
  END IF;

  v_trimmed := pg_catalog.btrim(p_raw_phone);
  IF v_trimmed = '' THEN
    RETURN NULL;
  END IF;

  -- Allow only digits, optional leading '+', spaces, hyphens, and parentheses.
  IF v_trimmed !~ '^[+0-9\s()-]+$' THEN
    RAISE EXCEPTION 'Invalid phone number format: unexpected characters'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Reject malformed punctuation: leading/trailing '-', consecutive '--',
  -- '+' not strictly leading or immediately followed by separators, and
  -- empty/unbalanced/non-digit parentheses.
  IF v_trimmed ~ '^-'
     OR v_trimmed ~ '-$'
     OR v_trimmed ~ '--'
     OR pg_catalog.strpos(pg_catalog.substr(v_trimmed, 2), '+') > 0
     OR v_trimmed ~ '^\+[\s()-]'
     OR pg_catalog.regexp_replace(v_trimmed, '\([0-9]+\)', '', 'g') ~ '[()]' THEN
    RAISE EXCEPTION 'Invalid phone number format: malformed punctuation or plus prefix'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Strip validated display separators (spaces, hyphens, parentheses).
  v_cleaned := pg_catalog.regexp_replace(v_trimmed, '[\s()-]+', '', 'g');

  -- 10-digit Indian mobile number starting with 6-9 -> +91XXXXXXXXXX
  IF v_cleaned ~ '^[6-9][0-9]{9}$' THEN
    RETURN '+91' || v_cleaned;
  END IF;

  -- 11-digit zero-prefixed Indian mobile number -> +91XXXXXXXXXX
  IF v_cleaned ~ '^0[6-9][0-9]{9}$' THEN
    RETURN '+91' || pg_catalog.substr(v_cleaned, 2);
  END IF;

  -- Explicit '+'-prefixed international E.164 format only (no arbitrary unprefixed digits).
  IF v_cleaned ~ '^\+[1-9][0-9]{6,14}$' THEN
    RETURN v_cleaned;
  END IF;

  RAISE EXCEPTION 'Invalid phone number format: expected 10/11-digit Indian mobile or +E.164 international format'
    USING ERRCODE = 'check_violation';
END;
$$;

ALTER FUNCTION app_private.normalize_tenant_phone_e164(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.normalize_tenant_phone_e164(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.normalize_tenant_phone_e164(text) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Tenants Directory (public.tenants)
-- ----------------------------------------------------------------------------

CREATE TABLE public.tenants (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  phone_e164 text,
  alternate_phone_e164 text,
  emergency_contact_name text,
  emergency_contact_phone_e164 text,
  notes text,
  status text NOT NULL DEFAULT 'active',
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT tenants_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT tenants_full_name_not_empty_chk
    CHECK (pg_catalog.char_length(pg_catalog.btrim(full_name)) > 0 AND pg_catalog.char_length(full_name) <= 120),
  CONSTRAINT tenants_phone_e164_format_chk
    CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT tenants_alternate_phone_e164_format_chk
    CHECK (alternate_phone_e164 IS NULL OR alternate_phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT tenants_emergency_contact_name_not_empty_chk
    CHECK (
      emergency_contact_name IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(emergency_contact_name)) > 0
        AND pg_catalog.char_length(emergency_contact_name) <= 120
      )
    ),
  CONSTRAINT tenants_emergency_contact_phone_e164_format_chk
    CHECK (emergency_contact_phone_e164 IS NULL OR emergency_contact_phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  CONSTRAINT tenants_notes_not_empty_chk
    CHECK (
      notes IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(notes)) > 0
        AND pg_catalog.char_length(notes) <= 1000
      )
    ),
  CONSTRAINT tenants_status_valid_chk
    CHECK (status IN ('active', 'archived'))
);

-- Decision B3: phone_e164 is nullable and intentionally NON-UNIQUE within a property.
CREATE INDEX tenants_property_status_name_idx
  ON public.tenants (property_id, status, pg_catalog.lower(pg_catalog.btrim(full_name)));

CREATE INDEX tenants_property_phone_idx
  ON public.tenants (property_id, phone_e164)
  WHERE phone_e164 IS NOT NULL;

CREATE INDEX tenants_created_by_idx
  ON public.tenants (created_by);

CREATE OR REPLACE FUNCTION app_private.normalize_tenant_phones()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.full_name IS NOT NULL THEN
    NEW.full_name := pg_catalog.btrim(NEW.full_name);
  END IF;

  NEW.phone_e164 := app_private.normalize_tenant_phone_e164(NEW.phone_e164);
  NEW.alternate_phone_e164 := app_private.normalize_tenant_phone_e164(NEW.alternate_phone_e164);
  NEW.emergency_contact_phone_e164 := app_private.normalize_tenant_phone_e164(NEW.emergency_contact_phone_e164);

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.normalize_tenant_phones() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.normalize_tenant_phones() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER normalize_tenant_phones_trg
  BEFORE INSERT OR UPDATE OF full_name, phone_e164, alternate_phone_e164, emergency_contact_phone_e164
  ON public.tenants
  FOR EACH ROW
  EXECUTE FUNCTION app_private.normalize_tenant_phones();

CREATE TRIGGER set_tenants_updated_at
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tenants FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.tenants TO authenticated;
-- id, property_id, created_by, and created_at are immutable; zero DELETE privilege.
GRANT UPDATE (
  full_name,
  phone_e164,
  alternate_phone_e164,
  emergency_contact_name,
  emergency_contact_phone_e164,
  notes,
  status
) ON TABLE public.tenants TO authenticated;

CREATE POLICY tenants_select_member
  ON public.tenants
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY tenants_insert_member
  ON public.tenants
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND app_private.has_active_property_access(property_id)
  );

CREATE POLICY tenants_update_member
  ON public.tenants
  FOR UPDATE
  TO authenticated
  USING (app_private.has_active_property_access(property_id))
  WITH CHECK (app_private.has_active_property_access(property_id));

-- ----------------------------------------------------------------------------
-- 4. Tenant Stays & Occupancy Lineage (public.tenant_stays)
-- ----------------------------------------------------------------------------

CREATE TABLE public.tenant_stays (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  tenant_id uuid NOT NULL,
  bed_id uuid NOT NULL,
  previous_stay_id uuid,
  check_in_date date NOT NULL,
  check_out_date date,
  status text NOT NULL DEFAULT 'active',
  notes text,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  closed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),

  CONSTRAINT tenant_stays_id_property_id_uq
    UNIQUE (id, property_id),
  CONSTRAINT tenant_stays_id_tenant_property_uq
    UNIQUE (id, tenant_id, property_id),
  CONSTRAINT tenant_stays_id_check_out_date_uq
    UNIQUE (id, check_out_date),
  CONSTRAINT tenant_stays_tenant_property_fk
    FOREIGN KEY (tenant_id, property_id)
    REFERENCES public.tenants(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT tenant_stays_bed_property_fk
    FOREIGN KEY (bed_id, property_id)
    REFERENCES public.beds(id, property_id)
    ON DELETE RESTRICT,
  CONSTRAINT tenant_stays_previous_stay_fk
    FOREIGN KEY (previous_stay_id, tenant_id, property_id)
    REFERENCES public.tenant_stays(id, tenant_id, property_id)
    ON DELETE RESTRICT,
  -- Under MATCH SIMPLE, initial stays (previous_stay_id IS NULL) skip this check;
  -- transferred replacement stays (previous_stay_id IS NOT NULL) declaratively
  -- require replacement.check_in_date = previous_stay.check_out_date.
  CONSTRAINT tenant_stays_prev_stay_date_fk
    FOREIGN KEY (previous_stay_id, check_in_date)
    REFERENCES public.tenant_stays(id, check_out_date)
    ON DELETE RESTRICT,
  CONSTRAINT tenant_stays_status_valid_chk
    CHECK (status IN ('active', 'vacated', 'transferred')),
  CONSTRAINT tenant_stays_lifecycle_dates_chk
    CHECK (
      (
        status = 'active'
        AND check_out_date IS NULL
        AND closed_by IS NULL
      )
      OR (
        status IN ('vacated', 'transferred')
        AND check_out_date IS NOT NULL
        AND check_out_date >= check_in_date
        AND closed_by IS NOT NULL
      )
    ),
  CONSTRAINT tenant_stays_previous_not_self_chk
    CHECK (previous_stay_id IS NULL OR previous_stay_id <> id),
  CONSTRAINT tenant_stays_notes_not_empty_chk
    CHECK (
      notes IS NULL
      OR (
        pg_catalog.char_length(pg_catalog.btrim(notes)) > 0
        AND pg_catalog.char_length(notes) <= 1000
      )
    )
);

-- Decision C1: Exactly one active stay per bed AND one active stay per tenant.
CREATE UNIQUE INDEX tenant_stays_one_active_per_bed_uidx
  ON public.tenant_stays (bed_id)
  WHERE status = 'active';

CREATE UNIQUE INDEX tenant_stays_one_active_per_tenant_uidx
  ON public.tenant_stays (tenant_id)
  WHERE status = 'active';

-- Linear 1:1 transfer chain (a closed transferred stay cannot branch twice).
CREATE UNIQUE INDEX tenant_stays_previous_stay_uidx
  ON public.tenant_stays (previous_stay_id)
  WHERE previous_stay_id IS NOT NULL;

CREATE INDEX tenant_stays_property_status_checkin_idx
  ON public.tenant_stays (property_id, status, check_in_date DESC);

CREATE INDEX tenant_stays_tenant_checkin_idx
  ON public.tenant_stays (tenant_id, check_in_date DESC, created_at DESC);

CREATE INDEX tenant_stays_bed_status_idx
  ON public.tenant_stays (bed_id, status);

CREATE INDEX tenant_stays_created_by_idx
  ON public.tenant_stays (created_by);

CREATE INDEX tenant_stays_closed_by_idx
  ON public.tenant_stays (closed_by)
  WHERE closed_by IS NOT NULL;

CREATE TRIGGER set_tenant_stays_updated_at
  BEFORE UPDATE ON public.tenant_stays
  FOR EACH ROW
  EXECUTE FUNCTION app_private.set_updated_at();

ALTER TABLE public.tenant_stays ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tenant_stays FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.tenant_stays TO authenticated;
-- Structural columns (id, property_id, tenant_id, bed_id, previous_stay_id, check_in_date,
-- created_by, created_at) are permanently non-updatable; zero DELETE privilege.
GRANT UPDATE (
  check_out_date,
  status,
  notes,
  closed_by
) ON TABLE public.tenant_stays TO authenticated;

CREATE POLICY tenant_stays_select_member
  ON public.tenant_stays
  FOR SELECT
  TO authenticated
  USING (app_private.has_property_access(property_id));

CREATE POLICY tenant_stays_insert_member
  ON public.tenant_stays
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND app_private.has_active_property_access(property_id)
  );

CREATE POLICY tenant_stays_update_member
  ON public.tenant_stays
  FOR UPDATE
  TO authenticated
  USING (app_private.has_active_property_access(property_id))
  WITH CHECK (app_private.has_active_property_access(property_id));

-- ----------------------------------------------------------------------------
-- 5. Top-Down Locking & Validation Helper (SECURITY DEFINER, OWNER TO postgres)
-- ----------------------------------------------------------------------------
-- Allows active wardens to acquire top-down FOR SHARE locks across the inventory
-- hierarchy without granting wardens inventory UPDATE privileges or relaxing
-- owner-only inventory UPDATE RLS policies.

CREATE OR REPLACE FUNCTION app_private.lock_and_validate_stay_target(
  p_property_id uuid,
  p_bed_id uuid,
  p_tenant_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
  v_disc_bed_property_id uuid;
  v_disc_room_id uuid;
  v_disc_floor_id uuid;
  v_disc_building_id uuid;
  v_disc_tenant_property_id uuid;

  v_property_status text;
  v_building_property_id uuid;
  v_building_is_active boolean;
  v_floor_property_id uuid;
  v_floor_building_id uuid;
  v_floor_is_active boolean;
  v_room_property_id uuid;
  v_room_floor_id uuid;
  v_room_is_active boolean;
  v_bed_property_id uuid;
  v_bed_room_id uuid;
  v_bed_is_active boolean;
  v_tenant_property_id uuid;
  v_tenant_status text;
BEGIN
  v_actor_id := (SELECT auth.uid());
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_bed_id IS NULL OR p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Property, bed, and tenant identifiers are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Explicit property membership authorization before touching protected tables.
  IF NOT app_private.has_property_access(p_property_id) THEN
    RAISE EXCEPTION 'Property is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 1: Lock-free hierarchy discovery (no upward lock acquisition later).
  SELECT
    b.property_id,
    b.room_id,
    r.floor_id,
    f.building_id
  INTO
    v_disc_bed_property_id,
    v_disc_room_id,
    v_disc_floor_id,
    v_disc_building_id
  FROM public.beds AS b
  JOIN public.rooms AS r ON r.id = b.room_id
  JOIN public.floors AS f ON f.id = r.floor_id
  WHERE b.id = p_bed_id;

  -- Prevent cross-property UUID probing: disclose 23503 only if caller also has
  -- legitimate access to the bed's actual property; otherwise return generic 42501.
  IF NOT FOUND OR NOT app_private.has_property_access(v_disc_bed_property_id) THEN
    RAISE EXCEPTION 'Target bed is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_disc_bed_property_id <> p_property_id THEN
    RAISE EXCEPTION 'Target bed belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT t.property_id
  INTO v_disc_tenant_property_id
  FROM public.tenants AS t
  WHERE t.id = p_tenant_id;

  IF NOT FOUND OR NOT app_private.has_property_access(v_disc_tenant_property_id) THEN
    RAISE EXCEPTION 'Target tenant is not accessible in this property'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_disc_tenant_property_id <> p_property_id THEN
    RAISE EXCEPTION 'Target tenant belongs to a different property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Step 2: Acquire FOR SHARE locks strictly top-down (Tiers 1 -> 6).
  -- Never acquire FOR UPDATE here so implicit FK FOR KEY SHARE locks never block.

  -- Tier 1: public.properties
  SELECT p.status
  INTO v_property_status
  FROM public.properties AS p
  WHERE p.id = p_property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Property is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 2: public.buildings
  SELECT bld.property_id, bld.is_active
  INTO v_building_property_id, v_building_is_active
  FROM public.buildings AS bld
  WHERE bld.id = v_disc_building_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target building is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 3: public.floors
  SELECT fl.property_id, fl.building_id, fl.is_active
  INTO v_floor_property_id, v_floor_building_id, v_floor_is_active
  FROM public.floors AS fl
  WHERE fl.id = v_disc_floor_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target floor is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 4: public.rooms
  SELECT rm.property_id, rm.floor_id, rm.is_active
  INTO v_room_property_id, v_room_floor_id, v_room_is_active
  FROM public.rooms AS rm
  WHERE rm.id = v_disc_room_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target room is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 5: public.beds
  SELECT bd.property_id, bd.room_id, bd.is_active
  INTO v_bed_property_id, v_bed_room_id, v_bed_is_active
  FROM public.beds AS bd
  WHERE bd.id = p_bed_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target bed is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 6: public.tenants
  SELECT tn.property_id, tn.status
  INTO v_tenant_property_id, v_tenant_status
  FROM public.tenants AS tn
  WHERE tn.id = p_tenant_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target tenant is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Step 3: Revalidate hierarchy links under locks (abort rather than locking upward).
  IF v_bed_property_id <> p_property_id
     OR v_room_property_id <> p_property_id
     OR v_floor_property_id <> p_property_id
     OR v_building_property_id <> p_property_id
     OR v_tenant_property_id <> p_property_id
     OR v_bed_room_id IS DISTINCT FROM v_disc_room_id
     OR v_room_floor_id IS DISTINCT FROM v_disc_floor_id
     OR v_floor_building_id IS DISTINCT FROM v_disc_building_id THEN
    RAISE EXCEPTION 'Inventory hierarchy changed concurrently; retry operation'
      USING ERRCODE = 'serialization_failure';
  END IF;

  -- Validate all lifecycle / active states.
  IF v_property_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot create a stay in an archived property'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_building_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate bed in an inactive building'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_floor_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate bed on an inactive floor'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_room_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate bed in an inactive room'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_bed_is_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Cannot allocate an inactive bed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_tenant_status <> 'active' THEN
    RAISE EXCEPTION 'Cannot create a stay for an archived tenant'
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

ALTER FUNCTION app_private.lock_and_validate_stay_target(uuid, uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.lock_and_validate_stay_target(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
-- Granted only to authenticated so SECURITY INVOKER stay triggers can delegate FOR SHARE locking.
GRANT EXECUTE ON FUNCTION app_private.lock_and_validate_stay_target(uuid, uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. Lifecycle & Integrity Triggers on beds, tenants, and tenant_stays
-- ----------------------------------------------------------------------------

-- 6a. Prevent deactivating a bed while it has an active stay (Tier 5 -> lock-free Tier 7 read).
CREATE OR REPLACE FUNCTION app_private.guard_bed_deactivation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.tenant_stays AS ts
    WHERE ts.bed_id = OLD.id
      AND ts.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Cannot deactivate a bed that has an active stay'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_bed_deactivation() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_bed_deactivation() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_bed_deactivation_trg
  BEFORE UPDATE OF is_active ON public.beds
  FOR EACH ROW
  WHEN (OLD.is_active = true AND NEW.is_active = false)
  EXECUTE FUNCTION app_private.guard_bed_deactivation();

-- 6b. Prevent archiving a tenant while they have an active stay (Tier 6 -> lock-free Tier 7 read).
-- Reactivation (archived -> active) remains permitted without modifying historical stays.
CREATE OR REPLACE FUNCTION app_private.guard_tenant_archival()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.tenant_stays AS ts
    WHERE ts.tenant_id = OLD.id
      AND ts.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Cannot archive a tenant with an active stay'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_tenant_archival() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_tenant_archival() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_tenant_archival_trg
  BEFORE UPDATE OF status ON public.tenants
  FOR EACH ROW
  WHEN (OLD.status = 'active' AND NEW.status = 'archived')
  EXECUTE FUNCTION app_private.guard_tenant_archival();

-- 6c. Guard tenant_stays INSERT (check-in and transfer replacement).
-- Remains SECURITY INVOKER so current_user is 'authenticated' for direct
-- client inserts and 'postgres' only inside transfer_tenant_bed().
CREATE OR REPLACE FUNCTION app_private.guard_tenant_stay_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_prev_status text;
  v_prev_property_id uuid;
  v_prev_tenant_id uuid;
  v_prev_bed_id uuid;
  v_prev_check_out_date date;
BEGIN
  IF NEW.status <> 'active'
     OR NEW.check_out_date IS NOT NULL
     OR NEW.closed_by IS NOT NULL THEN
    RAISE EXCEPTION 'New stays must start as active with NULL check_out_date and closed_by'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.previous_stay_id IS NOT NULL THEN
    -- Primary unforgeable authorization check + secondary GUC integrity guard.
    IF current_user IS DISTINCT FROM 'postgres' THEN
      RAISE EXCEPTION 'Direct INSERT with previous_stay_id is not permitted; use transfer_tenant_bed()'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF COALESCE(pg_catalog.current_setting('app_private.transfer_in_progress', true), 'off') <> 'on' THEN
      RAISE EXCEPTION 'Transfer lineage requires active transfer_tenant_bed() execution context'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    SELECT ts.status, ts.property_id, ts.tenant_id, ts.bed_id, ts.check_out_date
    INTO v_prev_status, v_prev_property_id, v_prev_tenant_id, v_prev_bed_id, v_prev_check_out_date
    FROM public.tenant_stays AS ts
    WHERE ts.id = NEW.previous_stay_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced previous stay does not exist'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_prev_property_id <> NEW.property_id OR v_prev_tenant_id <> NEW.tenant_id THEN
      RAISE EXCEPTION 'Replacement stay must match previous stay property and tenant'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_prev_status <> 'transferred' THEN
      RAISE EXCEPTION 'Replacement stay must reference a transferred previous stay'
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_prev_bed_id = NEW.bed_id THEN
      RAISE EXCEPTION 'Replacement stay must target a different bed from the previous stay'
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_prev_check_out_date IS NULL OR NEW.check_in_date IS DISTINCT FROM v_prev_check_out_date THEN
      RAISE EXCEPTION 'Replacement stay check_in_date must equal previous stay check_out_date'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Acquire top-down FOR SHARE locks on Tiers 1..6 and verify active hierarchy + active tenant.
  PERFORM app_private.lock_and_validate_stay_target(NEW.property_id, NEW.bed_id, NEW.tenant_id);

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_tenant_stay_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_tenant_stay_insert() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_tenant_stay_insert_trg
  BEFORE INSERT ON public.tenant_stays
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_tenant_stay_insert();

-- 6d. Guard tenant_stays UPDATE (notes on active stay, checkout to vacated,
-- complete immutability once closed, and blocking direct transfer mutation).
-- Remains SECURITY INVOKER so current_user distinguishes direct DML vs transfer RPC.
CREATE OR REPLACE FUNCTION app_private.guard_tenant_stay_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid;
BEGIN
  -- Closed stays (vacated or transferred) are 100% immutable across all columns.
  IF OLD.status IN ('vacated', 'transferred') THEN
    RAISE EXCEPTION 'Closed stays are immutable and cannot be modified'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Structural identity and lineage columns are never updatable on any stay.
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.property_id IS DISTINCT FROM OLD.property_id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.bed_id IS DISTINCT FROM OLD.bed_id
     OR NEW.previous_stay_id IS DISTINCT FROM OLD.previous_stay_id
     OR NEW.check_in_date IS DISTINCT FROM OLD.check_in_date
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Stay identity, property, tenant, bed, lineage, and check_in_date are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Active stay notes edit (staying active).
  IF NEW.status = 'active' THEN
    IF NEW.check_out_date IS NOT NULL OR NEW.closed_by IS NOT NULL THEN
      RAISE EXCEPTION 'Active stays must keep check_out_date and closed_by NULL'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- Normal checkout: active -> vacated (allowed even if bed/room/floor/building is inactive,
  -- provided parent property remains active per RLS update policy).
  IF NEW.status = 'vacated' THEN
    IF NEW.check_out_date IS NULL OR NEW.check_out_date < OLD.check_in_date THEN
      RAISE EXCEPTION 'Checkout requires check_out_date >= check_in_date'
        USING ERRCODE = 'check_violation';
    END IF;

    v_actor_id := (SELECT auth.uid());
    IF NEW.closed_by IS NULL THEN
      IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required to close a stay'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
      NEW.closed_by := v_actor_id;
    ELSIF v_actor_id IS NOT NULL AND NEW.closed_by IS DISTINCT FROM v_actor_id THEN
      RAISE EXCEPTION 'closed_by must match the authenticated user closing the stay'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN NEW;
  END IF;

  -- Transfer close: active -> transferred (restricted to transfer_tenant_bed() execution context).
  IF NEW.status = 'transferred' THEN
    IF current_user IS DISTINCT FROM 'postgres' THEN
      RAISE EXCEPTION 'Direct UPDATE to status transferred is not permitted; use transfer_tenant_bed()'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF COALESCE(pg_catalog.current_setting('app_private.transfer_in_progress', true), 'off') <> 'on' THEN
      RAISE EXCEPTION 'Status transferred requires active transfer_tenant_bed() execution context'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF NEW.notes IS DISTINCT FROM OLD.notes THEN
      RAISE EXCEPTION 'Transfer cannot modify notes on the closed stay'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.check_out_date IS NULL OR NEW.check_out_date < OLD.check_in_date THEN
      RAISE EXCEPTION 'Transfer requires check_out_date >= check_in_date'
        USING ERRCODE = 'check_violation';
    END IF;

    IF NEW.closed_by IS NULL THEN
      RAISE EXCEPTION 'Transfer requires non-null closed_by'
        USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Unsupported stay status transition'
    USING ERRCODE = 'check_violation';
END;
$$;

ALTER FUNCTION app_private.guard_tenant_stay_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_tenant_stay_update() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_tenant_stay_update_trg
  BEFORE UPDATE ON public.tenant_stays
  FOR EACH ROW
  EXECUTE FUNCTION app_private.guard_tenant_stay_update();

-- ----------------------------------------------------------------------------
-- 7. Atomic Bed Transfer RPC (public.transfer_tenant_bed)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.transfer_tenant_bed(
  p_stay_id uuid,
  p_target_bed_id uuid,
  p_transfer_date date,
  p_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_disc_property_id uuid;
  v_disc_tenant_id uuid;
  v_disc_bed_id uuid;
  v_disc_status text;
  v_disc_check_in_date date;
  v_locked_stay public.tenant_stays%ROWTYPE;
  v_new_stay_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_stay_id IS NULL OR p_target_bed_id IS NULL OR p_transfer_date IS NULL THEN
    RAISE EXCEPTION 'stay_id, target_bed_id, and transfer_date are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock-free discovery of current stay before acquiring top-down locks.
  SELECT ts.property_id, ts.tenant_id, ts.bed_id, ts.status, ts.check_in_date
  INTO v_disc_property_id, v_disc_tenant_id, v_disc_bed_id, v_disc_status, v_disc_check_in_date
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id;

  IF NOT FOUND OR NOT app_private.has_property_access(v_disc_property_id) THEN
    RAISE EXCEPTION 'Stay is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_disc_status <> 'active' THEN
    RAISE EXCEPTION 'Only an active stay can be transferred'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_bed_id = v_disc_bed_id THEN
    RAISE EXCEPTION 'Target bed must be different from the current bed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_transfer_date < v_disc_check_in_date THEN
    RAISE EXCEPTION 'Transfer date cannot precede stay check-in date'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Tiers 1 -> 6: Lock target bed hierarchy + property + tenant FOR SHARE top-down.
  -- Note: current stay's old bed is intentionally NOT locked (allowing transfer-out
  -- even if the old bed's room/floor/building was deactivated).
  PERFORM app_private.lock_and_validate_stay_target(
    v_disc_property_id,
    p_target_bed_id,
    v_disc_tenant_id
  );

  -- Tier 7: Lock old stay FOR UPDATE and revalidate before mutating.
  SELECT ts.*
  INTO v_locked_stay
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stay is not accessible'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_locked_stay.property_id IS DISTINCT FROM v_disc_property_id
     OR v_locked_stay.tenant_id IS DISTINCT FROM v_disc_tenant_id THEN
    RAISE EXCEPTION 'Stay identity changed concurrently; retry transfer'
      USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_locked_stay.status <> 'active' THEN
    RAISE EXCEPTION 'Only an active stay can be transferred'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_target_bed_id = v_locked_stay.bed_id THEN
    RAISE EXCEPTION 'Target bed must be different from the current bed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF p_transfer_date < v_locked_stay.check_in_date THEN
    RAISE EXCEPTION 'Transfer date cannot precede stay check-in date'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Pre-UPDATE target occupancy check prevents simultaneous bed-swap lock waits.
  IF EXISTS (
    SELECT 1
    FROM public.tenant_stays AS occ
    WHERE occ.bed_id = p_target_bed_id
      AND occ.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Target bed already has an active stay'
      USING ERRCODE = 'unique_violation';
  END IF;

  -- Atomic close old stay + create linked active replacement stay.
  BEGIN
    PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'on', true);

    UPDATE public.tenant_stays
    SET
      status = 'transferred',
      check_out_date = p_transfer_date,
      closed_by = v_caller_id
    WHERE id = p_stay_id;

    INSERT INTO public.tenant_stays (
      property_id,
      tenant_id,
      bed_id,
      previous_stay_id,
      check_in_date,
      status,
      notes,
      created_by
    )
    VALUES (
      v_locked_stay.property_id,
      v_locked_stay.tenant_id,
      p_target_bed_id,
      p_stay_id,
      p_transfer_date,
      'active',
      p_notes,
      v_caller_id
    )
    RETURNING id INTO v_new_stay_id;

    PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'off', true);
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM pg_catalog.set_config('app_private.transfer_in_progress', 'off', true);
      RAISE;
  END;

  RETURN v_new_stay_id;
END;
$$;

ALTER FUNCTION public.transfer_tenant_bed(uuid, uuid, date, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transfer_tenant_bed(uuid, uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_tenant_bed(uuid, uuid, date, text) TO authenticated;
