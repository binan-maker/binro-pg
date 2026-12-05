# BinRo PG — Product Specification

## 1. Product Vision

**BinRo PG** is a practical, reliable mobile application built for Indian Paying Guest (PG) and hostel owners and wardens. It replaces paper admission registers, notebooks, and manual rent ledgers with a calm, fast, trustworthy digital workflow designed specifically for Android phones.

Many PG owners and wardens are not comfortable with complex accounting software or email-based registration. BinRo PG prioritizes plain language, one-handed mobile ergonomics, and strict financial record integrity over visual clutter or unnecessary complexity.

---

## 2. Target Users

### Primary Users

1. **PG / Hostel Owners (`owner`)**
   - Own or operate one or more PG properties/buildings.
   - Need accurate occupancy visibility, reliable rent & deposit tracking, staff oversight, and clear financial accountability.
   - Control property setup, staff invitations, warden permissions, and oversight/approval of financial corrections.

2. **PG Wardens / Caretakers (`warden`)**
   - Handle day-to-day operations on site: showing vacant beds, onboarding tenants, collecting full or partial rent payments, and noting move-outs.
   - Need fast, straightforward mobile screens with minimal steps and clear labels.
   - Receive property-specific operational permissions from the owner.

### Non-Users in V1

- **Tenants / Residents**: Tenants are managed as records inside BinRo PG and do not have a tenant-facing mobile app or login in V1.

---

## 3. Core Problems Solved

1. **Paper Register Fragility**: Admission books, rent notebooks, and sticky notes are easily lost, damaged, or out of sync across owner and warden.
2. **Partial Payment Confusion**: Indian PG tenants frequently pay rent in multiple partial instalments or combine advances with rent; manual books make remaining balances hard to verify.
3. **Mixed Rent Cycles**: Properties often host both long-term monthly residents and short-term daily-stay guests.
4. **Silent Edits & Trust Gaps**: When staff erase or overwrite figures in paper registers or basic spreadsheets, owners lose visibility into what changed and why.
5. **Unclear Bed Availability**: Owners and wardens need immediate clarity on vacant vs. occupied beds across floors and rooms.

---

## 4. Confirmed Product Decisions

1. Rent can be **monthly** or **daily**, depending on the tenant's agreement.
2. Tenants can pay in **full** or in **multiple partial payments**.
3. Wardens can initiate **immediate corrections within a short correction window**.
4. **Owner oversight and approval** must be supported after corrections.
5. **Original financial records must never be silently overwritten or deleted.**
6. **Financial corrections must preserve an audit trail.**
7. **Owners** control their property and staff.
8. **Wardens** receive **property-specific permissions**.
9. **Tenants do not need their own application in V1.**
10. **Android** is the primary launch platform.
11. The backend will use **Supabase** (planned; not connected in Stage 01).
12. The mobile app will use **React Native, Expo, and TypeScript**.

---

## 5. V1 Product Scope (Planned)

### Included in V1

- **Authentication & Onboarding**: Phone OTP authentication (primary), owner account setup, and warden invitation acceptance.
- **Property Structure**: Property profile, buildings, floors, rooms, sharing capacity, and individual beds.
- **Tenant Lifecycle**: Tenant profile records, room/bed allocation, room transfers, monthly/daily rent terms, security deposits, and vacating/move-out.
- **Rent & Payments**: Monthly and daily rent tracking, full and partial payment recording, advance payments, outstanding balances, security deposit ledger, and audited correction/reversal workflows.
- **Staff & Permissions**: Owner-managed staff directory, warden invitations, property-specific permission scoping, and owner correction review.
- **Reporting & Audit History**: Operational occupancy summaries, monthly collection registers, pending dues lists, and financial activity/audit logs.
- **Settings**: Property configuration, account management, and reference formatting (INR & Indian dates).

---

## 6. Features Excluded from V1

- Tenant-facing mobile application or self-service portal.
- Online payment gateway / automated UPI checkout integration (collections are recorded manually in V1).
- Automated push/SMS/WhatsApp notification pipelines (unless explicitly added in a future stage).
- Accounting exports for GST/tax filing or external ERP sync.
- Multi-currency support (V1 targets INR only).
- Complex biometric/hardware door-lock integrations.
- Dark mode UI rollout (tokens are structured for future enablement; light mode is the V1 target).
