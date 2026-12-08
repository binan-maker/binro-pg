import type { PropertyInvalidationBus } from '@/features/access/property-invalidation';
import {
  type FinancialOperationKind,
  classifyAndMapFinancialError,
} from '@/features/financial';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import type {
  AuthSessionStorageAdapter,
  PaymentStatus,
} from '@/lib/supabase/types';

import { isValidAuditCategory, validateAuditCursor } from './audit-history';
import {
  type PersistedPendingRentPaymentRecord,
  clearPendingRentPayment,
  readPendingRentPayment,
  writePendingRentPayment,
} from './pending-payment-storage';
import {
  type PersistedPendingReplacementPaymentRecord,
  clearPendingReplacementPayment,
  readPendingReplacementPayment,
  writePendingReplacementPayment,
} from './pending-replacement-storage';

import {
  fetchPaymentDetailBundle,
  fetchPaymentMethods,
  fetchPropertyAuditHistoryPage,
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
  FinancialAuditEventCategory,
  IdempotencyConflictInfo,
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
  PersistedPayment,
  PersistedPaymentAllocation,
  PersistedPaymentBillingPeriod,
  PropertyAuditHistoryState,
  PropertyPaymentLedgerState,
  PropertyPaymentSummaryTotals,
  RecordRentPaymentInput,
  RecordRentPaymentOptions,
  RecordReplacementPaymentInput,
  RecordReplacementPaymentOptions,
  ReplacementConflictInfo,
  ReversePaymentAllocationInput,
  ReverseRentPaymentInput,
  StayPaymentsState,
  UnresolvedAmbiguousPaymentInfo,
  UnresolvedAmbiguousReplacementInfo,
} from './types';
import {
  createCanonicalPaymentPayloadSignature,
  createCanonicalReplacementPayloadSignature,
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
  auditHistory: PropertyAuditHistoryState;
}

export interface PaymentControllerOptions {
  resolveClient: () => PaymentClientResolverResult;
  onPaymentsChanged?: () => Promise<void>;
  invalidationBus?: PropertyInvalidationBus;
  getTodayIst?: () => string;
  getNowIso?: () => string;
  generateIdempotencyKey?: () => string;
  pendingPaymentStorage?: AuthSessionStorageAdapter;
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
  loadPropertyAuditHistory(options?: {
    categoryFilter?: FinancialAuditEventCategory;
  }): Promise<PaymentActionResult<PropertyAuditHistoryState>>;
  refreshPropertyAuditHistory(): Promise<
    PaymentActionResult<PropertyAuditHistoryState>
  >;
  loadMorePropertyAuditHistory(): Promise<
    PaymentActionResult<PropertyAuditHistoryState>
  >;
  clearPropertyAuditHistory(): void;
  refreshLoadedFinancialViews(): Promise<void>;
  recordRentPayment(
    input: RecordRentPaymentInput,
    recordOptions?: RecordRentPaymentOptions
  ): Promise<PaymentActionResult<RecordPaymentMutationResult>>;
  verifyPendingRentPayment(): Promise<
    PaymentActionResult<RecordPaymentMutationResult>
  >;
  clearPendingAmbiguousPayment(): void;
  dismissIdempotencyConflict(): void;
  retryPendingPaymentStorage(): Promise<
    PaymentActionResult<UnresolvedAmbiguousPaymentInfo | null>
  >;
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
    input: RecordReplacementPaymentInput,
    replaceOptions?: RecordReplacementPaymentOptions
  ): Promise<PaymentActionResult<ReplacementPaymentMutationResult>>;
  verifyPendingReplacementPayment(): Promise<
    PaymentActionResult<ReplacementPaymentMutationResult>
  >;
  clearPendingAmbiguousReplacement(): void;
  dismissReplacementConflict(): void;
  retryPendingReplacementStorage(): Promise<
    PaymentActionResult<UnresolvedAmbiguousReplacementInfo | null>
  >;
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
  isHydratingPendingPayment: false,
  isHydratingPendingReplacement: false,
  persistenceError: null,
  replacementPersistenceError: null,
  activeMutationKey: null,
  actionError: null,
  lastOutcome: null,
  unresolvedAmbiguousPayment: null,
  idempotencyConflict: null,
  unresolvedAmbiguousReplacement: null,
  replacementConflict: null,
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

const INITIAL_AUDIT_HISTORY_STATE: PropertyAuditHistoryState = {
  propertyId: null,
  loadStatus: 'idle',
  isRefreshing: false,
  isLoadingMore: false,
  loadError: null,
  loadErrorSource: null,
  categoryFilter: 'all',
  items: [],
  hasMore: false,
  nextCursor: null,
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
    auditHistory: { ...INITIAL_AUDIT_HISTORY_STATE },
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
  let nextAuditLoadToken = 0;
  let auditLoadMoreInFlight = false;
  let nextMutationToken = 0;
  let activeMutationToken: number | null = null;
  let preparingRecordMutation = false;
  let disposed = false;

  const pendingStorage = options.pendingPaymentStorage ?? null;
  const getNowIso = options.getNowIso ?? (() => new Date().toISOString());

  let hydrationStatus: 'idle' | 'hydrating' | 'ready' | 'error' = pendingStorage
    ? 'idle'
    : 'ready';
  let hydrationReplacementStatus: 'idle' | 'hydrating' | 'ready' | 'error' =
    pendingStorage ? 'idle' : 'ready';
  let persistenceError: string | null = null;
  let replacementPersistenceError: string | null = null;
  let pendingStorageCleanupTarget: {
    userId: string;
    propertyId: string;
  } | null = null;
  let pendingReplacementStorageCleanupTarget: {
    userId: string;
    propertyId: string;
  } | null = null;
  let activeHydrationPromise: Promise<void> | null = null;
  let activeHydrationTag: string | null = null;

  let pendingRecordIdempotency: {
    userId: string;
    propertyId: string;
    tenantId: string;
    stayId: string;
    signature: string;
    key: string;
    isAmbiguousUnresolved: boolean;
    createdAt: string;
    updatedAt: string;
    ambiguousAt: string | null;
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

  let pendingReplacementIntent: {
    userId: string;
    propertyId: string;
    supersedesPaymentId: string;
    tenantId: string;
    stayId: string;
    signature: string;
    isAmbiguousUnresolved: boolean;
    createdAt: string;
    updatedAt: string;
    ambiguousAt: string | null;
    payload: {
      supersedesPaymentId: string;
      paymentDate: string;
      amountPaise: number;
      paymentMethodCode: string;
      reference: string | null;
      notes: string | null;
      allocations: NormalizedPaymentAllocationItem[] | null;
    };
  } | null = null;

  let activeIdempotencyConflict: IdempotencyConflictInfo | null = null;
  let activeReplacementConflict: ReplacementConflictInfo | null = null;

  function getUnresolvedAmbiguousSnapshot(): UnresolvedAmbiguousPaymentInfo | null {
    if (
      !pendingRecordIdempotency ||
      !pendingRecordIdempotency.isAmbiguousUnresolved ||
      pendingRecordIdempotency.propertyId !== activePropertyId ||
      pendingRecordIdempotency.userId !== activeUserId
    ) {
      return null;
    }
    return {
      propertyId: pendingRecordIdempotency.propertyId,
      tenantId: pendingRecordIdempotency.tenantId,
      stayId: pendingRecordIdempotency.stayId,
      signature: pendingRecordIdempotency.signature,
      idempotencyKey: pendingRecordIdempotency.key,
      paymentDate: pendingRecordIdempotency.payload.paymentDate,
      amountPaise: pendingRecordIdempotency.payload.amountPaise,
      paymentMethodCode: pendingRecordIdempotency.payload.paymentMethodCode,
      reference: pendingRecordIdempotency.payload.reference,
      notes: pendingRecordIdempotency.payload.notes,
      allocations: pendingRecordIdempotency.payload.allocations
        ? pendingRecordIdempotency.payload.allocations.map((item) => ({ ...item }))
        : null,
      createdAt: pendingRecordIdempotency.createdAt,
      updatedAt: pendingRecordIdempotency.updatedAt,
      ambiguousAt: pendingRecordIdempotency.ambiguousAt,
    };
  }

  function getUnresolvedAmbiguousReplacementSnapshot(): UnresolvedAmbiguousReplacementInfo | null {
    if (
      !pendingReplacementIntent ||
      !pendingReplacementIntent.isAmbiguousUnresolved ||
      pendingReplacementIntent.propertyId !== activePropertyId ||
      pendingReplacementIntent.userId !== activeUserId
    ) {
      return null;
    }
    return {
      propertyId: pendingReplacementIntent.propertyId,
      supersedesPaymentId: pendingReplacementIntent.supersedesPaymentId,
      tenantId: pendingReplacementIntent.tenantId,
      stayId: pendingReplacementIntent.stayId,
      signature: pendingReplacementIntent.signature,
      paymentDate: pendingReplacementIntent.payload.paymentDate,
      amountPaise: pendingReplacementIntent.payload.amountPaise,
      paymentMethodCode: pendingReplacementIntent.payload.paymentMethodCode,
      reference: pendingReplacementIntent.payload.reference,
      notes: pendingReplacementIntent.payload.notes,
      allocations: pendingReplacementIntent.payload.allocations
        ? pendingReplacementIntent.payload.allocations.map((item) => ({ ...item }))
        : null,
      createdAt: pendingReplacementIntent.createdAt,
      updatedAt: pendingReplacementIntent.updatedAt,
      ambiguousAt: pendingReplacementIntent.ambiguousAt,
    };
  }

  function getIdempotencyConflictSnapshot(): IdempotencyConflictInfo | null {
    if (
      !activeIdempotencyConflict ||
      activeIdempotencyConflict.propertyId !== activePropertyId
    ) {
      return null;
    }
    return activeIdempotencyConflict;
  }

  function getReplacementConflictSnapshot(): ReplacementConflictInfo | null {
    if (
      !activeReplacementConflict ||
      activeReplacementConflict.propertyId !== activePropertyId
    ) {
      return null;
    }
    return activeReplacementConflict;
  }

  function emitMutationState(patch: Partial<PaymentMutationSnapshot>): void {
    emit({
      ...state,
      mutation: {
        ...state.mutation,
        ...patch,
        isHydratingPendingPayment: hydrationStatus === 'hydrating',
        isHydratingPendingReplacement:
          hydrationReplacementStatus === 'hydrating',
        persistenceError,
        replacementPersistenceError,
        unresolvedAmbiguousPayment: getUnresolvedAmbiguousSnapshot(),
        idempotencyConflict: getIdempotencyConflictSnapshot(),
        unresolvedAmbiguousReplacement:
          getUnresolvedAmbiguousReplacementSnapshot(),
        replacementConflict: getReplacementConflictSnapshot(),
      },
    });
  }

  function buildPersistedRecordFromPending(
    pending: NonNullable<typeof pendingRecordIdempotency>,
    phase: 'in_flight' | 'ambiguous'
  ): PersistedPendingRentPaymentRecord {
    return {
      version: 1,
      userId: pending.userId,
      propertyId: pending.propertyId,
      tenantId: pending.tenantId,
      stayId: pending.stayId,
      signature: pending.signature,
      idempotencyKey: pending.key,
      paymentDate: pending.payload.paymentDate,
      amountPaise: pending.payload.amountPaise,
      paymentMethodCode: pending.payload.paymentMethodCode,
      reference: pending.payload.reference,
      notes: pending.payload.notes,
      allocations: pending.payload.allocations
        ? pending.payload.allocations.map((item) => ({ ...item }))
        : null,
      phase,
      isAmbiguousUnresolved: phase === 'ambiguous',
      createdAt: pending.createdAt,
      updatedAt: pending.updatedAt,
      ambiguousAt: pending.ambiguousAt,
    };
  }

  function buildPersistedRecordFromPendingReplacement(
    pending: NonNullable<typeof pendingReplacementIntent>,
    phase: 'in_flight' | 'ambiguous'
  ): PersistedPendingReplacementPaymentRecord {
    return {
      version: 1,
      userId: pending.userId,
      propertyId: pending.propertyId,
      supersedesPaymentId: pending.supersedesPaymentId,
      tenantId: pending.tenantId,
      stayId: pending.stayId,
      signature: pending.signature,
      paymentDate: pending.payload.paymentDate,
      amountPaise: pending.payload.amountPaise,
      paymentMethodCode: pending.payload.paymentMethodCode,
      reference: pending.payload.reference,
      notes: pending.payload.notes,
      allocations: pending.payload.allocations
        ? pending.payload.allocations.map((item) => ({ ...item }))
        : null,
      phase,
      isAmbiguousUnresolved: phase === 'ambiguous',
      createdAt: pending.createdAt,
      updatedAt: pending.updatedAt,
      ambiguousAt: pending.ambiguousAt,
    };
  }

  async function markPendingAsAmbiguousAndPersist(
    propertyId: string,
    userId: string,
    keyToMatch: string
  ): Promise<void> {
    if (
      !pendingRecordIdempotency ||
      pendingRecordIdempotency.propertyId !== propertyId ||
      pendingRecordIdempotency.userId !== userId ||
      pendingRecordIdempotency.key !== keyToMatch
    ) {
      return;
    }

    const nowIso = getNowIso();
    const updated = {
      ...pendingRecordIdempotency,
      isAmbiguousUnresolved: true,
      ambiguousAt: pendingRecordIdempotency.ambiguousAt ?? nowIso,
      updatedAt: nowIso,
    };
    pendingRecordIdempotency = updated;

    if (pendingStorage) {
      const writeRes = await writePendingRentPayment(
        pendingStorage,
        buildPersistedRecordFromPending(updated, 'ambiguous')
      );
      if (!writeRes.ok && isContextCurrent(accessEpoch, propertyId, userId)) {
        persistenceError = writeRes.error;
      }
    }
  }

  async function markPendingReplacementAsAmbiguousAndPersist(
    propertyId: string,
    userId: string,
    signatureToMatch: string
  ): Promise<void> {
    if (
      !pendingReplacementIntent ||
      pendingReplacementIntent.propertyId !== propertyId ||
      pendingReplacementIntent.userId !== userId ||
      pendingReplacementIntent.signature !== signatureToMatch
    ) {
      return;
    }

    const nowIso = getNowIso();
    const updated = {
      ...pendingReplacementIntent,
      isAmbiguousUnresolved: true,
      ambiguousAt: pendingReplacementIntent.ambiguousAt ?? nowIso,
      updatedAt: nowIso,
    };
    pendingReplacementIntent = updated;

    if (pendingStorage) {
      const writeRes = await writePendingReplacementPayment(
        pendingStorage,
        buildPersistedRecordFromPendingReplacement(updated, 'ambiguous')
      );
      if (!writeRes.ok && isContextCurrent(accessEpoch, propertyId, userId)) {
        replacementPersistenceError = writeRes.error;
      }
    }
  }

  async function clearPendingAfterResolution(
    propertyId: string,
    userId: string,
    keyToMatch: string
  ): Promise<void> {
    if (
      pendingRecordIdempotency &&
      pendingRecordIdempotency.propertyId === propertyId &&
      pendingRecordIdempotency.userId === userId &&
      pendingRecordIdempotency.key === keyToMatch
    ) {
      pendingRecordIdempotency = null;
    }

    if (!pendingStorage) {
      return;
    }

    const clearRes = await clearPendingRentPayment(
      pendingStorage,
      userId,
      propertyId
    );
    if (!clearRes.ok) {
      pendingStorageCleanupTarget = { userId, propertyId };
      if (activeUserId === userId && activePropertyId === propertyId && !disposed) {
        persistenceError = clearRes.error;
      }
      return;
    }

    if (
      pendingStorageCleanupTarget &&
      pendingStorageCleanupTarget.userId === userId &&
      pendingStorageCleanupTarget.propertyId === propertyId
    ) {
      pendingStorageCleanupTarget = null;
    }
    if (activeUserId === userId && activePropertyId === propertyId && !disposed) {
      persistenceError = null;
    }
  }

  async function clearPendingReplacementAfterResolution(
    propertyId: string,
    userId: string,
    signatureToMatch: string
  ): Promise<void> {
    if (
      pendingReplacementIntent &&
      pendingReplacementIntent.propertyId === propertyId &&
      pendingReplacementIntent.userId === userId &&
      pendingReplacementIntent.signature === signatureToMatch
    ) {
      pendingReplacementIntent = null;
    }

    if (!pendingStorage) {
      return;
    }

    const clearRes = await clearPendingReplacementPayment(
      pendingStorage,
      userId,
      propertyId
    );
    if (!clearRes.ok) {
      pendingReplacementStorageCleanupTarget = { userId, propertyId };
      if (activeUserId === userId && activePropertyId === propertyId && !disposed) {
        replacementPersistenceError = clearRes.error;
      }
      return;
    }

    if (
      pendingReplacementStorageCleanupTarget &&
      pendingReplacementStorageCleanupTarget.userId === userId &&
      pendingReplacementStorageCleanupTarget.propertyId === propertyId
    ) {
      pendingReplacementStorageCleanupTarget = null;
    }
    if (activeUserId === userId && activePropertyId === propertyId && !disposed) {
      replacementPersistenceError = null;
    }
  }

  function runHydrationForContext(
    epoch: number,
    userId: string,
    propertyId: string,
    forceRetry = false
  ): Promise<void> {
    if (!pendingStorage) {
      hydrationStatus = 'ready';
      hydrationReplacementStatus = 'ready';
      persistenceError = null;
      replacementPersistenceError = null;
      return Promise.resolve();
    }

    const tag = `${epoch}:${userId}:${propertyId}`;
    if (!forceRetry && activeHydrationPromise && activeHydrationTag === tag) {
      return activeHydrationPromise;
    }

    hydrationStatus = 'hydrating';
    hydrationReplacementStatus = 'hydrating';
    persistenceError = null;
    replacementPersistenceError = null;
    emitMutationState({});

    const task = (async () => {
      // 1. Hydrate/cleanup pending rent payment storage
      let skipRentRead = false;
      if (
        pendingStorageCleanupTarget &&
        pendingStorageCleanupTarget.userId === userId &&
        pendingStorageCleanupTarget.propertyId === propertyId
      ) {
        const cleanupRes = await clearPendingRentPayment(
          pendingStorage,
          userId,
          propertyId
        );
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return;
        }
        if (!cleanupRes.ok) {
          hydrationStatus = 'error';
          persistenceError = cleanupRes.error;
          skipRentRead = true;
        } else {
          pendingStorageCleanupTarget = null;
        }
      }

      if (!skipRentRead) {
        const readRes = await readPendingRentPayment(
          pendingStorage,
          userId,
          propertyId
        );
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return;
        }

        if (readRes.status === 'ok') {
          const rec = readRes.record;
          pendingRecordIdempotency = {
            userId: rec.userId,
            propertyId: rec.propertyId,
            tenantId: rec.tenantId,
            stayId: rec.stayId,
            signature: rec.signature,
            key: rec.idempotencyKey,
            isAmbiguousUnresolved: true,
            createdAt: rec.createdAt,
            updatedAt: rec.updatedAt,
            ambiguousAt: rec.ambiguousAt ?? rec.updatedAt,
            payload: {
              stayId: rec.stayId,
              paymentDate: rec.paymentDate,
              amountPaise: rec.amountPaise,
              paymentMethodCode: rec.paymentMethodCode,
              reference: rec.reference,
              notes: rec.notes,
              allocations: rec.allocations
                ? rec.allocations.map((item) => ({ ...item }))
                : null,
            },
          };
          hydrationStatus = 'ready';
          persistenceError = null;
        } else if (readRes.status === 'empty') {
          hydrationStatus = 'ready';
          persistenceError = null;
        } else {
          hydrationStatus = 'error';
          persistenceError = readRes.error;
        }
      }

      // 2. Hydrate/cleanup pending replacement payment storage
      let skipReplacementRead = false;
      if (
        pendingReplacementStorageCleanupTarget &&
        pendingReplacementStorageCleanupTarget.userId === userId &&
        pendingReplacementStorageCleanupTarget.propertyId === propertyId
      ) {
        const cleanupRepRes = await clearPendingReplacementPayment(
          pendingStorage,
          userId,
          propertyId
        );
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return;
        }
        if (!cleanupRepRes.ok) {
          hydrationReplacementStatus = 'error';
          replacementPersistenceError = cleanupRepRes.error;
          skipReplacementRead = true;
        } else {
          pendingReplacementStorageCleanupTarget = null;
        }
      }

      if (!skipReplacementRead) {
        const readRepRes = await readPendingReplacementPayment(
          pendingStorage,
          userId,
          propertyId
        );
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return;
        }

        if (readRepRes.status === 'ok') {
          const rec = readRepRes.record;
          pendingReplacementIntent = {
            userId: rec.userId,
            propertyId: rec.propertyId,
            supersedesPaymentId: rec.supersedesPaymentId,
            tenantId: rec.tenantId,
            stayId: rec.stayId,
            signature: rec.signature,
            isAmbiguousUnresolved: true,
            createdAt: rec.createdAt,
            updatedAt: rec.updatedAt,
            ambiguousAt: rec.ambiguousAt ?? rec.updatedAt,
            payload: {
              supersedesPaymentId: rec.supersedesPaymentId,
              paymentDate: rec.paymentDate,
              amountPaise: rec.amountPaise,
              paymentMethodCode: rec.paymentMethodCode,
              reference: rec.reference,
              notes: rec.notes,
              allocations: rec.allocations
                ? rec.allocations.map((item) => ({ ...item }))
                : null,
            },
          };
          hydrationReplacementStatus = 'ready';
          replacementPersistenceError = null;
        } else if (readRepRes.status === 'empty') {
          hydrationReplacementStatus = 'ready';
          replacementPersistenceError = null;
        } else {
          hydrationReplacementStatus = 'error';
          replacementPersistenceError = readRepRes.error;
        }
      }

      emitMutationState({});
    })().finally(() => {
      if (activeHydrationTag === tag) {
        activeHydrationPromise = null;
        activeHydrationTag = null;
      }
    });

    activeHydrationTag = tag;
    activeHydrationPromise = task;
    return task;
  }

  async function ensureHydratedForCurrentContext(
    epoch: number,
    userId: string,
    propertyId: string
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!pendingStorage) {
      return { ok: true };
    }

    if (
      pendingStorageCleanupTarget &&
      pendingStorageCleanupTarget.userId === userId &&
      pendingStorageCleanupTarget.propertyId === propertyId
    ) {
      const cleanupRes = await clearPendingRentPayment(
        pendingStorage,
        userId,
        propertyId
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying payment storage.',
        };
      }
      if (!cleanupRes.ok) {
        hydrationStatus = 'error';
        persistenceError = cleanupRes.error;
        emitMutationState({});
        return { ok: false, error: cleanupRes.error };
      }
      pendingStorageCleanupTarget = null;
      persistenceError = null;
      hydrationStatus = 'ready';
      emitMutationState({});
    }

    if (
      persistenceError !== null &&
      pendingRecordIdempotency &&
      pendingRecordIdempotency.isAmbiguousUnresolved &&
      pendingRecordIdempotency.propertyId === propertyId &&
      pendingRecordIdempotency.userId === userId
    ) {
      const retryWriteRes = await writePendingRentPayment(
        pendingStorage,
        buildPersistedRecordFromPending(pendingRecordIdempotency, 'ambiguous')
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying payment storage.',
        };
      }
      if (!retryWriteRes.ok) {
        persistenceError = retryWriteRes.error;
        emitMutationState({});
        return { ok: false, error: retryWriteRes.error };
      }
      persistenceError = null;
      hydrationStatus = 'ready';
      emitMutationState({});
    }

    if (hydrationStatus === 'hydrating' && activeHydrationPromise) {
      await activeHydrationPromise;
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying payment storage.',
        };
      }
    }

    if (
      hydrationStatus === 'idle' ||
      hydrationStatus === 'error' ||
      persistenceError !== null
    ) {
      await runHydrationForContext(epoch, userId, propertyId, true);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying payment storage.',
        };
      }
    }

    if (hydrationStatus !== 'ready' || persistenceError !== null) {
      return {
        ok: false,
        error:
          persistenceError ??
          'Unable to verify stored payment recovery state. New payments are locked until storage is accessible.',
      };
    }

    return { ok: true };
  }

  async function ensureReplacementHydratedForCurrentContext(
    epoch: number,
    userId: string,
    propertyId: string
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!pendingStorage) {
      return { ok: true };
    }

    if (
      pendingReplacementStorageCleanupTarget &&
      pendingReplacementStorageCleanupTarget.userId === userId &&
      pendingReplacementStorageCleanupTarget.propertyId === propertyId
    ) {
      const cleanupRes = await clearPendingReplacementPayment(
        pendingStorage,
        userId,
        propertyId
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error:
            'Active property changed while verifying replacement recovery storage.',
        };
      }
      if (!cleanupRes.ok) {
        hydrationReplacementStatus = 'error';
        replacementPersistenceError = cleanupRes.error;
        emitMutationState({});
        return { ok: false, error: cleanupRes.error };
      }
      pendingReplacementStorageCleanupTarget = null;
      replacementPersistenceError = null;
      hydrationReplacementStatus = 'ready';
      emitMutationState({});
    }

    if (
      replacementPersistenceError !== null &&
      pendingReplacementIntent &&
      pendingReplacementIntent.isAmbiguousUnresolved &&
      pendingReplacementIntent.propertyId === propertyId &&
      pendingReplacementIntent.userId === userId
    ) {
      const retryWriteRes = await writePendingReplacementPayment(
        pendingStorage,
        buildPersistedRecordFromPendingReplacement(
          pendingReplacementIntent,
          'ambiguous'
        )
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error:
            'Active property changed while verifying replacement recovery storage.',
        };
      }
      if (!retryWriteRes.ok) {
        replacementPersistenceError = retryWriteRes.error;
        emitMutationState({});
        return { ok: false, error: retryWriteRes.error };
      }
      replacementPersistenceError = null;
      hydrationReplacementStatus = 'ready';
      emitMutationState({});
    }

    if (hydrationReplacementStatus === 'hydrating' && activeHydrationPromise) {
      await activeHydrationPromise;
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error:
            'Active property changed while verifying replacement recovery storage.',
        };
      }
    }

    if (
      hydrationReplacementStatus === 'idle' ||
      hydrationReplacementStatus === 'error' ||
      replacementPersistenceError !== null
    ) {
      await runHydrationForContext(epoch, userId, propertyId, true);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error:
            'Active property changed while verifying replacement recovery storage.',
        };
      }
    }

    if (
      hydrationReplacementStatus !== 'ready' ||
      replacementPersistenceError !== null
    ) {
      return {
        ok: false,
        error:
          replacementPersistenceError ??
          'Unable to verify stored replacement recovery state. Replacement submissions remain locked until storage is accessible.',
      };
    }

    return { ok: true };
  }

  function buildIdempotencyConflictInfo(params: {
    propertyId: string;
    stayId: string;
    consumedIdempotencyKey: string;
    existingPaymentId: string;
    existingPayment: PersistedPayment | null;
    message: string;
  }): IdempotencyConflictInfo {
    return {
      propertyId: params.propertyId,
      stayId: params.stayId,
      consumedIdempotencyKey: params.consumedIdempotencyKey,
      existingPaymentId: params.existingPaymentId,
      existingPayment: params.existingPayment,
      identifiedBy: `Matched existing saved payment ${params.existingPaymentId} in this property by submission key ${params.consumedIdempotencyKey}, whose stored stay, amount, date, method, reference, notes, or allocations differ from the pending submission.`,
      message: params.message,
    };
  }

  function buildReplacementConflictInfo(params: {
    propertyId: string;
    supersedesPaymentId: string;
    stayId: string;
    existingPaymentId: string;
    existingPayment: PersistedPayment | null;
    message: string;
  }): ReplacementConflictInfo {
    return {
      propertyId: params.propertyId,
      supersedesPaymentId: params.supersedesPaymentId,
      stayId: params.stayId,
      existingPaymentId: params.existingPaymentId,
      existingPayment: params.existingPayment,
      identifiedBy:
        'A replacement payment already exists for this reversed parent payment with different details than your pending submission.',
      message: params.message,
    };
  }

  async function fetchPaymentDetailSafe(params: {
    client: PaymentDbClientLike;
    propertyId: string;
    paymentId: string;
    epoch: number;
    userId: string;
    methodsByCode?: ReadonlyMap<string, PaymentMethodRecord>;
  }): Promise<PaymentDetailBundle | null> {
    try {
      const methodsMap =
        params.methodsByCode ??
        (await ensureMethodsMap(
          params.client,
          params.epoch,
          params.propertyId,
          params.userId
        ));
      return await fetchPaymentDetailBundle(
        params.client,
        params.propertyId,
        params.paymentId,
        {
          canViewAuditLogs: activeRole === 'owner',
          methodsByCode: methodsMap,
        }
      );
    } catch {
      return null;
    }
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

    const sameIdentity =
      nextUserId !== null &&
      nextPropertyId !== null &&
      activeUserId === nextUserId &&
      activePropertyId === nextPropertyId;

    activeUserId = nextUserId;
    activePropertyId = nextPropertyId;
    activeRole = nextRole;
    activePropertyStatus = nextStatus;
    accessEpoch += 1;
    nextMethodsLoadToken += 1;
    nextLedgerLoadToken += 1;
    nextStayLoadToken += 1;
    nextDetailLoadToken += 1;
    nextAuditLoadToken += 1;
    auditLoadMoreInFlight = false;
    activeMutationToken = null;
    preparingRecordMutation = false;

    if (sameIdentity) {
      const canKeepAuditHistory =
        nextRole === 'owner' && nextStatus === 'active';
      const sanitizedDetail =
        nextRole !== 'owner' &&
        state.detail.bundle &&
        state.detail.bundle.auditState.status !== 'restricted'
          ? {
              ...state.detail,
              bundle: {
                ...state.detail.bundle,
                auditState: {
                  status: 'restricted' as const,
                  entries: [],
                  errorMessage: null,
                },
              },
            }
          : state.detail;
      emit({
        ...state,
        mutation: {
          ...state.mutation,
          propertyId: nextPropertyId,
          isMutating: false,
          isReconciling: false,
          isHydratingPendingPayment: hydrationStatus === 'hydrating',
          isHydratingPendingReplacement:
            hydrationReplacementStatus === 'hydrating',
          persistenceError,
          replacementPersistenceError,
          activeMutationKey: null,
          unresolvedAmbiguousPayment: getUnresolvedAmbiguousSnapshot(),
          idempotencyConflict: getIdempotencyConflictSnapshot(),
          unresolvedAmbiguousReplacement:
            getUnresolvedAmbiguousReplacementSnapshot(),
          replacementConflict: getReplacementConflictSnapshot(),
        },
        detail: sanitizedDetail,
        auditHistory: canKeepAuditHistory
          ? state.auditHistory
          : {
              ...INITIAL_AUDIT_HISTORY_STATE,
              propertyId: null,
            },
      });
      if (
        pendingStorage &&
        (hydrationStatus === 'idle' || hydrationReplacementStatus === 'idle') &&
        nextUserId &&
        nextPropertyId
      ) {
        void runHydrationForContext(accessEpoch, nextUserId, nextPropertyId);
      }
      return;
    }

    pendingRecordIdempotency = null;
    pendingReplacementIntent = null;
    activeIdempotencyConflict = null;
    activeReplacementConflict = null;
    activeHydrationPromise = null;
    activeHydrationTag = null;
    persistenceError = null;
    replacementPersistenceError = null;
    hydrationStatus = pendingStorage && nextUserId && nextPropertyId ? 'idle' : 'ready';
    hydrationReplacementStatus =
      pendingStorage && nextUserId && nextPropertyId ? 'idle' : 'ready';

    emit({
      mutation: {
        ...INITIAL_MUTATION_SNAPSHOT,
        propertyId: nextPropertyId,
        isHydratingPendingPayment: Boolean(
          pendingStorage && nextUserId && nextPropertyId
        ),
        isHydratingPendingReplacement: Boolean(
          pendingStorage && nextUserId && nextPropertyId
        ),
      },
      methods: { ...INITIAL_METHODS_STATE },
      ledger: {
        ...INITIAL_LEDGER_STATE,
        propertyId: nextPropertyId,
        summary: { ...INITIAL_SUMMARY_TOTALS },
      },
      stayPayments: { ...INITIAL_STAY_PAYMENTS_STATE },
      detail: { ...INITIAL_DETAIL_STATE },
      auditHistory: {
        ...INITIAL_AUDIT_HISTORY_STATE,
        propertyId:
          nextRole === 'owner' && nextStatus === 'active'
            ? nextPropertyId
            : null,
      },
    });

    if (pendingStorage && nextUserId && nextPropertyId) {
      void runHydrationForContext(accessEpoch, nextUserId, nextPropertyId);
    }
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

    if (activeMutationToken !== null || preparingRecordMutation) {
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

  function checkOwnerAuditReadPreconditions():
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
      const mapped = classifyAndMapFinancialError(
        {
          code: '42501',
          message: 'Only the owner of an active property can view financial audit logs.',
        },
        'load_audit_logs'
      );
      return {
        ok: false,
        result: {
          ok: false,
          error:
            activeRole === 'owner' && activePropertyStatus !== 'active'
              ? 'Financial audit history is available only for active properties.'
              : mapped.message,
          category: 'permission',
          outcome: 'failed',
        },
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapFinancialError(
        resolved.error ?? new Error(resolved.message),
        'load_audit_logs'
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

  async function ensureMethodsMapOptional(
    client: PaymentDbClientLike,
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<Map<string, PaymentMethodRecord>> {
    try {
      return await ensureMethodsMap(client, epoch, propertyId, userId);
    } catch {
      return getCachedMethodsMap();
    }
  }

  async function fetchAndApplyAuditFirstPage(params: {
    categoryFilter: FinancialAuditEventCategory;
    isRefresh: boolean;
    targetLimit?: number;
  }): Promise<PaymentActionResult<PropertyAuditHistoryState>> {
    const pre = checkOwnerAuditReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    if (!isValidAuditCategory(params.categoryFilter)) {
      return {
        ok: false,
        error: 'Selected audit category filter is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    nextAuditLoadToken += 1;
    auditLoadMoreInFlight = false;
    const loadToken = nextAuditLoadToken;

    const samePropertyAndCategory =
      state.auditHistory.propertyId === pre.propertyId &&
      state.auditHistory.categoryFilter === params.categoryFilter;
    const isPreservedRefresh =
      params.isRefresh &&
      samePropertyAndCategory &&
      state.auditHistory.loadStatus === 'ready';

    emit({
      ...state,
      auditHistory: {
        ...state.auditHistory,
        propertyId: pre.propertyId,
        categoryFilter: params.categoryFilter,
        loadStatus: isPreservedRefresh ? 'ready' : 'loading',
        isRefreshing: params.isRefresh,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        items: samePropertyAndCategory ? state.auditHistory.items : [],
        hasMore: samePropertyAndCategory ? state.auditHistory.hasMore : false,
        nextCursor: samePropertyAndCategory ? state.auditHistory.nextCursor : null,
      },
    });

    try {
      const methodsByCode = await ensureMethodsMapOptional(
        pre.client,
        pre.epoch,
        pre.propertyId,
        pre.userId
      );
      const limitToLoad = Math.max(
        1,
        Math.min(params.targetLimit ?? pageSize, 100)
      );

      const pageData = await fetchPropertyAuditHistoryPage(
        pre.client,
        pre.propertyId,
        {
          limit: limitToLoad,
          category: params.categoryFilter,
          cursor: null,
          methodsByCode,
        }
      );

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextAuditLoadToken ||
        activeRole !== 'owner' ||
        activePropertyStatus !== 'active'
      ) {
        return {
          ok: false,
          error: 'Active property context changed while loading audit history.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const nextAuditState: PropertyAuditHistoryState = {
        propertyId: pre.propertyId,
        loadStatus: 'ready',
        isRefreshing: false,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        categoryFilter: params.categoryFilter,
        items: pageData.items,
        hasMore: pageData.hasMore,
        nextCursor: pageData.nextCursor,
      };

      emit({
        ...state,
        auditHistory: nextAuditState,
      });

      return { ok: true, data: nextAuditState };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextAuditLoadToken ||
        activeRole !== 'owner' ||
        activePropertyStatus !== 'active'
      ) {
        return {
          ok: false,
          error: 'Active property context changed while loading audit history.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, 'load_audit_logs');
      emit({
        ...state,
        auditHistory: {
          ...state.auditHistory,
          propertyId: pre.propertyId,
          categoryFilter: params.categoryFilter,
          loadStatus: isPreservedRefresh ? 'ready' : 'error',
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

  async function loadPropertyAuditHistory(auditOptions?: {
    categoryFilter?: FinancialAuditEventCategory;
  }): Promise<PaymentActionResult<PropertyAuditHistoryState>> {
    const pre = checkOwnerAuditReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const filter =
      auditOptions?.categoryFilter ?? state.auditHistory.categoryFilter;
    return fetchAndApplyAuditFirstPage({
      categoryFilter: filter,
      isRefresh: false,
    });
  }

  async function refreshPropertyAuditHistory(): Promise<
    PaymentActionResult<PropertyAuditHistoryState>
  > {
    const pre = checkOwnerAuditReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const loadedCount = Math.max(pageSize, state.auditHistory.items.length);
    return fetchAndApplyAuditFirstPage({
      categoryFilter: state.auditHistory.categoryFilter,
      isRefresh: true,
      targetLimit: Math.min(loadedCount, 100),
    });
  }

  async function loadMorePropertyAuditHistory(): Promise<
    PaymentActionResult<PropertyAuditHistoryState>
  > {
    const pre = checkOwnerAuditReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    if (auditLoadMoreInFlight || state.auditHistory.isLoadingMore) {
      return { ok: true, data: state.auditHistory };
    }

    if (
      state.auditHistory.loadStatus !== 'ready' ||
      !state.auditHistory.hasMore ||
      !state.auditHistory.nextCursor
    ) {
      return { ok: true, data: state.auditHistory };
    }

    const cursorCheck = validateAuditCursor(state.auditHistory.nextCursor);
    if (!cursorCheck.ok) {
      return {
        ok: false,
        error: cursorCheck.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    auditLoadMoreInFlight = true;
    const currentToken = nextAuditLoadToken;
    const categoryFilter = state.auditHistory.categoryFilter;
    const cursor = cursorCheck.cursor;

    emit({
      ...state,
      auditHistory: {
        ...state.auditHistory,
        isLoadingMore: true,
        loadError: null,
        loadErrorSource: null,
      },
    });

    try {
      const methodsByCode = await ensureMethodsMapOptional(
        pre.client,
        pre.epoch,
        pre.propertyId,
        pre.userId
      );

      const pageData = await fetchPropertyAuditHistoryPage(
        pre.client,
        pre.propertyId,
        {
          limit: pageSize,
          category: categoryFilter,
          cursor,
          methodsByCode,
        }
      );

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        currentToken !== nextAuditLoadToken ||
        activeRole !== 'owner' ||
        activePropertyStatus !== 'active'
      ) {
        return {
          ok: false,
          error: 'Active property context changed while loading more audit events.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const existingIds = new Set(
        state.auditHistory.items.map((item) => item.id)
      );
      const appended = [
        ...state.auditHistory.items,
        ...pageData.items.filter((item) => !existingIds.has(item.id)),
      ];

      const nextAuditState: PropertyAuditHistoryState = {
        ...state.auditHistory,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        items: appended,
        hasMore: pageData.hasMore,
        nextCursor: pageData.nextCursor,
      };

      emit({
        ...state,
        auditHistory: nextAuditState,
      });

      return { ok: true, data: nextAuditState };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        currentToken !== nextAuditLoadToken ||
        activeRole !== 'owner' ||
        activePropertyStatus !== 'active'
      ) {
        return {
          ok: false,
          error: 'Active property context changed while loading more audit events.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, 'load_audit_logs');
      emit({
        ...state,
        auditHistory: {
          ...state.auditHistory,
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
    } finally {
      auditLoadMoreInFlight = false;
    }
  }

  function clearPropertyAuditHistory(): void {
    if (disposed) {
      return;
    }
    nextAuditLoadToken += 1;
    auditLoadMoreInFlight = false;
    emit({
      ...state,
      auditHistory: {
        ...INITIAL_AUDIT_HISTORY_STATE,
        propertyId:
          activeRole === 'owner' && activePropertyStatus === 'active'
            ? activePropertyId
            : null,
      },
    });
  }

  async function refreshLoadedPaymentSlicesOnly(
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
    if (
      activeRole === 'owner' &&
      activePropertyStatus === 'active' &&
      state.auditHistory.propertyId === propertyId &&
      state.auditHistory.loadStatus !== 'idle'
    ) {
      jobs.push(refreshPropertyAuditHistory());
    }

    if (jobs.length > 0) {
      await Promise.allSettled(jobs);
    }
  }

  async function refreshLoadedViewsSafe(
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<void> {
    await refreshLoadedPaymentSlicesOnly(epoch, propertyId, userId);
    await notifyPaymentsChangedSafe(epoch, propertyId, userId);
  }

  async function refreshLoadedFinancialViews(): Promise<void> {
    if (disposed || !activeUserId || !activePropertyId) {
      return;
    }
    await refreshLoadedPaymentSlicesOnly(
      accessEpoch,
      activePropertyId,
      activeUserId
    );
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
    initialIsReconciling?: boolean;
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
    getContextChangeFallback?: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
      client: PaymentDbClientLike;
    }) => PaymentActionResult<T> | null;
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
        isReconciling: Boolean(params.initialIsReconciling),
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
        if (!outcome.ok && outcome.outcome === 'partial') {
          return outcome;
        }
        const partialFallback = params.getContextChangeFallback?.(ctx);
        if (partialFallback) {
          return partialFallback;
        }
        return {
          ok: false,
          error: 'Active property changed while saving payment changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (!outcome.ok) {
        if (
          outcome.outcome === 'partial' ||
          outcome.outcome === 'ambiguous' ||
          outcome.category === 'idempotency_conflict' ||
          outcome.category === 'stale_record' ||
          outcome.category === 'immutable' ||
          outcome.category === 'over_allocation' ||
          outcome.category === 'active_allocations_exist' ||
          outcome.category === 'already_superseded' ||
          outcome.category === 'concurrency' ||
          outcome.category === 'conflict'
        ) {
          await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
          if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
            if (outcome.outcome === 'partial') {
              return outcome;
            }
            const partialFallback = params.getContextChangeFallback?.(ctx);
            if (partialFallback) {
              return partialFallback;
            }
            return {
              ok: false,
              error: 'Active property changed while refreshing payments.',
              category: 'unknown',
              outcome: 'failed',
            };
          }
        }

        emitMutationState({
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: outcome.error,
          lastOutcome: outcome.outcome,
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

      options.invalidationBus?.publish({
        propertyId: pre.propertyId,
        userId: pre.userId,
        source: 'payments',
        domains: ['payments', 'home'],
        reason: outcome.reconciled ? 'reconciled' : 'confirmed',
        mutationKey: params.mutationKey,
      });

      emitMutationState({
        isMutating: false,
        isReconciling: false,
        activeMutationKey: null,
        actionError: null,
        lastOutcome: outcome.reconciled ? 'reconciled' : 'confirmed',
      });
      return outcome;
    } catch (error) {
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        const partialFallback = params.getContextChangeFallback?.(ctx);
        if (partialFallback) {
          return partialFallback;
        }
        return {
          ok: false,
          error: 'Active property changed while saving payment changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapFinancialError(error, params.operation);

      if (
        (mapped.isAmbiguousNetwork ||
          ((params.operation === 'record_payment' ||
            params.operation === 'replace_payment') &&
            mapped.category === 'unknown')) &&
        params.reconcileOnAmbiguousNetwork
      ) {
        emitMutationState({
          isMutating: true,
          isReconciling: true,
          activeMutationKey: params.mutationKey,
        });

        const reconciled = await params.reconcileOnAmbiguousNetwork(ctx);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          if (!reconciled.ok && reconciled.outcome === 'partial') {
            return reconciled;
          }
          const partialFallback = params.getContextChangeFallback?.(ctx);
          if (partialFallback) {
            return partialFallback;
          }
          return {
            ok: false,
            error: 'Active property changed while verifying payment state.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          if (!reconciled.ok && reconciled.outcome === 'partial') {
            return reconciled;
          }
          const partialFallback = params.getContextChangeFallback?.(ctx);
          if (partialFallback) {
            return partialFallback;
          }
          return {
            ok: false,
            error: 'Active property changed while verifying payment state.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        if (reconciled.ok) {
          options.invalidationBus?.publish({
            propertyId: pre.propertyId,
            userId: pre.userId,
            source: 'payments',
            domains: ['payments', 'home'],
            reason: 'reconciled',
            mutationKey: params.mutationKey,
          });
        }

        const outcomeStatus: PaymentMutationOutcome = reconciled.ok
          ? 'reconciled'
          : reconciled.outcome;

        emitMutationState({
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: reconciled.ok ? null : reconciled.error,
          lastOutcome: outcomeStatus,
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

      const keepsUnresolvedAmbiguous =
        (params.operation === 'record_payment' &&
          pendingRecordIdempotency?.propertyId === pre.propertyId &&
          pendingRecordIdempotency.isAmbiguousUnresolved) ||
        (params.operation === 'replace_payment' &&
          pendingReplacementIntent?.propertyId === pre.propertyId &&
          pendingReplacementIntent.isAmbiguousUnresolved);
      const effectiveOutcome: Exclude<
        PaymentMutationOutcome,
        'confirmed' | 'reconciled'
      > =
        mapped.isAmbiguousNetwork || keepsUnresolvedAmbiguous
          ? 'ambiguous'
          : 'failed';

      emitMutationState({
        isMutating: false,
        isReconciling: false,
        activeMutationKey: null,
        actionError: mapped.message,
        lastOutcome: effectiveOutcome,
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: effectiveOutcome,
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

    preparingRecordMutation = true;
    let delegatedToRunMutation = false;

    try {
      const hydrationCheck = await ensureHydratedForCurrentContext(
        pre.epoch,
        pre.userId,
        pre.propertyId
      );
      if (!hydrationCheck.ok) {
        emitMutationState({ actionError: hydrationCheck.error });
        return {
          ok: false,
          error: hydrationCheck.error,
          category: 'unknown',
          outcome:
            pendingRecordIdempotency?.propertyId === pre.propertyId &&
            pendingRecordIdempotency.isAmbiguousUnresolved
              ? 'ambiguous'
              : 'failed',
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
        pendingRecordIdempotency &&
        pendingRecordIdempotency.isAmbiguousUnresolved &&
        pendingRecordIdempotency.propertyId === pre.propertyId &&
        pendingRecordIdempotency.userId === pre.userId &&
        pendingRecordIdempotency.signature !== signature
      ) {
        const msg =
          'A previous payment submission still has an unconfirmed status. Verify its status or retry the exact original details before starting another payment.';
        emitMutationState({ actionError: msg });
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
          pendingRecordIdempotency.userId === pre.userId &&
          pendingRecordIdempotency.signature === signature
      );

      if (
        !pendingRecordIdempotency ||
        pendingRecordIdempotency.propertyId !== pre.propertyId ||
        pendingRecordIdempotency.userId !== pre.userId ||
        pendingRecordIdempotency.signature !== signature
      ) {
        const nowIso = getNowIso();
        pendingRecordIdempotency = {
          userId: pre.userId,
          propertyId: pre.propertyId,
          tenantId: stayRow?.tenant_id ?? '',
          stayId: validated.stayId,
          signature,
          key: (options.generateIdempotencyKey ?? generatePaymentIdempotencyKey)(),
          isAmbiguousUnresolved: false,
          createdAt: nowIso,
          updatedAt: nowIso,
          ambiguousAt: null,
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

      if (pendingStorage) {
        const writeRes = await writePendingRentPayment(
          pendingStorage,
          buildPersistedRecordFromPending(
            pendingRecordIdempotency,
            isRetryingUnresolvedAmbiguousSamePayload ? 'ambiguous' : 'in_flight'
          )
        );
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while securing payment lock.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
        if (!writeRes.ok) {
          if (!isRetryingUnresolvedAmbiguousSamePayload) {
            pendingRecordIdempotency = null;
          }
          persistenceError = writeRes.error;
          emitMutationState({ actionError: writeRes.error });
          return {
            ok: false,
            error: writeRes.error,
            category: 'unknown',
            outcome: isRetryingUnresolvedAmbiguousSamePayload
              ? 'ambiguous'
              : 'failed',
          };
        }
        persistenceError = null;
      }

      const activeIdempotencyKey = pendingRecordIdempotency.key;
      void recordOptions;

      delegatedToRunMutation = true;
      preparingRecordMutation = false;
      const mutationPromise = runPaymentMutation<RecordPaymentMutationResult>({
        mutationKey: `record-payment:${validated.stayId}`,
        operation: 'record_payment',
        preClient: pre.client,
        execute: async ({ propertyId, userId, epoch, client }) => {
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
              activeIdempotencyConflict = null;
              await clearPendingAfterResolution(
                propertyId,
                userId,
                activeIdempotencyKey
              );
              const detail = await fetchPaymentDetailSafe({
                client,
                propertyId,
                paymentId: preCheck.paymentId,
                epoch,
                userId,
                methodsByCode,
              });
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
              const msg =
                'This submission key already matched a different saved payment. Records have been refreshed — inspect the existing payment and acknowledge before submitting a new payment.';
              activeIdempotencyConflict = buildIdempotencyConflictInfo({
                propertyId,
                stayId: validated.stayId,
                consumedIdempotencyKey: activeIdempotencyKey,
                existingPaymentId: preCheck.existingPaymentId,
                existingPayment: preCheck.existingPayment,
                message: msg,
              });
              await clearPendingAfterResolution(
                propertyId,
                userId,
                activeIdempotencyKey
              );
              return {
                ok: false,
                error: msg,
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
            if (mapped.isAmbiguousNetwork || mapped.category === 'unknown') {
              await markPendingAsAmbiguousAndPersist(
                propertyId,
                userId,
                activeIdempotencyKey
              );
            } else {
              // Rotate idempotency key only when the server explicitly rejected the payload before commit.
              await clearPendingAfterResolution(
                propertyId,
                userId,
                activeIdempotencyKey
              );
            }
            throw rpcRes.error;
          }

          if (!rpcRes.data || !isValidUuid(rpcRes.data)) {
            await markPendingAsAmbiguousAndPersist(
              propertyId,
              userId,
              activeIdempotencyKey
            );
            return {
              ok: false,
              error:
                'Payment recording did not return a valid payment identifier. Verify status before submitting another payment.',
              category: 'unknown',
              outcome: 'ambiguous',
            };
          }

          activeIdempotencyConflict = null;
          await clearPendingAfterResolution(
            propertyId,
            userId,
            activeIdempotencyKey
          );
          const paymentId = rpcRes.data.trim();
          const detail = await fetchPaymentDetailSafe({
            client,
            propertyId,
            paymentId,
            epoch,
            userId,
            methodsByCode,
          });

          return {
            ok: true,
            data: {
              paymentId,
              detail,
            },
          };
        },
        reconcileOnAmbiguousNetwork: async ({
          propertyId,
          userId,
          epoch,
          client,
        }) => {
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
              activeIdempotencyConflict = null;
              await clearPendingAfterResolution(
                propertyId,
                userId,
                activeIdempotencyKey
              );
              const detail = await fetchPaymentDetailSafe({
                client,
                propertyId,
                paymentId: check.paymentId,
                epoch,
                userId,
                methodsByCode,
              });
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
              const msg =
                'This submission key already matched a different saved payment. Records have been refreshed — inspect the existing payment and acknowledge before submitting a new payment.';
              activeIdempotencyConflict = buildIdempotencyConflictInfo({
                propertyId,
                stayId: validated.stayId,
                consumedIdempotencyKey: activeIdempotencyKey,
                existingPaymentId: check.existingPaymentId,
                existingPayment: check.existingPayment,
                message: msg,
              });
              await clearPendingAfterResolution(
                propertyId,
                userId,
                activeIdempotencyKey
              );
              return {
                ok: false,
                error: msg,
                category: 'idempotency_conflict',
                outcome: 'failed',
              };
            }

            await markPendingAsAmbiguousAndPersist(
              propertyId,
              userId,
              activeIdempotencyKey
            );

            return {
              ok: false,
              error:
                'Connection was interrupted before confirmation was received. Keep this lock active and verify status or retry with the exact same details.',
              category: 'network',
              outcome: 'ambiguous',
            };
          } catch {
            await markPendingAsAmbiguousAndPersist(
              propertyId,
              userId,
              activeIdempotencyKey
            );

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
      return await mutationPromise;
    } finally {
      if (!delegatedToRunMutation) {
        preparingRecordMutation = false;
      }
    }
  }

  async function verifyPendingRentPayment(): Promise<
    PaymentActionResult<RecordPaymentMutationResult>
  > {
    const pre = checkOwnerMutationPreconditions('record_payment');
    if (!pre.ok) {
      return pre.result;
    }

    preparingRecordMutation = true;
    let delegatedToRunMutation = false;

    try {
      if (pendingStorage && !pendingRecordIdempotency?.isAmbiguousUnresolved) {
        const hydrationCheck = await ensureHydratedForCurrentContext(
          pre.epoch,
          pre.userId,
          pre.propertyId
        );
        if (!hydrationCheck.ok) {
          emitMutationState({ actionError: hydrationCheck.error });
          return {
            ok: false,
            error: hydrationCheck.error,
            category: 'unknown',
            outcome: 'failed',
          };
        }
      } else if (
        pendingStorage &&
        hydrationStatus === 'hydrating' &&
        activeHydrationPromise
      ) {
        await activeHydrationPromise;
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while verifying pending payment.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
      }

      const pending = pendingRecordIdempotency;
      if (
        !pending ||
        !pending.isAmbiguousUnresolved ||
        pending.propertyId !== pre.propertyId ||
        pending.userId !== pre.userId
      ) {
        return {
          ok: false,
          error: 'No unconfirmed payment submission is pending verification.',
          category: 'validation',
          outcome: 'failed',
        };
      }

      delegatedToRunMutation = true;
      preparingRecordMutation = false;
      const mutationPromise = runPaymentMutation<RecordPaymentMutationResult>({
        mutationKey: `verify-payment:${pending.stayId}`,
        operation: 'record_payment',
        preClient: pre.client,
        initialIsReconciling: true,
        execute: async ({ propertyId, userId, epoch, client }) => {
          const check = await reconcileRecordedPaymentByIdempotencyKey(
            client,
            propertyId,
            {
              idempotencyKey: pending.key,
              ...pending.payload,
            }
          );

          if (check.status === 'matched') {
            activeIdempotencyConflict = null;
            await clearPendingAfterResolution(propertyId, userId, pending.key);
            const detail = await fetchPaymentDetailSafe({
              client,
              propertyId,
              paymentId: check.paymentId,
              epoch,
              userId,
            });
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
            const msg =
              'This submission key already matched a different saved payment. Records have been refreshed — inspect the existing payment and acknowledge before submitting a new payment.';
            activeIdempotencyConflict = buildIdempotencyConflictInfo({
              propertyId,
              stayId: pending.stayId,
              consumedIdempotencyKey: pending.key,
              existingPaymentId: check.existingPaymentId,
              existingPayment: check.existingPayment,
              message: msg,
            });
            await clearPendingAfterResolution(propertyId, userId, pending.key);
            return {
              ok: false,
              error: msg,
              category: 'idempotency_conflict',
              outcome: 'failed',
            };
          }

          await refreshLoadedViewsSafe(epoch, propertyId, userId);
          return {
            ok: false,
            error:
              'Checked server ledger: no matching payment was found yet. The original submission may still complete, so keep this lock active and verify status again or retry with the exact same details.',
            category: 'network',
            outcome: 'ambiguous',
          };
        },
      });
      return await mutationPromise;
    } finally {
      if (!delegatedToRunMutation) {
        preparingRecordMutation = false;
      }
    }
  }

  function clearPendingAmbiguousPayment(): void {
    if (disposed) {
      return;
    }
    // Never discard an unresolved ambiguous payment lock on the client.
    if (pendingRecordIdempotency?.isAmbiguousUnresolved) {
      return;
    }
    pendingRecordIdempotency = null;
    emitMutationState({
      actionError: null,
      lastOutcome:
        state.mutation.lastOutcome === 'ambiguous'
          ? null
          : state.mutation.lastOutcome,
    });
  }

  function dismissIdempotencyConflict(): void {
    if (disposed) {
      return;
    }
    activeIdempotencyConflict = null;
    emitMutationState({
      actionError: null,
    });
  }

  async function retryPendingPaymentStorage(): Promise<
    PaymentActionResult<UnresolvedAmbiguousPaymentInfo | null>
  > {
    if (disposed) {
      return {
        ok: false,
        error: 'Payment manager is no longer active.',
        category: 'unknown',
        outcome: 'failed',
      };
    }
    if (!activeUserId || !activePropertyId) {
      return {
        ok: false,
        error: 'Active property context is required before checking recovery storage.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const res = await ensureHydratedForCurrentContext(
      accessEpoch,
      activeUserId,
      activePropertyId
    );
    if (!res.ok) {
      emitMutationState({ actionError: res.error });
      return {
        ok: false,
        error: res.error,
        category: 'unknown',
        outcome: 'failed',
      };
    }
    emitMutationState({ actionError: null });
    return {
      ok: true,
      data: getUnresolvedAmbiguousSnapshot(),
    };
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
      execute: async ({ propertyId, userId, epoch, client }) => {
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

        const detail = await fetchPaymentDetailSafe({
          client,
          propertyId,
          paymentId: validated.paymentId,
          epoch,
          userId,
          methodsByCode,
        });

        return {
          ok: true,
          data: {
            allocationId: rpcRes.data.trim(),
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({
        propertyId,
        userId,
        epoch,
        client,
      }) => {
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
            const detail = await fetchPaymentDetailSafe({
              client,
              propertyId,
              paymentId: validated.paymentId,
              epoch,
              userId,
              methodsByCode,
            });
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
      execute: async ({ propertyId, userId, epoch, client }) => {
        const rpcRes = await client.reversePaymentAllocation({
          allocationId: validated.allocationId,
          reversalReason: validated.reversalReason,
        });

        if (rpcRes.error) {
          throw rpcRes.error;
        }

        const detail = parentPaymentId
          ? await fetchPaymentDetailSafe({
              client,
              propertyId,
              paymentId: parentPaymentId,
              epoch,
              userId,
              methodsByCode,
            })
          : null;

        return {
          ok: true,
          data: {
            allocationId: validated.allocationId,
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({
        propertyId,
        userId,
        epoch,
        client,
      }) => {
        try {
          const check = await reconcileAllocationReversal(
            client,
            propertyId,
            validated.allocationId
          );

          if (check.status === 'reversed') {
            const detail = parentPaymentId
              ? await fetchPaymentDetailSafe({
                  client,
                  propertyId,
                  paymentId: parentPaymentId,
                  epoch,
                  userId,
                  methodsByCode,
                })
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
    const totalActiveCount = validated.activeAllocationIds.length;
    let reversedAllocCount = 0;
    let paymentCommitConfirmed = false;

    const buildContextChangePartialError = () =>
      `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocation(s) for payment ${validated.paymentId}, then stopped because the active property or account context changed. Switch back to verify and complete the remaining reversal.`;

    return runPaymentMutation<ReversePaymentMutationResult>({
      mutationKey: `reverse-payment:${validated.paymentId}`,
      operation: 'reverse_payment',
      preClient: pre.client,
      getContextChangeFallback: () => {
        if (!paymentCommitConfirmed && reversedAllocCount > 0) {
          return {
            ok: false,
            error: buildContextChangePartialError(),
            category: 'unknown',
            outcome: 'partial',
          };
        }
        return null;
      },
      execute: async ({ propertyId, userId, epoch, client }) => {
        for (const allocId of validated.activeAllocationIds) {
          if (!isContextCurrent(epoch, propertyId, userId)) {
            if (reversedAllocCount > 0) {
              return {
                ok: false,
                error: buildContextChangePartialError(),
                category: 'unknown',
                outcome: 'partial',
              };
            }
            return {
              ok: false,
              error: 'Active property changed while reversing active allocations.',
              category: 'unknown',
              outcome: 'failed',
            };
          }

          try {
            const allocRevRes = await client.reversePaymentAllocation({
              allocationId: allocId,
              reversalReason: validated.reversalReason,
            });
            if (allocRevRes.error) {
              if (!isContextCurrent(epoch, propertyId, userId)) {
                if (reversedAllocCount > 0) {
                  return {
                    ok: false,
                    error: buildContextChangePartialError(),
                    category: 'unknown',
                    outcome: 'partial',
                  };
                }
                return {
                  ok: false,
                  error:
                    'Active property changed while reversing active allocations.',
                  category: 'unknown',
                  outcome: 'failed',
                };
              }
              throw allocRevRes.error;
            }
            reversedAllocCount += 1;
            if (!isContextCurrent(epoch, propertyId, userId)) {
              return {
                ok: false,
                error: buildContextChangePartialError(),
                category: 'unknown',
                outcome: 'partial',
              };
            }
          } catch (allocErr) {
            if (!isContextCurrent(epoch, propertyId, userId)) {
              if (reversedAllocCount > 0) {
                return {
                  ok: false,
                  error: buildContextChangePartialError(),
                  category: 'unknown',
                  outcome: 'partial',
                };
              }
              return {
                ok: false,
                error:
                  'Active property changed while reversing active allocations.',
                category: 'unknown',
                outcome: 'failed',
              };
            }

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
                  if (!isContextCurrent(epoch, propertyId, userId)) {
                    return {
                      ok: false,
                      error: buildContextChangePartialError(),
                      category: 'unknown',
                      outcome: 'partial',
                    };
                  }
                  continue;
                }
              } catch {
                if (!isContextCurrent(epoch, propertyId, userId)) {
                  if (reversedAllocCount > 0) {
                    return {
                      ok: false,
                      error: buildContextChangePartialError(),
                      category: 'unknown',
                      outcome: 'partial',
                    };
                  }
                  return {
                    ok: false,
                    error:
                      'Active property changed while verifying allocation reversal.',
                    category: 'unknown',
                    outcome: 'failed',
                  };
                }
                if (reversedAllocCount > 0) {
                  return {
                    ok: false,
                    error: `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocations for payment ${validated.paymentId}, and verification of the next allocation failed due to a connection issue. The payment remains posted — review refreshed details before retrying.`,
                    category: 'network',
                    outcome: 'partial',
                  };
                }
                return {
                  ok: false,
                  error:
                    'Connection dropped and allocation reversal could not be confirmed before reversing the payment. Refresh payment details before retrying.',
                  category: 'network',
                  outcome: 'ambiguous',
                };
              }
            }

            if (reversedAllocCount > 0) {
              return {
                ok: false,
                error: `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocations for payment ${validated.paymentId}, then stopped before reversing the payment itself: ${mappedAllocErr.message}`,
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

        if (!isContextCurrent(epoch, propertyId, userId)) {
          if (reversedAllocCount > 0) {
            return {
              ok: false,
              error: buildContextChangePartialError(),
              category: 'unknown',
              outcome: 'partial',
            };
          }
          return {
            ok: false,
            error: 'Active property changed before reversing the payment.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        try {
          const payRevRes = await client.reverseRentPayment({
            paymentId: validated.paymentId,
            reversalReason: validated.reversalReason,
          });

          if (payRevRes.error) {
            throw payRevRes.error;
          }

          paymentCommitConfirmed = true;
        } catch (payRevErr) {
          if (!isContextCurrent(epoch, propertyId, userId)) {
            if (reversedAllocCount > 0) {
              return {
                ok: false,
                error: buildContextChangePartialError(),
                category: 'unknown',
                outcome: 'partial',
              };
            }
            return {
              ok: false,
              error: 'Active property changed while reversing the payment.',
              category: 'unknown',
              outcome: 'failed',
            };
          }

          const mappedPayErr = classifyAndMapFinancialError(
            payRevErr,
            'reverse_payment'
          );

          if (mappedPayErr.isAmbiguousNetwork) {
            throw payRevErr;
          }

          if (reversedAllocCount > 0) {
            let remainingDetail = `Payment ${validated.paymentId} remains posted — review refreshed details and complete the remaining reversal.`;
            if (
              mappedPayErr.category !== 'auth' &&
              mappedPayErr.category !== 'permission'
            ) {
              try {
                const check = await reconcilePaymentReversal(
                  client,
                  propertyId,
                  validated.paymentId
                );
                if (check.status === 'posted_with_active_allocations') {
                  remainingDetail = `${check.remainingActiveAllocationCount} active allocation(s) remain on posted payment ${validated.paymentId}. Review refreshed details and complete the remaining reversal.`;
                } else if (check.status === 'posted_no_active_allocations') {
                  remainingDetail = `0 active allocations remain, and payment ${validated.paymentId} is still posted. Retry payment reversal without repeating already-reversed allocations.`;
                }
              } catch {
                remainingDetail = `Could not confirm remaining state for payment ${validated.paymentId} after verification read failed — refresh details before retrying.`;
              }
            }

            return {
              ok: false,
              error: `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocation(s) for payment ${validated.paymentId}, but reversing the payment failed: ${mappedPayErr.message} ${remainingDetail}`,
              category: mappedPayErr.category,
              outcome: 'partial',
            };
          }

          return {
            ok: false,
            error: mappedPayErr.message,
            category: mappedPayErr.category,
            outcome: 'failed',
          };
        }

        const detail = await fetchPaymentDetailSafe({
          client,
          propertyId,
          paymentId: validated.paymentId,
          epoch,
          userId,
          methodsByCode,
        });

        return {
          ok: true,
          data: {
            paymentId: validated.paymentId,
            reversedAllocationCount: reversedAllocCount,
            detail,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({
        propertyId,
        userId,
        epoch,
        client,
      }) => {
        try {
          const check = await reconcilePaymentReversal(
            client,
            propertyId,
            validated.paymentId
          );

          if (check.status === 'reversed') {
            paymentCommitConfirmed = true;
            const detail = await fetchPaymentDetailSafe({
              client,
              propertyId,
              paymentId: validated.paymentId,
              epoch,
              userId,
              methodsByCode,
            });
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

          if (check.status === 'posted_with_active_allocations') {
            if (reversedAllocCount > 0) {
              return {
                ok: false,
                error: `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocation(s) for payment ${validated.paymentId}, and ${check.remainingActiveAllocationCount} active allocation(s) remain on the still-posted payment after connection drop. Review refreshed details and complete the remaining reversal.`,
                category: 'network',
                outcome: 'partial',
              };
            }
            return {
              ok: false,
              error: `Connection dropped while reversing payment ${validated.paymentId}. The payment is still posted with ${check.remainingActiveAllocationCount} active allocation(s) — financial records have been refreshed.`,
              category: 'network',
              outcome: 'ambiguous',
            };
          }

          if (reversedAllocCount > 0) {
            return {
              ok: false,
              error:
                check.status === 'posted_no_active_allocations'
                  ? `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocation(s) for payment ${validated.paymentId}, but the payment itself is still posted after connection drop. Complete the remaining payment reversal without repeating already-reversed allocations.`
                  : `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocation(s) for payment ${validated.paymentId}, but payment status could not be confirmed after connection drop.`,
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
                ? `Reversed ${reversedAllocCount} of ${totalActiveCount} active allocation(s) for payment ${validated.paymentId}, but payment reversal status could not be confirmed after a verification read error.`
                : 'Connection dropped and payment reversal could not be confirmed. Refresh payment records before retrying.',
            category: 'network',
            outcome: reversedAllocCount > 0 ? 'partial' : 'ambiguous',
          };
        }
      },
    });
  }

  async function recordReplacementPayment(
    input: RecordReplacementPaymentInput,
    replaceOptions?: RecordReplacementPaymentOptions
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
    preparingRecordMutation = true;
    let delegatedToRunMutation = false;

    try {
      const hydrationCheck = await ensureReplacementHydratedForCurrentContext(
        pre.epoch,
        pre.userId,
        pre.propertyId
      );
      if (!hydrationCheck.ok) {
        emitMutationState({ actionError: hydrationCheck.error });
        return {
          ok: false,
          error: hydrationCheck.error,
          category: 'unknown',
          outcome:
            pendingReplacementIntent?.propertyId === pre.propertyId &&
            pendingReplacementIntent.isAmbiguousUnresolved
              ? 'ambiguous'
              : 'failed',
        };
      }

      if (
        pendingReplacementIntent &&
        pendingReplacementIntent.isAmbiguousUnresolved &&
        pendingReplacementIntent.propertyId === pre.propertyId &&
        pendingReplacementIntent.userId === pre.userId &&
        pendingReplacementIntent.supersedesPaymentId !== trimmedSupersededId
      ) {
        const msg =
          'A previous replacement payment submission still has an unconfirmed status. Verify its status or retry the exact original details before starting another replacement.';
        emitMutationState({ actionError: msg });
        return {
          ok: false,
          error: msg,
          category: 'idempotency_conflict',
          outcome: 'failed',
        };
      }

      const hasAllocations = Boolean(
        input.allocations && input.allocations.length > 0
      );

      let methodsByCode: Map<string, PaymentMethodRecord>;
      let supersededPayment: PersistedPayment | null = null;
      let supersededAllocs: PersistedPaymentAllocation[] = [];
      let supersedingPaymentRow: PersistedPayment | null = null;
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
            error:
              'Active property changed while preparing replacement payment.',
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
        if (
          existingSupersedingRes.data &&
          existingSupersedingRes.data.property_id === pre.propertyId
        ) {
          supersedingExists = true;
          supersedingPaymentRow = mapPaymentRecord(existingSupersedingRes.data);
        }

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
          outcome:
            pendingReplacementIntent?.propertyId === pre.propertyId &&
            pendingReplacementIntent.isAmbiguousUnresolved
              ? 'ambiguous'
              : 'failed',
        };
      }

      const isSameUnresolvedParent = Boolean(
        pendingReplacementIntent &&
          pendingReplacementIntent.isAmbiguousUnresolved &&
          pendingReplacementIntent.propertyId === pre.propertyId &&
          pendingReplacementIntent.userId === pre.userId &&
          pendingReplacementIntent.supersedesPaymentId === trimmedSupersededId
      );

      // When retrying an unresolved ambiguous replacement for this exact parent, allow
      // payload normalization even if the replacement actually committed on the server,
      // so reconciliation can match or report conflict cleanly.
      const todayIst = (options.getTodayIst ?? getTodayIndianIsoDate)();
      const validation = validateReplacementPaymentInput(input, {
        propertyId: pre.propertyId,
        supersededPayment,
        supersededAllocations: supersededAllocs,
        supersedingPaymentExists: isSameUnresolvedParent
          ? false
          : supersedingExists,
        methodsByCode,
        periodsById,
        existingPeriodAllocations: existingPeriodAllocs,
        todayIst,
      });

      if (!validation.isValid) {
        if (!isSameUnresolvedParent && supersedingExists && supersedingPaymentRow) {
          void refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
        }
        return {
          ok: false,
          error: validation.summaryError,
          category: 'validation',
          outcome: 'failed',
        };
      }

      const validated = validation.value;
      const signature = createCanonicalReplacementPayloadSignature({
        supersedesPaymentId: validated.supersedesPaymentId,
        paymentDate: validated.paymentDate,
        amountPaise: validated.amountPaise,
        paymentMethodCode: validated.paymentMethodCode,
        reference: validated.reference,
        notes: validated.notes,
        allocations: validated.allocations,
      });

      if (
        pendingReplacementIntent &&
        pendingReplacementIntent.isAmbiguousUnresolved &&
        pendingReplacementIntent.propertyId === pre.propertyId &&
        pendingReplacementIntent.userId === pre.userId &&
        pendingReplacementIntent.signature !== signature
      ) {
        const msg =
          'A previous replacement payment submission still has an unconfirmed status. Verify its status or retry the exact original details before starting another replacement.';
        emitMutationState({ actionError: msg });
        return {
          ok: false,
          error: msg,
          category: 'idempotency_conflict',
          outcome: 'failed',
        };
      }

      const isRetryingUnresolvedAmbiguousSamePayload = Boolean(
        pendingReplacementIntent &&
          pendingReplacementIntent.isAmbiguousUnresolved &&
          pendingReplacementIntent.propertyId === pre.propertyId &&
          pendingReplacementIntent.userId === pre.userId &&
          pendingReplacementIntent.signature === signature
      );

      if (
        !pendingReplacementIntent ||
        pendingReplacementIntent.propertyId !== pre.propertyId ||
        pendingReplacementIntent.userId !== pre.userId ||
        pendingReplacementIntent.signature !== signature
      ) {
        const nowIso = getNowIso();
        pendingReplacementIntent = {
          userId: pre.userId,
          propertyId: pre.propertyId,
          supersedesPaymentId: validated.supersedesPaymentId,
          tenantId: supersededPayment?.tenantId ?? '',
          stayId: supersededPayment?.stayId ?? '',
          signature,
          isAmbiguousUnresolved: false,
          createdAt: nowIso,
          updatedAt: nowIso,
          ambiguousAt: null,
          payload: {
            supersedesPaymentId: validated.supersedesPaymentId,
            paymentDate: validated.paymentDate,
            amountPaise: validated.amountPaise,
            paymentMethodCode: validated.paymentMethodCode,
            reference: validated.reference,
            notes: validated.notes,
            allocations: validated.allocations,
          },
        };
      }

      if (pendingStorage) {
        const writeRes = await writePendingReplacementPayment(
          pendingStorage,
          buildPersistedRecordFromPendingReplacement(
            pendingReplacementIntent,
            isRetryingUnresolvedAmbiguousSamePayload ? 'ambiguous' : 'in_flight'
          )
        );
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error:
              'Active property changed while securing replacement recovery lock.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
        if (!writeRes.ok) {
          if (!isRetryingUnresolvedAmbiguousSamePayload) {
            pendingReplacementIntent = null;
          }
          replacementPersistenceError = writeRes.error;
          emitMutationState({ actionError: writeRes.error });
          return {
            ok: false,
            error: writeRes.error,
            category: 'unknown',
            outcome: isRetryingUnresolvedAmbiguousSamePayload
              ? 'ambiguous'
              : 'failed',
          };
        }
        replacementPersistenceError = null;
      }

      const activeSignature = pendingReplacementIntent.signature;
      const targetStayId = supersededPayment?.stayId ?? '';
      void replaceOptions;

      delegatedToRunMutation = true;
      preparingRecordMutation = false;

      const reconcileReplacementOutcome = async (ctx: {
        propertyId: string;
        userId: string;
        epoch: number;
        client: PaymentDbClientLike;
      }): Promise<PaymentActionResult<ReplacementPaymentMutationResult>> => {
        try {
          const check = await reconcileReplacementPayment(
            ctx.client,
            ctx.propertyId,
            {
              supersedesPaymentId: validated.supersedesPaymentId,
              paymentDate: validated.paymentDate,
              amountPaise: validated.amountPaise,
              paymentMethodCode: validated.paymentMethodCode,
              reference: validated.reference,
              notes: validated.notes,
              allocations: validated.allocations,
            }
          );

          if (check.status === 'matched') {
            activeReplacementConflict = null;
            await clearPendingReplacementAfterResolution(
              ctx.propertyId,
              ctx.userId,
              activeSignature
            );
            const detail = await fetchPaymentDetailSafe({
              client: ctx.client,
              propertyId: ctx.propertyId,
              paymentId: check.paymentId,
              epoch: ctx.epoch,
              userId: ctx.userId,
              methodsByCode,
            });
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
            const msg =
              'Another replacement payment already supersedes this reversed payment with different details. Payment records have been refreshed — inspect the existing replacement before taking further action.';
            activeReplacementConflict = buildReplacementConflictInfo({
              propertyId: ctx.propertyId,
              supersedesPaymentId: validated.supersedesPaymentId,
              stayId: targetStayId,
              existingPaymentId: check.existingPaymentId,
              existingPayment: check.existingPayment,
              message: msg,
            });
            await clearPendingReplacementAfterResolution(
              ctx.propertyId,
              ctx.userId,
              activeSignature
            );
            return {
              ok: false,
              error: msg,
              category: 'already_superseded',
              outcome: 'failed',
            };
          }

          await markPendingReplacementAsAmbiguousAndPersist(
            ctx.propertyId,
            ctx.userId,
            activeSignature
          );

          return {
            ok: false,
            error:
              'Connection was interrupted before confirmation was received. Keep this recovery lock active and verify status or retry with the exact same details.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          await markPendingReplacementAsAmbiguousAndPersist(
            ctx.propertyId,
            ctx.userId,
            activeSignature
          );

          return {
            ok: false,
            error:
              'Connection was interrupted and the replacement payment could not be confirmed. Verify status or refresh payment records before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      };

      const mutationPromise =
        runPaymentMutation<ReplacementPaymentMutationResult>({
          mutationKey: `replace-payment:${validated.supersedesPaymentId}`,
          operation: 'replace_payment',
          preClient: pre.client,
          execute: async ({ propertyId, userId, epoch, client }) => {
            if (isRetryingUnresolvedAmbiguousSamePayload) {
              const preCheck = await reconcileReplacementPayment(
                client,
                propertyId,
                {
                  supersedesPaymentId: validated.supersedesPaymentId,
                  paymentDate: validated.paymentDate,
                  amountPaise: validated.amountPaise,
                  paymentMethodCode: validated.paymentMethodCode,
                  reference: validated.reference,
                  notes: validated.notes,
                  allocations: validated.allocations,
                }
              );
              if (preCheck.status === 'matched') {
                activeReplacementConflict = null;
                await clearPendingReplacementAfterResolution(
                  propertyId,
                  userId,
                  activeSignature
                );
                const detail = await fetchPaymentDetailSafe({
                  client,
                  propertyId,
                  paymentId: preCheck.paymentId,
                  epoch,
                  userId,
                  methodsByCode,
                });
                return {
                  ok: true,
                  data: {
                    paymentId: preCheck.paymentId,
                    supersededPaymentId: validated.supersedesPaymentId,
                    detail,
                  },
                  reconciled: true,
                };
              }
              if (preCheck.status === 'conflict') {
                const msg =
                  'Another replacement payment already supersedes this reversed payment with different details. Payment records have been refreshed — inspect the existing replacement before taking further action.';
                activeReplacementConflict = buildReplacementConflictInfo({
                  propertyId,
                  supersedesPaymentId: validated.supersedesPaymentId,
                  stayId: targetStayId,
                  existingPaymentId: preCheck.existingPaymentId,
                  existingPayment: preCheck.existingPayment,
                  message: msg,
                });
                await clearPendingReplacementAfterResolution(
                  propertyId,
                  userId,
                  activeSignature
                );
                return {
                  ok: false,
                  error: msg,
                  category: 'already_superseded',
                  outcome: 'failed',
                };
              }
            }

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
              const mapped = classifyAndMapFinancialError(
                rpcRes.error,
                'replace_payment'
              );
              if (mapped.category === 'already_superseded') {
                return reconcileReplacementOutcome({
                  propertyId,
                  userId,
                  epoch,
                  client,
                });
              }
              if (mapped.isAmbiguousNetwork || mapped.category === 'unknown') {
                await markPendingReplacementAsAmbiguousAndPersist(
                  propertyId,
                  userId,
                  activeSignature
                );
              } else {
                // Pre-commit terminal domain rejection from the database transaction.
                await clearPendingReplacementAfterResolution(
                  propertyId,
                  userId,
                  activeSignature
                );
              }
              throw rpcRes.error;
            }

            if (!rpcRes.data || !isValidUuid(rpcRes.data)) {
              await markPendingReplacementAsAmbiguousAndPersist(
                propertyId,
                userId,
                activeSignature
              );
              return {
                ok: false,
                error:
                  'Replacement payment did not return a valid payment identifier. Verify status before retrying.',
                category: 'unknown',
                outcome: 'ambiguous',
              };
            }

            activeReplacementConflict = null;
            await clearPendingReplacementAfterResolution(
              propertyId,
              userId,
              activeSignature
            );
            const newPaymentId = rpcRes.data.trim();
            const detail = await fetchPaymentDetailSafe({
              client,
              propertyId,
              paymentId: newPaymentId,
              epoch,
              userId,
              methodsByCode,
            });

            return {
              ok: true,
              data: {
                paymentId: newPaymentId,
                supersededPaymentId: validated.supersedesPaymentId,
                detail,
              },
            };
          },
          reconcileOnAmbiguousNetwork: reconcileReplacementOutcome,
        });

      return await mutationPromise;
    } finally {
      if (!delegatedToRunMutation) {
        preparingRecordMutation = false;
      }
    }
  }

  async function verifyPendingReplacementPayment(): Promise<
    PaymentActionResult<ReplacementPaymentMutationResult>
  > {
    const pre = checkOwnerMutationPreconditions('replace_payment');
    if (!pre.ok) {
      return pre.result;
    }

    preparingRecordMutation = true;
    let delegatedToRunMutation = false;

    try {
      if (pendingStorage && !pendingReplacementIntent?.isAmbiguousUnresolved) {
        const hydrationCheck = await ensureReplacementHydratedForCurrentContext(
          pre.epoch,
          pre.userId,
          pre.propertyId
        );
        if (!hydrationCheck.ok) {
          emitMutationState({ actionError: hydrationCheck.error });
          return {
            ok: false,
            error: hydrationCheck.error,
            category: 'unknown',
            outcome: 'failed',
          };
        }
      } else if (
        pendingStorage &&
        hydrationReplacementStatus === 'hydrating' &&
        activeHydrationPromise
      ) {
        await activeHydrationPromise;
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error:
              'Active property changed while verifying pending replacement.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
      }

      const pending = pendingReplacementIntent;
      if (
        !pending ||
        !pending.isAmbiguousUnresolved ||
        pending.propertyId !== pre.propertyId ||
        pending.userId !== pre.userId
      ) {
        return {
          ok: false,
          error:
            'No unconfirmed replacement payment submission is pending verification.',
          category: 'validation',
          outcome: 'failed',
        };
      }

      delegatedToRunMutation = true;
      preparingRecordMutation = false;

      const mutationPromise =
        runPaymentMutation<ReplacementPaymentMutationResult>({
          mutationKey: `verify-replacement:${pending.supersedesPaymentId}`,
          operation: 'replace_payment',
          preClient: pre.client,
          initialIsReconciling: true,
          execute: async ({ propertyId, userId, epoch, client }) => {
            const check = await reconcileReplacementPayment(client, propertyId, {
              supersedesPaymentId: pending.supersedesPaymentId,
              paymentDate: pending.payload.paymentDate,
              amountPaise: pending.payload.amountPaise,
              paymentMethodCode: pending.payload.paymentMethodCode,
              reference: pending.payload.reference,
              notes: pending.payload.notes,
              allocations: pending.payload.allocations,
            });

            if (check.status === 'matched') {
              activeReplacementConflict = null;
              await clearPendingReplacementAfterResolution(
                propertyId,
                userId,
                pending.signature
              );
              const detail = await fetchPaymentDetailSafe({
                client,
                propertyId,
                paymentId: check.paymentId,
                epoch,
                userId,
              });
              return {
                ok: true,
                data: {
                  paymentId: check.paymentId,
                  supersededPaymentId: pending.supersedesPaymentId,
                  detail,
                },
                reconciled: true,
              };
            }

            if (check.status === 'conflict') {
              const msg =
                'Another replacement payment already supersedes this reversed payment with different details. Payment records have been refreshed — inspect the existing replacement before taking further action.';
              activeReplacementConflict = buildReplacementConflictInfo({
                propertyId,
                supersedesPaymentId: pending.supersedesPaymentId,
                stayId: pending.stayId,
                existingPaymentId: check.existingPaymentId,
                existingPayment: check.existingPayment,
                message: msg,
              });
              await clearPendingReplacementAfterResolution(
                propertyId,
                userId,
                pending.signature
              );
              return {
                ok: false,
                error: msg,
                category: 'already_superseded',
                outcome: 'failed',
              };
            }

            await refreshLoadedViewsSafe(epoch, propertyId, userId);
            return {
              ok: false,
              error:
                'Checked server ledger: no replacement payment was found for this parent payment yet. The original submission may still complete, so keep this recovery lock active and verify status again or retry with the exact same details.',
              category: 'network',
              outcome: 'ambiguous',
            };
          },
        });

      return await mutationPromise;
    } finally {
      if (!delegatedToRunMutation) {
        preparingRecordMutation = false;
      }
    }
  }

  function clearPendingAmbiguousReplacement(): void {
    if (disposed) {
      return;
    }
    // Fail-closed: never discard an unresolved ambiguous replacement lock on the client.
    if (pendingReplacementIntent?.isAmbiguousUnresolved) {
      return;
    }
    pendingReplacementIntent = null;
    emitMutationState({
      actionError: null,
      lastOutcome:
        state.mutation.lastOutcome === 'ambiguous'
          ? null
          : state.mutation.lastOutcome,
    });
  }

  function dismissReplacementConflict(): void {
    if (disposed) {
      return;
    }
    activeReplacementConflict = null;
    emitMutationState({
      actionError: null,
    });
  }

  async function retryPendingReplacementStorage(): Promise<
    PaymentActionResult<UnresolvedAmbiguousReplacementInfo | null>
  > {
    if (disposed) {
      return {
        ok: false,
        error: 'Payment manager is no longer active.',
        category: 'unknown',
        outcome: 'failed',
      };
    }
    if (!activeUserId || !activePropertyId) {
      return {
        ok: false,
        error:
          'Active property context is required before checking replacement recovery storage.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const res = await ensureReplacementHydratedForCurrentContext(
      accessEpoch,
      activeUserId,
      activePropertyId
    );
    if (!res.ok) {
      emitMutationState({ actionError: res.error });
      return {
        ok: false,
        error: res.error,
        category: 'unknown',
        outcome: 'failed',
      };
    }
    emitMutationState({ actionError: null });
    return {
      ok: true,
      data: getUnresolvedAmbiguousReplacementSnapshot(),
    };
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
    auditLoadMoreInFlight = false;
    preparingRecordMutation = false;
    activeHydrationPromise = null;
    activeHydrationTag = null;
    pendingRecordIdempotency = null;
    pendingReplacementIntent = null;
    activeIdempotencyConflict = null;
    activeReplacementConflict = null;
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
    loadPropertyAuditHistory,
    refreshPropertyAuditHistory,
    loadMorePropertyAuditHistory,
    clearPropertyAuditHistory,
    refreshLoadedFinancialViews,
    recordRentPayment,
    verifyPendingRentPayment,
    clearPendingAmbiguousPayment,
    dismissIdempotencyConflict,
    retryPendingPaymentStorage,
    allocatePaymentToPeriod,
    reversePaymentAllocation,
    reverseRentPayment,
    recordReplacementPayment,
    verifyPendingReplacementPayment,
    clearPendingAmbiguousReplacement,
    dismissReplacementConflict,
    retryPendingReplacementStorage,
    clearActionError,
    dispose,
  };
}
