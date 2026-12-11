import { initializeSupabaseClient } from '@/lib/supabase/client';

import {
  resolveOwnershipBusinessAdapterFromInit,
  resolveOwnershipRpcClientFromInit,
} from './client-adapter';
import type {
  OwnershipBusinessAdapterResolverResult,
  OwnershipClientResolverResult,
} from './types';

/**
 * Runtime singleton Supabase RPC adapter for Stage 16A / Stage 16A.1 operator
 * and ownership transfer flows. Isolated from repository/error modules so
 * unit tests execute without loading React Native native bindings.
 */
export function resolveSingletonOwnershipRpcClient(): OwnershipClientResolverResult {
  return resolveOwnershipRpcClientFromInit(initializeSupabaseClient());
}

/**
 * Runtime singleton Supabase query adapter for owned `businesses`,
 * `business_properties`, `properties`, and caller `profiles` reads.
 */
export function resolveSingletonOwnershipBusinessAdapter(): OwnershipBusinessAdapterResolverResult {
  return resolveOwnershipBusinessAdapterFromInit(initializeSupabaseClient());
}
