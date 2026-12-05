# BinRo PG — Product & Technical Decisions Log

This document records confirmed decisions for **BinRo PG** alongside open questions that remain intentionally unresolved in Stage 01. Unresolved items must not be turned into hidden assumptions in code.

---

## 1. Confirmed Decisions

### 1.1 Rent Cycles (Monthly & Daily)
- Rent agreements can be either **monthly** or **daily**, configured per tenant stay.
- UI and domain models must support both cycles from the ground up rather than hardcoding monthly-only assumptions.

### 1.2 Full & Partial Payments
- Tenants can pay rent in **full** or across **multiple partial payments** against a single rent period.
- Advance payments and outstanding balances must be clearly trackable alongside security deposits.

### 1.3 User Roles (Owner & Warden)
- **Owner (`owner`)**: Full control over their PG properties, buildings/rooms, staff invitations, warden permissions, financial oversight, and correction approvals.
- **Warden (`warden`)**: Day-to-day operational role granted **property-specific permissions** by an owner.
- **Tenants**: Do **not** have a dedicated mobile application or login in V1.

### 1.4 Financial Integrity, Warden Correction Window & Owner Audit Trail
- Original financial records must **never** be silently overwritten or deleted.
- Wardens can initiate immediate corrections within a short correction window.
- Owner oversight and approval must be supported for financial corrections.
- Every financial correction or reversal must preserve a clear, chronological audit trail.

### 1.5 Authentication Strategy
- **Primary Auth Method**: Phone number + SMS OTP (`+91` Indian mobile numbers first) so owners and wardens can sign in without email-based registration.
- **Future Optional Auth**: Google Sign-In may be considered as a secondary option later, after phone OTP is established.

### 1.6 Platform & Stack
- **Primary Launch Platform**: Android phones (one-handed ergonomics, 48dp+ touch targets, restrained light-mode UI).
- **Mobile Framework**: React Native + Expo (managed workflow) + TypeScript (strict mode) + Expo Router.
- **Planned Backend**: Supabase (Auth, Postgres, RLS) — **not connected in Stage 01**.

### 1.7 Localization & Formatting Conventions
- Monetary formatting follows Indian Rupee (`INR` / `₹`) with `en-IN` lakh/crore grouping.
- Operational dates follow clear Indian conventions (`DD MMM YYYY` / `DD/MM/YYYY`).

---

## 2. Unresolved Decisions (Deferred to Future Stages)

The following items are intentionally left open and **must not** be invented or hardcoded until explicitly decided:

1. **Warden Correction Grace Period Duration**: Exact length of the immediate correction window (e.g., 15 minutes, 1 hour, same-day cutoff) has not been finalized.
2. **Correction & Approval Mechanics**: Whether warden corrections apply immediately pending owner review vs. require pre-approval after the window, and how partial vs. full reversals behave in the ledger, are not yet finalized.
3. **Rent Cycle Proration & Due Date Rules (Resolved for Stage 04 — see Section 5)**: Monthly calendar-aligned proration (`actual / days_in_month`), daily cycles, `ROUND_HALF_UP` paise rounding, and `due_day` rules are approved in Section 5.
4. **Warden Permission Granularity (Partially Resolved for Stage 04 — see Section 5)**: Stage 04 read-only warden access on rent agreements/summaries is approved in Section 5; Stage 05 payment collection, deposit handling, and report granularity remain deferred.
5. **Multi-Property Switching UX**: Whether V1 supports one active property at a time via switcher or aggregated cross-property totals on Home.
6. **Offline / Low-Connectivity Behavior**: Level of offline read caching or queued entry required for areas with weak mobile data.
7. **SMS OTP Provider Choice**: Specific Indian DLT/SMS provider integrated with Supabase Auth for production OTP delivery.

---

## 3. Stage 02 Database Foundation Decisions

### 3.1 Single Canonical Owner Representation
- Property ownership is represented canonically by `public.properties.owner_user_id`.
- `public.property_members` represents property-scoped `warden` memberships only; a database trigger (`prevent_owner_self_membership_trg`) blocks inserting a property's owner as a `warden` on the same property to prevent dual-role ambiguity.

### 3.2 Conservative Temporary Warden Baseline
- Until Decision #4 (Warden Permission Granularity) is finalized, Stage 02 enforces a **conservative security baseline**: active wardens can **read** their authorized `properties`, `buildings`, `floors`, `rooms`, `beds`, and their own `property_members` record, while all property/inventory mutations remain **owner-only**.
- This is an explicit temporary baseline, not a final product decision restricting wardens from future operational workflows.

### 3.3 Non-Destructive Deactivation & Restricted Deletes
- All operational foreign keys use `ON DELETE RESTRICT` (`profiles.id` → `auth.users.id` uses `ON DELETE CASCADE` only for unreferenced auth cleanup).
- `anon` and `authenticated` hold zero `DELETE` privileges on `properties`, `property_members`, `buildings`, `floors`, `rooms`, and `beds`. Lifecycle transitions use `status` (`archived`, `suspended`, `revoked`) and `is_active = false`.

### 3.4 Inventory Enablement vs. Occupancy Separation
- `public.beds.is_active` strictly denotes whether a bed is enabled in physical inventory. It does **not** track whether a bed is occupied or vacant; occupancy will be derived from future `tenant_stays` records.

### 3.5 Private Internal Schema (`app_private`)
- Privileged `SECURITY DEFINER` auth sync triggers and non-recursive RLS helper functions reside in `app_private`, which is excluded from Supabase Data API exposure (`[api].schemas` in `supabase/config.toml`). Every helper function pins `SET search_path = ''` and derives caller identity strictly from `(SELECT auth.uid())`.

### 3.6 Archived Property Read-Only Inventory & Active-Parent Creation (Stage 02A)
- Archiving a property (`status = 'archived'`) blocks subsequent inventory `INSERT` and `UPDATE` across `buildings`, `floors`, `rooms`, and `beds` via RLS while keeping historical inventory readable and preserving owner ability to reactivate the property.
- Creating new inventory children (`floors` under `buildings`, `rooms` under `floors`, `beds` under `rooms`) requires an active parent (`is_active = true`) and active property (`status = 'active'`) at `INSERT` time, without cascading deactivation to existing descendants when a parent becomes inactive.

### 3.7 Inventory Parent Reassignment & Deactivated-Parent Edits (Stage 02A.1)
- Column-level `UPDATE` grants permit same-property parent reassignment (`floors.building_id`, `rooms.floor_id`, `beds.room_id`) while blocking edits to `id`, `property_id`, `created_by`, and `created_at`.
- `SECURITY INVOKER` `BEFORE UPDATE` triggers (`guard_*_reassignment_trg`) enforce that whenever a parent reference changes, the target parent must belong to the same property and be active (`is_active = true`), while still allowing non-parent field updates on existing rows whose current parent was later deactivated.

---

## 4. Stage 03 Tenant & Occupancy Database Decisions

### 4.1 Decision A1 — Active Warden Operational Access
- Active wardens (`property_members.status = 'active'`, `role = 'warden'`) can `SELECT`, `INSERT`, and perform permitted `UPDATE` operations on `public.tenants` and `public.tenant_stays` within their assigned `'active'` properties.
- Wardens hold zero `DELETE` privileges on any operational table, and physical inventory (`buildings`, `floors`, `rooms`, `beds`) remains strictly owner-only for writes.

### 4.2 Decision B3 — Optional Non-Unique Tenant Phone Numbers
- `public.tenants.phone_e164` is nullable (`NULL` allowed) and intentionally **non-unique** within a property (no unique index on `(property_id, phone_e164)`). Tenant identity is always the UUID (`public.tenants.id`), allowing multiple tenants (e.g., family or guardian numbers) to share a contact number.
- Non-empty phone inputs are normalized directly inside `app_private.normalize_tenant_phone_e164(text)` (`SECURITY INVOKER`) supporting 10-digit Indian mobile numbers (`[6-9][0-9]{9}` → `+91`), 11-digit `0`-prefixed Indian mobiles, and explicit `+`-prefixed international E.164 values (`^\+[1-9][0-9]{6,14}$`), while rejecting unprefixed non-Indian digit strings, malformed `+`/separator syntax, and punctuation-only nonblank inputs with SQLSTATE `23514` without calling or altering Stage 02's `app_private.normalize_e164_phone(text)`.

### 4.3 Decision C1 — Single Active Stay Per Bed and Per Tenant
- Partial unique indexes `tenant_stays_one_active_per_bed_uidx (bed_id WHERE status = 'active')` and `tenant_stays_one_active_per_tenant_uidx (tenant_id WHERE status = 'active')` enforce that a bed hosts at most one active stay and a tenant holds at most one active stay at a time.

### 4.4 Decision D1 — Operational Tenant Contact Visibility
- Active wardens can read approved operational tenant fields (`full_name`, `phone_e164`, `alternate_phone_e164`, `emergency_contact_name`, `emergency_contact_phone_e164`, `notes`, `status`). Aadhaar, PAN, KYC document storage, and private owner-only notes are explicitly excluded in Stage 03.

### 4.5 Stay Lifecycle, Transfers & Archival Reversal
- **Same-day turnover**: Supported across checkouts, new bed check-ins, and bed transfers (`check_out_date >= check_in_date`).
- **Transfers**: Executed atomically via `public.transfer_tenant_bed(uuid, uuid, date, text)` (`SECURITY DEFINER`, `OWNER TO postgres`) to any different active bed in the same property (including another bed in the same room). Old stay closes as `'transferred'` with `check_out_date = p_transfer_date`; replacement stay starts `'active'` with `previous_stay_id` and `check_in_date = p_transfer_date`, enforced by both trigger validation and declarative composite FK `(previous_stay_id, check_in_date) → (id, check_out_date)`.
- **Transfer authorization**: `guard_tenant_stay_insert` and `guard_tenant_stay_update` remain `SECURITY INVOKER` and enforce `current_user = 'postgres'` as the primary unforgeable check, paired with transaction-local `app_private.transfer_in_progress = 'on'` as a secondary integrity guard.
- **Closed stay immutability**: `'vacated'` and `'transferred'` stays are 100% immutable across all columns (including `notes`).
- **Lifecycle protections & non-cascading hierarchy**: Archiving a tenant with an active stay or deactivating an occupied bed is blocked; archived tenants cannot check in; archived tenants without active stays may be reactivated (`archived → active`), preserving all historical stays. Ancestor deactivation preserves existing active stays (`vacated` checkout and transfer-out remain allowed on active properties; new check-ins and transfer-ins into inactive ancestors are blocked).
- **Warden `FOR SHARE` locking**: `app_private.lock_and_validate_stay_target(uuid, uuid, uuid)` (`SECURITY DEFINER`, `OWNER TO postgres`) performs explicit membership/anti-probing checks and acquires top-down `FOR SHARE` locks (`properties → buildings → floors → rooms → beds → tenants`) so active wardens never require inventory `UPDATE` grants.
- **Occupied-hierarchy reassignment guards (Stage 03A)**: `VOLATILE SECURITY INVOKER` `BEFORE UPDATE` triggers (`guard_active_stay_bed_reassignment_trg` on `beds.room_id`, `guard_active_stay_room_reassignment_trg` on `rooms.floor_id`, `guard_active_stay_floor_reassignment_trg` on `floors.building_id`, each gated by `WHEN (OLD.<col> IS DISTINCT FROM NEW.<col>)`) reject moving a bed, room, or floor whenever any bed in its subtree has an `'active'` stay (`23514`), forcing checkout or transfer first while keeping idempotent same-parent updates, label edits, and non-cascading `is_active = false` ancestor deactivation permitted.

---

## 5. Stage 04 Rent Agreements & Deterministic Calculation Decisions

All Stage 04 rules below are confirmed and documented in full in `docs/STAGE_04_RENT_CALCULATION_SPEC.md`:

1. **Billing Periods (`'monthly' | 'daily'`)**:
   - `'monthly'` agreements align strictly to calendar months (`1st` of month to `1st` of following month, exclusive).
   - `'daily'` agreements use explicit daily billing periods (`[date, date + 1 day)`).
2. **Monthly Proration & Exclusive Checkout Date**:
   - Monthly proration uses **actual calendar days in that month** (`28`, `29` in leap years, `30`, or `31`) as the denominator.
   - All agreement and stay spans use **inclusive start, exclusive end** (`[start_date, exclusive_end)`), honoring Stage 03's rule that `check_out_date` is the vacate date and is **not** occupied.
3. **Same-Day Check-In and Checkout (`check_out_date = check_in_date`)**:
   - Yields `0` occupied days and `0` paise (`₹0`).
4. **Versioned Rent Terms (`public.rent_agreement_terms`)**:
   - Rent changes are modeled as immutable, versioned terms within one `rent_agreements` row (post-activation), each with an inclusive `effective_from` date (`UNIQUE (agreement_id, effective_from)` preventing overlap).
   - Mid-period rent changes are prorated across their actual daily slices inside the billing period. Historical terms are preserved without overwriting.
5. **Monetary Precision & `ROUND_HALF_UP` Rounding**:
   - All money is stored and computed in **exact integer paise** (`bigint` in PostgreSQL; safe integer + `BigInt` rational arithmetic in TypeScript; `1 INR = 100 paise`).
   - Floating-point arithmetic is prohibited. Intermediate term slices are **never** rounded; exact rational numerators are summed over the billing period and rounded **once per period** to the nearest paise using `ROUND_HALF_UP`.
6. **Due Dates**:
   - Monthly agreements store configurable `due_day` (`1..31`, default `1`), clamped to the last day of shorter months (e.g., `28` or `29` in February).
   - First partial monthly period (agreement starts after the 1st of that month) is due on `start_date` (check-in / agreement start). Periods starting on the 1st and all subsequent monthly periods use clamped `due_day`.
   - Daily billing periods are due at the start date of each daily period.
7. **Stay Transfers (`tenant_stays` Binding)**:
   - Each agreement binds strictly to one `tenant_stays` row via composite FK `(stay_id, tenant_id, property_id) -> public.tenant_stays(id, tenant_id, property_id)`.
   - On checkout or `transfer_tenant_bed()` (when `tenant_stays.status` becomes `'vacated'` or `'transferred'`), an additive `AFTER UPDATE` trigger (`sync_rent_agreement_on_stay_close_trg`) automatically stops any `'active'` agreement at `LEAST(COALESCE(end_date, check_out_date), check_out_date)` (exclusive) and transitions it to `'ended'`, while preserving history.
   - A new agreement is required for the replacement stay; terms are never silently cloned or carried forward.
8. **Warden Permissions (`Decision #4` for Stage 04)**:
   - Active wardens may `SELECT` `rent_agreements`, `rent_agreement_terms`, and `rent_billing_periods` for their assigned properties.
   - Active wardens have **zero** `INSERT`, `UPDATE`, `DELETE`, or generation/mutation privileges on agreements or terms. Only the property owner (on `'active'` properties) may create, edit drafts, add rent terms, activate, end, cancel, or generate billing periods.



