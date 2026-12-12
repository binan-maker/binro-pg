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
  type AccessAuthState,
  type AccessController,
  createAccessController,
} from './access-controller';
import { NO_ACCESS_PERMISSIONS, resolveAccessPermissions } from './permissions';
import type {
  AccessClientResolverResult,
  AccessContextValue,
  AccessPermissions,
  AccessSnapshot,
  RefreshAccessOptions,
  RefreshAccessResult,
  SwitchPropertyResult,
} from './types';

export const AccessContext = createContext<AccessContextValue | null>(null);

export interface AccessProviderBaseProps {
  children?: ReactNode;
  auth: AccessAuthState;
  resolveClient: () => AccessClientResolverResult;
  retryDelaysMs?: readonly number[];
}

const INITIAL_ACCESS_SNAPSHOT: AccessSnapshot = {
  status: 'loading',
  userId: null,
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

export function AccessProviderBase({
  children,
  auth,
  resolveClient,
  retryDelaysMs,
}: AccessProviderBaseProps) {
  const controllerRef = useRef<AccessController | null>(null);
  const [snapshot, setSnapshot] = useState<AccessSnapshot>(
    INITIAL_ACCESS_SNAPSHOT
  );

  useEffect(() => {
    const controller = createAccessController({
      resolveClient,
      retryDelaysMs,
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
  }, [resolveClient, retryDelaysMs]);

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
    resolveClient,
  ]);

  const refreshAccess = useCallback(
    async (options?: RefreshAccessOptions): Promise<RefreshAccessResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Access verification is still initializing. Please try again.',
          category: 'unknown',
        };
      }
      return controller.refreshAccess(options);
    },
    []
  );

  const switchActiveProperty = useCallback(
    async (propertyId: string): Promise<SwitchPropertyResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Access verification is still initializing. Please try again.',
        };
      }
      return controller.switchActiveProperty(propertyId);
    },
    []
  );

  const permissions = useMemo(
    () =>
      resolveAccessPermissions(snapshot.status, snapshot.activeProperty) ??
      NO_ACCESS_PERMISSIONS,
    [snapshot.status, snapshot.activeProperty]
  );

  const value = useMemo<AccessContextValue>(
    () => ({
      ...snapshot,
      permissions,
      refreshAccess,
      switchActiveProperty,
    }),
    [snapshot, permissions, refreshAccess, switchActiveProperty]
  );

  return (
    <AccessContext.Provider value={value}>{children}</AccessContext.Provider>
  );
}

export function useAccess(): AccessContextValue {
  const ctx = useContext(AccessContext);
  if (!ctx) {
    throw new Error('useAccess must be used within an AccessProvider.');
  }
  return ctx;
}

export function usePermissions(): AccessPermissions {
  return useAccess().permissions;
}
