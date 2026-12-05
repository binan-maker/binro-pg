import { AuthSessionStorageAdapter } from './types';

/**
 * Web storage adapter used only when Platform.OS === 'web'.
 * Uses browser localStorage when available, and behaves as an SSR-safe no-op
 * when executed in a server rendering context without window.localStorage.
 */
export function createWebSessionStorage(
  browserStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): AuthSessionStorageAdapter {
  const resolvedStorage =
    browserStorage !== undefined
      ? browserStorage
      : typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
        ? window.localStorage
        : null;

  if (!resolvedStorage) {
    return {
      isServer: true,
      async getItem(): Promise<string | null> {
        return null;
      },
      async setItem(): Promise<void> {
        // SSR no-op to prevent cross-request session leakage.
      },
      async removeItem(): Promise<void> {
        // SSR no-op.
      },
    };
  }

  return {
    isServer: false,
    async getItem(key: string): Promise<string | null> {
      return resolvedStorage.getItem(key);
    },
    async setItem(key: string, value: string): Promise<void> {
      resolvedStorage.setItem(key, value);
    },
    async removeItem(key: string): Promise<void> {
      resolvedStorage.removeItem(key);
    },
  };
}
