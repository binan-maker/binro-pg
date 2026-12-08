import { SupabaseConfigurationError } from '@/lib/supabase/types';

import type { ClassifiedSettingsError } from './types';

function readStringField(source: unknown, key: string): string {
  if (!source || typeof source !== 'object') {
    return '';
  }
  const value = Reflect.get(source, key);
  return typeof value === 'string' ? value.trim() : '';
}

function readNumberField(source: unknown, key: string): number | null {
  if (!source || typeof source !== 'object') {
    return null;
  }
  const value = Reflect.get(source, key);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function buildArchivalBlockedMessage(lower: string): string {
  const reasons: string[] = [];
  if (lower.includes('active tenant stays')) {
    reasons.push('active tenant stays');
  }
  if (lower.includes('active rent agreements')) {
    reasons.push('active rent agreements');
  }
  if (lower.includes('open security deposits')) {
    reasons.push('open security deposits');
  }

  if (reasons.length === 0) {
    return 'Cannot archive this property because active tenant stays, active rent agreements, or open security deposits exist. Close or settle those records and try again.';
  }

  return `Cannot archive this property because ${reasons.join(', ')} exist. Close or settle those records and try again.`;
}

function isNetworkOrTimeout(lower: string): boolean {
  return (
    lower.includes('network request failed') ||
    lower.includes('failed to fetch') ||
    lower.includes('fetch failed') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('aborted') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('socket hang up') ||
    lower.includes('offline')
  );
}

/**
 * Maps Supabase/PostgREST or transport errors for profile and property
 * management into safe user-facing messages. Flags interrupted/5xx mutations
 * with `isAmbiguous: true` so the UI never displays false success.
 */
export function classifyAndMapSettingsError(
  error: unknown,
  options?: { isMutation?: boolean }
): ClassifiedSettingsError {
  const isMutation = options?.isMutation === true;

  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message:
        'Service configuration is unavailable. Please check app settings and try again.',
      isAmbiguous: false,
    };
  }

  const rawMessage =
    error instanceof Error
      ? error.message.trim()
      : readStringField(error, 'message');
  const code = readStringField(error, 'code').toUpperCase();
  const status = readNumberField(error, 'status');
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('expo_public_supabase') ||
    lower.includes('supabase client configuration') ||
    lower.includes('missing supabase')
  ) {
    return {
      category: 'config',
      message:
        'Service configuration is unavailable. Please restart the app and try again.',
      isAmbiguous: false,
    };
  }

  if (
    status === 401 ||
    lower.includes('authentication required') ||
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('not authenticated')
  ) {
    return {
      category: 'auth',
      message: 'Your session has expired. Please sign in again to continue.',
      isAmbiguous: false,
    };
  }

  if (
    code === '42501' ||
    status === 403 ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('only the property owner') ||
    lower.includes('not authorized')
  ) {
    return {
      category: 'permission',
      message:
        'You do not have owner permission to perform this action on that record.',
      isAmbiguous: false,
    };
  }

  if (lower.includes('cannot archive property')) {
    return {
      category: 'blocked_by_records',
      message: buildArchivalBlockedMessage(lower),
      isAmbiguous: false,
    };
  }

  if (code === '23514' || code === '22P02' || lower.includes('check constraint')) {
    return {
      category: 'validation',
      message:
        'One or more entered values do not satisfy database validation rules. Review your inputs and try again.',
      isAmbiguous: false,
    };
  }

  if (lower.includes('record not found') || lower.includes('property not found')) {
    return {
      category: 'not_found',
      message:
        'The requested record could not be found under your account. Refresh and try again.',
      isAmbiguous: false,
    };
  }

  if (
    isNetworkOrTimeout(lower) ||
    status === 408 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return {
      category: 'network',
      message: isMutation
        ? 'Connection was interrupted before the change could be confirmed. Refresh to verify the saved state before retrying.'
        : 'Unable to reach the server. Check your internet connection and try again.',
      isAmbiguous: isMutation,
    };
  }

  if (status !== null && status >= 500) {
    return {
      category: 'unknown',
      message: isMutation
        ? 'The server could not confirm whether your update completed. Refresh to verify before retrying.'
        : 'Something went wrong while loading settings. Please try again.',
      isAmbiguous: isMutation,
    };
  }

  return {
    category: 'unknown',
    message: isMutation
      ? 'Could not confirm that the update succeeded. Refresh and try again.'
      : 'Unable to load settings information right now. Please try again.',
    isAmbiguous: false,
  };
}
