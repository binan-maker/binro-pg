import { type ReactNode, useCallback, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth';
import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
} from '@/lib/supabase';

import {
  AccessContext,
  AccessProviderBase,
  useAccess,
  usePermissions,
} from './access-context-core';
import { createSupabaseAccessQueryClient } from './supabase-access-adapter';
import type { AccessClientResolverResult } from './types';

export { AccessContext, useAccess, usePermissions };

const DEFAULT_ACCESS_RETRY_DELAYS_MS = [250, 750] as const;

export function resolveSingletonAccessClient(): AccessClientResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new SupabaseConfigurationError(
        initResult.message,
        initResult.issues
      ),
      message: initResult.message,
    };
  }

  return {
    ok: true,
    client: createSupabaseAccessQueryClient(initResult.client),
  };
}

export interface AccessProviderProps {
  children: ReactNode;
  resolveClient?: () => AccessClientResolverResult;
}

function AccessForegroundRecovery() {
  const { isLoading, isAuthenticated } = useAuth();
  const { status, errorCategory, isRefreshing, refreshAccess } = useAccess();

  useEffect(() => {
    if (
      isLoading ||
      !isAuthenticated ||
      status !== 'error' ||
      errorCategory === 'config'
    ) {
      return undefined;
    }

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active' && !isRefreshing) {
        void refreshAccess({ forceFresh: true });
      }
    });

    return () => {
      subscription.remove();
    };
  }, [isLoading, isAuthenticated, status, errorCategory, isRefreshing, refreshAccess]);

  return null;
}

/**
 * Application-wide AccessProvider wired to the Stage 07D AuthProvider
 * and the Stage 07C singleton Supabase client.
 */
export function AccessProvider({
  children,
  resolveClient,
}: AccessProviderProps) {
  const { isLoading, isAuthenticated, user, session } = useAuth();

  const authState = useMemo(
    () => ({
      isLoading,
      isAuthenticated,
      userId: user?.id ?? null,
      accessToken: session?.access_token ?? null,
    }),
    [isLoading, isAuthenticated, user?.id, session?.access_token]
  );

  const clientResolver = useCallback(
    () => (resolveClient ? resolveClient() : resolveSingletonAccessClient()),
    [resolveClient]
  );

  return (
    <AccessProviderBase
      auth={authState}
      resolveClient={clientResolver}
      retryDelaysMs={DEFAULT_ACCESS_RETRY_DELAYS_MS}>
      <AccessForegroundRecovery />
      {children}
    </AccessProviderBase>
  );
}
