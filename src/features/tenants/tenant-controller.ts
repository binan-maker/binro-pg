import type { PropertyInvalidationBus } from '@/features/access/property-invalidation';

import { classifyAndMapTenantError } from './errors';
import {
  DEFAULT_TENANT_PAGE_SIZE,
  fetchTenantDetail,
  fetchTenantDirectoryPage,
  mapTenantRow,
} from './repository';
import type {
  CreateTenantInput,
  TenantActionResult,
  TenantClientResolverResult,
  TenantDetailState,
  TenantDirectoryFilter,
  TenantDirectoryItem,
  TenantRecord,
  TenantSnapshot,
  TenantStatus,
  UpdateTenantInput,
} from './types';
import {
  validateTenantArchivePrecondition,
  validateTenantFormInput,
} from './validation';

export interface TenantAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activeRole: 'owner' | 'warden' | null;
  propertyStatus: 'active' | 'archived' | null;
  isAccessResolving: boolean;
}

export interface TenantControllerOptions {
  resolveClient: () => TenantClientResolverResult;
  pageSize?: number;
  invalidationBus?: PropertyInvalidationBus;
}

export interface TenantController {
  getSnapshot(): TenantSnapshot;
  subscribe(listener: (snapshot: TenantSnapshot) => void): () => void;
  syncAccess(access: TenantAccessSyncInput): void;
  refreshDirectory(): Promise<void>;
  loadMore(): Promise<void>;
  setSearchQuery(query: string): Promise<void>;
  setFilter(filter: TenantDirectoryFilter): Promise<void>;
  loadTenantDetail(tenantId: string): Promise<void>;
  refreshTenantDetail(): Promise<void>;
  clearTenantDetail(): void;
  createTenant(input: CreateTenantInput): Promise<TenantActionResult<TenantRecord>>;
  updateTenant(input: UpdateTenantInput): Promise<TenantActionResult<TenantRecord>>;
  setTenantStatus(
    tenantId: string,
    status: TenantStatus
  ): Promise<TenantActionResult<TenantRecord>>;
  clearActionError(): void;
  dispose(): void;
}

const INITIAL_DETAIL_STATE: TenantDetailState = {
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
};

const INITIAL_SNAPSHOT: TenantSnapshot = {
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
  detail: { ...INITIAL_DETAIL_STATE },
};

function deduplicateDirectoryItems(
  existing: readonly TenantDirectoryItem[],
  incoming: readonly TenantDirectoryItem[]
): TenantDirectoryItem[] {
  const byId = new Map<string, TenantDirectoryItem>();
  for (const item of existing) {
    byId.set(item.tenant.id, item);
  }
  for (const item of incoming) {
    byId.set(item.tenant.id, item);
  }
  return Array.from(byId.values());
}

export function createTenantController(
  options: TenantControllerOptions
): TenantController {
  const pageSize = options.pageSize ?? DEFAULT_TENANT_PAGE_SIZE;
  const listeners = new Set<(snapshot: TenantSnapshot) => void>();

  let state: TenantSnapshot = {
    ...INITIAL_SNAPSHOT,
    detail: { ...INITIAL_DETAIL_STATE },
  };
  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activeRole: 'owner' | 'warden' | null = null;
  let activePropertyStatus: 'active' | 'archived' | null = null;
  let directoryEpoch = 0;
  let detailEpoch = 0;
  let mutationEpoch = 0;
  let mutationInFlight = false;
  let disposed = false;

  function emit(next: TenantSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function isDirectoryContextCurrent(
    epoch: number,
    propertyId: string,
    userId: string
  ): boolean {
    return (
      !disposed &&
      epoch === directoryEpoch &&
      activePropertyId === propertyId &&
      activeUserId === userId
    );
  }

  function isDetailContextCurrent(
    epoch: number,
    propertyId: string,
    userId: string,
    tenantId: string
  ): boolean {
    return (
      !disposed &&
      epoch === detailEpoch &&
      activePropertyId === propertyId &&
      activeUserId === userId &&
      state.detail.tenantId === tenantId
    );
  }

  async function executeDirectoryLoad(params: {
    targetPropertyId: string;
    targetUserId: string;
    epoch: number;
    searchQuery: string;
    filter: TenantDirectoryFilter;
    offset: number;
    mode: 'initial' | 'refresh' | 'load_more';
  }): Promise<void> {
    const resolved = options.resolveClient();
    if (!resolved.ok) {
      if (
        !isDirectoryContextCurrent(
          params.epoch,
          params.targetPropertyId,
          params.targetUserId
        )
      ) {
        return;
      }
      const mapped = classifyAndMapTenantError(
        resolved.error ?? new Error(resolved.message),
        'load_directory'
      );
      if (params.mode === 'load_more') {
        emit({
          ...state,
          isLoadingMore: false,
          actionError: mapped.message,
        });
      } else {
        emit({
          ...state,
          propertyId: params.targetPropertyId,
          loadStatus: 'error',
          stayStatus: 'unavailable',
          items: params.mode === 'refresh' ? state.items : [],
          loadError: mapped.message,
          stayError: mapped.message,
          isRefreshing: false,
          isLoadingMore: false,
        });
      }
      return;
    }

    if (params.mode === 'refresh' && state.loadStatus === 'ready') {
      emit({
        ...state,
        isRefreshing: true,
        loadError: null,
      });
    } else if (params.mode === 'load_more') {
      emit({
        ...state,
        isLoadingMore: true,
      });
    } else {
      emit({
        ...state,
        propertyId: params.targetPropertyId,
        loadStatus: 'loading',
        stayStatus: 'loading',
        loadError: null,
        stayError: null,
        isRefreshing: false,
        isLoadingMore: false,
      });
    }

    try {
      const page = await fetchTenantDirectoryPage(resolved.client, {
        propertyId: params.targetPropertyId,
        searchQuery: params.searchQuery,
        filter: params.filter,
        offset: params.offset,
        limit: pageSize,
      });

      if (
        !isDirectoryContextCurrent(
          params.epoch,
          params.targetPropertyId,
          params.targetUserId
        )
      ) {
        return;
      }

      const nextItems =
        params.mode === 'load_more'
          ? deduplicateDirectoryItems(state.items, page.items)
          : page.items;

      emit({
        ...state,
        propertyId: params.targetPropertyId,
        loadStatus: 'ready',
        stayStatus: page.stayStatus,
        items: nextItems,
        totalCount: page.totalCount,
        hasMore: page.hasMore,
        loadError: null,
        stayError: page.stayError,
        isRefreshing: false,
        isLoadingMore: false,
      });
    } catch (error) {
      if (
        !isDirectoryContextCurrent(
          params.epoch,
          params.targetPropertyId,
          params.targetUserId
        )
      ) {
        return;
      }
      const mapped = classifyAndMapTenantError(error, 'load_directory');
      if (params.mode === 'load_more') {
        emit({
          ...state,
          isLoadingMore: false,
          actionError: mapped.message,
        });
        return;
      }
      emit({
        ...state,
        propertyId: params.targetPropertyId,
        loadStatus: 'error',
        stayStatus: 'unavailable',
        items: [],
        totalCount: null,
        hasMore: false,
        loadError: mapped.message,
        stayError: mapped.message,
        isRefreshing: false,
        isLoadingMore: false,
      });
    }
  }

  async function executeDetailLoad(params: {
    targetPropertyId: string;
    targetUserId: string;
    tenantId: string;
    epoch: number;
    isRefresh: boolean;
  }): Promise<void> {
    const resolved = options.resolveClient();
    if (!resolved.ok) {
      if (
        !isDetailContextCurrent(
          params.epoch,
          params.targetPropertyId,
          params.targetUserId,
          params.tenantId
        )
      ) {
        return;
      }
      const mapped = classifyAndMapTenantError(
        resolved.error ?? new Error(resolved.message),
        'load_detail'
      );
      emit({
        ...state,
        detail: {
          ...state.detail,
          tenantId: params.tenantId,
          propertyId: params.targetPropertyId,
          loadStatus: 'error',
          stayStatus: 'unavailable',
          loadError: mapped.message,
          stayError: mapped.message,
          isRefreshing: false,
        },
      });
      return;
    }

    if (params.isRefresh && state.detail.loadStatus === 'ready') {
      emit({
        ...state,
        detail: {
          ...state.detail,
          isRefreshing: true,
          loadError: null,
        },
      });
    }

    try {
      const detail = await fetchTenantDetail(
        resolved.client,
        params.targetPropertyId,
        params.tenantId
      );

      if (
        !isDetailContextCurrent(
          params.epoch,
          params.targetPropertyId,
          params.targetUserId,
          params.tenantId
        )
      ) {
        return;
      }

      if (!detail.found) {
        emit({
          ...state,
          detail: {
            tenantId: params.tenantId,
            propertyId: params.targetPropertyId,
            loadStatus: 'not_found',
            stayStatus: 'ready',
            tenant: null,
            stays: [],
            activeStay: null,
            loadError: null,
            stayError: null,
            isRefreshing: false,
          },
        });
        return;
      }

      emit({
        ...state,
        detail: {
          tenantId: params.tenantId,
          propertyId: params.targetPropertyId,
          loadStatus: 'ready',
          stayStatus: detail.stayStatus,
          tenant: detail.tenant,
          stays: detail.stays,
          activeStay: detail.activeStay,
          loadError: null,
          stayError: detail.stayError,
          isRefreshing: false,
        },
      });
    } catch (error) {
      if (
        !isDetailContextCurrent(
          params.epoch,
          params.targetPropertyId,
          params.targetUserId,
          params.tenantId
        )
      ) {
        return;
      }
      const mapped = classifyAndMapTenantError(error, 'load_detail');
      emit({
        ...state,
        detail: {
          ...state.detail,
          tenantId: params.tenantId,
          propertyId: params.targetPropertyId,
          loadStatus: 'error',
          stayStatus: 'unavailable',
          tenant: null,
          stays: [],
          activeStay: null,
          loadError: mapped.message,
          stayError: mapped.message,
          isRefreshing: false,
        },
      });
    }
  }

  function syncAccess(access: TenantAccessSyncInput): void {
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
    directoryEpoch += 1;
    detailEpoch += 1;
    mutationEpoch += 1;
    mutationInFlight = false;

    if (!nextPropertyId || !nextUserId) {
      emit({
        ...INITIAL_SNAPSHOT,
        detail: { ...INITIAL_DETAIL_STATE },
      });
      return;
    }

    const epoch = directoryEpoch;
    emit({
      ...INITIAL_SNAPSHOT,
      propertyId: nextPropertyId,
      loadStatus: 'loading',
      stayStatus: 'loading',
      detail: { ...INITIAL_DETAIL_STATE },
    });

    void executeDirectoryLoad({
      targetPropertyId: nextPropertyId,
      targetUserId: nextUserId,
      epoch,
      searchQuery: '',
      filter: 'all',
      offset: 0,
      mode: 'initial',
    });
  }

  async function refreshDirectory(): Promise<void> {
    if (disposed || !activePropertyId || !activeUserId) {
      return;
    }
    directoryEpoch += 1;
    const epoch = directoryEpoch;
    const currentCount = state.items.length;
    const reloadLimit =
      currentCount > pageSize
        ? Math.min(currentCount, pageSize * 4)
        : pageSize;

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      await executeDirectoryLoad({
        targetPropertyId: activePropertyId,
        targetUserId: activeUserId,
        epoch,
        searchQuery: state.searchQuery,
        filter: state.filter,
        offset: 0,
        mode: 'refresh',
      });
      return;
    }

    if (state.loadStatus === 'ready') {
      emit({
        ...state,
        isRefreshing: true,
        loadError: null,
      });
    } else {
      emit({
        ...state,
        loadStatus: 'loading',
        stayStatus: 'loading',
        loadError: null,
      });
    }

    const targetPropertyId = activePropertyId;
    const targetUserId = activeUserId;
    try {
      const page = await fetchTenantDirectoryPage(resolved.client, {
        propertyId: targetPropertyId,
        searchQuery: state.searchQuery,
        filter: state.filter,
        offset: 0,
        limit: reloadLimit,
      });
      if (!isDirectoryContextCurrent(epoch, targetPropertyId, targetUserId)) {
        return;
      }
      emit({
        ...state,
        propertyId: targetPropertyId,
        loadStatus: 'ready',
        stayStatus: page.stayStatus,
        items: page.items,
        totalCount: page.totalCount,
        hasMore: page.hasMore,
        loadError: null,
        stayError: page.stayError,
        isRefreshing: false,
        isLoadingMore: false,
      });
    } catch (error) {
      if (!isDirectoryContextCurrent(epoch, targetPropertyId, targetUserId)) {
        return;
      }
      const mapped = classifyAndMapTenantError(error, 'load_directory');
      emit({
        ...state,
        loadStatus: 'error',
        stayStatus: 'unavailable',
        items: [],
        totalCount: null,
        hasMore: false,
        loadError: mapped.message,
        stayError: mapped.message,
        isRefreshing: false,
        isLoadingMore: false,
      });
    }
  }

  async function loadMore(): Promise<void> {
    if (
      disposed ||
      !activePropertyId ||
      !activeUserId ||
      !state.hasMore ||
      state.isLoadingMore ||
      state.loadStatus !== 'ready'
    ) {
      return;
    }
    const epoch = directoryEpoch;
    await executeDirectoryLoad({
      targetPropertyId: activePropertyId,
      targetUserId: activeUserId,
      epoch,
      searchQuery: state.searchQuery,
      filter: state.filter,
      offset: state.items.length,
      mode: 'load_more',
    });
  }

  async function setSearchQuery(query: string): Promise<void> {
    if (disposed) {
      return;
    }
    const nextQuery = query;
    if (!activePropertyId || !activeUserId) {
      emit({
        ...state,
        searchQuery: nextQuery,
      });
      return;
    }

    directoryEpoch += 1;
    const epoch = directoryEpoch;
    emit({
      ...state,
      searchQuery: nextQuery,
      items: [],
      totalCount: null,
      hasMore: false,
      actionError: null,
    });

    await executeDirectoryLoad({
      targetPropertyId: activePropertyId,
      targetUserId: activeUserId,
      epoch,
      searchQuery: nextQuery,
      filter: state.filter,
      offset: 0,
      mode: 'initial',
    });
  }

  async function setFilter(filter: TenantDirectoryFilter): Promise<void> {
    if (disposed) {
      return;
    }
    if (!activePropertyId || !activeUserId) {
      emit({
        ...state,
        filter,
      });
      return;
    }

    directoryEpoch += 1;
    const epoch = directoryEpoch;
    emit({
      ...state,
      filter,
      items: [],
      totalCount: null,
      hasMore: false,
      actionError: null,
    });

    await executeDirectoryLoad({
      targetPropertyId: activePropertyId,
      targetUserId: activeUserId,
      epoch,
      searchQuery: state.searchQuery,
      filter,
      offset: 0,
      mode: 'initial',
    });
  }

  async function loadTenantDetail(tenantId: string): Promise<void> {
    if (disposed || !activePropertyId || !activeUserId) {
      return;
    }

    const trimmedId = tenantId.trim();
    detailEpoch += 1;
    const epoch = detailEpoch;

    if (!trimmedId) {
      emit({
        ...state,
        detail: {
          ...INITIAL_DETAIL_STATE,
          tenantId: '',
          propertyId: activePropertyId,
          loadStatus: 'not_found',
          stayStatus: 'ready',
        },
      });
      return;
    }

    emit({
      ...state,
      detail: {
        ...INITIAL_DETAIL_STATE,
        tenantId: trimmedId,
        propertyId: activePropertyId,
        loadStatus: 'loading',
        stayStatus: 'loading',
      },
    });

    await executeDetailLoad({
      targetPropertyId: activePropertyId,
      targetUserId: activeUserId,
      tenantId: trimmedId,
      epoch,
      isRefresh: false,
    });
  }

  async function refreshTenantDetail(): Promise<void> {
    if (
      disposed ||
      !activePropertyId ||
      !activeUserId ||
      !state.detail.tenantId
    ) {
      return;
    }

    detailEpoch += 1;
    const epoch = detailEpoch;
    await executeDetailLoad({
      targetPropertyId: activePropertyId,
      targetUserId: activeUserId,
      tenantId: state.detail.tenantId,
      epoch,
      isRefresh: true,
    });
  }

  function clearTenantDetail(): void {
    if (disposed) {
      return;
    }
    detailEpoch += 1;
    emit({
      ...state,
      detail: { ...INITIAL_DETAIL_STATE },
    });
  }

  function checkMutationPreconditions():
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
      }
    | {
        ok: false;
        result: TenantActionResult<never>;
      } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Tenant directory controller is no longer active.',
          category: 'unknown',
        },
      };
    }

    if (
      !activeUserId ||
      !activePropertyId ||
      activePropertyStatus !== 'active' ||
      (activeRole !== 'owner' && activeRole !== 'warden')
    ) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Only active owners and wardens of an active property can add or update tenant profiles.',
          category: 'permission',
        },
      };
    }

    if (mutationInFlight) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Another tenant update is already in progress. Please wait.',
          category: 'validation',
        },
      };
    }

    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      epoch: mutationEpoch,
    };
  }

  function isMutationCurrent(
    epoch: number,
    propertyId: string,
    userId: string
  ): boolean {
    return (
      !disposed &&
      epoch === mutationEpoch &&
      activePropertyId === propertyId &&
      activeUserId === userId
    );
  }

  async function runTenantMutation<T>(params: {
    mutationKey: string;
    operation: Parameters<typeof classifyAndMapTenantError>[1];
    execute: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
    }) => Promise<TenantActionResult<T>>;
    onCommitted?: (data: T, ctx: { propertyId: string; userId: string }) => Promise<void>;
  }): Promise<TenantActionResult<T>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    mutationInFlight = true;
    emit({
      ...state,
      isMutating: true,
      activeMutationKey: params.mutationKey,
      actionError: null,
    });

    try {
      const outcome = await params.execute({
        propertyId: pre.propertyId,
        userId: pre.userId,
        epoch: pre.epoch,
      });

      if (!isMutationCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving tenant changes.',
          category: 'unknown',
        };
      }

      if (!outcome.ok) {
        emit({
          ...state,
          isMutating: false,
          activeMutationKey: null,
          actionError: outcome.error,
        });
        return outcome;
      }

      emit({
        ...state,
        isMutating: false,
        activeMutationKey: null,
        actionError: null,
      });

      options.invalidationBus?.publish({
        propertyId: pre.propertyId,
        userId: pre.userId,
        source: 'tenants',
        domains: ['tenants', 'home'],
        reason: 'confirmed',
        mutationKey: params.mutationKey,
      });

      if (params.onCommitted) {
        await params.onCommitted(outcome.data, {
          propertyId: pre.propertyId,
          userId: pre.userId,
        });
      }

      return outcome;
    } catch (error) {
      if (!isMutationCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving tenant changes.',
          category: 'unknown',
        };
      }
      const mapped = classifyAndMapTenantError(error, params.operation);
      emit({
        ...state,
        isMutating: false,
        activeMutationKey: null,
        actionError: mapped.message,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      mutationInFlight = false;
    }
  }

  async function createTenant(
    input: CreateTenantInput
  ): Promise<TenantActionResult<TenantRecord>> {
    return runTenantMutation({
      mutationKey: 'create_tenant',
      operation: 'create_tenant',
      execute: async ({ propertyId }) => {
        const validation = validateTenantFormInput(input);
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapTenantError(
            resolved.error ?? new Error(resolved.message),
            'create_tenant'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.createTenant({
          propertyId,
          fullName: validation.value.fullName,
          phoneE164: validation.value.phoneE164,
          alternatePhoneE164: validation.value.alternatePhoneE164,
          emergencyContactName: validation.value.emergencyContactName,
          emergencyContactPhoneE164:
            validation.value.emergencyContactPhoneE164,
          notes: validation.value.notes,
        });

        if (error || !data) {
          const mapped = classifyAndMapTenantError(
            error ?? new Error('Missing created tenant record'),
            'create_tenant'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        if (data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Created tenant does not belong to the active property.',
            category: 'relationship',
          };
        }

        return { ok: true, data: mapTenantRow(data) };
      },
      onCommitted: async () => {
        await refreshDirectory();
      },
    });
  }

  async function updateTenant(
    input: UpdateTenantInput
  ): Promise<TenantActionResult<TenantRecord>> {
    return runTenantMutation({
      mutationKey: `update_tenant:${input.tenantId}`,
      operation: 'update_tenant',
      execute: async ({ propertyId }) => {
        const trimmedId = input.tenantId.trim();
        if (!trimmedId) {
          return {
            ok: false,
            error: 'Tenant identifier is required.',
            category: 'validation',
          };
        }

        const validation = validateTenantFormInput(input);
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapTenantError(
            resolved.error ?? new Error(resolved.message),
            'update_tenant'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateTenant({
          propertyId,
          tenantId: trimmedId,
          fullName: validation.value.fullName,
          phoneE164: validation.value.phoneE164,
          alternatePhoneE164: validation.value.alternatePhoneE164,
          emergencyContactName: validation.value.emergencyContactName,
          emergencyContactPhoneE164:
            validation.value.emergencyContactPhoneE164,
          notes: validation.value.notes,
        });

        if (error || !data) {
          const mapped = classifyAndMapTenantError(
            error ?? new Error('Missing updated tenant record'),
            'update_tenant'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        if (data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Tenant does not belong to the active property.',
            category: 'relationship',
          };
        }

        return { ok: true, data: mapTenantRow(data) };
      },
      onCommitted: async (updated) => {
        const tasks: Promise<void>[] = [refreshDirectory()];
        if (state.detail.tenantId === updated.id) {
          tasks.push(refreshTenantDetail());
        }
        await Promise.all(tasks);
      },
    });
  }

  async function setTenantStatus(
    tenantId: string,
    status: TenantStatus
  ): Promise<TenantActionResult<TenantRecord>> {
    const operation =
      status === 'archived' ? 'archive_tenant' : 'reactivate_tenant';

    return runTenantMutation({
      mutationKey: `status_tenant:${tenantId}`,
      operation,
      execute: async ({ propertyId }) => {
        const trimmedId = tenantId.trim();
        if (!trimmedId) {
          return {
            ok: false,
            error: 'Tenant identifier is required.',
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapTenantError(
            resolved.error ?? new Error(resolved.message),
            operation
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        if (status === 'archived') {
          // Verify stay status fail-closed before attempting archival.
          const staysRes = await resolved.client.listStaysForTenant(
            propertyId,
            trimmedId
          );
          if (staysRes.error) {
            const mapped = classifyAndMapTenantError(
              staysRes.error,
              'load_stays'
            );
            return {
              ok: false,
              error: mapped.message,
              category: 'archive_guard',
            };
          }

          const hasActive = (staysRes.data ?? []).some(
            (s) =>
              s.property_id === propertyId &&
              s.tenant_id === trimmedId &&
              s.status === 'active'
          );

          const check = validateTenantArchivePrecondition({
            stayStatus: 'ready',
            activeStay: hasActive
              ? {
                  id: 'active-check',
                  propertyId,
                  tenantId: trimmedId,
                  bedId: '',
                  previousStayId: null,
                  checkInDate: '',
                  checkOutDate: null,
                  status: 'active',
                  notes: null,
                  createdAt: '',
                  updatedAt: '',
                  location: null,
                }
              : null,
          });
          if (!check.ok) {
            return {
              ok: false,
              error: check.error,
              category: 'archive_guard',
            };
          }
        }

        const { data, error } = await resolved.client.updateTenant({
          propertyId,
          tenantId: trimmedId,
          status,
        });

        if (error || !data) {
          const mapped = classifyAndMapTenantError(
            error ?? new Error('Missing updated tenant record'),
            operation
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        if (data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Tenant does not belong to the active property.',
            category: 'relationship',
          };
        }

        return { ok: true, data: mapTenantRow(data) };
      },
      onCommitted: async (updated) => {
        const tasks: Promise<void>[] = [refreshDirectory()];
        if (state.detail.tenantId === updated.id) {
          tasks.push(refreshTenantDetail());
        }
        await Promise.all(tasks);
      },
    });
  }

  function clearActionError(): void {
    if (disposed || state.actionError === null) {
      return;
    }
    emit({
      ...state,
      actionError: null,
    });
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    directoryEpoch += 1;
    detailEpoch += 1;
    mutationEpoch += 1;
    activeUserId = null;
    activePropertyId = null;
    activeRole = null;
    activePropertyStatus = null;
    mutationInFlight = false;
    listeners.clear();
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncAccess,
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
    dispose,
  };
}
