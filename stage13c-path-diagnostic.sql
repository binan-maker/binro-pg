BEGIN;
-- ============================================================================
-- BinRo PG â€” Stage 13C: Dedicated Execution Roles & Agreement Security Boundary
-- ============================================================================
-- Applies after: 20261208160000_stage_13b_agreement_write_path_closure.sql
--
-- Purpose:
--   Close Stage 13B audit findings F-01, F-02, and F-03 via one additive,
--   atomic forward migration without altering historical migrations or RPC
--   signatures:
--     - F-01: Replace spoofable GUC authorization and the permissive
--             `current_user = 'postgres'` bypass with two dedicated
--             NOLOGIN NOINHERIT NOBYPASSRLS execution roles verified solely
--             via PostgreSQL `current_user`:
--               1. `binro_agreement_writer` â€” owns only the 7 approved
--                  agreement and term RPCs.
--               2. `binro_stay_close_sync` â€” owns only
--                  `app_private.sync_rent_agreement_on_stay_close()`.
--             Both trigger guards (`app_private.guard_rent_agreement_write()`
--             and `app_private.guard_rent_agreement_term_write()`) remain
--             SECURITY INVOKER owned by `postgres` and reject every other
--             execution identity, including `postgres` and unrelated
--             `postgres`-owned SECURITY DEFINER functions.
--     - F-02: Constrain `binro_stay_close_sync` strictly to UPDATEs whose
--             parent stay is closed (`vacated` or `transferred`) with non-null
--             `check_out_date`, allowing only:
--               * active -> ended (end_date = LEAST(COALESCE(OLD.end_date, check_out_date), check_out_date))
--               * draft  -> cancelled (end_date unchanged)
--             while keeping agreement_number, billing_cycle, start_date,
--             due_day, and notes immutable, preserving the sync actor in
--             `updated_by`, preserving `set_rent_agreements_updated_at`,
--             and granting only column-level UPDATE (status, end_date, updated_by).
--     - F-03: Scope `public.create_rent_agreement()` activation UPDATE by both
--             `id = v_agreement_id` and `property_id = p_property_id`.
--
-- Target-Database Compatibility & Transaction Note:
--   1. Transaction Semantics: Consistent with all Stage 01-13B migrations in
--      this repository, this file omits explicit top-level `BEGIN;` / `COMMIT;`
--      because Supabase CLI (v3.4.0) wraps each migration file in an atomic
--      transaction automatically. If executed manually via `psql`, invoke with
--      `psql -1` / `--single-transaction` so any failure rolls back temporary
--      schema `CREATE` privileges and temporary role memberships.
--   2. PostgreSQL 15 Role Ownership & Migration-Runner Assumptions:
--      * Runner identity: This migration modifies objects owned by `postgres`
--        (`public.properties`, `public.tenant_stays`, `public.rent_agreements`,
--        `public.rent_agreement_terms`, `app_private.*` helpers/triggers, and
--        `public.*` RPCs) and sets `OWNER TO postgres` on security helpers
--        and trigger guards. Therefore, `current_user` must execute as
--        `postgres` (or a superuser / member of `postgres`) holding either
--        `SUPERUSER` or `CREATEROLE`.
--      * PG 15 `CREATEROLE` membership: On `major_version = 15`, `CREATE ROLE`
--        by a non-superuser `CREATEROLE` actor (e.g., hosted Supabase
--        `postgres`) does not grant implicit creator membership. Section 2
--        grants temporary membership in `binro_agreement_writer` /
--        `binro_stay_close_sync` to `current_user` plus temporary schema
--        `CREATE` on `public` / `app_private` so Section 7 ownership transfers
--        succeed, and Section 9 revokes both. On PG 16+ where `ADMIN`
--        membership may exist implicitly, Sections 1, 9, and 10 explicitly clean
--        up and reject residual non-superuser membership (`NOINHERIT` does not
--        prevent `SET ROLE`). Superusers (`postgres` locally, `supabase_admin`)
--        retain cluster-wide superuser semantics, while direct `postgres` DML
--        or unrelated `postgres` `SECURITY DEFINER` functions without assuming
--        the dedicated execution role remain blocked by trigger `current_user`
--        checks.
--      * `auth` schema / `auth.uid()` privileges: In Supabase PG 15, `PUBLIC`
--        does not hold `USAGE` on schema `auth`, and non-superuser `postgres`
--        on hosted Supabase may lack ownership/`GRANT OPTION` on `auth`.
--        Section 3 wraps `auth.uid()` in `app_private.current_actor_id()`
--        (`OWNER TO postgres`, `STABLE SECURITY DEFINER`, `SET search_path = ''`)
--        granted only to the two execution roles, and additionally grants
--        `USAGE ON SCHEMA auth` when `current_user` is superuser or owns `auth`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Create Dedicated Execution Roles & Isolate Client Memberships
-- ----------------------------------------------------------------------------

DO $stage_13c_create_roles$
DECLARE
  v_can_create_role boolean;
  v_can_act_as_postgres boolean;
BEGIN
  SELECT
    (r.rolsuper OR r.rolcreaterole),
    (r.rolsuper OR pg_catalog.pg_has_role(current_user, 'postgres', 'MEMBER'))
  INTO v_can_create_role, v_can_act_as_postgres
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  IF NOT COALESCE(v_can_create_role, false)
     OR NOT COALESCE(v_can_act_as_postgres, false) THEN
    RAISE EXCEPTION 'Migration role "%" must be postgres (or superuser/member of postgres) with SUPERUSER or CREATEROLE for Stage 13C setup', current_user
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'binro_agreement_writer') THEN
    CREATE ROLE binro_agreement_writer
      NOLOGIN
      NOINHERIT
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS;
  ELSE
    ALTER ROLE binro_agreement_writer
      NOLOGIN
      NOINHERIT
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'binro_stay_close_sync') THEN
    CREATE ROLE binro_stay_close_sync
      NOLOGIN
      NOINHERIT
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS;
  ELSE
    ALTER ROLE binro_stay_close_sync
      NOLOGIN
      NOINHERIT
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS;
  END IF;
END
$stage_13c_create_roles$;



DO $stage_13c_isolate_memberships$
DECLARE
  v_edge RECORD;
  v_server_version integer :=
    current_setting('server_version_num')::integer;
BEGIN
  IF v_server_version >= 160000 THEN
    FOR v_edge IN
      SELECT DISTINCT
        r.rolname AS role_name,
        m.rolname AS member_name
      FROM pg_catalog.pg_auth_members AS am
      JOIN pg_catalog.pg_roles AS r ON r.oid = am.roleid
      JOIN pg_catalog.pg_roles AS m ON m.oid = am.member
      JOIN pg_catalog.pg_roles AS g ON g.oid = am.grantor
      WHERE (
        (
          r.rolname IN (
            'binro_agreement_writer',
            'binro_stay_close_sync'
          )
          AND (
            m.rolname IN (
              'anon',
              'authenticated',
              'authenticator',
              'service_role',
              'binro_agreement_writer',
              'binro_stay_close_sync'
            )
            OR NOT m.rolsuper
          )
        )
        OR m.rolname IN (
          'binro_agreement_writer',
          'binro_stay_close_sync'
        )
      )
      AND NOT (
        r.rolname IN (
          'binro_agreement_writer',
          'binro_stay_close_sync'
        )
        AND m.rolname = current_user
        AND g.rolsuper
        AND am.admin_option
        AND NOT am.set_option
        AND NOT am.inherit_option
      )
    LOOP
      EXECUTE pg_catalog.format(
        'REVOKE %I FROM %I',
        v_edge.role_name,
        v_edge.member_name
      );
    END LOOP;
  ELSE
    FOR v_edge IN
      SELECT DISTINCT
        r.rolname AS role_name,
        m.rolname AS member_name
      FROM pg_catalog.pg_auth_members AS am
      JOIN pg_catalog.pg_roles AS r ON r.oid = am.roleid
      JOIN pg_catalog.pg_roles AS m ON m.oid = am.member
      WHERE (
        (
          r.rolname IN (
            'binro_agreement_writer',
            'binro_stay_close_sync'
          )
          AND (
            m.rolname IN (
              'anon',
              'authenticated',
              'authenticator',
              'service_role',
              'binro_agreement_writer',
              'binro_stay_close_sync'
            )
            OR NOT m.rolsuper
          )
        )
        OR m.rolname IN (
          'binro_agreement_writer',
          'binro_stay_close_sync'
        )
      )
    LOOP
      EXECUTE pg_catalog.format(
        'REVOKE %I FROM %I',
        v_edge.role_name,
        v_edge.member_name
      );
    END LOOP;
  END IF;
END
$stage_13c_isolate_memberships$;



-- ----------------------------------------------------------------------------
-- 2. Establish Temporary Ownership-Transfer Prerequisites
-- ----------------------------------------------------------------------------

GRANT USAGE, CREATE ON SCHEMA public TO binro_agreement_writer;
GRANT USAGE, CREATE ON SCHEMA app_private TO binro_stay_close_sync;


DO $stage_13c_temp_membership$
DECLARE
  v_is_super boolean;
  v_exec_role text;
  v_server_version integer :=
    current_setting('server_version_num')::integer;
  v_has_admin_membership boolean;
BEGIN
  SELECT r.rolsuper
  INTO v_is_super
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  PERFORM pg_catalog.set_config(
    'app_private._stage13c_temp_writer_mem', 'off', true
  );
  PERFORM pg_catalog.set_config(
    'app_private._stage13c_temp_sync_mem', 'off', true
  );

  IF NOT COALESCE(v_is_super, false) THEN
    FOREACH v_exec_role IN ARRAY ARRAY[
      'binro_agreement_writer',
      'binro_stay_close_sync'
    ]
    LOOP
      IF v_server_version >= 160000 THEN
        EXECUTE $check$
          SELECT EXISTS (
            SELECT 1
            FROM pg_catalog.pg_auth_members AS am
            JOIN pg_catalog.pg_roles AS r
              ON r.oid = am.roleid
            JOIN pg_catalog.pg_roles AS m
              ON m.oid = am.member
            JOIN pg_catalog.pg_roles AS g
              ON g.oid = am.grantor
            WHERE r.rolname = $1
              AND m.rolname = $2
              AND g.rolsuper
              AND am.admin_option
              AND NOT am.set_option
              AND NOT am.inherit_option
          )
        $check$
        INTO v_has_admin_membership
        USING v_exec_role, current_user;

        IF NOT COALESCE(v_has_admin_membership, false) THEN
          RAISE EXCEPTION
            'Migration role "%" lacks the expected creator ADMIN membership for execution role "%"',
            current_user, v_exec_role;
        END IF;

        EXECUTE pg_catalog.format(
          'GRANT %I TO %I WITH SET TRUE, INHERIT FALSE',
          v_exec_role,
          current_user
        );
      ELSE
        EXECUTE pg_catalog.format(
          'GRANT %I TO %I',
          v_exec_role,
          current_user
        );
      END IF;

      IF v_exec_role = 'binro_agreement_writer' THEN
        PERFORM pg_catalog.set_config(
          'app_private._stage13c_temp_writer_mem', 'on', true
        );
      ELSE
        PERFORM pg_catalog.set_config(
          'app_private._stage13c_temp_sync_mem', 'on', true
        );
      END IF;
    END LOOP;
  END IF;
END
$stage_13c_temp_membership$;


-- ----------------------------------------------------------------------------
-- 3. Establish Permanent Minimal Schema & Narrow FOR SHARE Helpers (OWNER TO postgres)
-- ----------------------------------------------------------------------------
-- PostgreSQL requires UPDATE privilege to execute direct `SELECT ... FOR SHARE`
-- on a table. Rather than granting any UPDATE privilege or FOR UPDATE RLS
-- policy on `public.properties` or `public.tenant_stays` to execution roles,
-- these narrow VOLATILE SECURITY DEFINER helpers run as `postgres`, return only
-- minimum locking/validation columns, and lock rows strictly under caller order.

GRANT USAGE ON SCHEMA public, app_private TO binro_agreement_writer;
GRANT USAGE ON SCHEMA public, app_private TO binro_stay_close_sync;

-- Grant USAGE ON SCHEMA auth when the migration runner holds superuser or auth
-- schema ownership (local PG 15); on hosted Supabase where auth is owned by
-- supabase_admin without GRANT OPTION to postgres, app_private.current_actor_id()
-- (OWNER TO postgres) guarantees runtime auth.uid() resolution without error.
DO $stage_13c_grant_auth_usage$
DECLARE
  v_can_grant_auth boolean;
BEGIN
  SELECT
    COALESCE(r.rolsuper, false)
    OR pg_catalog.pg_has_role(current_user, n.nspowner, 'MEMBER')
  INTO v_can_grant_auth
  FROM pg_catalog.pg_namespace AS n
  CROSS JOIN pg_catalog.pg_roles AS r
  WHERE n.nspname = 'auth'
    AND r.rolname = current_user;

  IF COALESCE(v_can_grant_auth, false) THEN
    GRANT USAGE ON SCHEMA auth TO binro_agreement_writer, binro_stay_close_sync;
  END IF;
END
$stage_13c_grant_auth_usage$;

CREATE OR REPLACE FUNCTION app_private.current_actor_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid();
$$;

ALTER FUNCTION app_private.current_actor_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.current_actor_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.current_actor_id() TO binro_agreement_writer, binro_stay_close_sync;

GRANT EXECUTE ON FUNCTION app_private.is_active_property_owner(uuid) TO binro_agreement_writer;

CREATE OR REPLACE FUNCTION app_private.lock_property_for_share_for_agreement(
  p_property_id uuid
)
RETURNS TABLE (
  owner_user_id uuid,
  status text
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
BEGIN
  v_caller_id := (SELECT auth.uid());
  IF v_caller_id IS NULL OR p_property_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT p.owner_user_id, p.status
  FROM public.properties AS p
  WHERE p.id = p_property_id
    AND p.owner_user_id = v_caller_id
  FOR SHARE;
END;
$$;

ALTER FUNCTION app_private.lock_property_for_share_for_agreement(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.lock_property_for_share_for_agreement(uuid)
  FROM PUBLIC, anon, authenticated, binro_stay_close_sync;
GRANT EXECUTE ON FUNCTION app_private.lock_property_for_share_for_agreement(uuid)
  TO binro_agreement_writer;

CREATE OR REPLACE FUNCTION app_private.lock_stay_for_share_for_agreement(
  p_stay_id uuid
)
RETURNS TABLE (
  property_id uuid,
  tenant_id uuid,
  check_in_date date,
  check_out_date date,
  status text,
  closed_by uuid
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_stay_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ts.property_id,
    ts.tenant_id,
    ts.check_in_date,
    ts.check_out_date,
    ts.status,
    ts.closed_by
  FROM public.tenant_stays AS ts
  WHERE ts.id = p_stay_id
  FOR SHARE;
END;
$$;

ALTER FUNCTION app_private.lock_stay_for_share_for_agreement(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.lock_stay_for_share_for_agreement(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.lock_stay_for_share_for_agreement(uuid)
  TO binro_agreement_writer, binro_stay_close_sync;

-- ----------------------------------------------------------------------------
-- 4. Establish Minimal Table & Column Privileges (Zero BYPASSRLS)
-- ----------------------------------------------------------------------------

REVOKE ALL ON TABLE
  public.properties,
  public.tenant_stays,
  public.rent_agreements,
  public.rent_agreement_terms
FROM binro_agreement_writer, binro_stay_close_sync;

-- binro_agreement_writer: read active properties & stays; create/update agreements & terms (zero DELETE)
GRANT SELECT ON TABLE public.properties TO binro_agreement_writer;
GRANT SELECT ON TABLE public.tenant_stays TO binro_agreement_writer;
GRANT SELECT, INSERT ON TABLE public.rent_agreements TO binro_agreement_writer;
GRANT UPDATE (
  agreement_number,
  billing_cycle,
  start_date,
  end_date,
  due_day,
  status,
  notes,
  updated_by
) ON TABLE public.rent_agreements TO binro_agreement_writer;

GRANT SELECT, INSERT ON TABLE public.rent_agreement_terms TO binro_agreement_writer;
GRANT UPDATE (
  effective_from,
  rent_amount_paise,
  notes
) ON TABLE public.rent_agreement_terms TO binro_agreement_writer;

-- binro_stay_close_sync: read stays/terms/agreements for sync & trigger validation;
-- column-scoped UPDATE (status, end_date, updated_by) ONLY on rent_agreements (zero INSERT/DELETE)
GRANT SELECT ON TABLE public.tenant_stays TO binro_stay_close_sync;
GRANT SELECT ON TABLE public.rent_agreement_terms TO binro_stay_close_sync;
GRANT SELECT ON TABLE public.rent_agreements TO binro_stay_close_sync;
GRANT UPDATE (
  status,
  end_date,
  updated_by
) ON TABLE public.rent_agreements TO binro_stay_close_sync;

-- Preserve SELECT-only for authenticated and zero access for anon
REVOKE ALL ON TABLE public.rent_agreements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.rent_agreements TO authenticated;

REVOKE ALL ON TABLE public.rent_agreement_terms FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.rent_agreement_terms TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Create Role-Specific RLS Policies (No BYPASSRLS)
-- ----------------------------------------------------------------------------

-- public.properties
DROP POLICY IF EXISTS properties_select_agreement_writer ON public.properties;
CREATE POLICY properties_select_agreement_writer
  ON public.properties
  FOR SELECT
  TO binro_agreement_writer
  USING (owner_user_id = (SELECT app_private.current_actor_id()));

-- public.tenant_stays
DROP POLICY IF EXISTS tenant_stays_select_agreement_writer ON public.tenant_stays;
CREATE POLICY tenant_stays_select_agreement_writer
  ON public.tenant_stays
  FOR SELECT
  TO binro_agreement_writer
  USING (app_private.is_active_property_owner(property_id));

DROP POLICY IF EXISTS tenant_stays_select_stay_close_sync ON public.tenant_stays;
CREATE POLICY tenant_stays_select_stay_close_sync
  ON public.tenant_stays
  FOR SELECT
  TO binro_stay_close_sync
  USING (true);

-- public.rent_agreements
DROP POLICY IF EXISTS rent_agreements_select_agreement_writer ON public.rent_agreements;
CREATE POLICY rent_agreements_select_agreement_writer
  ON public.rent_agreements
  FOR SELECT
  TO binro_agreement_writer
  USING (app_private.is_active_property_owner(property_id));

DROP POLICY IF EXISTS rent_agreements_insert_agreement_writer ON public.rent_agreements;
CREATE POLICY rent_agreements_insert_agreement_writer
  ON public.rent_agreements
  FOR INSERT
  TO binro_agreement_writer
  WITH CHECK (
    created_by = (SELECT app_private.current_actor_id())
    AND updated_by = (SELECT app_private.current_actor_id())
    AND app_private.is_active_property_owner(property_id)
  );

DROP POLICY IF EXISTS rent_agreements_update_agreement_writer ON public.rent_agreements;
CREATE POLICY rent_agreements_update_agreement_writer
  ON public.rent_agreements
  FOR UPDATE
  TO binro_agreement_writer
  USING (app_private.is_active_property_owner(property_id))
  WITH CHECK (
    updated_by = (SELECT app_private.current_actor_id())
    AND app_private.is_active_property_owner(property_id)
  );

DROP POLICY IF EXISTS rent_agreements_select_stay_close_sync ON public.rent_agreements;
CREATE POLICY rent_agreements_select_stay_close_sync
  ON public.rent_agreements
  FOR SELECT
  TO binro_stay_close_sync
  USING (true);

DROP POLICY IF EXISTS rent_agreements_update_stay_close_sync ON public.rent_agreements;
CREATE POLICY rent_agreements_update_stay_close_sync
  ON public.rent_agreements
  FOR UPDATE
  TO binro_stay_close_sync
  USING (status IN ('active', 'draft'))
  WITH CHECK (
    status IN ('ended', 'cancelled')
    AND EXISTS (
      SELECT 1
      FROM public.tenant_stays AS ts
      WHERE ts.id = stay_id
        AND ts.status IN ('vacated', 'transferred')
        AND ts.check_out_date IS NOT NULL
        AND (
          COALESCE(ts.closed_by, (SELECT app_private.current_actor_id())) IS NULL
          OR updated_by = COALESCE(ts.closed_by, (SELECT app_private.current_actor_id()))
        )
    )
  );

-- public.rent_agreement_terms
DROP POLICY IF EXISTS rent_agreement_terms_select_agreement_writer ON public.rent_agreement_terms;
CREATE POLICY rent_agreement_terms_select_agreement_writer
  ON public.rent_agreement_terms
  FOR SELECT
  TO binro_agreement_writer
  USING (app_private.is_active_property_owner(property_id));

DROP POLICY IF EXISTS rent_agreement_terms_insert_agreement_writer ON public.rent_agreement_terms;
CREATE POLICY rent_agreement_terms_insert_agreement_writer
  ON public.rent_agreement_terms
  FOR INSERT
  TO binro_agreement_writer
  WITH CHECK (
    created_by = (SELECT app_private.current_actor_id())
    AND app_private.is_active_property_owner(property_id)
  );

DROP POLICY IF EXISTS rent_agreement_terms_update_agreement_writer ON public.rent_agreement_terms;
CREATE POLICY rent_agreement_terms_update_agreement_writer
  ON public.rent_agreement_terms
  FOR UPDATE
  TO binro_agreement_writer
  USING (app_private.is_active_property_owner(property_id))
  WITH CHECK (app_private.is_active_property_owner(property_id));

DROP POLICY IF EXISTS rent_agreement_terms_select_stay_close_sync ON public.rent_agreement_terms;
CREATE POLICY rent_agreement_terms_select_stay_close_sync
  ON public.rent_agreement_terms
  FOR SELECT
  TO binro_stay_close_sync
  USING (true);

-- ----------------------------------------------------------------------------
-- 6. Replace Stay-Close Sync & 7 RPCs (Remove Obsolete GUCs + Fix F-03)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.sync_rent_agreement_on_stay_close()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invalid_start_exists boolean;
  v_actor_id uuid;
BEGIN
  IF NEW.check_out_date IS NULL THEN
    RAISE EXCEPTION 'Closed stay requires non-null check_out_date'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.rent_agreements AS ra
    WHERE ra.stay_id = NEW.id
      AND ra.status IN ('draft', 'active')
      AND ra.start_date > NEW.check_out_date
  )
  INTO v_invalid_start_exists;

  IF v_invalid_start_exists THEN
    RAISE EXCEPTION 'Cannot close or transfer stay before an attached rent agreement start_date'
      USING ERRCODE = 'check_violation';
  END IF;

  v_actor_id := COALESCE(NEW.closed_by, (SELECT app_private.current_actor_id()));

  UPDATE public.rent_agreements
  SET
    status = 'ended',
    end_date = LEAST(COALESCE(end_date, NEW.check_out_date), NEW.check_out_date),
    updated_by = COALESCE(v_actor_id, updated_by)
  WHERE stay_id = NEW.id
    AND status = 'active';

  UPDATE public.rent_agreements
  SET
    status = 'cancelled',
    updated_by = COALESCE(v_actor_id, updated_by)
  WHERE stay_id = NEW.id
    AND status = 'draft';

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.sync_rent_agreement_on_stay_close() FROM PUBLIC, anon, authenticated;

-- 6a. Create Rent Agreement (F-03 scoped activation UPDATE + GUC removed)
CREATE OR REPLACE FUNCTION public.create_rent_agreement(
  p_property_id uuid,
  p_stay_id uuid,
  p_billing_cycle text,
  p_start_date date,
  p_rent_amount_paise bigint,
  p_due_day integer DEFAULT 1,
  p_end_date date DEFAULT NULL,
  p_agreement_number text DEFAULT NULL,
  p_activate boolean DEFAULT true,
  p_notes text DEFAULT NULL,
  p_term_notes text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_property_id uuid;
  v_tenant_id uuid;
  v_stay_status text;
  v_agreement_id uuid;
  v_target_status text;
BEGIN
  v_caller_id := (SELECT app_private.current_actor_id());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_stay_id IS NULL THEN
    RAISE EXCEPTION 'property_id and stay_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Lock-free anti-probing authorization check before acquiring row locks.
  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may create rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 8 -> Tier 9:
  -- Acquire FOR SHARE on public.properties via postgres-owned helper and re-verify active ownership.
  SELECT lp.owner_user_id, lp.status
  INTO v_prop_owner_id, v_prop_status
  FROM app_private.lock_property_for_share_for_agreement(p_property_id) AS lp;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may create rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 7: Lock target stay FOR SHARE via postgres-owned helper before inserting agreement/term rows.
  SELECT ls.property_id, ls.tenant_id, ls.status
  INTO v_stay_property_id, v_tenant_id, v_stay_status
  FROM app_private.lock_stay_for_share_for_agreement(p_stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM p_property_id THEN
    RAISE EXCEPTION 'Target tenant stay does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  INSERT INTO public.rent_agreements (
    property_id,
    tenant_id,
    stay_id,
    agreement_number,
    billing_cycle,
    start_date,
    end_date,
    due_day,
    status,
    notes,
    created_by,
    updated_by
  )
  VALUES (
    p_property_id,
    v_tenant_id,
    p_stay_id,
    p_agreement_number,
    p_billing_cycle,
    p_start_date,
    p_end_date,
    p_due_day,
    'draft',
    p_notes,
    v_caller_id,
    v_caller_id
  )
  RETURNING id INTO v_agreement_id;

  INSERT INTO public.rent_agreement_terms (
    property_id,
    agreement_id,
    effective_from,
    rent_amount_paise,
    notes,
    created_by
  )
  VALUES (
    p_property_id,
    v_agreement_id,
    p_start_date,
    p_rent_amount_paise,
    p_term_notes,
    v_caller_id
  );

  IF p_activate THEN
    v_target_status := CASE
      WHEN v_stay_status IN ('vacated', 'transferred') THEN 'ended'
      ELSE 'active'
    END;

    -- F-03: Scope activation UPDATE by both id and property_id.
    UPDATE public.rent_agreements
    SET
      status = v_target_status,
      updated_by = v_caller_id
    WHERE id = v_agreement_id
      AND property_id = p_property_id;
  END IF;

  RETURN v_agreement_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text) TO authenticated;

-- 6b. Activate Draft Rent Agreement
CREATE OR REPLACE FUNCTION public.activate_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_stay_property_id uuid;
  v_stay_status text;
  v_agreement public.rent_agreements%ROWTYPE;
  v_updated public.rent_agreements%ROWTYPE;
BEGIN
  v_caller_id := (SELECT app_private.current_actor_id());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_agreement_id IS NULL THEN
    RAISE EXCEPTION 'property_id and agreement_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1 -> Tier 7 -> Tier 8:
  SELECT lp.owner_user_id, lp.status
  INTO v_prop_owner_id, v_prop_status
  FROM app_private.lock_property_for_share_for_agreement(p_property_id) AS lp;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE before locking rent_agreements.
  SELECT ls.property_id, ls.status
  INTO v_stay_property_id, v_stay_status
  FROM app_private.lock_stay_for_share_for_agreement(v_stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM p_property_id THEN
    RETURN;
  END IF;

  -- Tier 8: Lock target rent agreement FOR UPDATE under fresh READ COMMITTED state.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'draft' THEN
    RETURN;
  END IF;

  IF v_stay_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Active rent agreements require an active tenant stay'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.rent_agreements AS ra
  SET
    status = 'active',
    updated_by = v_caller_id
  WHERE ra.id = v_agreement.id
    AND ra.property_id = p_property_id
    AND ra.status = 'draft'
  RETURNING ra.*
  INTO v_updated;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_rent_agreement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_rent_agreement(uuid, uuid) TO authenticated;

-- 6c. Draft Agreement Header Editing
CREATE OR REPLACE FUNCTION public.update_draft_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid,
  p_billing_cycle text DEFAULT NULL,
  p_start_date date DEFAULT NULL,
  p_end_date date DEFAULT NULL,
  p_clear_end_date boolean DEFAULT false,
  p_due_day integer DEFAULT NULL,
  p_agreement_number text DEFAULT NULL,
  p_clear_agreement_number boolean DEFAULT false,
  p_notes text DEFAULT NULL,
  p_clear_notes boolean DEFAULT false
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_stay_property_id uuid;
  v_agreement public.rent_agreements%ROWTYPE;
  v_updated public.rent_agreements%ROWTYPE;
BEGIN
  v_caller_id := (SELECT app_private.current_actor_id());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_agreement_id IS NULL THEN
    RAISE EXCEPTION 'property_id and agreement_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE via postgres-owned helper and re-verify active owner.
  SELECT lp.owner_user_id, lp.status
  INTO v_prop_owner_id, v_prop_status
  FROM app_private.lock_property_for_share_for_agreement(p_property_id) AS lp;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE via postgres-owned helper.
  SELECT ls.property_id
  INTO v_stay_property_id
  FROM app_private.lock_stay_for_share_for_agreement(v_stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM p_property_id THEN
    RETURN;
  END IF;

  -- Tier 8: Lock target agreement FOR UPDATE.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'draft' THEN
    RETURN;
  END IF;

  UPDATE public.rent_agreements AS ra
  SET
    billing_cycle = COALESCE(p_billing_cycle, ra.billing_cycle),
    start_date = COALESCE(p_start_date, ra.start_date),
    end_date = CASE
      WHEN p_end_date IS NOT NULL THEN p_end_date
      WHEN COALESCE(p_clear_end_date, false) THEN NULL
      ELSE ra.end_date
    END,
    due_day = COALESCE(p_due_day, ra.due_day),
    agreement_number = CASE
      WHEN p_agreement_number IS NOT NULL THEN p_agreement_number
      WHEN COALESCE(p_clear_agreement_number, false) THEN NULL
      ELSE ra.agreement_number
    END,
    notes = CASE
      WHEN p_notes IS NOT NULL THEN p_notes
      WHEN COALESCE(p_clear_notes, false) THEN NULL
      ELSE ra.notes
    END,
    updated_by = v_caller_id
  WHERE ra.id = v_agreement.id
    AND ra.property_id = p_property_id
    AND ra.status = 'draft'
  RETURNING ra.*
  INTO v_updated;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.update_draft_rent_agreement(uuid, uuid, text, date, date, boolean, integer, text, boolean, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_draft_rent_agreement(uuid, uuid, text, date, date, boolean, integer, text, boolean, text, boolean) TO authenticated;

-- 6d. Draft Agreement Cancellation
CREATE OR REPLACE FUNCTION public.cancel_draft_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_stay_property_id uuid;
  v_agreement public.rent_agreements%ROWTYPE;
  v_updated public.rent_agreements%ROWTYPE;
BEGIN
  v_caller_id := (SELECT app_private.current_actor_id());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_agreement_id IS NULL THEN
    RAISE EXCEPTION 'property_id and agreement_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE via postgres-owned helper and re-verify active owner.
  SELECT lp.owner_user_id, lp.status
  INTO v_prop_owner_id, v_prop_status
  FROM app_private.lock_property_for_share_for_agreement(p_property_id) AS lp;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE via postgres-owned helper.
  SELECT ls.property_id
  INTO v_stay_property_id
  FROM app_private.lock_stay_for_share_for_agreement(v_stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM p_property_id THEN
    RETURN;
  END IF;

  -- Tier 8: Lock target agreement FOR UPDATE.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'draft' THEN
    RETURN;
  END IF;

  UPDATE public.rent_agreements AS ra
  SET
    status = 'cancelled',
    updated_by = v_caller_id
  WHERE ra.id = v_agreement.id
    AND ra.property_id = p_property_id
    AND ra.status = 'draft'
  RETURNING ra.*
  INTO v_updated;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_draft_rent_agreement(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_draft_rent_agreement(uuid, uuid) TO authenticated;

-- 6e. Active Agreement Ending
CREATE OR REPLACE FUNCTION public.end_rent_agreement(
  p_property_id uuid,
  p_agreement_id uuid,
  p_end_date date
)
RETURNS SETOF public.rent_agreements
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_stay_property_id uuid;
  v_agreement public.rent_agreements%ROWTYPE;
  v_updated public.rent_agreements%ROWTYPE;
BEGIN
  v_caller_id := (SELECT app_private.current_actor_id());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_agreement_id IS NULL THEN
    RAISE EXCEPTION 'property_id and agreement_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE via postgres-owned helper and re-verify active owner.
  SELECT lp.owner_user_id, lp.status
  INTO v_prop_owner_id, v_prop_status
  FROM app_private.lock_property_for_share_for_agreement(p_property_id) AS lp;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE via postgres-owned helper.
  SELECT ls.property_id
  INTO v_stay_property_id
  FROM app_private.lock_stay_for_share_for_agreement(v_stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM p_property_id THEN
    RETURN;
  END IF;

  -- Tier 8: Lock target agreement FOR UPDATE.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_agreement.stay_id IS DISTINCT FROM v_stay_id
     OR v_agreement.status IS DISTINCT FROM 'active' THEN
    RETURN;
  END IF;

  IF p_end_date IS NULL THEN
    RAISE EXCEPTION 'Ending active agreement requires non-null end_date'
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE public.rent_agreements AS ra
  SET
    status = 'ended',
    end_date = p_end_date,
    updated_by = v_caller_id
  WHERE ra.id = v_agreement.id
    AND ra.property_id = p_property_id
    AND ra.status = 'active'
  RETURNING ra.*
  INTO v_updated;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.end_rent_agreement(uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.end_rent_agreement(uuid, uuid, date) TO authenticated;

-- 6f. Versioned Rent Term Insertion
CREATE OR REPLACE FUNCTION public.add_rent_agreement_term(
  p_property_id uuid,
  p_agreement_id uuid,
  p_effective_from date,
  p_rent_amount_paise bigint,
  p_notes text DEFAULT NULL
)
RETURNS SETOF public.rent_agreement_terms
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_stay_property_id uuid;
  v_agreement public.rent_agreements%ROWTYPE;
  v_inserted public.rent_agreement_terms%ROWTYPE;
BEGIN
  v_caller_id := (SELECT app_private.current_actor_id());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL
     OR p_agreement_id IS NULL
     OR p_effective_from IS NULL
     OR p_rent_amount_paise IS NULL THEN
    RAISE EXCEPTION 'property_id, agreement_id, effective_from, and rent_amount_paise are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE via postgres-owned helper and re-verify active owner.
  SELECT lp.owner_user_id, lp.status
  INTO v_prop_owner_id, v_prop_status
  FROM app_private.lock_property_for_share_for_agreement(p_property_id) AS lp;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target rent agreement does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE via postgres-owned helper.
  SELECT ls.property_id
  INTO v_stay_property_id
  FROM app_private.lock_stay_for_share_for_agreement(v_stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM p_property_id THEN
    RAISE EXCEPTION 'Target tenant stay does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- Tier 8: Lock parent rent agreement FOR SHARE before Tier 9 term insert.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_agreement.stay_id IS DISTINCT FROM v_stay_id THEN
    RAISE EXCEPTION 'Target rent agreement does not belong to this property'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  INSERT INTO public.rent_agreement_terms (
    property_id,
    agreement_id,
    effective_from,
    rent_amount_paise,
    notes,
    created_by
  )
  VALUES (
    p_property_id,
    v_agreement.id,
    p_effective_from,
    p_rent_amount_paise,
    p_notes,
    v_caller_id
  )
  RETURNING *
  INTO v_inserted;

  IF FOUND THEN
    RETURN NEXT v_inserted;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.add_rent_agreement_term(uuid, uuid, date, bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_rent_agreement_term(uuid, uuid, date, bigint, text) TO authenticated;

-- 6g. Draft Rent Term Editing
CREATE OR REPLACE FUNCTION public.update_draft_rent_agreement_term(
  p_property_id uuid,
  p_agreement_id uuid,
  p_term_id uuid,
  p_effective_from date DEFAULT NULL,
  p_rent_amount_paise bigint DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_clear_notes boolean DEFAULT false
)
RETURNS SETOF public.rent_agreement_terms
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid;
  v_prop_owner_id uuid;
  v_prop_status text;
  v_stay_id uuid;
  v_stay_property_id uuid;
  v_agreement public.rent_agreements%ROWTYPE;
  v_term public.rent_agreement_terms%ROWTYPE;
  v_updated public.rent_agreement_terms%ROWTYPE;
BEGIN
  v_caller_id := (SELECT app_private.current_actor_id());
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_property_id IS NULL OR p_agreement_id IS NULL OR p_term_id IS NULL THEN
    RAISE EXCEPTION 'property_id, agreement_id, and term_id are required'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NOT app_private.is_active_property_owner(p_property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 1: Lock property FOR SHARE via postgres-owned helper and re-verify active owner.
  SELECT lp.owner_user_id, lp.status
  INTO v_prop_owner_id, v_prop_status
  FROM app_private.lock_property_for_share_for_agreement(p_property_id) AS lp;

  IF NOT FOUND
     OR v_prop_owner_id IS DISTINCT FROM v_caller_id
     OR v_prop_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT ra.stay_id
  INTO v_stay_id
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Tier 7: Lock linked tenant stay FOR SHARE via postgres-owned helper.
  SELECT ls.property_id
  INTO v_stay_property_id
  FROM app_private.lock_stay_for_share_for_agreement(v_stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM p_property_id THEN
    RETURN;
  END IF;

  -- Tier 8: Lock parent rent agreement FOR SHARE before locking Tier 9 term.
  SELECT ra.*
  INTO v_agreement
  FROM public.rent_agreements AS ra
  WHERE ra.id = p_agreement_id
    AND ra.property_id = p_property_id
  FOR SHARE;

  IF NOT FOUND OR v_agreement.stay_id IS DISTINCT FROM v_stay_id THEN
    RETURN;
  END IF;

  -- Tier 9: Lock target rent term FOR UPDATE.
  SELECT rt.*
  INTO v_term
  FROM public.rent_agreement_terms AS rt
  WHERE rt.id = p_term_id
    AND rt.agreement_id = p_agreement_id
    AND rt.property_id = p_property_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.rent_agreement_terms AS rt
  SET
    effective_from = COALESCE(p_effective_from, rt.effective_from),
    rent_amount_paise = COALESCE(p_rent_amount_paise, rt.rent_amount_paise),
    notes = CASE
      WHEN p_notes IS NOT NULL THEN p_notes
      WHEN COALESCE(p_clear_notes, false) THEN NULL
      ELSE rt.notes
    END
  WHERE rt.id = v_term.id
    AND rt.agreement_id = v_agreement.id
    AND rt.property_id = p_property_id
  RETURNING rt.*
  INTO v_updated;

  IF FOUND THEN
    RETURN NEXT v_updated;
  END IF;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.update_draft_rent_agreement_term(uuid, uuid, uuid, date, bigint, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_draft_rent_agreement_term(uuid, uuid, uuid, date, bigint, text, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. Transfer Ownership of the 7 RPCs & Stay-Close Synchronization Function
-- ----------------------------------------------------------------------------

ALTER FUNCTION public.create_rent_agreement(uuid, uuid, text, date, bigint, integer, date, text, boolean, text, text)
  OWNER TO binro_agreement_writer;

ALTER FUNCTION public.activate_rent_agreement(uuid, uuid)
  OWNER TO binro_agreement_writer;

ALTER FUNCTION public.update_draft_rent_agreement(uuid, uuid, text, date, date, boolean, integer, text, boolean, text, boolean)
  OWNER TO binro_agreement_writer;

ALTER FUNCTION public.cancel_draft_rent_agreement(uuid, uuid)
  OWNER TO binro_agreement_writer;

ALTER FUNCTION public.end_rent_agreement(uuid, uuid, date)
  OWNER TO binro_agreement_writer;

ALTER FUNCTION public.add_rent_agreement_term(uuid, uuid, date, bigint, text)
  OWNER TO binro_agreement_writer;

ALTER FUNCTION public.update_draft_rent_agreement_term(uuid, uuid, uuid, date, bigint, text, boolean)
  OWNER TO binro_agreement_writer;

ALTER FUNCTION app_private.sync_rent_agreement_on_stay_close()
  OWNER TO binro_stay_close_sync;

-- ----------------------------------------------------------------------------
-- 8. Replace Both Trigger Guards with Strict current_user Identity Checks
-- ----------------------------------------------------------------------------
-- Both trigger guards remain SECURITY INVOKER and OWNER TO postgres so
-- `current_user` reflects the actual DML execution role (`binro_agreement_writer`
-- or `binro_stay_close_sync`), never trusting session GUCs or `postgres`.

CREATE OR REPLACE FUNCTION app_private.guard_rent_agreement_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_stay_property_id uuid;
  v_stay_check_in date;
  v_stay_check_out date;
  v_stay_status text;
  v_stay_closed_by uuid;
  v_has_initial_term boolean;
  v_has_orphaned_term boolean;
  v_overlap_exists boolean;
  v_is_stay_close_sync boolean;
  v_is_agreement_rpc boolean;
  v_actor_id uuid;
  v_expected_sync_updated_by uuid;
  v_expected_end_date date;
BEGIN
  v_is_stay_close_sync := (
    TG_OP = 'UPDATE'
    AND current_user = 'binro_stay_close_sync'
  );

  v_is_agreement_rpc := (
    current_user = 'binro_agreement_writer'
  );

  -- Strict role-identity boundary: reject all other roles (including postgres,
  -- unrelated postgres SECURITY DEFINER functions, authenticated, anon).
  IF NOT v_is_stay_close_sync AND NOT v_is_agreement_rpc THEN
    RAISE EXCEPTION 'Direct writes to public.rent_agreements are not permitted; use rent agreement RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Active property owner verification for agreement RPC writes.
  IF v_is_agreement_rpc THEN
    v_actor_id := (SELECT app_private.current_actor_id());
    IF v_actor_id IS NULL THEN
      RAISE EXCEPTION 'Authentication required to manage rent agreements'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF (TG_OP = 'UPDATE' AND NOT app_private.is_active_property_owner(OLD.property_id))
       OR NOT app_private.is_active_property_owner(NEW.property_id) THEN
      RAISE EXCEPTION 'Only the owner of an active property may manage rent agreements'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF TG_OP = 'INSERT' THEN
      IF NEW.created_by IS DISTINCT FROM v_actor_id OR NEW.updated_by IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'Agreement creator and updater must match authenticated caller'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.updated_by := v_actor_id;
    END IF;
  END IF;

  -- Auto-assign deterministic readable agreement_number when omitted on INSERT.
  IF TG_OP = 'INSERT' THEN
    IF NEW.agreement_number IS NULL OR pg_catalog.btrim(NEW.agreement_number) = '' THEN
      NEW.agreement_number := 'AGR-' || pg_catalog.upper(pg_catalog.substr(NEW.id::text, 1, 8));
    ELSE
      NEW.agreement_number := pg_catalog.btrim(NEW.agreement_number);
    END IF;
  ELSIF NEW.agreement_number IS NOT NULL THEN
    NEW.agreement_number := pg_catalog.btrim(NEW.agreement_number);
  END IF;

  -- Tier 7 lock: acquire FOR SHARE on parent stay via postgres-owned helper (already locked by RPC/sync).
  SELECT
    ls.property_id,
    ls.check_in_date,
    ls.check_out_date,
    ls.status,
    ls.closed_by
  INTO
    v_stay_property_id,
    v_stay_check_in,
    v_stay_check_out,
    v_stay_status,
    v_stay_closed_by
  FROM app_private.lock_stay_for_share_for_agreement(NEW.stay_id) AS ls;

  IF NOT FOUND OR v_stay_property_id IS DISTINCT FROM NEW.property_id THEN
    RAISE EXCEPTION 'Referenced tenant stay is not accessible'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'New rent agreements must be created in draft status'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('ended', 'cancelled') THEN
      RAISE EXCEPTION 'Closed rent agreements are immutable and cannot be modified'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.property_id IS DISTINCT FROM NEW.property_id
       OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id
       OR OLD.stay_id IS DISTINCT FROM NEW.stay_id
       OR OLD.created_by IS DISTINCT FROM NEW.created_by
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Agreement identity, property, tenant, stay, and creator are immutable'
        USING ERRCODE = 'check_violation';
    END IF;

    -- F-02 closure: constrain stay-close sync strictly to the two permitted
    -- stay-closing transitions, validate updated_by against closing actor,
    -- and freeze all unrelated agreement fields.
    IF v_is_stay_close_sync THEN
      IF v_stay_status NOT IN ('vacated', 'transferred') OR v_stay_check_out IS NULL THEN
        RAISE EXCEPTION 'Stay-close synchronization requires a closed parent stay with non-null check_out_date'
          USING ERRCODE = 'check_violation';
      END IF;

      IF NEW.agreement_number IS DISTINCT FROM OLD.agreement_number
         OR NEW.billing_cycle IS DISTINCT FROM OLD.billing_cycle
         OR NEW.start_date IS DISTINCT FROM OLD.start_date
         OR NEW.due_day IS DISTINCT FROM OLD.due_day
         OR NEW.notes IS DISTINCT FROM OLD.notes THEN
        RAISE EXCEPTION 'Stay-close synchronization cannot modify agreement_number, billing_cycle, start_date, due_day, or notes'
          USING ERRCODE = 'check_violation';
      END IF;

      v_expected_sync_updated_by := COALESCE(v_stay_closed_by, (SELECT app_private.current_actor_id()), OLD.updated_by);
      IF NEW.updated_by IS DISTINCT FROM v_expected_sync_updated_by THEN
        RAISE EXCEPTION 'Stay-close synchronization updated_by must match closing actor'
          USING ERRCODE = 'insufficient_privilege';
      END IF;

      IF OLD.status = 'active' THEN
        v_expected_end_date := LEAST(COALESCE(OLD.end_date, v_stay_check_out), v_stay_check_out);
        IF NEW.status IS DISTINCT FROM 'ended'
           OR NEW.end_date IS DISTINCT FROM v_expected_end_date THEN
          RAISE EXCEPTION 'Stay-close synchronization may only transition active agreements to ended at stay check_out_date'
            USING ERRCODE = 'check_violation';
        END IF;
      ELSIF OLD.status = 'draft' THEN
        IF NEW.status IS DISTINCT FROM 'cancelled'
           OR NEW.end_date IS DISTINCT FROM OLD.end_date THEN
          RAISE EXCEPTION 'Stay-close synchronization may only transition draft agreements to cancelled without altering end_date'
            USING ERRCODE = 'check_violation';
        END IF;
      ELSE
        RAISE EXCEPTION 'Unsupported stay-close agreement state transition'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    IF OLD.status = 'active' THEN
      IF NEW.billing_cycle IS DISTINCT FROM OLD.billing_cycle
         OR NEW.start_date IS DISTINCT FROM OLD.start_date
         OR NEW.due_day IS DISTINCT FROM OLD.due_day
         OR NEW.agreement_number IS DISTINCT FROM OLD.agreement_number THEN
        RAISE EXCEPTION 'Active rent agreements cannot alter agreement_number, billing_cycle, start_date, or due_day'
          USING ERRCODE = 'check_violation';
      END IF;

      IF NEW.status NOT IN ('active', 'ended') THEN
        RAISE EXCEPTION 'Active rent agreements may only remain active or transition to ended'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF OLD.status = 'draft' THEN
      IF NEW.status NOT IN ('draft', 'active', 'ended', 'cancelled') THEN
        RAISE EXCEPTION 'Unsupported draft rent agreement transition'
          USING ERRCODE = 'check_violation';
      END IF;

      IF NEW.start_date IS DISTINCT FROM OLD.start_date THEN
        SELECT EXISTS (
          SELECT 1
          FROM public.rent_agreement_terms AS rt
          WHERE rt.agreement_id = NEW.id
            AND rt.effective_from < NEW.start_date
        )
        INTO v_has_orphaned_term;

        IF v_has_orphaned_term THEN
          RAISE EXCEPTION 'Cannot move draft start_date after an existing rent term effective_from'
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    END IF;
  END IF;

  -- Stay date alignment invariants (start inclusive, end/checkout exclusive).
  IF NEW.start_date < v_stay_check_in THEN
    RAISE EXCEPTION 'Agreement start_date cannot precede tenant stay check_in_date'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_stay_check_out IS NOT NULL THEN
    IF NEW.start_date > v_stay_check_out THEN
      RAISE EXCEPTION 'Agreement start_date cannot exceed closed stay check_out_date'
        USING ERRCODE = 'check_violation';
    END IF;

    -- Preserve historical planned end_date unchanged when cancelling a draft
    -- agreement whose stay closed early, while enforcing check_out_date bounds
    -- on all non-cancelled states (draft, active, ended).
    IF NEW.status <> 'cancelled'
       AND NEW.end_date IS NOT NULL
       AND NEW.end_date > v_stay_check_out THEN
      RAISE EXCEPTION 'Agreement end_date cannot exceed closed stay check_out_date'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Status-specific stay & term requirements.
  IF NEW.status = 'active' THEN
    IF v_stay_status <> 'active' THEN
      RAISE EXCEPTION 'Active rent agreements require an active tenant stay'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.status = 'ended' AND TG_OP = 'UPDATE' AND OLD.status = 'draft' THEN
    IF v_stay_status = 'active' THEN
      RAISE EXCEPTION 'Draft agreement on an active stay must be activated before ending'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.status IN ('active', 'ended') THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.rent_agreement_terms AS rt
      WHERE rt.agreement_id = NEW.id
        AND rt.effective_from = NEW.start_date
    )
    INTO v_has_initial_term;

    IF NOT v_has_initial_term THEN
      RAISE EXCEPTION 'Rent agreement requires an initial rent term with effective_from equal to start_date'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Prevent overlapping non-cancelled agreements on the same stay.
  IF NEW.status <> 'cancelled' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.rent_agreements AS ra
      WHERE ra.stay_id = NEW.stay_id
        AND ra.id <> NEW.id
        AND ra.status <> 'cancelled'
        AND (
          (
            ra.start_date < COALESCE(ra.end_date, 'infinity'::date)
            AND NEW.start_date < COALESCE(NEW.end_date, 'infinity'::date)
            AND ra.start_date < COALESCE(NEW.end_date, 'infinity'::date)
            AND COALESCE(ra.end_date, 'infinity'::date) > NEW.start_date
          )
          OR (
            ra.status IN ('draft', 'active')
            AND NEW.status IN ('draft', 'active')
          )
        )
    )
    INTO v_overlap_exists;

    IF v_overlap_exists THEN
      RAISE EXCEPTION 'Overlapping non-cancelled rent agreement already exists for this stay'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_rent_agreement_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_rent_agreement_write() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_private.guard_rent_agreement_term_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_ag_status text;
  v_ag_start_date date;
  v_ag_end_date date;
  v_actor_id uuid;
BEGIN
  -- Strict role-identity boundary: only binro_agreement_writer may write terms.
  IF current_user IS DISTINCT FROM 'binro_agreement_writer' THEN
    RAISE EXCEPTION 'Direct writes to public.rent_agreement_terms are not permitted; use rent agreement RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_actor_id := (SELECT app_private.current_actor_id());
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF (TG_OP = 'UPDATE' AND NOT app_private.is_active_property_owner(OLD.property_id))
     OR NOT app_private.is_active_property_owner(NEW.property_id) THEN
    RAISE EXCEPTION 'Only the owner of an active property may manage rent agreement terms'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'INSERT' AND NEW.created_by IS DISTINCT FROM v_actor_id THEN
    RAISE EXCEPTION 'Rent term creator must match authenticated caller'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Tier 8 lock scoped strictly by both agreement_id and property_id.
  SELECT ra.status, ra.start_date, ra.end_date
  INTO v_ag_status, v_ag_start_date, v_ag_end_date
  FROM public.rent_agreements AS ra
  WHERE ra.id = NEW.agreement_id
    AND ra.property_id = NEW.property_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced rent agreement is not accessible'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF v_ag_status <> 'draft' THEN
      RAISE EXCEPTION 'Rent terms cannot be modified once an agreement is active, ended, or cancelled; insert a new versioned term instead'
        USING ERRCODE = 'check_violation';
    END IF;

    IF OLD.id IS DISTINCT FROM NEW.id
       OR OLD.property_id IS DISTINCT FROM NEW.property_id
       OR OLD.agreement_id IS DISTINCT FROM NEW.agreement_id
       OR OLD.created_by IS DISTINCT FROM NEW.created_by
       OR OLD.created_at IS DISTINCT FROM NEW.created_at THEN
      RAISE EXCEPTION 'Rent term identity, property, agreement, and creator are immutable'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_ag_status IN ('ended', 'cancelled') THEN
      RAISE EXCEPTION 'Cannot add rent terms to an ended or cancelled rent agreement'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.effective_from < v_ag_start_date THEN
    RAISE EXCEPTION 'Rent term effective_from cannot precede agreement start_date'
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_ag_end_date IS NOT NULL AND NEW.effective_from > v_ag_end_date THEN
    RAISE EXCEPTION 'Rent term effective_from cannot exceed agreement end_date'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION app_private.guard_rent_agreement_term_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.guard_rent_agreement_term_write() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Remove Temporary Privileges & Membership
-- ----------------------------------------------------------------------------

REVOKE CREATE ON SCHEMA public FROM binro_agreement_writer;
REVOKE CREATE ON SCHEMA app_private FROM binro_stay_close_sync;

DO $stage_13c_cleanup_temp_membership$
BEGIN
  IF pg_catalog.current_setting('app_private._stage13c_temp_writer_mem', true) = 'on' THEN
    EXECUTE pg_catalog.format('REVOKE binro_agreement_writer FROM %I', current_user);
    PERFORM pg_catalog.set_config('app_private._stage13c_temp_writer_mem', 'off', true);
  END IF;

  IF pg_catalog.current_setting('app_private._stage13c_temp_sync_mem', true) = 'on' THEN
    EXECUTE pg_catalog.format('REVOKE binro_stay_close_sync FROM %I', current_user);
    PERFORM pg_catalog.set_config('app_private._stage13c_temp_sync_mem', 'off', true);
  END IF;
END
$stage_13c_cleanup_temp_membership$;

-- ----------------------------------------------------------------------------
-- 10. Fail-Fast Verification Checks (Abort Transaction on Any Mismatch)
-- ----------------------------------------------------------------------------

DO $stage_13c_verify$
DECLARE
  v_bad_role_count integer;
  v_member_leak_exists boolean;
  v_rpc_count integer;
  v_sync_ok boolean;
  v_guard_ok boolean;
  v_helper_ok boolean;
  v_actor_helper_ok boolean;
  v_is_super_runner boolean;
BEGIN
  -- 10a. Verify both roles exist with strict NOLOGIN NOINHERIT NOBYPASSRLS attributes
  SELECT count(*)::int
  INTO v_bad_role_count
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname IN ('binro_agreement_writer', 'binro_stay_close_sync')
    AND (
      r.rolcanlogin = false
      AND r.rolinherit = false
      AND r.rolsuper = false
      AND r.rolcreatedb = false
      AND r.rolcreaterole = false
      AND r.rolreplication = false
      AND r.rolbypassrls = false
    );

  IF v_bad_role_count <> 2 THEN
    RAISE EXCEPTION 'Stage 13C verification failed: execution roles missing or over-privileged';
  END IF;


  -- 10b. Verify complete membership isolation.
  -- PostgreSQL 16+ permits only the restricted automatic creator
  -- membership. PostgreSQL 15 permits no residual non-superuser membership.

  IF current_setting('server_version_num')::integer >= 160000 THEN

    EXECUTE $stage_13c_verify_pg16$
      WITH RECURSIVE role_graph(member_oid, role_oid, depth, path) AS (
        SELECT
          am.member,
          am.roleid,
          1,
          ARRAY[am.member, am.roleid]::oid[]
        FROM pg_catalog.pg_auth_members AS am

        UNION ALL

        SELECT
          rg.member_oid,
          am.roleid,
          rg.depth + 1,
          rg.path || am.roleid
        FROM role_graph AS rg
        JOIN pg_catalog.pg_auth_members AS am
          ON am.member = rg.role_oid
        WHERE NOT (am.roleid = ANY(rg.path))
      )
      SELECT (
        EXISTS (
          SELECT 1
          FROM role_graph AS rg
          JOIN pg_catalog.pg_roles AS m ON m.oid = rg.member_oid
          JOIN pg_catalog.pg_roles AS r ON r.oid = rg.role_oid
          WHERE r.rolname IN (
            'binro_agreement_writer',
            'binro_stay_close_sync'
          )
          AND (
            m.rolname IN (
              'anon',
              'authenticated',
              'authenticator',
              'service_role',
              'binro_agreement_writer',
              'binro_stay_close_sync'
            )
            OR (
              NOT m.rolsuper
              AND NOT (
                m.rolname = current_user
                AND rg.depth = 1
                AND EXISTS (
                  SELECT 1
                  FROM pg_catalog.pg_auth_members AS am
                  JOIN pg_catalog.pg_roles AS ar
                    ON ar.oid = am.roleid
                  JOIN pg_catalog.pg_roles AS ag
                    ON ag.oid = am.grantor
                  WHERE am.member = m.oid
                    AND ar.oid = r.oid
                    AND ag.rolsuper
                    AND am.admin_option
                    AND NOT am.set_option
                    AND NOT am.inherit_option
                )
              )
            )
          )
        )
        OR EXISTS (
          SELECT 1
          FROM role_graph AS rg
          JOIN pg_catalog.pg_roles AS m ON m.oid = rg.member_oid
          WHERE m.rolname IN (
            'binro_agreement_writer',
            'binro_stay_close_sync'
          )
        )
        OR EXISTS (
          SELECT 1
          FROM pg_catalog.pg_auth_members AS am
          JOIN pg_catalog.pg_roles AS r ON r.oid = am.roleid
          JOIN pg_catalog.pg_roles AS g ON g.oid = am.grantor
          JOIN pg_catalog.pg_roles AS m ON m.oid = am.member
          WHERE r.rolname IN (
            'binro_agreement_writer',
            'binro_stay_close_sync'
          )
          AND m.rolname = current_user
          AND NOT (
            g.rolsuper
            AND am.admin_option
            AND NOT am.set_option
            AND NOT am.inherit_option
          )
        )
        OR current_setting(
          'app_private._stage13c_temp_writer_mem', true
        ) = 'on'
        OR current_setting(
          'app_private._stage13c_temp_sync_mem', true
        ) = 'on'
      )
    $stage_13c_verify_pg16$
    INTO v_member_leak_exists;

  ELSE

    WITH RECURSIVE role_graph(member_oid, role_oid, path) AS (
      SELECT
        am.member,
        am.roleid,
        ARRAY[am.member, am.roleid]::oid[]
      FROM pg_catalog.pg_auth_members AS am

      UNION ALL

      SELECT
        rg.member_oid,
        am.roleid,
        rg.path || am.roleid
      FROM role_graph AS rg
      JOIN pg_catalog.pg_auth_members AS am
        ON am.member = rg.role_oid
      WHERE NOT (am.roleid = ANY(rg.path))
    )
    SELECT (
      EXISTS (
        SELECT 1
        FROM role_graph AS rg
        JOIN pg_catalog.pg_roles AS m ON m.oid = rg.member_oid
        JOIN pg_catalog.pg_roles AS r ON r.oid = rg.role_oid
        WHERE r.rolname IN (
          'binro_agreement_writer',
          'binro_stay_close_sync'
        )
        AND (
          m.rolname IN (
            'anon',
            'authenticated',
            'authenticator',
            'service_role',
            'binro_agreement_writer',
            'binro_stay_close_sync'
          )
          OR NOT m.rolsuper
        )
      )
      OR EXISTS (
        SELECT 1
        FROM role_graph AS rg
        JOIN pg_catalog.pg_roles AS m ON m.oid = rg.member_oid
        WHERE m.rolname IN (
          'binro_agreement_writer',
          'binro_stay_close_sync'
        )
      )
      OR current_setting(
        'app_private._stage13c_temp_writer_mem', true
      ) = 'on'
      OR current_setting(
        'app_private._stage13c_temp_sync_mem', true
      ) = 'on'
    )
    INTO v_member_leak_exists;

  END IF;

  RAISE NOTICE 'Membership diagnostic: leak=%, writer_temp=%, sync_temp=%',
    v_member_leak_exists,
    current_setting('app_private._stage13c_temp_writer_mem', true),
    current_setting('app_private._stage13c_temp_sync_mem', true);

  -- 10c. Verify all 7 RPCs ownership, security mode, search_path, ACLs, helper usage, and zero direct FOR SHARE on properties/stays
  SELECT count(*)::int
  INTO v_rpc_count
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'create_rent_agreement',
      'activate_rent_agreement',
      'update_draft_rent_agreement',
      'cancel_draft_rent_agreement',
      'end_rent_agreement',
      'add_rent_agreement_term',
      'update_draft_rent_agreement_term'
    )
    AND p.provolatile = 'v'
    AND p.prosecdef = true
    AND p.proowner::regrole::text = 'binro_agreement_writer'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p.proconfig) AS cfg
      WHERE cfg IN ('search_path=""', 'search_path=')
    )
    AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
    AND NOT (p.prosrc ~* 'agreement_write_rpc_in_progress')
    AND NOT (p.prosrc ~* 'FROM\s+public\.properties')
    AND NOT (p.prosrc ~* 'FROM\s+public\.tenant_stays')
    AND NOT (p.prosrc ~* 'auth\.uid\(')
    AND (p.prosrc ~* 'app_private\.current_actor_id\(\)')
    AND (p.prosrc ~* 'app_private\.lock_property_for_share_for_agreement')
    AND (p.prosrc ~* 'app_private\.lock_stay_for_share_for_agreement');

  IF v_rpc_count <> 7 THEN
    RAISE EXCEPTION 'Stage 13C verification failed: RPC ownership/security/helper invariant mismatch (count=%)', v_rpc_count;
  END IF;

  -- 10d. Verify sync_rent_agreement_on_stay_close ownership, security mode, ACLs, and zero GUC code
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'sync_rent_agreement_on_stay_close'
      AND p.provolatile = 'v'
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'binro_stay_close_sync'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT (p.prosrc ~* 'stay_close_sync_in_progress')
      AND NOT (p.prosrc ~* 'auth\.uid\(')
      AND (p.prosrc ~* 'app_private\.current_actor_id\(\)')
  )
  INTO v_sync_ok;

  IF NOT COALESCE(v_sync_ok, false) THEN
    RAISE EXCEPTION 'Stage 13C verification failed: sync_rent_agreement_on_stay_close metadata/GUC check failed';
  END IF;

  -- 10e. Verify both trigger guards stay SECURITY INVOKER owned by postgres with zero GUC/postgres bypasses
  SELECT (count(*)::int = 2)
  INTO v_guard_ok
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'app_private'
    AND p.proname IN ('guard_rent_agreement_write', 'guard_rent_agreement_term_write')
    AND p.prosecdef = false
    AND p.proowner::regrole::text = 'postgres'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p.proconfig) AS cfg
      WHERE cfg IN ('search_path=""', 'search_path=')
    )
    AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND NOT (p.prosrc ~* 'agreement_write_rpc_in_progress|stay_close_sync_in_progress')
    AND NOT (p.prosrc ~* '''postgres''')
    AND NOT (p.prosrc ~* 'FROM\s+public\.tenant_stays')
    AND NOT (p.prosrc ~* 'auth\.uid\(')
    AND (p.prosrc ~* 'app_private\.current_actor_id\(\)');

  IF NOT COALESCE(v_guard_ok, false) THEN
    RAISE EXCEPTION 'Stage 13C verification failed: guard trigger invariant check failed';
  END IF;

  -- 10e2. Verify narrow FOR SHARE locking helpers remain owned by postgres with strict ACLs
  SELECT (count(*)::int = 2)
  INTO v_helper_ok
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'app_private'
    AND p.provolatile = 'v'
    AND p.prosecdef = true
    AND p.proowner::regrole::text = 'postgres'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p.proconfig) AS cfg
      WHERE cfg IN ('search_path=""', 'search_path=')
    )
    AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
    AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND pg_catalog.has_function_privilege('binro_agreement_writer', p.oid, 'EXECUTE')
    AND (
      (
        p.proname = 'lock_property_for_share_for_agreement'
        AND NOT pg_catalog.has_function_privilege('binro_stay_close_sync', p.oid, 'EXECUTE')
        AND (p.prosrc ~* 'FROM\s+public\.properties[\s\S]*FOR\s+SHARE')
      )
      OR (
        p.proname = 'lock_stay_for_share_for_agreement'
        AND pg_catalog.has_function_privilege('binro_stay_close_sync', p.oid, 'EXECUTE')
        AND (p.prosrc ~* 'FROM\s+public\.tenant_stays[\s\S]*FOR\s+SHARE')
      )
    );

  IF NOT COALESCE(v_helper_ok, false) THEN
    RAISE EXCEPTION 'Stage 13C verification failed: FOR SHARE helper function invariant check failed';
  END IF;

  -- 10e3. Verify postgres-owned app_private.current_actor_id() helper
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'current_actor_id'
      AND p.provolatile = 's'
      AND p.prosecdef = true
      AND p.proowner::regrole::text = 'postgres'
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )
      AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND pg_catalog.has_function_privilege('binro_agreement_writer', p.oid, 'EXECUTE')
      AND pg_catalog.has_function_privilege('binro_stay_close_sync', p.oid, 'EXECUTE')
  )
  INTO v_actor_helper_ok;

  IF NOT COALESCE(v_actor_helper_ok, false) THEN
    RAISE EXCEPTION 'Stage 13C verification failed: current_actor_id() helper invariant check failed';
  END IF;

  -- 10f. Verify temporary schema CREATE removed, actor-id / auth.uid() privileges, and minimal table/RLS privileges
  IF pg_catalog.has_schema_privilege('binro_agreement_writer', 'public', 'CREATE')
     OR pg_catalog.has_schema_privilege('binro_agreement_writer', 'app_private', 'CREATE')
     OR pg_catalog.has_schema_privilege('binro_stay_close_sync', 'public', 'CREATE')
     OR pg_catalog.has_schema_privilege('binro_stay_close_sync', 'app_private', 'CREATE') THEN
    RAISE EXCEPTION 'Stage 13C verification failed: residual schema CREATE privilege detected';
  END IF;

  SELECT COALESCE(r.rolsuper, false)
  INTO v_is_super_runner
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  IF NOT pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
     OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('binro_agreement_writer', 'auth.uid()', 'EXECUTE')
     OR NOT pg_catalog.has_function_privilege('binro_stay_close_sync', 'auth.uid()', 'EXECUTE')
     OR (
       v_is_super_runner
       AND (
         NOT pg_catalog.has_schema_privilege('binro_agreement_writer', 'auth', 'USAGE')
         OR NOT pg_catalog.has_schema_privilege('binro_stay_close_sync', 'auth', 'USAGE')
       )
     ) THEN
    RAISE EXCEPTION 'Stage 13C verification failed: helper/auth.uid() privilege invariant mismatch';
  END IF;

  IF pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreements', 'INSERT')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreements', 'DELETE')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreement_terms', 'INSERT')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreement_terms', 'UPDATE')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.properties', 'UPDATE')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.properties', 'INSERT')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.properties', 'DELETE')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.tenant_stays', 'UPDATE')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.tenant_stays', 'INSERT')
     OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.tenant_stays', 'DELETE')
     OR NOT pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'status', 'UPDATE')
     OR NOT pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'end_date', 'UPDATE')
     OR NOT pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'updated_by', 'UPDATE')
     OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'notes', 'UPDATE')
     OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'start_date', 'UPDATE')
     OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'billing_cycle', 'UPDATE')
     OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'due_day', 'UPDATE')
     OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'agreement_number', 'UPDATE')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.properties', 'UPDATE')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.properties', 'INSERT')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.properties', 'DELETE')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.tenant_stays', 'UPDATE')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.tenant_stays', 'INSERT')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.tenant_stays', 'DELETE')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.rent_agreements', 'DELETE')
     OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.rent_agreement_terms', 'DELETE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'UPDATE')
     OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'INSERT')
     OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'UPDATE')
     OR pg_catalog.has_table_privilege('anon', 'public.rent_agreements', 'SELECT')
     OR pg_catalog.has_table_privilege('anon', 'public.rent_agreement_terms', 'SELECT')
     OR EXISTS (
       SELECT 1
       FROM pg_catalog.pg_policies
       WHERE schemaname = 'public'
         AND tablename IN ('properties', 'tenant_stays')
         AND cmd IN ('UPDATE', 'ALL', 'INSERT', 'DELETE')
         AND (
           'binro_agreement_writer' = ANY(roles)
           OR 'binro_stay_close_sync' = ANY(roles)
         )
     ) THEN
    RAISE EXCEPTION 'Stage 13C verification failed: unexpected table, column, or RLS privilege detected';
  END IF;
END
$stage_13c_verify$;

WITH RECURSIVE role_graph(member_oid, role_oid, depth, path) AS (
  SELECT am.member, am.roleid, 1, ARRAY[am.member, am.roleid]::oid[]
  FROM pg_catalog.pg_auth_members am
  UNION ALL
  SELECT rg.member_oid, am.roleid, rg.depth + 1, rg.path || am.roleid
  FROM role_graph rg
  JOIN pg_catalog.pg_auth_members am ON am.member = rg.role_oid
  WHERE NOT (am.roleid = ANY(rg.path))
)
SELECT
  rg.depth,
  m.rolname AS original_member,
  r.rolname AS reached_role,
  ARRAY(
    SELECT pr.rolname
    FROM unnest(rg.path) WITH ORDINALITY p(role_oid, position)
    JOIN pg_catalog.pg_roles pr ON pr.oid = p.role_oid
    ORDER BY p.position
  ) AS membership_path
FROM role_graph rg
JOIN pg_catalog.pg_roles m ON m.oid = rg.member_oid
JOIN pg_catalog.pg_roles r ON r.oid = rg.role_oid
WHERE r.rolname IN ('binro_agreement_writer', 'binro_stay_close_sync')
   OR m.rolname IN ('binro_agreement_writer', 'binro_stay_close_sync')
ORDER BY rg.depth, m.rolname, r.rolname;


ROLLBACK;