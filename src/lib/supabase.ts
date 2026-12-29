import { createClient, type SupportedStorage, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const MAX_CHUNK_BYTES = 1800;
const CHUNK_COUNT_SUFFIX = '__chunks';
const CHUNK_KEY_PREFIX = '__c_';

function sanitizeSecureStoreKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function getUtf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function splitIntoUtf8Chunks(value: string, maxBytes: number): string[] {
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    let char = value[i];
    let charBytes = 1;

    if (code <= 0x7f) {
      charBytes = 1;
    } else if (code <= 0x7ff) {
      charBytes = 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      char = value.slice(i, i + 2);
      charBytes = 4;
      i += 1;
    } else {
      charBytes = 3;
    }

    if (currentBytes + charBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = char;
      currentBytes = charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0 || chunks.length === 0) {
    chunks.push(current);
  }

  return chunks;
}

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions =
  Platform.OS === 'ios'
    ? { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
    : {};

async function clearChunkedSecureStoreKey(baseKey: string): Promise<void> {
  const countRaw = await SecureStore.getItemAsync(
    `${baseKey}${CHUNK_COUNT_SUFFIX}`,
    SECURE_STORE_OPTIONS
  );
  const count = countRaw ? Number.parseInt(countRaw, 10) : 0;

  if (Number.isFinite(count) && count > 0) {
    for (let i = 0; i < count; i += 1) {
      await SecureStore.deleteItemAsync(
        `${baseKey}${CHUNK_KEY_PREFIX}${i}`,
        SECURE_STORE_OPTIONS
      );
    }
  }

  await SecureStore.deleteItemAsync(`${baseKey}${CHUNK_COUNT_SUFFIX}`, SECURE_STORE_OPTIONS);
  await SecureStore.deleteItemAsync(baseKey, SECURE_STORE_OPTIONS);
}

/**
 * Hardware-backed encrypted storage adapter for iOS/Android.
 * Chunks values larger than 1800 UTF-8 bytes to stay safely under
 * SecureStore's 2048-byte per-entry limit.
 */
const nativeSecureStorage: SupportedStorage = {
  async getItem(key: string): Promise<string | null> {
    const baseKey = sanitizeSecureStoreKey(key);
    try {
      const countRaw = await SecureStore.getItemAsync(
        `${baseKey}${CHUNK_COUNT_SUFFIX}`,
        SECURE_STORE_OPTIONS
      );
      if (countRaw) {
        const count = Number.parseInt(countRaw, 10);
        if (!Number.isFinite(count) || count <= 0) {
          return null;
        }
        const parts: string[] = [];
        for (let i = 0; i < count; i += 1) {
          const part = await SecureStore.getItemAsync(
            `${baseKey}${CHUNK_KEY_PREFIX}${i}`,
            SECURE_STORE_OPTIONS
          );
          if (part === null) {
            return null;
          }
          parts.push(part);
        }
        return parts.join('');
      }

      return await SecureStore.getItemAsync(baseKey, SECURE_STORE_OPTIONS);
    } catch {
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    const baseKey = sanitizeSecureStoreKey(key);
    await clearChunkedSecureStoreKey(baseKey);

    if (getUtf8ByteLength(value) <= MAX_CHUNK_BYTES) {
      await SecureStore.setItemAsync(baseKey, value, SECURE_STORE_OPTIONS);
      return;
    }

    const chunks = splitIntoUtf8Chunks(value, MAX_CHUNK_BYTES);
    for (let i = 0; i < chunks.length; i += 1) {
      await SecureStore.setItemAsync(
        `${baseKey}${CHUNK_KEY_PREFIX}${i}`,
        chunks[i],
        SECURE_STORE_OPTIONS
      );
    }
    await SecureStore.setItemAsync(
      `${baseKey}${CHUNK_COUNT_SUFFIX}`,
      String(chunks.length),
      SECURE_STORE_OPTIONS
    );
  },

  async removeItem(key: string): Promise<void> {
    const baseKey = sanitizeSecureStoreKey(key);
    try {
      await clearChunkedSecureStoreKey(baseKey);
    } catch {
      // Ignore cleanup failures so sign-out never hangs.
    }
  },
};

/**
 * SSR-safe persistent browser storage adapter for Expo Web.
 */
const webStorage: SupportedStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') {
      return null;
    }
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage quota or private-mode write errors.
    }
  },
  removeItem(key: string): void {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage removal errors.
    }
  },
};

function isValidSupabaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      return Boolean(parsed.hostname);
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isServiceRoleJwt(key: string): boolean {
  const parts = key.split('.');
  if (parts.length !== 3) {
    return false;
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decode = typeof globalThis.atob === 'function' ? globalThis.atob : null;
    if (!decode) {
      return false;
    }
    const payload = JSON.parse(decode(padded)) as { role?: unknown };
    return payload?.role === 'service_role';
  } catch {
    return false;
  }
}

const rawSupabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const rawSupabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

function getConfigValidationError(): string | null {
  if (!rawSupabaseUrl || !rawSupabasePublishableKey) {
    return 'Authentication is not configured yet. Please set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY.';
  }
  if (!isValidSupabaseUrl(rawSupabaseUrl)) {
    return 'Invalid Supabase URL configuration. Please check EXPO_PUBLIC_SUPABASE_URL.';
  }
  if (isServiceRoleJwt(rawSupabasePublishableKey)) {
    return 'Invalid client key configuration. Use the publishable key, never the service_role key.';
  }
  return null;
}

export const supabaseConfigError: string | null = getConfigValidationError();
export const isSupabaseConfigured: boolean = supabaseConfigError === null;

/**
 * Single reusable Supabase client for the entire app.
 * Returns null if required public environment variables are missing or invalid,
 * allowing the Login Screen to display a clear error instead of crashing on boot.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawSupabaseUrl, rawSupabasePublishableKey, {
      auth: {
        storage: Platform.OS === 'web' ? webStorage : nativeSecureStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
    })
  : null;
