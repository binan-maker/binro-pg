-- ============================================================================
-- BinRo PG — Stage 13C pgTAP Tests: Dedicated Execution Roles & Security Boundary
-- ============================================================================
-- Verifies Stage 13C & Corrective 13C closure of F-01, F-02, F-03, FOR SHARE
-- locking helpers, current_actor_id() / auth.uid() boundary, draft stay-close
-- cancellation with planned end_date, stay-close updated_by validation,
-- complete membership isolation, and role-scoped RLS:
--   1..4   Execution role metadata, zero transitive/cross/non-superuser
--          membership, zero outbound memberships, zero residual CREATE
--   5..12  Function ownership, FOR SHARE helpers & current_actor_id() (OWNER
--          TO postgres), security mode, search_path, EXECUTE ACLs, and
--          auth.uid() / auth schema privilege invariants
--  13..16  Table/column privilege boundaries & zero upstream UPDATE RLS policies
--  17..22  Role-specific RLS isolation, null-auth guard & helper ACL denials
--  23..45  F-01 direct postgres DML/DELETE/SECDEF rejection, authenticated GUC/
--          DELETE rejection, SET SESSION AUTHORIZATION + SET ROLE isolation,
--          and direct binro_agreement_writer negative boundary checks
--  46..59  F-02 & stay-close sync column/transition/forged-updated_by rejections
--  60..70  Warden checkout, transfer, draft cancellation (planned end_date >
--          check_out_date), owner checkout, null-auth sync & closed immutability
--  71..74  F-03 vacated-stay activation, negative end_date check, full owner
--          lifecycle parity, and updated_at trigger preservation
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(74);

-- ----------------------------------------------------------------------------
-- 1. Role Metadata, Complete Membership Isolation & Schema Cleanup (1..4)
-- ----------------------------------------------------------------------------

-- 1
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_roles AS r
    WHERE r.rolname IN ('binro_agreement_writer', 'binro_stay_close_sync')
      AND r.rolcanlogin = false
      AND r.rolinherit = false
      AND r.rolsuper = false
      AND r.rolcreatedb = false
      AND r.rolcreaterole = false
      AND r.rolreplication = false
      AND r.rolbypassrls = false
  ),
  2,
  'Both execution roles exist with NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
);

-- 2
SELECT is(
  (
    WITH RECURSIVE role_graph(member_oid, role_oid) AS (
      SELECT am.member, am.roleid
      FROM pg_catalog.pg_auth_members AS am
      UNION
      SELECT rg.member_oid, am.roleid
      FROM role_graph AS rg
      JOIN pg_catalog.pg_auth_members AS am ON am.member = rg.role_oid
    )
    SELECT (
      EXISTS (
        SELECT 1
        FROM role_graph AS rg
        JOIN pg_catalog.pg_roles AS m ON m.oid = rg.member_oid
        JOIN pg_catalog.pg_roles AS r ON r.oid = rg.role_oid
        WHERE r.rolname IN ('binro_agreement_writer', 'binro_stay_close_sync')
          AND m.rolname IN (
            'anon',
            'authenticated',
            'authenticator',
            'service_role',
            'binro_agreement_writer',
            'binro_stay_close_sync'
          )
      )
      OR EXISTS (
        SELECT 1
        FROM role_graph AS rg
        JOIN pg_catalog.pg_roles AS m ON m.oid = rg.member_oid
        WHERE m.rolname IN ('binro_agreement_writer', 'binro_stay_close_sync')
      )
    )
  ),
  false,
  'Zero direct or transitive membership from client roles, zero cross-role links, and zero outbound memberships exist'
);

-- 3
SELECT is(
  (
    WITH RECURSIVE role_graph(member_oid, role_oid) AS (
      SELECT am.member, am.roleid
      FROM pg_catalog.pg_auth_members AS am
      UNION
      SELECT rg.member_oid, am.roleid
      FROM role_graph AS rg
      JOIN pg_catalog.pg_auth_members AS am ON am.member = rg.role_oid
    )
    SELECT EXISTS (
      SELECT 1
      FROM role_graph AS rg
      JOIN pg_catalog.pg_roles AS m ON m.oid = rg.member_oid
      JOIN pg_catalog.pg_roles AS r ON r.oid = rg.role_oid
      WHERE r.rolname IN ('binro_agreement_writer', 'binro_stay_close_sync')
        AND NOT m.rolsuper
    )
  ),
  false,
  'Zero non-superuser roles (including residual NOINHERIT migration-actor membership) hold direct or transitive membership in execution roles'
);

-- 4
SELECT is(
  (
    pg_catalog.has_schema_privilege('binro_agreement_writer', 'public', 'USAGE')::text || '|' ||
    pg_catalog.has_schema_privilege('binro_agreement_writer', 'app_private', 'USAGE')::text || '|' ||
    pg_catalog.has_schema_privilege('binro_stay_close_sync', 'public', 'USAGE')::text || '|' ||
    pg_catalog.has_schema_privilege('binro_stay_close_sync', 'app_private', 'USAGE')::text || '|' ||
    (
      pg_catalog.has_schema_privilege('binro_agreement_writer', 'public', 'CREATE')
      OR pg_catalog.has_schema_privilege('binro_agreement_writer', 'app_private', 'CREATE')
      OR pg_catalog.has_schema_privilege('binro_stay_close_sync', 'public', 'CREATE')
      OR pg_catalog.has_schema_privilege('binro_stay_close_sync', 'app_private', 'CREATE')
    )::text
  ),
  'true|true|true|true|false',
  'Execution roles retain USAGE on public/app_private with zero residual CREATE privileges'
);

-- ----------------------------------------------------------------------------
-- 2. Function Ownership, FOR SHARE Helpers, Security Mode & EXECUTE ACLs (5..12)
-- ----------------------------------------------------------------------------

-- 5
SELECT is(
  (
    SELECT count(*)::int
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
      AND NOT (p.prosrc ~* 'agreement_write_rpc_in_progress')
      AND NOT (p.prosrc ~* 'FROM\s+public\.properties')
      AND NOT (p.prosrc ~* 'FROM\s+public\.tenant_stays')
      AND NOT (p.prosrc ~* 'auth\.uid\(')
      AND (p.prosrc ~* 'app_private\.current_actor_id\(\)')
      AND (p.prosrc ~* 'app_private\.lock_property_for_share_for_agreement')
      AND (p.prosrc ~* 'app_private\.lock_stay_for_share_for_agreement')
  ),
  7,
  'All 7 agreement/term RPCs are VOLATILE SECURITY DEFINER owned by binro_agreement_writer, GUC-free, and lock properties/stays + actor ID via helpers'
);

-- 6
SELECT is(
  (
    SELECT
      p.provolatile::text || '|' ||
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text || '|' ||
      (
        NOT (p.prosrc ~* 'stay_close_sync_in_progress')
        AND NOT (p.prosrc ~* 'auth\.uid\(')
        AND (p.prosrc ~* 'app_private\.current_actor_id\(\)')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'sync_rent_agreement_on_stay_close'
  ),
  'v|true|binro_stay_close_sync|true|true',
  'app_private.sync_rent_agreement_on_stay_close is VOLATILE SECURITY DEFINER owned by binro_stay_close_sync with empty search_path, zero GUC refs, and current_actor_id()'
);

-- 7
SELECT is(
  (
    SELECT count(*)::int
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
      AND NOT (p.prosrc ~* 'agreement_write_rpc_in_progress|stay_close_sync_in_progress')
      AND NOT (p.prosrc ~* '''postgres''')
      AND NOT (p.prosrc ~* 'FROM\s+public\.tenant_stays')
      AND NOT (p.prosrc ~* 'auth\.uid\(')
      AND (p.prosrc ~* 'app_private\.current_actor_id\(\)')
  ),
  2,
  'Both guard trigger functions remain SECURITY INVOKER owned by postgres with zero GUC, postgres, direct tenant_stays, or raw auth.uid() bypasses'
);

-- 8
SELECT is(
  (
    SELECT count(*)::int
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
      AND pg_catalog.has_function_privilege('binro_agreement_writer', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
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
      )
  ),
  2,
  'Both narrow FOR SHARE helpers are VOLATILE SECURITY DEFINER owned by postgres with empty search_path and strict role-scoped EXECUTE ACLs'
);

-- 9
SELECT is(
  (
    SELECT count(*)::int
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
      AND pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
  ),
  7,
  'All 7 agreement/term RPCs allow EXECUTE exclusively for authenticated'
);

-- 10
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname IN (
        'sync_rent_agreement_on_stay_close',
        'guard_rent_agreement_write',
        'guard_rent_agreement_term_write',
        'lock_property_for_share_for_agreement',
        'lock_stay_for_share_for_agreement'
      )
      AND NOT pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
  ),
  5,
  'Stay-close sync, guard trigger functions, and FOR SHARE helpers revoke EXECUTE from PUBLIC, anon, and authenticated'
);

-- 11
SELECT is(
  pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')::text || '|' ||
  pg_catalog.has_function_privilege('binro_stay_close_sync', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')::text,
  'true|false',
  'binro_agreement_writer has EXECUTE on is_active_property_owner while binro_stay_close_sync does not'
);

-- 12
SELECT is(
  (
    SELECT
      EXISTS (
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
      )::text || '|' ||
      pg_catalog.has_function_privilege('binro_agreement_writer', 'auth.uid()', 'EXECUTE')::text || '|' ||
      pg_catalog.has_function_privilege('binro_stay_close_sync', 'auth.uid()', 'EXECUTE')::text || '|' ||
      (
        pg_catalog.has_schema_privilege('postgres', 'auth', 'USAGE')
        AND pg_catalog.has_function_privilege('postgres', 'auth.uid()', 'EXECUTE')
        AND NOT pg_catalog.has_schema_privilege('binro_agreement_writer', 'auth', 'CREATE')
        AND NOT pg_catalog.has_schema_privilege('binro_stay_close_sync', 'auth', 'CREATE')
        AND (
          NOT (
            COALESCE((SELECT r.rolsuper FROM pg_catalog.pg_roles AS r WHERE r.rolname = 'postgres'), false)
            OR EXISTS (
              SELECT 1
              FROM pg_catalog.pg_namespace AS n
              WHERE n.nspname = 'auth'
                AND pg_catalog.pg_has_role('postgres', n.nspowner, 'MEMBER')
            )
          )
          OR (
            pg_catalog.has_schema_privilege('binro_agreement_writer', 'auth', 'USAGE')
            AND pg_catalog.has_schema_privilege('binro_stay_close_sync', 'auth', 'USAGE')
          )
        )
      )::text
  ),
  'true|true|true|true',
  'app_private.current_actor_id() is postgres-owned SECURITY DEFINER scoped to execution roles, and auth schema/uid() privileges hold'
);

-- ----------------------------------------------------------------------------
-- 3. Table Privileges, Column Privileges & Role-Specific RLS Policies (13..16)
-- ----------------------------------------------------------------------------

-- 13
SELECT is(
  (
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'SELECT')::text || '|' ||
    (
      pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'UPDATE')
      OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreements', 'DELETE')
    )::text || '|' ||
    pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'SELECT')::text || '|' ||
    (
      pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'UPDATE')
      OR pg_catalog.has_table_privilege('authenticated', 'public.rent_agreement_terms', 'DELETE')
    )::text || '|' ||
    (
      pg_catalog.has_table_privilege('anon', 'public.rent_agreements', 'SELECT')
      OR pg_catalog.has_table_privilege('anon', 'public.rent_agreement_terms', 'SELECT')
    )::text
  ),
  'true|false|true|false|false',
  'authenticated remains SELECT-only and anon has zero privileges on agreement tables'
);

-- 14
SELECT is(
  (
    pg_catalog.has_table_privilege('binro_agreement_writer', 'public.properties', 'SELECT')::text || '|' ||
    pg_catalog.has_table_privilege('binro_agreement_writer', 'public.tenant_stays', 'SELECT')::text || '|' ||
    pg_catalog.has_table_privilege('binro_agreement_writer', 'public.rent_agreements', 'INSERT')::text || '|' ||
    pg_catalog.has_table_privilege('binro_agreement_writer', 'public.rent_agreement_terms', 'INSERT')::text || '|' ||
    (
      pg_catalog.has_table_privilege('binro_agreement_writer', 'public.properties', 'INSERT')
      OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.properties', 'UPDATE')
      OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.properties', 'DELETE')
      OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.tenant_stays', 'INSERT')
      OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.tenant_stays', 'UPDATE')
      OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.tenant_stays', 'DELETE')
      OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.rent_agreements', 'DELETE')
      OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.rent_agreement_terms', 'DELETE')
    )::text
  ),
  'true|true|true|true|false',
  'binro_agreement_writer has scoped read/insert/update privileges with zero DELETE or upstream writes on properties/tenant_stays'
);

-- 15
SELECT is(
  (
    pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.tenant_stays', 'SELECT')::text || '|' ||
    pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreement_terms', 'SELECT')::text || '|' ||
    pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreements', 'SELECT')::text || '|' ||
    (
      pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'status', 'UPDATE')
      AND pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'end_date', 'UPDATE')
      AND pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'updated_by', 'UPDATE')
    )::text || '|' ||
    (
      pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.properties', 'SELECT')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.properties', 'INSERT')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.properties', 'UPDATE')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.properties', 'DELETE')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.tenant_stays', 'INSERT')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.tenant_stays', 'UPDATE')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.tenant_stays', 'DELETE')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreements', 'INSERT')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreements', 'DELETE')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreement_terms', 'INSERT')
      OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.rent_agreement_terms', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'notes', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'start_date', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'billing_cycle', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'due_day', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'agreement_number', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'property_id', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'tenant_id', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'stay_id', 'UPDATE')
      OR pg_catalog.has_column_privilege('binro_stay_close_sync', 'public.rent_agreements', 'created_by', 'UPDATE')
    )::text
  ),
  'true|true|true|true|false',
  'binro_stay_close_sync has exact SELECT and UPDATE (status, end_date, updated_by) privileges only with zero upstream UPDATE'
);

-- 16
SELECT is(
  (
    SELECT
      (
        SELECT count(*)::int
        FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND (
            ('binro_agreement_writer' = ANY(roles))
            OR ('binro_stay_close_sync' = ANY(roles))
          )
      )::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.pg_policies
        WHERE schemaname = 'public'
          AND tablename IN ('properties', 'tenant_stays')
          AND cmd IN ('UPDATE', 'ALL', 'INSERT', 'DELETE')
          AND (
            'binro_agreement_writer' = ANY(roles)
            OR 'binro_stay_close_sync' = ANY(roles)
          )
      )::text
  ),
  '12|false',
  'All 12 role-specific RLS policies exist and neither execution role holds FOR UPDATE/write policies on properties or tenant_stays'
);

-- ----------------------------------------------------------------------------
-- 4. Isolated Stage 13C Fixtures (Namespace: 13c)
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('aa13c000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919133000001', '{"full_name":"Owner A13C"}'::jsonb, now(), now()),
  ('aa13c000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919133000002', '{"full_name":"Owner B13C"}'::jsonb, now(), now()),
  ('aa13c000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', '919133000003', '{"full_name":"Warden A13C"}'::jsonb, now(), now());

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES
  ('bb13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000001', 'PG 13C Alpha', 'Bengaluru', 'active'),
  ('bb13c000-0000-0000-0000-000000000002', 'aa13c000-0000-0000-0000-000000000002', 'PG 13C Beta', 'Pune', 'active'),
  ('bb13c000-0000-0000-0000-000000000003', 'aa13c000-0000-0000-0000-000000000001', 'PG 13C Archived', 'Bengaluru', 'archived');

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES
  ('bb13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000003', 'warden', 'active', 'aa13c000-0000-0000-0000-000000000001');

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES
  ('cc13c000-0000-0000-0000-000000000001', 'bb13c000-0000-0000-0000-000000000001', 'Block 13C-A', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('cc13c000-0000-0000-0000-000000000002', 'bb13c000-0000-0000-0000-000000000002', 'Block 13C-B', true, 'aa13c000-0000-0000-0000-000000000002');

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES
  ('dd13c000-0000-0000-0000-000000000001', 'bb13c000-0000-0000-0000-000000000001', 'cc13c000-0000-0000-0000-000000000001', 'F1', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('dd13c000-0000-0000-0000-000000000002', 'bb13c000-0000-0000-0000-000000000002', 'cc13c000-0000-0000-0000-000000000002', 'F1', true, 'aa13c000-0000-0000-0000-000000000002');

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES
  ('ee13c000-0000-0000-0000-000000000001', 'bb13c000-0000-0000-0000-000000000001', 'dd13c000-0000-0000-0000-000000000001', '101', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ee13c000-0000-0000-0000-000000000002', 'bb13c000-0000-0000-0000-000000000002', 'dd13c000-0000-0000-0000-000000000002', '201', true, 'aa13c000-0000-0000-0000-000000000002');

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES
  ('ff13c000-0000-0000-0000-000000000001', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-A', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000002', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-B', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000003', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-C', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000004', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-D', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000005', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-E', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000006', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-F', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000007', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-G', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000008', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-H', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000009', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-I', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000010', 'bb13c000-0000-0000-0000-000000000001', 'ee13c000-0000-0000-0000-000000000001', '101-J', true, 'aa13c000-0000-0000-0000-000000000001'),
  ('ff13c000-0000-0000-0000-000000000099', 'bb13c000-0000-0000-0000-000000000002', 'ee13c000-0000-0000-0000-000000000002', '201-A', true, 'aa13c000-0000-0000-0000-000000000002');

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('1113c000-0000-0000-0000-000000000001', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-1', '9813300001', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000002', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-2', '9813300002', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000003', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-3', '9813300003', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000004', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-4', '9813300004', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000005', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-5', '9813300005', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000006', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-6', '9813300006', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000007', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-7', '9813300007', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000008', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-8', '9813300008', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000009', 'bb13c000-0000-0000-0000-000000000001', 'Tenant 13C-9', '9813300009', 'aa13c000-0000-0000-0000-000000000001'),
  ('1113c000-0000-0000-0000-000000000099', 'bb13c000-0000-0000-0000-000000000002', 'Tenant 13C-B', '9813300099', 'aa13c000-0000-0000-0000-000000000002');

-- Stays:
--   1: warden checkout (active agreement)
--   2: warden transfer to bed 101-H (active agreement)
--   3: owner checkout (draft agreement with NULL end_date)
--   4: null-auth postgres/service stay close (active agreement)
--   5: pre-vacated stay (F-03 + draft->ended rejection + end_date > check_out_date check)
--   6: active agreement -> sync-disabled stay close (for F-02 negative tests)
--   7: full owner lifecycle RPC smoke test
--   8: warden checkout (draft agreement with planned end_date > check_out_date)
--   9: active stay used for status-forgery & null-auth writer negative tests
--  99: Property B active agreement
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('2213c000-0000-0000-0000-000000000001', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000001', 'ff13c000-0000-0000-0000-000000000001', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000002', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000002', 'ff13c000-0000-0000-0000-000000000002', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000003', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000003', 'ff13c000-0000-0000-0000-000000000003', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000004', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000004', 'ff13c000-0000-0000-0000-000000000004', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000005', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000005', 'ff13c000-0000-0000-0000-000000000005', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000006', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000006', 'ff13c000-0000-0000-0000-000000000006', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000007', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000007', 'ff13c000-0000-0000-0000-000000000007', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000008', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000008', 'ff13c000-0000-0000-0000-000000000009', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001'),
  ('2213c000-0000-0000-0000-000000000009', 'bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000009', 'ff13c000-0000-0000-0000-000000000010', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001');

UPDATE public.tenant_stays
SET status = 'vacated', check_out_date = DATE '2026-02-20'
WHERE id = '2213c000-0000-0000-0000-000000000005';

-- Property B stay seeded under Owner B13C JWT claims
SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000002","role":"authenticated"}';
INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date, status, created_by)
VALUES
  ('2213c000-0000-0000-0000-000000000099', 'bb13c000-0000-0000-0000-000000000002', '1113c000-0000-0000-0000-000000000099', 'ff13c000-0000-0000-0000-000000000099', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000002');

-- Seed agreements via approved RPCs (executes through postgres-owned FOR SHARE helpers)
DO $seed_13c_b$
DECLARE
  v_ag_b uuid;
BEGIN
  v_ag_b := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000002', '2213c000-0000-0000-0000-000000000099', 'monthly', DATE '2026-02-01', 1500000, 5, NULL, '13C-B-ACTIVE', true);
  PERFORM pg_catalog.set_config('binro_test.s13c_ag_b', v_ag_b::text, true);
END $seed_13c_b$;

SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';
DO $seed_13c_a$
DECLARE
  v_ag1 uuid;
  v_ag2 uuid;
  v_ag3 uuid;
  v_ag4 uuid;
  v_ag5_draft uuid;
  v_ag6 uuid;
  v_ag8_planned uuid;
  v_term3 uuid;
BEGIN
  v_ag1 := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000001', 'monthly', DATE '2026-02-01', 1200000, 5, NULL, '13C-A1-WARDEN-CO', true);
  v_ag2 := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000002', 'monthly', DATE '2026-02-01', 1250000, 5, NULL, '13C-A2-WARDEN-TR', true);
  v_ag3 := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000003', 'monthly', DATE '2026-02-01', 1300000, 5, NULL, '13C-A3-OWNER-DRAFT', false);
  v_ag4 := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000004', 'monthly', DATE '2026-02-01', 1350000, 5, NULL, '13C-A4-NULLAUTH-CO', true);
  v_ag5_draft := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000005', 'monthly', DATE '2026-02-01', 1200000, 5, NULL, '13C-A5-VAC-DRAFT', false);
  v_ag6 := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000006', 'monthly', DATE '2026-02-01', 1400000, 5, NULL, '13C-A6-SYNC-NEG', true);
  v_ag8_planned := public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000008', 'monthly', DATE '2026-02-01', 1450000, 7, DATE '2026-06-30', '13C-A8-PLANNED-END', false, 'Planned six-month draft');

  SELECT id INTO v_term3 FROM public.rent_agreement_terms WHERE agreement_id = v_ag3 LIMIT 1;

  PERFORM pg_catalog.set_config('binro_test.s13c_ag1', v_ag1::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13c_ag2', v_ag2::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13c_ag3', v_ag3::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13c_ag4', v_ag4::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13c_ag5_draft', v_ag5_draft::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13c_ag6', v_ag6::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13c_ag8_planned', v_ag8_planned::text, true);
  PERFORM pg_catalog.set_config('binro_test.s13c_term3', v_term3::text, true);
END $seed_13c_a$;

-- ----------------------------------------------------------------------------
-- 4b. Role-Specific RLS Isolation, Null-Auth & Helper ACL Denials (17..22)
-- ----------------------------------------------------------------------------

RESET ROLE;
CREATE FUNCTION pg_temp.s15_writer_rls_isolation()
RETURNS SETOF text
LANGUAGE plpgsql
AS $fn_s15_writer_rls$
DECLARE
  v_can_set_writer boolean;
  v_prop_b_count int;
  v_null_auth_count int;
BEGIN
  SELECT (
    COALESCE(r.rolsuper, false)
    OR pg_catalog.pg_has_role(current_user, 'binro_agreement_writer', 'MEMBER')
  )
  INTO v_can_set_writer
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  IF v_can_set_writer THEN
    SET LOCAL ROLE binro_agreement_writer;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';
    SELECT count(*)::int
    INTO v_prop_b_count
    FROM public.rent_agreements
    WHERE property_id = 'bb13c000-0000-0000-0000-000000000002';

    SET LOCAL "request.jwt.claims" = '{}';
    SELECT (SELECT count(*)::int FROM public.rent_agreements) + (SELECT count(*)::int FROM public.tenant_stays)
    INTO v_null_auth_count;

    RESET ROLE;

    -- 17
    RETURN NEXT extensions.is(
      v_prop_b_count,
      0,
      'binro_agreement_writer RLS hides Property B rows when request JWT belongs to Owner A'
    );

    -- 18
    RETURN NEXT extensions.is(
      v_null_auth_count,
      0,
      'binro_agreement_writer RLS exposes 0 rows when auth.uid() is NULL'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'Direct SET ROLE binro_agreement_writer requires superuser (membership isolated in Stage 13C)',
      2
    );
  END IF;
END;
$fn_s15_writer_rls$;

SELECT * FROM pg_temp.s15_writer_rls_isolation();

-- Helper direct-execution denials from authenticated & anon (19..22)
RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 19
SELECT throws_ok(
  $$SELECT * FROM app_private.lock_property_for_share_for_agreement('bb13c000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated cannot directly execute app_private.lock_property_for_share_for_agreement (42501)'
);

-- 20
SELECT throws_ok(
  $$SELECT * FROM app_private.lock_stay_for_share_for_agreement('2213c000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'authenticated cannot directly execute app_private.lock_stay_for_share_for_agreement (42501)'
);

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

-- 21
SELECT throws_ok(
  $$SELECT * FROM app_private.lock_property_for_share_for_agreement('bb13c000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'anon cannot directly execute app_private.lock_property_for_share_for_agreement (42501)'
);

-- 22
SELECT throws_ok(
  $$SELECT * FROM app_private.lock_stay_for_share_for_agreement('2213c000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'anon cannot directly execute app_private.lock_stay_for_share_for_agreement (42501)'
);

-- ----------------------------------------------------------------------------
-- 5. F-01 Closure: Direct postgres DML/DELETE, SECDEF, GUC, SET ROLE & Writer Negatives (23..45)
-- ----------------------------------------------------------------------------

RESET ROLE;
CREATE FUNCTION pg_temp.s15_format_rethrow(p_state text, p_msg text)
RETURNS text
LANGUAGE sql
AS $fn_s15_format_rethrow$
  SELECT CASE
    WHEN p_state = 'NO_ERROR' THEN 'SELECT 1'
    ELSE pg_catalog.format(
      $fmt$DO $rethrow$ BEGIN RAISE EXCEPTION '%%', %L USING ERRCODE = %L; END $rethrow$ $fmt$,
      COALESCE(p_msg, ''),
      p_state
    )
  END;
$fn_s15_format_rethrow$;

CREATE FUNCTION pg_temp.s15_direct_postgres_and_secdef_denials()
RETURNS SETOF text
LANGUAGE plpgsql
AS $fn_s15_direct_denials$
DECLARE
  v_is_super boolean;
  v_is_postgres_or_super boolean;
  v_can_create_secdef boolean;
  v_sqlstate text;
  v_msg text;
  v_t29_state text;
  v_t29_msg text;
  v_t30_state text;
  v_t30_msg text;
BEGIN
  SELECT COALESCE(r.rolsuper, false)
  INTO v_is_super
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  v_is_postgres_or_super := (v_is_super OR current_user = 'postgres');
  v_can_create_secdef := (
    v_is_postgres_or_super
    AND pg_catalog.has_schema_privilege(current_user, 'app_private', 'CREATE')
  );

  SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

  IF v_is_postgres_or_super THEN
    -- 23
    RETURN NEXT extensions.throws_ok(
      $$INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status, created_by, updated_by)
        VALUES ('bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000007', '2213c000-0000-0000-0000-000000000007', 'monthly', DATE '2026-02-01', 'draft', 'aa13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000001')$$,
      '42501',
      'Direct writes to public.rent_agreements are not permitted; use rent agreement RPCs',
      'Direct postgres INSERT into rent_agreements is rejected (42501)'
    );

    -- 24
    RETURN NEXT extensions.throws_ok(
      $$UPDATE public.rent_agreements SET notes = 'postgres direct bypass' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid$$,
      '42501',
      'Direct writes to public.rent_agreements are not permitted; use rent agreement RPCs',
      'Direct postgres UPDATE on rent_agreements is rejected (42501)'
    );

    -- 25
    RETURN NEXT extensions.throws_ok(
      $$DELETE FROM public.rent_agreements WHERE id = pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid$$,
      '42501',
      'Direct writes to public.rent_agreements are not permitted; use rent agreement RPCs',
      'Direct postgres DELETE on rent_agreements is rejected (42501)'
    );

    -- 26
    RETURN NEXT extensions.throws_ok(
      $$INSERT INTO public.rent_agreement_terms (property_id, agreement_id, effective_from, rent_amount_paise, created_by)
        VALUES ('bb13c000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid, DATE '2026-03-01', 1400000, 'aa13c000-0000-0000-0000-000000000001')$$,
      '42501',
      'Direct writes to public.rent_agreement_terms are not permitted; use rent agreement RPCs',
      'Direct postgres INSERT into rent_agreement_terms is rejected (42501)'
    );

    -- 27
    RETURN NEXT extensions.throws_ok(
      $$UPDATE public.rent_agreement_terms SET rent_amount_paise = 1 WHERE id = pg_catalog.current_setting('binro_test.s13c_term3', true)::uuid$$,
      '42501',
      'Direct writes to public.rent_agreement_terms are not permitted; use rent agreement RPCs',
      'Direct postgres UPDATE on rent_agreement_terms is rejected (42501)'
    );

    -- 28
    RETURN NEXT extensions.throws_ok(
      $$DELETE FROM public.rent_agreement_terms WHERE id = pg_catalog.current_setting('binro_test.s13c_term3', true)::uuid$$,
      '42501',
      'Direct writes to public.rent_agreement_terms are not permitted; use rent agreement RPCs',
      'Direct postgres DELETE on rent_agreement_terms is rejected (42501)'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'Direct postgres trigger-message assertions require postgres or superuser runner',
      6
    );
  END IF;

  IF v_can_create_secdef THEN
    -- Unrelated postgres-owned SECURITY DEFINER functions (rolled back at end of test)
    EXECUTE $fn1$
      CREATE FUNCTION app_private._stage13c_test_postgres_ag_bypass(p_ag_id uuid)
      RETURNS void
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = ''
      AS $body$
      BEGIN
        PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);
        PERFORM pg_catalog.set_config('app_private.stay_close_sync_in_progress', 'on', true);
        UPDATE public.rent_agreements SET notes = 'unrelated secdef bypass' WHERE id = p_ag_id;
      END;
      $body$;
    $fn1$;
    EXECUTE 'ALTER FUNCTION app_private._stage13c_test_postgres_ag_bypass(uuid) OWNER TO postgres';
    EXECUTE 'GRANT EXECUTE ON FUNCTION app_private._stage13c_test_postgres_ag_bypass(uuid) TO authenticated';

    EXECUTE $fn2$
      CREATE FUNCTION app_private._stage13c_test_postgres_term_bypass(p_term_id uuid)
      RETURNS void
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = ''
      AS $body$
      BEGIN
        PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);
        UPDATE public.rent_agreement_terms SET rent_amount_paise = 999999 WHERE id = p_term_id;
      END;
      $body$;
    $fn2$;
    EXECUTE 'ALTER FUNCTION app_private._stage13c_test_postgres_term_bypass(uuid) OWNER TO postgres';
    EXECUTE 'GRANT EXECUTE ON FUNCTION app_private._stage13c_test_postgres_term_bypass(uuid) TO authenticated';

    SET LOCAL ROLE authenticated;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

    BEGIN
      PERFORM app_private._stage13c_test_postgres_ag_bypass(pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid);
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t29_state := v_sqlstate;
    v_t29_msg := v_msg;

    BEGIN
      PERFORM app_private._stage13c_test_postgres_term_bypass(pg_catalog.current_setting('binro_test.s13c_term3', true)::uuid);
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t30_state := v_sqlstate;
    v_t30_msg := v_msg;

    RESET ROLE;

    -- 29
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t29_state, v_t29_msg),
      '42501',
      'Direct writes to public.rent_agreements are not permitted; use rent agreement RPCs',
      'Unrelated postgres-owned SECURITY DEFINER UPDATE on rent_agreements is rejected even with legacy GUCs on (42501)'
    );

    -- 30
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t30_state, v_t30_msg),
      '42501',
      'Direct writes to public.rent_agreement_terms are not permitted; use rent agreement RPCs',
      'Unrelated postgres-owned SECURITY DEFINER UPDATE on rent_agreement_terms is rejected even with legacy GUCs on (42501)'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'Temporary app_private SECURITY DEFINER probe requires postgres with app_private CREATE or superuser',
      2
    );
  END IF;
END;
$fn_s15_direct_denials$;

SELECT * FROM pg_temp.s15_direct_postgres_and_secdef_denials();

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 31
SELECT throws_ok(
  $$
    DO $guc_spoof_ag$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);
      PERFORM pg_catalog.set_config('app_private.stay_close_sync_in_progress', 'on', true);
      UPDATE public.rent_agreements SET notes = 'spoof' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid;
    END $guc_spoof_ag$;
  $$,
  '42501',
  NULL,
  'Authenticated GUC spoofing on rent_agreements is rejected (42501)'
);

-- 32
SELECT throws_ok(
  $$
    DO $guc_spoof_term$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.agreement_write_rpc_in_progress', 'on', true);
      UPDATE public.rent_agreement_terms SET rent_amount_paise = 1 WHERE id = pg_catalog.current_setting('binro_test.s13c_term3', true)::uuid;
    END $guc_spoof_term$;
  $$,
  '42501',
  NULL,
  'Authenticated GUC spoofing on rent_agreement_terms is rejected (42501)'
);

-- 33
SELECT throws_ok(
  $$DELETE FROM public.rent_agreements WHERE id = pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid$$,
  '42501',
  NULL,
  'authenticated direct DELETE on rent_agreements is rejected (42501)'
);

-- 34
SELECT throws_ok(
  $$DELETE FROM public.rent_agreement_terms WHERE id = pg_catalog.current_setting('binro_test.s13c_term3', true)::uuid$$,
  '42501',
  NULL,
  'authenticated direct DELETE on rent_agreement_terms is rejected (42501)'
);

-- True session_user role-switching isolation (35..39), direct writer checks (40..45),
-- and F-02 stay-close sync checks (46..59). Require superuser / role membership.
RESET ROLE;
CREATE FUNCTION pg_temp.s15_session_auth_writer_and_sync_boundaries()
RETURNS SETOF text
LANGUAGE plpgsql
AS $fn_s15_session_sync$
DECLARE
  v_is_super boolean;
  v_can_set_writer boolean;
  v_can_set_sync boolean;
  v_can_disable_trg boolean;
  v_sqlstate text;
  v_msg text;
  v_t35_state text; v_t35_msg text;
  v_t36_state text; v_t36_msg text;
  v_t37_state text; v_t37_msg text;
  v_t38_state text; v_t38_msg text;
  v_t39_state text; v_t39_msg text;
  v_t40_state text; v_t40_msg text;
  v_t41_state text; v_t41_msg text;
  v_t42_state text; v_t42_msg text;
  v_t43_state text; v_t43_msg text;
  v_t44_state text; v_t44_msg text;
  v_t45_state text; v_t45_msg text;
  v_t46_state text; v_t46_msg text;
  v_t47_state text; v_t47_msg text;
  v_t48_state text; v_t48_msg text;
  v_t49_state text; v_t49_msg text;
  v_t50_state text; v_t50_msg text;
  v_t51_state text; v_t51_msg text;
  v_t52_state text; v_t52_msg text;
  v_t53_state text; v_t53_msg text;
  v_t54_state text; v_t54_msg text;
  v_t55_state text; v_t55_msg text;
  v_t56_state text; v_t56_msg text;
  v_t57_state text; v_t57_msg text;
  v_t58_state text; v_t58_msg text;
  v_t59_state text; v_t59_msg text;
BEGIN
  SELECT
    COALESCE(r.rolsuper, false),
    (COALESCE(r.rolsuper, false) OR pg_catalog.pg_has_role(current_user, 'binro_agreement_writer', 'MEMBER')),
    (COALESCE(r.rolsuper, false) OR pg_catalog.pg_has_role(current_user, 'binro_stay_close_sync', 'MEMBER')),
    (
      COALESCE(r.rolsuper, false)
      OR EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class AS c
        JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname = 'tenant_stays'
          AND pg_catalog.pg_has_role(current_user, c.relowner, 'USAGE')
      )
    )
  INTO v_is_super, v_can_set_writer, v_can_set_sync, v_can_disable_trg
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  IF v_is_super THEN
    SET LOCAL SESSION AUTHORIZATION authenticated;

    BEGIN
      SET LOCAL ROLE binro_agreement_writer;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t35_state := v_sqlstate; v_t35_msg := v_msg;

    BEGIN
      SET LOCAL ROLE binro_stay_close_sync;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t36_state := v_sqlstate; v_t36_msg := v_msg;

    RESET SESSION AUTHORIZATION;
    RESET ROLE;
    SET LOCAL SESSION AUTHORIZATION anon;

    BEGIN
      SET LOCAL ROLE binro_agreement_writer;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t37_state := v_sqlstate; v_t37_msg := v_msg;

    RESET SESSION AUTHORIZATION;
    RESET ROLE;
    SET LOCAL SESSION AUTHORIZATION binro_agreement_writer;

    BEGIN
      SET LOCAL ROLE binro_stay_close_sync;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t38_state := v_sqlstate; v_t38_msg := v_msg;

    RESET SESSION AUTHORIZATION;
    RESET ROLE;
    SET LOCAL SESSION AUTHORIZATION binro_stay_close_sync;

    BEGIN
      SET LOCAL ROLE binro_agreement_writer;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t39_state := v_sqlstate; v_t39_msg := v_msg;

    RESET SESSION AUTHORIZATION;
    RESET ROLE;

    -- 35
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t35_state, v_t35_msg),
      '42501',
      NULL,
      'authenticated session_user cannot SET ROLE binro_agreement_writer (42501)'
    );

    -- 36
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t36_state, v_t36_msg),
      '42501',
      NULL,
      'authenticated session_user cannot SET ROLE binro_stay_close_sync (42501)'
    );

    -- 37
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t37_state, v_t37_msg),
      '42501',
      NULL,
      'anon session_user cannot SET ROLE binro_agreement_writer (42501)'
    );

    -- 38
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t38_state, v_t38_msg),
      '42501',
      NULL,
      'binro_agreement_writer session_user cannot SET ROLE binro_stay_close_sync (42501)'
    );

    -- 39
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t39_state, v_t39_msg),
      '42501',
      NULL,
      'binro_stay_close_sync session_user cannot SET ROLE binro_agreement_writer (42501)'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'SET LOCAL SESSION AUTHORIZATION role-switch checks require SUPERUSER; catalog membership isolation verified in Tests 2-3',
      5
    );
  END IF;

  IF v_can_set_writer THEN
    SET LOCAL ROLE binro_agreement_writer;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

    BEGIN
      DELETE FROM public.rent_agreements WHERE id = pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t40_state := v_sqlstate; v_t40_msg := v_msg;

    BEGIN
      DELETE FROM public.rent_agreement_terms WHERE id = pg_catalog.current_setting('binro_test.s13c_term3', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t41_state := v_sqlstate; v_t41_msg := v_msg;

    BEGIN
      INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status, created_by, updated_by)
        VALUES ('bb13c000-0000-0000-0000-000000000002', '1113c000-0000-0000-0000-000000000099', '2213c000-0000-0000-0000-000000000099', 'monthly', DATE '2026-02-01', 'draft', 'aa13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000001');
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t42_state := v_sqlstate; v_t42_msg := v_msg;

    BEGIN
      INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status, created_by, updated_by)
        VALUES ('bb13c000-0000-0000-0000-000000000003', '1113c000-0000-0000-0000-000000000009', '2213c000-0000-0000-0000-000000000009', 'monthly', DATE '2026-02-01', 'draft', 'aa13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000001');
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t43_state := v_sqlstate; v_t43_msg := v_msg;

    SET LOCAL "request.jwt.claims" = '{}';
    BEGIN
      INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status, created_by, updated_by)
        VALUES ('bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000009', '2213c000-0000-0000-0000-000000000009', 'monthly', DATE '2026-02-01', 'draft', 'aa13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000001');
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t44_state := v_sqlstate; v_t44_msg := v_msg;

    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';
    BEGIN
      INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status, created_by, updated_by)
        VALUES ('bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000009', '2213c000-0000-0000-0000-000000000009', 'monthly', DATE '2026-02-01', 'active', 'aa13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000001');
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t45_state := v_sqlstate; v_t45_msg := v_msg;

    RESET ROLE;

    -- 40
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t40_state, v_t40_msg),
      '42501',
      NULL,
      'binro_agreement_writer cannot DELETE from rent_agreements (42501)'
    );

    -- 41
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t41_state, v_t41_msg),
      '42501',
      NULL,
      'binro_agreement_writer cannot DELETE from rent_agreement_terms (42501)'
    );

    -- 42
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t42_state, v_t42_msg),
      '42501',
      'Only the owner of an active property may manage rent agreements',
      'binro_agreement_writer rejects cross-property rent_agreements INSERT (42501)'
    );

    -- 43
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t43_state, v_t43_msg),
      '42501',
      'Only the owner of an active property may manage rent agreements',
      'binro_agreement_writer rejects archived-property rent_agreements INSERT (42501)'
    );

    -- 44
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t44_state, v_t44_msg),
      '42501',
      'Authentication required to manage rent agreements',
      'binro_agreement_writer rejects null-auth rent_agreements INSERT (42501)'
    );

    -- 45
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t45_state, v_t45_msg),
      '23514',
      'New rent agreements must be created in draft status',
      'binro_agreement_writer rejects status forgery (INSERT with status = active) (23514)'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'Direct SET ROLE binro_agreement_writer requires superuser (membership isolated in Stage 13C)',
      6
    );
  END IF;

  IF v_can_set_sync THEN
    SET LOCAL ROLE binro_stay_close_sync;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

    BEGIN
      INSERT INTO public.rent_agreements (property_id, tenant_id, stay_id, billing_cycle, start_date, status, created_by, updated_by)
        VALUES ('bb13c000-0000-0000-0000-000000000001', '1113c000-0000-0000-0000-000000000007', '2213c000-0000-0000-0000-000000000007', 'monthly', DATE '2026-02-01', 'draft', 'aa13c000-0000-0000-0000-000000000001', 'aa13c000-0000-0000-0000-000000000001');
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t46_state := v_sqlstate; v_t46_msg := v_msg;

    BEGIN
      DELETE FROM public.rent_agreements WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t47_state := v_sqlstate; v_t47_msg := v_msg;

    BEGIN
      INSERT INTO public.rent_agreement_terms (property_id, agreement_id, effective_from, rent_amount_paise, created_by)
        VALUES ('bb13c000-0000-0000-0000-000000000001', pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid, DATE '2026-03-01', 1500000, 'aa13c000-0000-0000-0000-000000000001');
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t48_state := v_sqlstate; v_t48_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET notes = 'tampered' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t49_state := v_sqlstate; v_t49_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET agreement_number = 'TAMPERED' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t50_state := v_sqlstate; v_t50_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET billing_cycle = 'daily' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t51_state := v_sqlstate; v_t51_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET start_date = DATE '2026-02-02' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t52_state := v_sqlstate; v_t52_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET due_day = 15 WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t53_state := v_sqlstate; v_t53_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET property_id = 'bb13c000-0000-0000-0000-000000000002' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t54_state := v_sqlstate; v_t54_msg := v_msg;

    RESET ROLE;

    -- 46
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t46_state, v_t46_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot INSERT into rent_agreements (42501)'
    );

    -- 47
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t47_state, v_t47_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot DELETE from rent_agreements (42501)'
    );

    -- 48
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t48_state, v_t48_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot INSERT into rent_agreement_terms (42501)'
    );

    -- 49
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t49_state, v_t49_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot UPDATE notes due to column-level privileges (42501)'
    );

    -- 50
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t50_state, v_t50_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot UPDATE agreement_number due to column-level privileges (42501)'
    );

    -- 51
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t51_state, v_t51_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot UPDATE billing_cycle due to column-level privileges (42501)'
    );

    -- 52
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t52_state, v_t52_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot UPDATE start_date due to column-level privileges (42501)'
    );

    -- 53
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t53_state, v_t53_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot UPDATE due_day due to column-level privileges (42501)'
    );

    -- 54
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t54_state, v_t54_msg),
      '42501',
      NULL,
      'binro_stay_close_sync cannot UPDATE property_id due to column-level privileges (42501)'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'Direct SET ROLE binro_stay_close_sync requires superuser or role membership (membership isolated in Stage 13C)',
      9
    );
  END IF;

  IF v_can_set_sync AND v_can_disable_trg THEN
    -- Close Stay 6 with sync trigger briefly disabled solely to stage an active
    -- agreement on a closed stay for F-02 guard trigger negative assertions (57..59).
    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';
    ALTER TABLE public.tenant_stays DISABLE TRIGGER sync_rent_agreement_on_stay_close_trg;
    UPDATE public.tenant_stays
    SET status = 'vacated', check_out_date = DATE '2026-02-20', closed_by = 'aa13c000-0000-0000-0000-000000000001'
    WHERE id = '2213c000-0000-0000-0000-000000000006';
    ALTER TABLE public.tenant_stays ENABLE TRIGGER sync_rent_agreement_on_stay_close_trg;

    SET LOCAL ROLE binro_stay_close_sync;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

    BEGIN
      UPDATE public.rent_agreements SET status = 'ended', end_date = DATE '2026-02-15' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t55_state := v_sqlstate; v_t55_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET status = 'ended', end_date = DATE '2026-02-20' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag5_draft', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t56_state := v_sqlstate; v_t56_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET status = 'cancelled' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag6', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t57_state := v_sqlstate; v_t57_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET status = 'ended', end_date = DATE '2026-02-18' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag6', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t58_state := v_sqlstate; v_t58_msg := v_msg;

    BEGIN
      UPDATE public.rent_agreements SET status = 'ended', end_date = DATE '2026-02-20', updated_by = 'aa13c000-0000-0000-0000-000000000002' WHERE id = pg_catalog.current_setting('binro_test.s13c_ag6', true)::uuid;
      RAISE EXCEPTION 'binro_test_unexpected_success' USING ERRCODE = 'P0001';
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        IF v_sqlstate = 'P0001' AND v_msg = 'binro_test_unexpected_success' THEN
          v_sqlstate := 'NO_ERROR';
          v_msg := NULL;
        END IF;
    END;
    v_t59_state := v_sqlstate; v_t59_msg := v_msg;

    RESET ROLE;

    -- 55
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t55_state, v_t55_msg),
      '23514',
      'Stay-close synchronization requires a closed parent stay with non-null check_out_date',
      'binro_stay_close_sync cannot end an agreement while parent stay is still active'
    );

    -- 56
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t56_state, v_t56_msg),
      '23514',
      'Stay-close synchronization may only transition draft agreements to cancelled without altering end_date',
      'binro_stay_close_sync cannot transition a draft agreement to ended'
    );

    -- 57
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t57_state, v_t57_msg),
      '23514',
      'Stay-close synchronization may only transition active agreements to ended at stay check_out_date',
      'binro_stay_close_sync cannot transition an active agreement to cancelled'
    );

    -- 58
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t58_state, v_t58_msg),
      '23514',
      'Stay-close synchronization may only transition active agreements to ended at stay check_out_date',
      'binro_stay_close_sync cannot end an active agreement with an end_date other than LEAST(OLD.end_date, check_out_date)'
    );

    -- 59: Forged updated_by rejected under binro_stay_close_sync
    RETURN NEXT extensions.throws_ok(
      pg_temp.s15_format_rethrow(v_t59_state, v_t59_msg),
      '42501',
      'Stay-close synchronization updated_by must match closing actor',
      'binro_stay_close_sync rejects forged updated_by differing from closing actor (42501)'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'Direct SET ROLE binro_stay_close_sync and tenant_stays trigger-disable staging require sync-role access and table ownership/superuser (membership isolated in Stage 13C)',
      5
    );
  END IF;
END;
$fn_s15_session_sync$;

SELECT * FROM pg_temp.s15_session_auth_writer_and_sync_boundaries();

-- ----------------------------------------------------------------------------
-- 7. Warden Checkout, Transfer, Planned-End Draft Cancel, Owner Checkout & Null-Auth Sync (60..70)
-- ----------------------------------------------------------------------------

RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 60: Warden checkout closes Stay 1 and transitions active agreement 1 -> ended
SELECT lives_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-02-18' WHERE id = '2213c000-0000-0000-0000-000000000001'$$,
  'Active warden stay checkout succeeds via binro_stay_close_sync'
);

-- 61
SELECT is(
  (
    SELECT status || '|' || end_date::text || '|' || updated_by::text
    FROM public.rent_agreements
    WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid
  ),
  'ended|2026-02-18|aa13c000-0000-0000-0000-000000000003',
  'Warden checkout ends active agreement at 2026-02-18 and preserves warden actor in updated_by'
);

-- 62: Warden bed transfer closes Stay 2 -> transferred with 0 agreements cloned to replacement stay
DO $warden_transfer_13c$
DECLARE
  v_rep_id uuid;
BEGIN
  v_rep_id := public.transfer_tenant_bed(
    '2213c000-0000-0000-0000-000000000002',
    'ff13c000-0000-0000-0000-000000000008',
    DATE '2026-02-22'
  );
  PERFORM pg_catalog.set_config('binro_test.s13c_rep_stay', v_rep_id::text, true);
END $warden_transfer_13c$;

SELECT is(
  (
    SELECT count(*)::int
    FROM public.rent_agreements
    WHERE stay_id = pg_catalog.current_setting('binro_test.s13c_rep_stay', true)::uuid
  ),
  0,
  'Warden transfer_tenant_bed() creates replacement stay without cloning agreements'
);

-- 63
SELECT is(
  (
    SELECT status || '|' || end_date::text || '|' || updated_by::text
    FROM public.rent_agreements
    WHERE id = pg_catalog.current_setting('binro_test.s13c_ag2', true)::uuid
  ),
  'ended|2026-02-22|aa13c000-0000-0000-0000-000000000003',
  'Warden transfer ends active agreement on old stay at 2026-02-22 and preserves warden actor'
);

-- 64: Regression — Warden checkout closes Stay 8 when attached draft agreement has planned end_date > check_out_date
SELECT lives_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-02-24' WHERE id = '2213c000-0000-0000-0000-000000000008'$$,
  'Warden stay checkout succeeds when attached draft agreement has planned end_date exceeding check_out_date'
);

-- 65
SELECT is(
  (
    SELECT
      status || '|' ||
      end_date::text || '|' ||
      updated_by::text || '|' ||
      agreement_number || '|' ||
      billing_cycle || '|' ||
      start_date::text || '|' ||
      due_day::text || '|' ||
      notes || '|' ||
      (updated_at >= created_at)::text
    FROM public.rent_agreements
    WHERE id = pg_catalog.current_setting('binro_test.s13c_ag8_planned', true)::uuid
  ),
  'cancelled|2026-06-30|aa13c000-0000-0000-0000-000000000003|13C-A8-PLANNED-END|monthly|2026-02-01|7|Planned six-month draft|true',
  'Draft cancellation preserves planned end_date (2026-06-30), sets warden updated_by, leaves unrelated fields intact, and updates updated_at'
);

-- 66: Owner checkout closes Stay 3 and transitions draft agreement 3 -> cancelled
SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';
SELECT lives_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-02-24' WHERE id = '2213c000-0000-0000-0000-000000000003'$$,
  'Owner stay checkout with attached draft agreement succeeds'
);

-- 67
SELECT is(
  (
    SELECT status || '|' || COALESCE(end_date::text, 'NULL') || '|' || updated_by::text
    FROM public.rent_agreements
    WHERE id = pg_catalog.current_setting('binro_test.s13c_ag3', true)::uuid
  ),
  'cancelled|NULL|aa13c000-0000-0000-0000-000000000001',
  'Owner checkout cancels draft agreement while preserving NULL end_date and owner updated_by'
);

-- 68: Null-auth (postgres/service) stay close with explicit closed_by succeeds without RLS failure
RESET ROLE;
SET LOCAL "request.jwt.claims" = '{}';
SELECT lives_ok(
  $$UPDATE public.tenant_stays SET status = 'vacated', check_out_date = DATE '2026-02-25', closed_by = 'aa13c000-0000-0000-0000-000000000001' WHERE id = '2213c000-0000-0000-0000-000000000004'$$,
  'Null-auth postgres/service stay close succeeds under binro_stay_close_sync RLS'
);

-- 69
SELECT is(
  (
    SELECT status || '|' || end_date::text || '|' || updated_by::text
    FROM public.rent_agreements
    WHERE id = pg_catalog.current_setting('binro_test.s13c_ag4', true)::uuid
  ),
  'ended|2026-02-25|aa13c000-0000-0000-0000-000000000001',
  'Null-auth stay close ends active agreement and preserves closed_by in updated_by'
);

-- 70: Closed agreements (ended / cancelled) cannot be mutated by binro_stay_close_sync
CREATE FUNCTION pg_temp.s15_closed_agreements_sync_immutability()
RETURNS SETOF text
LANGUAGE plpgsql
AS $fn_s15_closed_sync$
DECLARE
  v_can_set_sync boolean;
  v_closed_sync_result text;
BEGIN
  SELECT (
    COALESCE(r.rolsuper, false)
    OR pg_catalog.pg_has_role(current_user, 'binro_stay_close_sync', 'MEMBER')
  )
  INTO v_can_set_sync
  FROM pg_catalog.pg_roles AS r
  WHERE r.rolname = current_user;

  IF v_can_set_sync THEN
    SET LOCAL ROLE binro_stay_close_sync;
    SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000003","role":"authenticated"}';
    WITH closed_attempt AS (
      UPDATE public.rent_agreements
      SET status = 'cancelled', end_date = DATE '2026-02-19', updated_by = 'aa13c000-0000-0000-0000-000000000003'
      WHERE id IN (
        pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid,
        pg_catalog.current_setting('binro_test.s13c_ag8_planned', true)::uuid
      )
      RETURNING id
    )
    SELECT
      (SELECT count(*)::int FROM closed_attempt)::text || '|' ||
      (SELECT status FROM public.rent_agreements WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid) || '|' ||
      (SELECT status FROM public.rent_agreements WHERE id = pg_catalog.current_setting('binro_test.s13c_ag8_planned', true)::uuid)
    INTO v_closed_sync_result;

    RESET ROLE;

    RETURN NEXT extensions.is(
      v_closed_sync_result,
      '0|ended|cancelled',
      'binro_stay_close_sync cannot mutate closed (ended or cancelled) rent agreements'
    );
  ELSE
    RETURN QUERY SELECT * FROM extensions.skip(
      'Direct SET ROLE binro_stay_close_sync requires superuser (membership isolated in Stage 13C)',
      1
    );
  END IF;
END;
$fn_s15_closed_sync$;

SELECT * FROM pg_temp.s15_closed_agreements_sync_immutability();

-- ----------------------------------------------------------------------------
-- 8. F-03 Closure, Non-Cancelled Bound Enforcement, Lifecycle Parity & updated_at (71..74)
-- ----------------------------------------------------------------------------

RESET ROLE;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"aa13c000-0000-0000-0000-000000000001","role":"authenticated"}';

-- Cancel draft 5 so vacated Stay 5 can test F-03 create_rent_agreement(..., p_activate => true)
SELECT * FROM public.cancel_draft_rent_agreement(
  'bb13c000-0000-0000-0000-000000000001',
  pg_catalog.current_setting('binro_test.s13c_ag5_draft', true)::uuid
);

-- 71: F-03 historical vacated-stay activation via create_rent_agreement
DO $f03_hist_13c$
DECLARE
  v_ag5_hist uuid;
BEGIN
  v_ag5_hist := public.create_rent_agreement(
    'bb13c000-0000-0000-0000-000000000001',
    '2213c000-0000-0000-0000-000000000005',
    'monthly',
    DATE '2026-02-01',
    1200000,
    5,
    DATE '2026-02-20',
    '13C-F03-HIST',
    true
  );
  PERFORM pg_catalog.set_config('binro_test.s13c_ag5_hist', v_ag5_hist::text, true);
END $f03_hist_13c$;

SELECT is(
  (
    SELECT ra.status || '|' || ra.property_id::text
    FROM public.rent_agreements AS ra
    WHERE ra.id = pg_catalog.current_setting('binro_test.s13c_ag5_hist', true)::uuid
  ),
  'ended|bb13c000-0000-0000-0000-000000000001',
  'F-03: create_rent_agreement(..., p_activate => true) on closed stay cleanly scopes activation UPDATE to id + property_id'
);

-- 72: Creating a non-cancelled agreement with end_date > check_out_date on closed stay still throws 23514
SELECT throws_ok(
  $$SELECT public.create_rent_agreement('bb13c000-0000-0000-0000-000000000001', '2213c000-0000-0000-0000-000000000005', 'monthly', DATE '2026-02-01', 1200000, 5, DATE '2026-02-28', '13C-BAD-END', false)$$,
  '23514',
  'Agreement end_date cannot exceed closed stay check_out_date',
  'Non-cancelled agreement with end_date > closed stay check_out_date still rejected (23514)'
);

-- 73: Full owner agreement/term lifecycle under binro_agreement_writer + postgres FOR SHARE helpers
DO $lifecycle_13c$
DECLARE
  v_ag7 uuid;
  v_t7 uuid;
BEGIN
  v_ag7 := public.create_rent_agreement(
    'bb13c000-0000-0000-0000-000000000001',
    '2213c000-0000-0000-0000-000000000007',
    'monthly',
    DATE '2026-02-01',
    1100000,
    5,
    NULL,
    '13C-LIFE-7',
    false
  );
  SELECT id INTO v_t7 FROM public.rent_agreement_terms WHERE agreement_id = v_ag7 LIMIT 1;

  PERFORM * FROM public.update_draft_rent_agreement_term(
    'bb13c000-0000-0000-0000-000000000001',
    v_ag7,
    v_t7,
    DATE '2026-02-02',
    1150000,
    'Adjusted before activation'
  );
  PERFORM * FROM public.update_draft_rent_agreement(
    'bb13c000-0000-0000-0000-000000000001',
    v_ag7,
    NULL,
    DATE '2026-02-02',
    NULL,
    false,
    10
  );
  PERFORM * FROM public.activate_rent_agreement('bb13c000-0000-0000-0000-000000000001', v_ag7);
  PERFORM * FROM public.add_rent_agreement_term(
    'bb13c000-0000-0000-0000-000000000001',
    v_ag7,
    DATE '2026-02-15',
    1250000,
    'Mid-month step'
  );
  PERFORM * FROM public.end_rent_agreement(
    'bb13c000-0000-0000-0000-000000000001',
    v_ag7,
    DATE '2026-02-28'
  );

  PERFORM pg_catalog.set_config('binro_test.s13c_ag7', v_ag7::text, true);
END $lifecycle_13c$;

SELECT is(
  (
    SELECT
      ra.status || '|' ||
      ra.end_date::text || '|' ||
      (SELECT count(*)::text FROM public.rent_agreement_terms AS rt WHERE rt.agreement_id = ra.id)
    FROM public.rent_agreements AS ra
    WHERE ra.id = pg_catalog.current_setting('binro_test.s13c_ag7', true)::uuid
  ),
  'ended|2026-02-28|2',
  'Full owner agreement and versioned-term lifecycle succeeds under binro_agreement_writer and FOR SHARE helpers'
);

-- 74: Verify updated_at trigger behavior preserved under stay-close sync
SELECT is(
  (
    SELECT (updated_at IS NOT NULL AND updated_at >= created_at)
    FROM public.rent_agreements
    WHERE id = pg_catalog.current_setting('binro_test.s13c_ag1', true)::uuid
  ),
  true,
  'set_rent_agreements_updated_at continues to populate updated_at during binro_stay_close_sync updates'
);

SELECT * FROM finish();

ROLLBACK;
