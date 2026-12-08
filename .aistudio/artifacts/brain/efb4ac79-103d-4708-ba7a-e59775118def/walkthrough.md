# Security Summary

## Scope Audited
- Client application (`src/`): authentication and session handling, role-based route guards (`owner` vs `warden`), property-scoped state and invalidation bus, durable payment/replacement/deposit pending-operation recovery, CSV export formula sanitization, deep-link invitation token parsing, environment validation, and tenant mutation guards.
- Database migrations (`supabase/migrations/`, 15 files) and test suites (`supabase/tests/database/`, 11 files, 1,074 assertions) via static SQL inspection.
- Dependency tree (`bun audit`).
- Release configuration (`app.json`, `eas.json`, `.env.example`).

## Key Safeguards Verified
- Every public table (18/18) enables Row-Level Security.
- Every elevated database function (42/42) pins an explicit `search_path`.
- All 26 public RPC functions revoke default execution privileges from `PUBLIC` and `anon`, with zero `anon`/`public` grants across all migrations.
- `app_private` is excluded from exposed API schemas in `supabase/config.toml`.
- All 9 owner-only Expo Router screens are gated by `<Stack.Protected>` and in-screen owner checks.
- Client code contains zero `service_role` or secret keys, zero direct Supabase `.delete()` calls, zero direct client writes to `property_members` or financial ledger tables, zero floating-point currency math, and zero raw HTML execution sinks.
- CSV export neutralizes leading spreadsheet formula characters, formats currency from integer `BigInt` paise values, blocks export on truncated datasets, and excludes tenant phone numbers for wardens (and by default for owners).
- Deep-link invitation parsing enforces an explicit scheme allowlist (`binro-pg`, `https`, `http`), rejects control characters and whitespace, caps token length at 256 characters, and never echoes raw tokens in error messages.
- Environment loader enforces HTTPS (allowing HTTP only for local emulator/loopback addresses) and rejects secret/service-role keys.

## Findings & Actions
1. **Fixed — Missing cross-property validation in `setTenantStatus`:** Added `data.property_id !== propertyId` verification matching `createTenant` and `updateTenant`.
2. **Fixed — Missing tenant invalidation event publishing:** Wired `PropertyInvalidationBus` into `TenantController` so confirmed `createTenant`, `updateTenant`, and `setTenantStatus` updates invalidate cached dashboard and report views (preventing stale tenant name/phone data in exports and overview cards), while ignoring self-originated events in `TenantProviderBase`.
3. **Fixed — Property domain subscription alignment:** Added `'property'` to `targetDomains` in `HomeProviderBase`, `ReportsProviderBase`, and `FoundationOverviewCard`.
4. **Documented (Awaiting Approval — No New Migration Created) — Property archival concurrency race:** Client checks `tenant_stays`, `rent_agreements`, and `security_deposits` before updating `public.properties.status` to `'archived'`, but no database-side trigger or RPC serializes concurrent child activation against archival. Documented a proposed `BEFORE UPDATE OF status` trigger / owner-only `archive_property` RPC and database test plan in Section D.
5. **Documented — Direct owner `property_members.status` column update:** Preserved for backward compatibility with existing invitation database tests; status transition trigger still blocks invalid or terminal `revoked` transitions, though direct API updates bypass the RPC audit log table. Application code exclusively uses the audited RPCs.
6. **Documented — Transitive dev-tooling advisories:** `bun audit` reports 2 moderate advisories in `minimatch` used strictly inside build/lint tooling (`eslint`, `eslint-config-expo`, `@expo/fingerprint`), not bundled into the Android runtime.

## PoC Verification
- **Regression Unit Tests (`src/features/tenants/__tests__/stage_13_integration.test.ts`):**
  - Confirmed `createTenant`, `updateTenant`, and `setTenantStatus` emit `{ source: 'tenants', domains: ['tenants', 'home'], reason: 'confirmed' }` for the active `{ propertyId, userId }`.
  - Confirmed validation-rejected, backend-failed, cross-property-mismatched (`setTenantStatus`), and stale-context (property switch mid-flight) mutations publish zero invalidation events and reject cleanly.
  - Confirmed `attachPropertyInvalidationSubscriber` with `ignoreSources: ['tenants']` drops self-published events while continuing to react to external domain changes.
- **Database Runtime Execution:** Pending live Docker / Supabase CLI execution outside this environment (`supabase`, `docker`, `psql`, and `pg_prove` are unavailable in the container). Static inspection does not replace running `supabase migration up --local` and `supabase test db`.
