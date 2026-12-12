import { SupabaseConfigurationError } from '@/lib/supabase/types';

import type { AccessErrorCategory } from './types';

export interface ClassifiedAccessError {
  category: AccessErrorCategory;
  message: string;
}

export interface AccessErrorDiagnostics {
  name: string | null;
  code: string | null;
  status: number | null;
  category: AccessErrorCategory;
}

interface ErrorShape {
  message?: string;
  details?: string;
  hint?: string;
  code?: string;
  status?: number;
  statusText?: string;
  name?: string;
}

function readErrorShape(error: unknown): ErrorShape {
  if (!error || typeof error !== 'object') {
    return {
      message: typeof error === 'string' ? error : '',
    };
  }

  const message = Reflect.get(error, 'message');
  const details = Reflect.get(error, 'details');
  const hint = Reflect.get(error, 'hint');
  const code = Reflect.get(error, 'code');
  const status = Reflect.get(error, 'status');
  const statusText = Reflect.get(error, 'statusText');
  const name = Reflect.get(error, 'name');

  return {
    message: typeof message === 'string' ? message : '',
    details: typeof details === 'string' ? details : undefined,
    hint: typeof hint === 'string' ? hint : undefined,
    code: typeof code === 'string' ? code : undefined,
    status: typeof status === 'number' ? status : undefined,
    statusText: typeof statusText === 'string' ? statusText : undefined,
    name: typeof name === 'string' ? name : undefined,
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

export class AccessQueryError extends Error {
  readonly code?: string;
  readonly details?: string | null;
  readonly hint?: string | null;
  readonly status?: number;
  readonly statusText?: string;

  constructor(params: {
    message: string;
    code?: string;
    details?: string | null;
    hint?: string | null;
    status?: number;
    statusText?: string;
  }) {
    super(params.message);
    this.name = 'AccessQueryError';
    this.code = params.code;
    this.details = params.details;
    this.hint = params.hint;
    this.status = params.status;
    this.statusText = params.statusText;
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
  const combinedText = [
    shape.message,
    shape.details,
    shape.hint,
    shape.statusText,
  ]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join(' ');
  const lowered = combinedText.toLowerCase();
  const rawMessageLower = (shape.message ?? '').toLowerCase();
  const codeUpper = shape.code?.toUpperCase() ?? '';
  const nameLower = shape.name?.toLowerCase() ?? '';

  if (
    lowered.includes('supabaseconfigurationerror') ||
    lowered.includes('supabase config') ||
    lowered.includes('missing expo_public_supabase') ||
    lowered.includes('missing supabase') ||
    lowered.includes('invalid api key') ||
    lowered.includes('no api key found')
  ) {
    return {
      category: 'config',
      message:
        'BinRo PG cannot verify property access right now because backend configuration is missing or mismatched.',
    };
  }

  if (
    codeUpper === 'PGRST205' ||
    codeUpper === 'PGRST202' ||
    codeUpper === '42P01' ||
    codeUpper === '42883' ||
    codeUpper === '42703' ||
    lowered.includes('could not find the table') ||
    lowered.includes('schema cache') ||
    lowered.includes('does not exist') ||
    shape.status === 404
  ) {
    return {
      category: 'config',
      message:
        'BinRo PG backend setup is incomplete in this environment. Ensure Supabase migrations and project URL are configured properly.',
    };
  }

  if (
    codeUpper === '42501' ||
    codeUpper === 'PGRST301' ||
    codeUpper === 'PGRST302' ||
    codeUpper === 'PGRST303' ||
    codeUpper === 'BAD_JWT' ||
    codeUpper === 'SESSION_NOT_FOUND' ||
    codeUpper === 'SESSION_EXPIRED' ||
    codeUpper === 'REFRESH_TOKEN_NOT_FOUND' ||
    shape.status === 401 ||
    shape.status === 403 ||
    nameLower === 'authsessionmissingerror' ||
    lowered.includes('jwt') ||
    lowered.includes('jwserror') ||
    lowered.includes('no suitable key') ||
    lowered.includes('not authenticated') ||
    lowered.includes('authentication required') ||
    lowered.includes('session expired') ||
    lowered.includes('invalid refresh token') ||
    lowered.includes('refresh token not found') ||
    lowered.includes('auth session missing') ||
    lowered.includes('permission denied')
  ) {
    const isPermissionDenied =
      codeUpper === '42501' ||
      shape.status === 403 ||
      lowered.includes('permission denied');
    return {
      category: 'auth',
      message: isPermissionDenied
        ? 'Your account session does not have permission to verify property access right now. Please sign out and sign in again with OTP.'
        : 'Your session could not be verified. Please sign out and sign in again with OTP.',
    };
  }

  if (
    codeUpper === 'FETCH_ERROR' ||
    codeUpper === 'ABORT_ERR' ||
    codeUpper === 'ETIMEDOUT' ||
    codeUpper === 'ECONNREFUSED' ||
    codeUpper === 'ECONNRESET' ||
    codeUpper === 'ENOTFOUND' ||
    codeUpper === 'EAI_AGAIN' ||
    shape.status === 0 ||
    shape.status === 408 ||
    shape.status === 429 ||
    shape.status === 500 ||
    shape.status === 502 ||
    shape.status === 503 ||
    shape.status === 504 ||
    shape.status === 520 ||
    shape.status === 521 ||
    shape.status === 522 ||
    shape.status === 523 ||
    shape.status === 524 ||
    shape.name === 'TypeError' ||
    shape.name === 'AbortError' ||
    shape.name === 'TimeoutError' ||
    shape.name === 'FetchError' ||
    shape.name === 'AuthRetryableFetchError' ||
    rawMessageLower.startsWith('aborterror:') ||
    rawMessageLower.startsWith('timeouterror:') ||
    rawMessageLower.startsWith('fetcherror:') ||
    rawMessageLower.startsWith('typeerror:') ||
    lowered.includes('retryablefetcherror') ||
    lowered.includes('network request failed') ||
    lowered.includes('failed to fetch') ||
    lowered.includes('fetch failed') ||
    lowered.includes('network error') ||
    lowered.includes('network connection') ||
    lowered.includes('connection lost') ||
    lowered.includes('connection refused') ||
    lowered.includes('connection reset') ||
    lowered.includes('timeout') ||
    lowered.includes('timed out') ||
    lowered.includes('econn') ||
    lowered.includes('enotfound') ||
    lowered.includes('eai_again') ||
    lowered.includes('socket') ||
    lowered.includes('offline') ||
    lowered.includes('bad gateway') ||
    lowered.includes('service unavailable') ||
    lowered.includes('gateway timeout') ||
    lowered.includes('cloudflare')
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

export function isRetryableAccessError(
  error: unknown,
  category?: AccessErrorCategory
): boolean {
  const resolvedCategory = category ?? classifyAndMapAccessError(error).category;
  return resolvedCategory === 'network';
}

export function summarizeAccessErrorForDiagnostics(
  error: unknown
): AccessErrorDiagnostics {
  const shape = readErrorShape(error);
  const mapped = classifyAndMapAccessError(error);
  return {
    name: shape.name ?? null,
    code: shape.code ?? null,
    status: shape.status ?? null,
    category: mapped.category,
  };
}
