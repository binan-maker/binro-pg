import {
  initializeSupabaseClient,
  type RpcArgs,
  SupabaseConfigurationError,
} from '@/lib/supabase';

import type {
  ListPropertyWardenRosterResponse,
  StaffRosterClientResolverResult,
  StaffRosterRpcClientLike,
  StaffRosterRpcResultLike,
} from './staff-types';

export function resolveSingletonStaffRosterClient(): StaffRosterClientResolverResult {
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
    fn: 'list_property_warden_roster',
    args: RpcArgs<'list_property_warden_roster'>
  ): PromiseLike<StaffRosterRpcResultLike<ListPropertyWardenRosterResponse>>;
  function rpc(
    fn: 'suspend_warden_membership',
    args: RpcArgs<'suspend_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  function rpc(
    fn: 'reactivate_warden_membership',
    args: RpcArgs<'reactivate_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  function rpc(
    fn: 'revoke_warden_membership',
    args: RpcArgs<'revoke_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  function rpc(
    fn:
      | 'list_property_warden_roster'
      | 'suspend_warden_membership'
      | 'reactivate_warden_membership'
      | 'revoke_warden_membership',
    args:
      | RpcArgs<'list_property_warden_roster'>
      | RpcArgs<'suspend_warden_membership'>
      | RpcArgs<'reactivate_warden_membership'>
      | RpcArgs<'revoke_warden_membership'>
  ): PromiseLike<
    | StaffRosterRpcResultLike
    | StaffRosterRpcResultLike<ListPropertyWardenRosterResponse>
  > {
    if (fn === 'list_property_warden_roster') {
      return supabase.rpc('list_property_warden_roster', args);
    }
    if (!('p_membership_id' in args)) {
      throw new Error(`Missing ${fn} p_membership_id argument.`);
    }
    if (fn === 'suspend_warden_membership') {
      return supabase.rpc('suspend_warden_membership', args);
    }
    if (fn === 'reactivate_warden_membership') {
      return supabase.rpc('reactivate_warden_membership', args);
    }
    return supabase.rpc('revoke_warden_membership', args);
  }

  const client: StaffRosterRpcClientLike = { rpc };
  return { ok: true, client };
}
