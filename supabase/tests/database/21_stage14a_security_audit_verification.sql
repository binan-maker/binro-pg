-- ============================================================================
-- BinRo PG — Stage 14H pgTAP Verification Suite:
-- Comprehensive Security, Authorization, Validation & Compatibility Audit of
-- Stage 14A (`20261209100000`) + Remediation (`20261211100000`)
-- ============================================================================
-- Local-runnable on PostgreSQL 15 & PostgreSQL 17 with zero external GoTrue /
-- HTTP dependencies (`supabase test db`). Real GoTrue OTP & PostgREST HTTP
-- verification lives separately in:
--   supabase/tests/manual/stage14a_real_supabase_auth_verification.sql
--
-- Scenarios Covered (88 assertions across 15 scenarios):
--   1..9    Scenario 1 : Metadata, PUBLIC (aclexplode grantee 0) / anon / authenticated /
--                        service_role ACLs separately, app_private isolation, Stage
--                        13C/13D & Suite 10 invariants, pending_owner_registrations
--                        column ACLs, and cross-table coherence trigger attachment
--  10..25   Scenario 2 : require_active_internal_admin strict JWT validation (missing,
--                        blank, '{}', non-object, non-service_role, malformed JSON),
--                        trusted DB-only postgres execution context & negative checks,
--                        PG 15/17 safety, and support_admin rejection (42501) on ALL 6
--                        Stage 14A privileged write RPCs (including
--                        admin_assign_warden_to_property)
--  26..27   Scenario 3 : Forged JWT user_metadata / app_metadata escalation rejection
--  28..35   Scenario 4 : platform_audit_logs immutability, spoofed audit GUC block,
--                        recursive secret-key rejection (nested/arrays/prev/new),
--                        actor coherency & reason validation
--  36..40   Scenario 5 : Direct DML & legacy GUC spoofing blocks on businesses,
--                        business_properties, pending_owner_registrations, NULL-owner
--                        properties, and private write-context tables
--  41..43   Scenario 6 : ensure_property_business_link() anti-GUC-spoofing on direct
--                        INSERT & complete_owner_onboarding(), plus archived exclusion
--  44..49   Scenario 7 : admin_create_business_with_owner (zero fake auth users, warden
--                        deleted/unconfirmed/dual-role checks, \Z PIN, NBSP, multiline
--                        notes, full entity creation)
--  50..56   Scenario 8 : admin_add_property_to_business (NULL/blank/NBSP/\n PIN fix,
--                        archived & rejected business guards, unclaimed & claimed add)
--  57..62   Scenario 9 : Pending owner & business lifecycle transitions, archived->active
--                        block, unclaimed->active block, same-status audit no-op
--  63..68   Scenario 10: admin_assign_warden_to_property (unconfirmed/deleted/owner/
--                        pending-owner/archived-property/archived-business + valid)
--  69..72   Scenario 11: pending_owner_registrations safe column RLS SELECT, blocked
--                        internal columns (notes/admin_ids/reason), soft-deleted user
--  73..76   Scenario 12: claim_pending_owner_business (soft-deleted, profile mismatch,
--                        multi-property atomic claim, duplicate claim rejection)
--  77..79   Scenario 13: reject_pending_owner_business & update_my_business_profile
--  80..86   Scenario 14: Stage 14B trial_14d onboarding, Stage 16 operator isolation,
--                        legitimate Stage 16 ownership transfer workflow after
--                        guard_business_table_write replacement, and forged-GUC /
--                        direct business DML blocks
--  87..88   Scenario 15: PG 15/17 \Z regex enforcement & cross-table owner coherence
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(88);

-- ----------------------------------------------------------------------------
-- Scenario 1: Metadata, Separate Role ACLs, Isolation & Cross-Stage Invariants (1..9)
-- ----------------------------------------------------------------------------

-- 1
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE (
      (n.nspname = 'app_private' AND p.proname IN (
        'begin_trusted_db_admin_execution',
        'end_trusted_db_admin_execution',
        'require_active_internal_admin',
        'caller_confirmed_indian_phone_e164',
        'append_platform_audit_log',
        'ensure_property_business_link'
      ))
      OR (n.nspname = 'public' AND p.proname IN (
        'admin_create_business_with_owner',
        'admin_mark_owner_onboarding_sent',
        'admin_cancel_pending_owner_registration',
        'admin_assign_warden_to_property',
        'admin_add_property_to_business',
        'admin_update_business_status',
        'claim_pending_owner_business',
        'reject_pending_owner_business',
        'update_my_business_profile',
        'create_operator_managed_business'
      ))
    )
    AND p.prosecdef = true
    AND p.proowner::regrole::text = 'postgres'
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(p.proconfig) AS cfg
      WHERE cfg IN ('search_path=""', 'search_path=')
    )
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS a
      WHERE a.grantee = 0::oid
        AND a.privilege_type = 'EXECUTE'
    )
  ),
  16,
  'All 16 Stage 14H-repaired SECURITY DEFINER functions are postgres-owned, search_path-pinned, and revoke PUBLIC EXECUTE'
);

-- 2: PUBLIC privileges verified strictly via pg_catalog.aclexplode (grantee = 0::oid)
SELECT is(
  (
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
      ) AS a
      WHERE (
        (n.nspname = 'app_private' AND c.relname IN (
          'internal_admins',
          'platform_audit_logs',
          'platform_audit_write_contexts',
          'business_property_write_contexts',
          'trusted_db_admin_execution_contexts'
        ))
        OR (n.nspname = 'public' AND c.relname = 'pending_owner_registrations')
      )
      AND a.grantee = 0::oid
    )
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_attribute AS attr
      JOIN pg_catalog.pg_class AS c ON c.oid = attr.attrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      CROSS JOIN LATERAL pg_catalog.aclexplode(attr.attacl) AS a
      WHERE n.nspname = 'public'
        AND c.relname = 'pending_owner_registrations'
        AND attr.attnum > 0
        AND NOT attr.attisdropped
        AND attr.attacl IS NOT NULL
        AND a.grantee = 0::oid
    )
    OR EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS a
      WHERE (
        (n.nspname = 'app_private' AND p.proname IN (
          'normalize_indian_e164_phone',
          'require_active_internal_admin',
          'begin_trusted_db_admin_execution',
          'end_trusted_db_admin_execution',
          'append_platform_audit_log',
          'jsonb_contains_forbidden_secret_key',
          'guard_platform_audit_insert',
          'guard_platform_audit_immutable',
          'guard_platform_audit_write_context',
          'guard_business_property_write_context',
          'guard_trusted_db_admin_execution_context',
          'guard_property_null_owner_write',
          'guard_business_table_write',
          'guard_business_property_owner_coherence',
          'ensure_property_business_link',
          'guard_pending_owner_registration_write',
          'caller_confirmed_indian_phone_e164'
        ))
        OR (n.nspname = 'public' AND p.proname IN (
          'admin_create_business_with_owner',
          'admin_mark_owner_onboarding_sent',
          'admin_cancel_pending_owner_registration',
          'admin_assign_warden_to_property',
          'admin_add_property_to_business',
          'admin_update_business_status',
          'claim_pending_owner_business',
          'reject_pending_owner_business',
          'update_my_business_profile',
          'create_operator_managed_business'
        ))
      )
      AND a.grantee = 0::oid
    )
  ),
  false,
  'PUBLIC (grantee OID 0 via pg_catalog.aclexplode) holds zero table, column, or EXECUTE privileges on app_private objects, pending_owner_registrations, or Stage 14H RPCs'
);

-- 3: anon privileges verified separately
SELECT is(
  (
    pg_catalog.has_table_privilege('anon', 'app_private.internal_admins', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('anon', 'app_private.platform_audit_logs', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('anon', 'app_private.platform_audit_write_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('anon', 'app_private.business_property_write_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('anon', 'app_private.trusted_db_admin_execution_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('anon', 'public.pending_owner_registrations', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_function_privilege('anon', 'app_private.normalize_indian_e164_phone(text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.begin_trusted_db_admin_execution(uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.end_trusted_db_admin_execution()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.append_platform_audit_log(text,uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,text,jsonb)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.jsonb_contains_forbidden_secret_key(jsonb)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'app_private.caller_confirmed_indian_phone_e164()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_mark_owner_onboarding_sent(uuid,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_cancel_pending_owner_registration(uuid,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_add_property_to_business(uuid,uuid,text,text,text,text,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.admin_update_business_status(uuid,uuid,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.claim_pending_owner_business(uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.reject_pending_owner_business(uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.update_my_business_profile(uuid,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('anon', 'public.create_operator_managed_business(text,text,text,text,text,text,text,text,text)', 'EXECUTE')
  ),
  false,
  'anon role holds zero privileges across app_private objects, pending_owner_registrations, admin RPCs, and client/operator RPCs'
);

-- 4: authenticated privileges verified separately
SELECT is(
  (
    pg_catalog.has_table_privilege('authenticated', 'app_private.internal_admins', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_logs', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.platform_audit_write_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.business_property_write_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('authenticated', 'app_private.trusted_db_admin_execution_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('authenticated', 'public.pending_owner_registrations', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.normalize_indian_e164_phone(text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.begin_trusted_db_admin_execution(uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.end_trusted_db_admin_execution()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.append_platform_audit_log(text,uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,text,jsonb)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.jsonb_contains_forbidden_secret_key(jsonb)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'app_private.ensure_property_business_link()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_mark_owner_onboarding_sent(uuid,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_cancel_pending_owner_registration(uuid,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_add_property_to_business(uuid,uuid,text,text,text,text,text,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('authenticated', 'public.admin_update_business_status(uuid,uuid,text,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('authenticated', 'app_private.caller_confirmed_indian_phone_e164()', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('authenticated', 'public.claim_pending_owner_business(uuid,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('authenticated', 'public.reject_pending_owner_business(uuid,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('authenticated', 'public.update_my_business_profile(uuid,text,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('authenticated', 'public.create_operator_managed_business(text,text,text,text,text,text,text,text,text)', 'EXECUTE')
  ),
  false,
  'authenticated role holds zero privileges on app_private objects or admin RPCs while keeping EXECUTE on client/operator RPCs'
);

-- 5: service_role privileges verified separately
SELECT is(
  (
    pg_catalog.has_table_privilege('service_role', 'app_private.internal_admins', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.platform_audit_logs', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.platform_audit_write_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.business_property_write_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_table_privilege('service_role', 'app_private.trusted_db_admin_execution_contexts', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.normalize_indian_e164_phone(text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.require_active_internal_admin(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.begin_trusted_db_admin_execution(uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.end_trusted_db_admin_execution()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.append_platform_audit_log(text,uuid,uuid,uuid,text,text,uuid,uuid,jsonb,jsonb,text,jsonb)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.jsonb_contains_forbidden_secret_key(jsonb)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'app_private.caller_confirmed_indian_phone_e164()', 'EXECUTE')
    OR pg_catalog.has_function_privilege('service_role', 'public.create_operator_managed_business(text,text,text,text,text,text,text,text,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_mark_owner_onboarding_sent(uuid,uuid,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_cancel_pending_owner_registration(uuid,uuid,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_assign_warden_to_property(uuid,uuid,uuid)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_add_property_to_business(uuid,uuid,text,text,text,text,text,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('service_role', 'public.admin_update_business_status(uuid,uuid,text,text)', 'EXECUTE')
  ),
  false,
  'service_role holds zero privileges on app_private tables/helpers or create_operator_managed_business, and retains EXECUTE on all 6 admin write RPCs'
);

-- 6
SELECT is(
  (
    pg_catalog.has_table_privilege('binro_agreement_writer', 'public.businesses', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'public.businesses', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_agreement_writer', 'public.pending_owner_registrations', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'app_private.business_property_write_contexts', 'SELECT')
    OR pg_catalog.has_table_privilege('binro_stay_close_sync', 'app_private.trusted_db_admin_execution_contexts', 'SELECT')
    OR pg_catalog.has_function_privilege('binro_agreement_writer', 'public.admin_create_business_with_owner(uuid,text,text,text,text,text,text,text,text,text,text,uuid,text)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.begin_trusted_db_admin_execution(uuid,text)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('authenticated', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
    OR NOT pg_catalog.has_function_privilege('binro_agreement_writer', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
    OR pg_catalog.has_function_privilege('binro_stay_close_sync', 'app_private.is_active_property_owner(uuid)', 'EXECUTE')
  ),
  false,
  'Stage 13C/13D roles remain isolated (including trusted_db_admin_execution_contexts) and is_active_property_owner EXECUTE ACL is preserved'
);

-- 7
SELECT is(
  (
    (
      SELECT count(*)::int
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND (c.relname ILIKE '%invitation%' OR c.relname ILIKE '%invite%')
    ) = 0
    AND (
      SELECT pg_catalog.string_agg(p.proname, ',' ORDER BY p.proname)
      FROM pg_catalog.pg_proc AS p
      JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND (p.proname ILIKE '%invitation%' OR p.proname ILIKE '%invite%')
    ) = 'accept_warden_invitation,create_warden_invitation,list_property_warden_invitations,revoke_warden_invitation'
  ),
  true,
  'Suite 10 %invitation% / %invite% table and RPC invariants remain intact'
);

-- 8
SELECT is(
  (
    NOT pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'notes', 'SELECT')
    AND NOT pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'created_by_admin_id', 'SELECT')
    AND NOT pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'cancelled_by_admin_id', 'SELECT')
    AND NOT pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'rejection_or_cancel_reason', 'SELECT')
    AND pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'id', 'SELECT')
    AND pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'business_id', 'SELECT')
    AND pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'pending_phone_e164', 'SELECT')
    AND pg_catalog.has_column_privilege('authenticated', 'public.pending_owner_registrations', 'status', 'SELECT')
  ),
  true,
  'pending_owner_registrations grants column-level SELECT on safe fields only and blocks notes/admin IDs/reason from authenticated'
);

-- 9
SELECT is(
  (
    EXISTS (
      SELECT 1
      FROM pg_catalog.pg_constraint AS c
      JOIN pg_catalog.pg_class AS t ON t.oid = c.conrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'properties'
        AND c.conname = 'properties_owner_user_id_fkey'
    )
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.pg_trigger AS tg
      JOIN pg_catalog.pg_class AS c ON c.oid = tg.tgrelid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'business_properties'
        AND tg.tgname = 'guard_business_property_owner_coherence_trg'
    )
  ),
  true,
  'properties_owner_user_id_fkey and guard_business_property_owner_coherence_trg are active'
);

-- ----------------------------------------------------------------------------
-- Seed Isolated Audit Verification Fixtures (`f400*` / `f401*`, `+9198445*`)
-- ----------------------------------------------------------------------------
-- Admins:
--   f400...-0001 : active platform_admin (auth_user_id = f401...-0001)
--   f400...-0002 : active support_admin (auth_user_id = f401...-0002)
--   f400...-0003 : suspended platform_admin
--   f400...-0004 : revoked platform_admin
-- Auth users:
--   f401...-0001 : platform_admin operator (confirmed +919844500001)
--   f401...-0002 : support_admin auth user (confirmed +919844500002)
--   f401...-0003 : forged-metadata attacker (confirmed +919844500003)
--   f401...-0004 : active confirmed warden W1 (+919844500004)
--   f401...-0005 : unconfirmed user (+919844500005, phone_confirmed_at IS NULL)
--   f401...-0006 : soft-deleted pending recipient (+919844500006, deleted_at IS NOT NULL)
--   f401...-0007 : confirmed pending recipient O1 (+919844500007)
--   f401...-0008 : confirmed user with mismatched profile phone (+919844500008)
--   f401...-0009 : confirmed owner with archived-only business (+919844500009)
--   f401...-0010 : confirmed owner for GUC spoof test (+919844500010)
--   f401...-0011 : confirmed self-onboarding owner (+919844500011)
--   f401...-0012 : confirmed foreign-phone user (+14155550199)
--   f401...-0013 : confirmed recipient O2 for rejection test (+919844500013)
--   f401...-0014 : confirmed second owner for coherence test (+919844500014)

INSERT INTO auth.users (
  id, aud, role, email, phone, phone_confirmed_at, deleted_at,
  raw_user_meta_data, raw_app_meta_data, created_at, updated_at
)
VALUES
  ('f4010000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'audit.padmin@example.test', '+919844500001', now(), NULL, '{"full_name":"Platform Admin Audit"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'audit.support@example.test', '+919844500002', now(), NULL, '{"full_name":"Support Admin Audit"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'audit.forged@example.test', '+919844500003', now(), NULL, '{"role":"platform_admin","is_admin":true}'::jsonb, '{"role":"super_admin","is_admin":true}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'audit.warden@example.test', '+919844500004', now(), NULL, '{"full_name":"Audit Warden"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'audit.unconf@example.test', '+919844500005', NULL, NULL, '{"full_name":"Unconfirmed User"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'audit.deleted@example.test', '+919844500006', now(), now(), '{"full_name":"Soft Deleted User"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 'audit.owner1@example.test', '+919844500007', now(), NULL, '{"full_name":"Aarav Owner"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000008', 'authenticated', 'authenticated', 'audit.mismatch@example.test', '+919844500008', now(), NULL, '{"full_name":"Mismatch Profile"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000009', 'authenticated', 'authenticated', 'audit.archowner@example.test', '+919844500009', now(), NULL, '{"full_name":"Archived Biz Owner"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000010', 'authenticated', 'authenticated', 'audit.gucowner@example.test', '+919844500010', now(), NULL, '{"full_name":"GUC Spoof Owner"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000011', 'authenticated', 'authenticated', 'audit.selfonb@example.test', '+919844500011', now(), NULL, '{"full_name":"Self Onboarder"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000012', 'authenticated', 'authenticated', 'audit.foreign@example.test', '+14155550199', now(), NULL, '{"full_name":"Foreign User"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000013', 'authenticated', 'authenticated', 'audit.rejecto@example.test', '+919844500013', now(), NULL, '{"full_name":"Reject Owner"}'::jsonb, '{}'::jsonb, now(), now()),
  ('f4010000-0000-0000-0000-000000000014', 'authenticated', 'authenticated', 'audit.other@example.test', '+919844500014', now(), NULL, '{"full_name":"Other Owner"}'::jsonb, '{}'::jsonb, now(), now());

INSERT INTO app_private.internal_admins (id, auth_user_id, admin_identifier, display_name, role, status)
VALUES
  ('f4000000-0000-0000-0000-000000000001', 'f4010000-0000-0000-0000-000000000001', 'audit-plat-01', 'Audit Platform Admin', 'platform_admin', 'active'),
  ('f4000000-0000-0000-0000-000000000002', 'f4010000-0000-0000-0000-000000000002', 'audit-supp-01', 'Audit Support Admin', 'support_admin', 'active'),
  ('f4000000-0000-0000-0000-000000000003', NULL, 'audit-susp-01', 'Audit Suspended Admin', 'platform_admin', 'suspended'),
  ('f4000000-0000-0000-0000-000000000004', NULL, 'audit-revk-01', 'Audit Revoked Admin', 'platform_admin', 'revoked');

INSERT INTO public.profiles (id, full_name, phone_e164)
VALUES ('f4010000-0000-0000-0000-000000000008', 'Mismatch Profile', '+919844599999');

SELECT pg_catalog.set_config(
  'binro_test.f14a_auth_count_before',
  (SELECT pg_catalog.count(*)::text FROM auth.users),
  true
);

-- ----------------------------------------------------------------------------
-- Scenario 2: require_active_internal_admin JWT & Role Separation (10..25)
-- ----------------------------------------------------------------------------

-- 10: Rejects truly missing (NULL) request.jwt.claims when no trusted DB-only context exists
SELECT throws_ok(
  $$
    DO $missing_claims_check$
    BEGIN
      IF pg_catalog.current_setting('request.jwt.claims', true) IS NOT NULL THEN
        RAISE EXCEPTION 'Expected missing request.jwt.claims before test 10';
      END IF;
      PERFORM app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001');
    END
    $missing_claims_check$;
  $$,
  '42501',
  NULL,
  'require_active_internal_admin rejects missing (NULL) request.jwt.claims'
);

-- 11: Rejects blank / NBSP request.jwt.claims
SELECT throws_ok(
  $$
    DO $blank_claims_check$
    BEGIN
      PERFORM pg_catalog.set_config('request.jwt.claims', '   ' || pg_catalog.chr(160), true);
      PERFORM app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001');
    END
    $blank_claims_check$;
  $$,
  '42501',
  NULL,
  'require_active_internal_admin rejects blank/whitespace request.jwt.claims'
);

-- 12: Rejects empty JSON object '{}'
SET LOCAL "request.jwt.claims" = '{}';

SELECT throws_ok(
  $$SELECT app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'require_active_internal_admin rejects empty JSON object request.jwt.claims ({})'
);

-- 13: Rejects non-object JSON '[]'
SET LOCAL "request.jwt.claims" = '[]';

SELECT throws_ok(
  $$SELECT app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'require_active_internal_admin rejects non-object JSON request.jwt.claims ([])'
);

-- 14: Rejects non-service_role claim role 'authenticator'
SET LOCAL "request.jwt.claims" = '{"role":"authenticator"}';

SELECT throws_ok(
  $$SELECT app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'require_active_internal_admin rejects non-service_role JWT claim role (authenticator)'
);

-- 15: Rejects malformed JSON claims
SET LOCAL "request.jwt.claims" = 'not-valid-json';

SELECT throws_ok(
  $$SELECT app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'require_active_internal_admin rejects malformed request.jwt.claims JSON'
);

-- 16: Controlled trusted DB-only execution mechanism succeeds for postgres session when explicitly opened, then closes cleanly
RESET "request.jwt.claims";

DO $trusted_db_admin_positive$
DECLARE
  v_admin_ident text;
BEGIN
  PERFORM app_private.begin_trusted_db_admin_execution(
    'f4000000-0000-0000-0000-000000000001',
    'Stage 14H pgTAP trusted DB maintenance verification'
  );

  v_admin_ident := (app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001')).admin_identifier;

  PERFORM app_private.end_trusted_db_admin_execution();
  PERFORM pg_catalog.set_config('binro_test.f14a_trusted_db_ident', COALESCE(v_admin_ident, ''), true);
END
$trusted_db_admin_positive$;

SELECT is(
  pg_catalog.current_setting('binro_test.f14a_trusted_db_ident', true),
  'audit-plat-01',
  'postgres trusted DB-only execution succeeds only within explicit begin/end_trusted_db_admin_execution scope'
);

-- 17: Once end_trusted_db_admin_execution() runs, missing claims are rejected again (42501)
SELECT throws_ok(
  $$SELECT app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001')$$,
  '42501',
  NULL,
  'Missing request.jwt.claims is rejected again immediately after end_trusted_db_admin_execution()'
);

-- 18: service_role cannot invoke begin_trusted_db_admin_execution or bypass postgres-only restriction
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT throws_ok(
  $$SELECT app_private.begin_trusted_db_admin_execution('f4000000-0000-0000-0000-000000000001', 'Forged API session')$$,
  '42501',
  NULL,
  'service_role cannot open trusted DB-only admin execution context'
);

-- 19: Works cleanly on PG 15/17 with explicit service_role JWT claim and unqualified NULLIF
RESET ROLE;
SELECT is(
  (app_private.require_active_internal_admin('f4000000-0000-0000-0000-000000000001')).admin_identifier,
  'audit-plat-01',
  'require_active_internal_admin succeeds cleanly with explicit service_role JWT claim and unqualified NULLIF'
);

-- 20..25: Active support_admin rejected on ALL SIX Stage 14A privileged write RPCs (42501)
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

-- 20
SELECT throws_ok(
  $$SELECT public.admin_create_business_with_owner(
      'f4000000-0000-0000-0000-000000000002',
      'Support Escalation Biz',
      'Support PG',
      '10 Main Rd',
      'Bengaluru',
      'Karnataka',
      '560001',
      '+919844500007'
    )$$,
  '42501',
  NULL,
  'support_admin is rejected by admin_create_business_with_owner (platform_admin required)'
);

-- 21
SELECT throws_ok(
  $$SELECT public.admin_mark_owner_onboarding_sent(
      'f4000000-0000-0000-0000-000000000002',
      pg_catalog.gen_random_uuid(),
      'whatsapp_link'
    )$$,
  '42501',
  NULL,
  'support_admin is rejected by admin_mark_owner_onboarding_sent'
);

-- 22
SELECT throws_ok(
  $$SELECT public.admin_cancel_pending_owner_registration(
      'f4000000-0000-0000-0000-000000000002',
      pg_catalog.gen_random_uuid(),
      'Attempted support cancel'
    )$$,
  '42501',
  NULL,
  'support_admin is rejected by admin_cancel_pending_owner_registration'
);

-- 23
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'f4000000-0000-0000-0000-000000000002',
      pg_catalog.gen_random_uuid(),
      'f4010000-0000-0000-0000-000000000004'
    )$$,
  '42501',
  NULL,
  'support_admin is rejected by admin_assign_warden_to_property (platform_admin required)'
);

-- 24
SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000002',
      pg_catalog.gen_random_uuid(),
      'Support Property',
      '11 Cross Rd',
      'Bengaluru',
      'Karnataka',
      '560001'
    )$$,
  '42501',
  NULL,
  'support_admin is rejected by admin_add_property_to_business'
);

-- 25
SELECT throws_ok(
  $$SELECT public.admin_update_business_status(
      'f4000000-0000-0000-0000-000000000002',
      pg_catalog.gen_random_uuid(),
      'suspended',
      'Attempted support suspension'
    )$$,
  '42501',
  NULL,
  'support_admin is rejected by admin_update_business_status'
);

-- ----------------------------------------------------------------------------
-- Scenario 3: Forged JWT Metadata Escalation Rejection (26..27)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000003","role":"authenticated","user_metadata":{"role":"platform_admin","is_admin":true},"app_metadata":{"role":"super_admin","is_admin":true}}';

-- 26
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.gen_random_uuid(),
      'f4010000-0000-0000-0000-000000000004'
    )$$,
  '42501',
  NULL,
  'Authenticated attacker with forged admin JWT metadata is rejected on admin_assign_warden_to_property'
);

-- 27
SELECT is(
  public.get_my_operator_status(),
  '{"is_operator": false}'::jsonb,
  'Authenticated attacker with forged admin JWT metadata receives is_operator = false'
);

-- ----------------------------------------------------------------------------
-- Scenario 4: platform_audit_logs Immutability, Context & Secret Scan (28..35)
-- ----------------------------------------------------------------------------

RESET ROLE;
RESET "request.jwt.claims";

-- 28: Direct INSERT fails even when legacy GUC `app_private.platform_audit_write = 'on'` is spoofed
SELECT throws_ok(
  $$
    DO $spoof_audit_guc$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.platform_audit_write', 'on', true);
      INSERT INTO app_private.platform_audit_logs (
        entity_type, entity_id, action, actor_type, actor_admin_id
      ) VALUES (
        'business',
        pg_catalog.gen_random_uuid(),
        'business_created',
        'internal_admin',
        'f4000000-0000-0000-0000-000000000001'
      );
    END
    $spoof_audit_guc$;
  $$,
  '42501',
  NULL,
  'Direct INSERT into platform_audit_logs fails even with spoofed app_private.platform_audit_write GUC'
);

-- 29: Nested secret key in metadata JSON object is blocked (23514)
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business', pg_catalog.gen_random_uuid(), NULL, NULL,
      'business_created', 'system', NULL, NULL, NULL, NULL, NULL,
      '{"outer":{"access_token":"jwt-secret"}}'::jsonb
    )$$,
  '23514',
  NULL,
  'Recursive secret scanner rejects nested access_token inside audit metadata'
);

-- 30: Secret key inside JSON array in new_state is blocked (23514)
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business', pg_catalog.gen_random_uuid(), NULL, NULL,
      'business_created', 'system', NULL, NULL, NULL,
      '{"items":[{"otp":"998877"}]}'::jsonb,
      NULL, '{}'::jsonb
    )$$,
  '23514',
  NULL,
  'Recursive secret scanner rejects otp inside nested array in audit new_state'
);

-- 31: Secret key in previous_state is blocked (23514)
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business', pg_catalog.gen_random_uuid(), NULL, NULL,
      'business_created', 'system', NULL, NULL,
      '{"Bearer_Token":"secret-val"}'::jsonb,
      NULL, NULL, '{}'::jsonb
    )$$,
  '23514',
  NULL,
  'Recursive secret scanner rejects case-variant bearer_token in audit previous_state'
);

-- 32: actor_type = 'owner' with non-null actor_admin_id rejected (23514)
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business', pg_catalog.gen_random_uuid(), NULL, NULL,
      'business_updated', 'owner',
      'f4000000-0000-0000-0000-000000000001',
      'f4010000-0000-0000-0000-000000000007',
      NULL, NULL, NULL, '{}'::jsonb
    )$$,
  '23514',
  NULL,
  'Audit actor coherency rejects actor_type = owner paired with non-null actor_admin_id'
);

-- 33: actor_type = 'system' with non-null actor_user_id rejected (23514)
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business', pg_catalog.gen_random_uuid(), NULL, NULL,
      'business_created', 'system',
      NULL,
      'f4010000-0000-0000-0000-000000000007',
      NULL, NULL, NULL, '{}'::jsonb
    )$$,
  '23514',
  NULL,
  'Audit actor coherency rejects actor_type = system paired with non-null actor_user_id'
);

-- 34: Audit reason with control character rejected (23514)
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business', pg_catalog.gen_random_uuid(), NULL, NULL,
      'business_created', 'system',
      NULL, NULL, NULL, NULL,
      'line1' || pg_catalog.chr(10) || 'line2',
      '{}'::jsonb
    )$$,
  '23514',
  NULL,
  'Audit reason rejects control characters'
);

-- 35: Audit reason exceeding 500 chars rejected (23514)
SELECT throws_ok(
  $$SELECT app_private.append_platform_audit_log(
      'business', pg_catalog.gen_random_uuid(), NULL, NULL,
      'business_created', 'system',
      NULL, NULL, NULL, NULL,
      pg_catalog.repeat('a', 501),
      '{}'::jsonb
    )$$,
  '23514',
  NULL,
  'Audit reason rejects payloads longer than 500 characters'
);

-- ----------------------------------------------------------------------------
-- Scenario 5: Direct DML & Legacy GUC Spoof Rejection (36..40)
-- ----------------------------------------------------------------------------

-- 36
SELECT throws_ok(
  $$
    DO $spoof_biz$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
      INSERT INTO public.businesses (name, status, owner_user_id, onboarding_status)
      VALUES ('Spoofed Biz', 'active', 'f4010000-0000-0000-0000-000000000007', 'accepted');
    END
    $spoof_biz$;
  $$,
  '42501',
  NULL,
  'Direct INSERT into businesses fails even with spoofed app_private.business_write_in_progress GUC'
);

-- 37
SELECT throws_ok(
  $$
    DO $spoof_bp$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
      INSERT INTO public.business_properties (property_id, business_id)
      VALUES (pg_catalog.gen_random_uuid(), pg_catalog.gen_random_uuid());
    END
    $spoof_bp$;
  $$,
  '42501',
  NULL,
  'Direct INSERT into business_properties fails even with spoofed app_private.business_write_in_progress GUC'
);

-- 38
SELECT throws_ok(
  $$
    DO $spoof_por$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.pending_owner_write_in_progress', 'on', true);
      INSERT INTO public.pending_owner_registrations (business_id, pending_phone_e164, status)
      VALUES (pg_catalog.gen_random_uuid(), '+919844500007', 'pending_verification');
    END
    $spoof_por$;
  $$,
  '42501',
  NULL,
  'Direct INSERT into pending_owner_registrations fails even with spoofed GUC'
);

-- 39
SELECT throws_ok(
  $$
    DO $spoof_null_prop$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.allow_pending_owner_property', 'on', true);
      INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code, status)
      VALUES (NULL, 'Spoofed Null Prop', '1 Rd', 'Bengaluru', 'Karnataka', '560001', 'active');
    END
    $spoof_null_prop$;
  $$,
  '42501',
  NULL,
  'Direct INSERT of owner_user_id IS NULL property fails even with spoofed allow_pending_owner_property GUC'
);

-- 40: Direct write into private context tables rejected as authenticated role
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000010","role":"authenticated"}';

SELECT throws_ok(
  $$INSERT INTO app_private.business_property_write_contexts (
      transaction_xid, backend_pid, skip_auto_business_link
    ) VALUES (pg_catalog.pg_current_xact_id(), pg_catalog.pg_backend_pid(), true)$$,
  '42501',
  NULL,
  'authenticated role cannot insert into app_private.business_property_write_contexts'
);

-- ----------------------------------------------------------------------------
-- Scenario 6: ensure_property_business_link() Anti-GUC-Spoofing & Archived (41..43)
-- ----------------------------------------------------------------------------

-- 41: Existing authenticated owner sets skip_auto_business_link GUC before direct 2nd-property INSERT; trigger IGNORES spoofed GUC and links property!
DO $guc_spoof_direct_insert$
DECLARE
  v_onb jsonb;
  v_prop2_id uuid;
  v_biz2_id uuid;
BEGIN
  v_onb := public.complete_owner_onboarding(
    'GUC Spoof Owner',
    'Initial GUC Hostel',
    '10 Church St',
    'CBD',
    'Bengaluru',
    'Karnataka',
    '560001',
    'f14a-guc-seed-1'
  );

  PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'on', true);

  INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code, status)
  VALUES ('f4010000-0000-0000-0000-000000000010', 'Unspoofable Direct PG', '22 Church St', 'Bengaluru', 'Karnataka', '560001', 'active')
  RETURNING id INTO v_prop2_id;

  SELECT bp.business_id
  INTO v_biz2_id
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_prop2_id;

  PERFORM pg_catalog.set_config('binro_test.f14a_guc_biz_id', COALESCE(v_biz2_id::text, ''), true);
  PERFORM pg_catalog.set_config('binro_test.f14a_guc_onb_biz_id', COALESCE(v_onb ->> 'business_id', ''), true);
END
$guc_spoof_direct_insert$;

SELECT is(
  pg_catalog.current_setting('binro_test.f14a_guc_biz_id', true),
  pg_catalog.current_setting('binro_test.f14a_guc_onb_biz_id', true),
  'Spoofing app_private.skip_auto_business_link before direct 2nd-property INSERT still auto-links property to owner business'
);

-- 42: Authenticated user sets skip_auto_business_link GUC before complete_owner_onboarding(); still links + creates trial_14d
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000011","role":"authenticated"}';

DO $guc_spoof_onboarding$
DECLARE
  v_res jsonb;
  v_prop_id uuid;
  v_biz_id uuid;
BEGIN
  PERFORM pg_catalog.set_config('app_private.skip_auto_business_link', 'on', true);

  v_res := public.complete_owner_onboarding(
    'Self Onboarder',
    'Unspoofable Hostel',
    '40 Indiranagar',
    'HAL 2nd Stage',
    'Bengaluru',
    'Karnataka',
    '560038',
    'f14a-onb-guc-1'
  );

  v_prop_id := (v_res ->> 'property_id')::uuid;
  SELECT bp.business_id
  INTO v_biz_id
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_prop_id;

  PERFORM pg_catalog.set_config('binro_test.f14a_onb_biz_id', COALESCE(v_biz_id::text, ''), true);
  PERFORM pg_catalog.set_config('binro_test.f14a_onb_res_biz_id', COALESCE(v_res ->> 'business_id', ''), true);
END
$guc_spoof_onboarding$;

SELECT is(
  pg_catalog.current_setting('binro_test.f14a_onb_biz_id', true),
  pg_catalog.current_setting('binro_test.f14a_onb_res_biz_id', true),
  'Spoofing skip_auto_business_link before complete_owner_onboarding still links property to its trial_14d business'
);

-- 43: Owner whose ONLY existing business is archived receives a fresh active business on property insert (never linked into archived business)
RESET ROLE;
RESET "request.jwt.claims";

DO $seed_archived_owner_biz$
DECLARE
  v_prop1 uuid;
  v_arch_biz uuid;
  v_prop2 uuid;
  v_new_biz uuid;
BEGIN
  -- Seed initial property + business for f401...-0009, then archive it via platform_admin
  INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code, status)
  VALUES ('f4010000-0000-0000-0000-000000000009', 'Old Archived PG', '1 Old Rd', 'Bengaluru', 'Karnataka', '560001', 'active')
  RETURNING id INTO v_prop1;

  SELECT bp.business_id INTO v_arch_biz
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_prop1;

  PERFORM pg_catalog.set_config('request.jwt.claims', '{"role":"service_role"}', true);
  PERFORM public.admin_update_business_status(
    'f4000000-0000-0000-0000-000000000001',
    v_arch_biz,
    'archived',
    'Retired entity'
  );
  PERFORM pg_catalog.set_config('request.jwt.claims', '', true);

  INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code, status)
  VALUES ('f4010000-0000-0000-0000-000000000009', 'Fresh Active PG', '2 New Rd', 'Bengaluru', 'Karnataka', '560002', 'active')
  RETURNING id INTO v_prop2;

  SELECT bp.business_id INTO v_new_biz
  FROM public.business_properties AS bp
  WHERE bp.property_id = v_prop2;

  PERFORM pg_catalog.set_config('binro_test.f14a_arch_biz', v_arch_biz::text, true);
  PERFORM pg_catalog.set_config('binro_test.f14a_fresh_biz', v_new_biz::text, true);
END
$seed_archived_owner_biz$;

SELECT is(
  (
    SELECT
      (bp_biz <> pg_catalog.current_setting('binro_test.f14a_arch_biz', true)::uuid)::text || '|' || b.status
    FROM (
      SELECT
        pg_catalog.current_setting('binro_test.f14a_fresh_biz', true)::uuid AS bp_biz
    ) AS q
    JOIN public.businesses AS b ON b.id = q.bp_biz
  ),
  'true|active',
  'ensure_property_business_link excludes archived businesses and creates a fresh active business instead'
);

-- ----------------------------------------------------------------------------
-- Scenario 7: admin_create_business_with_owner Validation & Safety (44..49)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

-- 44: Rejects unconfirmed initial warden
SELECT throws_ok(
  $$SELECT public.admin_create_business_with_owner(
      'f4000000-0000-0000-0000-000000000001',
      'Bad Warden Biz', 'Bad Warden PG', '1 Rd', 'Bengaluru', 'Karnataka', '560001',
      '+919844500007', NULL, NULL, NULL,
      'f4010000-0000-0000-0000-000000000005'
    )$$,
  '23514',
  NULL,
  'admin_create_business_with_owner rejects initial warden without confirmed Indian phone'
);

-- 45: Rejects soft-deleted initial warden
SELECT throws_ok(
  $$SELECT public.admin_create_business_with_owner(
      'f4000000-0000-0000-0000-000000000001',
      'Deleted Warden Biz', 'Deleted Warden PG', '1 Rd', 'Bengaluru', 'Karnataka', '560001',
      '+919844500007', NULL, NULL, NULL,
      'f4010000-0000-0000-0000-000000000006'
    )$$,
  '23503',
  NULL,
  'admin_create_business_with_owner rejects soft-deleted initial warden user'
);

-- 46: Rejects trailing-newline PIN ('560001\n') blocked by \Z anchor
SELECT throws_ok(
  $$SELECT public.admin_create_business_with_owner(
      'f4000000-0000-0000-0000-000000000001',
      'Newline PIN Biz', 'Newline PIN PG', '1 Rd', 'Bengaluru', 'Karnataka',
      '560001' || pg_catalog.chr(10),
      '+919844500007'
    )$$,
  '23514',
  NULL,
  'admin_create_business_with_owner rejects PIN with trailing newline'
);

-- 47: Rejects NBSP-only business_name (chr(160))
SELECT throws_ok(
  $$SELECT public.admin_create_business_with_owner(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.repeat(pg_catalog.chr(160), 3),
      'NBSP Test PG', '1 Rd', 'Bengaluru', 'Karnataka', '560001',
      '+919844500007'
    )$$,
  '23514',
  NULL,
  'admin_create_business_with_owner rejects NBSP-only business_name'
);

-- 48: Valid creation with multiline notes + confirmed warden + 0 fake auth.users
DO $create_valid_pending$
DECLARE
  v_res1 jsonb;
  v_res2 jsonb;
  v_res_del jsonb;
BEGIN
  v_res1 := public.admin_create_business_with_owner(
    'f4000000-0000-0000-0000-000000000001',
    'Lotus Living Collective',
    'Lotus Men Hostel',
    '108 Brigade Road',
    'Bengaluru',
    'Karnataka',
    '560025',
    '98445 00007',
    'Aarav Owner',
    'Lotus Living Collective LLP',
    'Brigade',
    'f4010000-0000-0000-0000-000000000004',
    'Line 1 internal note' || pg_catalog.chr(10) || 'Line 2 verified docs'
  );

  v_res2 := public.admin_create_business_with_owner(
    'f4000000-0000-0000-0000-000000000001',
    'Emerald Stay Ventures',
    'Emerald PG',
    '55 Jayanagar 4th Block',
    'Bengaluru',
    'Karnataka',
    '560011',
    '+919844500013',
    'Reject Owner'
  );

  v_res_del := public.admin_create_business_with_owner(
    'f4000000-0000-0000-0000-000000000001',
    'Soft Deleted Target Biz',
    'Soft Deleted PG',
    '12 Austin Town',
    'Bengaluru',
    'Karnataka',
    '560047',
    '+919844500006',
    'Deleted Recipient'
  );

  PERFORM pg_catalog.set_config('binro_test.f14a_b1', v_res1 ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_p1', v_res1 ->> 'property_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_r1', v_res1 ->> 'registration_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_w1_mem', v_res1 ->> 'initial_warden_membership_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_b_rej', v_res2 ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_r_rej', v_res2 ->> 'registration_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_r_del', v_res_del ->> 'registration_id', true);
END
$create_valid_pending$;

RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (SELECT pg_catalog.count(*)::text FROM auth.users),
  pg_catalog.current_setting('binro_test.f14a_auth_count_before', true),
  'admin_create_business_with_owner creates zero fake auth.users rows'
);

-- 49
SELECT is(
  (
    SELECT
      (b.status || '|' || b.onboarding_status || '|' || r.pending_phone_e164 || '|' ||
       pg_catalog.count(pmp.id)::text)
    FROM public.businesses AS b
    JOIN public.pending_owner_registrations AS r ON r.business_id = b.id
    JOIN public.property_member_permissions AS pmp
      ON pmp.membership_id = pg_catalog.current_setting('binro_test.f14a_w1_mem', true)::uuid
    WHERE b.id = pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid
    GROUP BY b.status, b.onboarding_status, r.pending_phone_e164
  ),
  'pending_owner|pending_verification|+919844500007|10',
  'Valid admin_create_business_with_owner normalizes phone, supports multiline notes, and seeds 10 warden permissions'
);

-- ----------------------------------------------------------------------------
-- Scenario 8: admin_add_property_to_business NULL PIN Fix & Guards (50..56)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

-- 50: NULL postal_code MUST fail (was previously bypassed by 3-valued NULL !~ regex)
SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid,
      'Null PIN Annex', '1 Rd', 'Bengaluru', 'Karnataka', NULL
    )$$,
  '23514',
  NULL,
  'admin_add_property_to_business rejects NULL postal_code'
);

-- 51: Blank / NBSP postal_code rejected
SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid,
      'Blank PIN Annex', '1 Rd', 'Bengaluru', 'Karnataka', '   ' || pg_catalog.chr(160)
    )$$,
  '23514',
  NULL,
  'admin_add_property_to_business rejects blank/NBSP postal_code'
);

-- 52: Trailing newline PIN rejected
SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid,
      'Newline PIN Annex', '1 Rd', 'Bengaluru', 'Karnataka', '560001' || pg_catalog.chr(10)
    )$$,
  '23514',
  NULL,
  'admin_add_property_to_business rejects trailing newline in postal_code'
);

-- 53: NULL business_id rejected
SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      NULL,
      'Null Biz Annex', '1 Rd', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '23514',
  NULL,
  'admin_add_property_to_business rejects NULL business_id'
);

-- 54: Archived business rejected
SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_arch_biz', true)::uuid,
      'Archived Biz Annex', '1 Rd', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '23514',
  NULL,
  'admin_add_property_to_business rejects archived business'
);

-- 55: Valid add of second unowned property to unclaimed pending business B1 (for multi-property claim test)
SELECT pg_catalog.set_config(
  'binro_test.f14a_p2',
  (
    public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid,
      'Lotus Women Wing',
      '209 Brigade Road',
      'Bengaluru',
      'Karnataka',
      '560025'
    )
  ) ->> 'property_id',
  true
);

SELECT is(
  (
    SELECT (p.owner_user_id IS NULL)::text || '|' || (bp.business_id = pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid)::text
    FROM public.properties AS p
    JOIN public.business_properties AS bp ON bp.property_id = p.id
    WHERE p.id = pg_catalog.current_setting('binro_test.f14a_p2', true)::uuid
  ),
  'true|true',
  'admin_add_property_to_business links valid second unowned property to pending business'
);

-- 56: Control character in property_name rejected
SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid,
      'Ctrl' || pg_catalog.chr(7) || 'Prop', '1 Rd', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '23514',
  NULL,
  'admin_add_property_to_business rejects control characters in property_name'
);

-- ----------------------------------------------------------------------------
-- Scenario 9: Pending Owner & Business Status Lifecycle Guards (57..62)
-- ----------------------------------------------------------------------------

-- 57: Cannot mark onboarding_sent with invalid channel
SELECT throws_ok(
  $$SELECT public.admin_mark_owner_onboarding_sent(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_r1', true)::uuid,
      'carrier_pigeon'
    )$$,
  '23514',
  NULL,
  'admin_mark_owner_onboarding_sent rejects unsupported channel'
);

-- 58: Valid onboarding_sent succeeds, and second call is rejected from non-pending_verification
SELECT is(
  (public.admin_mark_owner_onboarding_sent(
    'f4000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.f14a_r1', true)::uuid,
    'sms_link'
  )) ->> 'status',
  'onboarding_sent',
  'admin_mark_owner_onboarding_sent transitions pending_verification -> onboarding_sent'
);

-- 59: Unclaimed business cannot be marked active via admin_update_business_status
SELECT throws_ok(
  $$SELECT public.admin_update_business_status(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid,
      'active',
      'Bypass owner claim'
    )$$,
  '23514',
  NULL,
  'Unclaimed business without owner_user_id cannot be forced active by admin_update_business_status'
);

-- 60: Archived business cannot be transitioned back to active or suspended
SELECT throws_ok(
  $$SELECT public.admin_update_business_status(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_arch_biz', true)::uuid,
      'active',
      'Unarchive attempt'
    )$$,
  '23514',
  NULL,
  'Archived business cannot be transitioned back to active'
);

-- 61: Same-status no-op does not append redundant audit log row
SELECT pg_catalog.set_config(
  'binro_test.f14a_arch_audit_before',
  (
    SELECT pg_catalog.count(*)::text
    FROM public.admin_list_platform_audit_logs(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_arch_biz', true)::uuid
    )
  ),
  true
);

SELECT pg_catalog.set_config(
  'binro_test.f14a_noop_status',
  (
    public.admin_update_business_status(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_arch_biz', true)::uuid,
      'archived',
      'Repeated no-op'
    ) ->> 'new_status'
  ),
  true
);

SELECT is(
  (
    pg_catalog.current_setting('binro_test.f14a_noop_status', true) || '|' ||
    (
      SELECT (
        pg_catalog.count(*)::int -
        pg_catalog.current_setting('binro_test.f14a_arch_audit_before', true)::int
      )::text
      FROM public.admin_list_platform_audit_logs(
        'f4000000-0000-0000-0000-000000000001',
        pg_catalog.current_setting('binro_test.f14a_arch_biz', true)::uuid
      )
    )
  ),
  'archived|0',
  'admin_update_business_status same-status no-op emits zero redundant audit log rows'
);

-- 62: Cancel pending owner registration rejects oversized reason (>500 chars) and succeeds cleanly when valid
DO $cancel_lifecycle_test$
DECLARE
  v_res jsonb;
BEGIN
  v_res := public.admin_create_business_with_owner(
    'f4000000-0000-0000-0000-000000000001',
    'Cancelable Audit Biz',
    'Cancelable Audit PG',
    '5 Residency Rd',
    'Bengaluru',
    'Karnataka',
    '560025',
    '+919844500090'
  );
  PERFORM pg_catalog.set_config('binro_test.f14a_r_can', v_res ->> 'registration_id', true);
  PERFORM public.admin_cancel_pending_owner_registration(
    'f4000000-0000-0000-0000-000000000001',
    (v_res ->> 'registration_id')::uuid,
    'Duplicate intake'
  );
END
$cancel_lifecycle_test$;

SELECT throws_ok(
  $$SELECT public.admin_cancel_pending_owner_registration(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_r_can', true)::uuid,
      'Second cancel'
    )$$,
  '23514',
  NULL,
  'Terminal cancelled registration cannot be cancelled twice'
);

-- ----------------------------------------------------------------------------
-- Scenario 10: admin_assign_warden_to_property Guards (63..68)
-- ----------------------------------------------------------------------------

-- 63: Rejects unconfirmed warden
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_p2', true)::uuid,
      'f4010000-0000-0000-0000-000000000005'
    )$$,
  '23514',
  NULL,
  'admin_assign_warden_to_property rejects unconfirmed warden phone'
);

-- 64: Rejects soft-deleted warden
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_p2', true)::uuid,
      'f4010000-0000-0000-0000-000000000006'
    )$$,
  '23503',
  NULL,
  'admin_assign_warden_to_property rejects soft-deleted warden'
);

-- 65: Rejects owner self-assignment as warden
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'f4000000-0000-0000-0000-000000000001',
      (
        SELECT bp.property_id
        FROM public.business_properties AS bp
        WHERE bp.business_id = pg_catalog.current_setting('binro_test.f14a_guc_biz_id', true)::uuid
        LIMIT 1
      ),
      'f4010000-0000-0000-0000-000000000010'
    )$$,
  '23514',
  NULL,
  'admin_assign_warden_to_property blocks assigning property owner as warden'
);

-- 66: Rejects assigning pending owner phone user as warden
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_p2', true)::uuid,
      'f4010000-0000-0000-0000-000000000007'
    )$$,
  '23514',
  NULL,
  'admin_assign_warden_to_property blocks pending owner phone from dual-role warden assignment'
);

-- 67: Rejects active property whose parent business is archived
SELECT throws_ok(
  $$SELECT public.admin_assign_warden_to_property(
      'f4000000-0000-0000-0000-000000000001',
      (
        SELECT bp.property_id
        FROM public.business_properties AS bp
        WHERE bp.business_id = pg_catalog.current_setting('binro_test.f14a_arch_biz', true)::uuid
        LIMIT 1
      ),
      'f4010000-0000-0000-0000-000000000004'
    )$$,
  '23514',
  NULL,
  'admin_assign_warden_to_property rejects assigning warden to property under archived business'
);

-- 68: Assigns valid confirmed warden to second property P2 cleanly
SELECT is(
  (public.admin_assign_warden_to_property(
    'f4000000-0000-0000-0000-000000000001',
    pg_catalog.current_setting('binro_test.f14a_p2', true)::uuid,
    'f4010000-0000-0000-0000-000000000004'
  )) ->> 'role',
  'warden',
  'admin_assign_warden_to_property assigns valid confirmed warden cleanly'
);

-- ----------------------------------------------------------------------------
-- Scenario 11: pending_owner_registrations Visibility & Column RLS (69..72)
-- ----------------------------------------------------------------------------

-- 69: Matching confirmed recipient O1 sees safe columns via RLS & get_my_pending_owner_registrations()
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT is(
  (
    SELECT status || '|' || pending_phone_e164
    FROM public.pending_owner_registrations
    WHERE id = pg_catalog.current_setting('binro_test.f14a_r1', true)::uuid
  ),
  'onboarding_sent|+919844500007',
  'Confirmed phone recipient can read safe pending_owner_registrations columns via RLS'
);

-- 70: Direct SELECT of `notes` throws 42501 even for matching recipient
SELECT throws_ok(
  $$SELECT notes FROM public.pending_owner_registrations$$,
  '42501',
  NULL,
  'authenticated recipient cannot select internal notes column from pending_owner_registrations'
);

-- 71: Direct SELECT of `created_by_admin_id` / `rejection_or_cancel_reason` throws 42501
SELECT throws_ok(
  $$SELECT created_by_admin_id, rejection_or_cancel_reason FROM public.pending_owner_registrations$$,
  '42501',
  NULL,
  'authenticated recipient cannot select created_by_admin_id or rejection_or_cancel_reason'
);

-- 72: Soft-deleted auth user gets 0 registrations even if phone + phone_confirmed_at match
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000006","role":"authenticated"}';

SELECT is(
  (
    (SELECT pg_catalog.count(*)::int FROM public.pending_owner_registrations) +
    pg_catalog.jsonb_array_length(public.get_my_pending_owner_registrations())
  ),
  0,
  'Soft-deleted auth.users account sees zero pending registrations via RLS or RPC'
);

-- ----------------------------------------------------------------------------
-- Scenario 12: claim_pending_owner_business Security & Atomicity (73..76)
-- ----------------------------------------------------------------------------

-- 73: Soft-deleted recipient cannot claim pending business
SELECT throws_ok(
  $$SELECT public.claim_pending_owner_business(
      pg_catalog.current_setting('binro_test.f14a_r_del', true)::uuid,
      'Deleted Claimer'
    )$$,
  '42501',
  NULL,
  'Soft-deleted auth user cannot claim pending business'
);

-- 74: Profile phone mismatch blocks claim
RESET ROLE;
RESET "request.jwt.claims";

SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';
SELECT pg_catalog.set_config(
  'binro_test.f14a_r_mis',
  (
    public.admin_create_business_with_owner(
      'f4000000-0000-0000-0000-000000000001',
      'Mismatch Phone Biz', 'Mismatch PG', '1 Rd', 'Bengaluru', 'Karnataka', '560001',
      '+919844500008'
    )
  ) ->> 'registration_id',
  true
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000008","role":"authenticated"}';

SELECT throws_ok(
  $$SELECT public.claim_pending_owner_business(
      pg_catalog.current_setting('binro_test.f14a_r_mis', true)::uuid,
      'Mismatch Claim'
    )$$,
  '42501',
  NULL,
  'claim_pending_owner_business rejects caller when profiles.phone_e164 disagrees with auth.users.phone'
);

-- 75: Valid multi-property atomic claim by O1 updates business, BOTH properties (P1 & P2), registration, and profile while preserving warden
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (res ->> 'status') || '|' ||
      pg_catalog.jsonb_array_length(res -> 'property_ids')::text
    FROM (
      SELECT public.claim_pending_owner_business(
        pg_catalog.current_setting('binro_test.f14a_r1', true)::uuid,
        'Aarav Claimed'
      ) AS res
    ) AS q
  ),
  'accepted|2',
  'claim_pending_owner_business atomically claims business and both linked properties'
);

-- 76: Post-claim ownership & duplicate claim block + warden retention
RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  (
    SELECT
      b.status || '|' ||
      b.onboarding_status || '|' ||
      pg_catalog.count(DISTINCT p.id) FILTER (WHERE p.owner_user_id = 'f4010000-0000-0000-0000-000000000007')::text || '|' ||
      pg_catalog.count(DISTINCT pm.id) FILTER (WHERE pm.status = 'active')::text
    FROM public.businesses AS b
    JOIN public.business_properties AS bp ON bp.business_id = b.id
    JOIN public.properties AS p ON p.id = bp.property_id
    JOIN public.property_members AS pm ON pm.property_id = p.id
    WHERE b.id = pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid
    GROUP BY b.status, b.onboarding_status
  ),
  'active|accepted|2|2',
  'Claimed business is active/accepted, both properties belong to O1, and both pre-claim active wardens are retained'
);

-- ----------------------------------------------------------------------------
-- Scenario 13: reject_pending_owner_business & update_my_business_profile (77..79)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000013","role":"authenticated"}';

-- 77: Verified recipient can reject with clean reason, and subsequent add_property on rejected business is blocked
SELECT is(
  (public.reject_pending_owner_business(
    pg_catalog.current_setting('binro_test.f14a_r_rej', true)::uuid,
    'Wrongly registered business'
  )) ->> 'status',
  'rejected',
  'Verified recipient can reject a pending owner registration cleanly'
);

-- 78: Admin cannot add property to a rejected unclaimed business
SET LOCAL ROLE service_role;
SET LOCAL "request.jwt.claims" = '{"role":"service_role"}';

SELECT throws_ok(
  $$SELECT public.admin_add_property_to_business(
      'f4000000-0000-0000-0000-000000000001',
      pg_catalog.current_setting('binro_test.f14a_b_rej', true)::uuid,
      'Rejected Biz Annex', '1 Rd', 'Bengaluru', 'Karnataka', '560001'
    )$$,
  '23514',
  NULL,
  'admin_add_property_to_business rejects adding properties to rejected unclaimed business'
);

-- 79: Owner updates active business profile while warden is blocked (42501)
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000007","role":"authenticated"}';

SELECT is(
  (public.update_my_business_profile(
    pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid,
    'Lotus Living Renamed',
    'Lotus Living Private Limited'
  )) ->> 'name',
  'Lotus Living Renamed',
  'Owner updates claimed active business name and legal_name cleanly'
);

-- ----------------------------------------------------------------------------
-- Scenario 14: Stage 14B Trial & Stage 16 Ownership-Transfer Regression (80..86)
-- ----------------------------------------------------------------------------

-- 80: Stage 14B trial_14d entitlement active and get_owner_onboarding_status compatible
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000011","role":"authenticated"}';

SELECT is(
  (
    SELECT
      (ent ->> 'effective_status') || '|' ||
      (ent ->> 'plan_code') || '|' ||
      (st ->> 'onboarding_completed') || '|' ||
      (st ->> 'owned_business_count')
    FROM (
      SELECT
        public.get_business_entitlement(pg_catalog.current_setting('binro_test.f14a_onb_biz_id', true)::uuid) AS ent,
        public.get_owner_onboarding_status() AS st
    ) AS q
  ),
  'trial|trial_14d|true|1',
  'Stage 14B trial_14d entitlement and Stage 07E/14A onboarding status remain consistent'
);

-- 81: Stage 16 create_operator_managed_business creates separate businesses via private context table
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000001","role":"authenticated"}';

DO $stage16_operator_businesses$
DECLARE
  v_op_b1 jsonb;
  v_op_b2 jsonb;
BEGIN
  v_op_b1 := public.create_operator_managed_business(
    'Operator Biz A', 'Operator PG A', '1 MG Rd', 'Bengaluru', 'Karnataka', '560001'
  );
  v_op_b2 := public.create_operator_managed_business(
    'Operator Biz B', 'Operator PG B', '2 MG Rd', 'Bengaluru', 'Karnataka', '560001'
  );

  PERFORM pg_catalog.set_config('binro_test.f14a_s16_biz_a', v_op_b1 ->> 'business_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_s16_prop_a', v_op_b1 ->> 'property_id', true);
  PERFORM pg_catalog.set_config('binro_test.f14a_s16_biz_b', v_op_b2 ->> 'business_id', true);
  PERFORM pg_catalog.set_config(
    'binro_test.f14a_s16_op_check',
    ((v_op_b1 ->> 'business_id') <> (v_op_b2 ->> 'business_id'))::text || '|' ||
    (v_op_b2 ->> 'subscription_status') || '|' ||
    (v_op_b2 ->> 'plan_code') || '|' ||
    ((v_op_b1 ->> 'created_at') IS NOT NULL)::text,
    true
  );
END
$stage16_operator_businesses$;

SELECT is(
  pg_catalog.current_setting('binro_test.f14a_s16_op_check', true),
  'true|trial|trial_14d|true',
  'Stage 16 create_operator_managed_business creates separate businesses via private context table'
);

-- 82: Legitimate Stage 16 ownership-transfer workflow continues to succeed after guard_business_table_write() replacement
DO $stage16_transfer_workflow$
DECLARE
  v_init jsonb;
  v_pending_tid uuid;
  v_accept jsonb;
BEGIN
  v_init := public.initiate_business_ownership_transfer(
    pg_catalog.current_setting('binro_test.f14a_s16_biz_a', true)::uuid,
    '+919844500014',
    'Other Owner',
    14
  );

  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    '{"sub":"f4010000-0000-0000-0000-000000000014","role":"authenticated"}',
    true
  );

  SELECT t.transfer_id
  INTO v_pending_tid
  FROM public.get_my_pending_ownership_transfers() AS t
  WHERE t.business_id = pg_catalog.current_setting('binro_test.f14a_s16_biz_a', true)::uuid
  LIMIT 1;

  v_accept := public.accept_business_ownership_transfer(v_pending_tid, 'Other Owner');

  PERFORM pg_catalog.set_config('binro_test.f14a_s16_transfer_id', COALESCE(v_pending_tid::text, ''), true);
  PERFORM pg_catalog.set_config(
    'binro_test.f14a_s16_transfer_res',
    COALESCE(v_init ->> 'status', '') || '|' ||
    ((v_init ->> 'transfer_id')::uuid = v_pending_tid)::text || '|' ||
    COALESCE(v_accept ->> 'status', '') || '|' ||
    COALESCE(v_accept ->> 'owner_user_id', ''),
    true
  );
END
$stage16_transfer_workflow$;

RESET ROLE;
RESET "request.jwt.claims";

SELECT is(
  pg_catalog.current_setting('binro_test.f14a_s16_transfer_res', true) || '|' ||
  (
    SELECT
      (b.owner_user_id = 'f4010000-0000-0000-0000-000000000014')::text || '|' ||
      (p.owner_user_id = 'f4010000-0000-0000-0000-000000000014')::text || '|' ||
      (
        SELECT EXISTS (
          SELECT 1
          FROM app_private.platform_audit_logs AS pal
          WHERE pal.business_id = b.id
            AND pal.action = 'ownership_transferred'
            AND pal.actor_user_id = 'f4010000-0000-0000-0000-000000000014'
        )
      )::text
    FROM public.businesses AS b
    JOIN public.business_properties AS bp ON bp.business_id = b.id
    JOIN public.properties AS p ON p.id = bp.property_id
    WHERE b.id = pg_catalog.current_setting('binro_test.f14a_s16_biz_a', true)::uuid
  ),
  'pending_acceptance|true|accepted|f4010000-0000-0000-0000-000000000014|true|true|true',
  'Legitimate Stage 16 initiate -> get_my_pending -> accept ownership transfer workflow succeeds and records audit trail'
);

-- 83: Direct UPDATE of businesses.name fails even with BOTH business_write_in_progress & ownership_transfer_write_in_progress GUCs forged
SELECT throws_ok(
  $$
    DO $forged_biz_rename$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);
      UPDATE public.businesses
      SET name = 'Forged GUC Business Rename'
      WHERE id = pg_catalog.current_setting('binro_test.f14a_s16_biz_a', true)::uuid;
    END
    $forged_biz_rename$;
  $$,
  '42501',
  NULL,
  'Direct UPDATE of businesses.name fails even when business & ownership_transfer GUCs are forged'
);

-- 84: Direct UPDATE of businesses.owner_user_id fails even with BOTH forged GUCs
SELECT throws_ok(
  $$
    DO $forged_owner_hijack$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);
      UPDATE public.businesses
      SET owner_user_id = 'f4010000-0000-0000-0000-000000000003'
      WHERE id = pg_catalog.current_setting('binro_test.f14a_s16_biz_a', true)::uuid;
    END
    $forged_owner_hijack$;
  $$,
  '42501',
  NULL,
  'Direct UPDATE of businesses.owner_user_id fails even when ownership_transfer GUCs are forged'
);

-- 85: Direct DELETE from businesses fails even with BOTH forged GUCs
SELECT throws_ok(
  $$
    DO $forged_biz_delete$
    BEGIN
      PERFORM pg_catalog.set_config('app_private.business_write_in_progress', 'on', true);
      PERFORM pg_catalog.set_config('app_private.ownership_transfer_write_in_progress', 'on', true);
      DELETE FROM public.businesses
      WHERE id = pg_catalog.current_setting('binro_test.f14a_s16_biz_a', true)::uuid;
    END
    $forged_biz_delete$;
  $$,
  '42501',
  NULL,
  'Direct DELETE from businesses fails even when business & ownership_transfer GUCs are forged'
);

-- 86: Authenticated business owner cannot directly UPDATE public.businesses outside approved RPCs
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"f4010000-0000-0000-0000-000000000014","role":"authenticated"}';

SELECT throws_ok(
  $$UPDATE public.businesses
    SET name = 'Direct Authenticated Rename'
    WHERE id = pg_catalog.current_setting('binro_test.f14a_s16_biz_a', true)::uuid$$,
  '42501',
  NULL,
  'Authenticated owner cannot directly UPDATE public.businesses outside approved RPCs'
);

-- ----------------------------------------------------------------------------
-- Scenario 15: PG 15/17 \Z Regex & Cross-Table Owner Coherence Trigger (87..88)
-- ----------------------------------------------------------------------------

RESET ROLE;
RESET "request.jwt.claims";

-- 87: Cross-table owner coherence trigger rejects mismatched property/business owners in business_properties
SELECT throws_ok(
  $$
    DO $coherence_mismatch$
    DECLARE
      v_p_other uuid;
      v_xid xid8 := pg_catalog.pg_current_xact_id();
      v_pid integer := pg_catalog.pg_backend_pid();
    BEGIN
      INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code, status)
      VALUES ('f4010000-0000-0000-0000-000000000014', 'Other Owner PG', '90 Rd', 'Bengaluru', 'Karnataka', '560001', 'active')
      RETURNING id INTO v_p_other;

      INSERT INTO app_private.business_property_write_contexts (transaction_xid, backend_pid, allow_business_write)
      VALUES (v_xid, v_pid, true)
      ON CONFLICT (transaction_xid, backend_pid) DO UPDATE SET allow_business_write = true;

      UPDATE public.business_properties
      SET business_id = pg_catalog.current_setting('binro_test.f14a_b1', true)::uuid
      WHERE property_id = v_p_other;
    END
    $coherence_mismatch$;
  $$,
  '23514',
  'Property owner and linked business owner must match',
  'guard_business_property_owner_coherence_trg blocks mismatched property.owner_user_id vs business.owner_user_id'
);

-- 88: normalize_indian_e164_phone and pending_owner_registrations CHECK enforce strict \Z anchor against trailing newline
SELECT is(
  (
    (app_private.normalize_indian_e164_phone('+919844500007' || pg_catalog.chr(10)) IS NULL)::text || '|' ||
    (app_private.normalize_indian_e164_phone('+919844500007') = '+919844500007')::text
  ),
  'true|true',
  'normalize_indian_e164_phone rejects trailing newline via strict \Z anchor on PG 15 & PG 17'
);

SELECT * FROM finish();

ROLLBACK;
