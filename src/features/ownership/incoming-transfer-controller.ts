import { fetchCallerProfileFullName } from './business-repository';
import { classifyAndMapOwnershipError } from './errors';
import {
  acceptBusinessOwnershipTransferRpc,
  fetchMyPendingOwnershipTransfersRpc,
} from './repository';
import type {
  AcceptTransferOutcome,
  AcceptedOwnershipTransfer,
  IncomingTransferSnapshot,
  OwnershipBusinessAdapterResolverResult,
  OwnershipClientResolverResult,
  PendingOwnershipTransfer,
  RefreshPendingTransfersOutcome,
} from './types';
import { validateAcceptTransferOwnerName } from './validation';

export interface IncomingTransferAuthState {
  isLoading: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  accessToken?: string | null;
}

export interface IncomingTransferControllerOptions {
  resolveRpcClient: () => OwnershipClientResolverResult;
  resolveBusinessAdapter?: () => OwnershipBusinessAdapterResolverResult;
  onAccepted?: (result: AcceptedOwnershipTransfer) => Promise<void> | void;
  now?: () => number;
}

export interface IncomingTransferController {
  getSnapshot(): IncomingTransferSnapshot;
  subscribe(listener: (snapshot: IncomingTransferSnapshot) => void): () => void;
  syncAuthState(auth: IncomingTransferAuthState): void;
  refreshPendingTransfers(): Promise<RefreshPendingTransfersOutcome>;
  acceptTransfer(
    transferId: string,
    ownerFullName?: string | null
  ): Promise<AcceptTransferOutcome>;
  clearAcceptError(): void;
  clearAcceptedResult(): void;
  dispose(): void;
}

function createInitialSnapshot(): IncomingTransferSnapshot {
  return {
    status: 'loading',
    userId: null,
    transfers: [],
    hasPendingTransfer: false,
    existingProfileFullName: null,
    isProfileFullNameLoaded: false,
    loadErrorMessage: null,
    loadErrorCategory: null,
    acceptStatus: 'idle',
    acceptingTransferId: null,
    acceptedResult: null,
    acceptErrorMessage: null,
    acceptErrorCategory: null,
    isRefreshing: false,
    lastCheckedAt: null,
  };
}

export function createIncomingTransferController(
  options: IncomingTransferControllerOptions
): IncomingTransferController {
  const now = options.now ?? Date.now;
  let snapshot: IncomingTransferSnapshot = createInitialSnapshot();
  const listeners = new Set<(snapshot: IncomingTransferSnapshot) => void>();

  let disposed = false;
  let authEpoch = 0;
  let requestGeneration = 0;
  let currentAuth: IncomingTransferAuthState = {
    isLoading: true,
    isAuthenticated: false,
    userId: null,
    accessToken: null,
  };
  let lastLoadedUserId: string | null = null;
  let inFlightRefresh: {
    promise: Promise<RefreshPendingTransfersOutcome>;
    epoch: number;
  } | null = null;
  let inFlightAccept = false;

  function emit(next: IncomingTransferSnapshot) {
    if (disposed) {
      return;
    }
    snapshot = next;
    for (const listener of Array.from(listeners)) {
      listener(snapshot);
    }
  }

  function resetForUnauthenticated() {
    authEpoch += 1;
    requestGeneration += 1;
    lastLoadedUserId = null;
    inFlightRefresh = null;
    inFlightAccept = false;
    emit({
      ...createInitialSnapshot(),
      status: 'unauthenticated',
    });
  }

  function resetForLoading() {
    authEpoch += 1;
    requestGeneration += 1;
    lastLoadedUserId = null;
    inFlightRefresh = null;
    inFlightAccept = false;
    emit({
      ...createInitialSnapshot(),
      status: 'loading',
    });
  }

  async function refreshPendingTransfers(): Promise<RefreshPendingTransfersOutcome> {
    if (disposed) {
      return {
        ok: false,
        error: 'Ownership transfer check was cancelled.',
        category: 'unknown',
      };
    }

    const userId = currentAuth.userId?.trim() ?? '';
    if (currentAuth.isLoading) {
      return {
        ok: false,
        error: 'Account session is still loading.',
        category: 'auth',
      };
    }

    if (!currentAuth.isAuthenticated || !userId) {
      return {
        ok: false,
        error: 'Sign in with your verified mobile number first.',
        category: 'auth',
      };
    }

    if (inFlightRefresh && inFlightRefresh.epoch === authEpoch) {
      return inFlightRefresh.promise;
    }

    const capturedEpoch = authEpoch;
    requestGeneration += 1;
    const capturedGeneration = requestGeneration;

    const showInitialLoading =
      snapshot.userId !== userId || snapshot.status !== 'ready';

    emit({
      ...snapshot,
      userId,
      status: showInitialLoading ? 'loading' : snapshot.status,
      isRefreshing: true,
      loadErrorMessage: null,
      loadErrorCategory: null,
    });

    const run = async (): Promise<RefreshPendingTransfersOutcome> => {
      try {
        const rpcResolved = options.resolveRpcClient();
        if (!rpcResolved.ok) {
          throw rpcResolved.error;
        }

        const profilePromise: Promise<{ loaded: boolean; fullName: string | null }> =
          options.resolveBusinessAdapter
            ? Promise.resolve().then(async () => {
                const adapterRes = options.resolveBusinessAdapter?.();
                if (!adapterRes || !adapterRes.ok) {
                  return { loaded: false, fullName: null };
                }
                try {
                  const fullName = await fetchCallerProfileFullName(
                    adapterRes.adapter,
                    userId
                  );
                  return { loaded: true, fullName };
                } catch {
                  return { loaded: false, fullName: null };
                }
              })
            : Promise.resolve({ loaded: false, fullName: null });

        const [transfers, profileResult] = await Promise.all([
          fetchMyPendingOwnershipTransfersRpc(rpcResolved.client, now()),
          profilePromise,
        ]);

        if (
          disposed ||
          capturedEpoch !== authEpoch ||
          capturedGeneration !== requestGeneration
        ) {
          return {
            ok: false,
            error: 'Sign-in session changed before transfer check finished.',
            category: 'auth',
          };
        }

        lastLoadedUserId = userId;
        emit({
          ...snapshot,
          status: 'ready',
          userId,
          transfers,
          hasPendingTransfer: transfers.length > 0,
          existingProfileFullName: profileResult.loaded
            ? profileResult.fullName
            : snapshot.existingProfileFullName,
          isProfileFullNameLoaded:
            profileResult.loaded || snapshot.isProfileFullNameLoaded,
          loadErrorMessage: null,
          loadErrorCategory: null,
          isRefreshing: false,
          lastCheckedAt: now(),
        });

        return { ok: true, transfers };
      } catch (err) {
        if (
          disposed ||
          capturedEpoch !== authEpoch ||
          capturedGeneration !== requestGeneration
        ) {
          return {
            ok: false,
            error: 'Sign-in session changed before transfer check finished.',
            category: 'auth',
          };
        }

        const mapped = classifyAndMapOwnershipError(
          err,
          'list_pending_transfers'
        );

        emit({
          ...snapshot,
          status: 'error',
          userId,
          transfers: [],
          hasPendingTransfer: false,
          loadErrorMessage: mapped.message,
          loadErrorCategory: mapped.category,
          isRefreshing: false,
        });

        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
        };
      } finally {
        if (inFlightRefresh && inFlightRefresh.epoch === capturedEpoch) {
          inFlightRefresh = null;
        }
      }
    };

    const promise = run();
    inFlightRefresh = { promise, epoch: capturedEpoch };
    return promise;
  }

  function syncAuthState(auth: IncomingTransferAuthState) {
    if (disposed) {
      return;
    }

    const prevToken = currentAuth.accessToken ?? null;
    const nextToken = auth.accessToken ?? null;

    currentAuth = {
      isLoading: auth.isLoading,
      isAuthenticated: auth.isAuthenticated,
      userId: auth.userId,
      accessToken: nextToken,
    };

    if (auth.isLoading) {
      if (snapshot.status !== 'loading') {
        resetForLoading();
      }
      return;
    }

    const trimmedUserId = auth.userId?.trim() ?? '';
    if (!auth.isAuthenticated || !trimmedUserId) {
      if (snapshot.status !== 'unauthenticated' || snapshot.userId !== null) {
        resetForUnauthenticated();
      }
      return;
    }

    const tokenRefreshedInErrorState =
      Boolean(nextToken) &&
      prevToken !== nextToken &&
      snapshot.status === 'error';

    if (lastLoadedUserId !== trimmedUserId && snapshot.userId !== trimmedUserId) {
      authEpoch += 1;
      requestGeneration += 1;
      inFlightRefresh = null;
      inFlightAccept = false;
      emit({
        ...createInitialSnapshot(),
        status: 'loading',
        userId: trimmedUserId,
      });
      void refreshPendingTransfers();
      return;
    }

    if (
      (lastLoadedUserId !== trimmedUserId || tokenRefreshedInErrorState) &&
      !inFlightRefresh
    ) {
      void refreshPendingTransfers();
    }
  }

  async function acceptTransfer(
    transferId: string,
    ownerFullName?: string | null
  ): Promise<AcceptTransferOutcome> {
    if (disposed) {
      return {
        ok: false,
        error: 'Ownership transfer action cancelled.',
        category: 'unknown',
        isTerminalTransferError: false,
      };
    }

    const userId = currentAuth.userId?.trim() ?? '';
    if (!currentAuth.isAuthenticated || !userId) {
      return {
        ok: false,
        error: 'Sign in with your verified Indian mobile number to accept this transfer.',
        category: 'auth',
        isTerminalTransferError: false,
      };
    }

    const cleanTransferId = transferId.trim();
    if (!cleanTransferId) {
      return {
        ok: false,
        error: 'Select a valid pending ownership transfer to accept.',
        category: 'validation',
        isTerminalTransferError: false,
      };
    }

    const nameValidation = validateAcceptTransferOwnerName(ownerFullName);
    if (!nameValidation.isValid) {
      emit({
        ...snapshot,
        acceptStatus: 'error',
        acceptErrorMessage: nameValidation.error,
        acceptErrorCategory: 'validation',
      });
      return {
        ok: false,
        error: nameValidation.error,
        category: 'validation',
        isTerminalTransferError: false,
      };
    }

    if (inFlightAccept) {
      return {
        ok: false,
        error: 'Ownership transfer acceptance is already in progress.',
        category: 'validation',
        isTerminalTransferError: false,
      };
    }

    const capturedEpoch = authEpoch;
    inFlightAccept = true;

    emit({
      ...snapshot,
      acceptStatus: 'submitting',
      acceptingTransferId: cleanTransferId,
      acceptErrorMessage: null,
      acceptErrorCategory: null,
    });

    try {
      const rpcResolved = options.resolveRpcClient();
      if (!rpcResolved.ok) {
        throw rpcResolved.error;
      }

      const result = await acceptBusinessOwnershipTransferRpc(
        rpcResolved.client,
        {
          transferId: cleanTransferId,
          ownerFullName: nameValidation.ownerFullName,
        }
      );

      if (disposed || capturedEpoch !== authEpoch) {
        return {
          ok: false,
          error: 'Sign-in session changed while accepting ownership transfer.',
          category: 'auth',
          isTerminalTransferError: false,
        };
      }

      const remainingTransfers: PendingOwnershipTransfer[] =
        snapshot.transfers.filter(
          (item) => item.transferId !== cleanTransferId
        );

      emit({
        ...snapshot,
        status: 'ready',
        transfers: remainingTransfers,
        hasPendingTransfer: remainingTransfers.length > 0,
        existingProfileFullName:
          nameValidation.ownerFullName ?? snapshot.existingProfileFullName,
        acceptStatus: 'accepted',
        acceptingTransferId: null,
        acceptedResult: result,
        acceptErrorMessage: null,
        acceptErrorCategory: null,
        lastCheckedAt: now(),
      });

      if (options.onAccepted) {
        try {
          await options.onAccepted(result);
        } catch {
          // Database transfer is already committed; caller UI can still continue or retry access verification.
        }
      }

      return { ok: true, result };
    } catch (err) {
      if (disposed || capturedEpoch !== authEpoch) {
        return {
          ok: false,
          error: 'Sign-in session changed while accepting ownership transfer.',
          category: 'auth',
          isTerminalTransferError: false,
        };
      }

      const mapped = classifyAndMapOwnershipError(err, 'accept_transfer');

      const nextTransfers = mapped.isTerminalTransferError
        ? snapshot.transfers.filter(
            (item) => item.transferId !== cleanTransferId
          )
        : snapshot.transfers;

      emit({
        ...snapshot,
        transfers: nextTransfers,
        hasPendingTransfer: nextTransfers.length > 0,
        acceptStatus: 'error',
        acceptingTransferId: null,
        acceptErrorMessage: mapped.message,
        acceptErrorCategory: mapped.category,
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isTerminalTransferError: mapped.isTerminalTransferError,
      };
    } finally {
      inFlightAccept = false;
    }
  }

  function clearAcceptError() {
    if (
      disposed ||
      (!snapshot.acceptErrorMessage && !snapshot.acceptErrorCategory)
    ) {
      return;
    }
    emit({
      ...snapshot,
      acceptStatus: snapshot.acceptedResult ? 'accepted' : 'idle',
      acceptErrorMessage: null,
      acceptErrorCategory: null,
    });
  }

  function clearAcceptedResult() {
    if (disposed || (!snapshot.acceptedResult && snapshot.acceptStatus === 'idle')) {
      return;
    }
    emit({
      ...snapshot,
      acceptStatus: 'idle',
      acceptedResult: null,
    });
  }

  function dispose() {
    disposed = true;
    listeners.clear();
    inFlightRefresh = null;
    inFlightAccept = false;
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
    syncAuthState,
    refreshPendingTransfers,
    acceptTransfer,
    clearAcceptError,
    clearAcceptedResult,
    dispose,
  };
}
