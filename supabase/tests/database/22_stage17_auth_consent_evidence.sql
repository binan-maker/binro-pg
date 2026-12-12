-- ============================================================================
-- BinRo PG — Stage 17 pgTAP Tests: Auth Consent Evidence & Verification
-- ============================================================================
-- Verifies:
--   1. Private tables (`app_private.auth_consent_write_contexts`,
--      `app_private.auth_consent_attempts`, `app_private.user_consent_records`)
--      exist, have RLS enabled, and grant zero privileges to PUBLIC (0::oid),
--      anon, authenticated, and service_role.
--   2. Public RPCs enforce exact least-privilege ACLs:
--      - `record_pre_auth_consent` granted ONLY to anon/authenticated (not PUBLIC)
--      - `link_verified_auth_consent` and `get_my_consent_records` revoked from
--        PUBLIC and anon, granted to authenticated.
--   3. Pre-auth validation rejects false/NULL consent, invalid Indian phones,
--      and invalid versions, while recording immutable server-timestamped rows.
--   4. Per-phone rate limiting blocks excessive bursts cleanly without leaking
--      account existence.
--   5. Post-OTP linking requires verified phone confirmation, matching phone,
--      and valid claim secret; supports idempotent replay; blocks cross-user
--      hijacking; and preserves strictly append-only historical records.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = extensions, public, pg_catalog;

SELECT plan(24);

-- ----------------------------------------------------------------------------
-- 1. Schema, RLS & Privilege Verification (1..8)
-- ----------------------------------------------------------------------------

-- 1
SELECT ok(
  (
    SELECT count(*) = 3 AND bool_and(c.relrowsecurity)
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app_private'
      AND c.relname IN (
        'auth_consent_write_contexts',
        'auth_consent_attempts',
        'user_consent_records'
      )
  ),
  'All 3 Stage 17 app_private consent tables exist with RLS enabled'
);

-- 2
SELECT ok(
  NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(c.relacl, pg_catalog.acldefault('r', c.relowner))
    ) AS acl
    WHERE n.nspname = 'app_private'
      AND c.relname IN (
        'auth_consent_write_contexts',
        'auth_consent_attempts',
        'user_consent_records'
      )
      AND acl.grantee = 0::oid
  ),
  'PUBLIC (grantee OID 0) has zero table privileges on Stage 17 consent tables'
);

-- 3
SELECT ok(
  NOT pg_catalog.has_table_privilege('anon', 'app_private.auth_consent_attempts', 'SELECT, INSERT, UPDATE, DELETE')
  AND NOT pg_catalog.has_table_privilege('anon', 'app_private.user_consent_records', 'SELECT, INSERT, UPDATE, DELETE')
  AND NOT pg_catalog.has_table_privilege('authenticated', 'app_private.auth_consent_attempts', 'SELECT, INSERT, UPDATE, DELETE')
  AND NOT pg_catalog.has_table_privilege('authenticated', 'app_private.user_consent_records', 'SELECT, INSERT, UPDATE, DELETE')
  AND NOT pg_catalog.has_table_privilege('service_role', 'app_private.auth_consent_attempts', 'SELECT, INSERT, UPDATE, DELETE')
  AND NOT pg_catalog.has_table_privilege('service_role', 'app_private.user_consent_records', 'SELECT, INSERT, UPDATE, DELETE'),
  'anon, authenticated, and service_role have zero direct privileges on consent tables'
);

-- 4
SELECT ok(
  NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL pg_catalog.aclexplode(
      COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
    ) AS acl
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'record_pre_auth_consent',
        'link_verified_auth_consent',
        'get_my_consent_records'
      )
      AND acl.grantee = 0::oid
  ),
  'PUBLIC (grantee OID 0) has zero EXECUTE privilege on Stage 17 consent RPCs'
);

-- 5
SELECT ok(
  pg_catalog.has_function_privilege(
    'anon',
    'public.record_pre_auth_consent(text, boolean, text, text, text, text)',
    'EXECUTE'
  )
  AND pg_catalog.has_function_privilege(
    'authenticated',
    'public.record_pre_auth_consent(text, boolean, text, text, text, text)',
    'EXECUTE'
  ),
  'record_pre_auth_consent is executable by anon and authenticated'
);

-- 6
SELECT ok(
  NOT pg_catalog.has_function_privilege(
    'anon',
    'public.link_verified_auth_consent(uuid, text)',
    'EXECUTE'
  )
  AND NOT pg_catalog.has_function_privilege(
    'anon',
    'public.get_my_consent_records()',
    'EXECUTE'
  )
  AND pg_catalog.has_function_privilege(
    'authenticated',
    'public.link_verified_auth_consent(uuid, text)',
    'EXECUTE'
  )
  AND pg_catalog.has_function_privilege(
    'authenticated',
    'public.get_my_consent_records()',
    'EXECUTE'
  ),
  'link_verified_auth_consent and get_my_consent_records are revoked from anon and granted to authenticated'
);

-- 7
SELECT ok(
  (
    SELECT count(*) = 3
      AND bool_and(p.prosecdef)
      AND bool_and('search_path=' = ANY(p.proconfig))
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'record_pre_auth_consent',
        'link_verified_auth_consent',
        'get_my_consent_records'
      )
  ),
  'All Stage 17 public RPCs are SECURITY DEFINER with fixed empty search_path'
);

-- 8
SELECT ok(
  (
    SELECT bool_and(p.proowner = (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres'))
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'record_pre_auth_consent',
        'link_verified_auth_consent',
        'get_my_consent_records'
      )
  ),
  'All Stage 17 public RPCs are owned by postgres'
);

-- ----------------------------------------------------------------------------
-- 2. Fixtures & Functional Verification (9..24)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  v_user_a uuid := 'aaaaaaaa-1701-4170-8170-aaaaaaaaaaa1';
  v_user_b uuid := 'bbbbbbbb-1702-4170-8170-bbbbbbbbbbb2';
  v_user_unconfirmed uuid := 'cccccccc-1703-4170-8170-ccccccccccc3';
BEGIN
  INSERT INTO auth.users (id, instance_id, aud, role, phone, phone_confirmed_at, created_at, updated_at)
  VALUES
    (v_user_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '919876500001', pg_catalog.now(), pg_catalog.now(), pg_catalog.now()),
    (v_user_b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '919876500002', pg_catalog.now(), pg_catalog.now(), pg_catalog.now()),
    (v_user_unconfirmed, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '919876500003', NULL, pg_catalog.now(), pg_catalog.now())
  ON CONFLICT (id) DO NOTHING;
END;
$$;

-- 9: Reject false consent acceptance
SET LOCAL ROLE anon;
SELECT throws_ok(
  $$SELECT public.record_pre_auth_consent('+919876500001', false, '2026-12-v1', '2026-12-v1', 'auth_otp_terms_privacy', 'android')$$,
  '23514',
  NULL,
  'record_pre_auth_consent rejects consent_accepted = false'
);

-- 10: Reject invalid non-Indian phone
SELECT throws_ok(
  $$SELECT public.record_pre_auth_consent('+14155550100', true, '2026-12-v1', '2026-12-v1', 'auth_otp_terms_privacy', 'android')$$,
  '23514',
  NULL,
  'record_pre_auth_consent rejects non-Indian phone number'
);

-- 11: Anon records pre-auth consent cleanly and receives consent_id + claim_secret
SELECT set_config('app.test_consent_1', (
  public.record_pre_auth_consent('+919876500001', true, '2026-12-v1', '2026-12-v1', 'auth_otp_terms_privacy', 'android')::text
), true);

SELECT ok(
  (pg_catalog.current_setting('app.test_consent_1')::jsonb ? 'consent_id')
  AND (pg_catalog.current_setting('app.test_consent_1')::jsonb ? 'claim_secret')
  AND ((pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'accepted_at') IS NOT NULL),
  'anon can record pre-auth consent and receives claim reference and server timestamp'
);
RESET ROLE;

-- 12: Raw claim_secret is NOT stored in plaintext in auth_consent_attempts
SELECT ok(
  (
    SELECT aca.claim_token_hash IS DISTINCT FROM (pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'claim_secret')
      AND pg_catalog.char_length(aca.claim_token_hash) = 64
    FROM app_private.auth_consent_attempts AS aca
    WHERE aca.id = (pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'consent_id')::uuid
  ),
  'Pre-auth consent table stores SHA-256 claim_token_hash only, never raw claim secret'
);

-- 13: Direct insert into consent table fails without trusted RPC write context
SELECT throws_ok(
  $$INSERT INTO app_private.auth_consent_attempts (phone_e164, consent_category, terms_version, privacy_version, consent_accepted, claim_token_hash, expires_at)
    VALUES ('+919876500001', 'auth_otp_terms_privacy', '2026-12-v1', '2026-12-v1', true, pg_catalog.repeat('a', 64), pg_catalog.now() + interval '10 minutes')$$,
  '42501',
  NULL,
  'Direct insertion into auth_consent_attempts is blocked without write context'
);

-- 14: Unconfirmed phone user cannot link consent
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', 'cccccccc-1703-4170-8170-ccccccccccc3', 'role', 'authenticated')::text, true);
SELECT throws_ok(
  $$SELECT public.link_verified_auth_consent(
      (pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'consent_id')::uuid,
      pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'claim_secret'
    )$$,
  '42501',
  NULL,
  'link_verified_auth_consent rejects user without phone_confirmed_at'
);

-- 15: Phone mismatch user (user B) cannot claim user A consent
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', 'bbbbbbbb-1702-4170-8170-bbbbbbbbbbb2', 'role', 'authenticated')::text, true);
SELECT throws_ok(
  $$SELECT public.link_verified_auth_consent(
      (pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'consent_id')::uuid,
      pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'claim_secret'
    )$$,
  '42501',
  NULL,
  'link_verified_auth_consent rejects user whose verified phone does not match consent phone'
);

-- 16: Wrong claim secret is rejected even for matching user A
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-1701-4170-8170-aaaaaaaaaaa1', 'role', 'authenticated')::text, true);
SELECT throws_ok(
  $$SELECT public.link_verified_auth_consent(
      (pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'consent_id')::uuid,
      'binro_cns_wrong_secret'
    )$$,
  '42501',
  NULL,
  'link_verified_auth_consent rejects mismatched claim secret'
);

-- 17: Valid matching user A + valid claim secret links consent cleanly
SELECT set_config('app.test_link_1', (
  public.link_verified_auth_consent(
    (pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'consent_id')::uuid,
    pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'claim_secret'
  )::text
), true);

SELECT ok(
  (pg_catalog.current_setting('app.test_link_1')::jsonb ->> 'auth_user_id') = 'aaaaaaaa-1701-4170-8170-aaaaaaaaaaa1'
  AND ((pg_catalog.current_setting('app.test_link_1')::jsonb ->> 'idempotent_replay')::boolean IS FALSE),
  'Verified user links matching pre-auth consent into immutable user_consent_records'
);

-- 18: Same user repeating link returns idempotent replay without duplicating row
SELECT ok(
  ((
    public.link_verified_auth_consent(
      (pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'consent_id')::uuid,
      pg_catalog.current_setting('app.test_consent_1')::jsonb ->> 'claim_secret'
    ) ->> 'idempotent_replay'
  )::boolean IS TRUE),
  'Repeating link_verified_auth_consent for same user returns idempotent_replay = true'
);

-- 19: get_my_consent_records returns caller own linked consent record
SELECT ok(
  (SELECT count(*) = 1 FROM public.get_my_consent_records()),
  'get_my_consent_records returns caller own consent record'
);

-- 20: User B sees zero records via get_my_consent_records
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', 'bbbbbbbb-1702-4170-8170-bbbbbbbbbbb2', 'role', 'authenticated')::text, true);
SELECT ok(
  (SELECT count(*) = 0 FROM public.get_my_consent_records()),
  'get_my_consent_records strictly isolates consent records per user'
);
RESET ROLE;

-- 21 & 22: Append-only immutability triggers block UPDATE and DELETE
SELECT throws_ok(
  $$UPDATE app_private.user_consent_records SET terms_version = 'tampered'$$,
  '42501',
  NULL,
  'user_consent_records blocks UPDATE via append-only trigger'
);

SELECT throws_ok(
  $$DELETE FROM app_private.auth_consent_attempts$$,
  '42501',
  NULL,
  'auth_consent_attempts blocks DELETE via append-only trigger'
);

-- 23: Per-phone burst rate limiting blocks 7th rapid attempt within 10 minutes
SET LOCAL ROLE anon;
DO $$
DECLARE
  v_i integer;
BEGIN
  FOR v_i IN 1..5 LOOP
    PERFORM public.record_pre_auth_consent('+919876500001', true, '2026-12-v1', '2026-12-v1', 'auth_otp_terms_privacy', 'android');
  END LOOP;
END;
$$;

SELECT throws_ok(
  $$SELECT public.record_pre_auth_consent('+919876500001', true, '2026-12-v1', '2026-12-v1', 'auth_otp_terms_privacy', 'android')$$,
  '42501',
  NULL,
  'record_pre_auth_consent rate-limits excessive per-phone attempts'
);

-- 24: Expired pre-auth attempt is rejected cleanly at link time
RESET ROLE;
SELECT set_config('app.test_consent_exp', (
  public.record_pre_auth_consent('+919876500002', true, '2026-12-v1', '2026-12-v1', 'auth_otp_terms_privacy', 'android')::text
), true);

ALTER TABLE app_private.auth_consent_attempts DISABLE TRIGGER guard_auth_consent_attempts_immutable_trg;
UPDATE app_private.auth_consent_attempts
SET expires_at = accepted_at + interval '1 second',
    accepted_at = pg_catalog.now() - interval '2 hours'
WHERE id = (pg_catalog.current_setting('app.test_consent_exp')::jsonb ->> 'consent_id')::uuid;
ALTER TABLE app_private.auth_consent_attempts ENABLE TRIGGER guard_auth_consent_attempts_immutable_trg;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', jsonb_build_object('sub', 'bbbbbbbb-1702-4170-8170-bbbbbbbbbbb2', 'role', 'authenticated')::text, true);
SELECT throws_ok(
  $$SELECT public.link_verified_auth_consent(
      (pg_catalog.current_setting('app.test_consent_exp')::jsonb ->> 'consent_id')::uuid,
      pg_catalog.current_setting('app.test_consent_exp')::jsonb ->> 'claim_secret'
    )$$,
  '23514',
  NULL,
  'link_verified_auth_consent rejects expired pre-auth consent attempts'
);
RESET ROLE;

SELECT * FROM finish();

ROLLBACK;
