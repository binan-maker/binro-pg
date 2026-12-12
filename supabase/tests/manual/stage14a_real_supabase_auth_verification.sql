-- ============================================================================
-- BinRo PG — Stage 14H Manual / Staging Verification Script (Scenario 16)
-- Real Supabase Auth (GoTrue OTP) + PostgREST HTTP + Admin Portal End-to-End
-- ============================================================================
-- PURPOSE:
--   Cleanly separated from `supabase/tests/database/*` pgTAP suites so local
--   `supabase test db` never requires GoTrue SMS OTP or live PostgREST HTTP.
--
-- PREREQUISITES:
--   - Target a STAGING / TEST Supabase project (NEVER run destructive or dummy
--     writes against live production customer data).
--   - Have `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
--     and an active `platform_admin` row in `app_private.internal_admins`.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Step 1 (SQL as postgres / SQL Editor on Staging): Verify Active platform_admin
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

-- Verify an active support_admin exists (or temporarily inspect role enforcement):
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
-- Step 2 (Shell / PostgREST + GoTrue HTTP Verification — Run in Staging Shell)
-- ----------------------------------------------------------------------------
/*
export SUPABASE_URL="https://<staging-project-ref>.supabase.co"
export SUPABASE_ANON_KEY="<staging-anon-key>"
export SUPABASE_SERVICE_ROLE_KEY="<staging-service-role-key>"
export PLATFORM_ADMIN_ID="<platform-admin-uuid-from-step-1>"
export SUPPORT_ADMIN_ID="<support-admin-uuid-from-step-1>"
export TEST_OWNER_PHONE="+919800014140"

# 16A. Confirm support_admin CANNOT call Stage 14A write RPCs even with service_role JWT:
curl -sS -i -X POST "$SUPABASE_URL/rest/v1/rpc/admin_create_business_with_owner" \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"p_admin_id\": \"$SUPPORT_ADMIN_ID\",
    \"p_business_name\": \"Blocked Support PG\",
    \"p_property_name\": \"Blocked Property\",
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
    \"p_business_name\": \"Staging Auth Audit Group\",
    \"p_property_name\": \"Staging Audit PG\",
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

# 16C. Real Supabase GoTrue SMS OTP Sign-In for Owner (+919800014140):
curl -sS -X POST "$SUPABASE_URL/auth/v1/otp" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"$TEST_OWNER_PHONE\"}"

# Enter received OTP code (or staging test OTP configured in Supabase Auth):
export OTP_CODE="<6-digit-otp>"
VERIFY_RES=$(curl -sS -X POST "$SUPABASE_URL/auth/v1/verify" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"phone\":\"$TEST_OWNER_PHONE\",\"token\":\"$OTP_CODE\",\"type\":\"sms\"}")
USER_JWT=$(echo "$VERIFY_RES" | node -pe "JSON.parse(require('fs').readFileSync(0,'utf8')).access_token")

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
-- Step 3 (SQL as postgres on Staging): Verify GoTrue User & Audit Log Integrity
-- ----------------------------------------------------------------------------
SELECT
  u.id,
  u.phone,
  u.phone_confirmed_at,
  u.deleted_at,
  b.id AS business_id,
  b.status AS business_status,
  b.onboarding_status,
  p.id AS property_id,
  p.owner_user_id AS property_owner_user_id
FROM auth.users AS u
JOIN public.businesses AS b ON b.owner_user_id = u.id
JOIN public.business_properties AS bp ON bp.business_id = b.id
JOIN public.properties AS p ON p.id = bp.property_id
WHERE u.phone = '+919800014140'
ORDER BY b.created_at DESC
LIMIT 5;

SELECT
  entity_type,
  action,
  actor_type,
  actor_admin_id,
  actor_user_id,
  previous_state,
  new_state,
  created_at
FROM app_private.platform_audit_logs
WHERE business_id IN (
  SELECT id FROM public.businesses WHERE name = 'Staging Auth Audit Group'
)
ORDER BY created_at ASC;
