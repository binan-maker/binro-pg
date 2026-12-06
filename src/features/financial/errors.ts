import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type {
  ClassifiedFinancialError,
  FinancialOperationKind,
} from './types';

function readStringField(error: unknown, key: string): string {
  if (typeof error === 'object' && error !== null) {
    const val = Reflect.get(error, key);
    return typeof val === 'string' ? val : '';
  }
  return '';
}

function readNumberField(error: unknown, key: string): number | null {
  if (typeof error === 'object' && error !== null) {
    const val = Reflect.get(error, key);
    return typeof val === 'number' ? val : null;
  }
  return null;
}

/**
 * Maps Supabase / PostgREST / PostgreSQL financial SQLSTATE errors to safe,
 * non-technical user messages without exposing raw SQL text or tenant PII.
 */
export function classifyAndMapFinancialError(
  error: unknown,
  operation: FinancialOperationKind
): ClassifiedFinancialError {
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
        'Unable to verify secure session storage on this device. Please sign in again.',
      isAmbiguousNetwork: false,
    };
  }

  const code = readStringField(error, 'code').toUpperCase();
  const name = readStringField(error, 'name').toLowerCase();
  const rawMessage = (
    typeof error === 'string' ? error : readStringField(error, 'message')
  ).toLowerCase();
  const rawDetails = readStringField(error, 'details').toLowerCase();
  const combined = `${rawMessage} ${rawDetails}`;
  const status = readNumberField(error, 'status');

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

  const isReadOnlyOperation =
    operation === 'load' ||
    operation === 'preview' ||
    operation === 'load_payment_methods' ||
    operation === 'load_audit_logs';

  const isPaymentMutationOperation =
    operation === 'record_payment' ||
    operation === 'allocate_payment' ||
    operation === 'reverse_allocation' ||
    operation === 'reverse_payment' ||
    operation === 'replace_payment';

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
      message: isReadOnlyOperation
        ? 'Unable to reach BinRo PG right now. Check your internet connection and try again.'
        : 'Connection was interrupted before confirmation was received. Refreshing records to verify whether the update completed.',
      isAmbiguousNetwork: !isReadOnlyOperation,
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

  // 42501 / PGRST301 / 403 — Owner-only enforcement / RLS
  if (
    code === '42501' ||
    code === 'PGRST301' ||
    status === 403 ||
    combined.includes('row-level security') ||
    combined.includes('permission denied') ||
    combined.includes('only the owner') ||
    combined.includes('active property owner')
  ) {
    return {
      category: 'permission',
      message:
        operation === 'load_audit_logs'
          ? 'Only property owners can view financial audit logs.'
          : isPaymentMutationOperation
            ? 'Only the owner of an active property can record, allocate, reverse, or replace rent payments.'
            : 'Only the owner of an active property can create or update rent agreements, terms, or billing periods.',
      isAmbiguousNetwork: false,
    };
  }

  // 40001 — Serialization / concurrent lock conflict
  if (code === '40001') {
    return {
      category: 'concurrency',
      message: isPaymentMutationOperation
        ? 'Payment, allocation, or billing state changed while saving. Refreshing records before trying again.'
        : 'Agreement or stay state changed while saving. Please refresh and verify before trying again.',
      isAmbiguousNetwork: false,
    };
  }

  // 23505 — Unique violations
  if (code === '23505') {
    if (combined.includes('payments_property_idempotency_uidx')) {
      return {
        category: 'idempotency_conflict',
        message:
          'A payment with this submission key already exists in this property. Refreshing payment records to verify.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('payments_supersedes_uidx')) {
      return {
        category: 'already_superseded',
        message:
          'This reversed payment has already been superseded by a replacement payment.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('payment_allocations_one_active_pair_uidx')) {
      return {
        category: 'conflict',
        message:
          'This payment already has an active allocation to that billing period. Reverse the existing allocation or adjust it instead.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('rent_agreements_property_number_uidx')) {
      return {
        category: 'duplicate_number',
        message:
          'Another rent agreement in this property already uses that agreement number.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('rent_agreements_one_active_per_stay_uidx') ||
      combined.includes('rent_agreements_one_active_per_tenant_uidx')
    ) {
      return {
        category: 'duplicate_active_agreement',
        message:
          'This resident or stay already has an active rent agreement. Refresh to inspect or end the existing agreement.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('rent_agreement_terms_agreement_effective_uq')) {
      return {
        category: 'duplicate_term_date',
        message:
          'A rent term already exists for that effective date on this agreement. Choose a different effective date.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('rent_billing_periods_active_period_uidx')) {
      return {
        category: 'conflict',
        message:
          'Billing periods for this agreement were updated concurrently. Refreshing saved billing periods.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'conflict',
      message: isPaymentMutationOperation
        ? 'A conflicting payment or allocation already exists. Please refresh and verify before retrying.'
        : 'A conflicting rent agreement or term already exists. Please refresh and check before retrying.',
      isAmbiguousNetwork: false,
    };
  }

  // 23503 — Foreign key / cross-property scope violation
  if (
    code === '23503' ||
    combined.includes('foreign key') ||
    combined.includes('does not belong to')
  ) {
    return {
      category: 'relationship',
      message: isPaymentMutationOperation
        ? 'Referenced stay, payment, payment method, or billing period could not be matched cleanly in the active property.'
        : 'Referenced stay or agreement could not be verified in the active property.',
      isAmbiguousNetwork: false,
    };
  }

  // 23514 — Check constraints & trigger domain exceptions
  if (code === '23514') {
    if (
      combined.includes('requires a non-empty reference') ||
      combined.includes('payments_reference_not_empty_chk')
    ) {
      return {
        category: 'reference_required',
        message:
          'A reference or transaction ID is required for the selected payment method.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('inactive payment method')) {
      return {
        category: 'inactive_method',
        message:
          'The selected payment method is no longer active for new payments. Choose an active payment method.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('idempotency key already used with a different')) {
      return {
        category: 'idempotency_conflict',
        message:
          'This payment submission key was already used with different details. Review the form and submit as a fresh payment.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('exceeds remaining outstanding balance') ||
      combined.includes('exceeds billing period remaining balance') ||
      combined.includes('exceeds payment unallocated balance') ||
      combined.includes('exceeds payment amount') ||
      combined.includes('allocation sum')
    ) {
      return {
        category: 'over_allocation',
        message:
          'Requested allocation exceeds either the unallocated payment balance or the remaining due on a billing period.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('while active allocations still exist') ||
      combined.includes('must have zero active allocations')
    ) {
      return {
        category: 'active_allocations_exist',
        message:
          'Reverse all active billing period allocations on this payment before reversing or replacing the payment.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('is already reversed')) {
      return {
        category: 'immutable',
        message:
          'This payment or allocation has already been reversed. Refreshing financial records.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('cannot allocate funds from a reversed payment')) {
      return {
        category: 'immutable',
        message:
          'Funds cannot be allocated from a payment that has already been reversed.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('only supersede an already reversed payment') ||
      combined.includes('supersede') && combined.includes('reversed')
    ) {
      return {
        category: 'immutable',
        message:
          'A replacement payment can only be recorded after the original payment has been reversed.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('superseded billing period') ||
      combined.includes('cannot allocate payment to a superseded') ||
      combined.includes('cannot allocate replacement payment to superseded')
    ) {
      return {
        category: 'immutable',
        message:
          'Selected billing period has been superseded by a recalculated schedule. Refresh billing periods and select an active period.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('reversed payments are immutable') ||
      combined.includes('posted payment core details are immutable') ||
      combined.includes('posted payments are immutable')
    ) {
      return {
        category: 'immutable',
        message:
          'Recorded payments cannot be edited directly. Reverse and record a replacement payment instead.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('duplicate billing_period_id')) {
      return {
        category: 'validation',
        message:
          'Each billing period can appear only once in a single payment allocation request.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('reversal_reason')) {
      return {
        category: 'validation',
        message:
          'Enter a clear reversal reason between 1 and 500 characters.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('closed rent agreements are immutable') ||
      combined.includes('already ended') ||
      combined.includes('cannot add rent terms to an ended or cancelled')
    ) {
      return {
        category: 'immutable',
        message:
          'This rent agreement is already closed (ended or cancelled) and can no longer be edited.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('rent terms cannot be modified once an agreement is active') ||
      combined.includes('cannot alter agreement_number, billing_cycle, start_date, or due_day') ||
      combined.includes('may only remain active or transition to ended')
    ) {
      return {
        category: 'immutable',
        message:
          'Active rent agreement schedule fields and existing terms are locked. Add a new versioned rent term or set an end date instead.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('overlapping non-cancelled rent agreement') ||
      combined.includes('already exists for this stay')
    ) {
      return {
        category: 'duplicate_active_agreement',
        message:
          'Another draft or active rent agreement already exists on this stay or overlaps these dates.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('active rent agreements require an active tenant stay') ||
      combined.includes('draft agreement on an active stay must be activated')
    ) {
      return {
        category: 'stay_conflict',
        message:
          'This rent agreement state is incompatible with the current stay status. Refresh stay details and try again.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('precede tenant stay check_in_date') ||
      combined.includes('exceed closed stay check_out_date')
    ) {
      return {
        category: 'stay_conflict',
        message:
          'Agreement dates must remain within the linked stay check-in and check-out dates.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('move draft start_date after an existing rent term')) {
      return {
        category: 'validation',
        message:
          'Draft start date cannot move after an existing rent term effective date. Update that term first.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('initial rent term with effective_from equal to start_date')) {
      return {
        category: 'validation',
        message:
          'An agreement must have an initial rent term starting on the agreement start date before it can be activated.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('effective_from cannot precede agreement start_date') ||
      combined.includes('effective_from cannot exceed agreement end_date')
    ) {
      return {
        category: 'validation',
        message:
          'Rent term effective date must fall on or between the agreement start date and end date.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('only be generated for active or ended agreements')) {
      return {
        category: 'validation',
        message:
          'Billing periods can only be generated for active or ended rent agreements.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('end_date') ||
      combined.includes('dates_order') ||
      combined.includes('ended_has_end_date')
    ) {
      return {
        category: 'validation',
        message:
          'Agreement end date must be provided when ending an agreement and cannot precede the start date.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('due_day')) {
      return {
        category: 'validation',
        message: 'Due day must be a whole number between 1 and 31.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('rent_amount_paise')) {
      return {
        category: 'validation',
        message: 'Rent amount must be greater than ₹0.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('amount_paise') || combined.includes('amount_positive')) {
      return {
        category: 'validation',
        message: 'Payment and allocation amounts must be greater than ₹0.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('agreement_number')) {
      return {
        category: 'validation',
        message:
          'Agreement number cannot be blank and must be 40 characters or fewer.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('notes')) {
      return {
        category: 'validation',
        message: 'Notes cannot be blank when provided and must stay within character limits.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'validation',
      message:
        'This financial request did not pass validation checks. Refresh and verify your entries.',
      isAmbiguousNetwork: false,
    };
  }

  // PGRST116 — No row matched (often stale status or filtered out)
  if (code === 'PGRST116') {
    if (
      operation === 'update_draft_agreement' ||
      operation === 'activate_agreement' ||
      operation === 'cancel_agreement' ||
      operation === 'end_agreement' ||
      operation === 'update_draft_term'
    ) {
      return {
        category: 'stale_record',
        message:
          'This rent agreement was modified or closed elsewhere. Refreshing the latest agreement details.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      operation === 'allocate_payment' ||
      operation === 'reverse_allocation' ||
      operation === 'reverse_payment' ||
      operation === 'replace_payment'
    ) {
      return {
        category: 'stale_record',
        message:
          'This payment or allocation changed elsewhere. Refreshing financial records.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'not_found',
      message: isPaymentMutationOperation || operation === 'load_audit_logs'
        ? 'The requested payment record could not be found. Please refresh.'
        : 'The requested rent agreement or billing record could not be found. Please refresh.',
      isAmbiguousNetwork: false,
    };
  }

  const fallbackByOperation: Record<FinancialOperationKind, string> = {
    load: 'Unable to load rent agreement details right now. Please try again.',
    preview:
      'Unable to preview the rent schedule from the server right now. Please try again.',
    create_agreement:
      'Unable to confirm rent agreement creation right now. Refresh to verify before retrying.',
    update_draft_agreement:
      'Unable to save draft rent agreement changes right now. Please try again.',
    activate_agreement:
      'Unable to activate this rent agreement right now. Please refresh and try again.',
    cancel_agreement:
      'Unable to cancel this draft agreement right now. Please refresh and try again.',
    end_agreement:
      'Unable to end this rent agreement right now. Please refresh and try again.',
    add_term:
      'Unable to add the rent term right now. Please refresh and try again.',
    update_draft_term:
      'Unable to update the draft rent term right now. Please refresh and try again.',
    generate_periods:
      'Unable to confirm billing period generation right now. Refresh saved periods before retrying.',
    load_payment_methods:
      'Unable to load payment methods right now. Please try again.',
    load_audit_logs:
      'Unable to load financial audit entries right now. Please try again.',
    record_payment:
      'Unable to confirm rent payment recording right now. Refresh to verify before retrying.',
    allocate_payment:
      'Unable to confirm payment allocation right now. Refresh to verify before retrying.',
    reverse_allocation:
      'Unable to confirm allocation reversal right now. Refresh to verify before retrying.',
    reverse_payment:
      'Unable to confirm payment reversal right now. Refresh to verify before retrying.',
    replace_payment:
      'Unable to confirm replacement payment recording right now. Refresh to verify before retrying.',
  };

  return {
    category: 'unknown',
    message: fallbackByOperation[operation],
    isAmbiguousNetwork: false,
  };
}
