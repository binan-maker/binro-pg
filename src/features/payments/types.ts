import type {
  FinancialErrorCategory,
  PaymentAllocationSummary,
  StayFinancialSummary,
} from '@/features/financial';
import type {
  BillingCycle,
  FinancialAuditEntityType,
  PaymentAllocationSource,
  PaymentAllocationStatus,
  PaymentStatus,
  RentBillingPeriodStatus,
  SecurityDepositTransactionType,
  TableRow,
  TenantStayStatus,
} from '@/lib/supabase/types';

export type PaymentMethodDbRow = TableRow<'payment_methods'>;
export type PaymentDbRow = TableRow<'payments'>;
export type PaymentAllocationDbRow = TableRow<'payment_allocations'>;
export type FinancialAuditLogDbRow = TableRow<'financial_audit_logs'>;

export interface PaymentStayContextDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  previous_stay_id: string | null;
  check_in_date: string;
  check_out_date: string | null;
  status: TenantStayStatus;
}

export interface PaymentTenantSummaryDbRow {
  id: string;
  property_id: string;
  full_name: string;
  status: 'active' | 'archived';
}

export interface PaymentBillingPeriodDbRow {
  id: string;
  property_id: string;
  agreement_id: string;
  stay_id: string;
  tenant_id: string;
  billing_cycle: BillingCycle;
  period_start: string;
  period_end_exclusive: string;
  due_date: string;
  occupied_days: number;
  denominator_days: number;
  calculated_amount_paise: number;
  status: RentBillingPeriodStatus;
  created_at: string;
}

export interface PaymentMethodRecord {
  code: string;
  label: string;
  requiresReference: boolean;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface PersistedPayment {
  id: string;
  propertyId: string;
  stayId: string;
  tenantId: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  notes: string | null;
  status: PaymentStatus;
  supersedesPaymentId: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  reversalReason: string | null;
  idempotencyKey: string | null;
  idempotencyRequestHash: string | null;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedPaymentAllocation {
  id: string;
  paymentId: string;
  billingPeriodId: string;
  stayId: string;
  tenantId: string;
  propertyId: string;
  amountPaise: number;
  status: PaymentAllocationStatus;
  allocationSource: PaymentAllocationSource;
  reconciledFromAllocationId: string | null;
  reversedAt: string | null;
  reversedBy: string | null;
  reversalReason: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type FinancialAuditLogSummaryDbRow = Omit<
  FinancialAuditLogDbRow,
  'correlation_id' | 'transaction_xid' | 'actor_id'
>;

export type FinancialAuditEventCategory =
  | 'all'
  | 'payments'
  | 'allocations'
  | 'deposits'
  | 'billing';

export type FinancialAuditAction =
  | 'payment_recorded'
  | 'payment_reversed'
  | 'allocation_created'
  | 'allocation_reconciled'
  | 'allocation_reversed'
  | 'allocation_reconciliation_reversed'
  | 'deposit_created'
  | 'deposit_settled'
  | 'deposit_receipt_recorded'
  | 'deposit_deduction_recorded'
  | 'deposit_refund_recorded'
  | 'deposit_transaction_reversed'
  | 'billing_period_calculated'
  | 'billing_period_superseded';

export interface FinancialAuditCursor {
  createdAt: string;
  id: string;
}

export interface SanitizedAuditHistoryItem {
  id: string;
  category: Exclude<FinancialAuditEventCategory, 'all'>;
  entityType: FinancialAuditEntityType;
  action: string;
  title: string;
  description: string;
  reasonSummary: string | null;
  actorLabel: 'Owner';
  amountPaise: number | null;
  createdAt: string;
  timestampIstLabel: string;
  tenantName: string;
  methodLabel: string | null;
  periodRangeLabel: string | null;
  depositTransactionType: SecurityDepositTransactionType | null;
  isReplacementPayment: boolean;
}

export interface PropertyAuditHistoryState {
  propertyId: string | null;
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  isRefreshing: boolean;
  isLoadingMore: boolean;
  loadError: string | null;
  loadErrorSource: 'load' | 'refresh' | 'load_more' | null;
  categoryFilter: FinancialAuditEventCategory;
  items: SanitizedAuditHistoryItem[];
  hasMore: boolean;
  nextCursor: FinancialAuditCursor | null;
}

export interface PersistedPaymentBillingPeriod {
  id: string;
  propertyId: string;
  agreementId: string;
  stayId: string;
  tenantId: string;
  billingCycle: BillingCycle;
  periodStart: string;
  periodEndExclusive: string;
  dueDate: string;
  occupiedDays: number;
  denominatorDays: number;
  calculatedAmountPaise: number;
  status: RentBillingPeriodStatus;
  createdAt: string;
}

export interface PaymentAllocationDetail extends PersistedPaymentAllocation {
  periodStart: string | null;
  periodEndExclusive: string | null;
  dueDate: string | null;
  periodCalculatedAmountPaise: number | null;
  periodStatus: RentBillingPeriodStatus | null;
}

export interface PaymentSummaryCardItem {
  payment: PersistedPayment;
  methodLabel: string;
  methodIsActive: boolean;
  tenantName: string;
  tenantStatus: 'active' | 'archived';
  stayStatus: TenantStayStatus | null;
  stayCheckInDate: string | null;
  stayCheckOutDate: string | null;
  allocations: PaymentAllocationDetail[];
  allocationSummary: PaymentAllocationSummary;
  supersedingPaymentId: string | null;
}

export type PaymentAuditLogsSectionState =
  | {
      status: 'restricted';
      entries: SanitizedAuditHistoryItem[];
      errorMessage: null;
    }
  | {
      status: 'loaded';
      entries: SanitizedAuditHistoryItem[];
      errorMessage: null;
    }
  | {
      status: 'error';
      entries: SanitizedAuditHistoryItem[];
      errorMessage: string;
    };

export interface PaymentLineageNode {
  payment: PersistedPayment;
  stepIndex: number;
  isCurrent: boolean;
  relationshipToCurrent: 'ancestor' | 'current' | 'descendant';
}

export interface PaymentDetailBundle {
  payment: PersistedPayment;
  method: PaymentMethodRecord | null;
  tenantName: string;
  tenantStatus: 'active' | 'archived';
  stay: PaymentStayContextDbRow | null;
  allocations: PaymentAllocationDetail[];
  allocationSummary: PaymentAllocationSummary;
  billingPeriods: PersistedPaymentBillingPeriod[];
  stayFinancialSummary: StayFinancialSummary | null;
  supersededPayment: PersistedPayment | null;
  supersedingPayment: PersistedPayment | null;
  lineageChain: PaymentLineageNode[];
  lineageStatus: 'complete' | 'partial';
  lineageError: string | null;
  auditState: PaymentAuditLogsSectionState;
}

export interface PropertyPaymentSummaryTotals {
  postedTotalPaise: number;
  activeAllocatedTotalPaise: number;
  unallocatedAdvanceTotalPaise: number;
  reversedTotalPaise: number;
  postedCount: number;
  reversedCount: number;
  totalPaymentCount: number;
  isTruncated: boolean;
}

export interface PropertyPaymentLedgerState {
  propertyId: string | null;
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  isRefreshing: boolean;
  isLoadingMore: boolean;
  loadError: string | null;
  loadErrorSource: 'load' | 'refresh' | 'load_more' | null;
  statusFilter: PaymentStatus | 'all';
  items: PaymentSummaryCardItem[];
  hasMore: boolean;
  nextOffset: number;
  summary: PropertyPaymentSummaryTotals;
}

export interface StayPaymentsState {
  tenantId: string | null;
  stayId: string | null;
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  isRefreshing: boolean;
  loadError: string | null;
  stays: PaymentStayContextDbRow[];
  items: PaymentSummaryCardItem[];
  billingPeriods: PersistedPaymentBillingPeriod[];
  allocations: PersistedPaymentAllocation[];
  financialSummary: StayFinancialSummary | null;
}

export interface PaymentMethodsState {
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  loadError: string | null;
  allMethods: PaymentMethodRecord[];
  activeMethods: PaymentMethodRecord[];
}

export interface PaymentDetailState {
  paymentId: string | null;
  loadStatus: 'idle' | 'loading' | 'ready' | 'error';
  isRefreshing: boolean;
  loadError: string | null;
  bundle: PaymentDetailBundle | null;
}

export type PaymentMutationOutcome =
  | 'confirmed'
  | 'reconciled'
  | 'ambiguous'
  | 'partial'
  | 'failed'
  | 'rejected_in_flight';

export type PaymentActionResult<T> =
  | {
      ok: true;
      data: T;
      reconciled?: boolean;
    }
  | {
      ok: false;
      error: string;
      category: FinancialErrorCategory;
      outcome: Exclude<PaymentMutationOutcome, 'confirmed' | 'reconciled'>;
    };

export interface UnresolvedAmbiguousPaymentInfo {
  propertyId: string;
  tenantId: string;
  stayId: string;
  signature: string;
  idempotencyKey: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  notes: string | null;
  allocations: NormalizedPaymentAllocationItem[] | null;
  createdAt: string;
  updatedAt: string;
  ambiguousAt: string | null;
}

export interface IdempotencyConflictInfo {
  propertyId: string;
  stayId: string;
  consumedIdempotencyKey: string;
  existingPaymentId: string;
  existingPayment: PersistedPayment | null;
  identifiedBy: string;
  message: string;
}

export interface UnresolvedAmbiguousReplacementInfo {
  propertyId: string;
  supersedesPaymentId: string;
  tenantId: string;
  stayId: string;
  signature: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  notes: string | null;
  allocations: NormalizedPaymentAllocationItem[] | null;
  createdAt: string;
  updatedAt: string;
  ambiguousAt: string | null;
}

export interface ReplacementConflictInfo {
  propertyId: string;
  supersedesPaymentId: string;
  stayId: string;
  existingPaymentId: string;
  existingPayment: PersistedPayment | null;
  identifiedBy: string;
  message: string;
}

export interface PaymentMutationSnapshot {
  propertyId: string | null;
  isMutating: boolean;
  isReconciling: boolean;
  isHydratingPendingPayment: boolean;
  isHydratingPendingReplacement: boolean;
  persistenceError: string | null;
  replacementPersistenceError: string | null;
  activeMutationKey: string | null;
  actionError: string | null;
  lastOutcome: PaymentMutationOutcome | null;
  unresolvedAmbiguousPayment: UnresolvedAmbiguousPaymentInfo | null;
  idempotencyConflict: IdempotencyConflictInfo | null;
  unresolvedAmbiguousReplacement: UnresolvedAmbiguousReplacementInfo | null;
  replacementConflict: ReplacementConflictInfo | null;
}

export interface PaymentAllocationRequestInput {
  billingPeriodId: string;
  rupeesInput?: string;
  amountPaise?: number;
}

export interface RecordRentPaymentInput {
  stayId: string;
  paymentDate: string;
  amountRupeesInput: string;
  paymentMethodCode: string;
  reference?: string | null;
  notes?: string | null;
  allocations?: readonly PaymentAllocationRequestInput[];
}

export interface RecordRentPaymentOptions {
  blockEditedPayloadWhenAmbiguous?: boolean;
}

export interface AllocatePaymentToPeriodInput {
  paymentId: string;
  billingPeriodId: string;
  amountRupeesInput: string;
}

export interface ReversePaymentAllocationInput {
  allocationId: string;
  reversalReason: string;
}

export interface ReverseRentPaymentInput {
  paymentId: string;
  reversalReason: string;
  reverseActiveAllocationsFirst?: boolean;
}

export interface RecordReplacementPaymentInput {
  supersedesPaymentId: string;
  paymentDate: string;
  amountRupeesInput: string;
  paymentMethodCode: string;
  reference?: string | null;
  notes?: string | null;
  allocations?: readonly PaymentAllocationRequestInput[];
}

export interface RecordReplacementPaymentOptions {
  blockEditedPayloadWhenAmbiguous?: boolean;
}

export interface NormalizedPaymentAllocationItem {
  billing_period_id: string;
  amount_paise: number;
}

export interface PaymentPostgrestErrorLike {
  name?: string;
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface PaymentQueryListResponse<Row> {
  data: Row[] | null;
  error: PaymentPostgrestErrorLike | null;
}

export interface PaymentQuerySingleResponse<Row> {
  data: Row | null;
  error: PaymentPostgrestErrorLike | null;
}

export interface PaymentDbClientLike {
  listPaymentMethods(): Promise<PaymentQueryListResponse<PaymentMethodDbRow>>;
  listPaymentsForProperty(
    propertyId: string,
    options: {
      limit: number;
      offset: number;
      statusFilter?: PaymentStatus | 'all';
    }
  ): Promise<PaymentQueryListResponse<PaymentDbRow>>;
  listPaymentsForStay(
    propertyId: string,
    stayId: string
  ): Promise<PaymentQueryListResponse<PaymentDbRow>>;
  getPaymentById(
    propertyId: string,
    paymentId: string
  ): Promise<PaymentQuerySingleResponse<PaymentDbRow>>;
  getPaymentByIdempotencyKey(
    propertyId: string,
    idempotencyKey: string
  ): Promise<PaymentQuerySingleResponse<PaymentDbRow>>;
  getPaymentBySupersedesPaymentId(
    propertyId: string,
    supersedesPaymentId: string
  ): Promise<PaymentQuerySingleResponse<PaymentDbRow>>;
  listSupersedingPaymentsForIds(
    propertyId: string,
    supersededPaymentIds: readonly string[]
  ): Promise<PaymentQueryListResponse<PaymentDbRow>>;
  getAllocationById(
    propertyId: string,
    allocationId: string
  ): Promise<PaymentQuerySingleResponse<PaymentAllocationDbRow>>;
  listAllocationsForPaymentIds(
    propertyId: string,
    paymentIds: readonly string[]
  ): Promise<PaymentQueryListResponse<PaymentAllocationDbRow>>;
  listAllocationsForStay(
    propertyId: string,
    stayId: string
  ): Promise<PaymentQueryListResponse<PaymentAllocationDbRow>>;
  listBillingPeriodsForIds(
    propertyId: string,
    periodIds: readonly string[]
  ): Promise<PaymentQueryListResponse<PaymentBillingPeriodDbRow>>;
  listBillingPeriodsForStay(
    propertyId: string,
    stayId: string
  ): Promise<PaymentQueryListResponse<PaymentBillingPeriodDbRow>>;
  getStayById(
    propertyId: string,
    stayId: string
  ): Promise<PaymentQuerySingleResponse<PaymentStayContextDbRow>>;
  listStaysForTenant(
    propertyId: string,
    tenantId: string
  ): Promise<PaymentQueryListResponse<PaymentStayContextDbRow>>;
  listStaysForIds(
    propertyId: string,
    stayIds: readonly string[]
  ): Promise<PaymentQueryListResponse<PaymentStayContextDbRow>>;
  listTenantsByIds(
    propertyId: string,
    tenantIds: readonly string[]
  ): Promise<PaymentQueryListResponse<PaymentTenantSummaryDbRow>>;
  listFinancialAuditLogsForPayment(
    propertyId: string,
    paymentId: string,
    allocationIds: readonly string[]
  ): Promise<PaymentQueryListResponse<FinancialAuditLogSummaryDbRow>>;
  listFinancialAuditLogsForProperty(
    propertyId: string,
    options: {
      limit: number;
      category?: FinancialAuditEventCategory;
      cursor?: FinancialAuditCursor | null;
    }
  ): Promise<PaymentQueryListResponse<FinancialAuditLogSummaryDbRow>>;
  recordRentPayment(payload: {
    stayId: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    notes: string | null;
    allocations: NormalizedPaymentAllocationItem[] | null;
    idempotencyKey: string | null;
  }): Promise<PaymentQuerySingleResponse<string>>;
  allocatePaymentToPeriod(payload: {
    paymentId: string;
    billingPeriodId: string;
    amountPaise: number;
  }): Promise<PaymentQuerySingleResponse<string>>;
  reversePaymentAllocation(payload: {
    allocationId: string;
    reversalReason: string;
  }): Promise<{ error: PaymentPostgrestErrorLike | null }>;
  reverseRentPayment(payload: {
    paymentId: string;
    reversalReason: string;
  }): Promise<{ error: PaymentPostgrestErrorLike | null }>;
  recordReplacementPayment(payload: {
    supersedesPaymentId: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    notes: string | null;
    allocations: NormalizedPaymentAllocationItem[] | null;
  }): Promise<PaymentQuerySingleResponse<string>>;
}

export type PaymentClientResolverResult =
  | {
      ok: true;
      client: PaymentDbClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };
