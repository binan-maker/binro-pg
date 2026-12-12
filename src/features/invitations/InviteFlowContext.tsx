import { type ReactNode, useCallback, useMemo } from 'react';

import { useAccess } from '@/features/access';
import { useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';
import {
  initializeSupabaseClient,
  type RpcArgs,
  SupabaseConfigurationError,
} from '@/lib/supabase';

import {
  WardenInviteContext,
  WardenInviteProviderBase,
  useWardenInvite,
} from './invite-flow-context-core';
import type {
  AcceptedWardenInvitation,
  InvitationClientResolverResult,
  InvitationRpcClientLike,
  InvitationRpcResultLike,
  ListPropertyWardenInvitationsResponse,
} from './types';

export { WardenInviteContext, useWardenInvite };

export function resolveSingletonInvitationClient(): InvitationClientResolverResult {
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

  function rpc(
    fn: 'create_warden_invitation',
    args: RpcArgs<'create_warden_invitation'>
  ): PromiseLike<InvitationRpcResultLike>;
  function rpc(
    fn: 'list_property_warden_invitations',
    args: RpcArgs<'list_property_warden_invitations'>
  ): PromiseLike<InvitationRpcResultLike<ListPropertyWardenInvitationsResponse>>;
  function rpc(
    fn: 'revoke_warden_invitation',
    args: RpcArgs<'revoke_warden_invitation'>
  ): PromiseLike<InvitationRpcResultLike>;
  function rpc(
    fn: 'accept_warden_invitation',
    args: RpcArgs<'accept_warden_invitation'>
  ): PromiseLike<InvitationRpcResultLike>;
  function rpc(
    fn: 'resolve_warden_onboarding_link',
    args: RpcArgs<'resolve_warden_onboarding_link'>
  ): PromiseLike<InvitationRpcResultLike>;
  function rpc(
    fn:
      | 'create_warden_invitation'
      | 'list_property_warden_invitations'
      | 'revoke_warden_invitation'
      | 'accept_warden_invitation'
      | 'resolve_warden_onboarding_link',
    args:
      | RpcArgs<'create_warden_invitation'>
      | RpcArgs<'list_property_warden_invitations'>
      | RpcArgs<'revoke_warden_invitation'>
      | RpcArgs<'accept_warden_invitation'>
      | RpcArgs<'resolve_warden_onboarding_link'>
  ): PromiseLike<
    | InvitationRpcResultLike
    | InvitationRpcResultLike<ListPropertyWardenInvitationsResponse>
  > {
    if (fn === 'create_warden_invitation') {
      if (!('p_invited_phone' in args)) {
        throw new Error('Missing create_warden_invitation arguments.');
      }
      return supabase.rpc('create_warden_invitation', args);
    }
    if (fn === 'list_property_warden_invitations') {
      if (!('p_property_id' in args)) {
        throw new Error('Missing list_property_warden_invitations arguments.');
      }
      return supabase.rpc('list_property_warden_invitations', args);
    }
    if (fn === 'revoke_warden_invitation') {
      if (!('p_invitation_id' in args)) {
        throw new Error('Missing revoke_warden_invitation arguments.');
      }
      return supabase.rpc('revoke_warden_invitation', args);
    }
    if (fn === 'resolve_warden_onboarding_link') {
      if (!('p_token' in args)) {
        throw new Error('Missing resolve_warden_onboarding_link arguments.');
      }
      return supabase.rpc('resolve_warden_onboarding_link', args);
    }
    if (!('p_token' in args)) {
      throw new Error('Missing accept_warden_invitation arguments.');
    }
    return supabase.rpc('accept_warden_invitation', args);
  }

  const rpcClient: InvitationRpcClientLike = {
    rpc,
  };

  return {
    ok: true,
    client: rpcClient,
  };
}

export interface WardenInviteProviderProps {
  children: ReactNode;
  resolveClient?: () => InvitationClientResolverResult;
}

export function WardenInviteProvider({
  children,
  resolveClient,
}: WardenInviteProviderProps) {
  const { isLoading, isAuthenticated, user } = useAuth();
  const { refreshStatus } = useOnboarding();
  const { refreshAccess } = useAccess();

  const authState = useMemo(
    () => ({
      isLoading,
      isAuthenticated,
      userId: user?.id ?? null,
    }),
    [isLoading, isAuthenticated, user?.id]
  );

  const clientResolver = useCallback(
    () => (resolveClient ? resolveClient() : resolveSingletonInvitationClient()),
    [resolveClient]
  );

  const handleAccepted = useCallback(
    async (accepted: AcceptedWardenInvitation) => {
      await Promise.all([
        refreshStatus(),
        refreshAccess({
          forceFresh: true,
          preferredPropertyId: accepted.propertyId,
        }),
      ]);
    },
    [refreshStatus, refreshAccess]
  );

  return (
    <WardenInviteProviderBase
      auth={authState}
      resolveClient={clientResolver}
      onAccepted={handleAccepted}>
      {children}
    </WardenInviteProviderBase>
  );
}
