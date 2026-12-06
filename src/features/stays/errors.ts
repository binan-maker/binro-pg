import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type { StayErrorCategory } from './types';

export interface ClassifiedStayError {
  category: StayErrorCategory;
  message: string;
  isAmbiguousNetwork: boolean;
}

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  message?: unknown;
  details?: unknown;
  hint?: unknown;
}

function asErrorLike(error: unknown): ErrorLike {
  if (typeof error === 'object' && error !== null) {
    return error as ErrorLike;
  }
  return { message: typeof error === 'string' ? error : '' };
}

export type StayOperationKind =
  | 'load'
  | 'allocate'
  | 'transfer'
  | 'vacate'
  | 'update_notes';

/**
 * Maps Supabase / PostgREST / PostgreSQL errors to safe, PII-free user messages.
 * Never exposes raw SQL text, tokens, phone numbers, or tenant identifiers.
 */
export function classifyAndMapStayError(
  error: unknown,
  operation: StayOperationKind
): ClassifiedStayError {
  if (error instanceof SupabaseConfigurationError) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
      isAmbiguousNetwork: false,
    };
  }

  if (error instanceof SecureSessionStorageError) {
    return {
      category: 'config',
      message:
        'Unable to read secure session storage on this device. Please sign in again.',
      isAmbiguousNetwork: false,
    };
  }

  const candidate = asErrorLike(error);
  const code =
    typeof candidate.code === 'string' ? candidate.code.toUpperCase() : '';
  const name =
    typeof candidate.name === 'string' ? candidate.name.toLowerCase() : '';
  const rawMessage =
    typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  const rawDetails =
    typeof candidate.details === 'string' ? candidate.details.toLowerCase() : '';
  const combined = `${rawMessage} ${rawDetails}`;
  const status = typeof candidate.status === 'number' ? candidate.status : null;

  if (
    combined.includes('expo_public_supabase') ||
    combined.includes('not configured')
  ) {
    return {
      category: 'config',
      message: 'Supabase is not configured in this environment yet.',
      isAmbiguousNetwork: false,
    };
  }

  if (
    name.includes('retryablefetcherror') ||
    name.includes('aborterror') ||
    combined.includes('network request failed') ||
    combined.includes('failed to fetch') ||
    combined.includes('network error') ||
    combined.includes('fetch failed') ||
    combined.includes('timed out') ||
    combined.includes('timeout') ||
    combined.includes('econnrefused') ||
    combined.includes('enotfound') ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return {
      category: 'network',
      message:
        operation === 'load'
          ? 'Unable to reach BinRo PG right now. Check your internet connection and try again.'
          : 'Connection was interrupted before confirmation was received. Refreshing current stay status before making another change.',
      isAmbiguousNetwork: operation !== 'load',
    };
  }

  if (
    status === 401 ||
    combined.includes('jwt expired') ||
    combined.includes('invalid jwt') ||
    combined.includes('authentication required')
  ) {
    return {
      category: 'auth',
      message: 'Your sign-in session has expired. Please sign in again.',
      isAmbiguousNetwork: false,
    };
  }

  // 23505 — Unique violations (occupied bed vs already-active tenant)
  if (code === '23505') {
    if (
      combined.includes('tenant_stays_one_active_per_bed_uidx') ||
      combined.includes('target bed already has an active stay')
    ) {
      return {
        category: 'bed_occupied',
        message:
          'This bed is already occupied. Available beds have been refreshed — please choose another vacant bed.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('tenant_stays_one_active_per_tenant_uidx')) {
      return {
        category: 'tenant_already_active',
        message:
          'This resident already has an active stay in this property. Refresh to view or transfer their current stay.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'conflict',
      message:
        'A conflicting active stay already exists. Please refresh occupancy and try again.',
      isAmbiguousNetwork: false,
    };
  }

  // 40001 — Serialization failure (concurrent structural move during stay lock)
  if (code === '40001') {
    return {
      category: 'concurrency',
      message:
        'Property structure or stay state changed while saving. Please refresh and verify before retrying.',
      isAmbiguousNetwork: false,
    };
  }

  // 23514 — Check violations and trigger business-rule rejections
  if (code === '23514') {
    if (combined.includes('rent agreement') || combined.includes('start_date')) {
      return {
        category: 'agreement_conflict',
        message:
          'Cannot close or transfer this stay before the attached rent agreement start date.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('precede stay check-in date') ||
      combined.includes('check_out_date >= check_in_date') ||
      combined.includes('tenant_stays_lifecycle_dates_chk')
    ) {
      return {
        category: 'validation',
        message: 'Selected date cannot be earlier than the stay check-in date.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('tenant_stays_notes_not_empty_chk') ||
      combined.includes('notes')
    ) {
      return {
        category: 'validation',
        message: 'Notes cannot be blank and must be 1,000 characters or less.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('closed stays are immutable') ||
      combined.includes('only an active stay can be transferred') ||
      combined.includes('stay is no longer active') ||
      combined.includes('stay is not active')
    ) {
      return {
        category: 'stale_stay',
        message:
          'This stay is already closed. Refresh to view the latest stay history.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('target bed must be different')) {
      return {
        category: 'validation',
        message: 'Select a different vacant bed for the transfer.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('inactive') ||
      combined.includes('archived') ||
      combined.includes('active property') ||
      combined.includes('active bed') ||
      combined.includes('active tenant') ||
      combined.includes('active room') ||
      combined.includes('active floor') ||
      combined.includes('active building')
    ) {
      return {
        category: 'inactive_target',
        message:
          'Selected resident, bed, or property level is no longer active. Refresh and verify availability.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'validation',
      message:
        'This stay request did not satisfy database validation rules. Refresh and check your entries.',
      isAmbiguousNetwork: false,
    };
  }

  // 42501 / PGRST301 / 403 — RLS or insufficient privilege
  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 403 ||
    combined.includes('row-level security') ||
    combined.includes('permission denied') ||
    combined.includes('not accessible')
  ) {
    return {
      category: 'permission',
      message:
        'Only active owners and wardens of an active property can manage tenant stays.',
      isAmbiguousNetwork: false,
    };
  }

  // 23503 — Foreign key / cross-property mismatch
  if (code === '23503' || combined.includes('foreign key')) {
    return {
      category: 'relationship',
      message:
        'Selected resident, bed, or stay record does not belong to the active property.',
      isAmbiguousNetwork: false,
    };
  }

  // PGRST116 — Target row not matched (already closed, missing, or filtered out)
  if (code === 'PGRST116') {
    if (operation === 'vacate' || operation === 'update_notes') {
      return {
        category: 'stale_stay',
        message:
          'This stay is no longer active — it may have already been closed or transferred. Refreshing the latest stay details.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'not_found',
      message:
        'The target stay record could not be found or is no longer active. Please refresh.',
      isAmbiguousNetwork: false,
    };
  }

  const fallbackByOperation: Record<StayOperationKind, string> = {
    load: 'Unable to load stay details right now. Please try again.',
    allocate:
      'Unable to confirm bed allocation right now. Please check occupancy and try again.',
    transfer:
      'Unable to confirm bed transfer right now. Please check occupancy and try again.',
    vacate:
      'Unable to complete stay checkout right now. Please refresh and try again.',
    update_notes:
      'Unable to save stay notes right now. Please try again.',
  };

  return {
    category: 'unknown',
    message: fallbackByOperation[operation],
    isAmbiguousNetwork: false,
  };
}
