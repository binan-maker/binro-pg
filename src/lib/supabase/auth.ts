import {
  getSupabaseClient,
  initializeSupabaseClient,
} from './client';
import { validateSupabaseEnv } from './env';
import {
  AuthStateChangeCallback,
  RawSupabaseEnv,
  Session,
  SupabaseAuthAvailability,
  User,
} from './types';

/**
 * Reports whether Supabase client environment configuration is valid without
 * throwing or exposing credential values.
 */
export function getAuthAvailability(
  rawEnv?: RawSupabaseEnv
): SupabaseAuthAvailability {
  const validation = validateSupabaseEnv(rawEnv);
  if (validation.isValid) {
    return {
      configured: true,
      message: null,
      issues: [],
    };
  }

  return {
    configured: false,
    message: validation.message,
    issues: validation.issues,
  };
}

/**
 * Reads the persisted Supabase auth session if Supabase is configured.
 * Returns null when unconfigured or when no session exists.
 */
export async function getCurrentSession(): Promise<Session | null> {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return null;
  }

  const { data, error } = await initResult.client.auth.getSession();
  if (error) {
    throw error;
  }

  return data.session;
}

/**
 * Reads the authenticated user from Supabase Auth if configured.
 * Returns null when unconfigured or unauthenticated.
 */
export async function getCurrentUser(): Promise<User | null> {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return null;
  }

  const { data, error } = await initResult.client.auth.getUser();
  if (error) {
    return null;
  }

  return data.user;
}

/**
 * Subscribes to Supabase auth state changes and returns a clean unsubscribe
 * function. Requires valid Supabase configuration.
 */
export function subscribeToAuthStateChanges(
  callback: AuthStateChangeCallback
): () => void {
  const client = getSupabaseClient();
  const { data } = client.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });

  return () => {
    data.subscription.unsubscribe();
  };
}

/**
 * Clears the active auth session and persisted storage entry.
 */
export async function signOutCurrentSession(): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.auth.signOut();
  if (error) {
    throw error;
  }
}
