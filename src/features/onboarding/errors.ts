import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type { OnboardingErrorCategory } from './types';

interface OnboardingErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  message?: unknown;
  details?: unknown;
}

export interface ClassifiedOnboardingError {
  category: OnboardingErrorCategory;
  message: string;
}

function asErrorLike(error: unknown): OnboardingErrorLike {
  if (typeof error === 'object' && error !== null) {
    return error as OnboardingErrorLike;
  }
  return { message: typeof error === 'string' ? error : '' };
}

/**
 * Classifies and maps Supabase/PostgREST/network failures to calm user-facing
 * messages while never treating network/database/config failures as "incomplete".
 */
export function classifyAndMapOnboardingError(
  error: unknown,
  operation: 'status' | 'submit'
): ClassifiedOnboardingError {
  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
    };
  }

  if (error instanceof SecureSessionStorageError) {
    return {
      category: 'config',
      message:
        'Unable to read secure session storage on this device. Please sign in again.',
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
        'Owner onboarding service is unavailable in this backend environment. Ensure database migrations are applied.',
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
    };
  }

  if (
    message.includes('already completed') ||
    message.includes('duplicate first-property')
  ) {
    return {
      category: 'already_completed',
      message:
        'Your owner profile and first property are already set up.',
    };
  }

  if (code === '23514' || status === 400 || status === 422) {
    if (message.includes('postal_code') || message.includes('pin code')) {
      return {
        category: 'validation',
        message: 'Enter a valid 6-digit Indian PIN code.',
      };
    }
    if (message.includes('idempotency')) {
      return {
        category: 'validation',
        message:
          'This submission request conflicted with a previous attempt. Review your details and try again.',
      };
    }
    return {
      category: 'validation',
      message: 'Please check all required owner and property fields and try again.',
    };
  }

  if (operation === 'status') {
    return {
      category: 'network',
      message:
        'Unable to verify your onboarding status right now. Please try again.',
    };
  }

  return {
    category: 'unknown',
    message:
      'Unable to complete owner onboarding right now. Your entered details have been kept—please try again.',
  };
}
