import { createClient } from '@supabase/supabase-js';

import { validateSupabaseEnv } from './env';
import {
  AuthSessionStorageAdapter,
  Database,
  RawSupabaseEnv,
  SupabaseClientInitResult,
  SupabaseConfigurationError,
  TypedSupabaseClient,
} from './types';

export interface CreateSupabaseClientParams {
  url: string;
  anonKey: string;
  storage: AuthSessionStorageAdapter;
}

/**
 * Pure Supabase client factory configured for mobile session persistence
 * without URL-fragment session detection.
 */
export function createConfiguredSupabaseClient(
  params: CreateSupabaseClientParams
): TypedSupabaseClient {
  return createClient<Database>(params.url, params.anonKey, {
    auth: {
      storage: params.storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

export interface SupabaseRegistryDeps {
  readEnv: () => RawSupabaseEnv;
  createStorage: () => AuthSessionStorageAdapter;
  attachLifecycle?: (client: TypedSupabaseClient) => () => void;
  detachLifecycle?: () => void;
}

export interface InitializeSupabaseOptions {
  env?: RawSupabaseEnv;
  storage?: AuthSessionStorageAdapter;
  attachAppStateLifecycle?: boolean;
}

export interface SupabaseClientRegistry {
  initialize(options?: InitializeSupabaseOptions): SupabaseClientInitResult;
  getClient(): TypedSupabaseClient;
  getClientOrNull(): TypedSupabaseClient | null;
  reset(): void;
}

/**
 * Creates a singleton registry managing centralized client creation,
 * controlled configuration error handling, and lifecycle attachment.
 */
export function createSupabaseClientRegistry(
  deps: SupabaseRegistryDeps
): SupabaseClientRegistry {
  let singletonClient: TypedSupabaseClient | null = null;
  let singletonConfigKey: string | null = null;
  let singletonStorage: AuthSessionStorageAdapter | null = null;

  function initialize(
    options: InitializeSupabaseOptions = {}
  ): SupabaseClientInitResult {
    const validation = validateSupabaseEnv(options.env ?? deps.readEnv());

    if (!validation.isValid) {
      return {
        ok: false,
        client: null,
        issues: validation.issues,
        message: validation.message,
      };
    }

    const nextConfigKey = `${validation.config.url}|${validation.config.anonKey}`;
    if (singletonClient && singletonConfigKey === nextConfigKey) {
      return {
        ok: true,
        client: singletonClient,
        config: validation.config,
      };
    }

    if (singletonClient) {
      deps.detachLifecycle?.();
    }

    const storage =
      options.storage ?? singletonStorage ?? deps.createStorage();
    const client = createConfiguredSupabaseClient({
      url: validation.config.url,
      anonKey: validation.config.anonKey,
      storage,
    });

    singletonClient = client;
    singletonConfigKey = nextConfigKey;
    singletonStorage = storage;

    if (options.attachAppStateLifecycle !== false) {
      deps.attachLifecycle?.(client);
    }

    return {
      ok: true,
      client,
      config: validation.config,
    };
  }

  function getClient(): TypedSupabaseClient {
    const result = initialize();
    if (!result.ok) {
      throw new SupabaseConfigurationError(result.message, result.issues);
    }
    return result.client;
  }

  function getClientOrNull(): TypedSupabaseClient | null {
    const result = initialize();
    return result.ok ? result.client : null;
  }

  function reset(): void {
    deps.detachLifecycle?.();
    singletonClient = null;
    singletonConfigKey = null;
    singletonStorage = null;
  }

  return {
    initialize,
    getClient,
    getClientOrNull,
    reset,
  };
}
