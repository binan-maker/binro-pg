-- ============================================================================
-- BinRo PG — Stage 07E / 07E.1 pgTAP Tests: Owner Onboarding & Hardening
-- ============================================================================
-- Verifies:
--   1. Internal app_private.owner_onboarding_submissions table, RLS, and zero
--      effective privileges (SELECT/INSERT/UPDATE/DELETE) for PUBLIC, anon,
--      and authenticated.
--   2. Non-recursive app_private.caller_owns_any_property() helper metadata,
--      REVOKE PUBLIC/anon, GRANT authenticated, and non-spoofable behavior.
--   3. RPC security attributes (SECURITY INVOKER vs SECURITY DEFINER,
--      OWNER TO postgres, SET search_path = '', REVOKE PUBLIC/anon,
--      GRANT EXECUTE TO authenticated) and unchanged Stage 02 public columns.
--   4. Unauthenticated (anon) and missing-sub rejections (42501) on both RPCs.
--   5. Prevention of first-property direct-insert bypass via
--      properties_insert_owner while preserving existing multi-property owner
--      creation and enforcing complete_owner_onboarding() for first property.
--   6. Active warden isolation: wardens cannot insert properties, mutate
--      employer properties, or appear as onboarded owners.
--   7. Atomic profile/property/submission persistence (including timezone =
--      'Asia/Kolkata'), idempotent replay with exact property_id equality,
--      payload mismatch rejection (23514), and duplicate onboarding denial.
--   8. Server-side validation: NULL/empty/oversized idempotency keys,
--      whitespace-only & control-whitespace inputs (\t, \n, \r), field length
--      boundaries, Indian PIN bounds, NULL optional locality, and F5 phone
--      synchronization preference without NULL overwrite.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(88);

-- ----------------------------------------------------------------------------
-- 1. Schema, Helper, RLS & RPC Security Metadata (1..13)
-- ----------------------------------------------------------------------------

-- 1
SELECT has_table(
  'app_private',
  'owner_onboarding_submissions',
  'app_private.owner_onboarding_submissions table exists'
);

-- 2
SELECT ok(
  (
    SELECT c.relrowsecurity
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app_private'
      AND c.relname = 'owner_onboarding_submissions'
  ),
  'RLS is enabled on app_private.owner_onboarding_submissions'
);

-- 3
SELECT is(
  (
    SELECT
      pg_catalog.has_table_privilege('public', 'app_private.owner_onboarding_submissions', 'SELECT')
      OR pg_catalog.has_table_privilege('public', 'app_private.owner_onboarding_submissions', 'INSERT')
      OR pg_catalog.has_table_privilege('public', 'app_private.owner_onboarding_submissions', 'UPDATE')
      OR pg_catalog.has_table_privilege('public', 'app_private.owner_onboarding_submissions', 'DELETE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.owner_onboarding_submissions', 'SELECT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.owner_onboarding_submissions', 'INSERT')
      OR pg_catalog.has_table_privilege('anon', 'app_private.owner_onboarding_submissions', 'UPDATE')
      OR pg_catalog.has_table_privilege('anon', 'app_private.owner_onboarding_submissions', 'DELETE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.owner_onboarding_submissions', 'SELECT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.owner_onboarding_submissions', 'INSERT')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.owner_onboarding_submissions', 'UPDATE')
      OR pg_catalog.has_table_privilege('authenticated', 'app_private.owner_onboarding_submissions', 'DELETE')
  ),
  false,
  'app_private.owner_onboarding_submissions grants zero SELECT/INSERT/UPDATE/DELETE privileges to PUBLIC, anon, or authenticated'
);

-- 4
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text || '|' ||
      p.pronargs::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'caller_owns_any_property'
  ),
  'true|postgres|true|0',
  'app_private.caller_owns_any_property is zero-arg SECURITY DEFINER owned by postgres with empty search_path'
);

-- 5
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('public', 'app_private.caller_owns_any_property()', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'app_private.caller_owns_any_property()', 'EXECUTE')
  ),
  false,
  'app_private.caller_owns_any_property revokes EXECUTE from PUBLIC and anon'
);

-- 6
SELECT is(
  (
    SELECT pg_catalog.has_function_privilege('authenticated', 'app_private.caller_owns_any_property()', 'EXECUTE')
  ),
  true,
  'app_private.caller_owns_any_property grants EXECUTE to authenticated'
);

-- 6a
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text || '|' ||
      p.pronargs::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app_private'
      AND p.proname = 'caller_onboarding_property_id'
  ),
  'true|postgres|true|0',
  'app_private.caller_onboarding_property_id is zero-arg SECURITY DEFINER owned by postgres with empty search_path'
);

-- 6b
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('public', 'app_private.caller_onboarding_property_id()', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'app_private.caller_onboarding_property_id()', 'EXECUTE')
  ),
  false,
  'app_private.caller_onboarding_property_id revokes EXECUTE from PUBLIC and anon'
);

-- 6c
SELECT is(
  (
    SELECT pg_catalog.has_function_privilege('authenticated', 'app_private.caller_onboarding_property_id()', 'EXECUTE')
  ),
  true,
  'app_private.caller_onboarding_property_id grants EXECUTE to authenticated'
);

-- 7
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'get_owner_onboarding_status'
  ),
  'false|postgres|true',
  'get_owner_onboarding_status is SECURITY INVOKER owned by postgres with empty search_path'
);

-- 8
SELECT is(
  (
    SELECT
      p.prosecdef::text || '|' ||
      p.proowner::regrole::text || '|' ||
      EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(p.proconfig) AS cfg
        WHERE cfg IN ('search_path=""', 'search_path=')
      )::text
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'complete_owner_onboarding'
  ),
  'true|postgres|true',
  'complete_owner_onboarding is SECURITY DEFINER owned by postgres with empty search_path'
);

-- 9
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('public', 'public.get_owner_onboarding_status()', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.get_owner_onboarding_status()', 'EXECUTE')
      OR pg_catalog.has_function_privilege('public', 'public.complete_owner_onboarding(text,text,text,text,text,text,text,text)', 'EXECUTE')
      OR pg_catalog.has_function_privilege('anon', 'public.complete_owner_onboarding(text,text,text,text,text,text,text,text)', 'EXECUTE')
  ),
  false,
  'Stage 07E RPCs revoke EXECUTE from PUBLIC and anon'
);

-- 10
SELECT is(
  (
    SELECT
      pg_catalog.has_function_privilege('authenticated', 'public.get_owner_onboarding_status()', 'EXECUTE')
      AND pg_catalog.has_function_privilege('authenticated', 'public.complete_owner_onboarding(text,text,text,text,text,text,text,text)', 'EXECUTE')
  ),
  true,
  'Stage 07E RPCs grant EXECUTE to authenticated'
);

-- 11
SELECT columns_are(
  'public',
  'profiles',
  ARRAY['id', 'full_name', 'phone_e164', 'created_at', 'updated_at'],
  'public.profiles columns remain unchanged'
);

-- 12
SELECT columns_are(
  'public',
  'properties',
  ARRAY[
    'id', 'owner_user_id', 'name', 'address_line', 'locality', 'city',
    'state', 'postal_code', 'country_code', 'timezone', 'currency_code',
    'status', 'created_at', 'updated_at'
  ],
  'public.properties columns remain unchanged'
);

-- 13
SELECT columns_are(
  'public',
  'property_members',
  ARRAY[
    'id', 'property_id', 'user_id', 'role', 'status',
    'invited_by', 'created_at', 'updated_at'
  ],
  'public.property_members columns remain unchanged'
);

-- ----------------------------------------------------------------------------
-- 2. Fixture Users, Existing Property & Active Warden Setup
-- ----------------------------------------------------------------------------

INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  (
    '7e000000-0000-0000-0000-000000000001',
    'authenticated',
    'authenticated',
    '+919876500001',
    NULL,
    now(),
    now()
  ),
  (
    '7e000000-0000-0000-0000-000000000002',
    'authenticated',
    'authenticated',
    '+919876500002',
    '{"full_name":"Existing Owner"}'::jsonb,
    now(),
    now()
  ),
  (
    '7e000000-0000-0000-0000-000000000003',
    'authenticated',
    'authenticated',
    '+919876500003',
    NULL,
    now(),
    now()
  ),
  (
    '7e000000-0000-0000-0000-000000000004',
    'authenticated',
    'authenticated',
    '+919876500004',
    '{"full_name":"Active Warden"}'::jsonb,
    now(),
    now()
  ),
  (
    '7e000000-0000-0000-0000-000000000005',
    'authenticated',
    'authenticated',
    '+919876500005',
    NULL,
    now(),
    now()
  ),
  (
    '7e000000-0000-0000-0000-000000000006',
    'authenticated',
    'authenticated',
    '+919876500006',
    NULL,
    now(),
    now()
  );

INSERT INTO public.properties (id, owner_user_id, name, address_line, city, state, postal_code, created_at)
VALUES (
  '7e100000-0000-0000-0000-000000000002',
  '7e000000-0000-0000-0000-000000000002',
  'Existing Heritage PG',
  '22 MG Road',
  'Pune',
  'Maharashtra',
  '411001',
  now() - interval '1 day'
);

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES (
  '7e100000-0000-0000-0000-000000000002',
  '7e000000-0000-0000-0000-000000000004',
  'warden',
  'active',
  '7e000000-0000-0000-0000-000000000002'
);

-- ----------------------------------------------------------------------------
-- 3. Unauthenticated, Missing-Sub & Private Table Access Rejections (14..25)
-- ----------------------------------------------------------------------------

SET LOCAL ROLE anon;
SET LOCAL "request.jwt.claims" = '{}';

-- 14
SELECT throws_ok(
  $$SELECT public.get_owner_onboarding_status()$$,
  '42501',
  NULL,
  'anon cannot execute get_owner_onboarding_status'
);

-- 15
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Anon Owner', 'Anon PG', '12 Main St', NULL, 'Bengaluru', 'Karnataka', '560001', 'idem-anon')$$,
  '42501',
  NULL,
  'anon cannot execute complete_owner_onboarding'
);

-- 16
SELECT throws_ok(
  $$SELECT app_private.caller_owns_any_property()$$,
  '42501',
  NULL,
  'anon cannot execute app_private.caller_owns_any_property'
);

-- 16b
SELECT throws_ok(
  $$SELECT app_private.caller_onboarding_property_id()$$,
  '42501',
  NULL,
  'anon cannot execute app_private.caller_onboarding_property_id'
);

-- 17
SELECT throws_ok(
  $$SELECT count(*) FROM app_private.owner_onboarding_submissions$$,
  '42501',
  NULL,
  'anon cannot SELECT from app_private.owner_onboarding_submissions'
);

-- 18
SELECT throws_ok(
  $$INSERT INTO app_private.owner_onboarding_submissions (user_id, property_id, idempotency_key, request_hash) VALUES ('7e000000-0000-0000-0000-000000000001', '7e100000-0000-0000-0000-000000000002', 'anon-key', repeat('a', 64))$$,
  '42501',
  NULL,
  'anon cannot INSERT into app_private.owner_onboarding_submissions'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"role":"authenticated"}';

-- 19
SELECT throws_ok(
  $$SELECT public.get_owner_onboarding_status()$$,
  '42501',
  NULL,
  'authenticated call to get_owner_onboarding_status without JWT sub claim is rejected'
);

-- 20
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Missing Sub', 'No Sub PG', '12 Main St', NULL, 'Bengaluru', 'Karnataka', '560001', 'idem-nosub')$$,
  '42501',
  NULL,
  'authenticated call to complete_owner_onboarding without JWT sub claim is rejected'
);

-- 21
SELECT is(
  (SELECT app_private.caller_owns_any_property()),
  false,
  'app_private.caller_owns_any_property returns false when JWT sub is missing'
);

-- 21b
SELECT is(
  (SELECT app_private.caller_onboarding_property_id()),
  NULL::uuid,
  'app_private.caller_onboarding_property_id returns NULL when JWT sub is missing'
);

-- 22
SELECT throws_ok(
  $$SELECT count(*) FROM app_private.owner_onboarding_submissions$$,
  '42501',
  NULL,
  'authenticated user cannot SELECT from app_private.owner_onboarding_submissions'
);

-- 23
SELECT throws_ok(
  $$INSERT INTO app_private.owner_onboarding_submissions (user_id, property_id, idempotency_key, request_hash) VALUES ('7e000000-0000-0000-0000-000000000001', '7e100000-0000-0000-0000-000000000002', 'auth-key', repeat('a', 64))$$,
  '42501',
  NULL,
  'authenticated user cannot INSERT into app_private.owner_onboarding_submissions'
);

-- 24
SELECT throws_ok(
  $$UPDATE app_private.owner_onboarding_submissions SET idempotency_key = 'tampered'$$,
  '42501',
  NULL,
  'authenticated user cannot UPDATE app_private.owner_onboarding_submissions'
);

-- 25
SELECT throws_ok(
  $$DELETE FROM app_private.owner_onboarding_submissions$$,
  '42501',
  NULL,
  'authenticated user cannot DELETE from app_private.owner_onboarding_submissions'
);

-- ----------------------------------------------------------------------------
-- 4. Direct-Insert Bypass Prevention & New Owner Onboarding (26..38)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"7e000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 26
SELECT is(
  (SELECT (public.get_owner_onboarding_status() ->> 'onboarding_completed')::boolean),
  false,
  'New authenticated user requires onboarding'
);

-- 27
SELECT is(
  (SELECT (public.get_owner_onboarding_status() ->> 'owned_property_count')::int),
  0,
  'New authenticated user has zero owned properties'
);

-- 28
SELECT is(
  (SELECT app_private.caller_owns_any_property()),
  false,
  'app_private.caller_owns_any_property returns false for un-onboarded user'
);

-- 29
SELECT throws_ok(
  $$INSERT INTO public.properties (owner_user_id, name) VALUES ('7e000000-0000-0000-0000-000000000001', 'Bypass Direct PG')$$,
  '42501',
  NULL,
  'Un-onboarded authenticated user cannot directly insert their first property'
);

-- 30
SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM public.properties WHERE owner_user_id = '7e000000-0000-0000-0000-000000000001')::text
      || '|' ||
      (public.get_owner_onboarding_status() ->> 'onboarding_completed')
  ),
  '0|false',
  'Blocked direct first-property insert creates zero properties and keeps onboarding incomplete'
);

-- 31
WITH onboarded AS (
  SELECT public.complete_owner_onboarding(
    '  Ramesh Sharma  ',
    '  Sri Sai Residency PG  ',
    '  14, 2nd Cross, Tavarekere Main Road  ',
    '  Koramangala  ',
    '  Bengaluru  ',
    '  Karnataka  ',
    '560029',
    'onboard-key-1'
  ) AS payload
)
SELECT is(
  (
    SELECT
      (payload ->> 'user_id') || '|' ||
      (payload ->> 'full_name') || '|' ||
      (payload ->> 'property_name') || '|' ||
      (payload ->> 'city') || '|' ||
      (payload ->> 'state') || '|' ||
      (payload ->> 'postal_code') || '|' ||
      (payload ->> 'country_code') || '|' ||
      (payload ->> 'currency_code') || '|' ||
      (payload ->> 'onboarding_completed') || '|' ||
      (payload ->> 'idempotent_replay')
    FROM onboarded
  ),
  '7e000000-0000-0000-0000-000000000001|Ramesh Sharma|Sri Sai Residency PG|Bengaluru|Karnataka|560029|IN|INR|true|false',
  'complete_owner_onboarding succeeds for un-onboarded user and returns trimmed canonical payload'
);

-- 32
SELECT is(
  (SELECT full_name || '|' || phone_e164 FROM public.profiles WHERE id = '7e000000-0000-0000-0000-000000000001'),
  'Ramesh Sharma|+919876500001',
  'public.profiles.full_name is persisted atomically while preserving normalized phone_e164'
);

-- 33
SELECT is(
  (
    SELECT
      name || '|' || address_line || '|' || locality || '|' || city || '|' || state || '|' ||
      postal_code || '|' || country_code || '|' || timezone || '|' || currency_code || '|' || status
    FROM public.properties
    WHERE owner_user_id = '7e000000-0000-0000-0000-000000000001'
  ),
  'Sri Sai Residency PG|14, 2nd Cross, Tavarekere Main Road|Koramangala|Bengaluru|Karnataka|560029|IN|Asia/Kolkata|INR|active',
  'First property is persisted in public.properties with Asia/Kolkata timezone and India/INR defaults'
);

-- 34
SELECT is(
  (
    SELECT
      (public.get_owner_onboarding_status() ->> 'onboarding_completed') || '|' ||
      (public.get_owner_onboarding_status() ->> 'owned_property_count') || '|' ||
      (public.get_owner_onboarding_status() ->> 'first_property_name')
  ),
  'true|1|Sri Sai Residency PG',
  'get_owner_onboarding_status reflects completed onboarding and first property'
);

-- 35
SELECT is(
  (SELECT app_private.caller_owns_any_property()),
  true,
  'app_private.caller_owns_any_property returns true after onboarding completes'
);

RESET ROLE;

-- 36
SELECT is(
  (
    SELECT
      (SELECT count(*)::int FROM app_private.owner_onboarding_submissions WHERE user_id = '7e000000-0000-0000-0000-000000000001')::text
      || '|' ||
      (
        SELECT (s.property_id = pr.id)::text || '|' || s.idempotency_key
        FROM app_private.owner_onboarding_submissions AS s
        JOIN public.properties AS pr ON pr.owner_user_id = s.user_id
        WHERE s.user_id = '7e000000-0000-0000-0000-000000000001'
      )
  ),
  '1|true|onboard-key-1',
  'Exactly one onboarding submission record is persisted matching the created property and idempotency key'
);

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"7e000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- 37
SELECT lives_ok(
  $$INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code) VALUES ('7e000000-0000-0000-0000-000000000001', 'Sri Sai Annex PG', '18, 3rd Cross', 'Bengaluru', 'Karnataka', '560029')$$,
  'Newly onboarded owner can directly insert a second property through properties_insert_owner'
);

-- 38
SELECT is(
  (
    SELECT
      (public.get_owner_onboarding_status() ->> 'onboarding_completed') || '|' ||
      (public.get_owner_onboarding_status() ->> 'owned_property_count') || '|' ||
      (public.get_owner_onboarding_status() ->> 'first_property_name')
  ),
  'true|2|Sri Sai Residency PG',
  'Multi-property owner status stays completed with owned_property_count = 2 and deterministic first property'
);

-- ----------------------------------------------------------------------------
-- 5. Idempotency, Exact Property Replay & Duplicate Rejection (39..43)
-- ----------------------------------------------------------------------------

-- 39
WITH replay AS (
  SELECT public.complete_owner_onboarding(
    'Ramesh Sharma',
    'Sri Sai Residency PG',
    '14, 2nd Cross, Tavarekere Main Road',
    'Koramangala',
    'Bengaluru',
    'Karnataka',
    '560029',
    'onboard-key-1'
  ) AS payload
),
expected_first AS (
  SELECT (public.get_owner_onboarding_status() ->> 'first_property_id') AS id
)
SELECT is(
  (
    SELECT
      (replay.payload ->> 'idempotent_replay') || '|' ||
      (replay.payload ->> 'onboarding_completed') || '|' ||
      ((replay.payload ->> 'property_id') = expected_first.id)::text
    FROM replay, expected_first
  ),
  'true|true|true',
  'Idempotent replay returns idempotent_replay=true and the exact original property_id'
);

-- 40
SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE owner_user_id = '7e000000-0000-0000-0000-000000000001'),
  2,
  'Idempotent replay does not create an extra property'
);

-- 41
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Ramesh Sharma', 'Different PG Name', '14, 2nd Cross, Tavarekere Main Road', 'Koramangala', 'Bengaluru', 'Karnataka', '560029', 'onboard-key-1')$$,
  '23514',
  NULL,
  'Reusing idempotency key with different payload is rejected'
);

-- 42
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Ramesh Sharma', 'Duplicate PG', '99 Another Road', NULL, 'Bengaluru', 'Karnataka', '560034', 'onboard-key-2')$$,
  '23514',
  NULL,
  'Duplicate onboarding submission with a new idempotency key is rejected'
);

-- 43
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Ramesh Sharma', 'Duplicate PG', '99 Another Road', NULL, 'Bengaluru', 'Karnataka', '560034', NULL)$$,
  '23514',
  NULL,
  'Calling complete_owner_onboarding with NULL idempotency key is rejected'
);

-- ----------------------------------------------------------------------------
-- 6. Existing Pre-Stage-07E Owner Eligibility & Multi-Property Flow (44..47)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"7e000000-0000-0000-0000-000000000002","role":"authenticated"}';

-- 44
SELECT is(
  (
    SELECT
      (public.get_owner_onboarding_status() ->> 'onboarding_completed') || '|' ||
      (public.get_owner_onboarding_status() ->> 'owned_property_count') || '|' ||
      (public.get_owner_onboarding_status() ->> 'first_property_id')
  ),
  'true|1|7e100000-0000-0000-0000-000000000002',
  'Existing pre-Stage-07E owner reports completed onboarding without re-onboarding'
);

-- 45
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Existing Owner', 'Second PG via Onboarding', '22 MG Road', NULL, 'Pune', 'Maharashtra', '411001', 'existing-owner-attempt')$$,
  '23514',
  NULL,
  'Existing owner cannot invoke complete_owner_onboarding to create a duplicate first property'
);

-- 46
SELECT lives_ok(
  $$INSERT INTO public.properties (owner_user_id, name, address_line, city, state, postal_code) VALUES ('7e000000-0000-0000-0000-000000000002', 'Existing Heritage Annex', '24 MG Road', 'Pune', 'Maharashtra', '411001')$$,
  'Existing pre-Stage-07E owner can still directly insert a second property'
);

-- 47
SELECT is(
  (
    SELECT
      (public.get_owner_onboarding_status() ->> 'onboarding_completed') || '|' ||
      (public.get_owner_onboarding_status() ->> 'owned_property_count') || '|' ||
      (public.get_owner_onboarding_status() ->> 'first_property_id')
  ),
  'true|2|7e100000-0000-0000-0000-000000000002',
  'Existing owner multi-property count increments to 2 while keeping deterministic first_property_id'
);

-- ----------------------------------------------------------------------------
-- 7. Active Warden Isolation & Non-Owner Verification (48..52)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"7e000000-0000-0000-0000-000000000004","role":"authenticated"}';

-- 48
SELECT is(
  (
    SELECT
      (public.get_owner_onboarding_status() ->> 'onboarding_completed') || '|' ||
      (public.get_owner_onboarding_status() ->> 'owned_property_count') || '|' ||
      (public.get_owner_onboarding_status() ->> 'active_warden_membership_count')
  ),
  'false|0|1',
  'Active warden reports onboarding_completed=false, owned_property_count=0, active_warden_membership_count=1'
);

-- 49
SELECT is(
  (SELECT app_private.caller_owns_any_property()),
  false,
  'app_private.caller_owns_any_property returns false for an active warden'
);

-- 50
SELECT throws_ok(
  $$INSERT INTO public.properties (owner_user_id, name) VALUES ('7e000000-0000-0000-0000-000000000004', 'Warden Direct PG')$$,
  '42501',
  NULL,
  'Active warden cannot directly insert a property'
);

-- 51
SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE owner_user_id = '7e000000-0000-0000-0000-000000000004'),
  0,
  'Active warden owns zero properties after denied direct insert'
);

-- 52
WITH warden_update AS (
  UPDATE public.properties
  SET name = 'Warden Tampered PG'
  WHERE id = '7e100000-0000-0000-0000-000000000002'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM warden_update),
  0,
  'Active warden cannot update employer property'
);

-- ----------------------------------------------------------------------------
-- 8. Server-Side Validation, Control-Whitespace & Rollback Checks (53..74)
-- ----------------------------------------------------------------------------

SET LOCAL "request.jwt.claims" = '{"sub":"7e000000-0000-0000-0000-000000000003","role":"authenticated"}';

-- 53
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', NULL)$$,
  '23514',
  NULL,
  'NULL idempotency key is rejected'
);

-- 54
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', '   ')$$,
  '23514',
  NULL,
  'Whitespace-only idempotency key is rejected'
);

-- 55
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', E'\t\n\r')$$,
  '23514',
  NULL,
  'Control-whitespace idempotency key is rejected'
);

-- 56
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', repeat('k', 129))$$,
  '23514',
  NULL,
  'Idempotency key exceeding 128 characters is rejected'
);

-- 57
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', 'val-1')$$,
  '23514',
  NULL,
  'Empty owner full_name is rejected'
);

-- 58
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding(E'\t\n', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', 'val-2')$$,
  '23514',
  NULL,
  'Control-whitespace owner full_name is rejected'
);

-- 59
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding(repeat('A', 121), 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', 'val-3')$$,
  '23514',
  NULL,
  'Owner full_name exceeding 120 characters is rejected'
);

-- 60
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', '   ', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', 'val-4')$$,
  '23514',
  NULL,
  'Whitespace-only property name is rejected'
);

-- 61
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', repeat('P', 121), '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '560029', 'val-5')$$,
  '23514',
  NULL,
  'Property name exceeding 120 characters is rejected'
);

-- 62
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', E'\r\n\t', NULL, 'Bengaluru', 'Karnataka', '560029', 'val-6')$$,
  '23514',
  NULL,
  'Control-whitespace address_line is rejected'
);

-- 63
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', repeat('R', 241), NULL, 'Bengaluru', 'Karnataka', '560029', 'val-7')$$,
  '23514',
  NULL,
  'Address exceeding 240 characters is rejected'
);

-- 64
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', E'\t', 'Bengaluru', 'Karnataka', '560029', 'val-8')$$,
  '23514',
  NULL,
  'Control-whitespace locality is rejected'
);

-- 65
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', repeat('L', 121), 'Bengaluru', 'Karnataka', '560029', 'val-9')$$,
  '23514',
  NULL,
  'Locality exceeding 120 characters is rejected'
);

-- 66
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, '', 'Karnataka', '560029', 'val-10')$$,
  '23514',
  NULL,
  'Empty city is rejected'
);

-- 67
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, repeat('C', 121), 'Karnataka', '560029', 'val-11')$$,
  '23514',
  NULL,
  'City exceeding 120 characters is rejected'
);

-- 68
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', E'\n', '560029', 'val-12')$$,
  '23514',
  NULL,
  'Control-whitespace state is rejected'
);

-- 69
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', repeat('S', 121), '560029', 'val-13')$$,
  '23514',
  NULL,
  'State exceeding 120 characters is rejected'
);

-- 70
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '56002', 'val-14')$$,
  '23514',
  NULL,
  '5-digit Indian PIN code is rejected'
);

-- 71
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '5600291', 'val-15')$$,
  '23514',
  NULL,
  '7-digit Indian PIN code is rejected'
);

-- 72
SELECT throws_ok(
  $$SELECT public.complete_owner_onboarding('Valid Name', 'Valid PG', '10 Residency Rd', NULL, 'Bengaluru', 'Karnataka', '000000', 'val-16')$$,
  '23514',
  NULL,
  'Leading-zero Indian PIN code is rejected'
);

-- 73
SELECT is(
  (
    SELECT (pf.full_name IS NULL)::text || '|' || (SELECT count(*)::int FROM public.properties WHERE owner_user_id = '7e000000-0000-0000-0000-000000000003')::text
    FROM public.profiles AS pf
    WHERE pf.id = '7e000000-0000-0000-0000-000000000003'
  ),
  'true|0',
  'Rejected onboarding attempts leave profiles.full_name NULL and create zero properties atomically'
);

-- 74
SELECT is(
  (
    SELECT (
      public.complete_owner_onboarding(
        repeat('N', 120),
        repeat('P', 120),
        repeat('A', 240),
        NULL,
        repeat('C', 120),
        repeat('S', 120),
        '110001',
        repeat('k', 128)
      ) ->> 'onboarding_completed'
    )
  ),
  'true',
  'Max boundary lengths (120/120/240/128), valid PIN, and NULL optional locality succeed'
);

-- 74b
SELECT is(
  (
    SELECT (locality IS NULL)::text
    FROM public.properties
    WHERE owner_user_id = '7e000000-0000-0000-0000-000000000003'
  ),
  'true',
  'Persisted boundary-length property preserves NULL optional locality'
);

-- ----------------------------------------------------------------------------
-- 9. F5 Phone Sync Preference & Cross-User / Membership Isolation (75..82)
-- ----------------------------------------------------------------------------

RESET ROLE;

-- Case A (user ...0005): stale profile phone is updated to newer verified auth.users phone.
UPDATE public.profiles
SET phone_e164 = '+919876500095'
WHERE id = '7e000000-0000-0000-0000-000000000005';

-- Case B (user ...0006): auth.users.phone becomes NULL while profile holds valid phone -> must not overwrite with NULL.
UPDATE auth.users
SET phone = NULL
WHERE id = '7e000000-0000-0000-0000-000000000006';

UPDATE public.profiles
SET phone_e164 = '+919876500006'
WHERE id = '7e000000-0000-0000-0000-000000000006';

SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"7e000000-0000-0000-0000-000000000005","role":"authenticated"}';

DO $$
BEGIN
  PERFORM public.complete_owner_onboarding(
    'Phone Sync Owner A',
    'Phone Sync PG A',
    '12 Cross Rd',
    NULL,
    'Bengaluru',
    'Karnataka',
    '560001',
    'phone-sync-5'
  );
END $$;

-- 75
SELECT is(
  (SELECT phone_e164 FROM public.profiles WHERE id = '7e000000-0000-0000-0000-000000000005'),
  '+919876500005',
  'complete_owner_onboarding prefers current verified auth.users phone when available'
);

SET LOCAL "request.jwt.claims" = '{"sub":"7e000000-0000-0000-0000-000000000006","role":"authenticated"}';

DO $$
BEGIN
  PERFORM public.complete_owner_onboarding(
    'Phone Sync Owner B',
    'Phone Sync PG B',
    '14 Cross Rd',
    NULL,
    'Bengaluru',
    'Karnataka',
    '560002',
    'phone-sync-6'
  );
END $$;

-- 76
SELECT is(
  (SELECT phone_e164 FROM public.profiles WHERE id = '7e000000-0000-0000-0000-000000000006'),
  '+919876500006',
  'complete_owner_onboarding preserves valid existing phone_e164 when auth.users.phone is NULL'
);

-- 77
SELECT throws_ok(
  $$INSERT INTO public.properties (owner_user_id, name) VALUES ('7e000000-0000-0000-0000-000000000001', 'Spoofed Owner PG')$$,
  '42501',
  NULL,
  'Authenticated user cannot directly create a property owned by another user'
);

-- 78
SELECT throws_ok(
  $$INSERT INTO public.property_members (property_id, user_id, role, status) VALUES ('7e100000-0000-0000-0000-000000000002', '7e000000-0000-0000-0000-000000000006', 'warden', 'active')$$,
  '42501',
  NULL,
  'Authenticated user cannot directly add themselves as a warden on another owner property'
);

-- 79
SELECT throws_ok(
  $$INSERT INTO public.property_members (property_id, user_id, role, status) VALUES ('7e100000-0000-0000-0000-000000000002', '7e000000-0000-0000-0000-000000000006', 'owner', 'active')$$,
  '42501',
  NULL,
  'Authenticated user cannot assign themselves an owner role in property_members'
);

-- 80
WITH cross_update AS (
  UPDATE public.profiles
  SET full_name = 'Tampered Name'
  WHERE id = '7e000000-0000-0000-0000-000000000001'
  RETURNING 1
)
SELECT is(
  (SELECT count(*)::int FROM cross_update),
  0,
  'Authenticated user cannot update another user profile'
);

RESET ROLE;

-- 81
SELECT is(
  (
    SELECT count(*)::int
    FROM public.property_members AS pm
    WHERE pm.user_id = '7e000000-0000-0000-0000-000000000001'
  ),
  0,
  'Onboarded owner does not have duplicate warden row in property_members'
);

-- 82
SELECT is(
  (
    SELECT count(*)::int
    FROM public.properties AS pr
    WHERE pr.owner_user_id = '7e000000-0000-0000-0000-000000000001'
  ),
  2,
  'Cross-user checks and replay attempts leave owner ...0001 with exact 2 properties'
);

SELECT * FROM finish();
ROLLBACK;
