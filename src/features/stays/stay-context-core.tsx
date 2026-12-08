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

import type { PropertyInvalidationBus } from '@/features/access/property-invalidation';

import {
  type StayAccessSyncInput,
  type StayChangedMeta,
  type StayController,
  createStayController,
} from './stay-controller';
import type {
  AllocatableTenantOption,
  AllocateTenantInput,
  AvailableBedOption,
  StayActionResult,
  StayActiveTenantDbRow,
  StayClientResolverResult,
  StayFinancialPrecheck,
  StayRecord,
  StaySnapshot,
  TransferTenantInput,
  UpdateActiveStayNotesInput,
  VacateStayInput,
} from './types';

export interface StayContextValue extends StaySnapshot {
  loadAllocatableTenants: () => Promise<StayActionResult<AllocatableTenantOption[]>>;
  loadAuthoritativeStay: (stayId: string) => Promise<
    StayActionResult<{
      stay: StayRecord;
      tenant: StayActiveTenantDbRow | null;
    }>
  >;
  loadTenantSummary: (
    tenantId: string
  ) => Promise<
    StayActionResult<{
      tenant: StayActiveTenantDbRow | null;
      stays: StayRecord[];
    }>
  >;
  loadStayFinancialPrecheck: (stayId: string) => Promise<StayFinancialPrecheck>;
  allocateTenant: (
    input: AllocateTenantInput,
    context?: {
      tenantStatus?: 'active' | 'archived' | null;
      tenantHasActiveStay?: boolean;
      selectedBedOption?: AvailableBedOption | null;
      bedChecked?: boolean;
    }
  ) => Promise<StayActionResult<StayRecord>>;
  transferTenant: (
    input: TransferTenantInput,
    currentStay: StayRecord | null,
    context?: {
      selectedBedOption?: AvailableBedOption | null;
      bedChecked?: boolean;
    }
  ) => Promise<StayActionResult<StayRecord>>;
  vacateStay: (
    input: VacateStayInput,
    currentStay: StayRecord | null
  ) => Promise<StayActionResult<StayRecord>>;
  updateActiveStayNotes: (
    input: UpdateActiveStayNotesInput,
    currentStay: Pick<StayRecord, 'id' | 'status'> | null
  ) => Promise<StayActionResult<StayRecord>>;
  clearActionError: () => void;
}

export const StayContext = createContext<StayContextValue | null>(null);

export interface StayProviderBaseProps {
  children?: ReactNode;
  access: StayAccessSyncInput;
  resolveClient: () => StayClientResolverResult;
  onStaysChanged?: (meta?: StayChangedMeta) => Promise<void>;
  invalidationBus?: PropertyInvalidationBus;
  getTodayIst?: () => string;
}

const INITIAL_CONTEXT_SNAPSHOT: StaySnapshot = {
  propertyId: null,
  isMutating: false,
  isReconciling: false,
  activeMutationKey: null,
  actionError: null,
  lastOutcome: null,
};

export function StayProviderBase({
  children,
  access,
  resolveClient,
  onStaysChanged,
  invalidationBus,
  getTodayIst,
}: StayProviderBaseProps) {
  const controllerRef = useRef<StayController | null>(null);
  const onStaysChangedRef = useRef(onStaysChanged);

  useEffect(() => {
    onStaysChangedRef.current = onStaysChanged;
  }, [onStaysChanged]);

  const [snapshot, setSnapshot] = useState<StaySnapshot>(
    INITIAL_CONTEXT_SNAPSHOT
  );

  useEffect(() => {
    const controller = createStayController({
      resolveClient,
      onStaysChanged: async (meta) => {
        if (onStaysChangedRef.current) {
          await onStaysChangedRef.current(meta);
        }
      },
      invalidationBus,
      getTodayIst,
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
  }, [resolveClient, invalidationBus, getTodayIst]);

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
  ]);

  const loadAllocatableTenants = useCallback(async () => {
    if (!controllerRef.current) {
      return {
        ok: false as const,
        error: 'Stay manager is still initializing.',
        category: 'unknown' as const,
        outcome: 'failed' as const,
      };
    }
    return controllerRef.current.loadAllocatableTenants();
  }, []);

  const loadAuthoritativeStay = useCallback(async (stayId: string) => {
    if (!controllerRef.current) {
      return {
        ok: false as const,
        error: 'Stay manager is still initializing.',
        category: 'unknown' as const,
        outcome: 'failed' as const,
      };
    }
    return controllerRef.current.loadAuthoritativeStay(stayId);
  }, []);

  const loadTenantSummary = useCallback(async (tenantId: string) => {
    if (!controllerRef.current) {
      return {
        ok: false as const,
        error: 'Stay manager is still initializing.',
        category: 'unknown' as const,
        outcome: 'failed' as const,
      };
    }
    return controllerRef.current.loadTenantSummary(tenantId);
  }, []);

  const loadStayFinancialPrecheck = useCallback(async (stayId: string) => {
    if (!controllerRef.current) {
      return { status: 'unavailable' as const, agreements: [], deposit: null };
    }
    return controllerRef.current.loadStayFinancialPrecheck(stayId);
  }, []);

  const allocateTenant = useCallback<StayContextValue['allocateTenant']>(
    async (input, context) => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Stay manager is still initializing.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
      return controllerRef.current.allocateTenant(input, context);
    },
    []
  );

  const transferTenant = useCallback<StayContextValue['transferTenant']>(
    async (input, currentStay, context) => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Stay manager is still initializing.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
      return controllerRef.current.transferTenant(input, currentStay, context);
    },
    []
  );

  const vacateStay = useCallback<StayContextValue['vacateStay']>(
    async (input, currentStay) => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Stay manager is still initializing.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
      return controllerRef.current.vacateStay(input, currentStay);
    },
    []
  );

  const updateActiveStayNotes = useCallback<
    StayContextValue['updateActiveStayNotes']
  >(async (input, currentStay) => {
    if (!controllerRef.current) {
      return {
        ok: false,
        error: 'Stay manager is still initializing.',
        category: 'unknown',
        outcome: 'failed',
      };
    }
    return controllerRef.current.updateActiveStayNotes(input, currentStay);
  }, []);

  const clearActionError = useCallback(() => {
    controllerRef.current?.clearActionError();
  }, []);

  const value = useMemo<StayContextValue>(
    () => ({
      ...snapshot,
      loadAllocatableTenants,
      loadAuthoritativeStay,
      loadTenantSummary,
      loadStayFinancialPrecheck,
      allocateTenant,
      transferTenant,
      vacateStay,
      updateActiveStayNotes,
      clearActionError,
    }),
    [
      snapshot,
      loadAllocatableTenants,
      loadAuthoritativeStay,
      loadTenantSummary,
      loadStayFinancialPrecheck,
      allocateTenant,
      transferTenant,
      vacateStay,
      updateActiveStayNotes,
      clearActionError,
    ]
  );

  return <StayContext.Provider value={value}>{children}</StayContext.Provider>;
}

export function useStays(): StayContextValue {
  const ctx = useContext(StayContext);
  if (!ctx) {
    throw new Error('useStays must be used within a StayProvider.');
  }
  return ctx;
}
