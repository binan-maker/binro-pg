# BinRo PG — Stage 03 Two-Session Concurrency Verification Guide

## 1. Purpose & Execution Environment

Single-session `pgTAP` tests run inside one rolled-back transaction and cannot pause two independent backends on row or index locks. Single-session `pgTAP` therefore does **not** prove two-session concurrency. This guide defines the exact two-session `psql` verification procedure (`Session A` and `Session B`) to validate Stage 03 and Stage 03A locking, permission isolation, foreign-key lock interactions, occupied-hierarchy reassignment guards, and unique index serialization under PostgreSQL's default `READ COMMITTED` isolation level.

**Execution Status:** **Not executed in this build container** (`supabase`, `docker`, `psql`, and `pg_prove` are not installed in the container). Run locally against a fresh `npx supabase db reset` instance and clean up any synthetic test fixture schema/data afterward (or run inside disposable local database state).

---

## 2. One-Time Fixture Setup (Run in `Session A` Before Starting Scenarios)

Connect two terminals to your local Supabase PostgreSQL database (`postgresql://postgres:postgres@127.0.0.1:54322/postgres`):

```sql
-- Run once as postgres in Session A to create isolated concurrency test fixtures
INSERT INTO auth.users (id, aud, role, phone, raw_user_meta_data, created_at, updated_at)
VALUES
  ('c1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', '919855000001', '{"full_name":"Conc Owner"}'::jsonb, now(), now()),
  ('c1000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', '919855000002', '{"full_name":"Conc Warden"}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.properties (id, owner_user_id, name, city)
VALUES ('c2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'Concurrency PG', 'Bengaluru')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.property_members (property_id, user_id, role, status, invited_by)
VALUES ('c2000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'warden', 'active', 'c1000000-0000-0000-0000-000000000001')
ON CONFLICT (property_id, user_id) DO NOTHING;

INSERT INTO public.buildings (id, property_id, name, created_by)
VALUES ('c3000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'Block C', 'c1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.floors (id, property_id, building_id, floor_label, created_by)
VALUES
  ('c4000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'c3000000-0000-0000-0000-000000000001', 'G', 'c1000000-0000-0000-0000-000000000001'),
  ('c4000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000001', 'c3000000-0000-0000-0000-000000000001', 'F2', 'c1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.rooms (id, property_id, floor_id, room_label, created_by)
VALUES
  ('c5000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'c4000000-0000-0000-0000-000000000001', 'R1', 'c1000000-0000-0000-0000-000000000001'),
  ('c5000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000001', 'c4000000-0000-0000-0000-000000000001', 'R2', 'c1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.beds (id, property_id, room_id, bed_label, created_by)
VALUES
  ('c6000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', 'B1', 'c1000000-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000002', 'B2', 'c1000000-0000-0000-0000-000000000001'),
  ('c6000000-0000-0000-0000-000000000003', 'c2000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000002', 'B3', 'c1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tenants (id, property_id, full_name, phone_e164, created_by)
VALUES
  ('c7000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'Tenant One', '9855000001', 'c1000000-0000-0000-0000-000000000001'),
  ('c7000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000001', 'Tenant Two', '9855000002', 'c1000000-0000-0000-0000-000000000001')
ON CONFLICT (id) DO NOTHING;
```

Reset `tenant_stays`, `beds.is_active = true`, `beds.room_id`, and `tenants.status = 'active'` between scenarios using `supabase db reset` or restoring the rows.

---

## 3. Scenario 1 — Parent Reassignment vs. Check-In & Implicit FK `FOR KEY SHARE` Locks

Validates that:
1. A bed reassignment (`UPDATE beds SET room_id = R2`) acquires `FOR NO KEY UPDATE` on `beds` and implicit `FOR KEY SHARE` on `R2`.
2. `FOR KEY SHARE` on `R2` never blocks against `FOR SHARE` on `R2`.
3. If `B1` changes `room_id` after discovery, check-in aborts cleanly with `40001` (`serialization_failure`) rather than locking upward.

### Part 1A — Concurrent Reassignment + Check-In (`40001` Revalidation Abort)

1. **Session A (Owner)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.beds
   SET room_id = 'c5000000-0000-0000-0000-000000000002'
   WHERE id = 'c6000000-0000-0000-0000-000000000001';
   -- Do NOT commit yet. Session A holds FOR NO KEY UPDATE on B1 and FOR KEY SHARE on R2.
   ```
2. **Session B (Warden)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
   VALUES ('c2000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000001', DATE '2026-12-01');
   ```
   **Expected blocking behavior:** Session B locks `properties → buildings → floors → R1` `FOR SHARE` and **blocks on `B1`** waiting for Session A's `FOR NO KEY UPDATE`.
3. **Session A**:
   ```sql
   COMMIT;
   ```
4. **Expected Session B outcome:**
   - Session B unblocks immediately, acquires `FOR SHARE` on `B1`, sees committed `room_id = R2 <> R1`, and fails with **SQLSTATE `40001`** (`Inventory hierarchy changed concurrently; retry operation`).
   - Run `ROLLBACK;` in Session B. Retrying the `INSERT` then succeeds cleanly under `R2`.

### Part 1B — Implicit `FOR KEY SHARE` Compatibility Against Top-Down `FOR SHARE`

**Required initial state / reset after Part 1A:** Part 1A committed `B1.room_id = R2`. Before starting Part 1B, restore `B1` back to `R1` (`c5000000-0000-0000-0000-000000000001`) as the property owner so Part 1B executes a genuine `R1 -> R2` reassignment (`guard_bed_room_reassignment_trg` fires + `FOR KEY SHARE` acquired on `R2`), and ensure `B2` and `Tenant Two` have no active stay:

```sql
-- Owner reset before Part 1B (in Session A)
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
UPDATE public.beds
SET room_id = 'c5000000-0000-0000-0000-000000000001'
WHERE id = 'c6000000-0000-0000-0000-000000000001';
COMMIT;
```

1. **Session A (Warden — holds `FOR SHARE` on `R2` via check-in on `B2` inside `R2`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
   VALUES ('c2000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000002', 'c6000000-0000-0000-0000-000000000002', DATE '2026-12-01');
   -- Session A now holds FOR SHARE on R2 until COMMIT.
   ```
2. **Session B (Owner — reassigns `B1` from `R1` into `R2` while Session A holds `R2` `FOR SHARE`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.beds
   SET room_id = 'c5000000-0000-0000-0000-000000000002'
   WHERE id = 'c6000000-0000-0000-0000-000000000001';
   COMMIT;
   ```
   **Expected outcome:** Session B executes `guard_active_stay_bed_reassignment_trg` (passes because `B1` is vacant) and `guard_bed_room_reassignment_trg`, then acquires implicit FK `FOR KEY SHARE` on destination parent `R2` without blocking or deadlocking against Session A's `FOR SHARE` on `R2` (held because Session A is checking in onto *different* bed `B2` inside `R2`), committing immediately. Session A then commits cleanly (`B2` stays occupied; vacant `B1` belongs to `R2`).

   *(Contrast with Scenario 7A below: updating `room_id` on the **same target bed** `B2` while Session A holds `FOR SHARE` on `B2` **does block** on `B2`'s row lock (`FOR NO KEY UPDATE` vs. `FOR SHARE`) until Session A commits, and is then rejected with SQLSTATE `23514` by `guard_active_stay_bed_reassignment_trg`.)*

---

## 4. Scenario 2 — Warden `FOR SHARE` Locking Without Inventory `UPDATE` Privileges

Validates that an `authenticated` active warden can check in under inventory contention despite having zero inventory `UPDATE` access.

1. **Session A (Owner — holds `FOR NO KEY UPDATE` on `B1`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.beds SET bed_label = 'B1-WardenTest' WHERE id = 'c6000000-0000-0000-0000-000000000001';
   ```
2. **Session B (Active Warden — confirm denied inventory update, then check in)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   -- Returns 0 rows / no inventory write rights:
   UPDATE public.buildings SET name = 'No Access' WHERE id = 'c3000000-0000-0000-0000-000000000001';
   -- Now check in Tenant One onto B1:
   INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
   VALUES ('c2000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000001', DATE '2026-12-01');
   ```
   **Expected blocking behavior:** No `42501` error occurs; Session B blocks on `B1` (`FOR SHARE`) waiting for Session A.
3. **Session A**: `COMMIT;`
4. **Session B**: Unblocks and **succeeds** (`INSERT 0 1`); run `COMMIT;`.
5. **Final state:** Stay is `'active'` for `Tenant One` on `B1`; `B1.bed_label = 'B1-WardenTest'`; warden retains zero inventory `UPDATE` access.

---

## 5. Scenario 3 — Concurrent Transfers (Same Tenant, Same Target Bed, Simultaneous Bed Swap)

Ensure starting state: `Stay_1` (`c8000000-...001`, Tenant One on `B1`), `Stay_2` (`c8000000-...002`, Tenant Two on `B2`), `B3` is vacant.

### Part 3A — Same Stay Transferred Twice Concurrently (`Stay_1 -> B3` vs. `Stay_1 -> B2`)

1. **Session A (Warden)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   SELECT public.transfer_tenant_bed('c8000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000003', DATE '2026-12-02');
   -- Hold open before COMMIT (holds FOR UPDATE on Stay_1).
   ```
2. **Session B (Owner)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT public.transfer_tenant_bed('c8000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000002', DATE '2026-12-02');
   ```
   **Expected blocking behavior:** Session B locks target hierarchy `FOR SHARE`, then **blocks on `Stay_1 FOR UPDATE`**.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Wakes up, re-reads `Stay_1.status = 'transferred'`, fails with **SQLSTATE `23514`** (`Only an active stay can be transferred`). Zero deadlock; Tenant One holds exactly one active stay (`B3`).

### Part 3B — Two Stays Competing for the Same Vacant Target Bed (`Stay_1 -> B3`, `Stay_2 -> B3`)

1. **Session A (Warden — `Stay_1 -> B3`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   SELECT public.transfer_tenant_bed('c8000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000003', DATE '2026-12-02');
   -- Holds B-tree unique index lock on tenant_stays_one_active_per_bed_uidx(B3).
   ```
2. **Session B (Owner — `Stay_2 -> B3`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT public.transfer_tenant_bed('c8000000-0000-0000-0000-000000000002', 'c6000000-0000-0000-0000-000000000003', DATE '2026-12-02');
   ```
   **Expected blocking behavior:** Session B holds `FOR SHARE` on `B3` and `FOR UPDATE` on `Stay_2`, updates `Stay_2`, and **blocks on `tenant_stays_one_active_per_bed_uidx(B3)`**.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Fails with **SQLSTATE `23505`** (`unique_violation`), rolling back its entire RPC call (`Stay_2` remains `'active'` on `B2`; zero replacement created; `Stay_1` transferred to `B3`). Run `ROLLBACK;` in Session B.

### Part 3C — Simultaneous Bed Swaps (`Stay_1@B1 -> B2` & `Stay_2@B2 -> B1`)

1. **Session A**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   SELECT public.transfer_tenant_bed('c8000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000002', DATE '2026-12-02');
   ```
2. **Session B**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   SELECT public.transfer_tenant_bed('c8000000-0000-0000-0000-000000000002', 'c6000000-0000-0000-0000-000000000001', DATE '2026-12-02');
   ```
   **Expected outcome:** Because both hit the pre-`UPDATE` target occupancy `EXISTS` check immediately after locking `old_stay`, both fail fast with **SQLSTATE `23505`** (`Target bed already has an active stay`) with **zero cross-lock waits and zero deadlock**. Both `Stay_1` and `Stay_2` remain `'active'`.

---

## 6. Scenario 4 — Bed Deactivation vs. Check-In

Ensure `B3` is empty and `B3.is_active = true`, `Tenant Two` has no active stay.

### Order A (Deactivation Wins)
1. **Session A (Owner)**: `BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}'; UPDATE public.beds SET is_active = false WHERE id = 'c6000000-0000-0000-0000-000000000003';`
2. **Session B (Warden)**: `BEGIN; SET LOCAL ROLE authenticated; SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}'; INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date) VALUES ('c2000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000002', 'c6000000-0000-0000-0000-000000000003', DATE '2026-12-01');` → **blocks on `B3` (`FOR SHARE` vs. `FOR NO KEY UPDATE`)**.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Re-reads `B3.is_active = false` under `FOR SHARE` and fails with **SQLSTATE `23514`** (`Cannot allocate an inactive bed`). `ROLLBACK;` Session B.

### Order B (Check-In Wins)
1. Restore `B3.is_active = true`.
2. **Session A (Warden)**: `BEGIN; ... INSERT INTO public.tenant_stays (..., bed_id = '...003', ...);` (holds `FOR SHARE` on `B3`).
3. **Session B (Owner)**: `BEGIN; ... UPDATE public.beds SET is_active = false WHERE id = 'c6000000-0000-0000-0000-000000000003';` → **blocks on `B3` (`FOR NO KEY UPDATE` vs. `FOR SHARE`)**.
4. **Session A**: `COMMIT;`
5. **Expected Session B outcome:** Acquires `FOR NO KEY UPDATE`, `guard_bed_deactivation_trg` sees the newly committed `'active'` stay, and fails with **SQLSTATE `23514`** (`Cannot deactivate a bed that has an active stay`). `ROLLBACK;` Session B.

---

## 7. Scenario 5 — Tenant Archival vs. Check-In

Ensure `Tenant Two` has no active stay and `status = 'active'`, `B3` is active and empty.

### Order A (Archival Wins)
1. **Session A (Warden)**: `BEGIN; ... UPDATE public.tenants SET status = 'archived' WHERE id = 'c7000000-0000-0000-0000-000000000002';`
2. **Session B (Owner)**: `BEGIN; ... INSERT INTO public.tenant_stays (..., tenant_id = '...002', bed_id = '...003', ...);` → **blocks on `Tenant Two` (`FOR SHARE` vs. `FOR NO KEY UPDATE`)**.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:** Re-reads `Tenant Two.status = 'archived'` and fails with **SQLSTATE `23514`** (`Cannot create a stay for an archived tenant`). `ROLLBACK;` Session B.

### Order B (Check-In Wins)
1. Restore `Tenant Two.status = 'active'`.
2. **Session A (Warden)**: `BEGIN; ... INSERT INTO public.tenant_stays (..., tenant_id = '...002', bed_id = '...003', ...);` (holds `FOR SHARE` on `Tenant Two`).
3. **Session B (Owner)**: `BEGIN; ... UPDATE public.tenants SET status = 'archived' WHERE id = 'c7000000-0000-0000-0000-000000000002';` → **blocks on `Tenant Two`**.
4. **Session A**: `COMMIT;`
5. **Expected Session B outcome:** `guard_tenant_archival_trg` sees the newly committed `'active'` stay and fails with **SQLSTATE `23514`** (`Cannot archive a tenant with an active stay`). `ROLLBACK;` Session B.

---

## 8. Scenario 6 — Unique Active-Bed and Active-Tenant Constraint Races

### Part 6A — Two Different Tenants Checking Into the Same Vacant Bed (`B3`)
1. **Session A (Warden)**: `BEGIN; ... INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date) VALUES ('c2000000-...001', 'c7000000-...001', 'c6000000-...003', DATE '2026-12-01');`
2. **Session B (Owner)**: `BEGIN; ... INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date) VALUES ('c2000000-...001', 'c7000000-...002', 'c6000000-...003', DATE '2026-12-01');`
   - **Blocking:** Both hold `FOR SHARE` on `B3`; Session B blocks on `tenant_stays_one_active_per_bed_uidx`.
3. **Session A**: `COMMIT;`
4. **Session B**: Fails with **SQLSTATE `23505`**. Final state: only `Tenant One` holds an active stay on `B3`.

### Part 6B — Same Tenant Checking Into Two Different Vacant Beds (`B2` and `B3`)
1. Ensure `Tenant One` has no active stay and `B2`, `B3` are empty and active.
2. **Session A (Warden)**: `BEGIN; ... INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date) VALUES ('c2000000-...001', 'c7000000-...001', 'c6000000-...002', DATE '2026-12-01');`
3. **Session B (Owner)**: `BEGIN; ... INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date) VALUES ('c2000000-...001', 'c7000000-...001', 'c6000000-...003', DATE '2026-12-01');`
   - **Blocking:** Both acquire `FOR SHARE` on `Tenant One` (compatible); Session B blocks on `tenant_stays_one_active_per_tenant_uidx`.
4. **Session A**: `COMMIT;`
5. **Session B**: Fails with **SQLSTATE `23505`**. Final state: `Tenant One` holds exactly one active stay (`B2`); `B3` remains vacant.

---

## 9. Scenario 7 — Concurrent Check-In vs. Occupied Hierarchy Reassignment (Stage 03A)

Single-session `pgTAP` validates deterministic Stage 03A trigger behavior inside one transaction, which cannot test two-session `READ COMMITTED` lock ordering. Run both sub-scenarios manually across two `psql` sessions.

### Part 7A — Check-In Wins vs. Concurrent `beds.room_id` Reassignment

Ensure `B1` (`c6000000-...001`) is vacant, active, and placed in `R1` (`c5000000-...001`), and `Tenant One` (`c7000000-...001`) has no active stay.

1. **Session A (Warden — begins check-in onto `B1`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
   VALUES ('c2000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000001', DATE '2026-12-03');
   -- Holds FOR SHARE on Property, Block C, G, R1, B1, Tenant One until COMMIT.
   ```
2. **Session B (Owner — concurrently attempts to move `B1` to `R2`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.beds
   SET room_id = 'c5000000-0000-0000-0000-000000000002'
   WHERE id = 'c6000000-0000-0000-0000-000000000001';
   ```
   **Expected blocking behavior:** PostgreSQL's `GetTupleForTrigger()` attempts `FOR NO KEY UPDATE` on `B1` *before* firing `BEFORE UPDATE` triggers, so Session B **blocks on `B1`** waiting for Session A's `FOR SHARE`.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:**
   - Session B unblocks, acquires `FOR NO KEY UPDATE` on `B1`, and fires `guard_active_stay_bed_reassignment_trg`.
   - Because `app_private.guard_active_stay_bed_reassignment()` is explicitly `VOLATILE`, its non-simple `EXISTS (SELECT 1 FROM public.tenant_stays ...)` query takes a fresh transaction snapshot after the row-lock wait, sees Session A's newly committed `'active'` stay on `B1`, and fails with **SQLSTATE `23514`** (`Cannot move a bed to another room while it has an active stay`).
   - Run `ROLLBACK;` in Session B.
5. **Post-commit invariant:** `Tenant One` holds an `'active'` stay on `B1`, and `B1.room_id` remains `R1`.

### Part 7B — Check-In Wins vs. Concurrent `rooms.floor_id` Reassignment

Ensure `B1` (`c6000000-...001`) is vacant, active, and in `R1` (`c5000000-...001`) on floor `G` (`c4000000-...001`), active floor `F2` (`c4000000-...002`) exists, and `Tenant One` has no active stay.

1. **Session A (Warden — begins check-in onto `B1` inside `R1`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000002","role":"authenticated"}';
   INSERT INTO public.tenant_stays (property_id, tenant_id, bed_id, check_in_date)
   VALUES ('c2000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001', 'c6000000-0000-0000-0000-000000000001', DATE '2026-12-03');
   -- Holds FOR SHARE on Property, Block C, G, R1, B1, Tenant One until COMMIT.
   ```
2. **Session B (Owner — concurrently attempts to move `R1` to `F2`)**:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated;
   SET LOCAL "request.jwt.claims" = '{"sub":"c1000000-0000-0000-0000-000000000001","role":"authenticated"}';
   UPDATE public.rooms
   SET floor_id = 'c4000000-0000-0000-0000-000000000002'
   WHERE id = 'c5000000-0000-0000-0000-000000000001';
   ```
   **Expected blocking behavior:** Session B **blocks on `R1`** (`FOR NO KEY UPDATE` vs. Session A's `FOR SHARE` on `R1`) before firing `guard_active_stay_room_reassignment_trg`.
3. **Session A**: `COMMIT;`
4. **Expected Session B outcome:**
   - Session B unblocks, acquires `FOR NO KEY UPDATE` on `R1`, and fires `VOLATILE` `guard_active_stay_room_reassignment_trg`.
   - Under a fresh `READ COMMITTED` snapshot, the `EXISTS` join across `public.beds` and `public.tenant_stays` observes Session A's committed `'active'` stay on `B1` in `R1` and fails with **SQLSTATE `23514`** (`Cannot move a room to another floor while it contains a bed with an active stay`).
   - Run `ROLLBACK;` in Session B.
5. **Post-commit invariant:** `Tenant One` holds an `'active'` stay on `B1`, and `R1.floor_id` remains `G`.
