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

import {
  type TenantAccessSyncInput,
  type TenantController,
  createTenantController,
} from './tenant-controller';
import type {
  CreateTenantInput,
  TenantActionResult,
  TenantClientResolverResult,
  TenantDirectoryFilter,
  TenantRecord,
  TenantSnapshot,
  TenantStatus,
  UpdateTenantInput,
} from './types';

export interface TenantContextValue extends TenantSnapshot {
  refreshDirectory: () => Promise<void>;
  loadMore: () => Promise<void>;
  setSearchQuery: (query: string) => Promise<void>;
  setFilter: (filter: TenantDirectoryFilter) => Promise<void>;
  loadTenantDetail: (tenantId: string) => Promise<void>;
  refreshTenantDetail: () => Promise<void>;
  clearTenantDetail: () => void;
  createTenant: (
    input: CreateTenantInput
  ) => Promise<TenantActionResult<TenantRecord>>;
  updateTenant: (
    input: UpdateTenantInput
  ) => Promise<TenantActionResult<TenantRecord>>;
  setTenantStatus: (
    tenantId: string,
    status: TenantStatus
  ) => Promise<TenantActionResult<TenantRecord>>;
  clearActionError: () => void;
}

export const TenantContext = createContext<TenantContextValue | null>(null);

export interface TenantProviderBaseProps {
  children?: ReactNode;
  access: TenantAccessSyncInput;
  resolveClient: () => TenantClientResolverResult;
  pageSize?: number;
  invalidationBus?: PropertyInvalidationBus;
}

const INITIAL_CONTEXT_SNAPSHOT: TenantSnapshot = {
  propertyId: null,
  loadStatus: 'idle',
  stayStatus: 'loading',
  searchQuery: '',
  filter: 'all',
  items: [],
  totalCount: null,
  hasMore: false,
  isLoadingMore: false,
  isRefreshing: false,
  isMutating: false,
  activeMutationKey: null,
  loadError: null,
  stayError: null,
  actionError: null,
  detail: {
    tenantId: null,
    propertyId: null,
    loadStatus: 'idle',
    stayStatus: 'loading',
    tenant: null,
    stays: [],
    activeStay: null,
    loadError: null,
    stayError: null,
    isRefreshing: false,
  },
};

export function TenantProviderBase({
  children,
  access,
  resolveClient,
  pageSize,
  invalidationBus,
}: TenantProviderBaseProps) {
  const controllerRef = useRef<TenantController | null>(null);
  const [snapshot, setSnapshot] = useState<TenantSnapshot>(
    INITIAL_CONTEXT_SNAPSHOT
  );

  useEffect(() => {
    const controller = createTenantController({
      resolveClient,
      pageSize,
      invalidationBus,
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
  }, [resolveClient, pageSize, invalidationBus]);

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
    pageSize,
    invalidationBus,
  ]);

  useEffect(() => {
    if (!invalidationBus || access.isAccessResolving) {
      return;
    }
    return attachPropertyInvalidationSubscriber({
      bus: invalidationBus,
      userId: access.userId,
      propertyId: access.activePropertyId,
      targetDomains: ['tenants'],
      ignoreSources: ['tenants'],
      onInvalidate: async () => {
        const ctrl = controllerRef.current;
        if (!ctrl) {
          return;
        }
        const jobs: Promise<void>[] = [ctrl.refreshDirectory()];
        if (ctrl.getSnapshot().detail.tenantId) {
          jobs.push(ctrl.refreshTenantDetail());
        }
        await Promise.all(jobs);
      },
    });
  }, [
    invalidationBus,
    access.userId,
    access.activePropertyId,
    access.isAccessResolving,
  ]);

  const refreshDirectory = useCallback(async () => {
    await controllerRef.current?.refreshDirectory();
  }, []);

  const loadMore = useCallback(async () => {
    await controllerRef.current?.loadMore();
  }, []);

  const setSearchQuery = useCallback(async (query: string) => {
    await controllerRef.current?.setSearchQuery(query);
  }, []);

  const setFilter = useCallback(async (filter: TenantDirectoryFilter) => {
    await controllerRef.current?.setFilter(filter);
  }, []);

  const loadTenantDetail = useCallback(async (tenantId: string) => {
    await controllerRef.current?.loadTenantDetail(tenantId);
  }, []);

  const refreshTenantDetail = useCallback(async () => {
    await controllerRef.current?.refreshTenantDetail();
  }, []);

  const clearTenantDetail = useCallback(() => {
    controllerRef.current?.clearTenantDetail();
  }, []);

  const createTenant = useCallback(
    async (
      input: CreateTenantInput
    ): Promise<TenantActionResult<TenantRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Tenant directory is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.createTenant(input);
    },
    []
  );

  const updateTenant = useCallback(
    async (
      input: UpdateTenantInput
    ): Promise<TenantActionResult<TenantRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Tenant directory is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.updateTenant(input);
    },
    []
  );

  const setTenantStatus = useCallback(
    async (
      tenantId: string,
      status: TenantStatus
    ): Promise<TenantActionResult<TenantRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Tenant directory is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.setTenantStatus(tenantId, status);
    },
    []
  );

  const clearActionError = useCallback(() => {
    controllerRef.current?.clearActionError();
  }, []);

  const value = useMemo<TenantContextValue>(
    () => ({
      ...snapshot,
      refreshDirectory,
      loadMore,
      setSearchQuery,
      setFilter,
      loadTenantDetail,
      refreshTenantDetail,
      clearTenantDetail,
      createTenant,
      updateTenant,
      setTenantStatus,
      clearActionError,
    }),
    [
      snapshot,
      refreshDirectory,
      loadMore,
      setSearchQuery,
      setFilter,
      loadTenantDetail,
      refreshTenantDetail,
      clearTenantDetail,
      createTenant,
      updateTenant,
      setTenantStatus,
      clearActionError,
    ]
  );

  return (
    <TenantContext.Provider value={value}>{children}</TenantContext.Provider>
  );
}

export function useTenants(): TenantContextValue {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenants must be used within a TenantProvider.');
  }
  return ctx;
}
