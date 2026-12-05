# BinRo PG — Technical Architecture

## 1. Runtime & Expo Architecture

BinRo PG is built on the Expo managed workflow targeting **Android** as the primary launch platform, while maintaining compatibility across iOS and Web for development convenience.

- **Expo SDK**: `~58.1.0`
- **React Native**: `0.88.1`
- **React**: `19.3.0`
- **Expo Router**: `~58.0.33`
- **TypeScript**: `~6.0.3` (strict mode enabled via `expo/tsconfig.base` + `"strict": true`)
- **New Architecture / React Compiler**: Enabled as configured in `app.json` (`experiments.typedRoutes: true`, `experiments.reactCompiler: true`).
- **Managed Workflow**: No manual `android/` or `ios/` native directories exist. Native configuration is managed cleanly through `app.json` and Expo config plugins.

---

## 2. Expo Router Structure

All route files live under `src/app/`. Non-route components, hooks, feature UI, constants, and utilities live outside `src/app/`.

```text
src/app/
  _layout.tsx                  # Root Stack, SafeAreaProvider, ThemeProvider, StatusBar, SplashScreen
  (auth)/
    _layout.tsx                # Auth Stack (no bottom tabs)
    sign-in.tsx                # /sign-in — Phone OTP foundation preview
    invite.tsx                 # /invite — Warden invitation acceptance preview
  (app)/
    _layout.tsx                # App Stack wrapping primary tabs and secondary screens
    (tabs)/
      _layout.tsx              # 4-tab JS Bottom Tab Navigator (expo-router/js-tabs)
      index.tsx                # / — Home
      rooms.tsx                # /rooms — Rooms
      tenants.tsx              # /tenants — Tenants
      payments.tsx             # /payments — Payments
    reports/
      index.tsx                # /reports — Reports (secondary stack route)
    staff/
      index.tsx                # /staff — Staff & Wardens (secondary stack route)
    settings/
      index.tsx                # /settings — Settings (secondary stack route)
    rent-preview/
      index.tsx                # /rent-preview — Stage 04 disconnected Rent Agreements & Math preview
```

### Routing Decisions & Deviations from Starter Template

1. **No Root `src/app/index.tsx`**: Because route groups like `(app)` and `(tabs)` do not add URL path segments in Expo Router, having both `src/app/index.tsx` and `src/app/(app)/(tabs)/index.tsx` would create duplicate `/` routes. `(app)/(tabs)/index.tsx` is therefore the single canonical `/` Home route. Similarly, `(auth)` uses named routes (`sign-in.tsx`, `invite.tsx`) rather than `index.tsx`.
2. **Cross-Platform JS Bottom Tabs (`expo-router/js-tabs`)**: The Expo starter template used `NativeTabs` paired with a separate `app-tabs.web.tsx` and PNG tab icons. BinRo PG uses `Tabs` from `expo-router/js-tabs` with `AppIcon` (`expo-symbols`) and safe-area bottom insets, providing a single Android-first Material-style bottom bar that renders reliably on Android, iOS, and Web without duplicate web-only navigation files.

---

## 3. Directory & Module Organisation

```text
src/
  app/                         # Route definitions only (thin screen wrappers)
  components/
    ui/                        # Reusable design-system primitives (AppButton, AppInput, AppText, AppIcon,
                               # SurfaceCard, StatusBadge, SectionHeader, ListRow, EmptyState,
                               # LoadingState, ErrorState, ConfirmDialog)
    layout/                    # Shell & page framing (ScreenContainer, ScreenHeader,
                               # FoundationBanner, PlannedCapabilityList)
  constants/
    theme.ts                   # Color palettes (LightPalette, DarkPalette), Spacing, Radii,
                               # Typography, IconSizes, TouchTargets, LayoutConstants
  features/
    modules.ts                 # Stage 01 capability descriptors per domain
    home/                      # Home-specific UI (FoundationOverviewCard)
    rent/                      # Stage 04 deterministic BigInt rent engine, lifecycle/permission helpers,
                               # local RentCalculatorPreview UI, and __tests__/calculation.test.ts
    settings/                  # Settings-specific UI (UiFoundationPreview)
  hooks/
    use-color-scheme.ts        # Native color scheme hook
    use-color-scheme.web.ts    # Hydration-safe web color scheme hook
    use-theme.ts               # Resolves active ThemeColors (light mode default for Stage 01)
  lib/
    config.ts                  # Non-secret public application metadata & backend boundary flag
  types/
    common.ts                  # Shared domain/UI foundation types (UserRole, RentCycle, AsyncUiState, etc.)
    navigation.ts              # Typed APP_ROUTES constants (including RENT_PREVIEW)
  utils/
    format.ts                  # INR currency formatting (formatInr, exact integer formatPaiseInr) & timezone-safe Indian date/phone helpers
```

---

## 4. TypeScript Conventions

- `"strict": true` in `tsconfig.json`.
- Path aliases `@/*` -> `./src/*` and `@/assets/*` -> `./assets/*`.
- Explicit prop interfaces on all reusable components; avoid `any`.
- Route files in `src/app/` stay concise and delegate reusable layout/UI to `src/components/` and feature UI to `src/features/`.

---

## 5. Theme & Design Tokens

All visual styling pulls from `src/constants/theme.ts` via `useTheme()` — hard-coded hex colors are avoided inside components:

- **Color Palette**: Restrained Deep Slate Teal (`#0F5C63`) primary, Slate Indigo (`#334E68`) secondary, calm off-white background (`#F6F8F9`), pure white elevated surface (`#FFFFFF`), high-contrast charcoal text (`#102027`), and semantic success/warning/error/info surfaces.
- **Dark Mode Readiness**: Both `LightPalette` and `DarkPalette` conform to `ColorPalette`. Stage 01 targets light mode via `useTheme()`, allowing future opt-in dark mode without component rewrites.
- **Touch Targets & Typography**: Minimum `48dp` touch targets (`TouchTargets.minimum`) for Android ergonomics, and minimum `12sp` badge / `13sp` caption / `15sp` body typography for legibility.

---

## 6. Supabase Database Foundation & Future Integration Boundary

**The mobile application remains disconnected from Supabase in Stages 02, 03, and 04** (no Supabase client SDK, auth session hooks, or runtime environment credentials are wired into `src/` yet). The `/rent-preview` screen runs the deterministic TypeScript Stage 04 calculation and role-permission engine locally with an explicit Stage 04 preview banner.

Stages 02–04 establish the PostgreSQL database foundation under `supabase/`:
- `supabase/config.toml` — Local Supabase CLI configuration keeping `app_private` unexposed from the Data API.
- `supabase/migrations/20261129204500_stage_02_core_foundation.sql` — Core tables (`profiles`, `properties`, `property_members`, `buildings`, `floors`, `rooms`, `beds`), composite foreign keys, triggers, least-privilege grants, and multi-tenant RLS policies.
- `supabase/migrations/20261129210000_stage_02a_hardening.sql` — Archived-property inventory write locks and active-parent enforcement on inventory creation.
- `supabase/migrations/20261129211500_stage_02a_1_update_and_correlation_fix.sql` — Explicit correlated table qualifications and `SECURITY INVOKER` parent reassignment guard triggers.
- `supabase/migrations/20261130052000_stage_03_tenants_and_occupancy.sql` — Tenant directory (`public.tenants`), occupancy/lineage ledger (`public.tenant_stays`), Indian/E.164 phone normalization, top-down `FOR SHARE` locking helper, lifecycle guards, and atomic `public.transfer_tenant_bed()` RPC.
- `supabase/migrations/20261130080000_stage_03a_occupied_reassignment_guards.sql` — Stage 03A additive `VOLATILE SECURITY INVOKER` guards preventing parent reassignment of occupied beds, rooms, or floors while an active stay exists.
- `supabase/migrations/20261130100000_stage_04_rent_agreements_and_calculations.sql` — Stage 04 stay-bound rent agreements (`public.rent_agreements`), immutable versioned rent terms (`public.rent_agreement_terms`), calculated billing period snapshots (`public.rent_billing_periods`), deterministic SQL calculation functions, owner RPCs, and stay-close agreement synchronization.
- `supabase/tests/database/` — pgTAP test suites verifying schema integrity, constraints, triggers, role-based RLS isolation, lifecycle guards, occupied-hierarchy reassignment protection, bed transfers, and Stage 04 rent calculation parity.

In future stages, `src/lib/` will house the Supabase client boundary and typed repository/service adapters, isolated from UI components:
- Authentication (Phone OTP via Supabase Auth) will guard `(app)` vs. `(auth)` route groups at the root layout level.
- Database access, Row-Level Security (RLS), and immutable payment ledger/correction audit tables will live behind typed domain services inside `src/features/*` and `src/lib/supabase/`.
- UI components will consume clean typed hooks and never construct raw database queries inside `src/app/` route files.

---

## 7. Environment Configuration Approach

- No secrets or private keys may ever be stored in client code or committed to the repository.
- Only public client variables (`EXPO_PUBLIC_*`) such as the future Supabase project URL and public anon key will be read from environment configuration when Stage 02+ introduces Supabase.
- Non-secret runtime metadata is exposed through `src/lib/config.ts`.

---

## 8. Error Handling Approach

- Every data-loading screen will support explicit `loading`, `empty`, `error`, and `ready` UI states using the shared `LoadingState`, `EmptyState`, and `ErrorState` components.
- Errors displayed to owners and wardens will be mapped into plain-language `AppDisplayError` objects (`title`, `message`, optional `code`) with actionable retry controls rather than raw stack traces or technical codes.
- Destructive or irreversible actions will be gated behind `ConfirmDialog`.

---

## 9. Testing Strategy

- **Static Type Validation**: `npx tsc --noEmit` (or `bunx tsc --noEmit`) with strict mode enabled.
- **Deterministic Business Logic Unit Tests**: `bun test` executing `src/features/rent/__tests__/calculation.test.ts` (fixed ISO dates, exact integer-paise `BigInt` assertions, `ROUND_HALF_UP` ties, leap-year/month boundaries, transfer stop boundaries, and Rule 8 permission checks).
- **Expo Project Diagnostics & Lint**: `bunx expo lint` and `npx expo-doctor` to validate SDK compatibility, `app.json`, and dependency versions.
- **Bundle & Route Verification**: `expo export` / Metro compilation check to verify all Expo Router routes resolve cleanly with zero missing imports or route conflicts across Android/Web.
- **Database Verification**: `supabase/tests/database/01`–`06` via `supabase test db` against local PostgreSQL 15 + pgTAP.
