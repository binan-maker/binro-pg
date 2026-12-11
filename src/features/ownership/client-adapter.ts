import {
  type RpcArgs,
  type SupabaseClientInitResult,
  SupabaseConfigurationError,
  type TypedSupabaseClient,
} from '@/lib/supabase/types';

import {
  BUSINESS_PROPERTY_LINK_COLUMNS,
  BUSINESS_SUMMARY_SELECT_COLUMNS,
  OWNED_PROPERTY_SUMMARY_COLUMNS,
  PROFILE_FULL_NAME_COLUMNS,
} from './business-repository';
import type {
  ListPendingOwnershipTransfersResponse,
  OwnershipBusinessAdapter,
  OwnershipBusinessAdapterResolverResult,
  OwnershipClientResolverResult,
  OwnershipRpcClientLike,
  OwnershipRpcResultLike,
} from './types';

export function createOwnershipRpcClient(
  supabase: TypedSupabaseClient
): OwnershipRpcClientLike {
  function rpc(fn: 'get_my_operator_status'): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'create_operator_managed_business',
    args: RpcArgs<'create_operator_managed_business'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'initiate_business_ownership_transfer',
    args: RpcArgs<'initiate_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'cancel_business_ownership_transfer',
    args: RpcArgs<'cancel_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'get_my_pending_ownership_transfers'
  ): PromiseLike<OwnershipRpcResultLike<ListPendingOwnershipTransfersResponse>>;
  function rpc(
    fn: 'accept_business_ownership_transfer',
    args: RpcArgs<'accept_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'get_my_business_ownership_transfer',
    args: RpcArgs<'get_my_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn:
      | 'get_my_operator_status'
      | 'create_operator_managed_business'
      | 'initiate_business_ownership_transfer'
      | 'cancel_business_ownership_transfer'
      | 'get_my_pending_ownership_transfers'
      | 'accept_business_ownership_transfer'
      | 'get_my_business_ownership_transfer',
    args?:
      | RpcArgs<'create_operator_managed_business'>
      | RpcArgs<'initiate_business_ownership_transfer'>
      | RpcArgs<'cancel_business_ownership_transfer'>
      | RpcArgs<'accept_business_ownership_transfer'>
      | RpcArgs<'get_my_business_ownership_transfer'>
  ): PromiseLike<
    | OwnershipRpcResultLike
    | OwnershipRpcResultLike<ListPendingOwnershipTransfersResponse>
  > {
    if (fn === 'get_my_operator_status') {
      return supabase.rpc('get_my_operator_status');
    }
    if (fn === 'get_my_pending_ownership_transfers') {
      return supabase.rpc('get_my_pending_ownership_transfers');
    }
    if (!args) {
      throw new Error(`Missing arguments for RPC ${fn}.`);
    }
    if (fn === 'create_operator_managed_business') {
      if (!('p_business_name' in args)) {
        throw new Error('Missing create_operator_managed_business arguments.');
      }
      return supabase.rpc('create_operator_managed_business', args);
    }
    if (fn === 'initiate_business_ownership_transfer') {
      if (!('p_target_owner_phone' in args)) {
        throw new Error(
          'Missing initiate_business_ownership_transfer arguments.'
        );
      }
      return supabase.rpc('initiate_business_ownership_transfer', args);
    }
    if (fn === 'cancel_business_ownership_transfer') {
      if (!('p_transfer_id' in args) || 'p_owner_full_name' in args) {
        throw new Error('Invalid cancel_business_ownership_transfer arguments.');
      }
      return supabase.rpc('cancel_business_ownership_transfer', args);
    }
    if (fn === 'accept_business_ownership_transfer') {
      if (!('p_transfer_id' in args)) {
        throw new Error('Missing accept_business_ownership_transfer arguments.');
      }
      return supabase.rpc('accept_business_ownership_transfer', args);
    }
    if (!('p_business_id' in args)) {
      throw new Error('Missing get_my_business_ownership_transfer arguments.');
    }
    return supabase.rpc('get_my_business_ownership_transfer', args);
  }

  return { rpc };
}

export function resolveOwnershipRpcClientFromInit(
  initResult: SupabaseClientInitResult
): OwnershipClientResolverResult {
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
    client: createOwnershipRpcClient(initResult.client),
  };
}

export function createOwnershipBusinessAdapter(
  supabase: TypedSupabaseClient
): OwnershipBusinessAdapter {
  return {
    async selectOwnedBusinesses(ownerUserId: string) {
      const res = await supabase
        .from('businesses')
        .select(BUSINESS_SUMMARY_SELECT_COLUMNS)
        .eq('owner_user_id', ownerUserId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });
      return { data: res.data, error: res.error };
    },

    async selectBusinessPropertyLinks(businessIds: readonly string[]) {
      if (businessIds.length === 0) {
        return { data: [], error: null };
      }
      const res = await supabase
        .from('business_properties')
        .select(BUSINESS_PROPERTY_LINK_COLUMNS)
        .in('business_id', businessIds);
      return { data: res.data, error: res.error };
    },

    async selectOwnedPropertySummaries(ownerUserId: string) {
      const res = await supabase
        .from('properties')
        .select(OWNED_PROPERTY_SUMMARY_COLUMNS)
        .eq('owner_user_id', ownerUserId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true });
      return { data: res.data, error: res.error };
    },

    async selectOwnProfileFullName(userId: string) {
      const res = await supabase
        .from('profiles')
        .select(PROFILE_FULL_NAME_COLUMNS)
        .eq('id', userId)
        .limit(1);
      return { data: res.data, error: res.error };
    },
  };
}

export function resolveOwnershipBusinessAdapterFromInit(
  initResult: SupabaseClientInitResult
): OwnershipBusinessAdapterResolverResult {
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
    adapter: createOwnershipBusinessAdapter(initResult.client),
  };
}
