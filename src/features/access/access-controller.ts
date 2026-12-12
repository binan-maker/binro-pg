import {
  classifyAndMapAccessError,
  isRetryableAccessError,
  summarizeAccessErrorForDiagnostics,
} from './errors';
import { fetchAuthorizedProperties } from './repository';
import type {
  AccessClientResolverResult,
  AccessSnapshot,
  AuthorizedProperty,
  RefreshAccessOptions,
  RefreshAccessResult,
  SwitchPropertyResult,
} from './types';

function isDevDiagnosticsEnabled(): boolean {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
}

export interface AccessAuthState {
  isLoading: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  accessToken?: string | null;
}

export interface AccessControllerOptions {
  resolveClient: () => AccessClientResolverResult;
  nowIso?: () => string;
  retryDelaysMs?: readonly number[];
}

export interface AccessController {
  getSnapshot(): AccessSnapshot;
  subscribe(listener: (snapshot: AccessSnapshot) => void): () => void;
  syncAuthState(auth: AccessAuthState): void;
  refreshAccess(options?: RefreshAccessOptions): Promise<RefreshAccessResult>;
  switchActiveProperty(propertyId: string): Promise<SwitchPropertyResult>;
  dispose(): void;
}

function createEmptySnapshot(
  status: AccessSnapshot['status'],
  userId: string | null
): AccessSnapshot {
  return {
    status,
    userId,
    properties: [],
    activeProperty: null,
    activePropertyId: null,
    hasMultipleProperties: false,
    errorMessage: null,
    errorCategory: null,
    isRefreshing: false,
    lastResolvedAt: null,
    inactiveMembershipCount: 0,
    archivedPropertyCount: 0,
  };
}

function selectAuthorizedProperty(
  properties: AuthorizedProperty[],
  preferredPropertyId: string | null
): AuthorizedProperty | null {
  if (properties.length === 0) {
    return null;
  }

  if (preferredPropertyId) {
    const matched = properties.find((item) => item.id === preferredPropertyId);
    if (matched) {
      return matched;
    }
  }

  return properties[0] ?? null;
}

/**
 * Pure, testable access resolution and multi-property role state machine.
 *
 * Security & lifecycle invariants:
 * - Always resolves authorized properties and per-property role (`owner` | `warden`) from DB.
 * - Fails closed on any error (`status = 'error'`, empty properties, zero permissions).
 * - Immediately wipes cached authorization state on sign-out or user switch.
 * - Discards stale async responses using monotonically increasing `authEpoch` + `requestGeneration`.
 * - Revalidates preferred property selection against current database authorization.
 */
export function createAccessController(
  options: AccessControllerOptions
): AccessController {
  const nowIso = options.nowIso ?? (() => new Date().toISOString());
  const retryDelaysMs = options.retryDelaysMs ?? [];
  const listeners = new Set<(snapshot: AccessSnapshot) => void>();
  const activeRetryTimers = new Set<ReturnType<typeof setTimeout>>();
  const retryResolvers = new Set<() => void>();

  let state: AccessSnapshot = createEmptySnapshot('loading', null);
  let lastAuthState: AccessAuthState = {
    isLoading: true,
    isAuthenticated: false,
    userId: null,
    accessToken: null,
  };

  let authEpoch = 0;
  let requestGeneration = 0;
  let disposed = false;

  // In-memory UI preference keyed by userId ONLY — always revalidated against DB.
  const preferredPropertyByUser = new Map<string, string>();

  let inFlightKey: string | null = null;
  let inFlightPromise: Promise<RefreshAccessResult> | null = null;

  function clearPendingRetryTimers(): void {
    for (const handle of activeRetryTimers) {
      clearTimeout(handle);
    }
    activeRetryTimers.clear();
    for (const resolve of retryResolvers) {
      resolve();
    }
    retryResolvers.clear();
  }

  function waitForRetryDelay(delayMs: number): Promise<void> {
    if (delayMs <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const handle = setTimeout(() => {
        activeRetryTimers.delete(handle);
        retryResolvers.delete(resolve);
        resolve();
      }, delayMs);
      activeRetryTimers.add(handle);
      retryResolvers.add(resolve);
    });
  }

  function emit(next: AccessSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  async function resolveForUser(
    targetUserId: string,
    opts?: { forceFresh?: boolean; preferredPropertyId?: string | null }
  ): Promise<RefreshAccessResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Access controller has been disposed.',
        category: 'unknown',
      };
    }

    if (opts?.preferredPropertyId !== undefined) {
      if (opts.preferredPropertyId) {
        preferredPropertyByUser.set(targetUserId, opts.preferredPropertyId);
      } else {
        preferredPropertyByUser.delete(targetUserId);
      }
    }

    if (opts?.forceFresh) {
      requestGeneration += 1;
      clearPendingRetryTimers();
      inFlightPromise = null;
      inFlightKey = null;
    }

    const requestKey = `${authEpoch}:${requestGeneration}:${targetUserId}`;
    if (inFlightPromise && inFlightKey === requestKey) {
      return inFlightPromise;
    }

    const startEpoch = authEpoch;
    const startGeneration = requestGeneration;

    const initialResolvedClient = options.resolveClient();
    if (!initialResolvedClient.ok) {
      const sourceError =
        initialResolvedClient.error ?? new Error(initialResolvedClient.message);
      const mapped = classifyAndMapAccessError(sourceError);
      if (isDevDiagnosticsEnabled()) {
        console.warn(
          '[BinRo Access] Client resolver failed',
          summarizeAccessErrorForDiagnostics(sourceError)
        );
      }
      if (
        !disposed &&
        startEpoch === authEpoch &&
        startGeneration === requestGeneration
      ) {
        emit({
          ...createEmptySnapshot('error', targetUserId),
          errorMessage: mapped.message,
          errorCategory: mapped.category,
        });
      }
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    }

    const hasResolvedDataAlready =
      state.userId === targetUserId &&
      (state.status === 'owner' ||
        state.status === 'warden' ||
        state.status === 'no_access');

    if (hasResolvedDataAlready) {
      emit({
        ...state,
        isRefreshing: true,
        errorMessage: null,
        errorCategory: null,
      });
    } else {
      emit({
        ...createEmptySnapshot('loading', targetUserId),
        isRefreshing: true,
      });
    }

    const isStaleOrCancelled = (): boolean =>
      disposed ||
      startEpoch !== authEpoch ||
      startGeneration !== requestGeneration ||
      lastAuthState.userId !== targetUserId ||
      !lastAuthState.isAuthenticated;

    const execution = (async (): Promise<RefreshAccessResult> => {
      try {
        for (let attempt = 0; ; attempt += 1) {
          if (isStaleOrCancelled()) {
            return {
              ok: false,
              error: 'Account session changed while checking property access.',
              category: 'auth',
            };
          }

          const currentResolvedClient =
            attempt === 0 ? initialResolvedClient : options.resolveClient();
          if (!currentResolvedClient.ok) {
            const clientErr =
              currentResolvedClient.error ??
              new Error(currentResolvedClient.message);
            const mapped = classifyAndMapAccessError(clientErr);
            if (!isStaleOrCancelled()) {
              emit({
                ...createEmptySnapshot('error', targetUserId),
                errorMessage: mapped.message,
                errorCategory: mapped.category,
                lastResolvedAt: state.lastResolvedAt,
              });
            }
            return {
              ok: false,
              error: mapped.message,
              category: mapped.category,
            };
          }

          try {
            const fetched = await fetchAuthorizedProperties(
              currentResolvedClient.client,
              targetUserId
            );

            if (isStaleOrCancelled()) {
              return {
                ok: false,
                error: 'Account session changed while checking property access.',
                category: 'auth',
              };
            }

            const preferredId = preferredPropertyByUser.get(targetUserId) ?? null;
            const activeProperty = selectAuthorizedProperty(
              fetched.properties,
              preferredId
            );

            if (activeProperty) {
              preferredPropertyByUser.set(targetUserId, activeProperty.id);
            } else {
              preferredPropertyByUser.delete(targetUserId);
            }

            const nextStatus: Exclude<
              AccessSnapshot['status'],
              'loading' | 'unauthenticated' | 'error'
            > = activeProperty ? activeProperty.role : 'no_access';

            if (isDevDiagnosticsEnabled()) {
              console.info('[BinRo Access] Property access resolved', {
                status: nextStatus,
                propertyCount: fetched.properties.length,
                inactiveMembershipCount: fetched.inactiveMembershipCount,
                archivedPropertyCount: fetched.archivedPropertyCount,
                attempt,
              });
            }

            emit({
              status: nextStatus,
              userId: targetUserId,
              properties: fetched.properties,
              activeProperty,
              activePropertyId: activeProperty?.id ?? null,
              hasMultipleProperties: fetched.properties.length > 1,
              errorMessage: null,
              errorCategory: null,
              isRefreshing: false,
              lastResolvedAt: nowIso(),
              inactiveMembershipCount: fetched.inactiveMembershipCount,
              archivedPropertyCount: fetched.archivedPropertyCount,
            });

            return {
              ok: true,
              status: nextStatus,
              activeProperty,
              properties: fetched.properties,
            };
          } catch (error) {
            if (isStaleOrCancelled()) {
              return {
                ok: false,
                error: 'Account session changed while checking property access.',
                category: 'auth',
              };
            }

            const mapped = classifyAndMapAccessError(error);
            const canRetry =
              attempt < retryDelaysMs.length &&
              isRetryableAccessError(error, mapped.category);

            if (isDevDiagnosticsEnabled()) {
              console.warn('[BinRo Access] Property access check error', {
                ...summarizeAccessErrorForDiagnostics(error),
                attempt,
                willRetry: canRetry,
              });
            }

            if (canRetry) {
              const delayMs = retryDelaysMs[attempt] ?? 0;
              await waitForRetryDelay(delayMs);
              continue;
            }

            // Fail closed on any authorization error: clear trusted properties/role immediately.
            emit({
              ...createEmptySnapshot('error', targetUserId),
              errorMessage: mapped.message,
              errorCategory: mapped.category,
              lastResolvedAt: state.lastResolvedAt,
            });

            return {
              ok: false,
              error: mapped.message,
              category: mapped.category,
            };
          }
        }
      } finally {
        if (inFlightKey === requestKey) {
          inFlightPromise = null;
          inFlightKey = null;
        }
      }
    })();

    inFlightKey = requestKey;
    inFlightPromise = execution;
    return execution;
  }

  function syncAuthState(nextAuth: AccessAuthState): void {
    if (disposed) {
      return;
    }

    const prevAuth = lastAuthState;
    lastAuthState = { ...nextAuth };

    if (nextAuth.isLoading) {
      if (
        prevAuth.userId !== nextAuth.userId ||
        prevAuth.isAuthenticated !== nextAuth.isAuthenticated
      ) {
        authEpoch += 1;
        requestGeneration += 1;
        clearPendingRetryTimers();
        inFlightPromise = null;
        inFlightKey = null;
        emit(createEmptySnapshot('loading', null));
      } else if (state.status !== 'loading') {
        emit(createEmptySnapshot('loading', null));
      }
      return;
    }

    if (!nextAuth.isAuthenticated || !nextAuth.userId) {
      if (
        prevAuth.isAuthenticated ||
        prevAuth.userId !== null ||
        prevAuth.isLoading ||
        state.status !== 'unauthenticated' ||
        state.properties.length > 0
      ) {
        authEpoch += 1;
        requestGeneration += 1;
        clearPendingRetryTimers();
        inFlightPromise = null;
        inFlightKey = null;
        preferredPropertyByUser.clear();
        emit(createEmptySnapshot('unauthenticated', null));
      }
      return;
    }

    const userChanged =
      prevAuth.userId !== nextAuth.userId ||
      !prevAuth.isAuthenticated ||
      prevAuth.isLoading;

    const tokenRefreshedInRecoverableState =
      Boolean(nextAuth.accessToken) &&
      prevAuth.accessToken !== nextAuth.accessToken &&
      (state.status === 'error' || state.status === 'no_access');

    if (
      userChanged ||
      tokenRefreshedInRecoverableState ||
      state.status === 'unauthenticated' ||
      state.status === 'loading'
    ) {
      if (prevAuth.userId !== nextAuth.userId) {
        authEpoch += 1;
        requestGeneration += 1;
        clearPendingRetryTimers();
        inFlightPromise = null;
        inFlightKey = null;
        // Never carry over another user's selected property preference.
        if (prevAuth.userId) {
          preferredPropertyByUser.delete(prevAuth.userId);
        }
        emit(createEmptySnapshot('loading', nextAuth.userId));
      }

      void resolveForUser(nextAuth.userId, {
        forceFresh: tokenRefreshedInRecoverableState,
      });
    }
  }

  async function refreshAccess(
    opts?: RefreshAccessOptions
  ): Promise<RefreshAccessResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Access controller has been disposed.',
        category: 'unknown',
      };
    }

    if (
      lastAuthState.isLoading ||
      !lastAuthState.isAuthenticated ||
      !lastAuthState.userId
    ) {
      return {
        ok: false,
        error: 'Sign in with your mobile number before checking property access.',
        category: 'auth',
      };
    }

    return resolveForUser(lastAuthState.userId, {
      forceFresh: opts?.forceFresh ?? true,
      preferredPropertyId: opts?.preferredPropertyId,
    });
  }

  async function switchActiveProperty(
    propertyId: string
  ): Promise<SwitchPropertyResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Access controller has been disposed.',
      };
    }

    const currentUserId = lastAuthState.userId;
    if (
      lastAuthState.isLoading ||
      !lastAuthState.isAuthenticated ||
      !currentUserId
    ) {
      return {
        ok: false,
        error: 'You must be signed in to switch properties.',
      };
    }

    const candidate = state.properties.find(
      (item) => item.id === propertyId && item.status === 'active'
    );
    if (!candidate) {
      return {
        ok: false,
        error: 'Selected property is not accessible under your current account.',
      };
    }

    // Revalidate the switch directly against the database before confirming.
    const refreshed = await resolveForUser(currentUserId, {
      forceFresh: true,
      preferredPropertyId: propertyId,
    });

    if (!refreshed.ok) {
      return {
        ok: false,
        error: refreshed.error,
      };
    }

    const verifiedTarget = refreshed.properties.find(
      (item) => item.id === propertyId && item.status === 'active'
    );
    if (!verifiedTarget) {
      return {
        ok: false,
        error:
          'Access to the selected property is no longer active. Showing current authorized access instead.',
      };
    }

    return {
      ok: true,
      activeProperty: verifiedTarget,
    };
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    authEpoch += 1;
    requestGeneration += 1;
    clearPendingRetryTimers();
    inFlightPromise = null;
    inFlightKey = null;
    preferredPropertyByUser.clear();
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
    syncAuthState,
    refreshAccess,
    switchActiveProperty,
    dispose,
  };
}
