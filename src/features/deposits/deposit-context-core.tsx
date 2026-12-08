import {
  createContext,
  type ReactNode,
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
import type { PaymentMethodRecord } from '@/features/payments/types';
import type { AuthSessionStorageAdapter } from '@/lib/supabase/types';

import {
  type DepositController,
  createDepositController,
} from './deposit-controller';
import type {
  CreateSecurityDepositInput,
  DepositAccessSyncInput,
  DepositActionResult,
  DepositChangedMeta,
  DepositClientResolverResult,
  DepositSnapshot,
  DepositStatusFilter,
  DepositTransactionStatusFilter,
  DepositTransactionTypeFilter,
  PersistedDepositTransaction,
  PersistedSecurityDeposit,
  RecordDepositDeductionInput,
  RecordDepositReceiptInput,
  RecordDepositRefundInput,
  ReverseDepositTransactionInput,
  SettleSecurityDepositInput,
  StayWithoutDepositOption,
} from './types';

export interface DepositContextValue extends DepositSnapshot {
  clearActionError: () => void;
  dismissReceiptConflict: () => void;
  dismissNonIdempotentAmbiguityWarning: () => void;
  retryPendingReceiptStorage: () => Promise<void>;
  loadPaymentMethods: (force?: boolean) => Promise<PaymentMethodRecord[]>;
  loadPropertyDeposits: (options?: {
    statusFilter?: DepositStatusFilter;
  }) => Promise<void>;
  refreshPropertyDeposits: () => Promise<void>;
  loadMorePropertyDeposits: () => Promise<void>;
  loadDepositDetail: (depositId: string) => Promise<void>;
  refreshDepositDetail: () => Promise<void>;
  setDepositTransactionFilters: (filters: {
    typeFilter?: DepositTransactionTypeFilter;
    statusFilter?: DepositTransactionStatusFilter;
  }) => Promise<void>;
  loadMoreDepositTransactions: () => Promise<void>;
  clearDepositDetail: () => void;
  loadStayDeposit: (stayId: string) => Promise<void>;
  refreshStayDeposit: () => Promise<void>;
  clearStayDeposit: () => void;
  loadActiveStaysWithoutDeposit: () => Promise<
    DepositActionResult<StayWithoutDepositOption[]>
  >;
  createSecurityDeposit: (
    input: CreateSecurityDepositInput
  ) => Promise<DepositActionResult<PersistedSecurityDeposit>>;
  recordDepositReceipt: (
    input: RecordDepositReceiptInput
  ) => Promise<DepositActionResult<PersistedDepositTransaction>>;
  verifyPendingDepositReceipt: (options?: {
    allowSubmitWithSameKey?: boolean;
  }) => Promise<DepositActionResult<PersistedDepositTransaction | null>>;
  recordDepositDeduction: (
    input: RecordDepositDeductionInput
  ) => Promise<DepositActionResult<PersistedDepositTransaction>>;
  recordDepositRefund: (
    input: RecordDepositRefundInput
  ) => Promise<DepositActionResult<PersistedDepositTransaction>>;
  reverseDepositTransaction: (
    input: ReverseDepositTransactionInput
  ) => Promise<DepositActionResult<PersistedDepositTransaction>>;
  settleSecurityDeposit: (
    input: SettleSecurityDepositInput
  ) => Promise<DepositActionResult<PersistedSecurityDeposit>>;
}

const DepositContext = createContext<DepositContextValue | null>(null);

const INITIAL_DEPOSIT_SNAPSHOT: DepositSnapshot = {
  propertyId: null,
  methods: [],
  methodsLoadStatus: 'idle',
  methodsLoadError: null,
  overview: {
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
    },
  },
  detail: {
    propertyId: null,
    depositId: null,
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
  },
  stayDeposit: {
    propertyId: null,
    stayId: null,
    loadStatus: 'idle',
    isRefreshing: false,
    loadError: null,
    deposit: null,
    balance: null,
    transactions: [],
    methodsByCode: {},
  },
  mutation: {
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
  },
  depositsChangeVersion: 0,
};

const NOT_READY_ERROR: DepositActionResult<never> = {
  ok: false,
  error: 'Deposit controller is not ready yet.',
  category: 'unknown',
  outcome: 'failed',
};

export interface DepositProviderBaseProps {
  access: DepositAccessSyncInput;
  resolveClient: () => DepositClientResolverResult;
  getTodayIst: () => string;
  pendingReceiptStorage?: AuthSessionStorageAdapter;
  onDepositsChanged?: (meta: DepositChangedMeta) => Promise<void> | void;
  invalidationBus?: PropertyInvalidationBus;
  children?: ReactNode;
}

export function DepositProviderBase({
  access,
  resolveClient,
  getTodayIst,
  pendingReceiptStorage,
  onDepositsChanged,
  invalidationBus,
  children,
}: DepositProviderBaseProps) {
  const controllerRef = useRef<DepositController | null>(null);
  const onDepositsChangedRef = useRef(onDepositsChanged);

  useEffect(() => {
    onDepositsChangedRef.current = onDepositsChanged;
  }, [onDepositsChanged]);

  const [snapshot, setSnapshot] = useState<DepositSnapshot>(
    INITIAL_DEPOSIT_SNAPSHOT
  );

  useEffect(() => {
    const controller = createDepositController({
      resolveClient,
      getTodayIst,
      pendingReceiptStorage,
      onDepositsChanged: async (meta) => {
        if (onDepositsChangedRef.current) {
          await onDepositsChangedRef.current(meta);
        }
      },
      invalidationBus,
    });
    controllerRef.current = controller;
    setSnapshot(controller.getSnapshot());

    const unsubscribe = controller.subscribe(() => {
      setSnapshot(controller.getSnapshot());
    });

    return () => {
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [resolveClient, getTodayIst, pendingReceiptStorage, invalidationBus]);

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
    pendingReceiptStorage,
    invalidationBus,
  ]);

  useEffect(() => {
    if (
      !invalidationBus ||
      access.isAccessResolving ||
      !access.userId ||
      !access.activePropertyId ||
      (access.activeRole !== 'owner' && access.activeRole !== 'warden')
    ) {
      return;
    }

    return attachPropertyInvalidationSubscriber({
      bus: invalidationBus,
      userId: access.userId,
      propertyId: access.activePropertyId,
      targetDomains: ['deposits'],
      ignoreSources: ['deposits'],
      onInvalidate: async () => {
        await controllerRef.current?.refreshLoadedViewsAfterExternalChange();
      },
    });
  }, [
    invalidationBus,
    access.userId,
    access.activePropertyId,
    access.activeRole,
    access.isAccessResolving,
  ]);

  const clearActionError = useCallback(() => {
    controllerRef.current?.clearActionError();
  }, []);
  const dismissReceiptConflict = useCallback(() => {
    controllerRef.current?.dismissReceiptConflict();
  }, []);
  const dismissNonIdempotentAmbiguityWarning = useCallback(() => {
    controllerRef.current?.dismissNonIdempotentAmbiguityWarning();
  }, []);
  const retryPendingReceiptStorage = useCallback(async () => {
    await controllerRef.current?.retryPendingReceiptStorage();
  }, []);
  const loadPaymentMethods = useCallback(async (force?: boolean) => {
    if (!controllerRef.current) return [];
    return controllerRef.current.loadPaymentMethods(force);
  }, []);
  const loadPropertyDeposits = useCallback(
    async (opts?: { statusFilter?: DepositStatusFilter }) => {
      await controllerRef.current?.loadPropertyDeposits(opts);
    },
    []
  );
  const refreshPropertyDeposits = useCallback(async () => {
    await controllerRef.current?.refreshPropertyDeposits();
  }, []);
  const loadMorePropertyDeposits = useCallback(async () => {
    await controllerRef.current?.loadMorePropertyDeposits();
  }, []);
  const loadDepositDetail = useCallback(async (depositId: string) => {
    await controllerRef.current?.loadDepositDetail(depositId);
  }, []);
  const refreshDepositDetail = useCallback(async () => {
    await controllerRef.current?.refreshDepositDetail();
  }, []);
  const setDepositTransactionFilters = useCallback(
    async (filters: {
      typeFilter?: DepositTransactionTypeFilter;
      statusFilter?: DepositTransactionStatusFilter;
    }) => {
      await controllerRef.current?.setDepositTransactionFilters(filters);
    },
    []
  );
  const loadMoreDepositTransactions = useCallback(async () => {
    await controllerRef.current?.loadMoreDepositTransactions();
  }, []);
  const clearDepositDetail = useCallback(() => {
    controllerRef.current?.clearDepositDetail();
  }, []);
  const loadStayDeposit = useCallback(async (stayId: string) => {
    await controllerRef.current?.loadStayDeposit(stayId);
  }, []);
  const refreshStayDeposit = useCallback(async () => {
    await controllerRef.current?.refreshStayDeposit();
  }, []);
  const clearStayDeposit = useCallback(() => {
    controllerRef.current?.clearStayDeposit();
  }, []);
  const loadActiveStaysWithoutDeposit = useCallback(async () => {
    if (!controllerRef.current) return NOT_READY_ERROR;
    return controllerRef.current.loadActiveStaysWithoutDeposit();
  }, []);
  const createSecurityDeposit = useCallback(
    async (input: CreateSecurityDepositInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.createSecurityDeposit(input);
    },
    []
  );
  const recordDepositReceipt = useCallback(
    async (input: RecordDepositReceiptInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.recordDepositReceipt(input);
    },
    []
  );
  const verifyPendingDepositReceipt = useCallback(
    async (opts?: { allowSubmitWithSameKey?: boolean }) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.verifyPendingDepositReceipt(opts);
    },
    []
  );
  const recordDepositDeduction = useCallback(
    async (input: RecordDepositDeductionInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.recordDepositDeduction(input);
    },
    []
  );
  const recordDepositRefund = useCallback(
    async (input: RecordDepositRefundInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.recordDepositRefund(input);
    },
    []
  );
  const reverseDepositTransaction = useCallback(
    async (input: ReverseDepositTransactionInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.reverseDepositTransaction(input);
    },
    []
  );
  const settleSecurityDeposit = useCallback(
    async (input: SettleSecurityDepositInput) => {
      if (!controllerRef.current) return NOT_READY_ERROR;
      return controllerRef.current.settleSecurityDeposit(input);
    },
    []
  );

  const value = useMemo<DepositContextValue>(
    () => ({
      ...snapshot,
      clearActionError,
      dismissReceiptConflict,
      dismissNonIdempotentAmbiguityWarning,
      retryPendingReceiptStorage,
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
      loadActiveStaysWithoutDeposit,
      createSecurityDeposit,
      recordDepositReceipt,
      verifyPendingDepositReceipt,
      recordDepositDeduction,
      recordDepositRefund,
      reverseDepositTransaction,
      settleSecurityDeposit,
    }),
    [
      snapshot,
      clearActionError,
      dismissReceiptConflict,
      dismissNonIdempotentAmbiguityWarning,
      retryPendingReceiptStorage,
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
      loadActiveStaysWithoutDeposit,
      createSecurityDeposit,
      recordDepositReceipt,
      verifyPendingDepositReceipt,
      recordDepositDeduction,
      recordDepositRefund,
      reverseDepositTransaction,
      settleSecurityDeposit,
    ]
  );

  return (
    <DepositContext.Provider value={value}>{children}</DepositContext.Provider>
  );
}

export function useDeposits(): DepositContextValue {
  const ctx = useContext(DepositContext);
  if (!ctx) {
    throw new Error('useDeposits must be used within a DepositProvider.');
  }
  return ctx;
}
