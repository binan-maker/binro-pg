import { type ReactNode, useCallback } from 'react';

import { initializeSupabaseClient, type Json, type RpcArgs } from '@/lib/supabase';

import type {
  AuthAccountClientResolverResult,
  AuthAccountRpcClientLike,
  AuthAccountRpcErrorLike,
} from './account';
import { AuthContext, AuthProviderBase, useAuth } from './auth-context-core';
import { resolveOtpDeliveryChannel, type OtpDeliveryChannel } from './channel';
import type { ConsentClientResolverResult, ConsentRpcClientLike } from './consent';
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

function resolveSingletonSupabaseConsentClient(): ConsentClientResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new Error(initResult.message),
      message: initResult.message,
    };
  }

  const supabase = initResult.client;
  const rpcClient: ConsentRpcClientLike = {
    async rpc(fn: string, params?: Record<string, unknown>) {
      if (fn === 'record_pre_auth_consent' && params) {
        const res = await supabase.rpc('record_pre_auth_consent', {
          p_phone: String(params.p_phone ?? ''),
          p_consent_accepted: Boolean(params.p_consent_accepted),
          p_terms_version: String(params.p_terms_version ?? ''),
          p_privacy_version: String(params.p_privacy_version ?? ''),
          p_consent_category:
            typeof params.p_consent_category === 'string'
              ? params.p_consent_category
              : undefined,
          p_platform:
            typeof params.p_platform === 'string' ? params.p_platform : null,
        });
        return { data: res.data, error: res.error };
      }

      if (fn === 'link_verified_auth_consent' && params) {
        const res = await supabase.rpc('link_verified_auth_consent', {
          p_consent_id: String(params.p_consent_id ?? ''),
          p_claim_secret: String(params.p_claim_secret ?? ''),
        });
        return { data: res.data, error: res.error };
      }

      return {
        data: null,
        error: { message: `Unsupported consent RPC: ${fn}` },
      };
    },
  };

  return {
    ok: true,
    client: rpcClient,
  };
}

function resolveSingletonSupabaseAccountClient(): AuthAccountClientResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new Error(initResult.message),
      message: initResult.message,
    };
  }

  const supabase = initResult.client;

  function rpc(
    fn: 'get_authenticated_account_state'
  ): PromiseLike<{ data: Json | null; error: AuthAccountRpcErrorLike | null }>;
  function rpc(
    fn: 'register_verified_owner',
    args: RpcArgs<'register_verified_owner'>
  ): PromiseLike<{ data: Json | null; error: AuthAccountRpcErrorLike | null }>;
  function rpc(
    fn: 'get_authenticated_account_state' | 'register_verified_owner',
    args?: RpcArgs<'register_verified_owner'>
  ) {
    if (fn === 'get_authenticated_account_state') {
      return supabase.rpc('get_authenticated_account_state');
    }
    if (!args || !('p_full_name' in args)) {
      throw new Error('Missing register_verified_owner arguments.');
    }
    return supabase.rpc('register_verified_owner', args);
  }

  const client: AuthAccountRpcClientLike = {
    rpc,
  };

  return {
    ok: true,
    client,
  };
}

export interface AuthProviderProps {
  children: ReactNode;
  resolveAuthClient?: () => AuthClientResolverResult;
  resolveConsentClient?: () => ConsentClientResolverResult;
  resolveAccountClient?: () => AuthAccountClientResolverResult;
  otpChannel?: OtpDeliveryChannel;
}

/**
 * Application-wide AuthProvider wired directly to the Stage 07C singleton
 * Supabase client, environment validation, SecureStore storage, and AppState lifecycle.
 */
export function AuthProvider({
  children,
  resolveAuthClient,
  resolveConsentClient,
  resolveAccountClient,
  otpChannel,
}: AuthProviderProps) {
  const authResolver = useCallback(
    () => (resolveAuthClient ? resolveAuthClient() : resolveSingletonSupabaseAuth()),
    [resolveAuthClient]
  );
  const consentResolver = useCallback(
    () =>
      resolveConsentClient
        ? resolveConsentClient()
        : resolveSingletonSupabaseConsentClient(),
    [resolveConsentClient]
  );
  const accountResolver = useCallback(
    () =>
      resolveAccountClient
        ? resolveAccountClient()
        : resolveSingletonSupabaseAccountClient(),
    [resolveAccountClient]
  );

  return (
    <AuthProviderBase
      resolveAuthClient={authResolver}
      resolveConsentClient={consentResolver}
      resolveAccountClient={accountResolver}
      otpChannel={otpChannel ?? resolveOtpDeliveryChannel()}>
      {children}
    </AuthProviderBase>
  );
}
