import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { createChunkedSecureStorage } from './chunked-storage';
import { AuthSessionStorageAdapter, SecureStoreDriver } from './types';
import { createWebSessionStorage } from './web-storage';

export { createWebSessionStorage };

const AUTH_KEYCHAIN_SERVICE = 'com.binro.pg.auth';

let sharedAuthSessionStorage: AuthSessionStorageAdapter | null = null;

function getSecureStoreOptions(): SecureStore.SecureStoreOptions {
  const options: SecureStore.SecureStoreOptions = {
    keychainService: AUTH_KEYCHAIN_SERVICE,
  };

  if (typeof SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY === 'number') {
    options.keychainAccessible =
      SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY;
  }

  return options;
}

export function createExpoSecureStoreDriver(): SecureStoreDriver {
  const options = getSecureStoreOptions();

  return {
    isAvailableAsync: () => SecureStore.isAvailableAsync(),
    getItemAsync: (key: string) => SecureStore.getItemAsync(key, options),
    setItemAsync: (key: string, value: string) =>
      SecureStore.setItemAsync(key, value, options),
    deleteItemAsync: (key: string) =>
      SecureStore.deleteItemAsync(key, options),
  };
}

/**
 * Creates a fresh platform-appropriate session storage adapter:
 * - Native Android/iOS: chunked Expo SecureStore (zero plaintext fallback).
 * - Web: browser localStorage (or SSR-safe no-op on server).
 */
export function createAuthSessionStorage(): AuthSessionStorageAdapter {
  if (Platform.OS === 'web') {
    return createWebSessionStorage();
  }

  return createChunkedSecureStorage(createExpoSecureStoreDriver());
}

/**
 * Returns the single shared application session storage adapter instance so
 * all callers serialize per-key operations through the same in-process queue.
 */
export function getSharedAuthSessionStorage(): AuthSessionStorageAdapter {
  if (!sharedAuthSessionStorage) {
    sharedAuthSessionStorage = createAuthSessionStorage();
  }
  return sharedAuthSessionStorage;
}
