# BinRo PG — Stage 04 Rent Agreements & Deterministic Rent Calculation Specification

## 1. Purpose & Authoritative Scope

This specification defines the authoritative rules for **Stage 04 (Rent Agreements & Deterministic Rent Calculation Engine)** in **BinRo PG**. Both the PostgreSQL database functions (`supabase/migrations/*_stage_04_*.sql`) and the pure TypeScript calculation engine (`src/features/rent/`) implement these exact rules identically.

- **Stage 04 Scope**: Rent agreements, versioned rent terms, billing periods, deterministic rent calculation, rent due calculation, and reproducible calculation history.
- **Explicitly Excluded**: Payments, payment allocations, partial payment receipts, security deposit ledgers, refunds, automated notifications, GST/tax accounting, and tenant accounts (deferred to Stage 05+).

---

## 2. Monetary Representation & Arithmetic Rules

1. **Exact Integer Paise**:
   - Currency in V1 is strictly **`INR`** (`1 INR = 100 paise`).
   - PostgreSQL stores monetary amounts as `bigint` (`rent_amount_paise > 0`, `calculated_amount_paise >= 0`).
   - TypeScript represents stored/returned amounts as safe integers (`Number.isSafeInteger(v)`) and performs all intermediate rational arithmetic using **`BigInt`** (`0` floating-point operations).
2. **Exact Rational Summation & Single Rounding (`ROUND_HALF_UP`)**:
   - Intermediate term slices inside a billing period are **never** rounded independently.
   - Let a billing period have denominator $D$ ($D \in \{28, 29, 30, 31\}$ for `'monthly'`; $D = 1$ for `'daily'`), partitioned into $K$ contiguous daily slices $i = 1 \dots K$ with day count $d_i > 0$ and active rate $r_i > 0$ paise:
     $$\text{Exact Period Numerator } N = \sum_{i=1}^{K} \left(d_i \times r_i\right)$$
   - Final period total in paise is rounded **once** using exact integer `ROUND_HALF_UP`:
     $$q = \left\lfloor \frac{N}{D} \right\rfloor, \quad \text{rem} = N \bmod D$$
     $$\text{calculated\_amount\_paise} = \begin{cases} q + 1 & \text{if } 2 \times \text{rem} \ge D \\ q & \text{otherwise} \end{cases}$$
   - For `'daily'` periods, $D = 1$, $\text{rem} = 0$, so $\text{calculated\_amount\_paise} = r_i$.

---

## 3. Date Semantics (Inclusive-Start / Exclusive-End)

1. **Pure Calendar Dates**:
   - All agreement, term, stay, and billing dates are pure Gregorian calendar dates (`PostgreSQL date` / `YYYY-MM-DD` strings in TypeScript). Calculations never depend on device clock (`new Date()` / `now()`), local timezone, or random state.
2. **Half-Open Intervals `[start, end_exclusive)`**:
   - `tenant_stays.check_in_date` is **inclusive** (tenant occupies the bed on this date).
   - `tenant_stays.check_out_date` is **exclusive** (Stage 03 rule: tenant vacates on this date and does **not** occupy the bed on `check_out_date`).
   - `rent_agreements.start_date` is **inclusive** (`>= tenant_stays.check_in_date`).
   - `rent_agreements.end_date` is **exclusive** (`>= start_date`; the agreement stops charging on `end_date`).
   - `rent_agreement_terms.effective_from` is **inclusive** (applies to every chargeable day $d \ge \text{effective\_from}$ until the day before the next term's `effective_from`).
3. **Effective Agreement Window**:
   - Given an agreement window $[A_{\text{start}}, A_{\text{end}})$ and stay window $[S_{\text{in}}, S_{\text{out}})$ (where $NULL$ end denotes open-ended $+\infty$):
     $$E_{\text{start}} = \max(A_{\text{start}}, S_{\text{in}}) = A_{\text{start}}$$
     $$E_{\text{end}} = \min(A_{\text{end}}, S_{\text{out}})$$
   - For a requested evaluation window $[P_{\text{start}}, P_{\text{end}})$, the chargeable interval is:
     $$[C_{\text{start}}, C_{\text{end}}) = [\max(P_{\text{start}}, E_{\text{start}}), \min(P_{\text{end}}, E_{\text{end}}))$$
   - If $C_{\text{end}} \le C_{\text{start}}$, **occupied days = `0`** and **rent = `0` paise**.
4. **Same-Day Check-In & Checkout**:
   - When `check_out_date = check_in_date` (or `agreement.end_date = agreement.start_date`), $C_{\text{end}} = C_{\text{start}}$, so **occupied days = `0`** and **rent = `₹0` (`0` paise)**.

---

## 4. Billing Periods & Proration Rules

### 4.1 Monthly Billing (`billing_cycle = 'monthly'`)
- **Calendar-Month Alignment**: Canonical monthly billing windows run `[YYYY-MM-01, next_month_01)`.
- **Month Length Denominator ($D$)**: Actual number of calendar days in `(year, month)`:
  - `28` in non-leap February (e.g., 2025, 2026)
  - `29` in leap February (e.g., 2024, 2028)
  - `30` in Apr, Jun, Sep, Nov
  - `31` in Jan, Mar, May, Jul, Aug, Oct, Dec
- **First Period**: Starts at $A_{\text{start}}$ (`period_start = max(month_start, A_start)`), ends at `min(next_month_start, E_end)`. If $A_{\text{start}}$ is after the 1st of the month, it is prorated as `occupied_days / D`.
- **Full Middle Periods**: Start on the 1st, end on next month's 1st (`occupied_days = D`), yielding exact monthly rate when a single term covers the month ($D \times r / D = r$).
- **Final Partial Period**: If `E_end` falls before `next_month_start`, ends at `E_end` (exclusive), yielding `occupied_days / D`.

### 4.2 Daily Billing (`billing_cycle = 'daily'`)
- **Daily Periods**: For each chargeable calendar day $d \in [E_{\text{start}}, \min(E_{\text{end}}, \text{through\_date\_exclusive}))$, the billing period is `[d, d + 1 day)` with `occupied_days = 1`, `denominator_days = 1`, and `calculated_amount_paise = rate_on(d)`.
- **Explicit Range Preview**: When evaluating an arbitrary explicit period `[P_start, P_end)` under `'daily'` cycle, `occupied_days = C_end - C_start` and each day inside `[C_start, C_end)` contributes its active term rate (`D = 1`).

---

## 5. Due Date Calculation Rules

1. **Monthly (`due_day` in `1..31`, default `1`)**:
   - **First partial period (mid-month start)**: When `period_start = agreement.start_date` and `EXTRACT(DAY FROM agreement.start_date) > 1`, `due_date = agreement.start_date` (due on check-in / agreement start).
   - **First period starting on the 1st & all subsequent monthly periods**:
     $$\text{due\_date} = \text{make\_date}\big(Y, M, \min(\text{due\_day}, \text{days\_in\_month}(Y, M))\big)$$
   - Example: If `due_day = 31`, February 2025 yields `2025-02-28`, February 2024 yields `2024-02-29`, April yields `2026-04-30`, and March yields `2026-03-31`.
2. **Daily**:
   - Each daily period `[d, d + 1)` has `due_date = d` (due at the beginning of that daily period).

---

## 6. Versioned Rent Terms & Rent Changes

1. **Model**: Stored in `public.rent_agreement_terms (id, property_id, agreement_id, effective_from, rent_amount_paise, notes, created_by, created_at)`.
2. **No Overlap & No Gap Invariants**:
   - `UNIQUE (agreement_id, effective_from)` prohibits two terms on the same date.
   - Every term must satisfy `effective_from >= agreement.start_date` (and `effective_from <= agreement.end_date` when `end_date IS NOT NULL`).
   - Activating an agreement (or computing rent) requires a term with `effective_from = agreement.start_date` (or `<= C_start` for any chargeable day).
   - If any chargeable day in `[C_start, C_end)` has **no** term with `effective_from <= day`, or if input terms contain duplicate `effective_from` dates or non-positive amounts, the calculation **must raise an explicit validation error** (never default to `0` or guess).
3. **Immutability**:
   - Terms may be edited only while parent `rent_agreements.status = 'draft'`.
   - Once parent agreement becomes `'active'`, `'ended'`, or `'cancelled'`, existing `rent_agreement_terms` rows are **100% immutable** (`UPDATE` and `DELETE` blocked).
   - Rent changes on an `'active'` agreement are recorded solely by `INSERT`ing a new `rent_agreement_terms` row with its `effective_from` date. New terms cannot be inserted once an agreement is `'ended'` or `'cancelled'`.
4. **Mid-Period Changes**:
   - Partition `[C_start, C_end)` at every `term.effective_from` falling strictly inside `(C_start, C_end)`. Each slice `[slice_start, slice_end)` carries `days = slice_end - slice_start` and the rate active on `slice_start`. Sum `days * rate` across all slices and apply `ROUND_HALF_UP` once using `D`.

---

## 7. Agreement Lifecycle & Stay Transfer Semantics

1. **Statuses**: `'draft' | 'active' | 'ended' | 'cancelled'`.
   - `INSERT` begins as `'draft'` (or via owner atomic helper RPC `public.create_rent_agreement()` which creates `'draft'`, adds the initial term at `start_date`, and transitions to `'active'` or historical `'ended'`).
   - Valid transitions:
     - `'draft' -> 'active'` (requires `stay.status = 'active'`, an initial term with `effective_from = start_date`, and no overlapping non-cancelled agreement on the stay).
     - `'draft' -> 'ended'` (permitted only when `stay.status IN ('vacated', 'transferred')` for historical backfill, requiring `end_date >= start_date`, `end_date <= stay.check_out_date`, and initial term at `start_date`).
     - `'draft' -> 'cancelled'` (terminal; `0` active charge).
     - `'active' -> 'ended'` (requires `end_date >= start_date` and `end_date <= stay.check_out_date` when stay is closed).
     - `'ended'` and `'cancelled'` are **100% terminal and immutable** across all columns.
     - `'active' -> 'draft'` and `'active' -> 'cancelled'` are **rejected**.
2. **Non-Overlapping Agreements on a Stay**:
   - At most one `'active'` agreement per `stay_id` and per `tenant_id` (partial unique indexes).
   - Non-cancelled agreements (`status IN ('draft', 'active', 'ended')`) on the same `stay_id` cannot have overlapping `[start_date, COALESCE(end_date, 'infinity'))` date ranges (`daterange(..., '[)')`).
3. **Stage 03 Checkout & Transfer Integration**:
   - Agreements bind strictly to `(stay_id, tenant_id, property_id) -> public.tenant_stays(id, tenant_id, property_id)`.
   - An additive `AFTER UPDATE OF status ON public.tenant_stays` trigger (`sync_rent_agreement_on_stay_close_trg`, `SECURITY DEFINER`, `OWNER TO postgres`) runs whenever a stay closes (`'active' -> 'vacated' | 'transferred'`):
     - Rejects closing/transferring if any non-cancelled agreement on that stay has `start_date > NEW.check_out_date`.
     - Automatically closes any `'active'` agreement on that stay (`status = 'ended'`, `end_date = LEAST(COALESCE(end_date, NEW.check_out_date), NEW.check_out_date)`, `updated_by = COALESCE(NEW.closed_by, auth.uid())`).
     - Automatically cancels any unactivated `'draft'` agreement on that stay (`status = 'cancelled'`).
   - Replacement stays created by `public.transfer_tenant_bed()` start with **no** rent agreement; terms are never silently cloned or carried forward.

---

## 8. Worked Examples

1. **Full 30-Day / 31-Day Month**:
   - Agreement: `'monthly'`, `start_date = 2026-04-01`, `due_day = 5`, rate `1,000,000` paise (₹10,000.00).
   - Period `[2026-04-01, 2026-05-01)`: `occupied_days = 30`, `D = 30`, `N = 30 * 1,000,000 = 30,000,000`, `amount = 1,000,000` paise (`₹10,000.00`), `due_date = 2026-04-05`.
2. **Mid-Month Check-In (Rounding Example)**:
   - Agreement: `'monthly'`, `start_date = 2026-01-22`, rate `1,000,000` paise (₹10,000.00), `due_day = 1`.
   - Period 1 `[2026-01-22, 2026-02-01)`: `occupied_days = 10`, `D = 31`, `N = 10,000,000`.
   - `10,000,000 / 31 = 322,580` remainder `20`. Since `2 * 20 = 40 >= 31`, rounds up to **`322,581` paise (`₹3,225.81`)**. `due_date = 2026-01-22` (first partial period due on check-in).
3. **Leap Year vs. Non-Leap Year February & `due_day` Clamping**:
   - Agreement: `'monthly'`, `start_date = 2024-02-15`, `due_day = 31`, rate `900,000` paise (₹9,000.00).
   - Feb 2024 (`D = 29`): `[2024-02-15, 2024-03-01)` = `15` days. `15 * 900,000 = 13,500,000`. `13,500,000 / 29 = 465,517` rem `7` (`2*7=14 < 29`) → **`465,517` paise (`₹4,655.17`)**, `due_date = 2024-02-15`.
   - Mar 2024: `due_date = 2024-03-31`.
   - Feb 2025 (`D = 28`, ongoing): full Feb `[2025-02-01, 2025-03-01)` = `28` days, **`900,000` paise (`₹9,000.00`)**, `due_date = 2025-02-28` (`31` clamped to `28`).
4. **Mid-Period Checkout (Exclusive Checkout Date)**:
   - Agreement started `2026-04-01`, tenant checks out `2026-04-16`, rate `900,000` paise (₹9,000.00).
   - Occupied interval: `[2026-04-01, 2026-04-16)` = `15` days (`D = 30`). `15 * 900,000 / 30 = 450,000` paise (`₹4,500.00`). Tenant is not charged for `2026-04-16`.
5. **Same-Day Check-In & Checkout**:
   - `start_date = 2026-05-10`, `check_out_date = 2026-05-10`.
   - `[2026-05-10, 2026-05-10)` = `0` days → **`0` paise (`₹0`)**.
6. **Mid-Period Rent Change Without Intermediate Rounding**:
   - January 2026 (`D = 31`): `2026-01-01` rate `1,000,000` paise (₹10,000); `2026-01-16` rate increases to `1,250,000` paise (₹12,500).
   - Slice 1 (`[2026-01-01, 2026-01-16)`): `15 * 1,000,000 = 15,000,000` (unrounded exact numerator).
   - Slice 2 (`[2026-01-16, 2026-02-01)`): `16 * 1,250,000 = 20,000,000` (unrounded exact numerator).
   - Period sum `N = 35,000,000`, `D = 31`. `35,000,000 / 31 = 1,129,032` rem `8` (`2*8=16 < 31`) → **`1,129,032` paise (`₹11,290.32`)**.
   - *(Note: rounding slices individually would have yielded `483,871 + 645,161 = 1,129,032`, while with odd numerators like `15*1,000,001 + 16*1,000,001` rounding once preserves exact fractional cancellation.)*
7. **Bed Transfer Mid-Month**:
   - Stay 1 (`2026-03-01`, Bed 101-A, ₹8,000/mo) transfers to Stay 2 (Bed 102-A) on `2026-03-16`.
   - Stay 1 agreement stops at `end_date = 2026-03-16` (exclusive) → Stay 1 bills `[2026-03-01, 2026-03-16)` = `15/31 * 800,000` = **`387,097` paise (`₹3,870.97`)**.
   - Owner creates new agreement for Stay 2 starting `2026-03-16` at ₹12,000/mo → Stay 2 bills `[2026-03-16, 2026-04-01)` = `16/31 * 1,200,000` = **`619,355` paise (`₹6,193.55`)**, due `2026-03-16`.

---

## 9. Security, Permissions & Historical Reproducibility

- **Owner (`properties.owner_user_id = auth.uid()`)**:
  - Reads agreements, terms, and billing periods on all owned properties (including `'archived'`).
  - Creates/updates drafts, adds terms, activates, ends, cancels, and runs `generate_rent_billing_periods()` on `'active'` properties only.
- **Active Warden (`property_members.status = 'active'`)**:
  - `SELECT`-only on `rent_agreements`, `rent_agreement_terms`, and `rent_billing_periods` for assigned properties.
  - Zero `INSERT`, `UPDATE`, `DELETE`, or generation/mutation rights (`42501`).
- **Invited/Suspended/Revoked Wardens, Outsiders & `anon`**: Zero access.
- **Historical Reproducibility**:
  - `rent_agreement_terms` rows are immutable post-activation; `rent_billing_periods` stores `term_slices jsonb` + exact `occupied_days`, `denominator_days`, `due_date`, and `calculated_amount_paise` (superseding prior snapshots when re-generated rather than erasing history). Re-evaluating the pure engine with the original `start_date`, `end_date`, `due_day`, `billing_cycle`, and `terms` always reproduces the exact same paise output.
