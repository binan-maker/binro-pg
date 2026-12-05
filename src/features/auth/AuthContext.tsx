import { type ReactNode, useCallback } from 'react';

import { initializeSupabaseClient } from '@/lib/supabase';

import { AuthContext, AuthProviderBase, useAuth } from './auth-context-core';
import type { AuthClientResolverResult } from './types';

export { AuthContext, useAuth };

function resolveSingletonSupabaseAuth(): AuthClientResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new Error(initResult.message),
      message: initResult.message,
    };
  }

  return {
    ok: true,
    auth: initResult.client.auth,
  };
}

export interface AuthProviderProps {
  children: ReactNode;
  resolveAuthClient?: () => AuthClientResolverResult;
}

/**
 * Application-wide AuthProvider wired directly to the Stage 07C singleton
 * Supabase client, environment validation, SecureStore storage, and AppState lifecycle.
 */
export function AuthProvider({ children, resolveAuthClient }: AuthProviderProps) {
  const resolver = useCallback(
    () => (resolveAuthClient ? resolveAuthClient() : resolveSingletonSupabaseAuth()),
    [resolveAuthClient]
  );

  return (
    <AuthProviderBase resolveAuthClient={resolver}>
      {children}
    </AuthProviderBase>
  );
}
