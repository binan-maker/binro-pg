import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type { ClassifiedOwnershipError, OwnershipOperation } from './types';

function readErrorStringField(error: object, field: string): string {
  const value = Reflect.get(error, field);
  return typeof value === 'string' ? value : '';
}

function readErrorNumberField(error: object, field: string): number | null {
  const value = Reflect.get(error, field);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Maps Stage 16A / Stage 16A.1 SQLSTATEs, PostgREST errors, and runtime failures
 * into safe user-facing messages without exposing phone numbers, IDs, or internal details.
 */
export function classifyAndMapOwnershipError(
  error: unknown,
  operation: OwnershipOperation
): ClassifiedOwnershipError {
  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
      isTerminalTransferError: false,
    };
  }

  if (error instanceof SecureSessionStorageError) {
    return {
      category: 'config',
      message:
        'Unable to read secure session storage on this device. Please sign in again.',
      isTerminalTransferError: false,
    };
  }

  const isObj = typeof error === 'object' && error !== null;
  const code = isObj ? readErrorStringField(error, 'code').toUpperCase() : '';
  const name = isObj ? readErrorStringField(error, 'name').toLowerCase() : '';
  const message = isObj
    ? readErrorStringField(error, 'message').toLowerCase()
    : typeof error === 'string'
      ? error.toLowerCase()
      : '';
  const status = isObj ? readErrorNumberField(error, 'status') : null;

  if (
    message.includes('expo_public_supabase') ||
    message.includes('not configured')
  ) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
      isTerminalTransferError: false,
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
      isTerminalTransferError: false,
    };
  }

  if (
    code === 'PGRST202' ||
    code === '42883' ||
    code === '42P01' ||
    message.includes('could not find the function') ||
    message.includes('schema cache') ||
    message.includes('trial_14d subscription plan is missing')
  ) {
    return {
      category: 'config',
      message:
        'Ownership transfer service is unavailable in this backend environment. Ensure database migrations are applied.',
      isTerminalTransferError: false,
    };
  }

  if (
    message.includes('active platform_admin operator authorization') ||
    message.includes('operator internal admin account is not active') ||
    message.includes('platform admin role is required') ||
    message.includes('verified platform admin operator session') ||
    message.includes('for operator actions')
  ) {
    return {
      category: 'operator_required',
      message:
        'An active BinRo platform operator account with a verified mobile number is required for this action.',
      isTerminalTransferError: false,
    };
  }

  if (
    message.includes('verified phone number does not match this ownership transfer') ||
    message.includes('profile phone mismatch')
  ) {
    return {
      category: 'phone_mismatch',
      message:
        'This ownership transfer is assigned to a different Indian mobile number. Sign in with the invited owner number to accept it.',
      isTerminalTransferError: false,
    };
  }

  if (
    message.includes('current owner cannot accept an ownership transfer to self') ||
    message.includes('target owner phone cannot match the current owner phone')
  ) {
    return {
      category: 'self_transfer',
      message:
        operation === 'initiate_transfer'
          ? 'Enter a different owner mobile number instead of your own account number.'
          : 'You already own this business and cannot accept a transfer to yourself.',
      isTerminalTransferError: operation === 'accept_transfer',
    };
  }

  if (
    message.includes('only the current business owner may') ||
    message.includes('only the initiating current business owner may') ||
    message.includes('missing or inaccessible')
  ) {
    return {
      category: 'permission',
      message:
        'Only the current business owner can manage or view this ownership transfer.',
      isTerminalTransferError: false,
    };
  }

  if (
    message.includes('confirmed otp phone verification is required') ||
    message.includes('confirmed otp indian phone verification is required') ||
    message.includes('verified indian mobile phone number is required')
  ) {
    return {
      category: 'auth',
      message:
        'A verified Indian mobile number is required. Please sign in with mobile OTP and try again.',
      isTerminalTransferError: false,
    };
  }

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 401 ||
    status === 403 ||
    message.includes('authentication required') ||
    message.includes('jwt expired') ||
    message.includes('invalid jwt')
  ) {
    return {
      category: 'auth',
      message: 'Your sign-in session is no longer valid. Please sign in again.',
      isTerminalTransferError: false,
    };
  }

  if (
    message.includes('ownership transfer has expired') ||
    message.includes('in status expired')
  ) {
    return {
      category: 'expired',
      message:
        operation === 'cancel_transfer'
          ? 'This ownership transfer has already expired and cannot be cancelled.'
          : 'This ownership transfer has expired. Ask the current owner or operator to initiate a new transfer.',
      isTerminalTransferError: true,
    };
  }

  if (message.includes('in status cancelled')) {
    return {
      category: 'cancelled',
      message:
        operation === 'cancel_transfer'
          ? 'This ownership transfer has already been cancelled.'
          : 'This ownership transfer was cancelled and can no longer be accepted.',
      isTerminalTransferError: true,
    };
  }

  if (message.includes('in status accepted')) {
    return {
      category: 'already_accepted',
      message: 'This ownership transfer has already been accepted.',
      isTerminalTransferError: true,
    };
  }

  if (message.includes('pending ownership transfer already exists')) {
    return {
      category: 'pending_exists',
      message:
        'A pending ownership transfer already exists for this business. Cancel or complete it before initiating another.',
      isTerminalTransferError: false,
    };
  }

  if (
    message.includes('business must be active') ||
    message.includes('target business is not active')
  ) {
    return {
      category: 'inactive_business',
      message:
        'This business is not active right now, so ownership transfer actions cannot be completed.',
      isTerminalTransferError: operation === 'accept_transfer',
    };
  }

  if (
    message.includes('business ownership changed') ||
    message.includes('at least one linked property') ||
    message.includes('no linked properties') ||
    message.includes('must belong to the current business owner') ||
    message.includes('property ownership is inconsistent')
  ) {
    return {
      category: 'ownership_changed',
      message:
        'Business or property ownership changed before this action could finish. Refresh and check the latest status.',
      isTerminalTransferError: operation === 'accept_transfer',
    };
  }

  if (
    message.includes('valid indian mobile phone number') ||
    message.includes('valid 6-digit indian pin code') ||
    message.includes('expires_in_days') ||
    message.includes('control characters') ||
    message.includes('characters or fewer') ||
    message.includes('is required') ||
    code === '23514' ||
    status === 400 ||
    status === 422
  ) {
    return {
      category: 'validation',
      message:
        'Please check the entered details and try again. Use a valid 10-digit Indian mobile number (+91) and 6-digit PIN code where applicable.',
      isTerminalTransferError: false,
    };
  }

  const fallbackByOperation: Record<OwnershipOperation, string> = {
    operator_status:
      'Unable to check operator access right now. Please try again.',
    create_operator_business:
      'Unable to create the operator-managed PG right now. Please try again.',
    initiate_transfer:
      'Unable to initiate the ownership transfer right now. Please try again.',
    cancel_transfer:
      'Unable to cancel the ownership transfer right now. Please try again.',
    list_pending_transfers:
      'Unable to load pending ownership transfers right now. Please try again.',
    accept_transfer:
      'Unable to accept this ownership transfer right now. Please try again.',
    recover_business_transfer:
      'Unable to load ownership transfer status right now. Please try again.',
  };

  return {
    category: 'unknown',
    message: fallbackByOperation[operation],
    isTerminalTransferError: false,
  };
}
