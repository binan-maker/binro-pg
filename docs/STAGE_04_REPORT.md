# BinRo PG — Stage 04 Report: Rent Agreements & Deterministic Rent Calculation Engine

## 1. Summary of Completed Work

Implemented **Stage 04 — Rent Agreements & Deterministic Rent Calculation Engine** on top of the completed Stage 01, 02, 02A, 02A.1, 03, and 03A foundations, adhering strictly to all approved business rules (`docs/DECISIONS.md` §5 and `docs/STAGE_04_RENT_CALCULATION_SPEC.md`):

- **Database Schema & Calculation Engine (`supabase/migrations/20261130100000_stage_04_rent_agreements_and_calculations.sql`)**:
  - `public.rent_agreements`: Stay-bound agreements (`stay_id, tenant_id, property_id -> tenant_stays`), `billing_cycle IN ('monthly', 'daily')`, inclusive `start_date`, exclusive `end_date`, `due_day (1..31)`, status lifecycle (`'draft' -> 'active' | 'ended' | 'cancelled'`), partial unique indexes enforcing one active agreement per stay and per tenant, non-overlapping stay date ranges, and closed immutability.
  - `public.rent_agreement_terms`: Versioned integer-paise (`bigint`) rate terms (`rent_amount_paise > 0`), `UNIQUE (agreement_id, effective_from)`, draft-only editability, post-activation historical immutability, and append-only rate changes via new versioned rows.
  - `public.rent_billing_periods`: Deterministic billing period snapshots (`SELECT`-only for `authenticated`, `term_slices jsonb`, `'calculated' | 'superseded'`) generated solely by `public.generate_rent_billing_periods()` (`SECURITY DEFINER`, `OWNER TO postgres`) under strict top-down Tier `7 -> 8 -> 9 -> 10` locking.
  - **Stage 03 Checkout & Transfer Integration**: `app_private.sync_rent_agreement_on_stay_close()` (`AFTER UPDATE OF status ON public.tenant_stays`, `SECURITY DEFINER`, `OWNER TO postgres`) automatically closes active agreements at `check_out_date` and cancels drafts on stay checkout or `transfer_tenant_bed()` without granting wardens write privileges and without silently cloning agreements onto replacement stays.
  - **Rule 8 Permissions**: Active owners mutate agreements/terms/periods on `'active'` properties; active wardens have read-only (`SELECT` + schedule preview) visibility on assigned properties with zero `INSERT`/`UPDATE`/`DELETE`/generation rights.
- **Deterministic TypeScript Engine (`src/features/rent/`)**:
  - Exact `BigInt` rational arithmetic and single-per-period `ROUND_HALF_UP` rounding (`0` floating-point math, `0` intermediate slice rounding) with 100% parity to PostgreSQL functions.
  - Pure calendar ISO `YYYY-MM-DD` date handling (leap/non-leap Feb, 28/29/30/31-day denominators, exclusive end dates, due-day clamping, first partial period due on check-in).
  - Pure lifecycle & Rule 8 role-permission validators + `15` deterministic unit tests (`src/features/rent/__tests__/calculation.test.ts`).
- **Disconnected Stage 04 App Preview (`src/app/(app)/rent-preview/index.tsx` & `src/features/rent/RentCalculatorPreview.tsx`)**:
  - Local preview screen reachable from both `Payments` and `Tenants` tabs with Owner vs. Warden role toggle, PG calendar edge-case presets, draft/term/lifecycle builders gated by `ConfirmDialog`, and explicit Stage 04 disconnected preview notice (`"Calculates rent due only, never recorded as paid"`).

---

## 2. Files Created & Modified

### Created
- `docs/STAGE_04_RENT_CALCULATION_SPEC.md`
- `docs/STAGE_04_REPORT.md`
- `supabase/migrations/20261130100000_stage_04_rent_agreements_and_calculations.sql`
- `supabase/tests/database/05_rent_agreements_schema.sql` (`plan(55)`)
- `supabase/tests/database/06_rent_agreements_rls_and_calculations.sql` (`plan(80)`)
- `src/features/rent/types.ts`
- `src/features/rent/dates.ts`
- `src/features/rent/calculation.ts`
- `src/features/rent/lifecycle.ts`
- `src/features/rent/index.ts`
- `src/features/rent/RentCalculatorPreview.tsx`
- `src/features/rent/__tests__/calculation.test.ts`
- `src/app/(app)/rent-preview/index.tsx`

### Modified
- `docs/DECISIONS.md` — Updated §2 items #3–#4 and appended §5 Stage 04 decisions.
- `docs/DATABASE_SCHEMA.md` — Added `rent_agreements`, `rent_agreement_terms`, `rent_billing_periods`, Mermaid links, composite FKs, Rule 8 access model, and Stage 04 indexes.
- `docs/TECHNICAL_ARCHITECTURE.md` — Documented `src/features/rent/`, `/rent-preview` route, Stage 04 migration, and disconnected preview boundary.
- `src/utils/format.ts` — Added `formatPaiseInr(amountPaise)` and timezone-safe `formatIsoDateToIndian(isoDate)` while preserving Stage 01 helpers.
- `src/types/navigation.ts` — Added `APP_ROUTES.RENT_PREVIEW`.
- `src/app/(app)/_layout.tsx` — Registered `rent-preview/index` stack route.
- `src/app/(app)/(tabs)/payments.tsx` — Added entry row to Stage 04 Rent Agreements & Calculation Preview.
- `src/app/(app)/(tabs)/tenants.tsx` — Added entry row to Stage 04 Rent Agreement & Proration Preview.

### Untouched Baseline Files Verified
- Historical migrations (`20261129204500`, `20261129210000`, `20261129211500`, `20261130052000`, `20261130080000`): **Unmodified**.
- Baseline pgTAP tests (`01`–`04`, 365 assertions): **Unmodified**.
- `package.json` & `app.json`: **Unmodified** (no `@supabase/supabase-js` or external dependencies added).

---

## 3. Checks & Tests Executed (Observed Results)

| Check | Command | Result |
|---|---|---|
| Deterministic TS Unit Tests | `bun test src/features/rent/__tests__/calculation.test.ts` | **PASS** — `15 pass, 0 fail` |
| Strict TypeScript Check | `bunx tsc --noEmit` | **PASS** — `0` errors |
| Expo ESLint | `bunx expo lint` | **PASS** — `0` errors, `0` warnings |
| Expo Project Diagnostics | `bunx expo-doctor` | **PASS** — `20/20 checks passed` |
| Expo Bundle & Route Export | `bunx expo export --platform web --output-dir /tmp/binro-export-check` | **PASS** — `904` server modules, `870` web modules bundled cleanly (output dir removed) |
| Stage 04 SQL Static Audit | `node -e ...` + `grep` on `20261130100000` | **PASS** — `0` `USING (true)`, `0` `ON DELETE CASCADE`, `0` invalid `pg_catalog.` keywords, `11/11` functions pinned `SET search_path = ''` and `OWNER TO postgres` |
| Stage 04 pgTAP Assertion Audit | `node -e ...` on `05` & `06` | **PASS** — `05_rent_agreements_schema.sql` (`plan: 55, actual: 55`), `06_rent_agreements_rls_and_calculations.sql` (`plan: 80, actual: 80`) |

---

## 4. Database & pgTAP Runtime Execution Status

- **`supabase db reset` / `supabase test db` (pgTAP tests `01`–`06`)**: **NOT EXECUTED** in this container.
- **Reason**: `which supabase docker psql pg_prove` confirmed none of these tools are installed in the container environment, so no local PostgreSQL/Supabase engine exists here.
- **Developer Verification Commands**:
  ```bash
  npx supabase start
  npx supabase db reset
  npx supabase test db
  ```
- **Remote Deployment**: **NOT deployed** (`0` remote Supabase commands executed).

---

## 5. Stage 05 Scope Boundary Confirmation

Payments, payment allocations, partial payment status tracking, security deposits, deposit deductions/refunds, automated reminders, GST/tax calculation, and tenant accounts remain **excluded** from Stage 04 and deferred to Stage 05+.
