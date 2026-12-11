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
  type IncomingTransferAuthState,
  type IncomingTransferController,
  createIncomingTransferController,
} from './incoming-transfer-controller';
import type {
  AcceptTransferOutcome,
  AcceptedOwnershipTransfer,
  IncomingTransferSnapshot,
  OwnershipBusinessAdapterResolverResult,
  OwnershipClientResolverResult,
  OwnershipContextValue,
  RefreshPendingTransfersOutcome,
} from './types';

export const OwnershipContext = createContext<OwnershipContextValue | null>(
  null
);

export interface OwnershipProviderBaseProps {
  children?: ReactNode;
  auth: IncomingTransferAuthState;
  resolveRpcClient: () => OwnershipClientResolverResult;
  resolveBusinessAdapter?: () => OwnershipBusinessAdapterResolverResult;
  onAccepted?: (result: AcceptedOwnershipTransfer) => Promise<void> | void;
}

const INITIAL_SNAPSHOT: IncomingTransferSnapshot = {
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

export function OwnershipProviderBase({
  children,
  auth,
  resolveRpcClient,
  resolveBusinessAdapter,
  onAccepted,
}: OwnershipProviderBaseProps) {
  const controllerRef = useRef<IncomingTransferController | null>(null);
  const [snapshot, setSnapshot] =
    useState<IncomingTransferSnapshot>(INITIAL_SNAPSHOT);

  useEffect(() => {
    const controller = createIncomingTransferController({
      resolveRpcClient,
      resolveBusinessAdapter,
      onAccepted,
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
  }, [resolveRpcClient, resolveBusinessAdapter, onAccepted]);

  useEffect(() => {
    controllerRef.current?.syncAuthState({
      isLoading: auth.isLoading,
      isAuthenticated: auth.isAuthenticated,
      userId: auth.userId,
      accessToken: auth.accessToken ?? null,
    });
  }, [
    auth.isLoading,
    auth.isAuthenticated,
    auth.userId,
    auth.accessToken,
    resolveRpcClient,
    resolveBusinessAdapter,
    onAccepted,
  ]);

  const refreshPendingTransfers =
    useCallback(async (): Promise<RefreshPendingTransfersOutcome> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Ownership transfer check is still initializing.',
          category: 'unknown',
        };
      }
      return controller.refreshPendingTransfers();
    }, []);

  const acceptTransfer = useCallback(
    async (
      transferId: string,
      ownerFullName?: string | null
    ): Promise<AcceptTransferOutcome> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Ownership transfer check is still initializing.',
          category: 'unknown',
          isTerminalTransferError: false,
        };
      }
      return controller.acceptTransfer(transferId, ownerFullName);
    },
    []
  );

  const clearAcceptError = useCallback(() => {
    controllerRef.current?.clearAcceptError();
  }, []);

  const clearAcceptedResult = useCallback(() => {
    controllerRef.current?.clearAcceptedResult();
  }, []);

  const value = useMemo<OwnershipContextValue>(
    () => ({
      ...snapshot,
      refreshPendingTransfers,
      acceptTransfer,
      clearAcceptError,
      clearAcceptedResult,
    }),
    [
      snapshot,
      refreshPendingTransfers,
      acceptTransfer,
      clearAcceptError,
      clearAcceptedResult,
    ]
  );

  return (
    <OwnershipContext.Provider value={value}>
      {children}
    </OwnershipContext.Provider>
  );
}

export function useOwnership(): OwnershipContextValue {
  const ctx = useContext(OwnershipContext);
  if (!ctx) {
    throw new Error('useOwnership must be used within an OwnershipProvider.');
  }
  return ctx;
}
