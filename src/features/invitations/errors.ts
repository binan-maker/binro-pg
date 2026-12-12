import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type { ClassifiedInvitationError } from './types';

interface InvitationErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  message?: unknown;
  details?: unknown;
}

function asErrorLike(error: unknown): InvitationErrorLike {
  if (typeof error === 'object' && error !== null) {
    return error as InvitationErrorLike;
  }
  return { message: typeof error === 'string' ? error : '' };
}

/**
 * Maps Stage 07F SQLSTATEs, PostgREST errors, and network/config failures to safe
 * user-facing messages. Never leaks raw invitation tokens or internal details.
 */
export function classifyAndMapInvitationError(
  error: unknown,
  operation: 'list' | 'create' | 'revoke' | 'accept' | 'validate'
): ClassifiedInvitationError {
  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
      isTerminalTokenError: false,
    };
  }

  if (error instanceof SecureSessionStorageError) {
    return {
      category: 'config',
      message:
        'Unable to read secure session storage on this device. Please sign in again.',
      isTerminalTokenError: false,
    };
  }

  const candidate = asErrorLike(error);
  const code =
    typeof candidate.code === 'string' ? candidate.code.toUpperCase() : '';
  const name =
    typeof candidate.name === 'string' ? candidate.name.toLowerCase() : '';
  const message =
    typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  const status = typeof candidate.status === 'number' ? candidate.status : null;

  if (
    message.includes('expo_public_supabase') ||
    message.includes('not configured')
  ) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
      isTerminalTokenError: false,
    };
  }

  if (
    name.includes('retryablefetcherror') ||
    name.includes('aborterror') ||
    message.includes('network request failed') ||
    message.includes('failed to fetch') ||
    message.includes('network error') ||
    message.includes('fetch failed') ||
    message.includes('timed out') ||
    message.includes('timeout') ||
    message.includes('econnrefused') ||
    message.includes('enotfound') ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return {
      category: 'network',
      message:
        'Unable to reach BinRo PG right now. Check your internet connection and try again.',
      isTerminalTokenError: false,
    };
  }

  if (
    code === 'PGRST202' ||
    code === '42883' ||
    code === '42P01' ||
    message.includes('could not find the function') ||
    message.includes('schema cache')
  ) {
    return {
      category: 'config',
      message:
        'Warden invitation service is unavailable in this backend environment. Ensure database migrations are applied.',
      isTerminalTokenError: false,
    };
  }

  // Stage 07F 42501 / authorization failures
  if (message.includes('does not match the invited phone number')) {
    return {
      category: 'phone_mismatch',
      message:
        'This invitation was issued for a different Indian mobile number. Sign out and sign in with the invited mobile number.',
      isTerminalTokenError: false,
    };
  }

  if (message.includes('verified indian mobile phone number is required')) {
    return {
      category: 'auth',
      message:
        'A verified Indian mobile number is required to accept this invitation. Please sign in with mobile OTP.',
      isTerminalTokenError: false,
    };
  }

  if (message.includes('profile phone synchronization mismatch')) {
    return {
      category: 'auth',
      message:
        'Your account phone verification could not be confirmed. Please sign out and sign in again.',
      isTerminalTokenError: false,
    };
  }

  if (message.includes('only the property owner may')) {
    return {
      category: 'permission',
      message: 'Only the property owner can manage warden invitations.',
      isTerminalTokenError: false,
    };
  }

  if (message.includes('missing or inaccessible')) {
    return {
      category: 'permission',
      message:
        'This invitation could not be found or you do not have permission to manage it.',
      isTerminalTokenError: false,
    };
  }

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    status === 403 ||
    message.includes('authentication required') ||
    message.includes('authenticated user record does not exist') ||
    message.includes('jwt expired') ||
    message.includes('invalid jwt')
  ) {
    return {
      category: 'auth',
      message: 'Your sign-in session is no longer valid. Please sign in again.',
      isTerminalTokenError: false,
    };
  }

  // Stage 07F 23514 / invitation & property lifecycle checks
  if (message.includes('expired')) {
    return {
      category: 'expired',
      message:
        operation === 'revoke'
          ? 'This invitation has already expired and cannot be revoked.'
          : 'This invitation has expired. Ask the property owner to send a new invitation.',
      isTerminalTokenError: true,
    };
  }

  if (
    message.includes('revoked') ||
    message.includes('already been revoked')
  ) {
    return {
      category: 'revoked',
      message:
        operation === 'revoke'
          ? 'This invitation has already been revoked.'
          : 'This invitation was revoked by the property owner.',
      isTerminalTokenError: true,
    };
  }

  if (
    message.includes('already been accepted') ||
    message.includes('accepted warden invitation cannot be revoked')
  ) {
    return {
      category: 'already_accepted',
      message:
        operation === 'revoke'
          ? 'This invitation has already been accepted and cannot be revoked.'
          : 'This invitation has already been accepted.',
      isTerminalTokenError: true,
    };
  }

  if (
    message.includes('property owner cannot accept') ||
    message.includes('invitation creator cannot accept')
  ) {
    return {
      category: 'owner_self_accept',
      message:
        'You cannot accept a warden invitation for your own property.',
      isTerminalTokenError: true,
    };
  }

  if (message.includes('existing membership for this property')) {
    return {
      category: 'existing_membership',
      message:
        'Your account already has an existing membership for this property.',
      isTerminalTokenError: true,
    };
  }

  if (message.includes('inactive or archived property')) {
    return {
      category: 'inactive_property',
      message:
        operation === 'create'
          ? 'Invitations can only be created for an active property.'
          : 'This property is inactive or archived, so this invitation cannot be used.',
      isTerminalTokenError: operation === 'accept',
    };
  }

  if (
    message.includes('unrecognized warden invitation token') ||
    message.includes('valid invitation token is required')
  ) {
    return {
      category: 'invalid_token',
      message: 'This invitation link or token is invalid or unrecognized.',
      isTerminalTokenError: true,
    };
  }

  if (message.includes('invite their own phone number')) {
    return {
      category: 'validation',
      message: 'You cannot invite your own owner mobile number as a warden.',
      isTerminalTokenError: false,
    };
  }

  if (message.includes('expires_in_hours')) {
    return {
      category: 'validation',
      message: 'Choose an expiry between 1 hour and 30 days (720 hours).',
      isTerminalTokenError: false,
    };
  }

  if (
    message.includes('valid indian mobile number') ||
    code === '23514' ||
    status === 400 ||
    status === 422
  ) {
    return {
      category: 'validation',
      message:
        operation === 'create'
          ? 'Enter a valid 10-digit Indian mobile number (+91) and expiry between 1 and 720 hours.'
          : 'This invitation request could not be processed. Please check the details and try again.',
      isTerminalTokenError: false,
    };
  }

  const fallbackByOperation: Record<typeof operation, string> = {
    list: 'Unable to load warden invitations right now. Please try again.',
    create: 'Unable to create the warden invitation right now. Please try again.',
    revoke: 'Unable to revoke this invitation right now. Please try again.',
    accept: 'Unable to accept this invitation right now. Please try again.',
    validate: 'Unable to verify this invitation link right now. Please try again.',
  };

  return {
    category: 'unknown',
    message: fallbackByOperation[operation],
    isTerminalTokenError: false,
  };
}
