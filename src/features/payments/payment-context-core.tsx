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
  PaymentActionResult,
  PaymentClientResolverResult,
  PaymentDetailBundle,
  PaymentMethodRecord,
  PropertyPaymentLedgerState,
  RecordRentPaymentInput,
  RecordRentPaymentOptions,
  RecordReplacementPaymentInput,
  ReversePaymentAllocationInput,
  ReverseRentPaymentInput,
  StayPaymentsState,
  UnresolvedAmbiguousPaymentInfo,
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
    input: RecordReplacementPaymentInput
  ) => Promise<PaymentActionResult<ReplacementPaymentMutationResult>>;
  clearActionError: () => void;
}

export const PaymentContext = createContext<PaymentContextValue | null>(null);

export interface PaymentProviderBaseProps {
  children?: ReactNode;
  access: PaymentAccessSyncInput;
  resolveClient: () => PaymentClientResolverResult;
  onPaymentsChanged?: () => Promise<void>;
  getTodayIst?: () => string;
  getNowIso?: () => string;
  generateIdempotencyKey?: () => string;
  pendingPaymentStorage?: AuthSessionStorageAdapter;
  pageSize?: number;
}

const INITIAL_SNAPSHOT: PaymentControllerSnapshot = {
  mutation: {
    propertyId: null,
    isMutating: false,
    isReconciling: false,
    isHydratingPendingPayment: false,
    persistenceError: null,
    activeMutationKey: null,
    actionError: null,
    lastOutcome: null,
    unresolvedAmbiguousPayment: null,
    idempotencyConflict: null,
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
  getTodayIst,
  getNowIso,
  generateIdempotencyKey,
  pendingPaymentStorage,
  pageSize,
}: PaymentProviderBaseProps) {
  const controllerRef = useRef<PaymentController | null>(null);
  const onPaymentsChangedRef = useRef(onPaymentsChanged);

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
    getTodayIst,
    getNowIso,
    generateIdempotencyKey,
    pendingPaymentStorage,
    pageSize,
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
    async (input: RecordReplacementPaymentInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.recordReplacementPayment(input);
    },
    []
  );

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
      recordRentPayment,
      verifyPendingRentPayment,
      clearPendingAmbiguousPayment,
      dismissIdempotencyConflict,
      retryPendingPaymentStorage,
      allocatePaymentToPeriod,
      reversePaymentAllocation,
      reverseRentPayment,
      recordReplacementPayment,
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
      recordRentPayment,
      verifyPendingRentPayment,
      clearPendingAmbiguousPayment,
      dismissIdempotencyConflict,
      retryPendingPaymentStorage,
      allocatePaymentToPeriod,
      reversePaymentAllocation,
      reverseRentPayment,
      recordReplacementPayment,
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
