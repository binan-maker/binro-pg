export const ALL_PROPERTIES_ID = 'all';

export type FinanceFilter = 'all' | 'due' | 'collection' | 'expenses';
export type FinanceSection = 'due' | 'collection' | 'expenses';
export type FinanceTab = 'due' | 'collection' | 'expenses' | 'refunds';
export type FinancialRecordType =
  | 'due'
  | 'collection'
  | 'expense'
  | 'deposit_adjustment'
  | 'deposit_refund';
export type FinancialPeriod = 'today' | 'this_month' | 'previous_month' | 'earlier';

export const DEPOSIT_PAYMENT_MODE_OPTIONS = ['Cash', 'UPI', 'Bank', 'Card', 'Cheque'] as const;
export type DepositPaymentMode = (typeof DEPOSIT_PAYMENT_MODE_OPTIONS)[number];
export type DepositTransactionType = 'received' | 'adjustment' | 'refund';

export const DUE_CATEGORY_OPTIONS = [
  'Water',
  'Water Charges for the Period',
  'Electricity',
  'Maintenance',
  'Fine',
  'Other',
  'Rent',
  'Security Deposit',
] as const;

export type DueCategory = (typeof DUE_CATEGORY_OPTIONS)[number];
export type PaymentThroughOption = 'Online' | 'Cash';

export type PropertyType = 'PG' | 'Flat' | 'House';
export type LegacyPropertyType = 'Hostel';

export type TenantGender = 'Male' | 'Female' | 'Other';

export type TenantProfessionOption =
  | 'Student'
  | 'Working Professional'
  | 'Business Owner'
  | 'Freelancer'
  | 'Other';

export type TenantDurationUnit = 'days' | 'months' | 'years';

export type TenantDuration = {
  value: number;
  unit: TenantDurationUnit;
  label: string;
  isCustom?: boolean;
};

export type TenantRentalType = 'Monthly' | 'Weekly' | 'Daily' | 'Fixed Term';

export type RentBillingCycleType = 'day_of_month' | 'month_end';

export type TenantExtraDueCategory = 'Maintenance' | 'Electricity' | 'Water' | 'Other';

export type TenantExtraDueInput = {
  id: string;
  category: TenantExtraDueCategory | '';
  customName: string;
  amount: string;
  description: string;
};

export type TenantExtraDueRecord = {
  id: string;
  category: TenantExtraDueCategory;
  customName?: string;
  label: string;
  amount: number;
  amountPaise: number;
  description?: string;
};

export type AddTenantInput = {
  // Step 1: Basic Info
  fullName: string;
  gender: TenantGender | '';
  profession: TenantProfessionOption | '';
  customProfession: string;
  phoneCountryCode: string;
  phoneNumber: string;
  email: string;
  permanentAddress: string;
  pincode: string;
  stateCode: string;
  city: string;
  isCustomCity: boolean;
  area: string;
  // Step 2: Room & Rent
  propertyId: string;
  roomId: string;
  joiningDate: string;
  moveOutDate?: string;
  lockInPeriod: TenantDuration | null;
  noticePeriod: TenantDuration | null;
  agreementPeriod: TenantDuration | null;
  rentalType: TenantRentalType | '';
  // Step 3: Money
  rentAmount: string;
  securityDeposit: string;
  rentBillingCycleType: RentBillingCycleType | '';
  rentBillingCycleDay: number | null;
  extraDues: readonly TenantExtraDueInput[];
};

export type MockProperty = {
  id: string;
  ownerId?: string;
  name: string;
  type?: PropertyType | LegacyPropertyType;
  ownerName?: string;
  ownerPhone?: string;
  country?: string;
  countryCode?: string;
  state?: string;
  stateCode?: string;
  city?: string;
  area?: string;
  pincode?: string;
  fullAddress?: string;
};

export type AddPropertyInput = {
  name: string;
  ownerName?: string | null;
  ownerPhone?: string | null;
  type: PropertyType;
  country?: string | null;
  countryCode?: string | null;
  state?: string | null;
  stateCode: string;
  city: string;
  isCustomCity?: boolean;
  area?: string | null;
  pincode: string;
  fullAddress?: string | null;
};

export type MockRoom = {
  id: string;
  ownerId?: string;
  propertyId: string;
  roomNumber: string;
  floor: string;
  totalBeds: number;
  occupiedBeds: number;
  rentPerBed?: number;
  rentPerBedPaise?: number;
  hasIndividualMeter?: boolean;
  isAC?: boolean;
  amenities?: readonly string[];
  photos?: readonly string[];
  createdAt?: string;
};

export type AddRoomInput = {
  propertyId: string;
  roomNumber: string;
  totalBeds: number | null;
  floor: string;
  rentPerBed: string | number;
  hasIndividualMeter: boolean;
  isAC: boolean;
  amenities: readonly string[];
  photos: readonly string[];
};

/**
 * Single canonical tenant record.
 * Relationship mapping:
 * - id -> tenant_id (permanent UUID v4 for new tenants; legacy unique IDs preserved)
 * - ownerId -> owner_id (optional authenticated owner ID; never reassigned silently)
 * - propertyId -> property_id
 * - roomId -> room_id
 */
export type MockTenant = {
  id: string;
  ownerId?: string;
  propertyId: string;
  previousPropertyIds?: readonly string[];
  roomId?: string | null;
  name: string;
  roomNumber: string;
  bedLabel: string;
  gender?: TenantGender;
  profession?: string;
  isCustomProfession?: boolean;
  phoneCountryCode?: string;
  phoneNumber?: string;
  phone?: string;
  email?: string;
  permanentAddress?: string;
  pincode?: string;
  state?: string;
  stateCode?: string;
  city?: string;
  isCustomCity?: boolean;
  area?: string;
  joiningDate?: string;
  moveOutDate?: string | null;
  lockInPeriod?: TenantDuration;
  noticePeriod?: TenantDuration;
  agreementPeriod?: TenantDuration | null;
  rentalType?: TenantRentalType;
  rentAmount?: number;
  rentAmountPaise?: number;
  securityDeposit?: number;
  securityDepositPaise?: number;
  rentBillingCycleType?: RentBillingCycleType;
  rentBillingCycleDay?: number | null;
  avatarUri?: string;
  createdAt?: string;
};

export type StaffType = 'admin' | 'service';

export type StaffStatus =
  | 'active'
  | 'inactive'
  | 'pending_invitation'
  | 'declined'
  | 'expired'
  | 'revoked'
  | 'removed';

export type InvitationStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'revoked';

/**
 * Granular permissions aligned strictly to existing BinRo PG routes & actions.
 */
export type StaffPermissions = {
  // Home
  viewHome: boolean;
  // Tenants
  viewTenants: boolean;
  addTenants: boolean;
  editTenants: boolean;
  removeTenants: boolean;
  // Finance
  viewFinance: boolean;
  viewCollections: boolean;
  recordPayments: boolean;
  addDues: boolean;
  addExpenses: boolean;
  viewReports: boolean;
  // Property
  viewProperties: boolean;
  manageRooms: boolean;
  editProperty: boolean;
  // Staff
  viewStaff: boolean;
  inviteStaff: boolean;
  manageStaff: boolean;
  changeStaffPermissions: boolean;
  // Settings
  viewSettings: boolean;
  manageSettings: boolean;
  // Legacy keys kept optional for backwards-compatible snapshot loading
  canCollectPayments?: boolean;
  canAddExpenses?: boolean;
  canManageTenants?: boolean;
  canManageRooms?: boolean;
  canAddDues?: boolean;
  canViewReports?: boolean;
};

export type StaffPermissionKey =
  | 'viewHome'
  | 'viewTenants'
  | 'addTenants'
  | 'editTenants'
  | 'removeTenants'
  | 'viewFinance'
  | 'viewCollections'
  | 'recordPayments'
  | 'addDues'
  | 'addExpenses'
  | 'viewReports'
  | 'viewProperties'
  | 'manageRooms'
  | 'editProperty'
  | 'viewStaff'
  | 'inviteStaff'
  | 'manageStaff'
  | 'changeStaffPermissions'
  | 'viewSettings'
  | 'manageSettings';

export type StaffRoleConfig = {
  id: string;
  roleName: string;
  staffType: StaffType;
  description: string;
  defaultPermissions: StaffPermissions;
  isSystemRole: boolean;
  isCustomRole: boolean;
};

export type MockStaffMember = {
  id: string;
  ownerId?: string;
  propertyId: string;
  assignedPropertyIds?: readonly string[];
  allPropertiesAccess?: boolean;
  name: string;
  email?: string;
  normalizedEmail?: string;
  roleId?: string;
  role: string;
  customRole?: string;
  staffType?: StaffType;
  phone?: string;
  whatsappNumber?: string;
  whatsappSameAsPhone?: boolean;
  monthlySalary?: number;
  monthlySalaryPaise?: number;
  status?: StaffStatus;
  avatarUri?: string;
  permissions?: StaffPermissions;
  invitationId?: string;
  requiresEmailSetup?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type StaffInvitation = {
  id: string;
  ownerId: string;
  ownerName: string;
  staffMemberId: string;
  fullName: string;
  email: string;
  normalizedEmail: string;
  phone?: string;
  whatsappNumber?: string;
  whatsappSameAsPhone?: boolean;
  monthlySalary: number;
  avatarUri?: string;
  staffType: StaffType;
  roleId: string;
  roleName: string;
  customRole?: string;
  propertyIds: readonly string[];
  allPropertiesAccess: boolean;
  permissions: StaffPermissions;
  invitationStatus: InvitationStatus;
  createdAt: string;
  expiresAt: string;
  acceptedAt?: string;
  declinedAt?: string;
  revokedAt?: string;
  lastSimulatedResendAt?: string;
};

export type StaffMembership = {
  id: string;
  ownerId: string;
  authenticatedUserId?: string;
  email: string;
  normalizedEmail: string;
  staffMemberId: string;
  propertyIds: readonly string[];
  allPropertiesAccess: boolean;
  roleId: string;
  roleName: string;
  staffType: StaffType;
  permissions: StaffPermissions;
  status: 'active' | 'inactive' | 'revoked';
  joinedAt: string;
  revokedAt?: string;
};

export type CreateStaffInvitationInput = {
  ownerId: string;
  ownerName: string;
  name: string;
  email: string;
  phone?: string;
  whatsappNumber?: string;
  whatsappSameAsPhone: boolean;
  monthlySalary: number;
  staffType: StaffType;
  roleId: string;
  role: string;
  customRole?: string;
  propertyIds: readonly string[];
  allPropertiesAccess: boolean;
  permissions: StaffPermissions;
  avatarUri?: string;
};

export type AddStaffInput = {
  name: string;
  email?: string;
  phone?: string;
  whatsappNumber?: string;
  whatsappSameAsPhone: boolean;
  monthlySalary: number;
  staffType: StaffType;
  roleId?: string;
  role: string;
  customRole?: string;
  propertyId?: string;
  assignedPropertyIds?: readonly string[];
  allPropertiesAccess?: boolean;
  permissions?: StaffPermissions;
  avatarUri?: string;
  status?: StaffStatus;
};

export type UpdateStaffInput = Partial<AddStaffInput> & {
  permissions?: StaffPermissions;
};

export type MockFinancialRecord = {
  id: string;
  ownerId?: string;
  propertyId: string;
  type: FinancialRecordType;
  period: FinancialPeriod;
  amount: number;
  amountPaise?: number;
  originalAmount?: number;
  originalAmountPaise?: number;
  description: string;
  tenantId?: string;
  category?: DueCategory;
  dueFrom?: string;
  dueTo?: string;
  recordedAt?: string;
  createdAt?: string;
  receiptNumber?: string;
  paymentMode?: DepositPaymentMode | 'Online';
  recordedBy?: string;
  referenceNumber?: string;
  relatedDueId?: string;
  relatedDueLabel?: string;
  relatedDueCategory?: DueCategory;
  relatedCollectionId?: string;
  remainingDueAfter?: number;
  remainingDueAfterPaise?: number;
  paymentStatus?: 'due' | 'partial' | 'paid';
};

export type AddMockDueInput = {
  category: DueCategory;
  tenantId: string;
  propertyId: string;
  amount: number;
  dueFrom: string;
  dueTo: string;
  description?: string;
};

export type PendingDueTenantItem = {
  tenantId: string;
  tenantName: string;
  roomNumber: string;
  bedLabel: string;
  propertyId: string;
  propertyName: string;
  totalAmount: number;
  dueCount: number;
  categories: string[];
  descriptions: string[];
  latestDueTo?: string;
  earliestDueTo?: string;
  primaryDueId?: string;
  avatarUri?: string;
  phone?: string;
  whatsappNumber?: string;
  maxDaysOverdue?: number;
};

export type FinanceMetrics = {
  thisMonthDue: number;
  previousMonthDue: number;
  totalDue: number;
  todayCollection: number;
  thisMonthCollection: number;
  previousMonthCollection: number;
  totalCollection: number;
  thisMonthExpenses: number;
  previousMonthExpenses: number;
  totalExpenses: number;
};

export type QuickSummaryData = {
  tenantsCount: number;
  bedsCount: number;
  staffCount: number;
  duesCount: number;
  duesAmount: number;
};

export type QuickViewUnpaidTenant = {
  tenantId: string;
  tenantName: string;
  roomNumber: string;
  bedLabel: string;
  phone?: string;
  propertyId: string;
  propertyName: string;
  totalAmount: number;
  categories: string[];
  earliestDueTo?: string;
};

export type QuickViewData = {
  paidCount: number;
  unpaidCount: number;
  onTimeCount: number;
  unpaidTenants: QuickViewUnpaidTenant[];
};

export type SearchResultItem = {
  id: string;
  kind: 'tenant' | 'room' | 'property';
  title: string;
  subtitle: string;
  propertyId: string;
  avatarUri?: string;
};

export type HomeDataset = {
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants?: readonly (MockTenant & { status: 'moved_out' })[];
  staff: readonly MockStaffMember[];
  financialRecords: readonly MockFinancialRecord[];
};
