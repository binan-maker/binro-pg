import type { PropertyRole } from '@/features/access/types';
import type { PropertyStatus } from '@/lib/supabase/types';

import { fetchReportsPropertyDataset } from './repository';
import type {
  ReportsAccessSyncInput,
  ReportsClientResolverResult,
  ReportsSnapshot,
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
      return 'You do not have active permission to view operational reports for this property.';
    }
    return raw;
  }
  return 'Unable to load operational report data right now.';
}

export function createInitialReportsSnapshot(): ReportsSnapshot {
  return {
    propertyId: null,
    propertyName: null,
    role: null,
    loadStatus: 'idle',
    isRefreshing: false,
    loadError: null,
    lastLoadedAtIso: null,
    todayIst: null,
    dataset: null,
    isTruncated: false,
    truncatedEntities: [],
  };
}

export interface ReportsControllerOptions {
  resolveClient: () => ReportsClientResolverResult;
  getTodayIst: () => string;
  getNowIso?: () => string;
}

export interface ReportsController {
  getSnapshot: () => ReportsSnapshot;
  subscribe: (listener: () => void) => () => void;
  syncAccess: (input: ReportsAccessSyncInput) => void;
  loadReports: () => Promise<void>;
  refreshReports: () => Promise<void>;
  refreshLoadedViewsAfterExternalChange: () => Promise<void>;
  dispose: () => void;
}

export function createReportsController(
  options: ReportsControllerOptions
): ReportsController {
  let state: ReportsSnapshot = createInitialReportsSnapshot();
  const listeners = new Set<() => void>();

  let disposed = false;
  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activePropertyName: string | null = null;
  let activeRole: PropertyRole | null = null;
  let activePropertyStatus: PropertyStatus | null = null;
  let isAccessResolving = true;
  let accessEpoch = 0;
  let nextLoadToken = 0;

  let inFlightContextKey: string | null = null;
  let inFlightPromise: Promise<void> | null = null;
  let queuedRefreshAfterInFlight = false;

  function emit(nextState: ReportsSnapshot): void {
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

  function syncAccess(input: ReportsAccessSyncInput): void {
    if (disposed) {
      return;
    }

    const changed =
      input.userId !== activeUserId ||
      input.activePropertyId !== activePropertyId ||
      input.activePropertyName !== activePropertyName ||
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
    activePropertyName = input.activePropertyName;
    activeRole = input.activeRole;
    activePropertyStatus = input.propertyStatus;
    isAccessResolving = input.isAccessResolving;

    if (contextChanged) {
      accessEpoch += 1;
      nextLoadToken += 1;
      inFlightContextKey = null;
      inFlightPromise = null;
      queuedRefreshAfterInFlight = false;
      const eligibleMeta =
        activePropertyStatus === 'active' &&
        (activeRole === 'owner' || activeRole === 'warden');
      emit({
        ...createInitialReportsSnapshot(),
        propertyId: eligibleMeta ? activePropertyId : null,
        propertyName: eligibleMeta ? activePropertyName : null,
        role: eligibleMeta ? activeRole : null,
      });
    } else if (state.propertyName !== activePropertyName) {
      emit({
        ...state,
        propertyName: activePropertyName,
      });
    }
  }

  async function executeReportsFetch(isRefresh: boolean): Promise<void> {
    if (
      disposed ||
      !hasEligibleAccess() ||
      !activePropertyId ||
      !activeUserId ||
      (activeRole !== 'owner' && activeRole !== 'warden')
    ) {
      return;
    }

    const propertyId = activePropertyId;
    const propertyName = activePropertyName;
    const userId = activeUserId;
    const role = activeRole;
    const epoch = accessEpoch;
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
        state.loadStatus === 'ready' &&
        state.dataset !== null;

      emit({
        ...state,
        propertyId,
        propertyName,
        role,
        loadStatus: keepVisibleContent ? 'ready' : 'loading',
        isRefreshing: keepVisibleContent,
        loadError: keepVisibleContent ? state.loadError : null,
      });

      const resolved = options.resolveClient();
      if (!resolved.ok) {
        if (
          !isContextCurrent(epoch, propertyId, userId) ||
          token !== nextLoadToken
        ) {
          return;
        }
        emit({
          ...state,
          propertyId,
          propertyName,
          role,
          loadStatus: keepVisibleContent ? 'ready' : 'error',
          isRefreshing: false,
          loadError: resolved.message,
        });
        return;
      }

      try {
        const dataset = await fetchReportsPropertyDataset(
          resolved.client,
          propertyId
        );
        if (
          !isContextCurrent(epoch, propertyId, userId) ||
          token !== nextLoadToken
        ) {
          return;
        }

        emit({
          propertyId,
          propertyName,
          role,
          loadStatus: 'ready',
          isRefreshing: false,
          loadError: null,
          lastLoadedAtIso: (
            options.getNowIso ?? (() => new Date().toISOString())
          )(),
          todayIst: options.getTodayIst(),
          dataset,
          isTruncated: dataset.isTruncated,
          truncatedEntities: dataset.truncatedEntities,
        });
      } catch (error) {
        if (
          !isContextCurrent(epoch, propertyId, userId) ||
          token !== nextLoadToken
        ) {
          return;
        }
        emit({
          ...state,
          propertyId,
          propertyName,
          role,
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

  async function loadReports(): Promise<void> {
    if (!hasEligibleAccess() || !activePropertyId) {
      return;
    }
    if (
      state.propertyId === activePropertyId &&
      state.loadStatus === 'ready' &&
      state.dataset !== null
    ) {
      return;
    }
    await executeReportsFetch(false);
  }

  async function refreshReports(): Promise<void> {
    if (!hasEligibleAccess() || !activePropertyId) {
      return;
    }
    await executeReportsFetch(true);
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
      await executeReportsFetch(state.loadStatus === 'ready');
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
    loadReports,
    refreshReports,
    refreshLoadedViewsAfterExternalChange,
    dispose,
  };
}
