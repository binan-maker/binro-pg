import { SupabaseConfigurationError } from '@/lib/supabase/types';

import type { ClassifiedStaffRosterError } from './staff-types';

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

function isNetworkOrTimeoutMessage(lowerMessage: string): boolean {
  return (
    lowerMessage.includes('network request failed') ||
    lowerMessage.includes('failed to fetch') ||
    lowerMessage.includes('fetch failed') ||
    lowerMessage.includes('timeout') ||
    lowerMessage.includes('timed out') ||
    lowerMessage.includes('aborted') ||
    lowerMessage.includes('econnreset') ||
    lowerMessage.includes('econnrefused') ||
    lowerMessage.includes('enotfound') ||
    lowerMessage.includes('socket hang up') ||
    lowerMessage.includes('offline')
  );
}

/**
 * Classifies staff roster read or lifecycle mutation errors into safe,
 * user-facing guidance. Marks transport/timeout/5xx mutation failures as
 * `isAmbiguous: true` so the UI never displays false success or silently
 * assumes the database state.
 */
export function classifyAndMapStaffRosterError(
  error: unknown,
  options?: { isMutation?: boolean }
): ClassifiedStaffRosterError {
  const isMutation = options?.isMutation === true;

  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message:
        'Service configuration is unavailable. Please try again after checking app settings.',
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
    lower.includes('authentication required') ||
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('not authenticated') ||
    status === 401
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
    lower.includes('only the property owner') ||
    lower.includes('permission denied')
  ) {
    return {
      category: 'permission',
      message:
        'Only the active property owner can view or manage wardens for this property.',
      isAmbiguous: false,
    };
  }

  if (
    lower.includes('inactive property') ||
    lower.includes('archived property')
  ) {
    return {
      category: 'inactive_property',
      message:
        'Warden access cannot be updated while this property is inactive or archived.',
      isAmbiguous: false,
    };
  }

  if (
    lower.includes('revoked warden membership') ||
    (lower.includes('revoked') && lower.includes('terminal'))
  ) {
    return {
      category: 'revoked_terminal',
      message:
        'This warden’s access was permanently revoked and cannot be reactivated or changed.',
      isAmbiguous: false,
    };
  }

  if (
    lower.includes('invited warden membership can only be revoked') ||
    lower.includes('only active warden memberships can be suspended') ||
    lower.includes('only suspended warden memberships can be reactivated') ||
    lower.includes('owner access cannot be modified') ||
    lower.includes('cannot transition')
  ) {
    return {
      category: 'invalid_transition',
      message:
        'This warden’s status has changed or does not allow that action. Refresh the roster to see the latest status.',
      isAmbiguous: false,
    };
  }

  if (
    code === '23514' ||
    code === '22P02' ||
    lower.includes('property_id') ||
    lower.includes('membership_id') ||
    lower.includes('limit must be between') ||
    lower.includes('offset must be') ||
    lower.includes('invalid input syntax')
  ) {
    return {
      category: 'validation',
      message:
        'The warden request could not be validated. Refresh the roster and try again.',
      isAmbiguous: false,
    };
  }

  if (
    isNetworkOrTimeoutMessage(lower) ||
    status === 408 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return {
      category: 'network',
      message: isMutation
        ? 'Connection was interrupted before the update could be confirmed. Refresh the roster to check the warden’s actual status before trying again.'
        : 'Unable to reach the server. Check your internet connection and try again.',
      isAmbiguous: isMutation,
    };
  }

  if (status !== null && status >= 500) {
    return {
      category: 'unknown',
      message: isMutation
        ? 'The server could not confirm whether the update completed. Refresh the roster to verify the warden’s status.'
        : 'Something went wrong while loading the warden roster. Please try again.',
      isAmbiguous: isMutation,
    };
  }

  if (code === 'PGRST202' || lower.includes('could not find the function')) {
    return {
      category: 'config',
      message:
        'Warden roster backend functions are not yet deployed. Apply the latest database migration and try again.',
      isAmbiguous: false,
    };
  }

  return {
    category: 'unknown',
    message: isMutation
      ? 'Could not confirm the warden status update. Please refresh the roster and try again.'
      : 'Unable to load the warden roster right now. Please try again.',
    isAmbiguous: false,
  };
}
