# BinRo PG — Stage 03 Report

## 1. Summary of Completed Work

Implemented **Stage 03 — Tenant & Occupancy Database Foundation (Phase 3)** on top of the completed Stage 02 (`20261129204500`), Stage 02A (`20261129210000`), and Stage 02A.1 (`20261129211500`) PostgreSQL/Supabase schema:

- Created `public.tenants` (tenant directory with optional non-unique normalized phone fields per **Decision B3** and zero Aadhaar/PAN/KYC columns per **Decision D1**).
- Created `public.tenant_stays` (occupancy and transfer lineage with partial unique indexes enforcing one active stay per bed and one active stay per tenant per **Decision C1**, plus composite same-property and declarative date-consistency FKs).
- Implemented `app_private.has_active_property_access(uuid)`, `app_private.normalize_tenant_phone_e164(text)`, and `app_private.lock_and_validate_stay_target(uuid, uuid, uuid)` (explicit `OWNER TO postgres` `SECURITY DEFINER` top-down `FOR SHARE` locking helper across `properties → buildings → floors → rooms → beds → tenants` preserving owner-only inventory writes).
- Implemented `SECURITY INVOKER` lifecycle and two-layer transfer guard triggers (`guard_bed_deactivation`, `guard_tenant_archival`, `guard_tenant_stay_insert`, `guard_tenant_stay_update`) plus `public.transfer_tenant_bed(uuid, uuid, date, text)` (`SECURITY DEFINER`, `OWNER TO postgres`).
- Added two pgTAP database test suites (`03` and `04`), a two-session `psql` concurrency verification runbook, and synchronized architecture/decision/schema documentation.

---

## 2. Files Created

- `supabase/migrations/20261130052000_stage_03_tenants_and_occupancy.sql` — Reproducible Stage 03 migration (constraints, composite FKs, partial UIDXs, helper functions, triggers, transfer RPC, grants, and RLS policies).
- `supabase/migrations/20261130080000_stage_03a_occupied_reassignment_guards.sql` — Stage 03A additive migration adding `VOLATILE SECURITY INVOKER` `BEFORE UPDATE` triggers (`guard_active_stay_bed_reassignment_trg`, `guard_active_stay_room_reassignment_trg`, `guard_active_stay_floor_reassignment_trg`) blocking parent reassignment of any occupied bed, room, or floor (`23514`).
- `supabase/tests/database/03_tenant_and_occupancy_schema.sql` — pgTAP schema, composite FK, index, trigger, phone normalizer, constraint rejection, and deterministic timestamp suite (`plan(82)`).
- `supabase/tests/database/04_tenant_and_occupancy_rls_and_transfers.sql` — pgTAP RLS, role/JWT simulation, Decisions A1/B3/C1/D1 enforcement, authenticated-role phone normalization, lifecycle guards, Stage 03A occupied-hierarchy reassignment guards, anti-probing, GUC-spoof protection, transfer lineage, inactive-ancestor, and archived-property suite (`plan(121)`).
- `docs/STAGE_03_CONCURRENCY_VERIFICATION.md` — Two-session `psql` concurrency verification guide covering all 7 concurrency scenarios (including Scenario 7 for Stage 03A check-in vs. occupied reassignment).
- `docs/STAGE_03_REPORT.md` — This Stage 03 / Stage 03A implementation report.

---

## 3. Files Modified

- `docs/DECISIONS.md` — Appended Section 4 documenting Stage 03 architectural and approved product decisions (A1, B3, C1, D1, concurrency/locking design, and two-layer transfer guard).
- `docs/TECHNICAL_ARCHITECTURE.md` — Updated Section 6 to reflect the Stage 02 + Stage 02A + Stage 02A.1 + Stage 03 database foundation while confirming the mobile client remains disconnected.
- `docs/DATABASE_SCHEMA.md` — Updated schema documentation, Mermaid ER diagram, `public.beds` composite uniqueness prerequisite, Sections 4.8–4.9 (`tenants`, `tenant_stays`), Section 5 function/trigger inventory, Section 6 RLS/grant matrix, Section 7 indexes, and Section 8 Stage 03 lifecycle/concurrency notes.

### Untouched Baseline Files Verified
- `supabase/migrations/20261129204500_stage_02_core_foundation.sql` — Unmodified.
- `supabase/migrations/20261129210000_stage_02a_hardening.sql` — Unmodified.
- `supabase/migrations/20261129211500_stage_02a_1_update_and_correlation_fix.sql` — Unmodified.
- `supabase/tests/database/01_schema_and_constraints.sql` — Unmodified.
- `supabase/tests/database/02_rls_and_multi_tenant_isolation.sql` — Unmodified.
- `package.json`, `app.json`, and all `src/` files — Unmodified.

---

## 4. Migration Implementation Details

Migration `supabase/migrations/20261130052000_stage_03_tenants_and_occupancy.sql` implements:

1. **Inventory Prerequisite**: `ALTER TABLE public.beds ADD CONSTRAINT beds_id_property_id_uq UNIQUE (id, property_id);` enabling same-property composite FKs from `tenant_stays` without exposing `id` or `property_id` to `UPDATE` grants.
2. **Decision B3 (`tenants.phone_e164` nullable & non-unique)**: `app_private.normalize_tenant_phone_e164(text)` (`SECURITY INVOKER`, self-contained without calling Stage 02's restricted `normalize_e164_phone()`) converts 10-digit Indian `[6-9]` and 11-digit `0[6-9]` numbers to `+91XXXXXXXXXX`, accepts explicit `+`-prefixed international E.164 (`^\+[1-9][0-9]{6,14}$`), maps `NULL` and whitespace-only strings to `NULL`, and rejects unprefixed invalid numbers, malformed `+`/separator syntax, and punctuation-only nonblank inputs with `23514`. No unique index is created on `(property_id, phone_e164)`.
3. **Decision C1 (Single active stay per bed & per tenant)**: Enforced via `tenant_stays_one_active_per_bed_uidx` (`WHERE status = 'active'`) and `tenant_stays_one_active_per_tenant_uidx` (`WHERE status = 'active'`).
4. **Declarative Lineage & Date Consistency**: `tenant_stays` enforces `tenant_stays_previous_stay_fk (previous_stay_id, tenant_id, property_id) → tenant_stays(id, tenant_id, property_id)` and `tenant_stays_prev_stay_date_fk (previous_stay_id, check_in_date) → tenant_stays(id, check_out_date)` under `MATCH SIMPLE`, plus `tenant_stays_previous_stay_uidx` for linear 1:1 chains.
5. **Deadlock-Safe Top-Down `FOR SHARE` Locking**: `app_private.lock_and_validate_stay_target(uuid, uuid, uuid)` verifies caller auth + membership first, performs lock-free discovery, enforces anti-probing (`42501` vs `23503`), locks Tiers 1→6 (`properties → buildings → floors → rooms → beds → tenants`) strictly top-down with `FOR SHARE`, revalidates hierarchy links (`40001` on concurrent move), and verifies active status on all tiers (`23514`). Because `FOR SHARE` never blocks PostgreSQL implicit `FOR KEY SHARE` FK checks (and inventory `UPDATE` uses `FOR NO KEY UPDATE`), check-ins/transfers and Stage 02A.1 parent reassignments cannot deadlock.
6. **Two-Layer Transfer Guard & Atomic RPC**: `transfer_tenant_bed(uuid, uuid, date, text)` (`SECURITY DEFINER`, `OWNER TO postgres`) validates caller access (`has_property_access`) and active stay state, locks Tiers 1→6 `FOR SHARE`, locks the source stay `FOR UPDATE` (Tier 7), checks target occupancy before `UPDATE` (`23505` preventing bed-swap stalls), sets transaction-local GUC `'on'` inside a subtransaction `BEGIN ... EXCEPTION` block, updates old stay to `'transferred'`, and inserts the replacement active stay. `SECURITY INVOKER` triggers (`guard_tenant_stay_insert`, `guard_tenant_stay_update`) reject direct client transfer writes even if a client sets the GUC locally (`current_user IS DISTINCT FROM 'postgres'` raises `42501`).

---

## 5. Database Objects Inventory

- **Constraints Added to Existing Tables**: `public.beds.beds_id_property_id_uq UNIQUE (id, property_id)`.
- **New Tables**: `public.tenants`, `public.tenant_stays`.
- **New Indexes**:
  - `tenants_property_status_name_idx`, `tenants_property_phone_idx`, `tenants_created_by_idx`
  - `tenant_stays_one_active_per_bed_uidx`, `tenant_stays_one_active_per_tenant_uidx`, `tenant_stays_previous_stay_uidx`, `tenant_stays_property_status_checkin_idx`, `tenant_stays_tenant_checkin_idx`, `tenant_stays_bed_status_idx`, `tenant_stays_created_by_idx`, `tenant_stays_closed_by_idx`
- **New Functions**:
  - `app_private.has_active_property_access(uuid)` (`STABLE SECURITY DEFINER`, `OWNER TO postgres`)
  - `app_private.normalize_tenant_phone_e164(text)` (`IMMUTABLE SECURITY INVOKER`, `OWNER TO postgres`)
  - `app_private.normalize_tenant_phones()` (`SECURITY INVOKER` trigger, `OWNER TO postgres`)
  - `app_private.lock_and_validate_stay_target(uuid, uuid, uuid)` (`SECURITY DEFINER`, `OWNER TO postgres`)
  - `app_private.guard_bed_deactivation()` (`SECURITY INVOKER` trigger, `OWNER TO postgres`)
  - `app_private.guard_tenant_archival()` (`SECURITY INVOKER` trigger, `OWNER TO postgres`)
  - `app_private.guard_tenant_stay_insert()` (`SECURITY INVOKER` trigger, `OWNER TO postgres`)
  - `app_private.guard_tenant_stay_update()` (`SECURITY INVOKER` trigger, `OWNER TO postgres`)
  - `public.transfer_tenant_bed(uuid, uuid, date, text)` (`SECURITY DEFINER`, `OWNER TO postgres`)
- **New Functions (Stage 03A — `20261130080000`)**:
  - `app_private.guard_active_stay_bed_reassignment()` (`VOLATILE SECURITY INVOKER` trigger, `OWNER TO postgres`)
  - `app_private.guard_active_stay_room_reassignment()` (`VOLATILE SECURITY INVOKER` trigger, `OWNER TO postgres`)
  - `app_private.guard_active_stay_floor_reassignment()` (`VOLATILE SECURITY INVOKER` trigger, `OWNER TO postgres`)
- **New Triggers**:
  - `normalize_tenant_phones_trg`, `guard_tenant_archival_trg`, `set_tenants_updated_at` on `public.tenants`
  - `guard_active_stay_bed_reassignment_trg` (`Stage 03A`), `guard_bed_deactivation_trg` on `public.beds`
  - `guard_active_stay_room_reassignment_trg` (`Stage 03A`) on `public.rooms`
  - `guard_active_stay_floor_reassignment_trg` (`Stage 03A`) on `public.floors`
  - `guard_tenant_stay_insert_trg`, `guard_tenant_stay_update_trg`, `set_tenant_stays_updated_at` on `public.tenant_stays`

---

## 6. Grants & RLS Verification

- `REVOKE ALL ON TABLE ... FROM PUBLIC, anon, authenticated;` applied to `public.tenants` and `public.tenant_stays`; zero `DELETE` privileges granted to any client role.
- `public.tenants`: `authenticated` granted `SELECT`, `INSERT`, and `UPDATE (full_name, phone_e164, alternate_phone_e164, emergency_contact_name, emergency_contact_phone_e164, notes, status)`. Immutable columns (`id`, `property_id`, `created_by`, `created_at`) excluded from `UPDATE`.
- `public.tenant_stays`: `authenticated` granted `SELECT`, `INSERT`, and `UPDATE (check_out_date, status, notes, closed_by)`. Structural columns (`id`, `property_id`, `tenant_id`, `bed_id`, `previous_stay_id`, `check_in_date`, `created_by`, `created_at`) excluded from `UPDATE`.
- **RLS Policies**:
  - `tenants_select_member` / `tenant_stays_select_member`: `USING (app_private.has_property_access(property_id))` (active owner or active warden; archived property reads preserved; suspended/revoked/outsider denied).
  - `tenants_insert_member` / `tenant_stays_insert_member`: `WITH CHECK (created_by = (SELECT auth.uid()) AND app_private.has_active_property_access(property_id))`.
  - `tenants_update_member` / `tenant_stays_update_member`: `USING (app_private.has_active_property_access(property_id)) WITH CHECK (app_private.has_active_property_access(property_id))`.
- Stage 02 inventory tables (`buildings`, `floors`, `rooms`, `beds`) remain untouched and owner-only for writes per **Decision A1**.

---

## 7. Ownership & Execution-Context Verification

- **Explicit `OWNER TO postgres`**: Verified across all 9 new functions in `20261130052000_stage_03_tenants_and_occupancy.sql`.
- **Pinned `SET search_path = ''`**: Verified on all 9 new functions, with schema-qualified object references throughout.
- **Function Execution Contexts**:
  - `app_private.lock_and_validate_stay_target` and `public.transfer_tenant_bed` use `SECURITY DEFINER`, `OWNER TO postgres`, `REVOKE ALL ... FROM PUBLIC, anon`, `GRANT EXECUTE ... TO authenticated`.
  - `guard_tenant_stay_insert` and `guard_tenant_stay_update` intentionally remain `SECURITY INVOKER` so `current_user` stays `'authenticated'` on direct client DML and switches to `'postgres'` strictly inside `transfer_tenant_bed()`.
  - Trigger functions (`normalize_tenant_phones`, `guard_bed_deactivation`, `guard_tenant_archival`, `guard_tenant_stay_insert`, `guard_tenant_stay_update`) revoke `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`.

---

## 8. Static Checks Actually Run & Results

- **`command -v supabase docker psql pg_prove`**: None installed in this container environment (`exit 0` from fallback; CLI tools absent).
- **Static SQL & pgTAP Assertion Audit (`node -e ...`)**: **Passed**:
  - `USING (true)` occurrences in Stage 03 / Stage 03A migrations: `0`
  - `ON DELETE CASCADE` occurrences in Stage 03 / Stage 03A migrations: `0`
  - Unique indexes involving `tenants.phone_e164`: `0` (Decision B3 preserved)
  - Functions with `ALTER FUNCTION ... OWNER TO postgres`: `9 / 9` (Stage 03) + `3 / 3` (Stage 03A)
  - Functions with `SET search_path = ''`: `9 / 9` (Stage 03) + `3 / 3` (Stage 03A)
  - Stage 03A triggers `VOLATILE SECURITY INVOKER` + `WHEN (OLD.<col> IS DISTINCT FROM NEW.<col>)`: `3 / 3`
  - Nested `(WITH ...)` CTEs inside `SELECT is(...)` in tests `03` and `04`: `0`
  - pgTAP assertion counts verified: `03_tenant_and_occupancy_schema.sql` (`plan(82)` = `82` assertions), `04_tenant_and_occupancy_rls_and_transfers.sql` (`plan(121)` = `121` assertions).
- **`bunx tsc --noEmit` & `bunx expo lint`**: TypeScript typecheck and Expo lint verification run cleanly with `src/` and `package.json` untouched.

---

## 9. Database & pgTAP Runtime Execution Status

- **`supabase db reset` / `supabase test db` (pgTAP tests `01`–`04`)**: **NOT EXECUTED** in this container.
- **Reason**: `supabase`, `docker`, `psql`, and `pg_prove` are not installed in the container environment, so there is no local PostgreSQL/Supabase engine available to execute migrations or pgTAP assertions. Runtime execution status is intentionally **not** claimed.

---

## 10. Two-Session Concurrency Verification Guide

Created at `docs/STAGE_03_CONCURRENCY_VERIFICATION.md`, detailing setup fixtures, role/JWT simulation (`request.jwt.claims`), exact Session A / Session B commands, lock blocking behavior, expected SQLSTATEs, and post-commit invariants for:
1. Two concurrent check-ins targeting the same bed (`23505`).
2. Two concurrent check-ins for the same tenant targeting different beds (`23505`).
3. Concurrent bed deactivation vs check-in into that bed (`23514` / `40001`).
4. Concurrent tenant archival vs check-in for that tenant (`23514`).
5. Two concurrent transfers out of the same active stay (`23514` / `42501` or retry).
6. Concurrent check-in/transfer-in vs parent room/floor reassignment (`40001` with zero deadlocks; explicit distinction between compatible `R2` `FOR KEY SHARE` vs. `FOR SHARE` and same-bed blocking).
7. Concurrent check-in vs. occupied bed (`beds.room_id`) and occupied room (`rooms.floor_id`) reassignment (`Stage 03A`: blocks on `FOR NO KEY UPDATE` vs `FOR SHARE`, then fails with `23514` under `VOLATILE` `READ COMMITTED` snapshot).

---

## 11. Known Limitations & Risks

1. **Runtime SQL Execution Pending**: Migrations and pgTAP suites `03` and `04` must be executed locally against a real PostgreSQL/Supabase engine via `supabase db reset` and `supabase test db` once in a Docker-enabled environment.
2. **Manual Two-Session Concurrency Tests Pending**: The 6 scenarios in `docs/STAGE_03_CONCURRENCY_VERIFICATION.md` require two concurrent `psql` connections outside single-transaction pgTAP suites.
3. **Subtransaction Savepoint Behavior in `transfer_tenant_bed()`**: The RPC clears `app_private.transfer_in_progress` inside a `BEGIN ... EXCEPTION WHEN OTHERS` block; PostgreSQL automatically rolls back transaction-local settings on subtransaction abort and resets them on clean exit.
4. **No Mobile App Wiring Yet**: By scope, `@supabase/supabase-js` and `src/` remain untouched pending Phase 4/Stage 04 review.

---

## 12. Remote Deployment Confirmation

Confirmed **NOT deployed remotely**:
- Zero remote Supabase commands (`supabase link`, `supabase db push`, etc.) were executed.
- All Stage 03 work remains strictly local to repository SQL migrations, tests, and documentation.

---

## 13. Readiness Statement

Stage 03 Phase 3 corrective implementation and regression tests are complete and statically audited, awaiting independent re-review and local PostgreSQL/pgTAP execution (`npx supabase db reset && npx supabase test db`) prior to any approval, remote deployment, or Stage 04 work.
