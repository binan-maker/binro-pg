import type { PropertyRole } from '@/features/access/types';
import type { DepositBalanceSummary } from '@/features/deposits/types';
import type {
  ActiveStayOccupancyRecord,
  BedAvailabilityState,
  BedRecord,
  BuildingRecord,
  FloorRecord,
  RoomRecord,
} from '@/features/structure/types';
import type {
  BillingCycle,
  PaymentAllocationSource,
  PaymentAllocationStatus,
  PaymentStatus,
  PropertyStatus,
  RentAgreementStatus,
  RentBillingPeriodStatus,
  SecurityDepositStatus,
  SecurityDepositTransactionStatus,
  SecurityDepositTransactionType,
  TenantStatus,
  TenantStayStatus,
} from '@/lib/supabase/types';

export interface ReportPostgrestErrorLike {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

export interface ReportQueryListResponse<T> {
  data: T[] | null;
  error: ReportPostgrestErrorLike | null;
}

export interface ReportBuildingDbRow {
  id: string;
  property_id: string;
  name: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ReportFloorDbRow {
  id: string;
  property_id: string;
  building_id: string;
  floor_label: string;
  sort_order: number;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ReportRoomDbRow {
  id: string;
  property_id: string;
  floor_id: string;
  room_label: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ReportBedDbRow {
  id: string;
  property_id: string;
  room_id: string;
  bed_label: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ReportStayDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  previous_stay_id: string | null;
  check_in_date: string;
  check_out_date: string | null;
  status: TenantStayStatus;
}

export interface ReportTenantDbRow {
  id: string;
  property_id: string;
  full_name: string;
  phone_e164: string | null;
  status: TenantStatus;
}

export interface ReportAgreementDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  stay_id: string;
  agreement_number: string | null;
  billing_cycle: BillingCycle;
  start_date: string;
  end_date: string | null;
  status: RentAgreementStatus;
}

export interface ReportBillingPeriodDbRow {
  id: string;
  property_id: string;
  agreement_id: string;
  stay_id: string;
  tenant_id: string;
  billing_cycle: BillingCycle;
  period_start: string;
  period_end_exclusive: string;
  due_date: string;
  calculated_amount_paise: number;
  status: RentBillingPeriodStatus;
}

export interface ReportPaymentMethodDbRow {
  code: string;
  label: string;
  is_active: boolean;
  sort_order: number;
}

export interface ReportPaymentDbRow {
  id: string;
  property_id: string;
  stay_id: string;
  tenant_id: string;
  payment_date: string;
  amount_paise: number;
  payment_method_code: string;
  reference: string | null;
  status: PaymentStatus;
  created_at: string;
}

export interface ReportPaymentAllocationDbRow {
  id: string;
  property_id: string;
  payment_id: string;
  billing_period_id: string;
  stay_id: string;
  tenant_id: string;
  amount_paise: number;
  status: PaymentAllocationStatus;
  allocation_source: PaymentAllocationSource;
  created_at: string;
}

export interface ReportSecurityDepositDbRow {
  id: string;
  property_id: string;
  stay_id: string;
  tenant_id: string;
  expected_amount_paise: number | null;
  status: SecurityDepositStatus;
  settled_at: string | null;
  created_at: string;
}

export interface ReportDepositTransactionDbRow {
  id: string;
  deposit_id: string;
  property_id: string;
  stay_id: string;
  tenant_id: string;
  transaction_type: SecurityDepositTransactionType;
  transaction_date: string;
  amount_paise: number;
  payment_method_code: string | null;
  reference: string | null;
  status: SecurityDepositTransactionStatus;
  created_at: string;
}

export interface ReportsDbClientLike {
  listBuildings(propertyId: string): Promise<ReportQueryListResponse<ReportBuildingDbRow>>;
  listFloors(propertyId: string): Promise<ReportQueryListResponse<ReportFloorDbRow>>;
  listRooms(propertyId: string): Promise<ReportQueryListResponse<ReportRoomDbRow>>;
  listBeds(propertyId: string): Promise<ReportQueryListResponse<ReportBedDbRow>>;
  listPaymentMethods(): Promise<ReportQueryListResponse<ReportPaymentMethodDbRow>>;
  listStays(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportStayDbRow>>;
  listTenants(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportTenantDbRow>>;
  listAgreements(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportAgreementDbRow>>;
  listBillingPeriods(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportBillingPeriodDbRow>>;
  listPayments(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportPaymentDbRow>>;
  listPaymentAllocations(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportPaymentAllocationDbRow>>;
  listSecurityDeposits(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportSecurityDepositDbRow>>;
  listDepositTransactions(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<ReportQueryListResponse<ReportDepositTransactionDbRow>>;
}

export type ReportsClientResolverResult =
  | { ok: true; client: ReportsDbClientLike }
  | { ok: false; error?: unknown; message: string };

export interface ReportsRawPropertyDataset {
  propertyId: string;
  buildings: BuildingRecord[];
  floors: FloorRecord[];
  rooms: RoomRecord[];
  beds: BedRecord[];
  activeStays: ActiveStayOccupancyRecord[];
  stays: ReportStayDbRow[];
  tenants: ReportTenantDbRow[];
  agreements: ReportAgreementDbRow[];
  billingPeriods: ReportBillingPeriodDbRow[];
  paymentMethods: ReportPaymentMethodDbRow[];
  payments: ReportPaymentDbRow[];
  paymentAllocations: ReportPaymentAllocationDbRow[];
  deposits: ReportSecurityDepositDbRow[];
  depositTransactions: ReportDepositTransactionDbRow[];
  isTruncated: boolean;
  truncatedEntities: string[];
}

export type ReportDateRangeValidationResult =
  | {
      ok: true;
      startDate: string | null;
      endDate: string | null;
    }
  | {
      ok: false;
      error: string;
    };

export interface ReportMonthOption {
  monthKey: string; // YYYY-MM
  monthStartIso: string; // YYYY-MM-01
  nextMonthStartIso: string;
  label: string; // e.g. Dec 2026
}

export interface ReportStayContextInfo {
  stayId: string;
  stayStatus: TenantStayStatus;
  checkInDate: string;
  checkOutDate: string | null;
  buildingId: string | null;
  buildingName: string | null;
  floorId: string | null;
  floorLabel: string | null;
  roomId: string | null;
  roomLabel: string | null;
  bedId: string;
  bedLabel: string | null;
  locationLabel: string;
}

// Report A — Monthly Rent Collection Register
export interface MonthlyCollectionFilter {
  monthKey: string; // YYYY-MM
  startDate?: string | null;
  endDate?: string | null;
  buildingId?: string | null;
  floorId?: string | null;
  tenantQuery?: string;
}

export interface MonthlyCollectionRegisterRow {
  allocationId: string;
  paymentId: string;
  tenantId: string;
  tenantName: string;
  stayId: string;
  stayLabel: string;
  stayStatus: TenantStayStatus | null;
  buildingId: string | null;
  floorId: string | null;
  paymentDate: string;
  paymentDateLabel: string;
  paymentMethodLabel: string;
  paymentReferenceLabel: string;
  paymentDisplayIdentifier: string;
  paymentTotalPaise: number;
  isPartialPaymentAllocation: boolean;
  allocatedAmountPaise: number;
  billingPeriodId: string;
  billingPeriodLabel: string;
  allocationStatus: PaymentAllocationStatus;
  allocationSource: PaymentAllocationSource;
}

export interface MonthlyCollectionReportResult {
  monthOption: ReportMonthOption;
  effectiveStartIso: string;
  effectiveEndInclusiveIso: string;
  rows: MonthlyCollectionRegisterRow[];
  totalAllocatedRentPaise: number;
  totalPostedReceiptsInScopePaise: number;
  unallocatedAdvancesInScopePaise: number;
  allocationCount: number;
  paymentCount: number;
  tenantCount: number;
}

// Report B — Pending Rent & Overdue Dues
export type PendingRentStatusFilter = 'all' | 'overdue' | 'upcoming';

export interface PendingRentFilter {
  status?: PendingRentStatusFilter;
  dueStartDate?: string | null;
  dueEndDate?: string | null;
  buildingId?: string | null;
  floorId?: string | null;
  tenantQuery?: string;
}

export interface PendingRentRow {
  billingPeriodId: string;
  tenantId: string;
  tenantName: string;
  stayId: string;
  stayLabel: string;
  stayStatus: TenantStayStatus | null;
  isActiveStay: boolean;
  buildingId: string | null;
  floorId: string | null;
  billingCycle: BillingCycle;
  periodStart: string;
  periodEndExclusive: string;
  billingPeriodLabel: string;
  dueDate: string;
  dueDateLabel: string;
  expectedAmountPaise: number;
  allocatedPaise: number;
  remainingBalancePaise: number;
  isPartiallyPaid: boolean;
  isOverdue: boolean;
  overdueDays: number;
}

export interface PendingRentReportResult {
  todayIst: string;
  rows: PendingRentRow[];
  totalPendingPaise: number;
  totalOverduePaise: number;
  totalUpcomingPaise: number;
  pendingPeriodsCount: number;
  overduePeriodsCount: number;
  upcomingPeriodsCount: number;
  tenantCount: number;
}

// Report C — Occupancy & Vacant-Bed Report
export type OccupancyRoomAvailabilityFilter =
  | 'all'
  | 'has_vacant'
  | 'fully_occupied'
  | 'has_unavailable';

export interface OccupancyReportFilter {
  buildingId?: string | null;
  floorId?: string | null;
  roomFilter?: OccupancyRoomAvailabilityFilter;
}

export interface OccupancyBedItem {
  bedId: string;
  bedLabel: string;
  availabilityState: BedAvailabilityState;
  occupantName: string | null;
}

export interface OccupancyRoomReportRow {
  roomId: string;
  roomLabel: string;
  roomIsActive: boolean;
  floorId: string;
  floorLabel: string;
  floorSortOrder: number;
  floorIsActive: boolean;
  buildingId: string;
  buildingName: string;
  buildingIsActive: boolean;
  totalBedsCount: number;
  validBedsCount: number;
  occupiedBedsCount: number;
  vacantBedsCount: number;
  unavailableBedsCount: number;
  inactiveBedsCount: number;
  occupancyPercent: number;
  beds: OccupancyBedItem[];
}

export interface OccupancyBuildingSummaryRow {
  buildingId: string;
  buildingName: string;
  buildingIsActive: boolean;
  activeFloorsCount: number;
  activeRoomsCount: number;
  validBedsCount: number;
  occupiedBedsCount: number;
  vacantBedsCount: number;
  unavailableBedsCount: number;
  inactiveBedsCount: number;
  occupancyPercent: number;
}

export interface OccupancyReportResult {
  totals: {
    buildingsCount: number;
    roomsCount: number;
    validBedsCount: number;
    occupiedBedsCount: number;
    vacantBedsCount: number;
    unavailableBedsCount: number;
    inactiveBedsCount: number;
    occupancyPercent: number;
  };
  buildingSummaries: OccupancyBuildingSummaryRow[];
  roomRows: OccupancyRoomReportRow[];
}

// Report D — Active Tenant / Stay Register
export type TenantRegisterAgreementFilter =
  | 'all'
  | 'active'
  | 'draft'
  | 'no_agreement';

export interface ActiveTenantRegisterFilter {
  buildingId?: string | null;
  floorId?: string | null;
  agreementStatus?: TenantRegisterAgreementFilter;
  tenantQuery?: string;
}

export interface ActiveTenantRegisterRow {
  stayId: string;
  tenantId: string;
  tenantName: string;
  tenantPhoneE164: string | null;
  buildingId: string | null;
  buildingName: string;
  floorId: string | null;
  floorLabel: string;
  roomId: string | null;
  roomLabel: string;
  bedId: string;
  bedLabel: string;
  locationLabel: string;
  checkInDate: string;
  checkInDateLabel: string;
  stayStatus: TenantStayStatus;
  agreementStatus: RentAgreementStatus | 'none';
  agreementBillingCycle: BillingCycle | null;
  agreementNumber: string | null;
}

export interface ActiveTenantRegisterReportResult {
  rows: ActiveTenantRegisterRow[];
  activeStaysCount: number;
  withActiveAgreementCount: number;
  withDraftAgreementCount: number;
  withoutAgreementCount: number;
}

// Report E — Security Deposit Register
export type DepositRegisterStatusFilter = 'all' | SecurityDepositStatus;

export interface SecurityDepositRegisterFilter {
  status?: DepositRegisterStatusFilter;
  buildingId?: string | null;
  floorId?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  tenantQuery?: string;
}

export interface SecurityDepositRegisterRow {
  depositId: string;
  tenantId: string;
  tenantName: string;
  stayId: string;
  stayLabel: string;
  stayStatus: TenantStayStatus | null;
  buildingId: string | null;
  floorId: string | null;
  status: SecurityDepositStatus;
  expectedAmountPaise: number | null;
  receiptTotalPaise: number;
  deductionTotalPaise: number;
  refundTotalPaise: number;
  heldBalancePaise: number;
  remainingToCollectPaise: number | null;
  reversedTransactionCount: number;
  postedTransactionCount: number;
  relevantDate: string;
  relevantDateLabel: string;
  settledDateLabel: string | null;
  latestTransactionDate: string | null;
  balanceSummary: DepositBalanceSummary;
}

export interface SecurityDepositRegisterReportResult {
  rows: SecurityDepositRegisterRow[];
  openCount: number;
  settledCount: number;
  totalDepositsCount: number;
  totalExpectedPaise: number;
  totalReceiptsPaise: number;
  totalDeductionsPaise: number;
  totalRefundsPaise: number;
  totalHeldBalancePaise: number;
  totalRemainingToCollectPaise: number;
}

// Reports Controller & Context
export type ReportsLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface ReportsAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activePropertyName: string | null;
  activeRole: PropertyRole | null;
  propertyStatus: PropertyStatus | null;
  isAccessResolving: boolean;
}

export interface ReportsSnapshot {
  propertyId: string | null;
  propertyName: string | null;
  role: PropertyRole | null;
  loadStatus: ReportsLoadStatus;
  isRefreshing: boolean;
  loadError: string | null;
  lastLoadedAtIso: string | null;
  todayIst: string | null;
  dataset: ReportsRawPropertyDataset | null;
  isTruncated: boolean;
  truncatedEntities: string[];
}

export type ReportExportKind =
  | 'monthly_collection'
  | 'pending_rent'
  | 'occupancy'
  | 'active_tenants'
  | 'security_deposits';

export interface ReportCsvResult {
  ok: true;
  fileName: string;
  title: string;
  csvContent: string;
  rowCount: number;
}

export interface ReportCsvBlockedResult {
  ok: false;
  reason: 'unauthorized' | 'truncated' | 'invalid_filter';
  message: string;
}

export type ReportCsvBuildOutcome = ReportCsvResult | ReportCsvBlockedResult;

export type ReportShareOutcome =
  | { ok: true; method: 'native_share' | 'web_download'; message: string }
  | { ok: false; status: 'dismissed' | 'blocked' | 'unavailable' | 'failed'; message: string };
