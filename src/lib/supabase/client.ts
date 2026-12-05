import {
  createConfiguredSupabaseClient,
  createSupabaseClientRegistry,
  type CreateSupabaseClientParams,
  type InitializeSupabaseOptions,
  type SupabaseClientRegistry,
} from './client-core';
import { readRuntimeSupabaseEnv } from './env';
import {
  attachSupabaseAppStateLifecycle,
  detachSupabaseAppStateLifecycle,
} from './lifecycle';
import { getSharedAuthSessionStorage } from './storage';
import { SupabaseClientInitResult, TypedSupabaseClient } from './types';

export {
  createConfiguredSupabaseClient,
  createSupabaseClientRegistry,
  type CreateSupabaseClientParams,
  type InitializeSupabaseOptions,
  type SupabaseClientRegistry,
};

const defaultClientRegistry = createSupabaseClientRegistry({
  readEnv: readRuntimeSupabaseEnv,
  createStorage: getSharedAuthSessionStorage,
  attachLifecycle: attachSupabaseAppStateLifecycle,
  detachLifecycle: detachSupabaseAppStateLifecycle,
});

export function initializeSupabaseClient(
  options: InitializeSupabaseOptions = {}
): SupabaseClientInitResult {
  return defaultClientRegistry.initialize(options);
}

export function getSupabaseClient(): TypedSupabaseClient {
  return defaultClientRegistry.getClient();
}

export function getSupabaseClientOrNull(): TypedSupabaseClient | null {
  return defaultClientRegistry.getClientOrNull();
}

export function resetSupabaseClientForTesting(): void {
  defaultClientRegistry.reset();
}
