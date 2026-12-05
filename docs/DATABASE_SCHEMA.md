# BinRo PG — Database Schema & Security Architecture (Stages 02, 03 & 04)

## 1. Overview

This document defines the Supabase PostgreSQL database foundation for **BinRo PG**:
- **Stage 02 / 02A / 02A.1**: Authenticated user profiles, multi-property ownership, property-scoped warden memberships, and the physical inventory hierarchy (`buildings` → `floors` → `rooms` → `beds`).
- **Stage 03 / 03A**: Tenant operational directory (`public.tenants`), bed allocation and stay history (`public.tenant_stays`), atomic bed transfers (`public.transfer_tenant_bed()`), lifecycle protections, occupied-hierarchy reassignment guards (`Stage 03A`), and top-down concurrency locking.
- **Stage 04**: Stay-bound rent agreements (`public.rent_agreements`), immutable versioned rent terms (`public.rent_agreement_terms`), persisted calculated billing period snapshots (`public.rent_billing_periods`), deterministic integer-paise calculation functions, stay-close agreement synchronization (`sync_rent_agreement_on_stay_close_trg`), and Rule 8 owner-only agreement mutation / warden read-only access.

**Scope Boundary:** Stage 05+ financial execution workflows (payments, payment allocations, security deposits, refunds, reminders, GST, tenant portals, and financial audit logs) as well as Aadhaar/PAN/KYC document storage remain intentionally excluded from Stage 04.

---

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1:1 synced via trigger"
    AUTH_USERS ||--o{ PROPERTIES : "owns (owner_user_id)"
    AUTH_USERS ||--o{ PROPERTY_MEMBERS : "assigned as warden (user_id)"
    AUTH_USERS ||--o{ PROPERTY_MEMBERS : "invites (invited_by)"
    PROPERTIES ||--o{ PROPERTY_MEMBERS : "has wardens"
    PROPERTIES ||--o{ BUILDINGS : "contains"
    PROPERTIES ||--o{ FLOORS : "contains"
    PROPERTIES ||--o{ ROOMS : "contains"
    PROPERTIES ||--o{ BEDS : "contains"
    BUILDINGS ||--o{ FLOORS : "has (building_id, property_id)"
    FLOORS ||--o{ ROOMS : "has (floor_id, property_id)"
    ROOMS ||--o{ BEDS : "has (room_id, property_id)"
    PROPERTIES ||--o{ TENANTS : "registers"
    PROPERTIES ||--o{ TENANT_STAYS : "records"
    TENANTS ||--o{ TENANT_STAYS : "stays (tenant_id, property_id)"
    BEDS ||--o{ TENANT_STAYS : "occupied via (bed_id, property_id)"
    TENANT_STAYS ||--o| TENANT_STAYS : "transfers from (previous_stay_id)"
    TENANT_STAYS ||--o{ RENT_AGREEMENTS : "binds (stay_id, tenant_id, property_id)"
    RENT_AGREEMENTS ||--o{ RENT_AGREEMENT_TERMS : "versioned terms (agreement_id, property_id)"
    RENT_AGREEMENTS ||--o{ RENT_BILLING_PERIODS : "snapshots (agreement_id, property_id)"

    PROFILES {
        uuid id PK,FK
        text full_name
        text phone_e164
        timestamptz created_at
        timestamptz updated_at
    }

    PROPERTIES {
        uuid id PK
        uuid owner_user_id FK
        text name
        text address_line
        text locality
        text city
        text state
        text postal_code
        text country_code
        text timezone
        text currency_code
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    PROPERTY_MEMBERS {
        uuid id PK
        uuid property_id FK
        uuid user_id FK
        text role
        text status
        uuid invited_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    BUILDINGS {
        uuid id PK
        uuid property_id FK
        text name
        boolean is_active
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    FLOORS {
        uuid id PK
        uuid property_id FK
        uuid building_id FK
        text floor_label
        integer sort_order
        boolean is_active
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    ROOMS {
        uuid id PK
        uuid property_id FK
        uuid floor_id FK
        text room_label
        boolean is_active
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    BEDS {
        uuid id PK
        uuid property_id FK
        uuid room_id FK
        text bed_label
        boolean is_active
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    TENANTS {
        uuid id PK
        uuid property_id FK
        text full_name
        text phone_e164
        text alternate_phone_e164
        text emergency_contact_name
        text emergency_contact_phone_e164
        text notes
        text status
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    TENANT_STAYS {
        uuid id PK
        uuid property_id FK
        uuid tenant_id FK
        uuid bed_id FK
        uuid previous_stay_id FK
        date check_in_date
        date check_out_date
        text status
        text notes
        uuid created_by FK
        uuid closed_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    RENT_AGREEMENTS {
        uuid id PK
        uuid property_id FK
        uuid tenant_id FK
        uuid stay_id FK
        text agreement_number
        text billing_cycle
        date start_date
        date end_date
        integer due_day
        text status
        uuid created_by FK
        uuid updated_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    RENT_AGREEMENT_TERMS {
        uuid id PK
        uuid property_id FK
        uuid agreement_id FK
        date effective_from
        bigint rent_amount_paise
        uuid created_by FK
        timestamptz created_at
    }

    RENT_BILLING_PERIODS {
        uuid id PK
        uuid property_id FK
        uuid agreement_id FK
        uuid stay_id FK
        uuid tenant_id FK
        text billing_cycle
        date period_start
        date period_end_exclusive
        date due_date
        integer occupied_days
        integer denominator_days
        bigint calculated_amount_paise
        jsonb term_slices
        text status
        uuid created_by FK
        timestamptz created_at
    }
```

---

## 3. Schemas & Access Exposure

| Schema | Purpose | Exposed via Supabase Data API? |
|---|---|---|
| `public` | Core domain tables (`profiles`, `properties`, `property_members`, `buildings`, `floors`, `rooms`, `beds`, `tenants`, `tenant_stays`, `rent_agreements`, `rent_agreement_terms`, `rent_billing_periods`) and RPCs (`transfer_tenant_bed()`, `calculate_rent_period_preview()`, `preview_agreement_rent_schedule()`, `create_rent_agreement()`, `generate_rent_billing_periods()`) | Yes (protected by RLS + column/table grants + `REVOKE ALL` from `anon`/`PUBLIC`) |
| `app_private` | Internal `SECURITY DEFINER`/`INVOKER` triggers, phone normalization helpers, calendar/rounding helpers, top-down locking helper, and non-recursive RLS predicate functions | **No** (excluded from `[api].schemas` in `supabase/config.toml`) |

---

## 4. Table & Column Descriptions

### 4.1 `public.profiles`
Stores minimal application profile metadata for authenticated owners and wardens. Automatically created when a row is inserted into `auth.users`.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | — | PK, FK → `auth.users(id) ON DELETE CASCADE` |
| `full_name` | `text` | Yes | `NULL` | Non-empty when present; max 120 chars; user-editable |
| `phone_e164` | `text` | Yes | `NULL` | E.164 format (`^\+[1-9][0-9]{6,14}$`); synced from `auth.users.phone`; partial unique index when non-null |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_profiles_updated_at` |

### 4.2 `public.properties`
Represents a PG or hostel property owned by a single owner (`owner_user_id`). One owner may own an unlimited number of properties.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key |
| `owner_user_id` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT`; immutable via client `UPDATE` grants |
| `name` | `text` | No | — | Non-empty trimmed text, max 120 chars |
| `address_line` | `text` | Yes | `NULL` | Non-empty when present, max 240 chars |
| `locality` | `text` | Yes | `NULL` | Non-empty when present, max 120 chars |
| `city` | `text` | Yes | `NULL` | Non-empty when present, max 120 chars |
| `state` | `text` | Yes | `NULL` | Non-empty when present, max 120 chars |
| `postal_code` | `text` | Yes | `NULL` | Non-empty when present, max 20 chars |
| `country_code` | `text` | No | `'IN'` | ISO-3166 alpha-2 (`^[A-Z]{2}$`) |
| `timezone` | `text` | No | `'Asia/Kolkata'` | Non-empty IANA timezone string, max 64 chars |
| `currency_code` | `text` | No | `'INR'` | Restricted to `'INR'` for V1 |
| `status` | `text` | No | `'active'` | `'active'` or `'archived'` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_properties_updated_at` |

### 4.3 `public.property_members`
Models property-scoped warden memberships. Property ownership is canonical on `public.properties.owner_user_id`; owners are prevented from holding duplicate `warden` rows on their own properties.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `user_id` | `uuid` | No | — | FK → `auth.users(id) ON DELETE RESTRICT`; unique with `property_id` |
| `role` | `text` | No | `'warden'` | Restricted to `'warden'` in Stage 02 |
| `status` | `text` | No | `'active'` | `'invited'`, `'active'`, `'suspended'`, `'revoked'`; only `'active'` grants read access |
| `invited_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_property_members_updated_at` |

### 4.4 `public.buildings`
Top-level physical structure inside a property.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key; part of `UNIQUE (id, property_id)` |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `name` | `text` | No | — | Non-empty trimmed text, max 100 chars; unique per property (`lower(btrim(name))`) |
| `is_active` | `boolean` | No | `true` | Inventory lifecycle flag (deactivation replaces hard delete) |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_buildings_updated_at` |

### 4.5 `public.floors`
Floors belonging to a specific building and property.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key; part of `UNIQUE (id, property_id)` |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `building_id` | `uuid` | No | — | Composite FK `(building_id, property_id)` → `public.buildings(id, property_id) ON DELETE RESTRICT`; `guard_active_stay_floor_reassignment_trg` (`Stage 03A`) blocks reassignment while any bed under the floor has an active stay |
| `floor_label` | `text` | No | — | Non-empty trimmed text, max 60 chars; unique per building (`lower(btrim(floor_label))`) |
| `sort_order` | `integer` | No | `0` | Display ordering integer within building |
| `is_active` | `boolean` | No | `true` | Inventory lifecycle flag |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_floors_updated_at` |

### 4.6 `public.rooms`
Rooms belonging to a specific floor and property. Sharing capacity and occupancy logic are deferred to future stages.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key; part of `UNIQUE (id, property_id)` |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `floor_id` | `uuid` | No | — | Composite FK `(floor_id, property_id)` → `public.floors(id, property_id) ON DELETE RESTRICT`; `guard_active_stay_room_reassignment_trg` (`Stage 03A`) blocks reassignment while any bed in the room has an active stay |
| `room_label` | `text` | No | — | Non-empty trimmed text, max 60 chars; unique per floor (`lower(btrim(room_label))`) |
| `is_active` | `boolean` | No | `true` | Inventory lifecycle flag |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_rooms_updated_at` |

### 4.7 `public.beds`
Individual beds inside a room.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key; part of `UNIQUE (id, property_id)` added in Stage 03 |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `room_id` | `uuid` | No | — | Composite FK `(room_id, property_id)` → `public.rooms(id, property_id) ON DELETE RESTRICT`; `guard_active_stay_bed_reassignment_trg` (`Stage 03A`) blocks reassignment while the bed has an active stay |
| `bed_label` | `text` | No | — | Non-empty trimmed text, max 60 chars; unique per room (`lower(btrim(bed_label))`) |
| `is_active` | `boolean` | No | `true` | Represents **inventory enablement only**, NOT tenant occupancy (`guard_bed_deactivation_trg` blocks deactivation while an active stay exists) |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_beds_updated_at` |

### 4.8 `public.tenants` (Stage 03)
Operational tenant directory scoped to a single property. Tenant identity is strictly the UUID (`id`); phone numbers are optional and non-unique (`Decision B3`).

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key; part of `UNIQUE (id, property_id)` |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `full_name` | `text` | No | — | Trimmed non-empty text, max 120 chars |
| `phone_e164` | `text` | Yes | `NULL` | Normalized via `app_private.normalize_tenant_phone_e164()`; **non-unique** within property |
| `alternate_phone_e164` | `text` | Yes | `NULL` | Normalized E.164 format (`^\+[1-9][0-9]{6,14}$`) |
| `emergency_contact_name` | `text` | Yes | `NULL` | Non-empty when present, max 120 chars |
| `emergency_contact_phone_e164` | `text` | Yes | `NULL` | Normalized E.164 format (`^\+[1-9][0-9]{6,14}$`) |
| `notes` | `text` | Yes | `NULL` | Operational notes (non-empty when present, max 1000 chars); visible to active wardens (`Decision D1`) |
| `status` | `text` | No | `'active'` | `'active'` or `'archived'` (`guard_tenant_archival_trg` blocks archiving with an active stay; reactivation allowed) |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_tenants_updated_at` |

### 4.9 `public.tenant_stays` (Stage 03)
Stay allocation and bed-transfer lineage ledger. Enforces at most one `'active'` stay per bed and per tenant (`Decision C1`) and complete immutability once closed (`'vacated'` or `'transferred'`).

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key; part of `UNIQUE (id, property_id)`, `UNIQUE (id, tenant_id, property_id)`, `UNIQUE (id, check_out_date)` |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `tenant_id` | `uuid` | No | — | Composite FK `(tenant_id, property_id)` → `public.tenants(id, property_id) ON DELETE RESTRICT` |
| `bed_id` | `uuid` | No | — | Composite FK `(bed_id, property_id)` → `public.beds(id, property_id) ON DELETE RESTRICT` |
| `previous_stay_id` | `uuid` | Yes | `NULL` | Self-FKs `(previous_stay_id, tenant_id, property_id)` and `(previous_stay_id, check_in_date)`; 1:1 unique when non-null; populated solely via `transfer_tenant_bed()` |
| `check_in_date` | `date` | No | — | PostgreSQL `date`; immutable after insert |
| `check_out_date` | `date` | Yes | `NULL` | `NULL` iff `status = 'active'`; `>= check_in_date` when `'vacated'`/`'transferred'` |
| `status` | `text` | No | `'active'` | `'active'`, `'vacated'`, or `'transferred'` |
| `notes` | `text` | Yes | `NULL` | Operational notes (`<= 1000` chars); editable while `'active'`, immutable once closed |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `closed_by` | `uuid` | Yes | `NULL` | FK → `auth.users(id) ON DELETE RESTRICT`; `NULL` while `'active'`, populated on close |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_tenant_stays_updated_at` |

### 4.10 `public.rent_agreements` (Stage 04)
Stay-bound rent agreements (`start_date` inclusive, `end_date` exclusive). Enforces one `'active'` agreement per stay/tenant, non-overlapping periods on a stay, and automatic closure when a stay checks out or transfers.

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key; part of `UNIQUE (id, property_id)` |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `tenant_id` | `uuid` | No | — | Part of composite FK `(stay_id, tenant_id, property_id)` |
| `stay_id` | `uuid` | No | — | Composite FK `(stay_id, tenant_id, property_id)` → `public.tenant_stays(id, tenant_id, property_id) ON DELETE RESTRICT` |
| `agreement_number` | `text` | Yes | `NULL` | Auto-populated `'AGR-' || upper(substr(id, 1, 8))` when omitted; unique case-insensitively per property |
| `billing_cycle` | `text` | No | — | `'monthly'` or `'daily'`; immutable after activation |
| `start_date` | `date` | No | — | Inclusive; `>= stay.check_in_date`; immutable after activation |
| `end_date` | `date` | Yes | `NULL` | Exclusive; `>= start_date`, `<= stay.check_out_date` |
| `due_day` | `integer` | No | `1` | `1..31` clamped to shorter months; immutable after activation |
| `status` | `text` | No | `'draft'` | `'draft'`, `'active'`, `'ended'`, `'cancelled'`; `'ended'` requires non-null `end_date`; immutable once closed |
| `notes` | `text` | Yes | `NULL` | Non-empty when present, max 1000 chars |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `updated_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |
| `updated_at` | `timestamptz` | No | `pg_catalog.now()` | Auto-updated via `set_rent_agreements_updated_at` |

### 4.11 `public.rent_agreement_terms` (Stage 04)
Versioned rent rate terms in integer **paise** (`bigint`, `1 INR = 100 paise`). Draft terms can be corrected prior to activation; post-activation terms are immutable (new rates require inserting a new row with a future/non-overlapping `effective_from`).

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `agreement_id` | `uuid` | No | — | Composite FK `(agreement_id, property_id)` → `public.rent_agreements(id, property_id) ON DELETE RESTRICT` |
| `effective_from` | `date` | No | — | Inclusive start date; `UNIQUE (agreement_id, effective_from)`; within agreement bounds |
| `rent_amount_paise` | `bigint` | No | — | Strictly `> 0` integer paise |
| `notes` | `text` | Yes | `NULL` | Non-empty when present, max 500 chars |
| `created_by` | `uuid` | No | `auth.uid()` | FK → `auth.users(id) ON DELETE RESTRICT` |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable creation timestamp |

### 4.12 `public.rent_billing_periods` (Stage 04)
Deterministic persisted billing period snapshots populated exclusively by `public.generate_rent_billing_periods()` (`SECURITY DEFINER`, `OWNER TO postgres`). Clients have `SELECT`-only access (`0` direct `INSERT`/`UPDATE`/`DELETE` grants).

| Column | Type | Nullable | Default | Constraints / Notes |
|---|---|---|---|---|
| `id` | `uuid` | No | `gen_random_uuid()` | Primary key |
| `property_id` | `uuid` | No | — | FK → `public.properties(id) ON DELETE RESTRICT` |
| `agreement_id` | `uuid` | No | — | Composite FK `(agreement_id, property_id)` → `public.rent_agreements(id, property_id)` |
| `stay_id` | `uuid` | No | — | Composite FK `(stay_id, tenant_id, property_id)` → `public.tenant_stays` |
| `tenant_id` | `uuid` | No | — | Bound to stay's tenant |
| `billing_cycle` | `text` | No | — | `'monthly'` or `'daily'` |
| `period_start` | `date` | No | — | Inclusive period start |
| `period_end_exclusive` | `date` | No | — | Exclusive period end (`> period_start`) |
| `due_date` | `date` | No | — | Computed due date |
| `occupied_days` | `integer` | No | — | Chargeable days (`> 0`) |
| `denominator_days` | `integer` | No | — | Calendar days in month (`28..31`) or `1` (`daily`) |
| `calculated_amount_paise` | `bigint` | No | — | Rounded once per period via `ROUND_HALF_UP` (`>= 0`) |
| `term_slices` | `jsonb` | No | — | Ordered slice array (`term_id`, `effective_from`, `slice_start`, `slice_end_exclusive`, `days`, `rent_amount_paise`, `exact_numerator_paise`) |
| `status` | `text` | No | `'calculated'` | `'calculated'` or `'superseded'` (`UNIQUE (agreement_id, period_start) WHERE status = 'calculated'`) |
| `created_by` | `uuid` | No | — | Authenticated owner who triggered generation |
| `created_at` | `timestamptz` | No | `pg_catalog.now()` | Immutable snapshot creation timestamp |

---

## 5. Cross-Property Foreign-Key Integrity

Every inventory, occupancy, and rent agreement table carries `property_id` and enforces a **composite foreign key** against its parent's composite `UNIQUE` constraint:

- `floors (building_id, property_id)` → `buildings (id, property_id)`
- `rooms (floor_id, property_id)` → `floors (id, property_id)`
- `beds (room_id, property_id)` → `rooms (id, property_id)`
- `tenant_stays (tenant_id, property_id)` → `tenants (id, property_id)`
- `tenant_stays (bed_id, property_id)` → `beds (id, property_id)`
- `tenant_stays (previous_stay_id, tenant_id, property_id)` → `tenant_stays (id, tenant_id, property_id)`
- `tenant_stays (previous_stay_id, check_in_date)` → `tenant_stays (id, check_out_date)`
- `rent_agreements (stay_id, tenant_id, property_id)` → `tenant_stays (id, tenant_id, property_id)`
- `rent_agreement_terms (agreement_id, property_id)` → `rent_agreements (id, property_id)`
- `rent_billing_periods (agreement_id, property_id)` → `rent_agreements (id, property_id)`
- `rent_billing_periods (stay_id, tenant_id, property_id)` → `tenant_stays (id, tenant_id, property_id)`

This guarantees at the relational storage layer that an API caller cannot link records across different properties or break transfer/agreement lineage, even if they control multiple properties.

---

## 6. Owner & Warden Access Model (Stages 03 & 04)

- **Unauthenticated (`anon`)**: Zero table privileges (`REVOKE ALL`) and zero RLS policies across all tables and RPCs.
- **Profiles**: Authenticated users can `SELECT` and `UPDATE (full_name)` on their own row (`id = (SELECT auth.uid())`). Phone numbers (`phone_e164`) are read-only for clients and synchronized exclusively by `auth.users` triggers.
- **Owners (`properties.owner_user_id = auth.uid()`)**:
  - Can create, read, and update their own properties (excluding `owner_user_id`), reactivate an `'archived'` property back to `'active'`, manage `property_members`, and exercise full `SELECT`/`INSERT`/`UPDATE` on inventory (`buildings`, `floors`, `rooms`, `beds` when `properties.status = 'active'`), `public.tenants`, `public.tenant_stays`, `public.transfer_tenant_bed()`, `public.rent_agreements`, `public.rent_agreement_terms`, `public.create_rent_agreement()`, and `public.generate_rent_billing_periods()`.
  - Column-level `authenticated` `UPDATE` grants per inventory/agreement table remain owner-only via RLS:
    - `public.buildings`: `name, is_active`
    - `public.floors`: `building_id, floor_label, sort_order, is_active`
    - `public.rooms`: `floor_id, room_label, is_active`
    - `public.beds`: `room_id, bed_label, is_active`
    - `public.rent_agreements`: `agreement_number, billing_cycle, start_date, end_date, due_day, status, notes`
    - `public.rent_agreement_terms`: `effective_from, rent_amount_paise, notes` (draft-only via trigger)
- **Active Wardens (`property_members.status = 'active'`)**:
  - **Inventory**: Read-only (`SELECT`) on assigned properties and physical inventory (`buildings`, `floors`, `rooms`, `beds`). Zero inventory `INSERT`/`UPDATE`/`DELETE` rights (`Decision A1`).
  - **Tenants & Stays (`Decisions A1 & D1`)**: Can `SELECT` tenants and stays (including historical records on archived properties), `INSERT` tenants and check-ins, `UPDATE` permitted tenant columns (`full_name, phone_e164, alternate_phone_e164, emergency_contact_name, emergency_contact_phone_e164, notes, status`) and active stays (`notes` edits and `'vacated'` checkout) on `'active'` properties, and execute `public.transfer_tenant_bed()`. Zero `DELETE` privileges.
  - **Rent Agreements & Billing (`Stage 04 Rule 8`)**: Strictly **read-only (`SELECT`)** on `public.rent_agreements`, `public.rent_agreement_terms`, `public.rent_billing_periods`, and `public.preview_agreement_rent_schedule()` for assigned properties. Zero `INSERT`, `UPDATE`, `DELETE`, activation, ending, cancellation, term creation, or billing period generation privileges. When a warden checks out or transfers a stay, `sync_rent_agreement_on_stay_close_trg` (`SECURITY DEFINER`, `OWNER TO postgres`) closes any attached `'active'` agreement automatically without granting wardens agreement write privileges.
- **Invited / Suspended / Revoked Wardens & Non-Members**:
  - Cannot read or write property metadata, inventory, tenants, stays, transfers, rent agreements, rent terms, or billing periods.

### Non-Recursive RLS, Locking Helper & Transfer/Agreement Guards (`app_private`)
- `app_private.is_property_owner(uuid)`, `app_private.is_active_property_owner(uuid)`, `app_private.is_active_property_warden(uuid)`, `app_private.has_property_access(uuid)`, and `app_private.has_active_property_access(uuid)` (`STABLE SECURITY DEFINER`, `OWNER TO postgres`, `SET search_path = ''`) break mutual RLS recursion and bind strictly to `(SELECT auth.uid())`.
- `app_private.lock_and_validate_stay_target(uuid, uuid, uuid)` (`SECURITY DEFINER`, `OWNER TO postgres`, `SET search_path = ''`) verifies caller property membership, prevents cross-property UUID probing, acquires top-down `FOR SHARE` locks (`properties → buildings → floors → rooms → beds → tenants`) without granting wardens inventory `UPDATE` access, revalidates parent hierarchy (`40001` on concurrent move), and validates all active/tenant statuses (`23514`).
- `guard_tenant_stay_insert`, `guard_tenant_stay_update`, `guard_rent_agreement_write`, and `guard_rent_agreement_term_write` execute as `SECURITY INVOKER` so `current_user = 'postgres'` unforgeably identifies privileged internal RPCs (`transfer_tenant_bed()`, `sync_rent_agreement_on_stay_close()`) alongside secondary local GUCs.
- **Stage 03A Occupied-Hierarchy Guards**: `app_private.guard_active_stay_bed_reassignment()`, `app_private.guard_active_stay_room_reassignment()`, and `app_private.guard_active_stay_floor_reassignment()` (`VOLATILE SECURITY INVOKER`, `OWNER TO postgres`, `SET search_path = ''`, scoped via `WHEN (OLD.<parent_id> IS DISTINCT FROM NEW.<parent_id>)`) reject parent reassignment (`23514`) whenever any bed in that subtree holds an active stay, firing alphabetically ahead of Stage 02A.1 parent-validation triggers.

---

## 7. Index Strategy

- **RLS & Ownership Lookups**:
  - `properties_owner_user_id_idx (owner_user_id)`
  - `properties_owner_status_idx (owner_user_id, status)`
  - `property_members_user_status_idx (user_id, status, property_id)`
  - `property_members_property_status_idx (property_id, status)`
- **Case-Insensitive Uniqueness**:
  - `buildings_property_lower_name_uidx (property_id, lower(btrim(name)))`
  - `floors_building_lower_label_uidx (building_id, lower(btrim(floor_label)))`
  - `rooms_floor_lower_label_uidx (floor_id, lower(btrim(room_label)))`
  - `beds_room_lower_label_uidx (room_id, lower(btrim(bed_label)))`
- **Inventory Hierarchy Queries**:
  - `buildings_property_active_idx (property_id, is_active)`
  - `floors_property_building_sort_idx (property_id, building_id, sort_order)`
  - `floors_building_active_idx (building_id, is_active)`
  - `rooms_property_floor_active_idx (property_id, floor_id, is_active)`
  - `beds_property_room_active_idx (property_id, room_id, is_active)`
- **Tenant & Stay Indexes (Stage 03)**:
  - `tenants_property_status_name_idx (property_id, status, lower(btrim(full_name)))`
  - `tenants_property_phone_idx (property_id, phone_e164) WHERE phone_e164 IS NOT NULL` *(intentionally non-unique)*
  - `tenant_stays_one_active_per_bed_uidx (bed_id) WHERE status = 'active'`
  - `tenant_stays_one_active_per_tenant_uidx (tenant_id) WHERE status = 'active'`
  - `tenant_stays_previous_stay_uidx (previous_stay_id) WHERE previous_stay_id IS NOT NULL`
  - `tenant_stays_property_status_checkin_idx (property_id, status, check_in_date DESC)`
  - `tenant_stays_tenant_checkin_idx (tenant_id, check_in_date DESC, created_at DESC)`
  - `tenant_stays_bed_status_idx (bed_id, status)`
- **Rent Agreements, Terms & Billing Periods (Stage 04)**:
  - `rent_agreements_property_number_uidx (property_id, lower(btrim(agreement_number))) WHERE agreement_number IS NOT NULL`
  - `rent_agreements_one_active_per_stay_uidx (stay_id) WHERE status = 'active'`
  - `rent_agreements_one_active_per_tenant_uidx (tenant_id) WHERE status = 'active'`
  - `rent_agreements_property_status_idx (property_id, status, start_date DESC)`
  - `rent_agreements_stay_status_idx (stay_id, status)`
  - `rent_agreements_tenant_status_idx (tenant_id, status)`
  - `rent_agreement_terms_agreement_effective_idx (agreement_id, effective_from ASC)`
  - `rent_agreement_terms_property_idx (property_id, agreement_id)`
  - `rent_billing_periods_active_period_uidx (agreement_id, period_start) WHERE status = 'calculated'`
  - `rent_billing_periods_property_due_idx (property_id, status, due_date)`
  - `rent_billing_periods_agreement_idx (agreement_id, period_start ASC, created_at DESC)`
  - `rent_billing_periods_tenant_idx (tenant_id, status, period_start DESC)`
- **Audit/Foreign-Key Indexing**:
  - `profiles_phone_e164_uidx (phone_e164) WHERE phone_e164 IS NOT NULL`
  - `property_members_invited_by_idx (invited_by)`
  - `buildings_created_by_idx`, `floors_created_by_idx`, `rooms_created_by_idx`, `beds_created_by_idx`
  - `tenants_created_by_idx`, `tenant_stays_created_by_idx`, `tenant_stays_closed_by_idx`
  - `rent_agreements_created_by_idx`, `rent_agreements_updated_by_idx`, `rent_agreement_terms_created_by_idx`, `rent_billing_periods_created_by_idx`

---

## 8. Archive & Deactivation Strategy

- No `DELETE` privileges are granted to `anon` or `authenticated` on `properties`, `property_members`, `buildings`, `floors`, `rooms`, `beds`, `tenants`, `tenant_stays`, `rent_agreements`, `rent_agreement_terms`, or `rent_billing_periods`.
- All foreign keys on operational and inventory tables use `ON DELETE RESTRICT`.
- Lifecycle state is managed non-destructively:
  - `properties.status`: `'active'` ↔ `'archived'`. Archived properties remain readable for historical inventory, tenants, stays, and rent agreements/periods, while blocking all operational writes.
  - `property_members.status`: `'invited'` / `'active'` → `'suspended'` / `'revoked'`.
  - `buildings.is_active`, `floors.is_active`, `rooms.is_active`, `beds.is_active`: `true` ↔ `false` (occupied-bed deactivation and occupied-hierarchy moves blocked).
  - `tenants.status`: `'active'` ↔ `'archived'`.
  - `tenant_stays.status`: `'active'` → `'vacated'` | `'transferred'` (automatically closes attached active agreement to `'ended'` and cancels `'draft'` agreements).
  - `rent_agreements.status`: `'draft'` → `'active'` | `'cancelled'`, `'active'` → `'ended'` (immutable once `'ended'` or `'cancelled'`).

---

## 9. Future Extension Points

When business rules are approved in subsequent stages, the schema cleanly supports:
- **Payments, Allocations, Deposits & Immutable Financial Audit Ledger (Stage 05+)**: `payments`, `payment_allocations`, `security_deposits`, `deposit_transactions`, `refunds`, and append-only `financial_audit_logs` / `correction_requests` scoped by `property_id` and referencing `rent_billing_periods (id, property_id)` and `tenant_stays (id, property_id)`.
- **Granular Warden Permissions & Phone OTP Auth**: Extending `property_members` and wiring `src/lib/` to Supabase Auth and PostgREST/RPC adapters.
