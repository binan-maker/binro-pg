import { type ReactNode, useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth';
import {
  initializeSupabaseClient,
  type RpcArgs,
  SupabaseConfigurationError,
} from '@/lib/supabase';

import {
  OnboardingContext,
  OnboardingProviderBase,
  useOnboarding,
} from './onboarding-context-core';
import type {
  OnboardingClientResolverResult,
  OnboardingRpcClientLike,
} from './types';

export { OnboardingContext, useOnboarding };

function resolveSingletonOnboardingClient(): OnboardingClientResolverResult {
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

  const supabase = initResult.client;
  const rpcClient: OnboardingRpcClientLike = {
    rpc(
      fn: 'get_owner_onboarding_status' | 'complete_owner_onboarding',
      args?: RpcArgs<'complete_owner_onboarding'>
    ) {
      if (fn === 'get_owner_onboarding_status') {
        return supabase.rpc('get_owner_onboarding_status');
      }
      if (!args) {
        throw new Error('Missing complete_owner_onboarding arguments.');
      }
      return supabase.rpc('complete_owner_onboarding', args);
    },
  };

  return {
    ok: true,
    client: rpcClient,
  };
}

export interface OnboardingProviderProps {
  children: ReactNode;
  resolveClient?: () => OnboardingClientResolverResult;
}

function OnboardingForegroundRecovery() {
  const { isLoading, isAuthenticated } = useAuth();
  const { status, refreshStatus } = useOnboarding();

  useEffect(() => {
    if (isLoading || !isAuthenticated || status !== 'network_error') {
      return undefined;
    }

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        void refreshStatus();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [isLoading, isAuthenticated, status, refreshStatus]);

  return null;
}

/**
 * Application-wide OnboardingProvider wired to the Stage 07D AuthProvider
 * and the Stage 07C singleton Supabase client.
 */
export function OnboardingProvider({
  children,
  resolveClient,
}: OnboardingProviderProps) {
  const { isLoading, isAuthenticated, user, session } = useAuth();

  const resolver = useCallback(
    () =>
      resolveClient ? resolveClient() : resolveSingletonOnboardingClient(),
    [resolveClient]
  );

  return (
    <OnboardingProviderBase
      auth={{
        isLoading,
        isAuthenticated,
        userId: user?.id ?? null,
        accessToken: session?.access_token ?? null,
      }}
      resolveClient={resolver}>
      <OnboardingForegroundRecovery />
      {children}
    </OnboardingProviderBase>
  );
}
