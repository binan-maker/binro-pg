BinRo PG — Authentication & Onboarding Structure
1. Authentication screens
01. Login Screen
Required

Elements
- BinRo PG logo
- Welcome back
- Country selector (+91 India)
- Mobile number input
- Continue button
- Help / Support link
Navigation: Continue → OTP Verification.
02. OTP Verification
Required

Elements
- Mobile number being verified
- 6-digit OTP input
- Verify button
- Resend OTP with countdown
- Change mobile number
Navigation:
- Existing verified account → Main Dashboard.
- New account → Owner Profile Setup.
- Invalid OTP → Show error.
  03. Owner Profile Setup
  New users only
  
  Elements
- Welcome to BinRo PG
- Full name
- Continue button
Navigation: Continue → Property Setup.

2. Onboarding screens
04. Property Setup
Optional
Top navigation
- Back button
- Add your first property
- Skip for now (top-right)
Form fields
Field	Type
Property name	Text
Property type	PG / Hostel
State	Dropdown
City	Searchable input
PIN code	6-digit number
Area / Locality	Text
Full address	Multiline text
Buttons
- Save Property
- Skip for now
Navigation
- Successful save → Home Dashboard.
- Skip → Home Dashboard.
- Validation failure → Display field errors.
  
  05. Onboarding Completion
This should be a logical transition, not necessarily another screen.
- Property saved → Welcome to BinRo PG.
- Property skipped → Welcome to BinRo PG.
- Continue → Home Dashboard.

3. Complete navigation diagram
Login Screen

OTP Verification

Existing User

Authenticated


New User

Owner Profile Setup



Property Setup
Optional — Skip available

Home Dashboard

With or without a property


4. Authentication and onboarding rules
These rules should go into PLAN.md.
1. Phone number is the primary authentication method.
2. Use India's +91 country code by default.
3. OTP verification is mandatory.
4. Collect the owner's full name only for new users.
5. Do not create a separate business setup screen.
6. Property creation is optional during onboarding.
7. Skip must always take the user to the dashboard.
8. Existing users must not repeat onboarding unnecessarily.
9. An authenticated user without a property must be able to use the app and add a property later.
10. Never allow an unverified or unauthenticated user into protected application screens.
5. Proposed Expo Router folder structure
app/
├── _layout.tsx
│
├── (auth)/
│   ├── _layout.tsx
│   ├── login.tsx
│   └── verify-otp.tsx
│
├── (onboarding)/
│   ├── _layout.tsx
│   ├── owner-profile.tsx
│   └── property-setup.tsx
│
└── (main)/
    ├── _layout.tsx
    └── index.tsx

    1. Signup: No separate signup page. New users are automatically registered after successful OTP verification.
2. Login screen: Add a small checkbox/text: "By continuing, you agree to our Terms & Conditions and Privacy Policy."
3. Owner name screen: No additional agreement checkbox needed.
4. Terms & Conditions: Make the text clickable and open the respective document.
5. Privacy Policy: Make the text clickable and open the respective document.
Final flow: Login (phone number + agreement) → OTP Verification → Existing user: Dashboard / New user: Owner Name → Optional Property Setup → Dashboard.

# 3. HOME SCREEN

## 3.1 Bottom Navigation

The application must have a fixed bottom navigation bar with five tabs in this exact order:

1. **Home** – Opens the Home Screen.
2. **Finance** – Opens the Finance Screen.
3. **Tenants** – Opens the Tenants Screen.
4. **Property** – Opens the Property Screen.
5. **Settings** – Opens the Settings Screen.

The selected tab must have a clear active visual state. Navigation must preserve the appropriate screen state when switching tabs.

## 3.2 Home Screen – Top Header

### Left Side: Owner Profile
- Display the owner's profile image or a default profile icon.
- Display a welcome message: "Welcome 🙏".
- Tapping the profile image or profile area must navigate to the Settings Screen.

### Right Side: Support Actions
Display three icons:

1. **WhatsApp Icon** – Opens the configured BinRo PG WhatsApp support contact.
2. **Support Icon** – Opens the Support Screen.
3. **Notification Icon** – Opens the Notifications Screen.

Each icon must have a functional navigation or action. Do not leave decorative or non-functional buttons.

## 3.3 Property Selector

Display the currently selected property name with the label "Property" and a downward arrow.

When tapped, open a half-height bottom sheet.

### Property Selection Bottom Sheet

- Heading: "Select Property".
- Close button (X) on the top-right.
- "All Properties" option with a radio button.
- List all properties belonging to the logged-in owner's accessible properties.
- Each individual property must have a radio selection indicator.
- Display "+ Add New Property" at the bottom.

### Button Behaviour

- Close (X): Closes the bottom sheet without changing the current selection.
- All Properties: Selects all accessible properties and displays combined information.
- Individual Property: Selects that property and filters the Home Screen and Finance Screen information accordingly.
- Add New Property: Opens the Add Property Screen.

The selected property must remain selected when navigating between Home and Finance.

If the owner has no properties, display a suitable empty state and a clear Add New Property action. Do not create fake properties.

## 3.4 Global Search Bar

Display a full-width search bar below the header and property selector.

- Search icon inside the input.
- Placeholder: "Search Raghav or room 101..."

Search should support relevant records such as tenants, rooms and properties.

Tapping or entering a search query must open the Search Screen or display relevant search results. Search results must navigate to the corresponding tenant, room or property details screen.

## 3.5 Finance Overview

Display a section heading: "Finance Overview".

On the right side of the heading, provide a filter control.

### Filter Options

- All
- Due
- Collection
- Expenses

### Financial Information

Display the following ten financial metrics:

**Due**
1. This Month Due
2. Previous Month Due
3. Total Due

**Collection**
4. Today's Collection
5. This Month Collection
6. Previous Month Collection
7. Total Collection

**Expenses**
8. This Month Expenses
9. Previous Month Expenses
10. Total Expenses

### Behaviour

- All: Displays all ten financial metrics.
- Due: Displays only due-related metrics.
- Collection: Displays only collection-related metrics.
- Expenses: Displays only expense-related metrics.
- Each metric must display the correct calculated amount.
- Tapping a metric must navigate to the corresponding filtered section of the Finance Screen.
- Financial information must respect the currently selected property or All Properties selection.

Use scalable cards or boxes with suitable icons. The final visual arrangement will be decided during UI development.

## 3.6 Quick Summary

Below Finance Overview, display four compact summary items in one horizontal row:

1. Tenants – Total tenant count.
2. Beds – Total bed count.
3. Staff – Total staff count.
4. Dues – Total outstanding dues count or amount, with the exact display definition to be finalized.

Tapping each item must navigate to its corresponding section:

- Tenants → Tenants Screen.
- Beds → Property / Rooms section.
- Staff → Staff Management Screen.
- Dues → Finance Screen, filtered to outstanding dues.

All four values must respect the selected property filter.

## 3.7 Quick Actions

Display a Quick Actions section containing the following actions:

| Action | Destination |
|---|---|
| Add Tenant | Add Tenant Screen |
| Record Payment | Record Payment Screen |
| Add Dues | Add Dues Screen |
| Add Staff | Add Staff Screen |
| View Dues | Finance Screen – Due section |
| Add Expense | Add Expense Screen |
| Agreements | Agreements Screen |
| View Collection | Finance Screen – Collection section |
| View Expenses | Finance Screen – Expenses section |
| Settlement | Settlement Screen |
| Invite Staff | Staff Invitation Screen |
| Contacts | Contacts Screen |
| Property Details | Property Details Screen |

Each action must be clickable and navigate to its specified screen. On successful completion of an action, return to the relevant screen and refresh its displayed information.

Agreements functionality and its final workflow remain subject to product-scope confirmation.

## 3.8 Data and Display Rules

1. Display actual data from the connected account and database when backend integration is completed.
2. During UI development, use clearly identified mock data.
3. If there is no data, display zero values and helpful empty states.
4. Never display invented financial totals or fake property records.
5. All financial calculations must use the correct transaction and date ranges.
6. All property-dependent information must respect the selected property filter.
7. All Properties must show aggregated information without double-counting records.
8. Respect the logged-in user's role and permissions for every action.
9. Display loading, error and empty states wherever necessary.
10. Do not leave any button, icon, filter or navigation element non-functional.

## 3.9 Important Development Rules

- Build the Home Screen using reusable components.
- Keep the visual design clean, minimal and consistent with BinRo PG branding.
- Use the approved primary colour: #0F5C63.
- Use Lucide icons consistently.
- Make the layout responsive for different Android screen sizes.
- Keep UI components separate from business logic and database services.
- Build the complete Home Screen with mock data before integrating Supabase.
- Do not invent additional sections, fields, buttons or workflows without approval.

# 4. FINANCE SCREEN

## 4.1 Finance Screen Navigation

The Finance Screen must contain four internal tabs at the top:

1. Dues
2. Collection
3. Expenses
4. Refunds

These are internal tabs within the Finance Screen, NOT separate bottom navigation pages.

Switching between tabs must update the content inside the Finance Screen without navigating away from it.

### Property Selector

At the top-right corner of the Finance Screen, display the currently selected property name with a dropdown arrow.

- Tapping it opens the same Select Property bottom sheet used on the Home Screen.
- Allow All Properties and individual property selection.
- Selecting a property filters all financial information to that property.
- Selecting All Properties displays aggregated financial information.
- Keep the property selection synchronized between Home and Finance.

---

## 4.2 DUES TAB

### Financial Summary

Display four summary boxes in a two-column layout:

**First row:**
1. Total Due
2. This Month Due

**Second row:**
3. Previous Month Due
4. On-Time Payment (%)

### Search Bar

Display a full-width search bar below the financial summary.

Allow searching for tenants and relevant due records.

### Add New Due Button

Display an Add New Due button.

Tapping it opens the separate Add New Due Screen.

### Add New Due Screen

Display the following fields in this exact order:

1. Due Category * (Required)
2. Tenant / Room * (Required)
3. Due Amount * (Required)
4. Due From * (Required)
5. Due To * (Required)
6. Description (Optional)

### Due Category Selection

Tapping Due Category opens a selection container or bottom sheet.

Heading: "Select Due Category"

Display selectable categories:

- Water
- Water Charges for the Period
- Maintenance
- Fine
- Other
- Rent
- Security Deposit

The user must select a category from the list. Do not make the category field a free-text input.

Each category must have a selection indicator.

### Add Dues Button

Display a large Add Dues button at the bottom of the Add New Due Screen.

- Validate all required fields.
- Save the due against the selected tenant and relevant property.
- Show a success confirmation after saving.
- Return to the Dues tab and refresh the information.

### Tenants with Pending Dues

Below the Add New Due action, display a separate section:

Heading: "Tenants with Pending Dues"

Display a full list of tenants who have outstanding dues.

Each tenant item should provide relevant tenant and outstanding due information.

Tapping a tenant must open the corresponding Tenant Details Screen or relevant due details.

---

## 4.3 COLLECTION TAB

### Financial Summary

Display four summary boxes:

1. Today's Collection
2. This Month Collection
3. Previous Month Collection
4. Total Collection

Use a consistent two-column summary layout.

### Record Payment Button

Display a Record Payment button below the summary.

Tapping it opens a separate Record Payment Screen.

### Record Payment Screen

Display:

1. Search bar for finding tenants.
2. List of relevant tenants.
3. Tenant selection.
4. Payment recording interface for the selected tenant.

The user must be able to find a tenant, select the tenant and record their payment.

After successfully recording a payment:

- Save the payment against the correct tenant and property.
- Show a success confirmation.
- Return to the Collection tab.
- Refresh collection information.

Do not create duplicate payment records.

---

## 4.4 EXPENSES TAB

### Financial Summary

Display expense-related summary boxes using the same layout and visual style as the other Finance tabs.

### Add New Expense Button

Tapping this button opens a separate Add New Expense Screen.

### Add New Expense Screen

Display the following fields in this order:

1. Expense Category * (Required)
2. Amount * (Required)
3. Payment Through * (Required)
4. Transaction ID (Optional)
5. Paid On * (Required)
6. Paid By * (Required)
7. Paid To * (Required)
8. Description (Optional)
9. Bill / Receipt Upload (Optional)

### Expense Category

Tapping the category field opens a selection list.

The user must select an expense category from the available categories. The category list must be defined and approved before implementation.

### Payment Through

Provide the following payment methods:

- Online
- Cash

### Transaction ID

Optional text input.

Placeholder: "Enter UTR / Reference Number"

### Bill / Receipt Upload

Allow the user to upload a photo of the bill or receipt.

Support selecting an image from the device and taking a photo where supported.

### Add Expense Button

Display a large Add Expense button at the bottom of the screen.

On submission:

- Validate required fields.
- Save the expense information.
- Store the optional receipt attachment.
- Display a success confirmation.
- Return to the Expenses tab.
- Refresh the financial information.

---

## 4.5 REFUNDS TAB

Refunds must be available as the fourth internal Finance tab.

Use the same visual summary-box design and consistent layout as the other Finance tabs.

Display the refund-related financial information in summary boxes.

The detailed refund metrics, refund creation workflow and actions will be specified separately before implementation.

Do not invent additional refund fields or workflows without approval.

---

## 4.6 Finance Screen General Rules

1. The four tabs must remain inside one Finance Screen.
2. Property selection must be synchronized with the Home Screen.
3. All financial information must respect the selected property.
4. All Properties must show correctly aggregated financial information.
5. All amounts must be calculated from actual financial records.
6. Use mock data during initial UI development.
7. Show proper loading, empty and error states.
8. All forms must validate required fields.
9. Save operations must prevent accidental duplicate records.
10. Use reusable summary cards, search bars, form fields, selection sheets and buttons.
11. Keep the interface consistent with the BinRo PG design system.
12. Do not invent unapproved financial categories, metrics or workflows.

# 5. TENANTS PAGE

## 5.1 Page Layout

The Tenants page is accessible through the bottom navigation.

### Top Section
- Property selector in the top-right corner.
- Display the currently selected property.
- Reuse the same property selection bottom sheet used on Home and Finance.
- Property selection must remain synchronized across pages.

### Main Navigation / Headings
- Tenants
- Next Booking

Both sections appear below the top property selector.

### Search
- A search bar appears below the Tenants and Next Booking section.
- Search functionality and exact search fields will be finalized during detailed UI planning.

### Summary Cards
Display:
1. Total Tenants
2. Notice
3. Pending Dues

### Tenant Status Sections
Below the summary cards, display two full-width sections:

1. Tenants Moved Out
2. Tenants Ready to Move Out

Each section should display its relevant tenant records.

### Add Tenant
- A floating Add Tenant button appears at the bottom-right corner.
- Tapping it opens a separate Add Tenant page.
- The Add Tenant page and its fields will be specified separately.

### General Requirements
- Tenant information must respect the selected property.
- All tenant records must come from the actual data source once backend integration is implemented.
- Use mock data during the initial UI development stage.
- Include appropriate loading, empty and error states.
- Every interactive item must have a defined action.

---

# 6. PROPERTY – ROOMS PAGE

## 6.1 Page Layout

The Property page is accessible through the bottom navigation.

This page manages rooms across the selected property or All Properties.

### Search
- Display a search bar near the top of the page.

### Room Tabs
Display three tabs below the search bar:

1. All Rooms
2. Vacant
3. Occupied

Each tab displays the corresponding room records.

### Summary Cards
Display:
1. Total Rooms
2. Vacant Rooms
3. Full Rooms

The figures must update according to the selected property and room status.

### Room List
- Display room records according to the selected tab.
- Selecting a room should open its relevant room details page when that page is defined.

### Add Room
- A floating Add Room button appears at the bottom-right corner.
- Tapping it opens a separate Add Room page.
- The Add Room page and its fields will be specified separately.

### General Requirements
- Room information must respect the selected property.
- All Rooms must aggregate correctly when All Properties is selected.
- Use mock data during the initial UI development stage.
- Include loading, empty and error states.
- Do not create fake room records or financial information.

---

# 7. SETTINGS PAGE

## 7.1 Settings Main Page

Settings is accessible through the bottom navigation.

The Settings page contains navigation items that open separate pages.

### Settings Menu

1. Edit Profile
2. Business Profile
3. Due Payment Settings
4. Agreement Management
5. Rules and Templates
6. Security and Activity
7. General Settings

Each item opens its own separate page.

## 7.2 Edit Profile Page
- Separate page for editing the owner's personal profile.
- Detailed fields and behaviour will be specified later.

## 7.3 Business Profile Page
- Separate page for business profile information.
- Detailed fields and behaviour will be specified later.

## 7.4 Due Payment Settings Page
- Separate page for due and payment-related settings.
- Detailed settings and behaviour will be specified later.

## 7.5 Agreement Management Page
- Separate page for managing agreements.
- Detailed features and behaviour will be specified later.

## 7.6 Rules and Templates Page
- Separate page for rules and templates.
- Detailed features and behaviour will be specified later.

## 7.7 Security and Activity Page
- Separate page for security-related settings and account activity.
- Detailed features and behaviour will be specified later.

## 7.8 General Settings Page

The General Settings page contains:

1. Help
2. About Us
3. Contact Us
4. Privacy Policy
5. Help and Support
6. Terms and Conditions

Each item opens a separate page.

### General Settings Subpages

- Help — separate page.
- About Us — separate page.
- Contact Us — separate page.
- Privacy Policy — separate page.
- Help and Support — separate page.
- Terms and Conditions — separate page.

Detailed content and interactions for these pages will be specified later.

---

# 8. COMPLETE APP PAGE INVENTORY

This inventory combines the pages mapped so far. It is an inventory of planned pages, not permission to invent their internal functionality.

## 8.1 Authentication and Onboarding

1. Login
2. OTP Verification
3. Owner Profile Setup
4. Property Setup

## 8.2 Main Navigation Pages

5. Home
6. Finance
7. Tenants
8. Property – Rooms
9. Settings

## 8.3 Home and Property Selection

10. Select Property Bottom Sheet

## 8.4 Finance Pages

11. Dues Tab
12. Add New Due
13. Collection Tab
14. Record Payment
15. Expenses Tab
16. Add New Expense
17. Refunds Tab

Note: The four Finance sections are internal tabs within one Finance page, not four separate bottom-navigation pages.

## 8.5 Tenant Pages

18. Add Tenant
19. Tenant Details

Add Tenant is confirmed as a separate page. Tenant Details is a destination identified in the existing requirements; its complete design remains to be specified.

## 8.6 Property and Room Pages

20. Add Room
21. Room Details

Add Room is confirmed as a separate page. Room Details is a planned destination whose complete design remains to be specified.

## 8.7 Settings Pages

22. Edit Profile
23. Business Profile
24. Due Payment Settings
25. Agreement Management
26. Rules and Templates
27. Security and Activity
28. General Settings

## 8.8 General Settings Subpages

29. Help
30. About Us
31. Contact Us
32. Privacy Policy
33. Help and Support
34. Terms and Conditions

## 8.9 Other Pages Already Identified Through Home Quick Actions

35. Add Staff
36. Staff Management
37. Staff Invitation
38. Agreements
39. Settlement
40. Contacts
41. Property Details

These are identified destinations. Their complete page layouts and workflows still need to be specified.

---

# 9. DEVELOPMENT RULES FOR THESE PAGES

1. Build the fresh Expo project and navigation structure first.
2. Build the UI with mock data before Supabase integration.
3. Develop one page at a time.
4. Do not invent unspecified fields, workflows, tabs, buttons or permissions.
5. Do not create duplicate pages when an existing page can be reused.
6. Every button and interactive element must have a defined destination or action.
7. Use reusable components for search bars, summary cards, property selectors, tabs, forms and buttons.
8. Maintain consistent navigation and property selection across Home, Finance, Tenants and Property.
9. Preserve working code. Do not delete or replace functioning features without approval.
10. Keep the interface simple, consistent and easy to use.
11. Use the established BinRo PG design direction: light mode and primary colour #0F5C63.
12. Complete UI and device testing before beginning backend integration.
13. Integrate Supabase after the UI stage. Authentication integration comes last in the planned development sequence.
14. Follow this PLAN.md as the master specification. Ask for clarification instead of making unapproved assumptions.

1. Authentication and onboarding
1. Login Page
2. OTP Verification Page
3. Owner Profile Setup Page
4. Property Setup Page
2. Main app pages
5. Home Page
6. Finance Page
7. Tenants Page
8. Property Page
9. Settings Page
3. Finance pages
10. Add New Due Page
11. Record Payment Page
12. Add New Expense Page
4. Tenant pages
13. Add Tenant Page
5. Property pages
14. Add Room Page
6. Settings pages
15. Edit Profile Page
16. Business Profile Page
17. Due Payment Settings Page
18. Agreement Management Page
19. Rules and Templates Page
20. Security and Activity Page
21. General Settings Page
7. General Settings subpages
22. Help Page
23. About Us Page
24. Contact Us Page
25. Privacy Policy Page
26. Help and Support Page
27. Terms and Conditions Page
8. Other pages identified through Home Screen actions
28. Add Staff Page
29. Staff Management Page
30. Staff Invitation Page
31. Agreements Page
32. Settlement Page
33. Contacts Page
34. Property Details Page
Total: 34 pages 