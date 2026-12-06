import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type { TenantErrorCategory } from './types';

export interface ClassifiedTenantError {
  category: TenantErrorCategory;
  message: string;
}

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  message?: unknown;
}

function asErrorLike(error: unknown): ErrorLike {
  if (typeof error === 'object' && error !== null) {
    return error as ErrorLike;
  }
  return { message: typeof error === 'string' ? error : '' };
}

export type TenantOperationKind =
  | 'load_directory'
  | 'load_stays'
  | 'load_detail'
  | 'create_tenant'
  | 'update_tenant'
  | 'archive_tenant'
  | 'reactivate_tenant';

/**
 * Maps Supabase / PostgREST / PostgreSQL errors to safe, PII-free user messages.
 * Raw database error details are never echoed to avoid leaking field contents.
 */
export function classifyAndMapTenantError(
  error: unknown,
  operation: TenantOperationKind
): ClassifiedTenantError {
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
    status === 401 ||
    message.includes('jwt expired') ||
    message.includes('invalid jwt') ||
    message.includes('authentication required')
  ) {
    return {
      category: 'auth',
      message: 'Your sign-in session has expired. Please sign in again.',
    };
  }

  // Stage 03 trigger: guard_tenant_archival_trg
  if (message.includes('cannot archive a tenant with an active stay')) {
    return {
      category: 'archive_guard',
      message:
        'This tenant has an active stay and cannot be archived until they are checked out.',
    };
  }

  // Stage 03 phone & check constraints (SQLSTATE 23514)
  if (code === '23514' || message.includes('invalid phone number format')) {
    if (
      message.includes('phone') ||
      message.includes('tenants_phone_e164_format_chk') ||
      message.includes('tenants_alternate_phone_e164_format_chk') ||
      message.includes('tenants_emergency_contact_phone_e164_format_chk')
    ) {
      return {
        category: 'validation',
        message:
          'Check the phone number format. Enter a valid 10-digit Indian mobile number or +country code format.',
      };
    }
    if (message.includes('tenants_full_name_not_empty_chk')) {
      return {
        category: 'validation',
        message:
          'Resident full name is required and must be 120 characters or less.',
      };
    }
    if (message.includes('tenants_emergency_contact_name_not_empty_chk')) {
      return {
        category: 'validation',
        message:
          'Emergency contact name must be non-empty and 120 characters or less.',
      };
    }
    if (message.includes('tenants_notes_not_empty_chk')) {
      return {
        category: 'validation',
        message: 'Notes must be non-empty and 1000 characters or less.',
      };
    }
    return {
      category: 'validation',
      message:
        'Submitted tenant details did not meet validation rules. Please review the form and try again.',
    };
  }

  if (code === '23503' || message.includes('foreign key')) {
    return {
      category: 'relationship',
      message: 'Tenant record does not belong to the active property.',
    };
  }

  if (code === 'PGRST116') {
    return {
      category: 'not_found',
      message: 'Tenant record could not be found in this property.',
    };
  }

  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 403 ||
    message.includes('row-level security') ||
    message.includes('permission denied') ||
    message.includes('not accessible')
  ) {
    if (
      operation === 'load_directory' ||
      operation === 'load_stays' ||
      operation === 'load_detail'
    ) {
      return {
        category: 'permission',
        message: 'You do not have permission to view tenants in this property.',
      };
    }
    return {
      category: 'permission',
      message:
        'Only active owners and wardens of an active property can add or update tenant profiles.',
    };
  }

  const fallbackByOperation: Record<TenantOperationKind, string> = {
    load_directory: 'Unable to load tenant directory right now. Please try again.',
    load_stays: 'Stay status is currently unavailable. Tap Retry to verify.',
    load_detail: 'Unable to load tenant details right now. Please try again.',
    create_tenant: 'Unable to create tenant right now. Please try again.',
    update_tenant: 'Unable to save tenant changes right now. Please try again.',
    archive_tenant: 'Unable to archive tenant right now. Please try again.',
    reactivate_tenant: 'Unable to reactivate tenant right now. Please try again.',
  };

  return {
    category: 'unknown',
    message: fallbackByOperation[operation],
  };
}
