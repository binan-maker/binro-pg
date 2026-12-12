-- ============================================================================
-- BinRo PG — Stage 14H Manual / Staging Verification Script (Scenario 16)
-- Real Supabase Auth (GoTrue OTP) + PostgREST HTTP + Admin Portal End-to-End
-- ============================================================================
-- PURPOSE:
--   Cleanly separated from `supabase/tests/database/*` pgTAP suites so local
--   `supabase test db` never requires GoTrue SMS OTP or live PostgREST HTTP.
--
-- MANDATORY ENVIRONMENT & SAFETY REQUIREMENTS:
--   1. DISPOSABLE STAGING PROJECT ONLY:
--      - You MUST run this script ONLY against a dedicated, disposable staging
--        or sandbox Supabase project whose database can be wiped/reset safely.
--      - NEVER run any write, OTP sign-in, business creation, or cleanup step
--        against a production project or production customer data.
--   2. TESTER-CONTROLLED PHONE NUMBER ONLY:
--      - Replace `<tester-controlled-e164-phone>` with a real Indian mobile
--        number (+91[6-9]XXXXXXXXX) that you personally own/control (or a
--        pre-configured Supabase Auth staging test phone/OTP mapping) and can
--        receive SMS OTPs on during the test.
--      - Do NOT use arbitrary or real customer phone numbers.
--   3. CREDENTIALS:
--      - Have `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
--        and active `platform_admin` / `support_admin` rows in
--        `app_private.internal_admins` on that disposable staging project.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1 (SQL as postgres / SQL Editor on Disposable Staging): Inspect Admin IDs
-- ----------------------------------------------------------------------------
SELECT
  id AS admin_id,
  auth_user_id,
  admin_identifier,
  role,
  status
FROM app_private.internal_admins
WHERE status = 'active'
  AND role = 'platform_admin'
ORDER BY created_at ASC;

SELECT
  id AS support_admin_id,
  admin_identifier,
  role,
  status
FROM app_private.internal_admins
WHERE status = 'active'
  AND role = 'support_admin'
ORDER BY created_at ASC;

-- ----------------------------------------------------------------------------
-- Step 2 (Shell / PostgREST + GoTrue HTTP Verification — Disposable Staging)
-- ----------------------------------------------------------------------------
/*
export SUPABASE_URL="https://<disposable-staging-project-ref>.supabase.co"
export SUPABASE_ANON_KEY="<staging-anon-key>"
export SUPABASE_SERVICE_ROLE_KEY="<staging-service-role-key>"
export PLATFORM_ADMIN_ID="<platform-admin-uuid-from-step-1>"
export SUPPORT_ADMIN_ID="<support-admin-uuid-from-step-1>"

# MUST be a disposable/staging phone number controlled by the tester (+91[6-9]XXXXXXXXX):
export TEST_OWNER_PHONE="<tester-controlled-e164-phone>"

# 16A. Confirm support_admin CANNOT call Stage 14A write RPCs even with service_role JWT:
curl -sS -i -X POST "$SUPABASE_URL/rest/v1/rpc/admin_create_business_with_owner" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"p_admin_id\": \"$SUPPORT_ADMIN_ID\",
    \"p_business_name\": \"Blocked Support PG [STAGING-TEST]\",
    \"p_property_name\": \"Blocked Property [STAGING-TEST]\",
    \"p_address_line\": \"10 MG Road\",
    \"p_city\": \"Bengaluru\",
    \"p_state\": \"Karnataka\",
    \"p_postal_code\": \"560001\",
    \"p_pending_owner_phone\": \"$TEST_OWNER_PHONE\"
  }"
# Expected HTTP 403 / SQLSTATE 42501: Platform admin role is required...

# 16B. Confirm NULL postal_code fails cleanly in admin_add_property_to_business:
#      (First create valid pending business as platform_admin)
CREATE_RES=$(curl -sS -X POST "$SUPABASE_URL/rest/v1/rpc/admin_create_business_with_owner" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"p_admin_id\": \"$PLATFORM_ADMIN_ID\",
    \"p_business_name\": \"Staging Auth Audit Group [STAGING-TEST]\",
    \"p_property_name\": \"Staging Audit PG [STAGING-TEST]\",
    \"p_address_line\": \"42 Indiranagar\",
    \"p_city\": \"Bengaluru\",
    \"p_state\": \"Karnataka\",
    \"p_postal_code\": \"560038\",
    \"p_pending_owner_phone\": \"$TEST_OWNER_PHONE\",
    \"p_pending_owner_name\": \"Staging Test Owner\",
    \"p_notes\": \"Confidential internal staging note\"
  }")
echo "$CREATE_RES"
BIZ_ID=$(echo "$CREATE_RES" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).business_id")
PROP_ID=$(echo "$CREATE_RES" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).property_id")
REG_ID=$(echo "$CREATE_RES" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).registration_id")

curl -sS -i -X POST "$SUPABASE_URL/rest/v1/rpc/admin_add_property_to_business" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"p_admin_id\": \"$PLATFORM_ADMIN_ID\",
    \"p_business_id\": \"$BIZ_ID\",
    \"p_property_name\": \"Null PIN Reject Test\",
    \"p_address_line\": \"12 Church St\",
    \"p_city\": \"Bengaluru\",
    \"p_state\": \"Karnataka\",
    \"p_postal_code\": null
  }"
# Expected HTTP 400 / SQLSTATE 23514: postal_code must be a valid 6-digit Indian PIN code

# 16C. Real Supabase GoTrue SMS OTP Sign-In using the tester-controlled phone:
curl -sS -X POST "$SUPABASE_URL/auth/v1/otp" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"$TEST_OWNER_PHONE\"}"

# Enter the OTP received on your controlled device (or staging test OTP):
export OTP_CODE="<6-digit-otp>"
VERIFY_RES=$(curl -sS -X POST "$SUPABASE_URL/auth/v1/verify" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"$TEST_OWNER_PHONE\",\"token\":\"$OTP_CODE\",\"type\":\"sms\"}")
USER_JWT=$(echo "$VERIFY_RES" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).access_token")
USER_ID=$(echo "$VERIFY_RES" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).user.id")

# 16D. Confirm authenticated user JWT cannot call internal admin RPCs (HTTP 403 / 42501):
curl -sS -i -X POST "$SUPABASE_URL/rest/v1/rpc/admin_create_business_with_owner" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $USER_JWT" \
  -H "Content-Type: application/json" \
  -d "{\"p_admin_id\":\"$PLATFORM_ADMIN_ID\",\"p_business_name\":\"X\",\"p_property_name\":\"Y\",\"p_address_line\":\"Z\",\"p_city\":\"Bengaluru\",\"p_state\":\"Karnataka\",\"p_postal_code\":\"560001\",\"p_pending_owner_phone\":\"$TEST_OWNER_PHONE\"}"
# Expected HTTP 403 (permission denied for function admin_create_business_with_owner)

# 16E. Confirm column-level SELECT hardening via PostgREST HTTP API:
# Safe columns succeed (HTTP 200):
curl -sS -i "$SUPABASE_URL/rest/v1/pending_owner_registrations?select=id,business_id,pending_phone_e164,status" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $USER_JWT"

# Sensitive internal columns MUST fail (HTTP 403 / SQLSTATE 42501):
curl -sS -i "$SUPABASE_URL/rest/v1/pending_owner_registrations?select=id,notes,created_by_admin_id,rejection_or_cancel_reason" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $USER_JWT"

# 16F. Verified recipient reads safe RPC and claims pending business with real GoTrue JWT:
curl -sS -X POST "$SUPABASE_URL/rest/v1/rpc/get_my_pending_owner_registrations" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $USER_JWT" \
  -H "Content-Type: application/json" \
  -d "{}"

curl -sS -X POST "$SUPABASE_URL/rest/v1/rpc/claim_pending_owner_business" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $USER_JWT" \
  -H "Content-Type: application/json" \
  -d "{\"p_registration_id\":\"$REG_ID\",\"p_owner_full_name\":\"Staging Verified Owner\"}"
*/

-- ----------------------------------------------------------------------------
-- Step 3 (SQL as postgres on Disposable Staging): Inspect Created Test Records
-- ----------------------------------------------------------------------------
-- Replace `<tester-controlled-e164-phone>` with the exact $TEST_OWNER_PHONE used above.

SELECT
  u.id AS auth_user_id,
  u.phone,
  u.phone_confirmed_at,
  u.deleted_at,
  b.id AS business_id,
  b.name AS business_name,
  b.status AS business_status,
  b.onboarding_status,
  r.id AS registration_id,
  r.status AS registration_status,
  p.id AS property_id,
  p.owner_user_id AS property_owner_user_id
FROM auth.users AS u
LEFT JOIN public.businesses AS b ON b.owner_user_id = u.id
LEFT JOIN public.pending_owner_registrations AS r ON r.business_id = b.id
LEFT JOIN public.business_properties AS bp ON bp.business_id = b.id
LEFT JOIN public.properties AS p ON p.id = bp.property_id
WHERE u.phone = '<tester-controlled-e164-phone>'
ORDER BY b.created_at DESC NULLS LAST
LIMIT 20;

SELECT
  id AS registration_id,
  business_id,
  pending_phone_e164,
  status,
  claimed_by_user_id,
  created_at,
  accepted_at,
  cancelled_at
FROM public.pending_owner_registrations
WHERE pending_phone_e164 = '<tester-controlled-e164-phone>'
ORDER BY created_at DESC
LIMIT 20;

SELECT
  id AS audit_log_id,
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
  created_at
FROM app_private.platform_audit_logs
WHERE business_id IN (
  SELECT id
  FROM public.businesses
  WHERE name = 'Staging Auth Audit Group [STAGING-TEST]'
)
ORDER BY created_at ASC, id ASC;

-- ----------------------------------------------------------------------------
-- Step 4 (Safe Cleanup on Disposable Staging ONLY — NEVER RUN IN PRODUCTION)
-- ----------------------------------------------------------------------------
-- IMPORTANT SCHEMA INVARIANTS FOR CLEANUP:
--   1. `app_private.platform_audit_logs` is strictly append-only (enforced by
--      `guard_platform_audit_immutable_trg` which blocks UPDATE and DELETE).
--   2. `public.pending_owner_registrations`, `public.businesses`, and
--      `public.properties` are protected by write-context triggers against raw
--      DELETE/UPDATE outside approved RPCs, and hold `ON DELETE RESTRICT` FKs
--      to `auth.users(id)`.
--
-- Option A (Logical Deactivation / Safe Test Artifact Retirement on Staging):
--   Archive test businesses via `admin_update_business_status` (if claimed) or
--   cancel pending registrations via `admin_cancel_pending_owner_registration`
--   (if still unclaimed) so test entities remain inert and clearly audited:
/*
# If registration was NOT claimed (still pending_verification / onboarding_sent):
curl -sS -i -X POST "$SUPABASE_URL/rest/v1/rpc/admin_cancel_pending_owner_registration" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"p_admin_id\": \"$PLATFORM_ADMIN_ID\",
    \"p_registration_id\": \"$REG_ID\",
    \"p_reason\": \"Retire disposable staging verification fixture\"
  }"

# If registration WAS claimed (`$BIZ_ID` is active): archive business + property via admin RPCs:
curl -sS -i -X POST "$SUPABASE_URL/rest/v1/rpc/admin_update_business_status" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"p_admin_id\": \"$PLATFORM_ADMIN_ID\",
    \"p_business_id\": \"$BIZ_ID\",
    \"p_new_status\": \"archived\",
    \"p_reason\": \"Archive disposable staging verification business\"
  }"
*/
--
-- Option B (Full Teardown of Disposable Staging Environment — Recommended):
--   Because audit logs and historical business records are intentionally
--   immutable / restrict-protected, full removal of all test records
--   (`businesses`, `properties`, `pending_owner_registrations`,
--   `platform_audit_logs`, and the GoTrue `auth.users` OTP row) is performed
--   by wiping/resetting the disposable staging project (`supabase db reset` on
--   local/linked disposable staging, or deleting the temporary Supabase
--   staging project) after verification finishes.
--   Do NOT disable immutability triggers in production or shared environments.
