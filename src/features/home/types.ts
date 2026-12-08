import type { PropertyRole } from '@/features/access/types';
import type {
  ActiveStayOccupancyRecord,
  BedRecord,
  BuildingRecord,
  FloorRecord,
  RoomRecord,
} from '@/features/structure/types';
import type {
  BillingCycle,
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

export interface HomePostgrestErrorLike {
  code?: string;
  message: string;
  details?: string | null;
  hint?: string | null;
}

export interface HomeQueryListResponse<T> {
  data: T[] | null;
  error: HomePostgrestErrorLike | null;
}

export interface HomeBuildingDbRow {
  id: string;
  property_id: string;
  name: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface HomeFloorDbRow {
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

export interface HomeRoomDbRow {
  id: string;
  property_id: string;
  floor_id: string;
  room_label: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface HomeBedDbRow {
  id: string;
  property_id: string;
  room_id: string;
  bed_label: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface HomeStayDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  previous_stay_id: string | null;
  check_in_date: string;
  status: TenantStayStatus;
}

export interface HomeTenantDbRow {
  id: string;
  property_id: string;
  full_name: string;
  phone_e164: string;
  status: TenantStatus;
}

export interface HomeAgreementDbRow {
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

export interface HomeBillingPeriodDbRow {
  id: string;
  property_id: string;
  agreement_id: string;
  stay_id: string;
  tenant_id: string;
  period_start: string;
  period_end_exclusive: string;
  due_date: string;
  calculated_amount_paise: number;
  status: RentBillingPeriodStatus;
}

export interface HomePaymentDbRow {
  id: string;
  property_id: string;
  stay_id: string;
  tenant_id: string;
  payment_date: string;
  amount_paise: number;
  status: PaymentStatus;
}

export interface HomePaymentAllocationDbRow {
  id: string;
  property_id: string;
  payment_id: string;
  billing_period_id: string;
  stay_id: string;
  tenant_id: string;
  amount_paise: number;
  status: PaymentAllocationStatus;
}

export interface HomeSecurityDepositDbRow {
  id: string;
  property_id: string;
  stay_id: string;
  tenant_id: string;
  expected_amount_paise: number | null;
  status: SecurityDepositStatus;
}

export interface HomeDepositTransactionDbRow {
  id: string;
  deposit_id: string;
  property_id: string;
  transaction_type: SecurityDepositTransactionType;
  amount_paise: number;
  status: SecurityDepositTransactionStatus;
}

export interface HomeDbClientLike {
  listBuildings(propertyId: string): Promise<HomeQueryListResponse<HomeBuildingDbRow>>;
  listFloors(propertyId: string): Promise<HomeQueryListResponse<HomeFloorDbRow>>;
  listRooms(propertyId: string): Promise<HomeQueryListResponse<HomeRoomDbRow>>;
  listBeds(propertyId: string): Promise<HomeQueryListResponse<HomeBedDbRow>>;
  listActiveStays(propertyId: string): Promise<HomeQueryListResponse<HomeStayDbRow>>;
  listTenants(propertyId: string): Promise<HomeQueryListResponse<HomeTenantDbRow>>;
  listAgreements(
    propertyId: string
  ): Promise<HomeQueryListResponse<HomeAgreementDbRow>>;
  listBillingPeriods(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<HomeQueryListResponse<HomeBillingPeriodDbRow>>;
  listPayments(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<HomeQueryListResponse<HomePaymentDbRow>>;
  listPaymentAllocations(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<HomeQueryListResponse<HomePaymentAllocationDbRow>>;
  listSecurityDeposits(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<HomeQueryListResponse<HomeSecurityDepositDbRow>>;
  listDepositTransactions(
    propertyId: string,
    options: { limit: number; offset: number }
  ): Promise<HomeQueryListResponse<HomeDepositTransactionDbRow>>;
}

export type HomeClientResolverResult =
  | { ok: true; client: HomeDbClientLike }
  | { ok: false; error?: unknown; message: string };

export type HomeLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type HomeAlertSeverity = 'error' | 'warning' | 'info';

export type HomeAlertTargetRoute =
  | { kind: 'rooms' }
  | { kind: 'tenants' }
  | { kind: 'tenant_detail'; tenantId: string }
  | { kind: 'payments' }
  | { kind: 'deposits' };

export type HomeAlertKind =
  | 'overdue_rent'
  | 'transferred_stay_no_agreement'
  | 'active_stay_no_agreement'
  | 'agreements_missing_periods'
  | 'draft_agreements_pending'
  | 'deposit_expected_pending'
  | 'vacant_beds_available';

export interface HomeOperationalAlert {
  id: string;
  kind: HomeAlertKind;
  severity: HomeAlertSeverity;
  title: string;
  description: string;
  badgeLabel: string;
  target: HomeAlertTargetRoute;
}

export interface HomeDashboardMetrics {
  activeBuildingsCount: number;
  activeRoomsCount: number;
  totalActiveBedsCount: number;
  occupiableBedsCount: number;
  occupiedBedsCount: number;
  vacantBedsCount: number;
  unavailableBedsCount: number;
  occupancyPercent: number;
  activeResidentsCount: number;
  activeStaysCount: number;
  monthAllocatedCollectedPaise: number;
  monthPostedReceiptsPaise: number;
  monthPostedPaymentCount: number;
  pendingRentPaise: number;
  pendingPeriodsCount: number;
  overdueRentPaise: number;
  overduePeriodsCount: number;
  overdueTenantsCount: number;
  upcomingPendingRentPaise: number;
  unallocatedAdvancesPaise: number;
  paymentsWithAdvanceCount: number;
  openDepositsCount: number;
  settledDepositsCount: number;
  openDepositsHeldBalancePaise: number;
  openDepositsRemainingToCollectPaise: number;
  activeStaysWithoutAgreementCount: number;
  transferredStaysWithoutAgreementCount: number;
  draftAgreementsCount: number;
  agreementsNeedingPeriodsCount: number;
}

export interface HomeDashboardComputedResult {
  todayIst: string;
  currentMonthLabel: string;
  currentMonthStartIso: string;
  nextMonthStartIso: string;
  metrics: HomeDashboardMetrics;
  alerts: HomeOperationalAlert[];
  isTruncated: boolean;
}

export interface HomeDashboardSnapshot {
  propertyId: string | null;
  loadStatus: HomeLoadStatus;
  isRefreshing: boolean;
  loadError: string | null;
  lastLoadedAtIso: string | null;
  todayIst: string | null;
  currentMonthLabel: string | null;
  currentMonthStartIso: string | null;
  nextMonthStartIso: string | null;
  metrics: HomeDashboardMetrics;
  alerts: HomeOperationalAlert[];
  isTruncated: boolean;
}

export interface HomeAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activeRole: PropertyRole | null;
  propertyStatus: PropertyStatus | null;
  isAccessResolving: boolean;
}

export interface HomeRawPropertyDataset {
  propertyId: string;
  buildings: BuildingRecord[];
  floors: FloorRecord[];
  rooms: RoomRecord[];
  beds: BedRecord[];
  activeStays: ActiveStayOccupancyRecord[];
  rawActiveStays: HomeStayDbRow[];
  tenants: HomeTenantDbRow[];
  agreements: HomeAgreementDbRow[];
  billingPeriods: HomeBillingPeriodDbRow[];
  payments: HomePaymentDbRow[];
  paymentAllocations: HomePaymentAllocationDbRow[];
  deposits: HomeSecurityDepositDbRow[];
  depositTransactions: HomeDepositTransactionDbRow[];
  isTruncated: boolean;
}
