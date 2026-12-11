import { fetchOwnedBusinessesWithProperties } from './business-repository';
import { classifyAndMapOwnershipError } from './errors';
import {
  cancelBusinessOwnershipTransferRpc,
  fetchMyBusinessOwnershipTransferRpc,
  initiateBusinessOwnershipTransferRpc,
} from './repository';
import type {
  BusinessOwnershipTransferRecovery,
  CancelTransferOutcome,
  InitiateTransferOutcome,
  OutgoingTransferSnapshot,
  OwnedBusinessSummary,
  OwnershipBusinessAdapterResolverResult,
  OwnershipClientResolverResult,
} from './types';
import {
  type OutgoingTransferFormInput,
  validateCancelTransferReason,
  validateOutgoingTransferInput,
} from './validation';

export interface OutgoingTransferContextInput {
  userId: string | null;
  preferredBusinessId?: string | null;
}

export interface OutgoingTransferControllerOptions {
  resolveRpcClient: () => OwnershipClientResolverResult;
  resolveBusinessAdapter: () => OwnershipBusinessAdapterResolverResult;
  onOwnershipChanged?: () => Promise<void> | void;
  now?: () => number;
}

export interface OutgoingTransferController {
  getSnapshot(): OutgoingTransferSnapshot;
  subscribe(listener: (snapshot: OutgoingTransferSnapshot) => void): () => void;
  setContext(input: OutgoingTransferContextInput): void;
  selectBusiness(businessId: string): Promise<void>;
  refreshAll(): Promise<void>;
  refreshRecovery(businessId?: string): Promise<void>;
  initiateTransfer(
    input: OutgoingTransferFormInput
  ): Promise<InitiateTransferOutcome>;
  cancelTransfer(
    transferId: string,
    reason?: string | null
  ): Promise<CancelTransferOutcome>;
  clearFeedback(): void;
  clearMutationError(): void;
  dispose(): void;
}

function createInitialSnapshot(): OutgoingTransferSnapshot {
  return {
    loadStatus: 'idle',
    userId: null,
    businesses: [],
    selectedBusinessId: null,
    selectedBusiness: null,
    recoveryStatus: 'idle',
    recovery: null,
    loadError: null,
    recoveryError: null,
    mutationStatus: 'idle',
    mutationError: null,
    mutationErrorCategory: null,
    lastCancelled: null,
    feedback: null,
    ownershipLost: false,
  };
}

function pickSelectedBusiness(
  businesses: readonly OwnedBusinessSummary[],
  preferredIds: (string | null | undefined)[]
): OwnedBusinessSummary | null {
  for (const preferredId of preferredIds) {
    if (preferredId) {
      const match = businesses.find((b) => b.id === preferredId);
      if (match) {
        return match;
      }
    }
  }
  const activeWithProperties = businesses.find(
    (b) => b.status === 'active' && b.properties.length > 0
  );
  if (activeWithProperties) {
    return activeWithProperties;
  }
  const active = businesses.find((b) => b.status === 'active');
  return active ?? businesses[0] ?? null;
}

export function createOutgoingTransferController(
  options: OutgoingTransferControllerOptions
): OutgoingTransferController {
  const now = options.now ?? Date.now;
  let snapshot: OutgoingTransferSnapshot = createInitialSnapshot();
  const listeners = new Set<(snapshot: OutgoingTransferSnapshot) => void>();

  let disposed = false;
  let contextEpoch = 0;
  let recoveryGeneration = 0;
  let currentUserId: string | null = null;
  let preferredBusinessId: string | null = null;
  let mutationLocked = false;

  function emit(next: OutgoingTransferSnapshot) {
    if (disposed) {
      return;
    }
    snapshot = next;
    for (const listener of Array.from(listeners)) {
      listener(snapshot);
    }
  }

  function notifyOwnershipChangedSafely() {
    if (!options.onOwnershipChanged) {
      return;
    }
    try {
      void Promise.resolve(options.onOwnershipChanged()).catch(() => {});
    } catch {
      // Never let external refresh failures crash controller transitions.
    }
  }

  async function refreshRecovery(explicitBusinessId?: string): Promise<void> {
    if (disposed) {
      return;
    }

    const userId = currentUserId;
    const targetBusinessId =
      explicitBusinessId?.trim() || snapshot.selectedBusinessId;
    if (!userId || !targetBusinessId) {
      emit({
        ...snapshot,
        recoveryStatus: 'idle',
        recovery: null,
        recoveryError: null,
      });
      return;
    }

    const capturedEpoch = contextEpoch;
    recoveryGeneration += 1;
    const capturedGen = recoveryGeneration;

    emit({
      ...snapshot,
      recoveryStatus: 'loading',
      recoveryError: null,
    });

    try {
      const rpcResolved = options.resolveRpcClient();
      if (!rpcResolved.ok) {
        throw rpcResolved.error;
      }

      const recovery = await fetchMyBusinessOwnershipTransferRpc(
        rpcResolved.client,
        targetBusinessId,
        now()
      );

      if (
        disposed ||
        capturedEpoch !== contextEpoch ||
        capturedGen !== recoveryGeneration ||
        snapshot.selectedBusinessId !== targetBusinessId
      ) {
        return;
      }

      emit({
        ...snapshot,
        recoveryStatus: 'ready',
        recovery,
        recoveryError: null,
      });
    } catch (err) {
      if (
        disposed ||
        capturedEpoch !== contextEpoch ||
        capturedGen !== recoveryGeneration
      ) {
        return;
      }

      const mapped = classifyAndMapOwnershipError(
        err,
        'recover_business_transfer'
      );
      const lostOwnership =
        mapped.category === 'permission' ||
        mapped.category === 'ownership_changed';

      emit({
        ...snapshot,
        recoveryStatus: 'error',
        recoveryError: mapped.message,
        ownershipLost: snapshot.ownershipLost || lostOwnership,
      });

      if (lostOwnership) {
        notifyOwnershipChangedSafely();
      }
    }
  }

  async function loadBusinessesAndRecovery(params: {
    checkOwnershipLossFromPrior?: boolean;
  }): Promise<void> {
    const userId = currentUserId;
    if (disposed || !userId) {
      return;
    }

    const hadSelectedBefore = snapshot.selectedBusinessId;
    const capturedEpoch = contextEpoch;
    recoveryGeneration += 1;

    emit({
      ...snapshot,
      loadStatus: snapshot.businesses.length === 0 ? 'loading' : snapshot.loadStatus,
      loadError: null,
      userId,
    });

    try {
      const adapterResolved = options.resolveBusinessAdapter();
      if (!adapterResolved.ok) {
        throw adapterResolved.error;
      }

      const businesses = await fetchOwnedBusinessesWithProperties(
        adapterResolved.adapter,
        userId
      );

      if (disposed || capturedEpoch !== contextEpoch) {
        return;
      }

      const selected = pickSelectedBusiness(businesses, [
        snapshot.selectedBusinessId,
        preferredBusinessId,
      ]);

      const previousLost =
        Boolean(params.checkOwnershipLossFromPrior) &&
        Boolean(hadSelectedBefore) &&
        !businesses.some((b) => b.id === hadSelectedBefore);

      emit({
        ...snapshot,
        loadStatus: 'ready',
        userId,
        businesses,
        selectedBusinessId: selected?.id ?? null,
        selectedBusiness: selected,
        loadError: null,
        recovery:
          selected && selected.id === snapshot.selectedBusinessId
            ? snapshot.recovery
            : null,
        recoveryStatus: selected ? 'loading' : 'idle',
        recoveryError: null,
        ownershipLost: snapshot.ownershipLost || previousLost,
      });

      if (previousLost) {
        notifyOwnershipChangedSafely();
      }

      if (selected) {
        await refreshRecovery(selected.id);
      }
    } catch (err) {
      if (disposed || capturedEpoch !== contextEpoch) {
        return;
      }
      const mapped = classifyAndMapOwnershipError(
        err,
        'recover_business_transfer'
      );
      emit({
        ...snapshot,
        loadStatus: 'error',
        loadError: mapped.message,
        recoveryStatus: 'idle',
      });
    }
  }

  function setContext(input: OutgoingTransferContextInput) {
    if (disposed) {
      return;
    }

    const nextUserId = input.userId?.trim() || null;
    const nextPreferredBusinessId = input.preferredBusinessId?.trim() || null;

    if (!nextUserId) {
      if (currentUserId !== null || snapshot.loadStatus !== 'idle') {
        contextEpoch += 1;
        recoveryGeneration += 1;
        currentUserId = null;
        preferredBusinessId = null;
        mutationLocked = false;
        emit(createInitialSnapshot());
      }
      return;
    }

    if (nextUserId !== currentUserId) {
      contextEpoch += 1;
      recoveryGeneration += 1;
      currentUserId = nextUserId;
      preferredBusinessId = nextPreferredBusinessId;
      mutationLocked = false;
      emit({
        ...createInitialSnapshot(),
        loadStatus: 'loading',
        userId: nextUserId,
      });
      void loadBusinessesAndRecovery({ checkOwnershipLossFromPrior: false });
      return;
    }

    if (
      nextPreferredBusinessId &&
      nextPreferredBusinessId !== preferredBusinessId
    ) {
      preferredBusinessId = nextPreferredBusinessId;
      const match = snapshot.businesses.find(
        (b) => b.id === nextPreferredBusinessId
      );
      if (match && match.id !== snapshot.selectedBusinessId) {
        void selectBusiness(match.id);
      }
    }
  }

  async function selectBusiness(businessId: string): Promise<void> {
    if (disposed) {
      return;
    }
    const target = snapshot.businesses.find((b) => b.id === businessId.trim());
    if (!target) {
      return;
    }
    if (target.id === snapshot.selectedBusinessId && snapshot.recoveryStatus === 'ready') {
      return;
    }
    emit({
      ...snapshot,
      selectedBusinessId: target.id,
      selectedBusiness: target,
      recoveryStatus: 'loading',
      recovery: null,
      recoveryError: null,
      mutationError: null,
      mutationErrorCategory: null,
      feedback: null,
    });
    await refreshRecovery(target.id);
  }

  async function refreshAll(): Promise<void> {
    if (disposed || !currentUserId) {
      return;
    }
    await loadBusinessesAndRecovery({ checkOwnershipLossFromPrior: true });
  }

  async function initiateTransfer(
    input: OutgoingTransferFormInput
  ): Promise<InitiateTransferOutcome> {
    if (disposed) {
      return {
        ok: false,
        error: 'Ownership transfer action cancelled.',
        category: 'unknown',
      };
    }

    if (!currentUserId) {
      return {
        ok: false,
        error: 'Sign in with your verified Indian mobile number first.',
        category: 'auth',
      };
    }

    const validation = validateOutgoingTransferInput(input);
    if (!validation.isValid) {
      emit({
        ...snapshot,
        mutationError: validation.summaryError,
        mutationErrorCategory: 'validation',
      });
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
      };
    }

    if (mutationLocked || snapshot.mutationStatus !== 'idle') {
      return {
        ok: false,
        error: 'Another ownership transfer request is already in progress.',
        category: 'validation',
      };
    }

    const capturedEpoch = contextEpoch;
    mutationLocked = true;

    emit({
      ...snapshot,
      mutationStatus: 'initiating',
      mutationError: null,
      mutationErrorCategory: null,
      feedback: null,
    });

    try {
      const rpcResolved = options.resolveRpcClient();
      if (!rpcResolved.ok) {
        throw rpcResolved.error;
      }

      const transfer = await initiateBusinessOwnershipTransferRpc(
        rpcResolved.client,
        {
          businessId: validation.payload.businessId,
          targetOwnerPhone: validation.payload.targetOwnerPhoneE164,
          targetOwnerName: validation.payload.targetOwnerName,
          expiresInDays: validation.payload.expiresInDays,
        }
      );

      if (disposed || capturedEpoch !== contextEpoch) {
        return {
          ok: false,
          error: 'Account context changed before transfer initiation finished.',
          category: 'auth',
        };
      }

      // Immediately refresh recovery from server (with safe deterministic fallback).
      let authoritativeRecovery: BusinessOwnershipTransferRecovery | null = null;
      try {
        authoritativeRecovery = await fetchMyBusinessOwnershipTransferRpc(
          rpcResolved.client,
          transfer.businessId,
          now()
        );
      } catch {
        authoritativeRecovery = {
          hasTransfer: true,
          businessId: transfer.businessId,
          businessName: transfer.businessName,
          businessStatus:
            snapshot.selectedBusiness?.status ?? 'active',
          propertyCount: transfer.propertyCount,
          transferId: transfer.transferId,
          status: 'pending_acceptance',
          isActionablePending: true,
          isExpired: false,
          canCancel: true,
          targetOwnerPhoneE164: transfer.targetOwnerPhoneE164,
          targetOwnerName: transfer.targetOwnerName,
          reason: null,
          expiresAt: transfer.expiresAt,
          acceptedAt: null,
          cancelledAt: null,
          createdAt: new Date(now()).toISOString(),
          updatedAt: new Date(now()).toISOString(),
        };
      }

      if (disposed || capturedEpoch !== contextEpoch) {
        return {
          ok: false,
          error: 'Account context changed before transfer initiation finished.',
          category: 'auth',
        };
      }

      emit({
        ...snapshot,
        mutationStatus: 'idle',
        mutationError: null,
        mutationErrorCategory: null,
        recoveryStatus: 'ready',
        recovery: authoritativeRecovery,
        recoveryError: null,
        feedback: {
          tone: 'success',
          message: `Ownership transfer request sent for ${transfer.businessName}. It remains pending until the recipient verifies and accepts it.`,
        },
      });

      return { ok: true, transfer };
    } catch (err) {
      if (disposed || capturedEpoch !== contextEpoch) {
        return {
          ok: false,
          error: 'Account context changed before transfer initiation finished.',
          category: 'auth',
        };
      }

      const mapped = classifyAndMapOwnershipError(err, 'initiate_transfer');
      const lostOwnership =
        mapped.category === 'permission' ||
        mapped.category === 'ownership_changed';

      emit({
        ...snapshot,
        mutationStatus: 'idle',
        mutationError: mapped.message,
        mutationErrorCategory: mapped.category,
        ownershipLost: snapshot.ownershipLost || lostOwnership,
      });

      if (mapped.category === 'pending_exists') {
        void refreshRecovery(validation.payload.businessId);
      } else if (lostOwnership) {
        notifyOwnershipChangedSafely();
      }

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      mutationLocked = false;
    }
  }

  async function cancelTransfer(
    transferId: string,
    reason?: string | null
  ): Promise<CancelTransferOutcome> {
    if (disposed) {
      return {
        ok: false,
        error: 'Cancellation action aborted.',
        category: 'unknown',
      };
    }

    if (!currentUserId) {
      return {
        ok: false,
        error: 'Sign in with your verified account first.',
        category: 'auth',
      };
    }

    const cleanTransferId = transferId.trim();
    if (!cleanTransferId) {
      return {
        ok: false,
        error: 'No valid pending ownership transfer selected to cancel.',
        category: 'validation',
      };
    }

    if (snapshot.recovery?.hasTransfer && !snapshot.recovery.canCancel) {
      return {
        ok: false,
        error: 'This ownership transfer is not eligible for cancellation.',
        category: 'permission',
      };
    }

    const reasonValidation = validateCancelTransferReason(reason);
    if (!reasonValidation.isValid) {
      emit({
        ...snapshot,
        mutationError: reasonValidation.error,
        mutationErrorCategory: 'validation',
      });
      return {
        ok: false,
        error: reasonValidation.error,
        category: 'validation',
      };
    }

    if (mutationLocked || snapshot.mutationStatus !== 'idle') {
      return {
        ok: false,
        error: 'Another ownership transfer request is already in progress.',
        category: 'validation',
      };
    }

    const capturedEpoch = contextEpoch;
    mutationLocked = true;

    emit({
      ...snapshot,
      mutationStatus: 'cancelling',
      mutationError: null,
      mutationErrorCategory: null,
      feedback: null,
    });

    try {
      const rpcResolved = options.resolveRpcClient();
      if (!rpcResolved.ok) {
        throw rpcResolved.error;
      }

      const cancelled = await cancelBusinessOwnershipTransferRpc(
        rpcResolved.client,
        {
          transferId: cleanTransferId,
          reason: reasonValidation.reason,
        }
      );

      if (disposed || capturedEpoch !== contextEpoch) {
        return {
          ok: false,
          error: 'Account context changed before cancellation finished.',
          category: 'auth',
        };
      }

      emit({
        ...snapshot,
        mutationStatus: 'idle',
        mutationError: null,
        mutationErrorCategory: null,
        lastCancelled: cancelled,
        feedback: {
          tone: 'info',
          message:
            'Pending ownership transfer cancelled. Ownership and all properties remain with your account.',
        },
      });

      await refreshRecovery(cancelled.businessId);
      return { ok: true, cancelled };
    } catch (err) {
      if (disposed || capturedEpoch !== contextEpoch) {
        return {
          ok: false,
          error: 'Account context changed before cancellation finished.',
          category: 'auth',
        };
      }

      const mapped = classifyAndMapOwnershipError(err, 'cancel_transfer');
      const lostOwnership =
        mapped.category === 'permission' ||
        mapped.category === 'ownership_changed' ||
        mapped.category === 'already_accepted';

      emit({
        ...snapshot,
        mutationStatus: 'idle',
        mutationError: mapped.message,
        mutationErrorCategory: mapped.category,
        ownershipLost: snapshot.ownershipLost || lostOwnership,
      });

      if (
        mapped.category === 'expired' ||
        mapped.category === 'cancelled' ||
        mapped.category === 'already_accepted'
      ) {
        void refreshRecovery();
      }
      if (lostOwnership) {
        notifyOwnershipChangedSafely();
      }

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      mutationLocked = false;
    }
  }

  function clearFeedback() {
    if (disposed || !snapshot.feedback) {
      return;
    }
    emit({
      ...snapshot,
      feedback: null,
    });
  }

  function clearMutationError() {
    if (
      disposed ||
      (!snapshot.mutationError && !snapshot.mutationErrorCategory)
    ) {
      return;
    }
    emit({
      ...snapshot,
      mutationError: null,
      mutationErrorCategory: null,
    });
  }

  function dispose() {
    disposed = true;
    listeners.clear();
    mutationLocked = false;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (disposed) {
        return () => {};
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setContext,
    selectBusiness,
    refreshAll,
    refreshRecovery,
    initiateTransfer,
    cancelTransfer,
    clearFeedback,
    clearMutationError,
    dispose,
  };
}
