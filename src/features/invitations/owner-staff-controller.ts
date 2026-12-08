import {
  attachPropertyInvalidationSubscriber,
  getSharedPropertyInvalidationBus,
  type PropertyInvalidationBus,
} from '@/features/access/property-invalidation';

import { classifyAndMapStaffRosterError } from './staff-errors';
import {
  clampWardenRosterLimit,
  computeWardenRosterCounts,
  listPropertyWardenRosterRpc,
  reactivateWardenMembershipRpc,
  revokeWardenMembershipRpc,
  suspendWardenMembershipRpc,
} from './staff-repository';
import {
  WARDEN_ROSTER_DEFAULT_LIMIT,
  type OwnerStaffSnapshot,
  type StaffLifecycleActionOutcome,
  type StaffRosterClientResolverResult,
  type StaffRosterRefreshOutcome,
  type WardenLifecycleAction,
  type WardenLifecycleTransitionResult,
} from './staff-types';

export interface OwnerStaffControllerOptions {
  resolveClient: () => StaffRosterClientResolverResult;
  invalidationBus?: PropertyInvalidationBus;
  pageSize?: number;
  nowIso?: () => string;
}

export interface OwnerStaffController {
  getSnapshot(): OwnerStaffSnapshot;
  subscribe(listener: (snapshot: OwnerStaffSnapshot) => void): () => void;
  setContext(propertyId: string | null, userId: string | null): void;
  refreshRoster(): Promise<StaffRosterRefreshOutcome>;
  suspendWarden(membershipId: string): Promise<StaffLifecycleActionOutcome>;
  reactivateWarden(membershipId: string): Promise<StaffLifecycleActionOutcome>;
  revokeWarden(membershipId: string): Promise<StaffLifecycleActionOutcome>;
  clearFeedback(): void;
  dispose(): void;
}

function createEmptySnapshot(
  propertyId: string | null = null,
  userId: string | null = null
): OwnerStaffSnapshot {
  return {
    propertyId,
    userId,
    loadStatus: 'idle',
    members: [],
    counts: { total: 0, active: 0, suspended: 0, invited: 0, revoked: 0 },
    hasMore: false,
    loadError: null,
    loadErrorCategory: null,
    mutatingMembershipId: null,
    mutatingAction: null,
    feedback: null,
    lastLoadedAt: null,
  };
}

function buildTransitionFeedbackMessage(
  result: WardenLifecycleTransitionResult
): string {
  if (!result.changed) {
    if (result.status === 'suspended') {
      return 'Warden was already suspended. Roster has been synced.';
    }
    if (result.status === 'active') {
      return 'Warden was already active. Roster has been synced.';
    }
    return 'Warden access was already revoked. Roster has been synced.';
  }

  if (result.action === 'suspended') {
    return 'Warden suspended. They can no longer access this property until reactivated.';
  }
  if (result.action === 'reactivated') {
    return 'Warden reactivated. They can access this property again.';
  }
  return 'Warden access permanently revoked for this property.';
}

/**
 * Pure, testable controller for owner-side warden roster listing and lifecycle
 * transitions (suspend, reactivate, revoke).
 *
 * Security & correctness invariants:
 * - All reads and mutations execute exclusively through server-side RPCs.
 * - Immediately wipes cached roster state on property switch, user switch, or sign-out.
 * - Discards stale out-of-order responses using monotonic `contextEpoch` + `loadGeneration`.
 * - Single-flight mutex blocks duplicate concurrent mutations.
 * - Never performs optimistic status flips or reports false success on failure.
 * - Marks ambiguous network/timeout failures explicitly so the user refreshes first.
 * - Publishes `staff` domain invalidation ONLY on confirmed database changes.
 */
export function createOwnerStaffController(
  options: OwnerStaffControllerOptions
): OwnerStaffController {
  const nowIso = options.nowIso ?? (() => new Date().toISOString());
  const bus = options.invalidationBus ?? getSharedPropertyInvalidationBus();
  const pageSize = clampWardenRosterLimit(
    options.pageSize ?? WARDEN_ROSTER_DEFAULT_LIMIT
  );

  const listeners = new Set<(snapshot: OwnerStaffSnapshot) => void>();
  let state: OwnerStaffSnapshot = createEmptySnapshot();
  let contextEpoch = 0;
  let loadGeneration = 0;
  let mutationInFlight = false;
  let disposed = false;
  let isPublishingSelf = false;
  let detachInvalidation: (() => void) | null = null;

  function emit(next: OwnerStaffSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function clearInvalidationSubscription(): void {
    if (detachInvalidation) {
      detachInvalidation();
      detachInvalidation = null;
    }
  }

  function isContextCurrent(
    expectedEpoch: number,
    expectedPropertyId: string,
    expectedUserId: string
  ): boolean {
    return (
      !disposed &&
      contextEpoch === expectedEpoch &&
      state.propertyId === expectedPropertyId &&
      state.userId === expectedUserId
    );
  }

  async function refreshRosterInternal(): Promise<StaffRosterRefreshOutcome> {
    if (disposed) {
      return {
        ok: false,
        error: 'Staff controller has been disposed.',
        category: 'unknown',
      };
    }

    const activePropertyId = state.propertyId;
    const activeUserId = state.userId;
    if (!activePropertyId || !activeUserId) {
      return {
        ok: false,
        error: 'Only the active property owner can view the warden roster.',
        category: 'permission',
      };
    }

    const startEpoch = contextEpoch;
    loadGeneration += 1;
    const startGeneration = loadGeneration;

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapStaffRosterError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: false }
      );
      if (
        isContextCurrent(startEpoch, activePropertyId, activeUserId) &&
        loadGeneration === startGeneration
      ) {
        emit({
          ...state,
          loadStatus: 'error',
          loadError: mapped.message,
          loadErrorCategory: mapped.category,
        });
      }
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    }

    emit({
      ...state,
      loadStatus: 'loading',
      loadError: null,
      loadErrorCategory: null,
    });

    try {
      const members = await listPropertyWardenRosterRpc(
        resolved.client,
        activePropertyId,
        { limit: pageSize, offset: 0 }
      );

      if (
        !isContextCurrent(startEpoch, activePropertyId, activeUserId) ||
        loadGeneration !== startGeneration
      ) {
        return {
          ok: false,
          error: 'Active property changed while loading the warden roster.',
          category: 'auth',
          stale: true,
        };
      }

      emit({
        ...state,
        loadStatus: 'loaded',
        members,
        counts: computeWardenRosterCounts(members),
        hasMore: members.length >= pageSize,
        loadError: null,
        loadErrorCategory: null,
        lastLoadedAt: nowIso(),
      });

      return { ok: true, members };
    } catch (error) {
      if (
        !isContextCurrent(startEpoch, activePropertyId, activeUserId) ||
        loadGeneration !== startGeneration
      ) {
        return {
          ok: false,
          error: 'Active property changed while loading the warden roster.',
          category: 'auth',
          stale: true,
        };
      }

      const mapped = classifyAndMapStaffRosterError(error, {
        isMutation: false,
      });

      emit({
        ...state,
        loadStatus: 'error',
        loadError: mapped.message,
        loadErrorCategory: mapped.category,
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    }
  }

  function setContext(propertyId: string | null, userId: string | null): void {
    if (disposed) {
      return;
    }

    const nextPropertyId = propertyId?.trim() || null;
    const nextUserId = userId?.trim() || null;
    const effectivePropertyId =
      nextPropertyId && nextUserId ? nextPropertyId : null;
    const effectiveUserId = nextPropertyId && nextUserId ? nextUserId : null;

    if (
      state.propertyId === effectivePropertyId &&
      state.userId === effectiveUserId
    ) {
      return;
    }

    contextEpoch += 1;
    loadGeneration += 1;
    mutationInFlight = false;
    clearInvalidationSubscription();

    emit(createEmptySnapshot(effectivePropertyId, effectiveUserId));

    if (effectivePropertyId && effectiveUserId) {
      detachInvalidation = attachPropertyInvalidationSubscriber({
        bus,
        userId: effectiveUserId,
        propertyId: effectivePropertyId,
        targetDomains: ['staff'],
        onInvalidate: async () => {
          if (isPublishingSelf) {
            return;
          }
          await refreshRosterInternal();
        },
      });
      void refreshRosterInternal();
    }
  }

  async function executeLifecycleMutation(
    action: WardenLifecycleAction,
    membershipId: string
  ): Promise<StaffLifecycleActionOutcome> {
    if (disposed) {
      return {
        ok: false,
        error: 'Staff controller has been disposed.',
        category: 'unknown',
        isAmbiguous: false,
      };
    }

    const activePropertyId = state.propertyId;
    const activeUserId = state.userId;
    if (!activePropertyId || !activeUserId) {
      return {
        ok: false,
        error: 'Only the active property owner can manage wardens.',
        category: 'permission',
        isAmbiguous: false,
      };
    }

    const trimmedMembershipId = membershipId.trim();
    if (!trimmedMembershipId) {
      const message = 'Invalid warden membership selected.';
      emit({
        ...state,
        feedback: { tone: 'error', message, isAmbiguous: false },
      });
      return {
        ok: false,
        error: message,
        category: 'validation',
        isAmbiguous: false,
      };
    }

    // Single-flight duplicate-submit guard
    if (mutationInFlight || state.mutatingMembershipId !== null) {
      return {
        ok: false,
        error: 'Another warden update is already in progress. Please wait.',
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapStaffRosterError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: true }
      );
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: mapped.message,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: false,
      };
    }

    const startEpoch = contextEpoch;
    mutationInFlight = true;
    emit({
      ...state,
      mutatingMembershipId: trimmedMembershipId,
      mutatingAction: action,
      feedback: null,
    });

    try {
      let result: WardenLifecycleTransitionResult;
      if (action === 'suspend') {
        result = await suspendWardenMembershipRpc(
          resolved.client,
          activePropertyId,
          trimmedMembershipId
        );
      } else if (action === 'reactivate') {
        result = await reactivateWardenMembershipRpc(
          resolved.client,
          activePropertyId,
          trimmedMembershipId
        );
      } else {
        result = await revokeWardenMembershipRpc(
          resolved.client,
          activePropertyId,
          trimmedMembershipId
        );
      }

      if (!isContextCurrent(startEpoch, activePropertyId, activeUserId)) {
        return {
          ok: false,
          error: 'Active property changed during the warden update.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      if (result.changed) {
        isPublishingSelf = true;
        try {
          bus.publish({
            propertyId: activePropertyId,
            userId: activeUserId,
            source: 'staff',
            domains: ['staff'],
            reason: 'confirmed',
            mutationKey: `${result.action}:${result.membershipId}`,
          });
        } finally {
          isPublishingSelf = false;
        }
      }

      const baseMessage = buildTransitionFeedbackMessage(result);
      const refreshed = await refreshRosterInternal();
      const refreshFailed = !refreshed.ok && !refreshed.stale;

      if (!isContextCurrent(startEpoch, activePropertyId, activeUserId)) {
        return {
          ok: false,
          error: 'Active property changed while refreshing the warden roster.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      const finalMessage = refreshFailed
        ? `${baseMessage} Tap Refresh to reload the updated list.`
        : baseMessage;

      emit({
        ...state,
        mutatingMembershipId: null,
        mutatingAction: null,
        feedback: {
          tone: result.changed ? 'success' : 'info',
          message: finalMessage,
          isAmbiguous: false,
        },
      });

      return {
        ok: true,
        result,
        refreshFailed,
        message: finalMessage,
      };
    } catch (error) {
      if (!isContextCurrent(startEpoch, activePropertyId, activeUserId)) {
        return {
          ok: false,
          error: 'Active property changed during the warden update.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      const mapped = classifyAndMapStaffRosterError(error, {
        isMutation: true,
      });

      emit({
        ...state,
        mutatingMembershipId: null,
        mutatingAction: null,
        feedback: {
          tone: mapped.isAmbiguous ? 'warning' : 'error',
          message: mapped.message,
          isAmbiguous: mapped.isAmbiguous,
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: mapped.isAmbiguous,
      };
    } finally {
      if (contextEpoch === startEpoch) {
        mutationInFlight = false;
      }
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setContext,
    refreshRoster: refreshRosterInternal,
    suspendWarden: (membershipId) =>
      executeLifecycleMutation('suspend', membershipId),
    reactivateWarden: (membershipId) =>
      executeLifecycleMutation('reactivate', membershipId),
    revokeWarden: (membershipId) =>
      executeLifecycleMutation('revoke', membershipId),
    clearFeedback() {
      if (disposed || state.feedback === null) {
        return;
      }
      emit({ ...state, feedback: null });
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      contextEpoch += 1;
      loadGeneration += 1;
      mutationInFlight = false;
      clearInvalidationSubscription();
      listeners.clear();
    },
  };
}
