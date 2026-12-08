import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type PropertyInvalidationBus,
  attachPropertyInvalidationSubscriber,
} from '@/features/access/property-invalidation';

import type {
  AuthSessionStorageAdapter,
  PaymentStatus,
} from '@/lib/supabase/types';

import {
  type AllocatePaymentMutationResult,
  type PaymentAccessSyncInput,
  type PaymentController,
  type PaymentControllerSnapshot,
  type RecordPaymentMutationResult,
  type ReplacementPaymentMutationResult,
  type ReverseAllocationMutationResult,
  type ReversePaymentMutationResult,
  createPaymentController,
} from './payment-controller';
import type {
  AllocatePaymentToPeriodInput,
  FinancialAuditEventCategory,
  PaymentActionResult,
  PaymentClientResolverResult,
  PaymentDetailBundle,
  PaymentMethodRecord,
  PropertyAuditHistoryState,
  PropertyPaymentLedgerState,
  RecordRentPaymentInput,
  RecordRentPaymentOptions,
  RecordReplacementPaymentInput,
  RecordReplacementPaymentOptions,
  ReversePaymentAllocationInput,
  ReverseRentPaymentInput,
  StayPaymentsState,
  UnresolvedAmbiguousPaymentInfo,
  UnresolvedAmbiguousReplacementInfo,
} from './types';

export interface PaymentContextValue extends PaymentControllerSnapshot {
  loadPaymentMethods: () => Promise<PaymentActionResult<PaymentMethodRecord[]>>;
  loadPropertyLedger: (options?: {
    statusFilter?: PaymentStatus | 'all';
  }) => Promise<PaymentActionResult<PropertyPaymentLedgerState>>;
  refreshPropertyLedger: () => Promise<
    PaymentActionResult<PropertyPaymentLedgerState>
  >;
  loadMorePropertyLedger: () => Promise<
    PaymentActionResult<PropertyPaymentLedgerState>
  >;
  loadStayPayments: (
    tenantId: string,
    stayId?: string | null
  ) => Promise<PaymentActionResult<StayPaymentsState>>;
  refreshStayPayments: (fallback?: {
    tenantId: string;
    stayId?: string | null;
  }) => Promise<PaymentActionResult<StayPaymentsState>>;
  clearStayPayments: () => void;
  loadPaymentDetail: (
    paymentId: string
  ) => Promise<PaymentActionResult<PaymentDetailBundle | null>>;
  refreshPaymentDetail: () => Promise<
    PaymentActionResult<PaymentDetailBundle | null>
  >;
  clearPaymentDetail: () => void;
  loadPropertyAuditHistory: (options?: {
    categoryFilter?: FinancialAuditEventCategory;
  }) => Promise<PaymentActionResult<PropertyAuditHistoryState>>;
  refreshPropertyAuditHistory: () => Promise<
    PaymentActionResult<PropertyAuditHistoryState>
  >;
  loadMorePropertyAuditHistory: () => Promise<
    PaymentActionResult<PropertyAuditHistoryState>
  >;
  clearPropertyAuditHistory: () => void;
  recordRentPayment: (
    input: RecordRentPaymentInput,
    recordOptions?: RecordRentPaymentOptions
  ) => Promise<PaymentActionResult<RecordPaymentMutationResult>>;
  verifyPendingRentPayment: () => Promise<
    PaymentActionResult<RecordPaymentMutationResult>
  >;
  clearPendingAmbiguousPayment: () => void;
  dismissIdempotencyConflict: () => void;
  retryPendingPaymentStorage: () => Promise<
    PaymentActionResult<UnresolvedAmbiguousPaymentInfo | null>
  >;
  allocatePaymentToPeriod: (
    input: AllocatePaymentToPeriodInput
  ) => Promise<PaymentActionResult<AllocatePaymentMutationResult>>;
  reversePaymentAllocation: (
    input: ReversePaymentAllocationInput
  ) => Promise<PaymentActionResult<ReverseAllocationMutationResult>>;
  reverseRentPayment: (
    input: ReverseRentPaymentInput
  ) => Promise<PaymentActionResult<ReversePaymentMutationResult>>;
  recordReplacementPayment: (
    input: RecordReplacementPaymentInput,
    replaceOptions?: RecordReplacementPaymentOptions
  ) => Promise<PaymentActionResult<ReplacementPaymentMutationResult>>;
  verifyPendingReplacementPayment: () => Promise<
    PaymentActionResult<ReplacementPaymentMutationResult>
  >;
  clearPendingAmbiguousReplacement: () => void;
  dismissReplacementConflict: () => void;
  retryPendingReplacementStorage: () => Promise<
    PaymentActionResult<UnresolvedAmbiguousReplacementInfo | null>
  >;
  clearActionError: () => void;
}

export const PaymentContext = createContext<PaymentContextValue | null>(null);

export interface PaymentProviderBaseProps {
  children?: ReactNode;
  access: PaymentAccessSyncInput;
  resolveClient: () => PaymentClientResolverResult;
  onPaymentsChanged?: () => Promise<void>;
  invalidationBus?: PropertyInvalidationBus;
  getTodayIst?: () => string;
  getNowIso?: () => string;
  generateIdempotencyKey?: () => string;
  pendingPaymentStorage?: AuthSessionStorageAdapter;
  pageSize?: number;
  externalRefreshVersion?: number;
}

const INITIAL_SNAPSHOT: PaymentControllerSnapshot = {
  mutation: {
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
  },
  methods: {
    loadStatus: 'idle',
    loadError: null,
    allMethods: [],
    activeMethods: [],
  },
  ledger: {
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
    summary: {
      postedTotalPaise: 0,
      activeAllocatedTotalPaise: 0,
      unallocatedAdvanceTotalPaise: 0,
      reversedTotalPaise: 0,
      postedCount: 0,
      reversedCount: 0,
      totalPaymentCount: 0,
      isTruncated: false,
    },
  },
  stayPayments: {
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
  },
  detail: {
    paymentId: null,
    loadStatus: 'idle',
    isRefreshing: false,
    loadError: null,
    bundle: null,
  },
  auditHistory: {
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
  },
};

const NOT_READY_ERROR = {
  ok: false as const,
  error: 'Rent payment manager is still initializing.',
  category: 'unknown' as const,
  outcome: 'failed' as const,
};

export function PaymentProviderBase({
  children,
  access,
  resolveClient,
  onPaymentsChanged,
  invalidationBus,
  getTodayIst,
  getNowIso,
  generateIdempotencyKey,
  pendingPaymentStorage,
  pageSize,
  externalRefreshVersion,
}: PaymentProviderBaseProps) {
  const controllerRef = useRef<PaymentController | null>(null);
  const onPaymentsChangedRef = useRef(onPaymentsChanged);
  const prevExternalRefreshVersionRef = useRef(externalRefreshVersion);
  const hasExternalRefreshVersion = externalRefreshVersion !== undefined;

  useEffect(() => {
    onPaymentsChangedRef.current = onPaymentsChanged;
  }, [onPaymentsChanged]);

  const [snapshot, setSnapshot] =
    useState<PaymentControllerSnapshot>(INITIAL_SNAPSHOT);

  useEffect(() => {
    const controller = createPaymentController({
      resolveClient,
      onPaymentsChanged: async () => {
        if (onPaymentsChangedRef.current) {
          await onPaymentsChangedRef.current();
        }
      },
      invalidationBus,
      getTodayIst,
      getNowIso,
      generateIdempotencyKey,
      pendingPaymentStorage,
      pageSize,
    });
    controllerRef.current = controller;

    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });

    return () => {
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [
    resolveClient,
    invalidationBus,
    getTodayIst,
    getNowIso,
    generateIdempotencyKey,
    pendingPaymentStorage,
    pageSize,
  ]);

  useEffect(() => {
    if (externalRefreshVersion === prevExternalRefreshVersionRef.current) {
      return;
    }
    prevExternalRefreshVersionRef.current = externalRefreshVersion;
    if (externalRefreshVersion !== undefined) {
      void controllerRef.current?.refreshLoadedFinancialViews();
    }
  }, [externalRefreshVersion]);

  useEffect(() => {
    if (!invalidationBus || access.isAccessResolving) {
      return;
    }
    return attachPropertyInvalidationSubscriber({
      bus: invalidationBus,
      userId: access.userId,
      propertyId: access.activePropertyId,
      targetDomains: ['payments'],
      ignoreSources: hasExternalRefreshVersion
        ? ['payments', 'agreements']
        : ['payments'],
      onInvalidate: async () => {
        await controllerRef.current?.refreshLoadedFinancialViews();
      },
    });
  }, [
    invalidationBus,
    hasExternalRefreshVersion,
    access.userId,
    access.activePropertyId,
    access.isAccessResolving,
  ]);

  useEffect(() => {
    controllerRef.current?.syncAccess({
      userId: access.userId,
      activePropertyId: access.activePropertyId,
      activeRole: access.activeRole,
      propertyStatus: access.propertyStatus,
      isAccessResolving: access.isAccessResolving,
    });
  }, [
    access.userId,
    access.activePropertyId,
    access.activeRole,
    access.propertyStatus,
    access.isAccessResolving,
    resolveClient,
    invalidationBus,
    getTodayIst,
    getNowIso,
    generateIdempotencyKey,
    pendingPaymentStorage,
    pageSize,
  ]);

  const loadPaymentMethods = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.loadPaymentMethods();
  }, []);

  const loadPropertyLedger = useCallback(
    async (ledgerOptions?: { statusFilter?: PaymentStatus | 'all' }) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.loadPropertyLedger(ledgerOptions);
    },
    []
  );

  const refreshPropertyLedger = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.refreshPropertyLedger();
  }, []);

  const loadMorePropertyLedger = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.loadMorePropertyLedger();
  }, []);

  const loadStayPayments = useCallback(
    async (tenantId: string, stayId?: string | null) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.loadStayPayments(tenantId, stayId);
    },
    []
  );

  const refreshStayPayments = useCallback(
    async (fallback?: { tenantId: string; stayId?: string | null }) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.refreshStayPayments(fallback);
    },
    []
  );

  const clearStayPayments = useCallback(() => {
    controllerRef.current?.clearStayPayments();
  }, []);

  const loadPaymentDetail = useCallback(async (paymentId: string) => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.loadPaymentDetail(paymentId);
  }, []);

  const refreshPaymentDetail = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.refreshPaymentDetail();
  }, []);

  const clearPaymentDetail = useCallback(() => {
    controllerRef.current?.clearPaymentDetail();
  }, []);

  const loadPropertyAuditHistory = useCallback(
    async (auditOptions?: { categoryFilter?: FinancialAuditEventCategory }) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.loadPropertyAuditHistory(auditOptions);
    },
    []
  );

  const refreshPropertyAuditHistory = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.refreshPropertyAuditHistory();
  }, []);

  const loadMorePropertyAuditHistory = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.loadMorePropertyAuditHistory();
  }, []);

  const clearPropertyAuditHistory = useCallback(() => {
    controllerRef.current?.clearPropertyAuditHistory();
  }, []);

  const recordRentPayment = useCallback(
    async (
      input: RecordRentPaymentInput,
      recordOptions?: RecordRentPaymentOptions
    ) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.recordRentPayment(input, recordOptions);
    },
    []
  );

  const verifyPendingRentPayment = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.verifyPendingRentPayment();
  }, []);

  const clearPendingAmbiguousPayment = useCallback(() => {
    controllerRef.current?.clearPendingAmbiguousPayment();
  }, []);

  const dismissIdempotencyConflict = useCallback(() => {
    controllerRef.current?.dismissIdempotencyConflict();
  }, []);

  const retryPendingPaymentStorage = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.retryPendingPaymentStorage();
  }, []);

  const allocatePaymentToPeriod = useCallback(
    async (input: AllocatePaymentToPeriodInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.allocatePaymentToPeriod(input);
    },
    []
  );

  const reversePaymentAllocation = useCallback(
    async (input: ReversePaymentAllocationInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.reversePaymentAllocation(input);
    },
    []
  );

  const reverseRentPayment = useCallback(
    async (input: ReverseRentPaymentInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.reverseRentPayment(input);
    },
    []
  );

  const recordReplacementPayment = useCallback(
    async (
      input: RecordReplacementPaymentInput,
      replaceOptions?: RecordReplacementPaymentOptions
    ) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.recordReplacementPayment(
        input,
        replaceOptions
      );
    },
    []
  );

  const verifyPendingReplacementPayment = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.verifyPendingReplacementPayment();
  }, []);

  const clearPendingAmbiguousReplacement = useCallback(() => {
    controllerRef.current?.clearPendingAmbiguousReplacement();
  }, []);

  const dismissReplacementConflict = useCallback(() => {
    controllerRef.current?.dismissReplacementConflict();
  }, []);

  const retryPendingReplacementStorage = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.retryPendingReplacementStorage();
  }, []);

  const clearActionError = useCallback(() => {
    controllerRef.current?.clearActionError();
  }, []);

  const value = useMemo<PaymentContextValue>(
    () => ({
      ...snapshot,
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
    }),
    [
      snapshot,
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
    ]
  );

  return (
    <PaymentContext.Provider value={value}>{children}</PaymentContext.Provider>
  );
}

export function usePayments(): PaymentContextValue {
  const ctx = useContext(PaymentContext);
  if (!ctx) {
    throw new Error('usePayments must be used within a PaymentProvider.');
  }
  return ctx;
}
