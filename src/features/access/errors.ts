import { SupabaseConfigurationError } from '@/lib/supabase/types';

import type { AccessErrorCategory } from './types';

export interface ClassifiedAccessError {
  category: AccessErrorCategory;
  message: string;
}

interface ErrorShape {
  message?: string;
  code?: string;
  status?: number;
  name?: string;
}

function readErrorShape(error: unknown): ErrorShape {
  if (!error || typeof error !== 'object') {
    return {
      message: typeof error === 'string' ? error : '',
    };
  }

  const record = error as Record<string, unknown>;
  return {
    message: typeof record.message === 'string' ? record.message : '',
    code: typeof record.code === 'string' ? record.code : undefined,
    status: typeof record.status === 'number' ? record.status : undefined,
    name: typeof record.name === 'string' ? record.name : undefined,
  };
}

export class AccessResolutionError extends Error {
  readonly category: AccessErrorCategory;

  constructor(category: AccessErrorCategory, message: string) {
    super(message);
    this.name = 'AccessResolutionError';
    this.category = category;
  }
}

export function classifyAndMapAccessError(error: unknown): ClassifiedAccessError {
  if (error instanceof AccessResolutionError) {
    return {
      category: error.category,
      message: error.message,
    };
  }

  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message:
        'BinRo PG cannot verify property access right now because backend configuration is missing.',
    };
  }

  const shape = readErrorShape(error);
  const rawMessage = shape.message ?? '';
  const lowered = rawMessage.toLowerCase();

  if (
    lowered.includes('supabaseconfigurationerror') ||
    lowered.includes('supabase config') ||
    lowered.includes('missing expo_public_supabase') ||
    lowered.includes('missing supabase')
  ) {
    return {
      category: 'config',
      message:
        'BinRo PG cannot verify property access right now because backend configuration is missing.',
    };
  }

  if (
    shape.code === '42501' ||
    shape.status === 401 ||
    shape.status === 403 ||
    lowered.includes('jwt') ||
    lowered.includes('not authenticated') ||
    lowered.includes('authentication required') ||
    lowered.includes('session expired')
  ) {
    return {
      category: 'auth',
      message:
        'Your session could not be verified. Please sign out and sign in again with OTP.',
    };
  }

  if (
    shape.code === 'FETCH_ERROR' ||
    shape.status === 0 ||
    shape.status === 500 ||
    shape.status === 502 ||
    shape.status === 503 ||
    shape.status === 504 ||
    shape.name === 'TypeError' ||
    shape.name === 'AbortError' ||
    shape.name === 'AuthRetryableFetchError' ||
    lowered.includes('retryablefetcherror') ||
    lowered.includes('network request failed') ||
    lowered.includes('failed to fetch') ||
    lowered.includes('fetch failed') ||
    lowered.includes('network error') ||
    lowered.includes('network connection') ||
    lowered.includes('connection lost') ||
    lowered.includes('timeout') ||
    lowered.includes('timed out') ||
    lowered.includes('econn') ||
    lowered.includes('enotfound') ||
    lowered.includes('eai_again') ||
    lowered.includes('socket') ||
    lowered.includes('offline')
  ) {
    return {
      category: 'network',
      message:
        'Unable to verify property access due to a connection issue. Check your internet and try again.',
    };
  }

  return {
    category: 'unknown',
    message:
      'Unable to verify your property access right now. Please try again.',
  };
}
