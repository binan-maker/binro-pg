import {
  type FinancialOperationKind,
  classifyAndMapFinancialError,
} from '@/features/financial';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import type { PaymentStatus } from '@/lib/supabase/types';

import {
  fetchPaymentDetailBundle,
  fetchPaymentMethods,
  fetchPropertyPaymentLedgerPage,
  fetchPropertyPaymentSummaryTotals,
  fetchStayPaymentsBundle,
  mapPaymentAllocationRecord,
  mapPaymentBillingPeriodRecord,
  mapPaymentRecord,
  reconcileActivePairAllocation,
  reconcileAllocationReversal,
  reconcilePaymentReversal,
  reconcileRecordedPaymentByIdempotencyKey,
  reconcileReplacementPayment,
} from './repository';
import type {
  AllocatePaymentToPeriodInput,
  NormalizedPaymentAllocationItem,
  PaymentActionResult,
  PaymentClientResolverResult,
  PaymentDbClientLike,
  PaymentDetailBundle,
  PaymentDetailState,
  PaymentMethodRecord,
  PaymentMethodsState,
  PaymentMutationOutcome,
  PaymentMutationSnapshot,
  PersistedPaymentAllocation,
  PersistedPaymentBillingPeriod,
  PropertyPaymentLedgerState,
  PropertyPaymentSummaryTotals,
  RecordRentPaymentInput,
  RecordRentPaymentOptions,
  RecordReplacementPaymentInput,
  ReversePaymentAllocationInput,
  ReverseRentPaymentInput,
  StayPaymentsState,
  UnresolvedAmbiguousPaymentInfo,
} from './types';
import {
  createCanonicalPaymentPayloadSignature,
  generatePaymentIdempotencyKey,
  isValidUuid,
  validateAllocatePaymentInput,
  validateRecordRentPaymentInput,
  validateReplacementPaymentInput,
  validateReverseAllocationInput,
  validateReversePaymentInput,
} from './validation';

export const DEFAULT_PAYMENT_LEDGER_PAGE_SIZE = 25;

export interface PaymentAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activeRole: 'owner' | 'warden' | null;
  propertyStatus: 'active' | 'archived' | null;
  isAccessResolving: boolean;
}

export interface PaymentControllerSnapshot {
  mutation: PaymentMutationSnapshot;
  methods: PaymentMethodsState;
  ledger: PropertyPaymentLedgerState;
  stayPayments: StayPaymentsState;
  detail: PaymentDetailState;
}

export interface PaymentControllerOptions {
  resolveClient: () => PaymentClientResolverResult;
  onPaymentsChanged?: () => Promise<void>;
  getTodayIst?: () => string;
  generateIdempotencyKey?: () => string;
  pageSize?: number;
}

export interface RecordPaymentMutationResult {
  paymentId: string;
  detail: PaymentDetailBundle | null;
}

export interface AllocatePaymentMutationResult {
  allocationId: string;
  detail: PaymentDetailBundle | null;
}

export interface ReverseAllocationMutationResult {
  allocationId: string;
  detail: PaymentDetailBundle | null;
}

export interface ReversePaymentMutationResult {
  paymentId: string;
  reversedAllocationCount: number;
  detail: PaymentDetailBundle | null;
}

export interface ReplacementPaymentMutationResult {
  paymentId: string;
  supersededPaymentId: string;
  detail: PaymentDetailBundle | null;
}

export interface PaymentController {
  getSnapshot(): PaymentControllerSnapshot;
  subscribe(listener: (snapshot: PaymentControllerSnapshot) => void): () => void;
  syncAccess(access: PaymentAccessSyncInput): void;
  loadPaymentMethods(): Promise<PaymentActionResult<PaymentMethodRecord[]>>;
  loadPropertyLedger(options?: {
    statusFilter?: PaymentStatus | 'all';
  }): Promise<PaymentActionResult<PropertyPaymentLedgerState>>;
  refreshPropertyLedger(): Promise<PaymentActionResult<PropertyPaymentLedgerState>>;
  loadMorePropertyLedger(): Promise<
    PaymentActionResult<PropertyPaymentLedgerState>
  >;
  loadStayPayments(
    tenantId: string,
    stayId?: string | null
  ): Promise<PaymentActionResult<StayPaymentsState>>;
  refreshStayPayments(fallback?: {
    tenantId: string;
    stayId?: string | null;
  }): Promise<PaymentActionResult<StayPaymentsState>>;
  clearStayPayments(): void;
  loadPaymentDetail(
    paymentId: string
  ): Promise<PaymentActionResult<PaymentDetailBundle | null>>;
  refreshPaymentDetail(): Promise<
    PaymentActionResult<PaymentDetailBundle | null>
  >;
  clearPaymentDetail(): void;
  recordRentPayment(
    input: RecordRentPaymentInput,
    recordOptions?: RecordRentPaymentOptions
  ): Promise<PaymentActionResult<RecordPaymentMutationResult>>;
  verifyPendingRentPayment(): Promise<
    PaymentActionResult<RecordPaymentMutationResult>
  >;
  clearPendingAmbiguousPayment(): void;
  allocatePaymentToPeriod(
    input: AllocatePaymentToPeriodInput
  ): Promise<PaymentActionResult<AllocatePaymentMutationResult>>;
  reversePaymentAllocation(
    input: ReversePaymentAllocationInput
  ): Promise<PaymentActionResult<ReverseAllocationMutationResult>>;
  reverseRentPayment(
    input: ReverseRentPaymentInput
  ): Promise<PaymentActionResult<ReversePaymentMutationResult>>;
  recordReplacementPayment(
    input: RecordReplacementPaymentInput
  ): Promise<PaymentActionResult<ReplacementPaymentMutationResult>>;
  clearActionError(): void;
  dispose(): void;
}

const INITIAL_SUMMARY_TOTALS: PropertyPaymentSummaryTotals = {
  postedTotalPaise: 0,
  activeAllocatedTotalPaise: 0,
  unallocatedAdvanceTotalPaise: 0,
  reversedTotalPaise: 0,
  postedCount: 0,
  reversedCount: 0,
  totalPaymentCount: 0,
  isTruncated: false,
};

const INITIAL_MUTATION_SNAPSHOT: PaymentMutationSnapshot = {
  propertyId: null,
  isMutating: false,
  isReconciling: false,
  activeMutationKey: null,
  actionError: null,
  lastOutcome: null,
  unresolvedAmbiguousPayment: null,
};

const INITIAL_METHODS_STATE: PaymentMethodsState = {
  loadStatus: 'idle',
  loadError: null,
  allMethods: [],
  activeMethods: [],
};

const INITIAL_LEDGER_STATE: PropertyPaymentLedgerState = {
  propertyId: null,
  loadStatus: 'idle',
  isRefreshing: false,
  isLoadingMore: false,
  loadError: null,
  loadErrorSource: null,
  statusFilter: 'all',
  items: [],
  hasMore: false,
  nextOffset: 0,
  summary: { ...INITIAL_SUMMARY_TOTALS },
};

const INITIAL_STAY_PAYMENTS_STATE: StayPaymentsState = {
  tenantId: null,
  stayId: null,
  loadStatus: 'idle',
  isRefreshing: false,
  loadError: null,
  stays: [],
  items: [],
  billingPeriods: [],
  allocations: [],
  financialSummary: null,
};

const INITIAL_DETAIL_STATE: PaymentDetailState = {
  paymentId: null,
  loadStatus: 'idle',
  isRefreshing: false,
  loadError: null,
  bundle: null,
};

export function createPaymentController(
  options: PaymentControllerOptions
): PaymentController {
  const pageSize = Math.max(
    1,
    Math.min(options.pageSize ?? DEFAULT_PAYMENT_LEDGER_PAGE_SIZE, 100)
  );
  const listeners = new Set<(snapshot: PaymentControllerSnapshot) => void>();

  let state: PaymentControllerSnapshot = {
    mutation: { ...INITIAL_MUTATION_SNAPSHOT },
    methods: { ...INITIAL_METHODS_STATE },
    ledger: { ...INITIAL_LEDGER_STATE, summary: { ...INITIAL_SUMMARY_TOTALS } },
    stayPayments: { ...INITIAL_STAY_PAYMENTS_STATE },
    detail: { ...INITIAL_DETAIL_STATE },
  };

  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activeRole: 'owner' | 'warden' | null = null;
  let activePropertyStatus: 'active' | 'archived' | null = null;
  let accessEpoch = 0;
  let nextMethodsLoadToken = 0;
  let nextLedgerLoadToken = 0;
  let nextStayLoadToken = 0;
  let nextDetailLoadToken = 0;
  let nextMutationToken = 0;
  let activeMutationToken: number | null = null;
  let disposed = false;

  let pendingRecordIdempotency: {
    propertyId: string;
    stayId: string;
    signature: string;
    key: string;
    isAmbiguousUnresolved: boolean;
    payload: {
      stayId: string;
      paymentDate: string;
      amountPaise: number;
      paymentMethodCode: string;
      reference: string | null;
      notes: string | null;
      allocations: NormalizedPaymentAllocationItem[] | null;
    };
  } | null = null;

  function getUnresolvedAmbiguousSnapshot(): UnresolvedAmbiguousPaymentInfo | null {
    if (
      !pendingRecordIdempotency ||
      !pendingRecordIdempotency.isAmbiguousUnresolved ||
      pendingRecordIdempotency.propertyId !== activePropertyId
    ) {
      return null;
    }
    return {
      propertyId: pendingRecordIdempotency.propertyId,
      stayId: pendingRecordIdempotency.stayId,
      signature: pendingRecordIdempotency.signature,
      idempotencyKey: pendingRecordIdempotency.key,
    };
  }

  function emit(next: PaymentControllerSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function isContextCurrent(
    epoch: number,
    propertyId: string,
    userId: string
  ): boolean {
    return (
      !disposed &&
      epoch === accessEpoch &&
      activePropertyId === propertyId &&
      activeUserId === userId
    );
  }

  function getCachedMethodsMap(): Map<string, PaymentMethodRecord> {
    const map = new Map<string, PaymentMethodRecord>();
    for (const method of state.methods.allMethods) {
      map.set(method.code, method);
    }
    return map;
  }

  async function ensureMethodsMap(
    client: PaymentDbClientLike,
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<Map<string, PaymentMethodRecord>> {
    if (state.methods.loadStatus === 'ready' && state.methods.allMethods.length > 0) {
      return getCachedMethodsMap();
    }
    const loaded = await fetchPaymentMethods(client);
    if (isContextCurrent(epoch, propertyId, userId)) {
      emit({
        ...state,
        methods: {
          loadStatus: 'ready',
          loadError: null,
          allMethods: loaded.allMethods,
          activeMethods: loaded.activeMethods,
        },
      });
    }
    return loaded.methodsByCode;
  }

  async function notifyPaymentsChangedSafe(
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<void> {
    if (!options.onPaymentsChanged) {
      return;
    }
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    try {
      await options.onPaymentsChanged();
    } catch {
      // Cross-context refresh errors are handled inside their own contexts.
    }
  }

  function syncAccess(access: PaymentAccessSyncInput): void {
    if (disposed) {
      return;
    }

    const canView =
      !access.isAccessResolving &&
      Boolean(access.userId) &&
      Boolean(access.activePropertyId) &&
      (access.activeRole === 'owner' || access.activeRole === 'warden');

    const nextUserId = canView ? access.userId : null;
    const nextPropertyId = canView ? access.activePropertyId : null;
    const nextRole = canView ? access.activeRole : null;
    const nextStatus = canView ? access.propertyStatus : null;

    if (
      activeUserId === nextUserId &&
      activePropertyId === nextPropertyId &&
      activeRole === nextRole &&
      activePropertyStatus === nextStatus
    ) {
      return;
    }

    activeUserId = nextUserId;
    activePropertyId = nextPropertyId;
    activeRole = nextRole;
    activePropertyStatus = nextStatus;
    accessEpoch += 1;
    nextMethodsLoadToken += 1;
    nextLedgerLoadToken += 1;
    nextStayLoadToken += 1;
    nextDetailLoadToken += 1;
    activeMutationToken = null;
    pendingRecordIdempotency = null;

    emit({
      mutation: {
        ...INITIAL_MUTATION_SNAPSHOT,
        propertyId: nextPropertyId,
      },
      methods: { ...INITIAL_METHODS_STATE },
      ledger: {
        ...INITIAL_LEDGER_STATE,
        propertyId: nextPropertyId,
        summary: { ...INITIAL_SUMMARY_TOTALS },
      },
      stayPayments: { ...INITIAL_STAY_PAYMENTS_STATE },
      detail: { ...INITIAL_DETAIL_STATE },
    });
  }

  function checkReadPreconditions(
    operation: FinancialOperationKind = 'load'
  ):
    | {
        ok: true;
        propertyId: string;
        userId: string;
        role: 'owner' | 'warden';
        epoch: number;
        client: PaymentDbClientLike;
      }
    | { ok: false; result: PaymentActionResult<never> } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Payment manager is no longer active.',
          category: 'unknown',
          outcome: 'failed',
        },
      };
    }

    if (
      !activeUserId ||
      !activePropertyId ||
      (activeRole !== 'owner' && activeRole !== 'warden')
    ) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'You do not have permission to view payments for this property.',
          category: 'permission',
          outcome: 'failed',
        },
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapFinancialError(
        resolved.error ?? new Error(resolved.message),
        operation
      );
      return {
        ok: false,
        result: {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        },
      };
    }

    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      role: activeRole,
      epoch: accessEpoch,
      client: resolved.client,
    };
  }

  function checkOwnerMutationPreconditions(
    operation: FinancialOperationKind
  ):
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
        client: PaymentDbClientLike;
      }
    | { ok: false; result: PaymentActionResult<never> } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Payment manager is no longer active.',
          category: 'unknown',
          outcome: 'failed',
        },
      };
    }

    if (
      !activeUserId ||
      !activePropertyId ||
      activeRole !== 'owner' ||
      activePropertyStatus !== 'active'
    ) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Only the owner of an active property can record, allocate, reverse, or replace rent payments.',
          category: 'permission',
          outcome: 'failed',
        },
      };
    }

    if (activeMutationToken !== null) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Another rent payment operation is already in progress. Please wait.',
          category: 'validation',
          outcome: 'rejected_in_flight',
        },
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapFinancialError(
        resolved.error ?? new Error(resolved.message),
        operation
      );
      return {
        ok: false,
        result: {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        },
      };
    }

    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      epoch: accessEpoch,
      client: resolved.client,
    };
  }

  async function loadPaymentMethods(): Promise<
    PaymentActionResult<PaymentMethodRecord[]>
  > {
    const pre = checkReadPreconditions('load_payment_methods');
    if (!pre.ok) {
      return pre.result;
    }

    nextMethodsLoadToken += 1;
    const loadToken = nextMethodsLoadToken;

    emit({
      ...state,
      methods: {
        ...state.methods,
        loadStatus:
          state.methods.loadStatus === 'ready' ? 'ready' : 'loading',
        loadError: null,
      },
    });

    try {
      const loaded = await fetchPaymentMethods(pre.client);
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextMethodsLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property changed while loading payment methods.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      emit({
        ...state,
        methods: {
          loadStatus: 'ready',
          loadError: null,
          allMethods: loaded.allMethods,
          activeMethods: loaded.activeMethods,
        },
      });

      return { ok: true, data: loaded.allMethods };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextMethodsLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property changed while loading payment methods.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(
        error,
        'load_payment_methods'
      );
      emit({
        ...state,
        methods: {
          ...state.methods,
          loadStatus:
            state.methods.allMethods.length > 0 ? 'ready' : 'error',
          loadError: mapped.message,
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function fetchAndApplyLedgerFirstPage(params: {
    statusFilter: PaymentStatus | 'all';
    isRefresh: boolean;
    targetLimit?: number;
  }): Promise<PaymentActionResult<PropertyPaymentLedgerState>> {
    const pre = checkReadPreconditions('load');
    if (!pre.ok) {
      return pre.result;
    }

    nextLedgerLoadToken += 1;
    const loadToken = nextLedgerLoadToken;
    const limitToLoad = Math.max(pageSize, params.targetLimit ?? pageSize);

    emit({
      ...state,
      ledger: {
        ...state.ledger,
        propertyId: pre.propertyId,
        statusFilter: params.statusFilter,
        loadStatus:
          params.isRefresh &&
          state.ledger.propertyId === pre.propertyId &&
          state.ledger.loadStatus === 'ready'
            ? 'ready'
            : 'loading',
        isRefreshing: params.isRefresh,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        items:
          params.isRefresh ||
          (state.ledger.propertyId === pre.propertyId &&
            state.ledger.statusFilter === params.statusFilter)
            ? state.ledger.items
            : [],
      },
    });

    try {
      const methodsByCode = await ensureMethodsMap(
        pre.client,
        pre.epoch,
        pre.propertyId,
        pre.userId
      );

      const [pageData, summary] = await Promise.all([
        fetchPropertyPaymentLedgerPage(pre.client, pre.propertyId, {
          limit: limitToLoad,
          offset: 0,
          statusFilter: params.statusFilter,
          methodsByCode,
        }),
        fetchPropertyPaymentSummaryTotals(pre.client, pre.propertyId),
      ]);

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextLedgerLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const nextLedger: PropertyPaymentLedgerState = {
        propertyId: pre.propertyId,
        loadStatus: 'ready',
        isRefreshing: false,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        statusFilter: params.statusFilter,
        items: pageData.items,
        hasMore: pageData.hasMore,
        nextOffset: pageData.nextOffset,
        summary,
      };

      emit({
        ...state,
        ledger: nextLedger,
      });

      return { ok: true, data: nextLedger };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextLedgerLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, 'load');
      emit({
        ...state,
        ledger: {
          ...state.ledger,
          propertyId: pre.propertyId,
          statusFilter: params.statusFilter,
          loadStatus:
            params.isRefresh && state.ledger.loadStatus === 'ready'
              ? 'ready'
              : 'error',
          isRefreshing: false,
          isLoadingMore: false,
          loadError: mapped.message,
          loadErrorSource: params.isRefresh ? 'refresh' : 'load',
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function loadPropertyLedger(
    ledgerOptions?: { statusFilter?: PaymentStatus | 'all' }
  ): Promise<PaymentActionResult<PropertyPaymentLedgerState>> {
    const filter = ledgerOptions?.statusFilter ?? state.ledger.statusFilter;
    return fetchAndApplyLedgerFirstPage({
      statusFilter: filter,
      isRefresh: false,
    });
  }

  async function refreshPropertyLedger(): Promise<
    PaymentActionResult<PropertyPaymentLedgerState>
  > {
    const loadedCount = Math.max(pageSize, state.ledger.items.length);
    return fetchAndApplyLedgerFirstPage({
      statusFilter: state.ledger.statusFilter,
      isRefresh: true,
      targetLimit: Math.min(loadedCount, 100),
    });
  }

  async function loadMorePropertyLedger(): Promise<
    PaymentActionResult<PropertyPaymentLedgerState>
  > {
    if (
      state.ledger.loadStatus !== 'ready' ||
      !state.ledger.hasMore ||
      state.ledger.isLoadingMore
    ) {
      return { ok: true, data: state.ledger };
    }

    const pre = checkReadPreconditions('load');
    if (!pre.ok) {
      return pre.result;
    }

    const currentToken = nextLedgerLoadToken;
    const statusFilter = state.ledger.statusFilter;
    const offset = state.ledger.nextOffset;

    emit({
      ...state,
      ledger: {
        ...state.ledger,
        isLoadingMore: true,
        loadError: null,
        loadErrorSource: null,
      },
    });

    try {
      const methodsByCode = await ensureMethodsMap(
        pre.client,
        pre.epoch,
        pre.propertyId,
        pre.userId
      );
      const pageData = await fetchPropertyPaymentLedgerPage(
        pre.client,
        pre.propertyId,
        {
          limit: pageSize,
          offset,
          statusFilter,
          methodsByCode,
        }
      );

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        currentToken !== nextLedgerLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const existingIds = new Set(state.ledger.items.map((item) => item.payment.id));
      const appended = [
        ...state.ledger.items,
        ...pageData.items.filter((item) => !existingIds.has(item.payment.id)),
      ];

      const nextLedger: PropertyPaymentLedgerState = {
        ...state.ledger,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        items: appended,
        hasMore: pageData.hasMore,
        nextOffset: pageData.nextOffset,
      };

      emit({
        ...state,
        ledger: nextLedger,
      });

      return { ok: true, data: nextLedger };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        currentToken !== nextLedgerLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, 'load');
      emit({
        ...state,
        ledger: {
          ...state.ledger,
          isLoadingMore: false,
          loadError: mapped.message,
          loadErrorSource: 'load_more',
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function fetchAndApplyStayPayments(
    tenantId: string,
    stayId: string | null | undefined,
    isRefresh: boolean
  ): Promise<PaymentActionResult<StayPaymentsState>> {
    if (!isValidUuid(tenantId)) {
      return {
        ok: false,
        error: 'Resident identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }
    if (stayId !== undefined && stayId !== null && !isValidUuid(stayId)) {
      return {
        ok: false,
        error: 'Stay identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkReadPreconditions('load');
    if (!pre.ok) {
      return pre.result;
    }

    const trimmedTenantId = tenantId.trim();
    const trimmedStayId = stayId ? stayId.trim() : null;
    nextStayLoadToken += 1;
    const loadToken = nextStayLoadToken;

    const sameSelection =
      state.stayPayments.tenantId === trimmedTenantId &&
      (trimmedStayId === null || state.stayPayments.stayId === trimmedStayId);

    emit({
      ...state,
      stayPayments: {
        ...state.stayPayments,
        tenantId: trimmedTenantId,
        stayId: trimmedStayId ?? state.stayPayments.stayId,
        loadStatus:
          isRefresh &&
          sameSelection &&
          state.stayPayments.loadStatus === 'ready'
            ? 'ready'
            : 'loading',
        isRefreshing: isRefresh,
        loadError: null,
        items: sameSelection ? state.stayPayments.items : [],
        billingPeriods: sameSelection ? state.stayPayments.billingPeriods : [],
        allocations: sameSelection ? state.stayPayments.allocations : [],
        financialSummary: sameSelection
          ? state.stayPayments.financialSummary
          : null,
      },
    });

    try {
      const methodsByCode = await ensureMethodsMap(
        pre.client,
        pre.epoch,
        pre.propertyId,
        pre.userId
      );

      const bundle = await fetchStayPaymentsBundle(
        pre.client,
        pre.propertyId,
        trimmedTenantId,
        {
          stayId: trimmedStayId,
          methodsByCode,
        }
      );

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextStayLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property or resident context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const nextStayState: StayPaymentsState = {
        tenantId: trimmedTenantId,
        stayId: bundle.selectedStayId,
        loadStatus: 'ready',
        isRefreshing: false,
        loadError: null,
        stays: bundle.stays,
        items: bundle.items,
        billingPeriods: bundle.billingPeriods,
        allocations: bundle.allocations,
        financialSummary: bundle.financialSummary,
      };

      emit({
        ...state,
        stayPayments: nextStayState,
      });

      return { ok: true, data: nextStayState };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextStayLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property or resident context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, 'load');
      emit({
        ...state,
        stayPayments: {
          ...state.stayPayments,
          tenantId: trimmedTenantId,
          loadStatus:
            isRefresh && state.stayPayments.loadStatus === 'ready'
              ? 'ready'
              : 'error',
          isRefreshing: false,
          loadError: mapped.message,
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function loadStayPayments(tenantId: string, stayId?: string | null) {
    return fetchAndApplyStayPayments(tenantId, stayId, false);
  }

  async function refreshStayPayments(fallback?: {
    tenantId: string;
    stayId?: string | null;
  }) {
    const hasMatchingActiveTenant =
      Boolean(state.stayPayments.tenantId) &&
      (!fallback?.tenantId || state.stayPayments.tenantId === fallback.tenantId);

    const tenantId = hasMatchingActiveTenant
      ? state.stayPayments.tenantId
      : fallback?.tenantId ?? state.stayPayments.tenantId;

    if (!tenantId) {
      return {
        ok: false as const,
        error: 'No resident is currently selected.',
        category: 'validation' as const,
        outcome: 'failed' as const,
      };
    }

    const stayId = hasMatchingActiveTenant
      ? state.stayPayments.stayId ?? fallback?.stayId ?? null
      : fallback?.stayId ?? null;

    return fetchAndApplyStayPayments(tenantId, stayId, true);
  }

  function clearStayPayments(): void {
    if (disposed) {
      return;
    }
    nextStayLoadToken += 1;
    emit({
      ...state,
      stayPayments: { ...INITIAL_STAY_PAYMENTS_STATE },
    });
  }

  async function fetchAndApplyPaymentDetail(
    paymentId: string,
    isRefresh: boolean
  ): Promise<PaymentActionResult<PaymentDetailBundle | null>> {
    if (!isValidUuid(paymentId)) {
      return {
        ok: false,
        error: 'Payment identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkReadPreconditions('load');
    if (!pre.ok) {
      return pre.result;
    }

    const trimmedId = paymentId.trim();
    nextDetailLoadToken += 1;
    const loadToken = nextDetailLoadToken;

    const samePayment = state.detail.paymentId === trimmedId;
    emit({
      ...state,
      detail: {
        ...state.detail,
        paymentId: trimmedId,
        loadStatus:
          isRefresh && samePayment && state.detail.loadStatus === 'ready'
            ? 'ready'
            : 'loading',
        isRefreshing: isRefresh,
        loadError: null,
        bundle: samePayment ? state.detail.bundle : null,
      },
    });

    try {
      const methodsByCode = await ensureMethodsMap(
        pre.client,
        pre.epoch,
        pre.propertyId,
        pre.userId
      );

      const bundle = await fetchPaymentDetailBundle(
        pre.client,
        pre.propertyId,
        trimmedId,
        {
          canViewAuditLogs: pre.role === 'owner',
          methodsByCode,
        }
      );

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextDetailLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (!bundle) {
        emit({
          ...state,
          detail: {
            paymentId: trimmedId,
            loadStatus: 'error',
            isRefreshing: false,
            loadError: 'The requested payment record could not be found.',
            bundle: null,
          },
        });
        return {
          ok: false,
          error: 'The requested payment record could not be found.',
          category: 'not_found',
          outcome: 'failed',
        };
      }

      emit({
        ...state,
        detail: {
          paymentId: trimmedId,
          loadStatus: 'ready',
          isRefreshing: false,
          loadError: null,
          bundle,
        },
      });

      return { ok: true, data: bundle };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextDetailLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, 'load');
      emit({
        ...state,
        detail: {
          ...state.detail,
          paymentId: trimmedId,
          loadStatus:
            isRefresh && state.detail.bundle !== null ? 'ready' : 'error',
          isRefreshing: false,
          loadError: mapped.message,
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function loadPaymentDetail(paymentId: string) {
    return fetchAndApplyPaymentDetail(paymentId, false);
  }

  async function refreshPaymentDetail() {
    const id = state.detail.paymentId;
    if (!id) {
      return {
        ok: false as const,
        error: 'No payment is currently selected.',
        category: 'validation' as const,
        outcome: 'failed' as const,
      };
    }
    return fetchAndApplyPaymentDetail(id, true);
  }

  function clearPaymentDetail(): void {
    if (disposed) {
      return;
    }
    nextDetailLoadToken += 1;
    emit({
      ...state,
      detail: { ...INITIAL_DETAIL_STATE },
    });
  }

  async function refreshLoadedViewsSafe(
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<void> {
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }

    const jobs: Promise<unknown>[] = [];
    if (
      state.ledger.propertyId === propertyId &&
      state.ledger.loadStatus !== 'idle'
    ) {
      const targetLimit = Math.min(
        Math.max(pageSize, state.ledger.items.length),
        100
      );
      jobs.push(
        fetchAndApplyLedgerFirstPage({
          statusFilter: state.ledger.statusFilter,
          isRefresh: true,
          targetLimit,
        })
      );
    }
    if (state.stayPayments.tenantId) {
      jobs.push(
        fetchAndApplyStayPayments(
          state.stayPayments.tenantId,
          state.stayPayments.stayId,
          true
        )
      );
    }
    if (state.detail.paymentId) {
      jobs.push(fetchAndApplyPaymentDetail(state.detail.paymentId, true));
    }

    if (jobs.length > 0) {
      await Promise.all(jobs);
    }

    await notifyPaymentsChangedSafe(epoch, propertyId, userId);
  }

  async function runPaymentMutation<T>(params: {
    mutationKey: string;
    operation:
      | 'record_payment'
      | 'allocate_payment'
      | 'reverse_allocation'
      | 'reverse_payment'
      | 'replace_payment';
    preClient?: PaymentDbClientLike;
    execute: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
      client: PaymentDbClientLike;
    }) => Promise<PaymentActionResult<T>>;
    reconcileOnAmbiguousNetwork?: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
      client: PaymentDbClientLike;
    }) => Promise<PaymentActionResult<T>>;
  }): Promise<PaymentActionResult<T>> {
    const pre = checkOwnerMutationPreconditions(params.operation);
    if (!pre.ok) {
      return pre.result;
    }

    nextMutationToken += 1;
    const ownedMutationToken = nextMutationToken;
    activeMutationToken = ownedMutationToken;

    emit({
      ...state,
      mutation: {
        ...state.mutation,
        propertyId: pre.propertyId,
        isMutating: true,
        isReconciling: false,
        activeMutationKey: params.mutationKey,
        actionError: null,
        lastOutcome: null,
      },
    });

    const ctx = {
      propertyId: pre.propertyId,
      userId: pre.userId,
      epoch: pre.epoch,
      client: params.preClient ?? pre.client,
    };

    try {
      const outcome = await params.execute(ctx);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving payment changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (!outcome.ok) {
        if (outcome.outcome === 'partial') {
          await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
          if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
            return {
              ok: false,
              error: 'Active property changed while refreshing payments.',
              category: 'unknown',
              outcome: 'failed',
            };
          }
        }

        emit({
          ...state,
          mutation: {
            ...state.mutation,
            isMutating: false,
            isReconciling: false,
            activeMutationKey: null,
            actionError: outcome.error,
            lastOutcome: outcome.outcome,
            unresolvedAmbiguousPayment: getUnresolvedAmbiguousSnapshot(),
          },
        });
        return outcome;
      }

      await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while refreshing payments.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      emit({
        ...state,
        mutation: {
          ...state.mutation,
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: null,
          lastOutcome: outcome.reconciled ? 'reconciled' : 'confirmed',
          unresolvedAmbiguousPayment: getUnresolvedAmbiguousSnapshot(),
        },
      });
      return outcome;
    } catch (error) {
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving payment changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, params.operation);

      if (mapped.isAmbiguousNetwork && params.reconcileOnAmbiguousNetwork) {
        emit({
          ...state,
          mutation: {
            ...state.mutation,
            isMutating: true,
            isReconciling: true,
            activeMutationKey: params.mutationKey,
          },
        });

        const reconciled = await params.reconcileOnAmbiguousNetwork(ctx);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while verifying payment state.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while verifying payment state.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        const outcomeStatus: PaymentMutationOutcome = reconciled.ok
          ? 'reconciled'
          : reconciled.outcome;

        emit({
          ...state,
          mutation: {
            ...state.mutation,
            isMutating: false,
            isReconciling: false,
            activeMutationKey: null,
            actionError: reconciled.ok ? null : reconciled.error,
            lastOutcome: outcomeStatus,
            unresolvedAmbiguousPayment: getUnresolvedAmbiguousSnapshot(),
          },
        });
        return reconciled;
      }

      if (
        mapped.category === 'stale_record' ||
        mapped.category === 'immutable' ||
        mapped.category === 'over_allocation' ||
        mapped.category === 'active_allocations_exist' ||
        mapped.category === 'already_superseded' ||
        mapped.category === 'idempotency_conflict' ||
        mapped.category === 'concurrency' ||
        mapped.category === 'conflict'
      ) {
        await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while refreshing payments.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
      }

      emit({
        ...state,
        mutation: {
          ...state.mutation,
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: mapped.message,
          lastOutcome: mapped.isAmbiguousNetwork ? 'ambiguous' : 'failed',
          unresolvedAmbiguousPayment: getUnresolvedAmbiguousSnapshot(),
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: mapped.isAmbiguousNetwork ? 'ambiguous' : 'failed',
      };
    } finally {
      if (activeMutationToken === ownedMutationToken) {
        activeMutationToken = null;
      }
    }
  }

  async function recordRentPayment(
    input: RecordRentPaymentInput,
    recordOptions?: RecordRentPaymentOptions
  ): Promise<PaymentActionResult<RecordPaymentMutationResult>> {
    const pre = checkOwnerMutationPreconditions('record_payment');
    if (!pre.ok) {
      return pre.result;
    }

    if (!isValidUuid(input.stayId)) {
      return {
        ok: false,
        error: 'A valid resident stay is required.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const trimmedStayId = input.stayId.trim();
    const hasAllocations = Boolean(
      input.allocations && input.allocations.length > 0
    );

    let methodsByCode: Map<string, PaymentMethodRecord>;
    let stayRow = null;
    let periodsById: Map<string, PersistedPaymentBillingPeriod> | undefined;
    let existingPeriodAllocs: PersistedPaymentAllocation[] | undefined;

    try {
      const [loadedMethodsMap, stayRes, stayPeriodsRes, stayAllocsRes] =
        await Promise.all([
          ensureMethodsMap(pre.client, pre.epoch, pre.propertyId, pre.userId),
          pre.client.getStayById(pre.propertyId, trimmedStayId),
          hasAllocations
            ? pre.client.listBillingPeriodsForStay(pre.propertyId, trimmedStayId)
            : Promise.resolve({ data: null, error: null }),
          hasAllocations
            ? pre.client.listAllocationsForStay(pre.propertyId, trimmedStayId)
            : Promise.resolve({ data: null, error: null }),
        ]);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while preparing payment.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (stayRes.error) {
        throw stayRes.error;
      }
      if (stayPeriodsRes.error) {
        throw stayPeriodsRes.error;
      }
      if (stayAllocsRes.error) {
        throw stayAllocsRes.error;
      }

      methodsByCode = loadedMethodsMap;
      stayRow =
        stayRes.data && stayRes.data.property_id === pre.propertyId
          ? stayRes.data
          : null;

      if (hasAllocations) {
        periodsById = new Map<string, PersistedPaymentBillingPeriod>();
        for (const row of stayPeriodsRes.data ?? []) {
          if (row.property_id === pre.propertyId) {
            periodsById.set(row.id, mapPaymentBillingPeriodRecord(row));
          }
        }
        existingPeriodAllocs = (stayAllocsRes.data ?? [])
          .filter((a) => a.property_id === pre.propertyId)
          .map(mapPaymentAllocationRecord);
      }
    } catch (error) {
      const mapped = classifyAndMapFinancialError(error, 'record_payment');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const todayIst = (options.getTodayIst ?? getTodayIndianIsoDate)();
    const validation = validateRecordRentPaymentInput(input, {
      propertyId: pre.propertyId,
      stay: stayRow,
      methodsByCode,
      periodsById,
      existingPeriodAllocations: existingPeriodAllocs,
      todayIst,
    });

    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;
    const signature = createCanonicalPaymentPayloadSignature({
      stayId: validated.stayId,
      paymentDate: validated.paymentDate,
      amountPaise: validated.amountPaise,
      paymentMethodCode: validated.paymentMethodCode,
      reference: validated.reference,
      notes: validated.notes,
      allocations: validated.allocations,
    });

    if (
      recordOptions?.blockEditedPayloadWhenAmbiguous &&
      pendingRecordIdempotency &&
      pendingRecordIdempotency.isAmbiguousUnresolved &&
      pendingRecordIdempotency.propertyId === pre.propertyId &&
      pendingRecordIdempotency.signature !== signature
    ) {
      const msg =
        'A previous payment submission still has an unconfirmed status. Verify its status, retry the original details, or discard the pending lock before submitting edited details.';
      emit({
        ...state,
        mutation: {
          ...state.mutation,
          actionError: msg,
          unresolvedAmbiguousPayment: getUnresolvedAmbiguousSnapshot(),
        },
      });
      return {
        ok: false,
        error: msg,
        category: 'idempotency_conflict',
        outcome: 'failed',
      };
    }

    const isRetryingUnresolvedAmbiguousSamePayload = Boolean(
      pendingRecordIdempotency &&
        pendingRecordIdempotency.isAmbiguousUnresolved &&
        pendingRecordIdempotency.propertyId === pre.propertyId &&
        pendingRecordIdempotency.signature === signature
    );

    if (
      !pendingRecordIdempotency ||
      pendingRecordIdempotency.propertyId !== pre.propertyId ||
      pendingRecordIdempotency.signature !== signature
    ) {
      pendingRecordIdempotency = {
        propertyId: pre.propertyId,
        stayId: validated.stayId,
        signature,
        key: (options.generateIdempotencyKey ?? generatePaymentIdempotencyKey)(),
        isAmbiguousUnresolved: false,
        payload: {
          stayId: validated.stayId,
          paymentDate: validated.paymentDate,
          amountPaise: validated.amountPaise,
          paymentMethodCode: validated.paymentMethodCode,
          reference: validated.reference,
          notes: validated.notes,
          allocations: validated.allocations,
        },
      };
    }

    const activeIdempotencyKey = pendingRecordIdempotency.key;

    return runPaymentMutation<RecordPaymentMutationResult>({
      mutationKey: `record-payment:${validated.stayId}`,
      operation: 'record_payment',
      preClient: pre.client,
      execute: async ({ propertyId, client }) => {
        if (isRetryingUnresolvedAmbiguousSamePayload) {
          const preCheck = await reconcileRecordedPaymentByIdempotencyKey(
            client,
            propertyId,
            {
              idempotencyKey: activeIdempotencyKey,
              stayId: validated.stayId,
              paymentDate: validated.paymentDate,
              amountPaise: validated.amountPaise,
              paymentMethodCode: validated.paymentMethodCode,
              reference: validated.reference,
              notes: validated.notes,
              allocations: validated.allocations,
            }
          );
          if (preCheck.status === 'matched') {
            pendingRecordIdempotency = null;
            const detail = await fetchPaymentDetailBundle(
              client,
              propertyId,
              preCheck.paymentId,
              {
                canViewAuditLogs: activeRole === 'owner',
                methodsByCode,
              }
            );
            return {
              ok: true,
              data: {
                paymentId: preCheck.paymentId,
                detail,
              },
              reconciled: true,
            };
          }
          if (preCheck.status === 'payload_mismatch') {
            pendingRecordIdempotency = null;
            return {
              ok: false,
              error:
                'This submission key already matched a different saved payment. Refreshing records — review before submitting again.',
              category: 'idempotency_conflict',
              outcome: 'failed',
            };
          }
        }

        const rpcRes = await client.recordRentPayment({
          stayId: validated.stayId,
          paymentDate: validated.paymentDate,
          amountPaise: validated.amountPaise,
          paymentMethodCode: validated.paymentMethodCode,
          reference: validated.reference,
          notes: validated.notes,
          allocations: validated.allocations,
          idempotencyKey: activeIdempotencyKey,
        });

        if (rpcRes.error) {
          const mapped = classifyAndMapFinancialError(
            rpcRes.error,
            'record_payment'
          );
          if (!mapped.isAmbiguousNetwork) {
            // Rotate idempotency key if server rejected payload or key collided.
            pendingRecordIdempotency = null;
          }
          throw rpcRes.error;
        }

        if (!rpcRes.data || !isValidUuid(rpcRes.data)) {
          return {
            ok: false,
            error:
              'Payment recording did not return a valid payment identifier.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        pendingRecordIdempotency = null;
        const paymentId = rpcRes.data.trim();
        const detail = await fetchPaymentDetailBundle(
          client,
          propertyId,
          paymentId,
          {
            canViewAuditLogs: activeRole === 'owner',
            methodsByCode,
          }
        );

        return {
          ok: true,
          data: {
            paymentId,
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const check = await reconcileRecordedPaymentByIdempotencyKey(
            client,
            propertyId,
            {
              idempotencyKey: activeIdempotencyKey,
              stayId: validated.stayId,
              paymentDate: validated.paymentDate,
              amountPaise: validated.amountPaise,
              paymentMethodCode: validated.paymentMethodCode,
              reference: validated.reference,
              notes: validated.notes,
              allocations: validated.allocations,
            }
          );

          if (check.status === 'matched') {
            pendingRecordIdempotency = null;
            const detail = await fetchPaymentDetailBundle(
              client,
              propertyId,
              check.paymentId,
              {
                canViewAuditLogs: activeRole === 'owner',
                methodsByCode,
              }
            );
            return {
              ok: true,
              data: {
                paymentId: check.paymentId,
                detail,
              },
              reconciled: true,
            };
          }

          if (check.status === 'payload_mismatch') {
            pendingRecordIdempotency = null;
            return {
              ok: false,
              error:
                'This submission key already matched a different saved payment. Refreshing records — review before submitting again.',
              category: 'idempotency_conflict',
              outcome: 'failed',
            };
          }

          if (
            pendingRecordIdempotency &&
            pendingRecordIdempotency.key === activeIdempotencyKey
          ) {
            pendingRecordIdempotency = {
              ...pendingRecordIdempotency,
              isAmbiguousUnresolved: true,
            };
          }

          return {
            ok: false,
            error:
              'Connection was interrupted before confirmation was received. Refreshing records — verify status or retry with the same details before editing.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          if (
            pendingRecordIdempotency &&
            pendingRecordIdempotency.key === activeIdempotencyKey
          ) {
            pendingRecordIdempotency = {
              ...pendingRecordIdempotency,
              isAmbiguousUnresolved: true,
            };
          }

          return {
            ok: false,
            error:
              'Connection was interrupted and the payment status could not be confirmed. Verify status or refresh payment records before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function verifyPendingRentPayment(): Promise<
    PaymentActionResult<RecordPaymentMutationResult>
  > {
    const pre = checkOwnerMutationPreconditions('record_payment');
    if (!pre.ok) {
      return pre.result;
    }

    const pending = pendingRecordIdempotency;
    if (
      !pending ||
      !pending.isAmbiguousUnresolved ||
      pending.propertyId !== pre.propertyId
    ) {
      return {
        ok: false,
        error: 'No unconfirmed payment submission is pending verification.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    return runPaymentMutation<RecordPaymentMutationResult>({
      mutationKey: `verify-payment:${pending.stayId}`,
      operation: 'record_payment',
      preClient: pre.client,
      execute: async ({ propertyId, client }) => {
        const methodsByCode = await ensureMethodsMap(
          client,
          pre.epoch,
          propertyId,
          pre.userId
        );

        const check = await reconcileRecordedPaymentByIdempotencyKey(
          client,
          propertyId,
          {
            idempotencyKey: pending.key,
            ...pending.payload,
          }
        );

        if (check.status === 'matched') {
          pendingRecordIdempotency = null;
          const detail = await fetchPaymentDetailBundle(
            client,
            propertyId,
            check.paymentId,
            {
              canViewAuditLogs: activeRole === 'owner',
              methodsByCode,
            }
          );
          return {
            ok: true,
            data: {
              paymentId: check.paymentId,
              detail,
            },
            reconciled: true,
          };
        }

        if (check.status === 'payload_mismatch') {
          pendingRecordIdempotency = null;
          return {
            ok: false,
            error:
              'This submission key already matched a different saved payment. Refreshing records — review before submitting again.',
            category: 'idempotency_conflict',
            outcome: 'failed',
          };
        }

        await refreshLoadedViewsSafe(pre.epoch, propertyId, pre.userId);
        return {
          ok: false,
          error:
            'Checked server ledger: no matching payment was found yet. You may safely retry the same details or discard the lock to enter a new payment.',
          category: 'network',
          outcome: 'ambiguous',
        };
      },
    });
  }

  function clearPendingAmbiguousPayment(): void {
    if (disposed) {
      return;
    }
    pendingRecordIdempotency = null;
    emit({
      ...state,
      mutation: {
        ...state.mutation,
        actionError: null,
        lastOutcome:
          state.mutation.lastOutcome === 'ambiguous'
            ? null
            : state.mutation.lastOutcome,
        unresolvedAmbiguousPayment: null,
      },
    });
  }

  async function allocatePaymentToPeriod(
    input: AllocatePaymentToPeriodInput
  ): Promise<PaymentActionResult<AllocatePaymentMutationResult>> {
    const pre = checkOwnerMutationPreconditions('allocate_payment');
    if (!pre.ok) {
      return pre.result;
    }

    if (!isValidUuid(input.paymentId) || !isValidUuid(input.billingPeriodId)) {
      return {
        ok: false,
        error: 'Valid payment and billing period identifiers are required.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const trimmedPaymentId = input.paymentId.trim();
    const trimmedPeriodId = input.billingPeriodId.trim();

    let methodsByCode: Map<string, PaymentMethodRecord>;
    let paymentRecord = null;
    let periodRecord: PersistedPaymentBillingPeriod | null = null;
    let stayAllocations: PersistedPaymentAllocation[] = [];

    try {
      const [loadedMethods, payRes, periodsRes] = await Promise.all([
        ensureMethodsMap(pre.client, pre.epoch, pre.propertyId, pre.userId),
        pre.client.getPaymentById(pre.propertyId, trimmedPaymentId),
        pre.client.listBillingPeriodsForIds(pre.propertyId, [trimmedPeriodId]),
      ]);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while preparing allocation.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (payRes.error) throw payRes.error;
      if (periodsRes.error) throw periodsRes.error;

      methodsByCode = loadedMethods;
      if (payRes.data && payRes.data.property_id === pre.propertyId) {
        paymentRecord = mapPaymentRecord(payRes.data);
        const allocsRes = await pre.client.listAllocationsForStay(
          pre.propertyId,
          paymentRecord.stayId
        );
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while preparing allocation.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
        if (allocsRes.error) throw allocsRes.error;
        stayAllocations = (allocsRes.data ?? [])
          .filter((a) => a.property_id === pre.propertyId)
          .map(mapPaymentAllocationRecord);
      }

      const rawPeriod = (periodsRes.data ?? []).find(
        (p) => p.property_id === pre.propertyId && p.id === trimmedPeriodId
      );
      if (rawPeriod) {
        periodRecord = mapPaymentBillingPeriodRecord(rawPeriod);
      }
    } catch (error) {
      const mapped = classifyAndMapFinancialError(error, 'allocate_payment');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateAllocatePaymentInput(input, {
      propertyId: pre.propertyId,
      payment: paymentRecord,
      period: periodRecord,
      existingAllocations: stayAllocations,
    });

    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runPaymentMutation<AllocatePaymentMutationResult>({
      mutationKey: `allocate:${validated.paymentId}:${validated.billingPeriodId}`,
      operation: 'allocate_payment',
      preClient: pre.client,
      execute: async ({ propertyId, client }) => {
        const rpcRes = await client.allocatePaymentToPeriod({
          paymentId: validated.paymentId,
          billingPeriodId: validated.billingPeriodId,
          amountPaise: validated.amountPaise,
        });

        if (rpcRes.error) {
          throw rpcRes.error;
        }

        if (!rpcRes.data || !isValidUuid(rpcRes.data)) {
          return {
            ok: false,
            error:
              'Payment allocation did not return a valid allocation identifier.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        const detail = await fetchPaymentDetailBundle(
          client,
          propertyId,
          validated.paymentId,
          {
            canViewAuditLogs: activeRole === 'owner',
            methodsByCode,
          }
        );

        return {
          ok: true,
          data: {
            allocationId: rpcRes.data.trim(),
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const check = await reconcileActivePairAllocation(
            client,
            propertyId,
            {
              paymentId: validated.paymentId,
              billingPeriodId: validated.billingPeriodId,
              amountPaise: validated.amountPaise,
            }
          );

          if (check.status === 'matched') {
            const detail = await fetchPaymentDetailBundle(
              client,
              propertyId,
              validated.paymentId,
              {
                canViewAuditLogs: activeRole === 'owner',
                methodsByCode,
              }
            );
            return {
              ok: true,
              data: {
                allocationId: check.allocationId,
                detail,
              },
              reconciled: true,
            };
          }

          if (check.status === 'amount_mismatch') {
            return {
              ok: false,
              error:
                'An active allocation with a different amount already exists for this payment and billing period. Review the updated records.',
              category: 'conflict',
              outcome: 'failed',
            };
          }

          return {
            ok: false,
            error:
              'Connection dropped while allocating payment. Financial records have been refreshed — verify before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection dropped and allocation could not be confirmed. Refresh financial records before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function reversePaymentAllocation(
    input: ReversePaymentAllocationInput
  ): Promise<PaymentActionResult<ReverseAllocationMutationResult>> {
    const pre = checkOwnerMutationPreconditions('reverse_allocation');
    if (!pre.ok) {
      return pre.result;
    }

    if (!isValidUuid(input.allocationId)) {
      return {
        ok: false,
        error: 'Allocation identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const trimmedAllocId = input.allocationId.trim();
    let methodsByCode: Map<string, PaymentMethodRecord>;
    let allocRecord: PersistedPaymentAllocation | null = null;

    try {
      const [loadedMethods, allocRes] = await Promise.all([
        ensureMethodsMap(pre.client, pre.epoch, pre.propertyId, pre.userId),
        pre.client.getAllocationById(pre.propertyId, trimmedAllocId),
      ]);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while preparing allocation reversal.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (allocRes.error) throw allocRes.error;
      methodsByCode = loadedMethods;
      if (allocRes.data && allocRes.data.property_id === pre.propertyId) {
        allocRecord = mapPaymentAllocationRecord(allocRes.data);
      }
    } catch (error) {
      const mapped = classifyAndMapFinancialError(
        error,
        'reverse_allocation'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateReverseAllocationInput(
      input,
      allocRecord,
      pre.propertyId
    );
    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;
    const parentPaymentId = allocRecord?.paymentId ?? null;

    return runPaymentMutation<ReverseAllocationMutationResult>({
      mutationKey: `reverse-allocation:${validated.allocationId}`,
      operation: 'reverse_allocation',
      preClient: pre.client,
      execute: async ({ propertyId, client }) => {
        const rpcRes = await client.reversePaymentAllocation({
          allocationId: validated.allocationId,
          reversalReason: validated.reversalReason,
        });

        if (rpcRes.error) {
          throw rpcRes.error;
        }

        const detail = parentPaymentId
          ? await fetchPaymentDetailBundle(
              client,
              propertyId,
              parentPaymentId,
              {
                canViewAuditLogs: activeRole === 'owner',
                methodsByCode,
              }
            )
          : null;

        return {
          ok: true,
          data: {
            allocationId: validated.allocationId,
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const check = await reconcileAllocationReversal(
            client,
            propertyId,
            validated.allocationId
          );

          if (check.status === 'reversed') {
            const detail = parentPaymentId
              ? await fetchPaymentDetailBundle(
                  client,
                  propertyId,
                  parentPaymentId,
                  {
                    canViewAuditLogs: activeRole === 'owner',
                    methodsByCode,
                  }
                )
              : null;
            return {
              ok: true,
              data: {
                allocationId: validated.allocationId,
                detail,
              },
              reconciled: true,
            };
          }

          return {
            ok: false,
            error:
              'Connection dropped while reversing the allocation. Financial records have been refreshed — check before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection dropped and allocation reversal could not be confirmed. Refresh financial records before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function reverseRentPayment(
    input: ReverseRentPaymentInput
  ): Promise<PaymentActionResult<ReversePaymentMutationResult>> {
    const pre = checkOwnerMutationPreconditions('reverse_payment');
    if (!pre.ok) {
      return pre.result;
    }

    if (!isValidUuid(input.paymentId)) {
      return {
        ok: false,
        error: 'Payment identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const trimmedPaymentId = input.paymentId.trim();
    let methodsByCode: Map<string, PaymentMethodRecord>;
    let paymentRecord = null;
    let paymentAllocs: PersistedPaymentAllocation[] = [];

    try {
      const [loadedMethods, payRes, allocsRes] = await Promise.all([
        ensureMethodsMap(pre.client, pre.epoch, pre.propertyId, pre.userId),
        pre.client.getPaymentById(pre.propertyId, trimmedPaymentId),
        pre.client.listAllocationsForPaymentIds(pre.propertyId, [
          trimmedPaymentId,
        ]),
      ]);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while preparing payment reversal.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (payRes.error) throw payRes.error;
      if (allocsRes.error) throw allocsRes.error;

      methodsByCode = loadedMethods;
      if (payRes.data && payRes.data.property_id === pre.propertyId) {
        paymentRecord = mapPaymentRecord(payRes.data);
      }
      paymentAllocs = (allocsRes.data ?? [])
        .filter(
          (a) =>
            a.property_id === pre.propertyId &&
            a.payment_id === trimmedPaymentId
        )
        .map(mapPaymentAllocationRecord);
    } catch (error) {
      const mapped = classifyAndMapFinancialError(error, 'reverse_payment');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateReversePaymentInput(input, {
      propertyId: pre.propertyId,
      payment: paymentRecord,
      allocations: paymentAllocs,
    });

    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;
    let reversedAllocCount = 0;

    return runPaymentMutation<ReversePaymentMutationResult>({
      mutationKey: `reverse-payment:${validated.paymentId}`,
      operation: 'reverse_payment',
      preClient: pre.client,
      execute: async ({ propertyId, userId, epoch, client }) => {
        for (const allocId of validated.activeAllocationIds) {
          try {
            const allocRevRes = await client.reversePaymentAllocation({
              allocationId: allocId,
              reversalReason: validated.reversalReason,
            });
            if (!isContextCurrent(epoch, propertyId, userId)) {
              return {
                ok: false,
                error:
                  'Active property changed while reversing active allocations.',
                category: 'unknown',
                outcome: 'failed',
              };
            }
            if (allocRevRes.error) {
              throw allocRevRes.error;
            }
            reversedAllocCount += 1;
          } catch (allocErr) {
            const mappedAllocErr = classifyAndMapFinancialError(
              allocErr,
              'reverse_allocation'
            );

            if (mappedAllocErr.isAmbiguousNetwork) {
              try {
                const checkAlloc = await reconcileAllocationReversal(
                  client,
                  propertyId,
                  allocId
                );
                if (checkAlloc.status === 'reversed') {
                  reversedAllocCount += 1;
                  continue;
                }
              } catch {
                // Fall through to reporting partial/ambiguous outcome cleanly.
              }
            }

            if (reversedAllocCount > 0) {
              return {
                ok: false,
                error: `Reversed ${reversedAllocCount} of ${validated.activeAllocationIds.length} active allocations, then stopped before reversing the payment itself: ${mappedAllocErr.message}`,
                category: mappedAllocErr.category,
                outcome: 'partial',
              };
            }

            return {
              ok: false,
              error: mappedAllocErr.message,
              category: mappedAllocErr.category,
              outcome: mappedAllocErr.isAmbiguousNetwork
                ? 'ambiguous'
                : 'failed',
            };
          }
        }

        const payRevRes = await client.reverseRentPayment({
          paymentId: validated.paymentId,
          reversalReason: validated.reversalReason,
        });

        if (payRevRes.error) {
          throw payRevRes.error;
        }

        const detail = await fetchPaymentDetailBundle(
          client,
          propertyId,
          validated.paymentId,
          {
            canViewAuditLogs: activeRole === 'owner',
            methodsByCode,
          }
        );

        return {
          ok: true,
          data: {
            paymentId: validated.paymentId,
            reversedAllocationCount: reversedAllocCount,
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const check = await reconcilePaymentReversal(
            client,
            propertyId,
            validated.paymentId
          );

          if (check.status === 'reversed') {
            const detail = await fetchPaymentDetailBundle(
              client,
              propertyId,
              validated.paymentId,
              {
                canViewAuditLogs: activeRole === 'owner',
                methodsByCode,
              }
            );
            return {
              ok: true,
              data: {
                paymentId: validated.paymentId,
                reversedAllocationCount: reversedAllocCount,
                detail,
              },
              reconciled: true,
            };
          }

          if (reversedAllocCount > 0) {
            return {
              ok: false,
              error: `Reversed ${reversedAllocCount} active allocation(s), but connection dropped before payment reversal confirmation. The payment is still posted — retry Reversal or inspect payment details.`,
              category: 'network',
              outcome: 'partial',
            };
          }

          return {
            ok: false,
            error:
              'Connection dropped while reversing the payment. Financial records have been refreshed — verify before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              reversedAllocCount > 0
                ? `Reversed ${reversedAllocCount} active allocation(s), but payment reversal status could not be confirmed.`
                : 'Connection dropped and payment reversal could not be confirmed. Refresh payment records before retrying.',
            category: 'network',
            outcome: reversedAllocCount > 0 ? 'partial' : 'ambiguous',
          };
        }
      },
    });
  }

  async function recordReplacementPayment(
    input: RecordReplacementPaymentInput
  ): Promise<PaymentActionResult<ReplacementPaymentMutationResult>> {
    const pre = checkOwnerMutationPreconditions('replace_payment');
    if (!pre.ok) {
      return pre.result;
    }

    if (!isValidUuid(input.supersedesPaymentId)) {
      return {
        ok: false,
        error: 'Valid original payment identifier is required.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const trimmedSupersededId = input.supersedesPaymentId.trim();
    const hasAllocations = Boolean(
      input.allocations && input.allocations.length > 0
    );

    let methodsByCode: Map<string, PaymentMethodRecord>;
    let supersededPayment = null;
    let supersededAllocs: PersistedPaymentAllocation[] = [];
    let supersedingExists = false;
    let periodsById: Map<string, PersistedPaymentBillingPeriod> | undefined;
    let existingPeriodAllocs: PersistedPaymentAllocation[] | undefined;

    try {
      const [loadedMethods, supRes, supAllocsRes, existingSupersedingRes] =
        await Promise.all([
          ensureMethodsMap(pre.client, pre.epoch, pre.propertyId, pre.userId),
          pre.client.getPaymentById(pre.propertyId, trimmedSupersededId),
          pre.client.listAllocationsForPaymentIds(pre.propertyId, [
            trimmedSupersededId,
          ]),
          pre.client.getPaymentBySupersedesPaymentId(
            pre.propertyId,
            trimmedSupersededId
          ),
        ]);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while preparing replacement payment.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (supRes.error) throw supRes.error;
      if (supAllocsRes.error) throw supAllocsRes.error;
      if (existingSupersedingRes.error) throw existingSupersedingRes.error;

      methodsByCode = loadedMethods;
      if (supRes.data && supRes.data.property_id === pre.propertyId) {
        supersededPayment = mapPaymentRecord(supRes.data);
      }
      supersededAllocs = (supAllocsRes.data ?? [])
        .filter(
          (a) =>
            a.property_id === pre.propertyId &&
            a.payment_id === trimmedSupersededId
        )
        .map(mapPaymentAllocationRecord);
      supersedingExists = Boolean(
        existingSupersedingRes.data &&
          existingSupersedingRes.data.property_id === pre.propertyId
      );

      if (hasAllocations && supersededPayment) {
        const [stayPeriodsRes, stayAllocsRes] = await Promise.all([
          pre.client.listBillingPeriodsForStay(
            pre.propertyId,
            supersededPayment.stayId
          ),
          pre.client.listAllocationsForStay(
            pre.propertyId,
            supersededPayment.stayId
          ),
        ]);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error:
              'Active property changed while preparing replacement payment.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
        if (stayPeriodsRes.error) throw stayPeriodsRes.error;
        if (stayAllocsRes.error) throw stayAllocsRes.error;

        periodsById = new Map<string, PersistedPaymentBillingPeriod>();
        for (const row of stayPeriodsRes.data ?? []) {
          if (row.property_id === pre.propertyId) {
            periodsById.set(row.id, mapPaymentBillingPeriodRecord(row));
          }
        }
        existingPeriodAllocs = (stayAllocsRes.data ?? [])
          .filter((a) => a.property_id === pre.propertyId)
          .map(mapPaymentAllocationRecord);
      }
    } catch (error) {
      const mapped = classifyAndMapFinancialError(error, 'replace_payment');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const todayIst = (options.getTodayIst ?? getTodayIndianIsoDate)();
    const validation = validateReplacementPaymentInput(input, {
      propertyId: pre.propertyId,
      supersededPayment,
      supersededAllocations: supersededAllocs,
      supersedingPaymentExists: supersedingExists,
      methodsByCode,
      periodsById,
      existingPeriodAllocations: existingPeriodAllocs,
      todayIst,
    });

    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runPaymentMutation<ReplacementPaymentMutationResult>({
      mutationKey: `replace-payment:${validated.supersedesPaymentId}`,
      operation: 'replace_payment',
      preClient: pre.client,
      execute: async ({ propertyId, client }) => {
        const rpcRes = await client.recordReplacementPayment({
          supersedesPaymentId: validated.supersedesPaymentId,
          paymentDate: validated.paymentDate,
          amountPaise: validated.amountPaise,
          paymentMethodCode: validated.paymentMethodCode,
          reference: validated.reference,
          notes: validated.notes,
          allocations: validated.allocations,
        });

        if (rpcRes.error) {
          throw rpcRes.error;
        }

        if (!rpcRes.data || !isValidUuid(rpcRes.data)) {
          return {
            ok: false,
            error:
              'Replacement payment did not return a valid payment identifier.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        const newPaymentId = rpcRes.data.trim();
        const detail = await fetchPaymentDetailBundle(
          client,
          propertyId,
          newPaymentId,
          {
            canViewAuditLogs: activeRole === 'owner',
            methodsByCode,
          }
        );

        return {
          ok: true,
          data: {
            paymentId: newPaymentId,
            supersededPaymentId: validated.supersedesPaymentId,
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const check = await reconcileReplacementPayment(client, propertyId, {
            supersedesPaymentId: validated.supersedesPaymentId,
            paymentDate: validated.paymentDate,
            amountPaise: validated.amountPaise,
            paymentMethodCode: validated.paymentMethodCode,
            reference: validated.reference,
            notes: validated.notes,
            allocations: validated.allocations,
          });

          if (check.status === 'matched') {
            const detail = await fetchPaymentDetailBundle(
              client,
              propertyId,
              check.paymentId,
              {
                canViewAuditLogs: activeRole === 'owner',
                methodsByCode,
              }
            );
            return {
              ok: true,
              data: {
                paymentId: check.paymentId,
                supersededPaymentId: validated.supersedesPaymentId,
                detail,
              },
              reconciled: true,
            };
          }

          if (check.status === 'conflict') {
            return {
              ok: false,
              error:
                'A different replacement payment already supersedes this reversed payment. Payment records have been refreshed.',
              category: 'already_superseded',
              outcome: 'failed',
            };
          }

          return {
            ok: false,
            error:
              'Connection dropped while recording the replacement payment. Records have been refreshed — inspect before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection dropped and replacement payment could not be confirmed. Refresh financial records before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  function clearActionError(): void {
    if (disposed || state.mutation.actionError === null) {
      return;
    }
    emit({
      ...state,
      mutation: {
        ...state.mutation,
        actionError: null,
      },
    });
  }

  function dispose(): void {
    disposed = true;
    activeMutationToken = null;
    pendingRecordIdempotency = null;
    listeners.clear();
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      if (disposed) {
        return () => undefined;
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncAccess,
    loadPaymentMethods,
    loadPropertyLedger,
    refreshPropertyLedger,
    loadMorePropertyLedger,
    loadStayPayments,
    refreshStayPayments,
    clearStayPayments,
    loadPaymentDetail,
    refreshPaymentDetail,
    clearPaymentDetail,
    recordRentPayment,
    verifyPendingRentPayment,
    clearPendingAmbiguousPayment,
    allocatePaymentToPeriod,
    reversePaymentAllocation,
    reverseRentPayment,
    recordReplacementPayment,
    clearActionError,
    dispose,
  };
}
