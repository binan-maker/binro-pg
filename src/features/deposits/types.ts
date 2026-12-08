import type { PostgrestError } from '@supabase/supabase-js';

import type { PropertyInvalidationBus } from '@/features/access/property-invalidation';
import type { PropertyRole } from '@/features/access/types';
import type { FinancialErrorCategory } from '@/features/financial/types';
import type {
  FinancialAuditLogSummaryDbRow,
  PaymentMethodRecord,
  SanitizedAuditHistoryItem,
} from '@/features/payments/types';
import type { TenantStayLocation, TenantStayStatus } from '@/features/tenants/types';
import type { AuthSessionStorageAdapter, TableRow } from '@/lib/supabase/types';

export type SecurityDepositDbRow = TableRow<'security_deposits'>;
export type SecurityDepositTransactionDbRow =
  TableRow<'security_deposit_transactions'>;
export type DepositPaymentMethodDbRow = TableRow<'payment_methods'>;

export type SecurityDepositStatus = 'open' | 'settled';
export type SecurityDepositTransactionType = 'receipt' | 'deduction' | 'refund';
export type SecurityDepositTransactionStatus = 'posted' | 'reversed';

export type DepositStatusFilter = SecurityDepositStatus | 'all';
export type DepositTransactionTypeFilter =
  | SecurityDepositTransactionType
  | 'all';
export type DepositTransactionStatusFilter =
  | SecurityDepositTransactionStatus
  | 'all';

export interface DepositPostgrestErrorLike {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface DepositQueryListResponse<Row> {
  data: Row[] | null;
  error: PostgrestError | DepositPostgrestErrorLike | null;
}

export interface DepositQuerySingleResponse<Row> {
  data: Row | null;
  error: PostgrestError | DepositPostgrestErrorLike | null;
}

export interface DepositRpcResponse<T> {
  data: T | null;
  error: PostgrestError | DepositPostgrestErrorLike | null;
}

export interface DepositStayContextDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  previous_stay_id: string | null;
  check_in_date: string;
  check_out_date: string | null;
  status: string;
}

export interface DepositTenantSummaryDbRow {
  id: string;
  property_id: string;
  full_name: string;
  phone_e164: string | null;
  status: string;
}

export interface PersistedSecurityDeposit {
  id: string;
  propertyId: string;
  stayId: string;
  tenantId: string;
  expectedAmountPaise: number | null;
  status: SecurityDepositStatus;
  notes: string | null;
  settledAt: string | null;
  settledBy: string | null;
  settlementNotes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersistedDepositTransaction {
  id: string;
  depositId: string;
  propertyId: string;
  stayId: string;
  tenantId: string;
  transactionType: SecurityDepositTransactionType;
  transactionDate: string;
  amountPaise: number;
  paymentMethodCode: string | null;
  reference: string | null;
  reason: string | null;
  status: SecurityDepositTransactionStatus;
  reversedAt: string | null;
  reversedBy: string | null;
  reversalReason: string | null;
  idempotencyKey: string | null;
  idempotencyRequestHash: string | null;
  recordedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DepositBalanceSummary {
  depositId: string;
  status: SecurityDepositStatus;
  expectedAmountPaise: number | null;
  receiptTotalPaise: number;
  deductionTotalPaise: number;
  refundTotalPaise: number;
  heldBalancePaise: number;
  reversedTotalPaise: number;
  postedReceiptCount: number;
  postedDeductionCount: number;
  postedRefundCount: number;
  reversedTransactionCount: number;
  totalTransactionCount: number;
  remainingToCollectPaise: number | null;
  excessOverExpectedPaise: number;
  canSettle: boolean;
  isHeldBalanceConsistent: boolean;
}

export interface DepositStaySummary {
  id: string;
  propertyId: string;
  tenantId: string;
  bedId: string;
  previousStayId: string | null;
  checkInDate: string;
  checkOutDate: string | null;
  status: TenantStayStatus;
  location: TenantStayLocation | null;
}

export interface PropertyDepositCardItem {
  deposit: PersistedSecurityDeposit;
  tenantName: string;
  tenantStatus: 'active' | 'archived';
  stay: DepositStaySummary | null;
  balance: DepositBalanceSummary;
}

export interface PropertyDepositSummaryTotals {
  openCount: number;
  settledCount: number;
  totalDepositsCount: number;
  totalExpectedPaise: number;
  totalHeldBalancePaise: number;
  totalReceiptsPaise: number;
  totalDeductionsPaise: number;
  totalRefundsPaise: number;
  openWithPositiveHeldCount: number;
  openWithZeroHeldCount: number;
  isTruncated: boolean;
}

export interface DepositAuditLogsSectionState {
  status: 'hidden' | 'ready' | 'error';
  items: SanitizedAuditHistoryItem[];
  errorMessage: string | null;
}

export interface DepositDetailBundle {
  deposit: PersistedSecurityDeposit;
  tenantName: string;
  tenantPhoneE164: string | null;
  tenantStatus: 'active' | 'archived';
  stay: DepositStaySummary | null;
  balance: DepositBalanceSummary;
  transactions: PersistedDepositTransaction[];
  methodsByCode: Record<string, PaymentMethodRecord>;
  auditLogs: DepositAuditLogsSectionState;
}

export interface StayWithoutDepositOption {
  stayId: string;
  propertyId: string;
  tenantId: string;
  tenantName: string;
  tenantPhoneE164: string | null;
  bedId: string;
  checkInDate: string;
  status: TenantStayStatus;
}

export interface CreateSecurityDepositInput {
  stayId: string;
  expectedAmountRupeesInput?: string | null;
  notes?: string | null;
}

export interface NormalizedCreateSecurityDepositInput {
  stayId: string;
  expectedAmountPaise: number | null;
  notes: string | null;
}

export interface RecordDepositReceiptInput {
  depositId: string;
  transactionDate: string;
  amountRupeesInput: string;
  paymentMethodCode: string;
  reference?: string | null;
  reason?: string | null;
  idempotencyKey?: string;
}

export interface NormalizedRecordDepositReceiptInput {
  depositId: string;
  transactionDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  reason: string | null;
  idempotencyKey: string;
}

export interface RecordDepositDeductionInput {
  depositId: string;
  transactionDate: string;
  amountRupeesInput: string;
  reason: string;
}

export interface NormalizedRecordDepositDeductionInput {
  depositId: string;
  transactionDate: string;
  amountPaise: number;
  reason: string;
}

export interface RecordDepositRefundInput {
  depositId: string;
  transactionDate: string;
  amountRupeesInput: string;
  paymentMethodCode: string;
  reference?: string | null;
  reason?: string | null;
}

export interface NormalizedRecordDepositRefundInput {
  depositId: string;
  transactionDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  reason: string | null;
}

export interface ReverseDepositTransactionInput {
  transactionId: string;
  reversalReason: string;
}

export interface SettleSecurityDepositInput {
  depositId: string;
  settlementNotes?: string | null;
}

export type DepositErrorCategory =
  | FinancialErrorCategory
  | 'deposit_exists_for_stay'
  | 'deposit_settled'
  | 'exceeds_held_balance'
  | 'held_balance_non_zero';

export type DepositMutationOutcome =
  | 'confirmed'
  | 'reconciled'
  | 'ambiguous'
  | 'failed'
  | 'rejected_in_flight';

export type DepositActionResult<T> =
  | {
      ok: true;
      data: T;
      reconciled?: boolean;
    }
  | {
      ok: false;
      error: string;
      category: DepositErrorCategory;
      outcome: Exclude<DepositMutationOutcome, 'confirmed' | 'reconciled'>;
    };

export interface UnresolvedAmbiguousDepositReceipt {
  propertyId: string;
  depositId: string;
  idempotencyKey: string;
  signature: string;
  transactionDate: string;
  amountPaise: number;
  paymentMethodCode: string;
  reference: string | null;
  reason: string | null;
  createdAt: string;
  ambiguousAt: string | null;
}

export interface UnresolvedAmbiguousNonIdempotentDepositTxn {
  propertyId: string;
  depositId: string;
  transactionType: 'deduction' | 'refund';
  transactionDate: string;
  amountPaise: number;
  paymentMethodCode: string | null;
  reference: string | null;
  reason: string | null;
  message: string;
  detectedAt: string;
}

export interface DepositReceiptIdempotencyConflictState {
  propertyId: string;
  depositId: string;
  idempotencyKey: string;
  message: string;
}

export type DepositLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface DepositOverviewState {
  propertyId: string | null;
  loadStatus: DepositLoadStatus;
  isRefreshing: boolean;
  isLoadingMore: boolean;
  loadError: string | null;
  loadErrorSource: 'initial' | 'refresh' | 'load_more' | null;
  statusFilter: DepositStatusFilter;
  items: PropertyDepositCardItem[];
  hasMore: boolean;
  nextOffset: number;
  summary: PropertyDepositSummaryTotals;
}

export interface DepositDetailState {
  propertyId: string | null;
  depositId: string | null;
  loadStatus: DepositLoadStatus;
  isRefreshing: boolean;
  isLoadingMoreTransactions: boolean;
  loadError: string | null;
  typeFilter: DepositTransactionTypeFilter;
  statusFilter: DepositTransactionStatusFilter;
  bundle: DepositDetailBundle | null;
  visibleTransactions: PersistedDepositTransaction[];
  hasMoreTransactions: boolean;
  nextTransactionOffset: number;
}

export interface StayDepositSectionState {
  propertyId: string | null;
  stayId: string | null;
  loadStatus: DepositLoadStatus;
  isRefreshing: boolean;
  loadError: string | null;
  deposit: PersistedSecurityDeposit | null;
  balance: DepositBalanceSummary | null;
  transactions: PersistedDepositTransaction[];
  methodsByCode: Record<string, PaymentMethodRecord>;
}

export interface DepositMutationState {
  activeOperation:
    | 'create_deposit'
    | 'record_receipt'
    | 'record_deduction'
    | 'record_refund'
    | 'reverse_transaction'
    | 'settle_deposit'
    | 'verify_pending_receipt'
    | null;
  isMutating: boolean;
  isReconciling: boolean;
  isHydratingPendingReceipt: boolean;
  persistenceError: string | null;
  actionError: string | null;
  actionErrorCategory: DepositErrorCategory | null;
  lastOutcome: DepositMutationOutcome | null;
  unresolvedAmbiguousReceipt: UnresolvedAmbiguousDepositReceipt | null;
  unresolvedAmbiguousNonIdempotentTxn:
    | UnresolvedAmbiguousNonIdempotentDepositTxn
    | null;
  receiptConflict: DepositReceiptIdempotencyConflictState | null;
}

export interface DepositSnapshot {
  propertyId: string | null;
  methods: PaymentMethodRecord[];
  methodsLoadStatus: DepositLoadStatus;
  methodsLoadError: string | null;
  overview: DepositOverviewState;
  detail: DepositDetailState;
  stayDeposit: StayDepositSectionState;
  mutation: DepositMutationState;
  depositsChangeVersion: number;
}

export interface DepositAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activeRole: PropertyRole | null;
  propertyStatus: string | null;
  isAccessResolving: boolean;
}

export interface DepositDbClientLike {
  listPaymentMethods(): Promise<
    DepositQueryListResponse<DepositPaymentMethodDbRow>
  >;
  listDepositsForProperty(
    propertyId: string,
    options: {
      statusFilter?: DepositStatusFilter;
      limit: number;
      offset: number;
    }
  ): Promise<DepositQueryListResponse<SecurityDepositDbRow>>;
  listAllDepositsForProperty(
    propertyId: string
  ): Promise<DepositQueryListResponse<SecurityDepositDbRow>>;
  getDepositById(
    propertyId: string,
    depositId: string
  ): Promise<DepositQuerySingleResponse<SecurityDepositDbRow>>;
  getDepositByStayId(
    propertyId: string,
    stayId: string
  ): Promise<DepositQuerySingleResponse<SecurityDepositDbRow>>;
  listDepositTransactionsForDeposit(
    propertyId: string,
    depositId: string,
    options?: {
      typeFilter?: DepositTransactionTypeFilter;
      statusFilter?: DepositTransactionStatusFilter;
      limit?: number;
      offset?: number;
    }
  ): Promise<DepositQueryListResponse<SecurityDepositTransactionDbRow>>;
  listDepositTransactionsForDeposits(
    propertyId: string,
    depositIds: readonly string[]
  ): Promise<DepositQueryListResponse<SecurityDepositTransactionDbRow>>;
  getDepositTransactionById(
    propertyId: string,
    transactionId: string
  ): Promise<DepositQuerySingleResponse<SecurityDepositTransactionDbRow>>;
  getDepositTransactionByIdempotencyKey(
    propertyId: string,
    idempotencyKey: string
  ): Promise<DepositQuerySingleResponse<SecurityDepositTransactionDbRow>>;
  listStaysByIds(
    propertyId: string,
    stayIds: readonly string[]
  ): Promise<DepositQueryListResponse<DepositStayContextDbRow>>;
  listActiveStaysForProperty(
    propertyId: string
  ): Promise<DepositQueryListResponse<DepositStayContextDbRow>>;
  listTenantsByIds(
    propertyId: string,
    tenantIds: readonly string[]
  ): Promise<DepositQueryListResponse<DepositTenantSummaryDbRow>>;
  listAuditLogsForDeposit(
    propertyId: string,
    depositId: string,
    transactionIds: readonly string[]
  ): Promise<DepositQueryListResponse<FinancialAuditLogSummaryDbRow>>;
  createSecurityDeposit(params: {
    stayId: string;
    expectedAmountPaise: number | null;
    notes: string | null;
  }): Promise<DepositRpcResponse<string>>;
  recordSecurityDepositReceipt(params: {
    depositId: string;
    transactionDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    reason: string | null;
    idempotencyKey: string;
  }): Promise<DepositRpcResponse<string>>;
  recordSecurityDepositDeduction(params: {
    depositId: string;
    transactionDate: string;
    amountPaise: number;
    reason: string;
  }): Promise<DepositRpcResponse<string>>;
  recordSecurityDepositRefund(params: {
    depositId: string;
    transactionDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    reason: string | null;
  }): Promise<DepositRpcResponse<string>>;
  reverseSecurityDepositTransaction(params: {
    transactionId: string;
    reversalReason: string;
  }): Promise<DepositRpcResponse<null>>;
  settleSecurityDeposit(params: {
    depositId: string;
    settlementNotes: string | null;
  }): Promise<DepositRpcResponse<null>>;
}

export type DepositClientResolverResult =
  | { ok: true; client: DepositDbClientLike }
  | { ok: false; error: unknown; message: string };

export interface DepositChangedMeta {
  operation:
    | 'create_deposit'
    | 'record_receipt'
    | 'record_deduction'
    | 'record_refund'
    | 'reverse_transaction'
    | 'settle_deposit';
  reason: 'confirmed' | 'reconciled';
  depositId: string;
  mutationKey?: string;
}

export interface DepositControllerOptions {
  resolveClient: () => DepositClientResolverResult;
  getTodayIst: () => string;
  pendingReceiptStorage?: AuthSessionStorageAdapter;
  generateIdempotencyKey?: () => string;
  now?: () => string;
  onDepositsChanged?: (meta: DepositChangedMeta) => Promise<void> | void;
  invalidationBus?: PropertyInvalidationBus;
}
