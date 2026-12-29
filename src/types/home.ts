export const ALL_PROPERTIES_ID = 'all';

export type FinanceFilter = 'all' | 'due' | 'collection' | 'expenses';
export type FinanceSection = 'due' | 'collection' | 'expenses';
export type FinanceTab = 'due' | 'collection' | 'expenses' | 'refunds';
export type FinancialRecordType = 'due' | 'collection' | 'expense';
export type FinancialPeriod = 'today' | 'this_month' | 'previous_month' | 'earlier';

export const DUE_CATEGORY_OPTIONS = [
  'Water',
  'Water Charges for the Period',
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

export type MockProperty = {
  id: string;
  name: string;
  type?: PropertyType | LegacyPropertyType;
  ownerName?: string;
  ownerPhone?: string;
  pincode?: string;
  city?: string;
  area?: string;
};

export type AddPropertyInput = {
  name: string;
  ownerName?: string | null;
  ownerPhone?: string | null;
  type?: PropertyType | null;
  pincode: string;
};

export type MockRoom = {
  id: string;
  propertyId: string;
  roomNumber: string;
  floor: string;
  totalBeds: number;
  occupiedBeds: number;
};

export type MockTenant = {
  id: string;
  propertyId: string;
  name: string;
  roomNumber: string;
  bedLabel: string;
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
  description: string;
  tenantId?: string;
  category?: DueCategory;
  dueFrom?: string;
  dueTo?: string;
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
