import type { PropertyRole } from '@/features/access/types';
import type { PropertyStatus } from '@/lib/supabase/types';

import { computeHomeDashboardData, INITIAL_HOME_METRICS } from './metrics';
import { fetchHomePropertyDataset } from './repository';
import type {
  HomeAccessSyncInput,
  HomeClientResolverResult,
  HomeDashboardSnapshot,
} from './types';

function readErrorMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string' &&
    error.message.trim().length > 0
  ) {
    const raw = error.message.trim();
    const lower = raw.toLowerCase();
    if (
      lower.includes('network') ||
      lower.includes('fetch') ||
      lower.includes('timeout') ||
      lower.includes('connection')
    ) {
      return 'Unable to reach the server right now. Check your connection and pull to refresh.';
    }
    if (
      lower.includes('permission') ||
      lower.includes('rls') ||
      lower.includes('not authorized')
    ) {
      return 'You do not have active permission to view dashboard metrics for this property.';
    }
    return raw;
  }
  return 'Unable to load dashboard metrics right now.';
}

export function createInitialHomeSnapshot(): HomeDashboardSnapshot {
  return {
    propertyId: null,
    loadStatus: 'idle',
    isRefreshing: false,
    loadError: null,
    lastLoadedAtIso: null,
    todayIst: null,
    currentMonthLabel: null,
    currentMonthStartIso: null,
    nextMonthStartIso: null,
    metrics: { ...INITIAL_HOME_METRICS },
    alerts: [],
    isTruncated: false,
  };
}

export interface HomeControllerOptions {
  resolveClient: () => HomeClientResolverResult;
  getTodayIst: () => string;
  getNowIso?: () => string;
}

export interface HomeController {
  getSnapshot: () => HomeDashboardSnapshot;
  subscribe: (listener: () => void) => () => void;
  syncAccess: (input: HomeAccessSyncInput) => void;
  loadDashboard: () => Promise<void>;
  refreshDashboard: () => Promise<void>;
  refreshLoadedViewsAfterExternalChange: () => Promise<void>;
  dispose: () => void;
}

export function createHomeController(
  options: HomeControllerOptions
): HomeController {
  let state: HomeDashboardSnapshot = createInitialHomeSnapshot();
  const listeners = new Set<() => void>();

  let disposed = false;
  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activeRole: PropertyRole | null = null;
  let activePropertyStatus: PropertyStatus | null = null;
  let isAccessResolving = true;
  let accessEpoch = 0;
  let nextLoadToken = 0;

  let inFlightContextKey: string | null = null;
  let inFlightPromise: Promise<void> | null = null;
  let queuedRefreshAfterInFlight = false;

  function emit(nextState: HomeDashboardSnapshot): void {
    if (disposed) {
      return;
    }
    state = nextState;
    for (const listener of Array.from(listeners)) {
      listener();
    }
  }

  function hasEligibleAccess(): boolean {
    return Boolean(
      !isAccessResolving &&
        activeUserId &&
        activePropertyId &&
        (activeRole === 'owner' || activeRole === 'warden') &&
        activePropertyStatus === 'active'
    );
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
      activeUserId === userId &&
      activePropertyStatus === 'active'
    );
  }

  function syncAccess(input: HomeAccessSyncInput): void {
    if (disposed) {
      return;
    }

    const changed =
      input.userId !== activeUserId ||
      input.activePropertyId !== activePropertyId ||
      input.activeRole !== activeRole ||
      input.propertyStatus !== activePropertyStatus ||
      input.isAccessResolving !== isAccessResolving;

    if (!changed) {
      return;
    }

    const contextChanged =
      input.userId !== activeUserId ||
      input.activePropertyId !== activePropertyId ||
      input.activeRole !== activeRole ||
      input.propertyStatus !== activePropertyStatus;

    activeUserId = input.userId;
    activePropertyId = input.activePropertyId;
    activeRole = input.activeRole;
    activePropertyStatus = input.propertyStatus;
    isAccessResolving = input.isAccessResolving;

    if (contextChanged) {
      accessEpoch += 1;
      nextLoadToken += 1;
      inFlightContextKey = null;
      inFlightPromise = null;
      queuedRefreshAfterInFlight = false;
      emit({
        ...createInitialHomeSnapshot(),
        propertyId:
          activePropertyStatus === 'active' &&
          (activeRole === 'owner' || activeRole === 'warden')
            ? activePropertyId
            : null,
      });
    }
  }

  async function executeDashboardFetch(isRefresh: boolean): Promise<void> {
    if (disposed || !hasEligibleAccess() || !activePropertyId || !activeUserId) {
      return;
    }

    const propertyId = activePropertyId;
    const userId = activeUserId;
    const epoch = accessEpoch;
    const canManageFinancials = activeRole === 'owner';
    const contextKey = `${epoch}:${userId}:${propertyId}`;

    if (inFlightPromise && inFlightContextKey === contextKey) {
      if (isRefresh) {
        queuedRefreshAfterInFlight = true;
      }
      return inFlightPromise;
    }

    const runOne = async (refreshMode: boolean): Promise<void> => {
      if (!isContextCurrent(epoch, propertyId, userId)) {
        return;
      }

      const token = ++nextLoadToken;
      const keepVisibleContent =
        refreshMode &&
        state.propertyId === propertyId &&
        state.loadStatus === 'ready';

      emit({
        ...state,
        propertyId,
        loadStatus: keepVisibleContent ? 'ready' : 'loading',
        isRefreshing: keepVisibleContent,
        loadError: keepVisibleContent ? state.loadError : null,
      });

      const resolved = options.resolveClient();
      if (!resolved.ok) {
        if (!isContextCurrent(epoch, propertyId, userId) || token !== nextLoadToken) {
          return;
        }
        emit({
          ...state,
          propertyId,
          loadStatus: keepVisibleContent ? 'ready' : 'error',
          isRefreshing: false,
          loadError: resolved.message,
        });
        return;
      }

      try {
        const dataset = await fetchHomePropertyDataset(
          resolved.client,
          propertyId
        );
        if (!isContextCurrent(epoch, propertyId, userId) || token !== nextLoadToken) {
          return;
        }

        const todayIst = options.getTodayIst();
        const computed = computeHomeDashboardData({
          dataset,
          todayIst,
          canManageFinancials,
        });

        emit({
          propertyId,
          loadStatus: 'ready',
          isRefreshing: false,
          loadError: null,
          lastLoadedAtIso: (options.getNowIso ?? (() => new Date().toISOString()))(),
          todayIst: computed.todayIst,
          currentMonthLabel: computed.currentMonthLabel,
          currentMonthStartIso: computed.currentMonthStartIso,
          nextMonthStartIso: computed.nextMonthStartIso,
          metrics: computed.metrics,
          alerts: computed.alerts,
          isTruncated: computed.isTruncated,
        });
      } catch (error) {
        if (!isContextCurrent(epoch, propertyId, userId) || token !== nextLoadToken) {
          return;
        }
        emit({
          ...state,
          propertyId,
          loadStatus: keepVisibleContent ? 'ready' : 'error',
          isRefreshing: false,
          loadError: readErrorMessage(error),
        });
      }
    };

    let loopPromise: Promise<void> | null = null;
    const executeLoop = async (): Promise<void> => {
      try {
        await runOne(isRefresh);
        while (
          queuedRefreshAfterInFlight &&
          isContextCurrent(epoch, propertyId, userId)
        ) {
          queuedRefreshAfterInFlight = false;
          await runOne(true);
        }
      } finally {
        if (
          loopPromise !== null &&
          inFlightContextKey === contextKey &&
          inFlightPromise === loopPromise
        ) {
          inFlightContextKey = null;
          inFlightPromise = null;
          queuedRefreshAfterInFlight = false;
        }
      }
    };

    loopPromise = executeLoop();
    inFlightContextKey = contextKey;
    inFlightPromise = loopPromise;
    return loopPromise;
  }

  async function loadDashboard(): Promise<void> {
    if (!hasEligibleAccess() || !activePropertyId) {
      return;
    }
    if (
      state.propertyId === activePropertyId &&
      state.loadStatus === 'ready'
    ) {
      return;
    }
    await executeDashboardFetch(false);
  }

  async function refreshDashboard(): Promise<void> {
    if (!hasEligibleAccess() || !activePropertyId) {
      return;
    }
    await executeDashboardFetch(true);
  }

  async function refreshLoadedViewsAfterExternalChange(): Promise<void> {
    if (!hasEligibleAccess() || !activePropertyId) {
      return;
    }
    if (
      state.propertyId === activePropertyId &&
      (state.loadStatus === 'ready' ||
        state.loadStatus === 'loading' ||
        state.loadStatus === 'error')
    ) {
      await executeDashboardFetch(state.loadStatus === 'ready');
    }
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    accessEpoch += 1;
    nextLoadToken += 1;
    inFlightContextKey = null;
    inFlightPromise = null;
    queuedRefreshAfterInFlight = false;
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
    loadDashboard,
    refreshDashboard,
    refreshLoadedViewsAfterExternalChange,
    dispose,
  };
}
