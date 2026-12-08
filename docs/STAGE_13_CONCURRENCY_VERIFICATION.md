# BinRo PG — Stage 13 Two-Session Concurrency Verification Guide

## 1. Purpose & Execution Environment

Single-session `pgTAP` tests execute inside one rolled-back transaction and cannot pause two independent PostgreSQL backends on row locks. This guide defines the reproducible two-session `psql` verification procedure (`Session A` and `Session B`) for **Stage 13 (`20261208120000_stage_13_property_archival_guard.sql`)** under PostgreSQL's default `READ COMMITTED` isolation level.

**Execution Status:** **Not executed in this build container** (`supabase`, `psql`, and `docker` are not installed in the container). Execute locally against a running local Supabase PostgreSQL instance (`npx supabase db reset`) with two independent `psql` terminals, and restore/reset fixtures afterward.

---

## 2. One-Time Fixture Setup (Run in `Session A`)

Connect two independent `psql` sessions to your local Supabase PostgreSQL database (`postgresql://postgres:postgres@127.0.0.1:54322/postgres`):

```sql
INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('d1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919813100001', '{"full_name":"Stage13 Conc Owner"}'::jsonb, now(), now()),
  ('d1000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919813100002', '{"full_name":"Stage13 Conc Warden"}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.properties (id, owner_user_id, name, city, status)
VALUES ('d2000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'Stage13 Concurrency PG', 'Bengaluru', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES ('d2000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'warden', 'active', 'd1000000-0000-0000-0000-000000000001')
ON CONFLICT (property_id, user_id) DO NOTHING;

INSERT INTO public.buildings (id, property_id, name, is_active, created_by)
VALUES ('d3000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'Block S13', true, 'd1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.floors (id, property_id, building_id, floor_label, is_active, created_by)
VALUES ('d4000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'd3000000-0000-0000-0000-000000000001', 'F1', true, 'd1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.rooms (id, property_id, floor_id, room_label, is_active, created_by)
VALUES ('d5000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'd4000000-0000-0000-0000-000000000001', '101', true, 'd1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.beds (id, property_id, room_id, bed_label, is_active, created_by)
VALUES ('d6000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-000000000001', '101-A', true, 'd1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES ('d7000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'Conc Tenant 13', '9813200001', 'd1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;
```

---

## 3. Test A — Child Creation Holds `properties FOR SHARE`, Archival Waits Then Rejects

### Part A1 — Concurrent Active Stay Check-In vs. Property Archival

Ensure property `d2000000-...001` is `'active'` with zero active stays, active agreements, or open deposits.

1. **Session A (Warden — starts check-in, acquires `properties FOR SHARE`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   INSERT INTO public.tenant_stays (id, property_id, tenant_id, bed_id, check_in_date)
   VALUES ('d8000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-000000000001', DATE '2026-12-01');
   -- Hold transaction open! Session A holds Tier 1 FOR SHARE on public.properties.
   ```
2. **Session B (Owner — concurrently attempts archival)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.properties
   SET status = 'archived'
   WHERE id = 'd2000000-0000-0000-0000-000000000001';
   ```
   **Expected blocking behavior:** Session B attempts `FOR NO KEY UPDATE` on `public.properties` and **blocks** waiting on Session A's `FOR SHARE` lock.
3. **Session A**:
   ```sql
   COMMIT;
   ```
4. **Expected Session B outcome:**
   - Session B immediately unblocks, acquires `FOR NO KEY UPDATE`, and fires `VOLATILE` `guard_property_archival_trg`.
   - Under a fresh `READ COMMITTED` snapshot, `guard_property_archival()` sees Session A's committed active stay and **rejects archival with SQLSTATE `23514`**:
     `ERROR:  Cannot archive property while active tenant stays exist`
   - Run `ROLLBACK;` in Session B.
5. **Post-commit invariant:** `properties.status = 'active'` and stay `d8000000-...001` is `'active'`.

### Part A2 — Concurrent `create_rent_agreement()` vs. Property Archival

Starting from the active stay `d8000000-...001` created in Part A1 (or a dedicated active stay):

1. **Session A (Owner — begins `create_rent_agreement()`, holds Tier 1 `properties FOR SHARE`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT public.create_rent_agreement(
     'd2000000-0000-0000-0000-000000000001',
     'd8000000-0000-0000-0000-000000000001',
     'monthly',
     DATE '2026-12-01',
     1200000,
     5,
     NULL,
     'CONC-AGR-13',
     true
   );
   -- Hold open before COMMIT! Session A holds properties FOR SHARE.
   ```
2. **Session B (Owner — concurrently attempts archival)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.properties
   SET status = 'archived'
   WHERE id = 'd2000000-0000-0000-0000-000000000001';
   ```
   **Expected blocking behavior:** Session B **blocks on `properties`** behind Session A's `FOR SHARE` lock.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Fails with **SQLSTATE `23514`** (`Cannot archive property while active tenant stays, active rent agreements exist`). Run `ROLLBACK;` in Session B.

### Part A3 — Concurrent `create_security_deposit()` vs. Property Archival

Starting from active stay `d8000000-...001` (with stay later checked out or still active):

1. **Session A (Owner — begins `create_security_deposit()`, holds Tier 1 `properties FOR SHARE`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT public.create_security_deposit('d8000000-0000-0000-0000-000000000001', 500000);
   -- Hold open before COMMIT!
   ```
2. **Session B (Owner — concurrently attempts archival)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.properties
   SET status = 'archived'
   WHERE id = 'd2000000-0000-0000-0000-000000000001';
   ```
   **Expected blocking behavior:** Session B **blocks on `properties`** behind Session A's `FOR SHARE` lock.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Fails with **SQLSTATE `23514`** including `open security deposits`. Run `ROLLBACK;` in Session B.

---

## 4. Test B — Property Archival Holds `properties` Lock, Child Creation Waits Then Rejects

Ensure property `d2000000-...001` has zero active stays, zero active agreements, and zero open deposits (close stay `d8000000-...001` and settle any deposit cleanly first; keep `d8000000-...001` as a historical vacated stay for B2, or seed a fresh vacated stay `d8000000-...002` with `check_in_date = DATE '2026-11-01', check_out_date = DATE '2026-11-15'`).

### Part B1 — Archival Wins vs. Concurrent Stay Check-In

1. **Session A (Owner — starts archival, acquires `FOR NO KEY UPDATE` on `properties`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.properties
   SET status = 'archived'
   WHERE id = 'd2000000-0000-0000-0000-000000000001';
   -- Guard passes and holds FOR NO KEY UPDATE on properties until COMMIT.
   ```
2. **Session B (Warden — concurrently attempts stay check-in)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
   VALUES ('d2000000-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-000000000001', 'd6000000-0000-0000-0000-000000000001', DATE '2026-12-05');
   ```
   **Expected blocking behavior:** Session B calls `lock_and_validate_stay_target()` and **blocks on `properties FOR SHARE`** behind Session A.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Unblocks, observes committed `properties.status = 'archived'`, and fails with **SQLSTATE `23514`** (`Cannot create a stay in an archived property`). Run `ROLLBACK;` in Session B.

### Part B2 — Archival Wins vs. Concurrent `create_rent_agreement()`

Reactivate `d2000000-...001` (`UPDATE public.properties SET status = 'active' ...`). Ensure historical vacated stay `d8000000-...001` exists.

1. **Session A (Owner — starts archival)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.properties
   SET status = 'archived'
   WHERE id = 'd2000000-0000-0000-0000-000000000001';
   ```
2. **Session B (Owner — concurrently calls `create_rent_agreement()`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT public.create_rent_agreement(
     'd2000000-0000-0000-0000-000000000001',
     'd8000000-0000-0000-0000-000000000001',
     'monthly',
     DATE '2026-12-01',
     1200000,
     5,
     NULL,
     'CONC-AGR-BLOCKED',
     false
   );
   ```
   **Expected blocking behavior:** `is_active_property_owner()` returns `true` in Session B's initial non-locking read, and then `SELECT ... FROM public.properties WHERE id = p_property_id FOR SHARE` **blocks** behind Session A's `FOR NO KEY UPDATE`.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Unblocks, re-reads `v_prop_status = 'archived'`, and fails with **SQLSTATE `42501`** (`Only the owner of an active property may create rent agreements`). Run `ROLLBACK;` in Session B.

### Part B3 — Archival Wins vs. Concurrent `create_security_deposit()`

Reactivate `d2000000-...001` (`status = 'active'`).

1. **Session A (Owner — starts archival)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.properties
   SET status = 'archived'
   WHERE id = 'd2000000-0000-0000-0000-000000000001';
   ```
2. **Session B (Owner — concurrently calls `create_security_deposit()`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT public.create_security_deposit('d8000000-0000-0000-0000-000000000001', 500000);
   ```
   **Expected blocking behavior:** Session B **blocks on `properties FOR SHARE`** behind Session A.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Unblocks, re-reads `v_prop_status = 'archived'`, and fails with **SQLSTATE `42501`** (`Only the owner of an active property may create security deposits`). Run `ROLLBACK;` in Session B.

---

## 5. Test C — Lock-Ordered `activate_rent_agreement()` vs. Stay Checkout & Property Archival

Validates **Stage 13A (`20261208140000_stage_13a_activate_rent_agreement_rpc.sql`)**, where application `draft -> active` transitions run through `public.activate_rent_agreement(p_property_id, p_agreement_id)` using strict **Tier 1 (`properties FOR SHARE`) -> Tier 7 (`tenant_stays FOR SHARE`) -> Tier 8 (`rent_agreements FOR UPDATE`)** lock ordering (eliminating the legacy direct-`UPDATE` `Tier 8 -> Tier 7` inversion against checkout's `Tier 7 -> Tier 8`):

### Part C1 — `activate_rent_agreement()` vs. Concurrent Stay Checkout (Zero Deadlock)

1. Reactivate property `d2000000-...001`, check in active stay `d8000000-...002`, and create a `draft` rent agreement (`p_activate => false`) `v_draft_ag` on `d8000000-...002`.
2. **Session A (Owner — closes stay `d8000000-...002`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.tenant_stays
   SET status = 'vacated', check_out_date = DATE '2026-12-06'
   WHERE id = 'd8000000-0000-0000-0000-000000000002';
   -- Holds Tier 7 FOR NO KEY UPDATE on stay d8000000-...002 and Tier 8 FOR UPDATE on v_draft_ag (draft -> cancelled).
   ```
3. **Session B (Owner — concurrently calls `activate_rent_agreement()`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"d1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT * FROM public.activate_rent_agreement(
     'd2000000-0000-0000-0000-000000000001',
     '<v_draft_ag>'
   );
   ```
   **Expected blocking behavior:** Session B acquires Tier 1 `properties FOR SHARE` (uncontended by checkout) and **blocks cleanly on Tier 7 `tenant_stays FOR SHARE`** behind Session A (zero Tier 7 <-> Tier 8 deadlock).
4. **Session A**: `COMMIT;` -> `UPDATE public.properties SET status = 'archived' WHERE id = 'd2000000-0000-0000-0000-000000000001';` -> `COMMIT;`.
5. **Expected Session B outcome:** Unblocks on Tier 7, acquires Tier 8 `rent_agreements FOR UPDATE` seeing `status = 'cancelled'`, and returns **0 rows** (`PGRST116` -> `stale_record` in PostgREST `.single()`). An archived property can never commit with an `'active'` agreement.

### Part C2 — `activate_rent_agreement()` vs. Concurrent Property Archival (Tier 1 Serialization)

1. Reactivate `d2000000-...001`, check in an active stay, and seed a fresh `draft` agreement `v_draft_ag_2`.
2. **Session A (Owner — holds Tier 1 `properties FOR SHARE` via `activate_rent_agreement()`)**: run `SELECT * FROM public.activate_rent_agreement('d2000000-0000-0000-0000-000000000001', '<v_draft_ag_2>');` inside an open transaction.
3. **Session B (Owner — concurrently attempts archival)**: `UPDATE public.properties SET status = 'archived' WHERE id = 'd2000000-0000-0000-0000-000000000001';` -> **blocks on Tier 1 `properties`** behind Session A.
4. **Session A**: `COMMIT;`.
5. **Expected Session B outcome:** Fails with **SQLSTATE `23514`** (`Cannot archive property while active tenant stays, active rent agreements exist`). Conversely, if Session A begins archival first (after closing blockers), Session B's `activate_rent_agreement()` blocks on Tier 1 `properties FOR SHARE` and fails with **SQLSTATE `42501`** once archival commits.

