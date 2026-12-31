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

export type MockTenant = {
  id: string;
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

export type MockStaffMember = {
  id: string;
  propertyId: string;
  name: string;
  role: string;
};

export type MockFinancialRecord = {
  id: string;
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
};

export type HomeDataset = {
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  staff: readonly MockStaffMember[];
  financialRecords: readonly MockFinancialRecord[];
};
