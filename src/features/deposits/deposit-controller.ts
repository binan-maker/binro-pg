import type { PropertyInvalidationDomain } from '@/features/access/property-invalidation';
import type { PaymentMethodRecord } from '@/features/payments/types';
import { isValidUuid } from '@/features/payments/validation';

import { computePropertyDepositSummaryTotals } from './balance';
import { classifyAndMapDepositError } from './errors';
import {
  type PersistedPendingDepositReceiptRecord,
  clearPendingDepositReceipt,
  readPendingDepositReceipt,
  writePendingDepositReceipt,
} from './pending-receipt-storage';
import {
  DEFAULT_DEPOSIT_OVERVIEW_PAGE_SIZE,
  DEFAULT_DEPOSIT_TRANSACTIONS_PAGE_SIZE,
  fetchActiveStaysWithoutDeposit,
  fetchDepositDetailBundle,
  fetchDepositPaymentMethods,
  fetchDepositTransactionHistoryPage,
  fetchPropertyDepositsOverviewPage,
  fetchStayDepositBundle,
  mapDepositTransactionRow,
  mapSecurityDepositRow,
  reconcileCreatedDepositByStay,
  reconcileDepositReceiptByIdempotencyKey,
  reconcileDepositSettlement,
  reconcileDepositTransactionReversal,
} from './repository';
import type {
  CreateSecurityDepositInput,
  DepositAccessSyncInput,
  DepositActionResult,
  DepositChangedMeta,
  DepositControllerOptions,
  DepositDbClientLike,
  DepositDetailState,
  DepositMutationState,
  DepositOverviewState,
  DepositSnapshot,
  DepositStatusFilter,
  DepositTransactionStatusFilter,
  DepositTransactionTypeFilter,
  NormalizedCreateSecurityDepositInput,
  NormalizedRecordDepositDeductionInput,
  NormalizedRecordDepositReceiptInput,
  NormalizedRecordDepositRefundInput,
  PersistedDepositTransaction,
  PersistedSecurityDeposit,
  PropertyDepositSummaryTotals,
  RecordDepositDeductionInput,
  RecordDepositReceiptInput,
  RecordDepositRefundInput,
  ReverseDepositTransactionInput,
  SettleSecurityDepositInput,
  StayDepositSectionState,
  StayWithoutDepositOption,
  UnresolvedAmbiguousDepositReceipt,
} from './types';
import {
  createCanonicalDepositReceiptSignature,
  generateDepositReceiptIdempotencyKey,
  validateCreateDepositInput,
  validateRecordDepositDeductionInput,
  validateRecordDepositReceiptInput,
  validateRecordDepositRefundInput,
  validateReverseDepositTransactionInput,
  validateSettleDepositInput,
} from './validation';

const EMPTY_SUMMARY_TOTALS: PropertyDepositSummaryTotals = {
  openCount: 0,
  settledCount: 0,
  totalDepositsCount: 0,
  totalExpectedPaise: 0,
  totalHeldBalancePaise: 0,
  totalReceiptsPaise: 0,
  totalDeductionsPaise: 0,
  totalRefundsPaise: 0,
  openWithPositiveHeldCount: 0,
  openWithZeroHeldCount: 0,
  isTruncated: false,
};

function createInitialOverviewState(
  propertyId: string | null
): DepositOverviewState {
  return {
    propertyId,
    loadStatus: 'idle',
    isRefreshing: false,
    isLoadingMore: false,
    loadError: null,
    loadErrorSource: null,
    statusFilter: 'all',
    items: [],
    hasMore: false,
    nextOffset: 0,
    summary: EMPTY_SUMMARY_TOTALS,
  };
}

function createInitialDetailState(
  propertyId: string | null,
  depositId: string | null = null
): DepositDetailState {
  return {
    propertyId,
    depositId,
    loadStatus: 'idle',
    isRefreshing: false,
    isLoadingMoreTransactions: false,
    loadError: null,
    typeFilter: 'all',
    statusFilter: 'all',
    bundle: null,
    visibleTransactions: [],
    hasMoreTransactions: false,
    nextTransactionOffset: 0,
  };
}

function createInitialStayDepositState(
  propertyId: string | null,
  stayId: string | null = null
): StayDepositSectionState {
  return {
    propertyId,
    stayId,
    loadStatus: 'idle',
    isRefreshing: false,
    loadError: null,
    deposit: null,
    balance: null,
    transactions: [],
    methodsByCode: {},
  };
}

function createInitialMutationState(): DepositMutationState {
  return {
    activeOperation: null,
    isMutating: false,
    isReconciling: false,
    isHydratingPendingReceipt: false,
    persistenceError: null,
    actionError: null,
    actionErrorCategory: null,
    lastOutcome: null,
    unresolvedAmbiguousReceipt: null,
    unresolvedAmbiguousNonIdempotentTxn: null,
    receiptConflict: null,
  };
}

function toUnresolvedReceipt(
  record: PersistedPendingDepositReceiptRecord
): UnresolvedAmbiguousDepositReceipt {
  return {
    propertyId: record.propertyId,
    depositId: record.depositId,
    idempotencyKey: record.idempotencyKey,
    signature: record.signature,
    transactionDate: record.transactionDate,
    amountPaise: record.amountPaise,
    paymentMethodCode: record.paymentMethodCode,
    reference: record.reference,
    reason: record.reason,
    createdAt: record.createdAt,
    ambiguousAt: record.ambiguousAt,
  };
}

export interface DepositController {
  getSnapshot(): DepositSnapshot;
  subscribe(listener: () => void): () => void;
  syncAccess(access: DepositAccessSyncInput): void;
  dispose(): void;
  clearActionError(): void;
  dismissReceiptConflict(): void;
  dismissNonIdempotentAmbiguityWarning(): void;
  retryPendingReceiptStorage(): Promise<void>;
  loadPaymentMethods(force?: boolean): Promise<PaymentMethodRecord[]>;
  loadPropertyDeposits(options?: {
    statusFilter?: DepositStatusFilter;
  }): Promise<void>;
  refreshPropertyDeposits(): Promise<void>;
  loadMorePropertyDeposits(): Promise<void>;
  loadDepositDetail(depositId: string): Promise<void>;
  refreshDepositDetail(): Promise<void>;
  setDepositTransactionFilters(filters: {
    typeFilter?: DepositTransactionTypeFilter;
    statusFilter?: DepositTransactionStatusFilter;
  }): Promise<void>;
  loadMoreDepositTransactions(): Promise<void>;
  clearDepositDetail(): void;
  loadStayDeposit(stayId: string): Promise<void>;
  refreshStayDeposit(): Promise<void>;
  clearStayDeposit(): void;
  refreshLoadedViewsAfterExternalChange(): Promise<void>;
  loadActiveStaysWithoutDeposit(): Promise<
    DepositActionResult<StayWithoutDepositOption[]>
  >;
  createSecurityDeposit(
    input: CreateSecurityDepositInput
  ): Promise<DepositActionResult<PersistedSecurityDeposit>>;
  recordDepositReceipt(
    input: RecordDepositReceiptInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>>;
  verifyPendingDepositReceipt(options?: {
    allowSubmitWithSameKey?: boolean;
  }): Promise<DepositActionResult<PersistedDepositTransaction | null>>;
  recordDepositDeduction(
    input: RecordDepositDeductionInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>>;
  recordDepositRefund(
    input: RecordDepositRefundInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>>;
  reverseDepositTransaction(
    input: ReverseDepositTransactionInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>>;
  settleSecurityDeposit(
    input: SettleSecurityDepositInput
  ): Promise<DepositActionResult<PersistedSecurityDeposit>>;
}

export function createDepositController(
  options: DepositControllerOptions
): DepositController {
  const listeners = new Set<() => void>();
  const nowFn = options.now ?? (() => new Date().toISOString());
  const generateKeyFn =
    options.generateIdempotencyKey ?? generateDepositReceiptIdempotencyKey;

  let disposed = false;
  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activeRole: 'owner' | 'warden' | null = null;
  let activePropertyStatus: string | null = null;
  let accessEpoch = 0;

  let activeMutationToken: symbol | null = null;
  let overviewLoadSeq = 0;
  let detailLoadSeq = 0;
  let detailTxnFilterSeq = 0;
  let stayLoadSeq = 0;
  let methodsLoadPromise: Promise<PaymentMethodRecord[]> | null = null;

  let snapshot: DepositSnapshot = {
    propertyId: null,
    methods: [],
    methodsLoadStatus: 'idle',
    methodsLoadError: null,
    overview: createInitialOverviewState(null),
    detail: createInitialDetailState(null),
    stayDeposit: createInitialStayDepositState(null),
    mutation: createInitialMutationState(),
    depositsChangeVersion: 0,
  };

  function emit(patch: Partial<DepositSnapshot>) {
    if (disposed) {
      return;
    }
    snapshot = { ...snapshot, ...patch };
    for (const listener of Array.from(listeners)) {
      try {
        listener();
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  function updateOverview(patch: Partial<DepositOverviewState>) {
    emit({ overview: { ...snapshot.overview, ...patch } });
  }

  function updateDetail(patch: Partial<DepositDetailState>) {
    emit({ detail: { ...snapshot.detail, ...patch } });
  }

  function updateStayDeposit(patch: Partial<StayDepositSectionState>) {
    emit({ stayDeposit: { ...snapshot.stayDeposit, ...patch } });
  }

  function updateMutation(patch: Partial<DepositMutationState>) {
    emit({ mutation: { ...snapshot.mutation, ...patch } });
  }

  function isContextCurrent(
    epoch: number,
    propertyId: string,
    userId: string
  ): boolean {
    return (
      !disposed &&
      accessEpoch === epoch &&
      activePropertyId === propertyId &&
      activeUserId === userId
    );
  }

  function checkReadPreconditions():
    | {
        ok: true;
        propertyId: string;
        userId: string;
        role: 'owner' | 'warden';
        epoch: number;
        client: DepositDbClientLike;
      }
    | { ok: false; error: string } {
    if (disposed) {
      return { ok: false, error: 'Deposit controller is no longer active.' };
    }
    if (
      !activeUserId ||
      !activePropertyId ||
      !activeRole ||
      activePropertyStatus !== 'active'
    ) {
      return {
        ok: false,
        error: 'Active property access is required to view security deposits.',
      };
    }
    const clientRes = options.resolveClient();
    if (!clientRes.ok) {
      return { ok: false, error: clientRes.message };
    }
    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      role: activeRole,
      epoch: accessEpoch,
      client: clientRes.client,
    };
  }

  function checkMutationPreconditions():
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
        client: DepositDbClientLike;
      }
    | { ok: false; result: DepositActionResult<never> } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Deposit controller is no longer active.',
          category: 'unknown',
          outcome: 'failed',
        },
      };
    }
    if (!activeUserId || !activePropertyId) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Select an active property before managing security deposits.',
          category: 'permission',
          outcome: 'failed',
        },
      };
    }
    if (activeRole !== 'owner' || activePropertyStatus !== 'active') {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Only the owner of an active property can create, modify, reverse, or settle security deposits.',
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
            'Another security deposit operation is already in progress. Please wait for it to finish.',
          category: 'concurrency',
          outcome: 'rejected_in_flight',
        },
      };
    }
    const clientRes = options.resolveClient();
    if (!clientRes.ok) {
      return {
        ok: false,
        result: {
          ok: false,
          error: clientRes.message,
          category: 'config',
          outcome: 'failed',
        },
      };
    }
    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      epoch: accessEpoch,
      client: clientRes.client,
    };
  }

  async function notifyDepositsChangedSafe(
    epoch: number,
    propertyId: string,
    userId: string,
    meta: DepositChangedMeta
  ): Promise<void> {
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }

    emit({
      depositsChangeVersion: snapshot.depositsChangeVersion + 1,
    });

    if (options.onDepositsChanged) {
      try {
        await options.onDepositsChanged(meta);
      } catch {
        // Isolate callback errors
      }
    }

    if (
      options.invalidationBus &&
      isContextCurrent(epoch, propertyId, userId) &&
      (meta.reason === 'confirmed' || meta.reason === 'reconciled')
    ) {
      const domains: readonly PropertyInvalidationDomain[] = [
        'deposits',
        'stays',
        'tenants',
        'payments',
        'home',
      ];
      options.invalidationBus.publish({
        propertyId,
        userId,
        source: 'deposits',
        domains,
        reason: meta.reason,
        mutationKey: meta.mutationKey,
      });
    }
  }

  async function hydratePendingReceipt(
    epoch: number,
    userId: string,
    propertyId: string
  ): Promise<void> {
    if (!options.pendingReceiptStorage) {
      return;
    }
    if (activeRole !== 'owner' || activePropertyStatus !== 'active') {
      return;
    }
    updateMutation({
      isHydratingPendingReceipt: true,
      persistenceError: null,
    });

    const readRes = await readPendingDepositReceipt(
      options.pendingReceiptStorage,
      userId,
      propertyId
    );
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }

    if (readRes.status === 'empty') {
      updateMutation({
        isHydratingPendingReceipt: false,
        persistenceError: null,
        unresolvedAmbiguousReceipt: null,
      });
      return;
    }

    if (readRes.status === 'corrupt' || readRes.status === 'storage_error') {
      updateMutation({
        isHydratingPendingReceipt: false,
        persistenceError: readRes.error,
      });
      return;
    }

    updateMutation({
      isHydratingPendingReceipt: false,
      persistenceError: null,
      unresolvedAmbiguousReceipt: toUnresolvedReceipt(readRes.record),
    });
  }

  async function refreshLoadedViews(
    epoch: number,
    propertyId: string,
    userId: string,
    preferredDepositId?: string
  ): Promise<void> {
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    const tasks: Promise<unknown>[] = [];

    if (
      snapshot.overview.propertyId === propertyId &&
      snapshot.overview.loadStatus !== 'idle'
    ) {
      tasks.push(refreshPropertyDeposits());
    }

    const detailDepositId =
      snapshot.detail.propertyId === propertyId &&
      snapshot.detail.depositId &&
      snapshot.detail.loadStatus !== 'idle'
        ? snapshot.detail.depositId
        : preferredDepositId && snapshot.detail.depositId === preferredDepositId
          ? preferredDepositId
          : null;

    if (detailDepositId) {
      tasks.push(loadDepositDetailInternal(detailDepositId, true));
    }

    if (
      snapshot.stayDeposit.propertyId === propertyId &&
      snapshot.stayDeposit.stayId &&
      snapshot.stayDeposit.loadStatus !== 'idle'
    ) {
      tasks.push(refreshStayDeposit());
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }

  async function loadPaymentMethods(
    force: boolean = false
  ): Promise<PaymentMethodRecord[]> {
    if (!force && snapshot.methodsLoadStatus === 'ready' && snapshot.methods.length > 0) {
      return snapshot.methods;
    }
    if (!force && methodsLoadPromise) {
      return methodsLoadPromise;
    }

    const pre = checkReadPreconditions();
    if (!pre.ok) {
      emit({
        methodsLoadStatus: 'error',
        methodsLoadError: pre.error,
      });
      return [];
    }

    const { epoch, propertyId, userId, client } = pre;
    emit({
      methodsLoadStatus:
        snapshot.methods.length > 0 ? snapshot.methodsLoadStatus : 'loading',
      methodsLoadError: null,
    });

    const run = (async () => {
      try {
        const list = await fetchDepositPaymentMethods(client);
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return [];
        }
        emit({
          methods: list,
          methodsLoadStatus: 'ready',
          methodsLoadError: null,
        });
        return list;
      } catch (err) {
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return [];
        }
        emit({
          methodsLoadStatus: 'error',
          methodsLoadError: classifyAndMapDepositError(
            err,
            'load_payment_methods'
          ).message,
        });
        return [];
      } finally {
        methodsLoadPromise = null;
      }
    })();

    methodsLoadPromise = run;
    return run;
  }

  async function loadPropertyDepositsInternal(optionsArg: {
    statusFilter: DepositStatusFilter;
    isRefresh: boolean;
  }): Promise<void> {
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      updateOverview({
        loadStatus: 'error',
        isRefreshing: false,
        loadError: pre.error,
        loadErrorSource: optionsArg.isRefresh ? 'refresh' : 'initial',
      });
      return;
    }

    const { epoch, propertyId, userId, client } = pre;
    const seq = (overviewLoadSeq += 1);
    const hasExisting =
      snapshot.overview.propertyId === propertyId &&
      snapshot.overview.items.length > 0;

    updateOverview({
      propertyId,
      statusFilter: optionsArg.statusFilter,
      loadStatus:
        optionsArg.isRefresh && hasExisting ? snapshot.overview.loadStatus : 'loading',
      isRefreshing: optionsArg.isRefresh || hasExisting,
      isLoadingMore: false,
      loadError: null,
      loadErrorSource: null,
      ...(optionsArg.isRefresh ? {} : { items: [], hasMore: false, nextOffset: 0 }),
    });

    try {
      const page = await fetchPropertyDepositsOverviewPage(client, propertyId, {
        statusFilter: optionsArg.statusFilter,
        offset: 0,
        limit: DEFAULT_DEPOSIT_OVERVIEW_PAGE_SIZE,
        includeSummary: true,
      });

      if (!isContextCurrent(epoch, propertyId, userId) || seq !== overviewLoadSeq) {
        return;
      }

      updateOverview({
        propertyId,
        loadStatus: 'ready',
        isRefreshing: false,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        statusFilter: optionsArg.statusFilter,
        items: page.items,
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
        summary: page.summary ?? computePropertyDepositSummaryTotals({ items: page.items }),
      });
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId) || seq !== overviewLoadSeq) {
        return;
      }
      const mapped = classifyAndMapDepositError(err, 'load');
      updateOverview({
        propertyId,
        loadStatus: hasExisting && optionsArg.isRefresh ? 'ready' : 'error',
        isRefreshing: false,
        isLoadingMore: false,
        loadError: mapped.message,
        loadErrorSource: optionsArg.isRefresh ? 'refresh' : 'initial',
      });
    }
  }

  async function loadPropertyDeposits(opts?: {
    statusFilter?: DepositStatusFilter;
  }): Promise<void> {
    const nextFilter = opts?.statusFilter ?? snapshot.overview.statusFilter;
    await loadPropertyDepositsInternal({
      statusFilter: nextFilter,
      isRefresh: false,
    });
  }

  async function refreshPropertyDeposits(): Promise<void> {
    await loadPropertyDepositsInternal({
      statusFilter: snapshot.overview.statusFilter,
      isRefresh: true,
    });
  }

  async function loadMorePropertyDeposits(): Promise<void> {
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return;
    }
    const { epoch, propertyId, userId, client } = pre;
    if (
      snapshot.overview.propertyId !== propertyId ||
      snapshot.overview.isRefreshing ||
      snapshot.overview.isLoadingMore ||
      !snapshot.overview.hasMore
    ) {
      return;
    }

    const seq = overviewLoadSeq;
    const statusFilter = snapshot.overview.statusFilter;
    const offset = snapshot.overview.nextOffset;

    updateOverview({
      isLoadingMore: true,
      loadError: null,
      loadErrorSource: null,
    });

    try {
      const page = await fetchPropertyDepositsOverviewPage(client, propertyId, {
        statusFilter,
        offset,
        limit: DEFAULT_DEPOSIT_OVERVIEW_PAGE_SIZE,
        includeSummary: false,
      });

      if (!isContextCurrent(epoch, propertyId, userId) || seq !== overviewLoadSeq) {
        return;
      }

      const existingIds = new Set(
        snapshot.overview.items.map((item) => item.deposit.id)
      );
      const merged = [
        ...snapshot.overview.items,
        ...page.items.filter((item) => !existingIds.has(item.deposit.id)),
      ];

      updateOverview({
        items: merged,
        hasMore: page.hasMore,
        nextOffset: page.nextOffset,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
      });
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId) || seq !== overviewLoadSeq) {
        return;
      }
      const mapped = classifyAndMapDepositError(err, 'load');
      updateOverview({
        isLoadingMore: false,
        loadError: mapped.message,
        loadErrorSource: 'load_more',
      });
    }
  }

  async function loadDepositDetailInternal(
    depositId: string,
    isRefresh: boolean
  ): Promise<void> {
    const cleanId = depositId.trim();
    if (!isValidUuid(cleanId)) {
      updateDetail({
        depositId: cleanId,
        loadStatus: 'error',
        isRefreshing: false,
        loadError: 'Invalid security deposit reference.',
        bundle: null,
        visibleTransactions: [],
        hasMoreTransactions: false,
        nextTransactionOffset: 0,
      });
      return;
    }

    const pre = checkReadPreconditions();
    if (!pre.ok) {
      updateDetail({
        depositId: cleanId,
        loadStatus: 'error',
        isRefreshing: false,
        loadError: pre.error,
      });
      return;
    }

    const { epoch, propertyId, userId, role, client } = pre;
    const seq = (detailLoadSeq += 1);
    const sameDepositLoaded =
      snapshot.detail.propertyId === propertyId &&
      snapshot.detail.depositId === cleanId &&
      snapshot.detail.bundle !== null;

    const typeFilter = sameDepositLoaded ? snapshot.detail.typeFilter : 'all';
    const statusFilter = sameDepositLoaded
      ? snapshot.detail.statusFilter
      : 'all';

    updateDetail({
      propertyId,
      depositId: cleanId,
      loadStatus: isRefresh && sameDepositLoaded ? 'ready' : 'loading',
      isRefreshing: isRefresh || sameDepositLoaded,
      isLoadingMoreTransactions: false,
      loadError: null,
      typeFilter,
      statusFilter,
      ...(sameDepositLoaded
        ? {}
        : {
            bundle: null,
            visibleTransactions: [],
            hasMoreTransactions: false,
            nextTransactionOffset: 0,
          }),
    });

    try {
      const [bundle, txnPage] = await Promise.all([
        fetchDepositDetailBundle(client, propertyId, cleanId, {
          canViewAuditReports: role === 'owner',
          methods:
            snapshot.methodsLoadStatus === 'ready'
              ? snapshot.methods
              : undefined,
        }),
        fetchDepositTransactionHistoryPage(client, propertyId, cleanId, {
          typeFilter,
          statusFilter,
          offset: 0,
          limit: DEFAULT_DEPOSIT_TRANSACTIONS_PAGE_SIZE,
        }),
      ]);

      if (!isContextCurrent(epoch, propertyId, userId) || seq !== detailLoadSeq) {
        return;
      }

      if (!bundle) {
        updateDetail({
          propertyId,
          depositId: cleanId,
          loadStatus: 'error',
          isRefreshing: false,
          loadError: 'Security deposit record not found in this property.',
          bundle: null,
          visibleTransactions: [],
          hasMoreTransactions: false,
          nextTransactionOffset: 0,
        });
        return;
      }

      const methodList = Object.values(bundle.methodsByCode);
      if (methodList.length > 0 && snapshot.methodsLoadStatus !== 'ready') {
        emit({
          methods: methodList,
          methodsLoadStatus: 'ready',
          methodsLoadError: null,
        });
      }

      updateDetail({
        propertyId,
        depositId: cleanId,
        loadStatus: 'ready',
        isRefreshing: false,
        isLoadingMoreTransactions: false,
        loadError: null,
        bundle,
        visibleTransactions: txnPage.transactions,
        hasMoreTransactions: txnPage.hasMore,
        nextTransactionOffset: txnPage.nextOffset,
      });
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId) || seq !== detailLoadSeq) {
        return;
      }
      const mapped = classifyAndMapDepositError(err, 'load');
      updateDetail({
        propertyId,
        depositId: cleanId,
        loadStatus: sameDepositLoaded && isRefresh ? 'ready' : 'error',
        isRefreshing: false,
        isLoadingMoreTransactions: false,
        loadError: mapped.message,
      });
    }
  }

  async function loadDepositDetail(depositId: string): Promise<void> {
    await loadDepositDetailInternal(depositId, false);
  }

  async function refreshDepositDetail(): Promise<void> {
    if (!snapshot.detail.depositId) {
      return;
    }
    await loadDepositDetailInternal(snapshot.detail.depositId, true);
  }

  async function setDepositTransactionFilters(filters: {
    typeFilter?: DepositTransactionTypeFilter;
    statusFilter?: DepositTransactionStatusFilter;
  }): Promise<void> {
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return;
    }
    const { epoch, propertyId, userId, client } = pre;
    const depositId = snapshot.detail.depositId;
    if (!depositId || snapshot.detail.propertyId !== propertyId) {
      return;
    }

    const nextType = filters.typeFilter ?? snapshot.detail.typeFilter;
    const nextStatus = filters.statusFilter ?? snapshot.detail.statusFilter;
    const filterSeq = (detailTxnFilterSeq += 1);

    updateDetail({
      typeFilter: nextType,
      statusFilter: nextStatus,
      isLoadingMoreTransactions: true,
      loadError: null,
    });

    try {
      const txnPage = await fetchDepositTransactionHistoryPage(
        client,
        propertyId,
        depositId,
        {
          typeFilter: nextType,
          statusFilter: nextStatus,
          offset: 0,
          limit: DEFAULT_DEPOSIT_TRANSACTIONS_PAGE_SIZE,
        }
      );

      if (
        !isContextCurrent(epoch, propertyId, userId) ||
        filterSeq !== detailTxnFilterSeq ||
        snapshot.detail.depositId !== depositId
      ) {
        return;
      }

      updateDetail({
        typeFilter: nextType,
        statusFilter: nextStatus,
        visibleTransactions: txnPage.transactions,
        hasMoreTransactions: txnPage.hasMore,
        nextTransactionOffset: txnPage.nextOffset,
        isLoadingMoreTransactions: false,
        loadError: null,
      });
    } catch (err) {
      if (
        !isContextCurrent(epoch, propertyId, userId) ||
        filterSeq !== detailTxnFilterSeq
      ) {
        return;
      }
      updateDetail({
        isLoadingMoreTransactions: false,
        loadError: classifyAndMapDepositError(err, 'load').message,
      });
    }
  }

  async function loadMoreDepositTransactions(): Promise<void> {
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return;
    }
    const { epoch, propertyId, userId, client } = pre;
    const depositId = snapshot.detail.depositId;
    if (
      !depositId ||
      snapshot.detail.propertyId !== propertyId ||
      snapshot.detail.isLoadingMoreTransactions ||
      snapshot.detail.isRefreshing ||
      !snapshot.detail.hasMoreTransactions
    ) {
      return;
    }

    const filterSeq = detailTxnFilterSeq;
    const typeFilter = snapshot.detail.typeFilter;
    const statusFilter = snapshot.detail.statusFilter;
    const offset = snapshot.detail.nextTransactionOffset;

    updateDetail({
      isLoadingMoreTransactions: true,
      loadError: null,
    });

    try {
      const page = await fetchDepositTransactionHistoryPage(
        client,
        propertyId,
        depositId,
        {
          typeFilter,
          statusFilter,
          offset,
          limit: DEFAULT_DEPOSIT_TRANSACTIONS_PAGE_SIZE,
        }
      );

      if (
        !isContextCurrent(epoch, propertyId, userId) ||
        filterSeq !== detailTxnFilterSeq ||
        snapshot.detail.depositId !== depositId
      ) {
        return;
      }

      const existingIds = new Set(
        snapshot.detail.visibleTransactions.map((t) => t.id)
      );
      const merged = [
        ...snapshot.detail.visibleTransactions,
        ...page.transactions.filter((t) => !existingIds.has(t.id)),
      ];

      updateDetail({
        visibleTransactions: merged,
        hasMoreTransactions: page.hasMore,
        nextTransactionOffset: page.nextOffset,
        isLoadingMoreTransactions: false,
      });
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return;
      }
      updateDetail({
        isLoadingMoreTransactions: false,
        loadError: classifyAndMapDepositError(err, 'load').message,
      });
    }
  }

  function clearDepositDetail(): void {
    detailLoadSeq += 1;
    detailTxnFilterSeq += 1;
    emit({ detail: createInitialDetailState(activePropertyId) });
  }

  async function loadStayDepositInternal(
    stayId: string,
    isRefresh: boolean
  ): Promise<void> {
    const cleanStayId = stayId.trim();
    if (!isValidUuid(cleanStayId)) {
      updateStayDeposit({
        stayId: cleanStayId,
        loadStatus: 'error',
        isRefreshing: false,
        loadError: 'Invalid stay identifier.',
      });
      return;
    }

    const pre = checkReadPreconditions();
    if (!pre.ok) {
      updateStayDeposit({
        stayId: cleanStayId,
        loadStatus: 'error',
        isRefreshing: false,
        loadError: pre.error,
      });
      return;
    }

    const { epoch, propertyId, userId, client } = pre;
    const seq = (stayLoadSeq += 1);
    const sameStayLoaded =
      snapshot.stayDeposit.propertyId === propertyId &&
      snapshot.stayDeposit.stayId === cleanStayId &&
      snapshot.stayDeposit.loadStatus === 'ready';

    updateStayDeposit({
      propertyId,
      stayId: cleanStayId,
      loadStatus: isRefresh && sameStayLoaded ? 'ready' : 'loading',
      isRefreshing: isRefresh || sameStayLoaded,
      loadError: null,
      ...(sameStayLoaded
        ? {}
        : { deposit: null, balance: null, transactions: [] }),
    });

    try {
      const result = await fetchStayDepositBundle(
        client,
        propertyId,
        cleanStayId,
        {
          methods:
            snapshot.methodsLoadStatus === 'ready'
              ? snapshot.methods
              : undefined,
        }
      );

      if (!isContextCurrent(epoch, propertyId, userId) || seq !== stayLoadSeq) {
        return;
      }

      updateStayDeposit({
        ...result,
        loadStatus: 'ready',
        isRefreshing: false,
        loadError: null,
      });
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId) || seq !== stayLoadSeq) {
        return;
      }
      updateStayDeposit({
        propertyId,
        stayId: cleanStayId,
        loadStatus: sameStayLoaded && isRefresh ? 'ready' : 'error',
        isRefreshing: false,
        loadError: classifyAndMapDepositError(err, 'load').message,
      });
    }
  }

  async function loadStayDeposit(stayId: string): Promise<void> {
    await loadStayDepositInternal(stayId, false);
  }

  async function refreshStayDeposit(): Promise<void> {
    if (!snapshot.stayDeposit.stayId) {
      return;
    }
    await loadStayDepositInternal(snapshot.stayDeposit.stayId, true);
  }

  function clearStayDeposit(): void {
    stayLoadSeq += 1;
    emit({ stayDeposit: createInitialStayDepositState(activePropertyId) });
  }

  async function refreshLoadedViewsAfterExternalChange(): Promise<void> {
    if (!activePropertyId || !activeUserId) {
      return;
    }
    await refreshLoadedViews(accessEpoch, activePropertyId, activeUserId);
  }

  async function loadActiveStaysWithoutDeposit(): Promise<
    DepositActionResult<StayWithoutDepositOption[]>
  > {
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return {
        ok: false,
        error: pre.error,
        category: 'permission',
        outcome: 'failed',
      };
    }

    const { epoch, propertyId, userId, client } = pre;
    try {
      const optionsList = await fetchActiveStaysWithoutDeposit(
        client,
        propertyId
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Active property context changed while loading stays.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      return { ok: true, data: optionsList };
    } catch (err) {
      const mapped = classifyAndMapDepositError(err, 'load');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function createSecurityDeposit(
    input: CreateSecurityDepositInput
  ): Promise<DepositActionResult<PersistedSecurityDeposit>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const validated = validateCreateDepositInput(input);
    if (!validated.ok) {
      updateMutation({
        actionError: validated.error,
        actionErrorCategory: 'validation',
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: validated.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const normalized: NormalizedCreateSecurityDepositInput = validated.value;
    const { epoch, propertyId, userId, client } = pre;
    const token = Symbol('create_deposit');
    activeMutationToken = token;

    updateMutation({
      activeOperation: 'create_deposit',
      isMutating: true,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
    });

    try {
      const rpcRes = await client.createSecurityDeposit({
        stayId: normalized.stayId,
        expectedAmountPaise: normalized.expectedAmountPaise,
        notes: normalized.notes,
      });

      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before confirmation finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (rpcRes.error) {
        const mapped = classifyAndMapDepositError(
          rpcRes.error,
          'create_deposit'
        );
        if (mapped.isAmbiguousNetwork) {
          return await handleCreateDepositAmbiguous(
            epoch,
            propertyId,
            userId,
            client,
            normalized
          );
        }

        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: mapped.message,
          actionErrorCategory: mapped.category,
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      const depositId = rpcRes.data;
      if (!depositId || !isValidUuid(depositId)) {
        return await handleCreateDepositAmbiguous(
          epoch,
          propertyId,
          userId,
          client,
          normalized
        );
      }

      const fetchRes = await client.getDepositById(propertyId, depositId);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before loading created deposit.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (fetchRes.error || !fetchRes.data) {
        const fallback: PersistedSecurityDeposit = {
          id: depositId,
          propertyId,
          stayId: normalized.stayId,
          tenantId: '',
          expectedAmountPaise: normalized.expectedAmountPaise,
          status: 'open',
          notes: normalized.notes,
          settledAt: null,
          settledBy: null,
          settlementNotes: null,
          createdBy: userId,
          createdAt: nowFn(),
          updatedAt: nowFn(),
        };
        await finalizeConfirmedCreate(
          epoch,
          propertyId,
          userId,
          fallback,
          'confirmed'
        );
        return { ok: true, data: fallback };
      }

      const deposit = mapSecurityDepositRow(fetchRes.data);
      await finalizeConfirmedCreate(
        epoch,
        propertyId,
        userId,
        deposit,
        'confirmed'
      );
      return { ok: true, data: deposit };
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before confirmation finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const mapped = classifyAndMapDepositError(err, 'create_deposit');
      if (mapped.isAmbiguousNetwork) {
        return await handleCreateDepositAmbiguous(
          epoch,
          propertyId,
          userId,
          client,
          normalized
        );
      }

      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        actionError: mapped.message,
        actionErrorCategory: mapped.category,
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    } finally {
      if (activeMutationToken === token) {
        activeMutationToken = null;
      }
    }
  }

  async function finalizeConfirmedCreate(
    epoch: number,
    propertyId: string,
    userId: string,
    deposit: PersistedSecurityDeposit,
    reason: 'confirmed' | 'reconciled'
  ): Promise<void> {
    await refreshLoadedViews(epoch, propertyId, userId, deposit.id);
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
      lastOutcome: reason,
    });
    await notifyDepositsChangedSafe(epoch, propertyId, userId, {
      operation: 'create_deposit',
      reason,
      depositId: deposit.id,
      mutationKey: `deposit_create:${deposit.stayId}`,
    });
  }

  async function handleCreateDepositAmbiguous(
    epoch: number,
    propertyId: string,
    userId: string,
    client: DepositDbClientLike,
    normalized: NormalizedCreateSecurityDepositInput
  ): Promise<DepositActionResult<PersistedSecurityDeposit>> {
    updateMutation({ isReconciling: true });
    try {
      const recon = await reconcileCreatedDepositByStay(
        client,
        propertyId,
        normalized
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed during reconciliation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (recon.status === 'matched') {
        await finalizeConfirmedCreate(
          epoch,
          propertyId,
          userId,
          recon.deposit,
          'reconciled'
        );
        return { ok: true, data: recon.deposit, reconciled: true };
      }

      if (recon.status === 'conflict') {
        await refreshLoadedViews(epoch, propertyId, userId);
        const msg =
          'A security deposit already exists for this stay with different terms. Review the existing deposit instead.';
        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: msg,
          actionErrorCategory: 'deposit_exists_for_stay',
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: msg,
          category: 'deposit_exists_for_stay',
          outcome: 'failed',
        };
      }

      const msg =
        'Connection interrupted before deposit creation was confirmed, and no matching deposit was found yet. Refresh and verify before retrying.';
      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        actionError: msg,
        actionErrorCategory: 'network',
        lastOutcome: 'ambiguous',
      });
      return {
        ok: false,
        error: msg,
        category: 'network',
        outcome: 'ambiguous',
      };
    } catch {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed during reconciliation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const msg =
        'Unable to verify whether the security deposit was created after connection loss. Refresh deposits before trying again.';
      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        actionError: msg,
        actionErrorCategory: 'network',
        lastOutcome: 'ambiguous',
      });
      return {
        ok: false,
        error: msg,
        category: 'network',
        outcome: 'ambiguous',
      };
    }
  }

  async function recordDepositReceipt(
    input: RecordDepositReceiptInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const { epoch, propertyId, userId, client } = pre;
    let availableMethods = snapshot.methods;
    if (snapshot.methodsLoadStatus !== 'ready' || availableMethods.length === 0) {
      availableMethods = await loadPaymentMethods(false);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed while loading payment methods.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
    }

    const knownDeposit =
      snapshot.detail.propertyId === propertyId &&
      snapshot.detail.depositId === input.depositId.trim()
        ? snapshot.detail.bundle?.deposit
        : snapshot.stayDeposit.propertyId === propertyId &&
            snapshot.stayDeposit.deposit?.id === input.depositId.trim()
          ? snapshot.stayDeposit.deposit
          : undefined;

    const validated = validateRecordDepositReceiptInput(input, {
      methods: availableMethods,
      depositStatus: knownDeposit?.status,
    });
    if (!validated.ok) {
      updateMutation({
        actionError: validated.error,
        actionErrorCategory: 'validation',
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: validated.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const normalized: NormalizedRecordDepositReceiptInput = validated.value;
    const signature = createCanonicalDepositReceiptSignature(normalized);

    const token = Symbol('record_receipt');
    activeMutationToken = token;

    updateMutation({
      activeOperation: 'record_receipt',
      isMutating: true,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
      receiptConflict: null,
    });

    try {
      let existingPending: PersistedPendingDepositReceiptRecord | null = null;

      if (options.pendingReceiptStorage) {
        const readRes = await readPendingDepositReceipt(
          options.pendingReceiptStorage,
          userId,
          propertyId
        );
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return {
            ok: false,
            error: 'Property context changed before receipt submission.',
            category: 'concurrency',
            outcome: 'failed',
          };
        }

        if (readRes.status === 'corrupt' || readRes.status === 'storage_error') {
          updateMutation({
            activeOperation: null,
            isMutating: false,
            persistenceError: readRes.error,
            actionError: readRes.error,
            actionErrorCategory: 'config',
            lastOutcome: 'failed',
          });
          return {
            ok: false,
            error: readRes.error,
            category: 'config',
            outcome: 'failed',
          };
        }

        if (readRes.status === 'ok') {
          existingPending = readRes.record;
          if (existingPending.signature !== signature) {
            const lockMsg =
              'An unconfirmed deposit receipt with different details is awaiting verification. Verify or resolve the pending receipt first.';
            updateMutation({
              activeOperation: null,
              isMutating: false,
              unresolvedAmbiguousReceipt: toUnresolvedReceipt(existingPending),
              actionError: lockMsg,
              actionErrorCategory: 'idempotency_conflict',
              lastOutcome: 'failed',
            });
            return {
              ok: false,
              error: lockMsg,
              category: 'idempotency_conflict',
              outcome: 'failed',
            };
          }
          normalized.idempotencyKey = existingPending.idempotencyKey;
        }
      }

      const keyToUse =
        existingPending?.idempotencyKey ??
        (input.idempotencyKey?.trim() || generateKeyFn());
      normalized.idempotencyKey = keyToUse;

      const timestamp = nowFn();
      const pendingRecord: PersistedPendingDepositReceiptRecord = {
        version: 1,
        userId,
        propertyId,
        depositId: normalized.depositId,
        signature,
        idempotencyKey: keyToUse,
        transactionDate: normalized.transactionDate,
        amountPaise: normalized.amountPaise,
        paymentMethodCode: normalized.paymentMethodCode,
        reference: normalized.reference,
        reason: normalized.reason,
        phase: 'in_flight',
        isAmbiguousUnresolved: false,
        createdAt: existingPending?.createdAt ?? timestamp,
        updatedAt: timestamp,
        ambiguousAt: null,
      };

      if (options.pendingReceiptStorage) {
        const writeRes = await writePendingDepositReceipt(
          options.pendingReceiptStorage,
          pendingRecord
        );
        if (!isContextCurrent(epoch, propertyId, userId)) {
          return {
            ok: false,
            error: 'Property context changed before receipt submission.',
            category: 'concurrency',
            outcome: 'failed',
          };
        }
        if (!writeRes.ok) {
          updateMutation({
            activeOperation: null,
            isMutating: false,
            persistenceError: writeRes.error,
            actionError: writeRes.error,
            actionErrorCategory: 'config',
            lastOutcome: 'failed',
          });
          return {
            ok: false,
            error: writeRes.error,
            category: 'config',
            outcome: 'failed',
          };
        }
      }

      return await executeDepositReceiptRpcAndReconcile(
        epoch,
        propertyId,
        userId,
        client,
        normalized,
        pendingRecord
      );
    } finally {
      if (activeMutationToken === token) {
        activeMutationToken = null;
      }
    }
  }

  async function executeDepositReceiptRpcAndReconcile(
    epoch: number,
    propertyId: string,
    userId: string,
    client: DepositDbClientLike,
    normalized: NormalizedRecordDepositReceiptInput,
    pendingRecord: PersistedPendingDepositReceiptRecord
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    try {
      const rpcRes = await client.recordSecurityDepositReceipt({
        depositId: normalized.depositId,
        transactionDate: normalized.transactionDate,
        amountPaise: normalized.amountPaise,
        paymentMethodCode: normalized.paymentMethodCode,
        reference: normalized.reference,
        reason: normalized.reason,
        idempotencyKey: normalized.idempotencyKey,
      });

      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before receipt confirmation finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (rpcRes.error) {
        const mapped = classifyAndMapDepositError(
          rpcRes.error,
          'record_receipt'
        );
        if (mapped.isAmbiguousNetwork) {
          return await handleReceiptAmbiguous(
            epoch,
            propertyId,
            userId,
            client,
            normalized,
            pendingRecord
          );
        }

        if (mapped.category === 'idempotency_conflict') {
          return await handleReceiptIdempotencyError(
            epoch,
            propertyId,
            userId,
            client,
            normalized,
            mapped.message
          );
        }

        await clearPendingReceiptSafe(epoch, propertyId, userId);
        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          unresolvedAmbiguousReceipt: null,
          actionError: mapped.message,
          actionErrorCategory: mapped.category,
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      const txnId = rpcRes.data;
      if (!txnId || !isValidUuid(txnId)) {
        return await handleReceiptAmbiguous(
          epoch,
          propertyId,
          userId,
          client,
          normalized,
          pendingRecord
        );
      }

      const txnRes = await client.getDepositTransactionById(propertyId, txnId);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed after receipt confirmation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      const txn: PersistedDepositTransaction = txnRes.data
        ? mapDepositTransactionRow(txnRes.data)
        : {
            id: txnId,
            depositId: normalized.depositId,
            propertyId,
            stayId: '',
            tenantId: '',
            transactionType: 'receipt',
            transactionDate: normalized.transactionDate,
            amountPaise: normalized.amountPaise,
            paymentMethodCode: normalized.paymentMethodCode,
            reference: normalized.reference,
            reason: normalized.reason,
            status: 'posted',
            reversedAt: null,
            reversedBy: null,
            reversalReason: null,
            idempotencyKey: normalized.idempotencyKey,
            idempotencyRequestHash: null,
            recordedBy: userId,
            createdAt: nowFn(),
            updatedAt: nowFn(),
          };

      await finalizeConfirmedReceipt(
        epoch,
        propertyId,
        userId,
        txn,
        'confirmed'
      );
      return { ok: true, data: txn };
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before receipt confirmation finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const mapped = classifyAndMapDepositError(err, 'record_receipt');
      if (mapped.isAmbiguousNetwork) {
        return await handleReceiptAmbiguous(
          epoch,
          propertyId,
          userId,
          client,
          normalized,
          pendingRecord
        );
      }

      await clearPendingReceiptSafe(epoch, propertyId, userId);
      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        unresolvedAmbiguousReceipt: null,
        actionError: mapped.message,
        actionErrorCategory: mapped.category,
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function clearPendingReceiptSafe(
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<void> {
    if (!options.pendingReceiptStorage) {
      return;
    }
    const clearRes = await clearPendingDepositReceipt(
      options.pendingReceiptStorage,
      userId,
      propertyId
    );
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    if (!clearRes.ok) {
      updateMutation({ persistenceError: clearRes.error });
    } else {
      updateMutation({ persistenceError: null });
    }
  }

  async function finalizeConfirmedReceipt(
    epoch: number,
    propertyId: string,
    userId: string,
    txn: PersistedDepositTransaction,
    reason: 'confirmed' | 'reconciled'
  ): Promise<void> {
    await clearPendingReceiptSafe(epoch, propertyId, userId);
    await refreshLoadedViews(epoch, propertyId, userId, txn.depositId);
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      unresolvedAmbiguousReceipt: null,
      receiptConflict: null,
      actionError: null,
      actionErrorCategory: null,
      lastOutcome: reason,
    });
    await notifyDepositsChangedSafe(epoch, propertyId, userId, {
      operation: 'record_receipt',
      reason,
      depositId: txn.depositId,
      mutationKey: `deposit_receipt:${txn.id}`,
    });
  }

  async function handleReceiptIdempotencyError(
    epoch: number,
    propertyId: string,
    userId: string,
    client: DepositDbClientLike,
    normalized: NormalizedRecordDepositReceiptInput,
    fallbackMsg: string
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    updateMutation({ isReconciling: true });
    try {
      const recon = await reconcileDepositReceiptByIdempotencyKey(
        client,
        propertyId,
        normalized
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed during receipt verification.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      if (recon.status === 'matched') {
        await finalizeConfirmedReceipt(
          epoch,
          propertyId,
          userId,
          recon.transaction,
          'reconciled'
        );
        return { ok: true, data: recon.transaction, reconciled: true };
      }
    } catch {
      // Fall through to conflict reporting
    }

    await clearPendingReceiptSafe(epoch, propertyId, userId);
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      unresolvedAmbiguousReceipt: null,
      receiptConflict: {
        propertyId,
        depositId: normalized.depositId,
        idempotencyKey: normalized.idempotencyKey,
        message: fallbackMsg,
      },
      actionError: fallbackMsg,
      actionErrorCategory: 'idempotency_conflict',
      lastOutcome: 'failed',
    });
    return {
      ok: false,
      error: fallbackMsg,
      category: 'idempotency_conflict',
      outcome: 'failed',
    };
  }

  async function handleReceiptAmbiguous(
    epoch: number,
    propertyId: string,
    userId: string,
    client: DepositDbClientLike,
    normalized: NormalizedRecordDepositReceiptInput,
    pendingRecord: PersistedPendingDepositReceiptRecord
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    updateMutation({ isReconciling: true });
    try {
      const recon = await reconcileDepositReceiptByIdempotencyKey(
        client,
        propertyId,
        normalized
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed during receipt verification.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (recon.status === 'matched') {
        await finalizeConfirmedReceipt(
          epoch,
          propertyId,
          userId,
          recon.transaction,
          'reconciled'
        );
        return { ok: true, data: recon.transaction, reconciled: true };
      }

      if (recon.status === 'mismatch') {
        await clearPendingReceiptSafe(epoch, propertyId, userId);
        const msg =
          'This receipt submission key matched a different receipt on the server. Review deposit transactions before trying again.';
        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          unresolvedAmbiguousReceipt: null,
          receiptConflict: {
            propertyId,
            depositId: normalized.depositId,
            idempotencyKey: normalized.idempotencyKey,
            message: msg,
          },
          actionError: msg,
          actionErrorCategory: 'idempotency_conflict',
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: msg,
          category: 'idempotency_conflict',
          outcome: 'failed',
        };
      }
    } catch {
      // Remain ambiguous & preserve lock
    }

    if (!isContextCurrent(epoch, propertyId, userId)) {
      return {
        ok: false,
        error: 'Property context changed before verification completed.',
        category: 'concurrency',
        outcome: 'failed',
      };
    }

    const ambiguousTs = pendingRecord.ambiguousAt ?? nowFn();
    const ambiguousRecord: PersistedPendingDepositReceiptRecord = {
      ...pendingRecord,
      phase: 'ambiguous',
      isAmbiguousUnresolved: true,
      updatedAt: nowFn(),
      ambiguousAt: ambiguousTs,
    };

    if (options.pendingReceiptStorage) {
      const writeRes = await writePendingDepositReceipt(
        options.pendingReceiptStorage,
        ambiguousRecord
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      if (!writeRes.ok) {
        updateMutation({ persistenceError: writeRes.error });
      }
    }

    const msg =
      'Connection was interrupted before deposit receipt confirmation was received. Verify receipt status before recording another receipt.';
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      unresolvedAmbiguousReceipt: toUnresolvedReceipt(ambiguousRecord),
      actionError: msg,
      actionErrorCategory: 'network',
      lastOutcome: 'ambiguous',
    });
    return {
      ok: false,
      error: msg,
      category: 'network',
      outcome: 'ambiguous',
    };
  }

  async function verifyPendingDepositReceipt(opts?: {
    allowSubmitWithSameKey?: boolean;
  }): Promise<DepositActionResult<PersistedDepositTransaction | null>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const { epoch, propertyId, userId, client } = pre;
    let targetPending: PersistedPendingDepositReceiptRecord | null = null;

    if (options.pendingReceiptStorage) {
      const readRes = await readPendingDepositReceipt(
        options.pendingReceiptStorage,
        userId,
        propertyId
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      if (readRes.status === 'corrupt' || readRes.status === 'storage_error') {
        updateMutation({
          persistenceError: readRes.error,
          actionError: readRes.error,
          actionErrorCategory: 'config',
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: readRes.error,
          category: 'config',
          outcome: 'failed',
        };
      }
      if (readRes.status === 'ok') {
        targetPending = readRes.record;
      }
    } else if (
      snapshot.mutation.unresolvedAmbiguousReceipt &&
      snapshot.mutation.unresolvedAmbiguousReceipt.propertyId === propertyId
    ) {
      const u = snapshot.mutation.unresolvedAmbiguousReceipt;
      targetPending = {
        version: 1,
        userId,
        propertyId,
        depositId: u.depositId,
        signature: u.signature,
        idempotencyKey: u.idempotencyKey,
        transactionDate: u.transactionDate,
        amountPaise: u.amountPaise,
        paymentMethodCode: u.paymentMethodCode,
        reference: u.reference,
        reason: u.reason,
        phase: 'ambiguous',
        isAmbiguousUnresolved: true,
        createdAt: u.createdAt,
        updatedAt: nowFn(),
        ambiguousAt: u.ambiguousAt,
      };
    }

    if (!targetPending) {
      updateMutation({
        unresolvedAmbiguousReceipt: null,
        persistenceError: null,
        actionError: null,
        actionErrorCategory: null,
      });
      return { ok: true, data: null };
    }

    const token = Symbol('verify_pending_receipt');
    activeMutationToken = token;
    updateMutation({
      activeOperation: 'verify_pending_receipt',
      isMutating: true,
      isReconciling: true,
      actionError: null,
      actionErrorCategory: null,
    });

    const normalized: NormalizedRecordDepositReceiptInput = {
      depositId: targetPending.depositId,
      transactionDate: targetPending.transactionDate,
      amountPaise: targetPending.amountPaise,
      paymentMethodCode: targetPending.paymentMethodCode,
      reference: targetPending.reference,
      reason: targetPending.reason,
      idempotencyKey: targetPending.idempotencyKey,
    };

    try {
      const recon = await reconcileDepositReceiptByIdempotencyKey(
        client,
        propertyId,
        normalized
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (recon.status === 'matched') {
        await finalizeConfirmedReceipt(
          epoch,
          propertyId,
          userId,
          recon.transaction,
          'reconciled'
        );
        return { ok: true, data: recon.transaction, reconciled: true };
      }

      if (recon.status === 'mismatch') {
        await clearPendingReceiptSafe(epoch, propertyId, userId);
        const msg =
          'This receipt submission key matched a different receipt on the server. Review deposit transactions before trying again.';
        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          unresolvedAmbiguousReceipt: null,
          receiptConflict: {
            propertyId,
            depositId: normalized.depositId,
            idempotencyKey: normalized.idempotencyKey,
            message: msg,
          },
          actionError: msg,
          actionErrorCategory: 'idempotency_conflict',
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: msg,
          category: 'idempotency_conflict',
          outcome: 'failed',
        };
      }

      if (opts?.allowSubmitWithSameKey) {
        return await executeDepositReceiptRpcAndReconcile(
          epoch,
          propertyId,
          userId,
          client,
          normalized,
          targetPending
        );
      }

      const msg =
        'No matching receipt was found on the server yet. Retry exact submission using the same idempotency key or inspect deposit transactions.';
      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        unresolvedAmbiguousReceipt: toUnresolvedReceipt(targetPending),
        actionError: msg,
        actionErrorCategory: 'network',
        lastOutcome: 'ambiguous',
      });
      return {
        ok: false,
        error: msg,
        category: 'network',
        outcome: 'ambiguous',
      };
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const mapped = classifyAndMapDepositError(err, 'record_receipt');
      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        unresolvedAmbiguousReceipt: toUnresolvedReceipt(targetPending),
        actionError: mapped.message,
        actionErrorCategory: mapped.category,
        lastOutcome: 'ambiguous',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'ambiguous',
      };
    } finally {
      if (activeMutationToken === token) {
        activeMutationToken = null;
      }
    }
  }

  async function recordDepositDeduction(
    input: RecordDepositDeductionInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const { epoch, propertyId, userId, client } = pre;
    const targetDepositId = input.depositId.trim();
    const knownContext =
      snapshot.detail.propertyId === propertyId &&
      snapshot.detail.depositId === targetDepositId &&
      snapshot.detail.bundle
        ? {
            depositStatus: snapshot.detail.bundle.deposit.status,
            heldBalancePaise: snapshot.detail.bundle.balance.heldBalancePaise,
          }
        : snapshot.stayDeposit.propertyId === propertyId &&
            snapshot.stayDeposit.deposit?.id === targetDepositId &&
            snapshot.stayDeposit.balance
          ? {
              depositStatus: snapshot.stayDeposit.deposit.status,
              heldBalancePaise: snapshot.stayDeposit.balance.heldBalancePaise,
            }
          : undefined;

    const validated = validateRecordDepositDeductionInput(input, knownContext);
    if (!validated.ok) {
      updateMutation({
        actionError: validated.error,
        actionErrorCategory: 'validation',
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: validated.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const normalized: NormalizedRecordDepositDeductionInput = validated.value;
    const token = Symbol('record_deduction');
    activeMutationToken = token;

    updateMutation({
      activeOperation: 'record_deduction',
      isMutating: true,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
    });

    try {
      const rpcRes = await client.recordSecurityDepositDeduction({
        depositId: normalized.depositId,
        transactionDate: normalized.transactionDate,
        amountPaise: normalized.amountPaise,
        reason: normalized.reason,
      });

      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before deduction finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (rpcRes.error) {
        const mapped = classifyAndMapDepositError(
          rpcRes.error,
          'record_deduction'
        );
        if (mapped.isAmbiguousNetwork) {
          return await handleNonIdempotentTxnAmbiguous(
            epoch,
            propertyId,
            userId,
            {
              depositId: normalized.depositId,
              transactionType: 'deduction',
              transactionDate: normalized.transactionDate,
              amountPaise: normalized.amountPaise,
              paymentMethodCode: null,
              reference: null,
              reason: normalized.reason,
            }
          );
        }

        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: mapped.message,
          actionErrorCategory: mapped.category,
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      const txnId = rpcRes.data;
      if (!txnId || !isValidUuid(txnId)) {
        return await handleNonIdempotentTxnAmbiguous(
          epoch,
          propertyId,
          userId,
          {
            depositId: normalized.depositId,
            transactionType: 'deduction',
            transactionDate: normalized.transactionDate,
            amountPaise: normalized.amountPaise,
            paymentMethodCode: null,
            reference: null,
            reason: normalized.reason,
          }
        );
      }

      const txnRes = await client.getDepositTransactionById(propertyId, txnId);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed after deduction confirmation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      const txn: PersistedDepositTransaction = txnRes.data
        ? mapDepositTransactionRow(txnRes.data)
        : {
            id: txnId,
            depositId: normalized.depositId,
            propertyId,
            stayId: '',
            tenantId: '',
            transactionType: 'deduction',
            transactionDate: normalized.transactionDate,
            amountPaise: normalized.amountPaise,
            paymentMethodCode: null,
            reference: null,
            reason: normalized.reason,
            status: 'posted',
            reversedAt: null,
            reversedBy: null,
            reversalReason: null,
            idempotencyKey: null,
            idempotencyRequestHash: null,
            recordedBy: userId,
            createdAt: nowFn(),
            updatedAt: nowFn(),
          };

      await refreshLoadedViews(epoch, propertyId, userId, txn.depositId);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        unresolvedAmbiguousNonIdempotentTxn: null,
        actionError: null,
        actionErrorCategory: null,
        lastOutcome: 'confirmed',
      });

      await notifyDepositsChangedSafe(epoch, propertyId, userId, {
        operation: 'record_deduction',
        reason: 'confirmed',
        depositId: txn.depositId,
        mutationKey: `deposit_deduction:${txn.id}`,
      });

      return { ok: true, data: txn };
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before deduction finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const mapped = classifyAndMapDepositError(err, 'record_deduction');
      if (mapped.isAmbiguousNetwork) {
        return await handleNonIdempotentTxnAmbiguous(
          epoch,
          propertyId,
          userId,
          {
            depositId: normalized.depositId,
            transactionType: 'deduction',
            transactionDate: normalized.transactionDate,
            amountPaise: normalized.amountPaise,
            paymentMethodCode: null,
            reference: null,
            reason: normalized.reason,
          }
        );
      }

      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        actionError: mapped.message,
        actionErrorCategory: mapped.category,
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    } finally {
      if (activeMutationToken === token) {
        activeMutationToken = null;
      }
    }
  }

  async function recordDepositRefund(
    input: RecordDepositRefundInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const { epoch, propertyId, userId, client } = pre;
    let availableMethods = snapshot.methods;
    if (snapshot.methodsLoadStatus !== 'ready' || availableMethods.length === 0) {
      availableMethods = await loadPaymentMethods(false);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed while loading payment methods.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
    }

    const targetDepositId = input.depositId.trim();
    const knownContext =
      snapshot.detail.propertyId === propertyId &&
      snapshot.detail.depositId === targetDepositId &&
      snapshot.detail.bundle
        ? {
            depositStatus: snapshot.detail.bundle.deposit.status,
            heldBalancePaise: snapshot.detail.bundle.balance.heldBalancePaise,
          }
        : snapshot.stayDeposit.propertyId === propertyId &&
            snapshot.stayDeposit.deposit?.id === targetDepositId &&
            snapshot.stayDeposit.balance
          ? {
              depositStatus: snapshot.stayDeposit.deposit.status,
              heldBalancePaise: snapshot.stayDeposit.balance.heldBalancePaise,
            }
          : undefined;

    const validated = validateRecordDepositRefundInput(input, {
      methods: availableMethods,
      ...knownContext,
    });
    if (!validated.ok) {
      updateMutation({
        actionError: validated.error,
        actionErrorCategory: 'validation',
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: validated.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const normalized: NormalizedRecordDepositRefundInput = validated.value;
    const token = Symbol('record_refund');
    activeMutationToken = token;

    updateMutation({
      activeOperation: 'record_refund',
      isMutating: true,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
    });

    try {
      const rpcRes = await client.recordSecurityDepositRefund({
        depositId: normalized.depositId,
        transactionDate: normalized.transactionDate,
        amountPaise: normalized.amountPaise,
        paymentMethodCode: normalized.paymentMethodCode,
        reference: normalized.reference,
        reason: normalized.reason,
      });

      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before refund finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (rpcRes.error) {
        const mapped = classifyAndMapDepositError(
          rpcRes.error,
          'record_refund'
        );
        if (mapped.isAmbiguousNetwork) {
          return await handleNonIdempotentTxnAmbiguous(
            epoch,
            propertyId,
            userId,
            {
              depositId: normalized.depositId,
              transactionType: 'refund',
              transactionDate: normalized.transactionDate,
              amountPaise: normalized.amountPaise,
              paymentMethodCode: normalized.paymentMethodCode,
              reference: normalized.reference,
              reason: normalized.reason,
            }
          );
        }

        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: mapped.message,
          actionErrorCategory: mapped.category,
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      const txnId = rpcRes.data;
      if (!txnId || !isValidUuid(txnId)) {
        return await handleNonIdempotentTxnAmbiguous(
          epoch,
          propertyId,
          userId,
          {
            depositId: normalized.depositId,
            transactionType: 'refund',
            transactionDate: normalized.transactionDate,
            amountPaise: normalized.amountPaise,
            paymentMethodCode: normalized.paymentMethodCode,
            reference: normalized.reference,
            reason: normalized.reason,
          }
        );
      }

      const txnRes = await client.getDepositTransactionById(propertyId, txnId);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed after refund confirmation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      const txn: PersistedDepositTransaction = txnRes.data
        ? mapDepositTransactionRow(txnRes.data)
        : {
            id: txnId,
            depositId: normalized.depositId,
            propertyId,
            stayId: '',
            tenantId: '',
            transactionType: 'refund',
            transactionDate: normalized.transactionDate,
            amountPaise: normalized.amountPaise,
            paymentMethodCode: normalized.paymentMethodCode,
            reference: normalized.reference,
            reason: normalized.reason,
            status: 'posted',
            reversedAt: null,
            reversedBy: null,
            reversalReason: null,
            idempotencyKey: null,
            idempotencyRequestHash: null,
            recordedBy: userId,
            createdAt: nowFn(),
            updatedAt: nowFn(),
          };

      await refreshLoadedViews(epoch, propertyId, userId, txn.depositId);
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        unresolvedAmbiguousNonIdempotentTxn: null,
        actionError: null,
        actionErrorCategory: null,
        lastOutcome: 'confirmed',
      });

      await notifyDepositsChangedSafe(epoch, propertyId, userId, {
        operation: 'record_refund',
        reason: 'confirmed',
        depositId: txn.depositId,
        mutationKey: `deposit_refund:${txn.id}`,
      });

      return { ok: true, data: txn };
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before refund finished.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const mapped = classifyAndMapDepositError(err, 'record_refund');
      if (mapped.isAmbiguousNetwork) {
        return await handleNonIdempotentTxnAmbiguous(
          epoch,
          propertyId,
          userId,
          {
            depositId: normalized.depositId,
            transactionType: 'refund',
            transactionDate: normalized.transactionDate,
            amountPaise: normalized.amountPaise,
            paymentMethodCode: normalized.paymentMethodCode,
            reference: normalized.reference,
            reason: normalized.reason,
          }
        );
      }

      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        actionError: mapped.message,
        actionErrorCategory: mapped.category,
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    } finally {
      if (activeMutationToken === token) {
        activeMutationToken = null;
      }
    }
  }

  /**
   * CRITICAL SAFETY RULE:
   * `record_security_deposit_deduction` and `record_security_deposit_refund` have NO
   * backend idempotency key. On ambiguous network failure, we MUST NEVER guess-reconcile
   * or auto-retry. We fail closed, refresh read-only views safely for user inspection,
   * surface an explicit manual-verification banner, and emit ZERO success invalidations.
   */
  async function handleNonIdempotentTxnAmbiguous(
    epoch: number,
    propertyId: string,
    userId: string,
    details: {
      depositId: string;
      transactionType: 'deduction' | 'refund';
      transactionDate: string;
      amountPaise: number;
      paymentMethodCode: string | null;
      reference: string | null;
      reason: string | null;
    }
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    // Best-effort read-only refresh so owner can inspect transaction history,
    // without touching or clearing the ambiguity state or emitting success invalidations.
    await refreshLoadedViews(epoch, propertyId, userId, details.depositId);
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return {
        ok: false,
        error: 'Property context changed before verification completed.',
        category: 'concurrency',
        outcome: 'failed',
      };
    }

    const label =
      details.transactionType === 'deduction' ? 'deduction' : 'refund';
    const message = `Connection was interrupted while saving this ${label}. Because ${label}s are not idempotent, it was NOT retried automatically to avoid duplicate entries. Check the deposit transaction history below before submitting again.`;

    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      unresolvedAmbiguousNonIdempotentTxn: {
        propertyId,
        depositId: details.depositId,
        transactionType: details.transactionType,
        transactionDate: details.transactionDate,
        amountPaise: details.amountPaise,
        paymentMethodCode: details.paymentMethodCode,
        reference: details.reference,
        reason: details.reason,
        message,
        detectedAt: nowFn(),
      },
      actionError: message,
      actionErrorCategory: 'network',
      lastOutcome: 'ambiguous',
    });

    return {
      ok: false,
      error: message,
      category: 'network',
      outcome: 'ambiguous',
    };
  }

  async function reverseDepositTransaction(
    input: ReverseDepositTransactionInput
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const { epoch, propertyId, userId, client } = pre;
    const cleanTxnId = input.transactionId.trim();

    let knownTxn: PersistedDepositTransaction | undefined;
    if (snapshot.detail.propertyId === propertyId && snapshot.detail.bundle) {
      knownTxn = snapshot.detail.bundle.transactions.find(
        (t) => t.id === cleanTxnId
      );
    } else if (snapshot.stayDeposit.propertyId === propertyId) {
      knownTxn = snapshot.stayDeposit.transactions.find(
        (t) => t.id === cleanTxnId
      );
    }

    const knownDepositStatus =
      snapshot.detail.propertyId === propertyId && snapshot.detail.bundle
        ? snapshot.detail.bundle.deposit.status
        : snapshot.stayDeposit.propertyId === propertyId &&
            snapshot.stayDeposit.deposit
          ? snapshot.stayDeposit.deposit.status
          : undefined;
    const knownHeldBalance =
      snapshot.detail.propertyId === propertyId && snapshot.detail.bundle
        ? snapshot.detail.bundle.balance.heldBalancePaise
        : snapshot.stayDeposit.propertyId === propertyId &&
            snapshot.stayDeposit.balance
          ? snapshot.stayDeposit.balance.heldBalancePaise
          : undefined;

    const validated = validateReverseDepositTransactionInput(input, {
      depositStatus: knownDepositStatus,
      transactionStatus: knownTxn?.status,
      transactionType: knownTxn?.transactionType,
      transactionAmountPaise: knownTxn?.amountPaise,
      heldBalancePaise: knownHeldBalance,
    });
    if (!validated.ok) {
      updateMutation({
        actionError: validated.error,
        actionErrorCategory: 'validation',
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: validated.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const normalized = validated.value;
    const token = Symbol('reverse_transaction');
    activeMutationToken = token;

    updateMutation({
      activeOperation: 'reverse_transaction',
      isMutating: true,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
    });

    try {
      const rpcRes = await client.reverseSecurityDepositTransaction({
        transactionId: normalized.transactionId,
        reversalReason: normalized.reversalReason,
      });

      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before reversal confirmation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (rpcRes.error) {
        const mapped = classifyAndMapDepositError(
          rpcRes.error,
          'reverse_transaction'
        );
        if (mapped.isAmbiguousNetwork) {
          return await handleReverseAmbiguous(
            epoch,
            propertyId,
            userId,
            client,
            normalized,
            knownTxn
          );
        }

        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: mapped.message,
          actionErrorCategory: mapped.category,
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      const txnRes = await client.getDepositTransactionById(
        propertyId,
        normalized.transactionId
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed after reversal.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      const updatedTxn: PersistedDepositTransaction = txnRes.data
        ? mapDepositTransactionRow(txnRes.data)
        : {
            ...(knownTxn ?? {
              id: normalized.transactionId,
              depositId: snapshot.detail.depositId ?? '',
              propertyId,
              stayId: '',
              tenantId: '',
              transactionType: 'receipt',
              transactionDate: options.getTodayIst(),
              amountPaise: 0,
              paymentMethodCode: null,
              reference: null,
              reason: null,
              idempotencyKey: null,
              idempotencyRequestHash: null,
              recordedBy: userId,
              createdAt: nowFn(),
            }),
            status: 'reversed',
            reversedAt: nowFn(),
            reversedBy: userId,
            reversalReason: normalized.reversalReason,
            updatedAt: nowFn(),
          };

      await finalizeConfirmedReverse(
        epoch,
        propertyId,
        userId,
        updatedTxn,
        'confirmed'
      );
      return { ok: true, data: updatedTxn };
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before reversal confirmation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const mapped = classifyAndMapDepositError(err, 'reverse_transaction');
      if (mapped.isAmbiguousNetwork) {
        return await handleReverseAmbiguous(
          epoch,
          propertyId,
          userId,
          client,
          normalized,
          knownTxn
        );
      }

      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        actionError: mapped.message,
        actionErrorCategory: mapped.category,
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    } finally {
      if (activeMutationToken === token) {
        activeMutationToken = null;
      }
    }
  }

  async function finalizeConfirmedReverse(
    epoch: number,
    propertyId: string,
    userId: string,
    txn: PersistedDepositTransaction,
    reason: 'confirmed' | 'reconciled'
  ): Promise<void> {
    await refreshLoadedViews(epoch, propertyId, userId, txn.depositId);
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
      lastOutcome: reason,
    });
    await notifyDepositsChangedSafe(epoch, propertyId, userId, {
      operation: 'reverse_transaction',
      reason,
      depositId: txn.depositId,
      mutationKey: `deposit_txn_reverse:${txn.id}`,
    });
  }

  async function handleReverseAmbiguous(
    epoch: number,
    propertyId: string,
    userId: string,
    client: DepositDbClientLike,
    normalized: { transactionId: string; reversalReason: string },
    knownTxn?: PersistedDepositTransaction
  ): Promise<DepositActionResult<PersistedDepositTransaction>> {
    updateMutation({ isReconciling: true });
    try {
      const recon = await reconcileDepositTransactionReversal(
        client,
        propertyId,
        normalized.transactionId,
        normalized.reversalReason
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed during reversal verification.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (recon.status === 'matched') {
        await finalizeConfirmedReverse(
          epoch,
          propertyId,
          userId,
          recon.transaction,
          'reconciled'
        );
        return { ok: true, data: recon.transaction, reconciled: true };
      }

      if (recon.status === 'already_reversed_mismatch') {
        await refreshLoadedViews(
          epoch,
          propertyId,
          userId,
          recon.transaction.depositId
        );
        const msg =
          'This deposit transaction was already reversed elsewhere with a different reason.';
        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: msg,
          actionErrorCategory: 'immutable',
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: msg,
          category: 'immutable',
          outcome: 'failed',
        };
      }
    } catch {
      // Remain ambiguous
    }

    if (!isContextCurrent(epoch, propertyId, userId)) {
      return {
        ok: false,
        error: 'Property context changed.',
        category: 'concurrency',
        outcome: 'failed',
      };
    }

    const msg =
      'Connection interrupted before reversal was confirmed. Refresh deposit transactions to verify whether it reversed.';
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      actionError: msg,
      actionErrorCategory: 'network',
      lastOutcome: 'ambiguous',
    });
    if (knownTxn?.depositId) {
      await refreshLoadedViews(epoch, propertyId, userId, knownTxn.depositId);
    }
    return {
      ok: false,
      error: msg,
      category: 'network',
      outcome: 'ambiguous',
    };
  }

  async function settleSecurityDeposit(
    input: SettleSecurityDepositInput
  ): Promise<DepositActionResult<PersistedSecurityDeposit>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const { epoch, propertyId, userId, client } = pre;
    const cleanDepositId = input.depositId.trim();

    const knownDeposit =
      snapshot.detail.propertyId === propertyId &&
      snapshot.detail.depositId === cleanDepositId &&
      snapshot.detail.bundle
        ? snapshot.detail.bundle.deposit
        : snapshot.stayDeposit.propertyId === propertyId &&
            snapshot.stayDeposit.deposit?.id === cleanDepositId
          ? snapshot.stayDeposit.deposit
          : undefined;
    const knownHeldBalance =
      snapshot.detail.propertyId === propertyId &&
      snapshot.detail.depositId === cleanDepositId &&
      snapshot.detail.bundle
        ? snapshot.detail.bundle.balance.heldBalancePaise
        : snapshot.stayDeposit.propertyId === propertyId &&
            snapshot.stayDeposit.deposit?.id === cleanDepositId &&
            snapshot.stayDeposit.balance
          ? snapshot.stayDeposit.balance.heldBalancePaise
          : undefined;

    const validated = validateSettleDepositInput(input, {
      depositStatus: knownDeposit?.status,
      heldBalancePaise: knownHeldBalance,
    });
    if (!validated.ok) {
      updateMutation({
        actionError: validated.error,
        actionErrorCategory: 'validation',
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: validated.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const normalized = validated.value;
    const token = Symbol('settle_deposit');
    activeMutationToken = token;

    updateMutation({
      activeOperation: 'settle_deposit',
      isMutating: true,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
    });

    try {
      const rpcRes = await client.settleSecurityDeposit({
        depositId: normalized.depositId,
        settlementNotes: normalized.settlementNotes,
      });

      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before settlement confirmation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (rpcRes.error) {
        const mapped = classifyAndMapDepositError(
          rpcRes.error,
          'settle_deposit'
        );
        if (mapped.isAmbiguousNetwork) {
          return await handleSettleAmbiguous(
            epoch,
            propertyId,
            userId,
            client,
            normalized
          );
        }

        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: mapped.message,
          actionErrorCategory: mapped.category,
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      const fetchRes = await client.getDepositById(
        propertyId,
        normalized.depositId
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed after settlement.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      const updated: PersistedSecurityDeposit = fetchRes.data
        ? mapSecurityDepositRow(fetchRes.data)
        : {
            ...(knownDeposit ?? {
              id: normalized.depositId,
              propertyId,
              stayId: '',
              tenantId: '',
              expectedAmountPaise: null,
              notes: null,
              createdBy: userId,
              createdAt: nowFn(),
            }),
            status: 'settled',
            settledAt: nowFn(),
            settledBy: userId,
            settlementNotes: normalized.settlementNotes,
            updatedAt: nowFn(),
          };

      await finalizeConfirmedSettle(
        epoch,
        propertyId,
        userId,
        updated,
        'confirmed'
      );
      return { ok: true, data: updated };
    } catch (err) {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed before settlement confirmation.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }
      const mapped = classifyAndMapDepositError(err, 'settle_deposit');
      if (mapped.isAmbiguousNetwork) {
        return await handleSettleAmbiguous(
          epoch,
          propertyId,
          userId,
          client,
          normalized
        );
      }

      updateMutation({
        activeOperation: null,
        isMutating: false,
        isReconciling: false,
        actionError: mapped.message,
        actionErrorCategory: mapped.category,
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    } finally {
      if (activeMutationToken === token) {
        activeMutationToken = null;
      }
    }
  }

  async function finalizeConfirmedSettle(
    epoch: number,
    propertyId: string,
    userId: string,
    deposit: PersistedSecurityDeposit,
    reason: 'confirmed' | 'reconciled'
  ): Promise<void> {
    await refreshLoadedViews(epoch, propertyId, userId, deposit.id);
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      actionError: null,
      actionErrorCategory: null,
      lastOutcome: reason,
    });
    await notifyDepositsChangedSafe(epoch, propertyId, userId, {
      operation: 'settle_deposit',
      reason,
      depositId: deposit.id,
      mutationKey: `deposit_settle:${deposit.id}`,
    });
  }

  async function handleSettleAmbiguous(
    epoch: number,
    propertyId: string,
    userId: string,
    client: DepositDbClientLike,
    normalized: { depositId: string; settlementNotes: string | null }
  ): Promise<DepositActionResult<PersistedSecurityDeposit>> {
    updateMutation({ isReconciling: true });
    try {
      const recon = await reconcileDepositSettlement(
        client,
        propertyId,
        normalized.depositId,
        normalized.settlementNotes
      );
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return {
          ok: false,
          error: 'Property context changed during settlement verification.',
          category: 'concurrency',
          outcome: 'failed',
        };
      }

      if (recon.status === 'matched') {
        await finalizeConfirmedSettle(
          epoch,
          propertyId,
          userId,
          recon.deposit,
          'reconciled'
        );
        return { ok: true, data: recon.deposit, reconciled: true };
      }

      if (recon.status === 'already_settled_mismatch') {
        await refreshLoadedViews(epoch, propertyId, userId, recon.deposit.id);
        const msg =
          'This security deposit was already settled elsewhere with different settlement notes.';
        updateMutation({
          activeOperation: null,
          isMutating: false,
          isReconciling: false,
          actionError: msg,
          actionErrorCategory: 'deposit_settled',
          lastOutcome: 'failed',
        });
        return {
          ok: false,
          error: msg,
          category: 'deposit_settled',
          outcome: 'failed',
        };
      }
    } catch {
      // Remain ambiguous
    }

    if (!isContextCurrent(epoch, propertyId, userId)) {
      return {
        ok: false,
        error: 'Property context changed.',
        category: 'concurrency',
        outcome: 'failed',
      };
    }

    const msg =
      'Connection interrupted before deposit settlement was confirmed. Refresh deposit status before retrying.';
    updateMutation({
      activeOperation: null,
      isMutating: false,
      isReconciling: false,
      actionError: msg,
      actionErrorCategory: 'network',
      lastOutcome: 'ambiguous',
    });
    return {
      ok: false,
      error: msg,
      category: 'network',
      outcome: 'ambiguous',
    };
  }

  return {
    getSnapshot() {
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    syncAccess(access) {
      if (disposed) {
        return;
      }

      const canView =
        !access.isAccessResolving &&
        Boolean(access.userId) &&
        Boolean(access.activePropertyId) &&
        (access.activeRole === 'owner' || access.activeRole === 'warden') &&
        access.propertyStatus === 'active';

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
      activeMutationToken = null;
      overviewLoadSeq += 1;
      detailLoadSeq += 1;
      detailTxnFilterSeq += 1;
      stayLoadSeq += 1;
      methodsLoadPromise = null;

      emit({
        propertyId: nextPropertyId,
        methods: [],
        methodsLoadStatus: 'idle',
        methodsLoadError: null,
        overview: createInitialOverviewState(nextPropertyId),
        detail: createInitialDetailState(nextPropertyId),
        stayDeposit: createInitialStayDepositState(nextPropertyId),
        mutation: createInitialMutationState(),
      });

      if (
        nextUserId &&
        nextPropertyId &&
        nextRole === 'owner' &&
        nextStatus === 'active'
      ) {
        void hydratePendingReceipt(accessEpoch, nextUserId, nextPropertyId);
      }
    },

    dispose() {
      disposed = true;
      listeners.clear();
      activeMutationToken = null;
    },

    clearActionError() {
      updateMutation({ actionError: null, actionErrorCategory: null });
    },

    dismissReceiptConflict() {
      updateMutation({ receiptConflict: null });
    },

    dismissNonIdempotentAmbiguityWarning() {
      updateMutation({ unresolvedAmbiguousNonIdempotentTxn: null });
    },

    async retryPendingReceiptStorage() {
      if (!activeUserId || !activePropertyId) {
        return;
      }
      await hydratePendingReceipt(accessEpoch, activeUserId, activePropertyId);
    },

    loadPaymentMethods,
    loadPropertyDeposits,
    refreshPropertyDeposits,
    loadMorePropertyDeposits,
    loadDepositDetail,
    refreshDepositDetail,
    setDepositTransactionFilters,
    loadMoreDepositTransactions,
    clearDepositDetail,
    loadStayDeposit,
    refreshStayDeposit,
    clearStayDeposit,
    refreshLoadedViewsAfterExternalChange,
    loadActiveStaysWithoutDeposit,
    createSecurityDeposit,
    recordDepositReceipt,
    verifyPendingDepositReceipt,
    recordDepositDeduction,
    recordDepositRefund,
    reverseDepositTransaction,
    settleSecurityDeposit,
  };
}
