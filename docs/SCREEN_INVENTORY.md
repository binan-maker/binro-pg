# BinRo PG — V1 Screen Inventory

This inventory documents every planned V1 screen, its target user role, purpose, core information, primary actions, navigation entry points, and required empty/loading/error states.

Note: In **Stage 01**, only the initial navigation shell and clearly marked placeholder screens exist. Business logic, Supabase queries, and calculations are excluded until subsequent stages.

---

## 1. Onboarding & Authentication

### 1.1 Welcome / Sign In (`/(auth)/sign-in`)
- **Purpose**: Authenticate PG owners and wardens using their mobile number via OTP.
- **User Role**: Owner, Warden (unauthenticated).
- **Main Information Displayed**: BinRo PG branding, mobile number input (`+91`), plain-language explanation of OTP sign-in.
- **Main Actions**: Enter 10-digit mobile number, request OTP, navigate to staff invitation entry if invited.
- **Navigation Entry Point**: Initial launch gate (when auth is connected) or Settings preview link in Stage 01.
- **States**:
  - *Empty*: Blank phone field with helper hint.
  - *Loading*: Sending OTP spinner on submit button.
  - *Error*: Invalid phone number, rate-limit, or SMS delivery failure message with retry.

### 1.2 OTP Verification (`/(auth)/verify-otp` — Planned)
- **Purpose**: Verify the SMS one-time passcode to establish a user session.
- **User Role**: Owner, Warden.
- **Main Information Displayed**: Masked mobile number, 6-digit OTP input, resend timer.
- **Main Actions**: Submit OTP, edit mobile number, resend OTP.
- **Navigation Entry Point**: Submitted from Sign In screen.
- **States**:
  - *Loading*: Verifying passcode indicator.
  - *Error*: Incorrect or expired OTP with clear retry prompt.

### 1.3 Staff Invitation Acceptance (`/(auth)/invite`)
- **Purpose**: Allow an invited warden to accept a property invitation from an owner.
- **User Role**: Invited Warden.
- **Main Information Displayed**: Inviting property name, assigned role/permissions summary, verification prompt.
- **Main Actions**: Accept invitation, decline/return to sign in.
- **Navigation Entry Point**: Deep link or manual invite entry from Sign In / Staff preview.
- **States**:
  - *Empty*: No pending invitation found for phone number.
  - *Loading*: Fetching invitation details.
  - *Error*: Expired or revoked invitation explanation.

---

## 2. Property Setup (Planned)

### 2.1 Initial Property Setup (`/(app)/property-setup` — Planned)
- **Purpose**: Guide a newly signed-up owner to create their first PG property.
- **User Role**: Owner.
- **Main Information Displayed**: Property name, city/locality, optional initial building count.
- **Main Actions**: Save property and continue to Home / Rooms.
- **Navigation Entry Point**: Post-auth onboarding when owner has zero properties.
- **States**:
  - *Loading*: Saving property profile.
  - *Error*: Validation errors (missing name) or network save failure with retry.

---

## 3. Primary Tab Destinations

### 3.1 Home (`/(app)/(tabs)/index`)
- **Purpose**: Give owners and wardens an immediate daily snapshot of their selected PG property and quick access to management modules.
- **User Role**: Owner, Warden.
- **Main Information Displayed**: Selected property name, occupancy overview (rooms/beds), active tenants count, rent collection summary, quick links to Reports, Staff, and Settings.
- **Main Actions**: Switch property (future), open Reports, open Staff, open Settings, navigate to Rooms/Tenants/Payments.
- **Navigation Entry Point**: Primary bottom tab #1 (Home).
- **States**:
  - *Empty*: Property not configured yet or zero rooms/tenants recorded.
  - *Loading*: Skeleton/spinner while loading property summary.
  - *Error*: Failed to load property summary with retry button.

### 3.2 Rooms (`/(app)/(tabs)/rooms`)
- **Purpose**: Manage buildings, floors, rooms, and bed capacity, and inspect current bed availability.
- **User Role**: Owner (full CRUD), Warden (view & permitted updates).
- **Main Information Displayed**: Building/floor filters, room list with bed counts (occupied vs. vacant), room sharing type.
- **Main Actions**: Add building/room (Owner), tap room to view beds, check vacant beds.
- **Navigation Entry Point**: Primary bottom tab #2 (Rooms).
- **States**:
  - *Empty*: No buildings or rooms added yet, with guided CTA to add the first room.
  - *Loading*: Loading room/bed inventory.
  - *Error*: Unable to fetch room list with retry.

### 3.3 Room Detail (`/(app)/rooms/[roomId]` — Planned)
- **Purpose**: Inspect individual beds in a room and see assigned tenants or allocate a vacant bed.
- **User Role**: Owner, Warden.
- **Main Information Displayed**: Room number, floor, default sharing capacity, per-bed status (`Vacant` / `Occupied` / `Inactive`), assigned tenant summary.
- **Main Actions**: Assign tenant to vacant bed, edit room/bed details (Owner), open assigned tenant profile.
- **Navigation Entry Point**: Tapping a room row on Rooms screen.
- **States**:
  - *Empty*: Room has no beds configured yet.
  - *Loading*: Fetching bed assignments.
  - *Error*: Room not found or failed to load.

### 3.4 Tenants (`/(app)/(tabs)/tenants`)
- **Purpose**: Maintain the active and past resident directory.
- **User Role**: Owner, Warden (subject to property permissions).
- **Main Information Displayed**: Searchable list of tenants, room/bed tag, rent cycle (`Monthly` / `Daily`), stay status (`Active` / `Vacated`).
- **Main Actions**: Search/filter tenants, add new tenant, open tenant detail.
- **Navigation Entry Point**: Primary bottom tab #3 (Tenants).
- **States**:
  - *Empty*: No tenants registered yet or search filter has zero matches.
  - *Loading*: Loading resident directory.
  - *Error*: Failed to fetch tenants with retry.

### 3.5 Tenant Detail (`/(app)/tenants/[tenantId]` — Planned)
- **Purpose**: View a tenant's complete stay profile, bed allocation, rent agreement, deposit, and payment history.
- **User Role**: Owner, Warden.
- **Main Information Displayed**: Tenant name, phone, check-in date, allocated room/bed, rent cycle (`Monthly` / `Daily`), agreed rent amount, security deposit, current balance, recent payments.
- **Main Actions**: Record payment, transfer room/bed, initiate vacate/move-out, edit permitted details.
- **Navigation Entry Point**: Tapping a tenant on Tenants screen or Room Detail screen.
- **States**:
  - *Empty*: No payments recorded for this tenant yet.
  - *Loading*: Fetching tenant profile and ledger.
  - *Error*: Tenant record unavailable with retry.

### 3.6 Add / Edit Tenant & Bed Allocation (`/(app)/tenants/form` — Planned)
- **Purpose**: Admit a new tenant and assign them to an available bed with monthly or daily rent terms.
- **User Role**: Owner, Warden (with tenant permission).
- **Main Information Displayed**: Personal details, phone, check-in date, vacant bed picker, rent cycle (`Monthly` / `Daily`), rent rate, security deposit.
- **Main Actions**: Save tenant & allocate bed, cancel.
- **Navigation Entry Point**: CTA from Tenants or Room Detail.
- **States**:
  - *Empty*: No vacant beds available to allocate (clear inline guidance).
  - *Loading*: Submitting admission record.
  - *Error*: Validation errors or bed already occupied conflict.

### 3.7 Tenant Transfer & Vacating (`/(app)/tenants/[tenantId]/vacate` — Planned)
- **Purpose**: Move a tenant to a different bed or record their move-out and deposit settlement.
- **User Role**: Owner, Warden (with permission).
- **Main Information Displayed**: Current bed, target bed (for transfer) or move-out date, pending dues summary, security deposit held.
- **Main Actions**: Confirm bed transfer or confirm move-out (guarded by `ConfirmDialog`).
- **Navigation Entry Point**: Action menu on Tenant Detail screen.
- **States**:
  - *Loading*: Processing transfer or vacate update.
  - *Error*: Conflict or validation error with clear explanation.

### 3.8 Payments (`/(app)/(tabs)/payments`)
- **Purpose**: Track rent dues, record full or partial rent payments, manage advances/deposits, and initiate/review corrections.
- **User Role**: Owner, Warden.
- **Main Information Displayed**: Due status summary, recent payment transactions, pending rent obligations, correction status indicators.
- **Main Actions**: Record payment, filter by due/paid/partial, open payment detail for correction/audit inspection.
- **Navigation Entry Point**: Primary bottom tab #4 (Payments).
- **States**:
  - *Empty*: No rent cycles or payment receipts recorded yet.
  - *Loading*: Fetching rent ledger and receipts.
  - *Error*: Failed to load payments with retry.

### 3.9 Record Payment (`/(app)/payments/record` — Planned)
- **Purpose**: Record a full, partial, advance, or security deposit payment against a tenant's ledger.
- **User Role**: Owner, Warden.
- **Main Information Displayed**: Tenant selector, due period, outstanding balance, payment amount (`₹`), payment mode (Cash / UPI / Bank), payment date, optional note.
- **Main Actions**: Save payment receipt (appends immutable ledger record).
- **Navigation Entry Point**: CTA on Payments or Tenant Detail screen.
- **States**:
  - *Loading*: Saving receipt.
  - *Error*: Invalid amount, missing mode, or network failure.

### 3.10 Payment Detail & Correction Request (`/(app)/payments/[paymentId]` — Planned)
- **Purpose**: View original payment receipt, full audit history, and initiate or review a reversal/correction without overwriting the original record.
- **User Role**: Owner (approve/reverse), Warden (view & request immediate correction within window).
- **Main Information Displayed**: Original payment details, immutable ledger ID, correction window status, correction reason, linked reversal/adjustment entries, owner approval status.
- **Main Actions**: Request correction (Warden within window), approve/reject correction (Owner).
- **Navigation Entry Point**: Tapping a payment row on Payments or Tenant Detail.
- **States**:
  - *Loading*: Fetching receipt and audit chain.
  - *Error*: Payment not found or correction window expired notice.

---

## 4. Secondary Destinations

### 4.1 Reports (`/(app)/reports`)
- **Purpose**: Provide owners and permitted wardens with clear occupancy, collection, pending dues, and audit reports.
- **User Role**: Owner (all reports including financial audit), Warden (permitted operational summaries).
- **Main Information Displayed**: Monthly collection register, vacant bed report, pending rent list, financial correction/audit log.
- **Main Actions**: Select month/period, switch report category, inspect audit entries.
- **Navigation Entry Point**: Home screen ("Management & Oversight" -> Reports) and Settings.
- **States**:
  - *Empty*: No transactions or records for the selected period.
  - *Loading*: Generating report view.
  - *Error*: Unable to load report data with retry.

### 4.2 Staff & Wardens (`/(app)/staff`)
- **Purpose**: Allow property owners to invite wardens, view active staff, and manage property-specific permissions.
- **User Role**: Owner.
- **Main Information Displayed**: Active staff list, pending warden invitations, assigned properties, permission summary per warden.
- **Main Actions**: Invite warden by phone number, adjust property permissions, revoke access (guarded by `ConfirmDialog`).
- **Navigation Entry Point**: Home screen ("Management & Oversight" -> Staff & Wardens) and Settings.
- **States**:
  - *Empty*: No wardens added yet, with CTA to invite a warden.
  - *Loading*: Loading staff roster and invitations.
  - *Error*: Permission denied (for non-owners) or failed to load staff list.

### 4.3 Settings (`/(app)/settings`)
- **Purpose**: Centralize application configuration, property preferences, formatting defaults, account session actions, and (in Stage 01) the UI foundation preview.
- **User Role**: Owner, Warden.
- **Main Information Displayed**: App version, active user role & phone (future), active property selection, Stage 01 UI foundation preview.
- **Main Actions**: Navigate to property settings (Owner), sign out (guarded by `ConfirmDialog` in future stages), inspect foundation components (Stage 01).
- **Navigation Entry Point**: Home header gear icon or Home screen list row.
- **States**:
  - *Loading*: Loading profile/property settings (future).
  - *Error*: Failed to save preference with retry.
