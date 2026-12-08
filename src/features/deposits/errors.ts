import { classifyAndMapFinancialError } from '@/features/financial/errors';
import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

import type { DepositErrorCategory } from './types';

export type DepositOperationKind =
  | 'load'
  | 'load_payment_methods'
  | 'load_audit_logs'
  | 'create_deposit'
  | 'record_receipt'
  | 'record_deduction'
  | 'record_refund'
  | 'reverse_transaction'
  | 'settle_deposit';

export interface ClassifiedDepositError {
  category: DepositErrorCategory;
  message: string;
  isAmbiguousNetwork: boolean;
}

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
 * Maps Supabase / PostgREST / PostgreSQL security-deposit SQLSTATE errors to safe,
 * clear messages without leaking internal SQL state or PII.
 */
export function classifyAndMapDepositError(
  error: unknown,
  operation: DepositOperationKind
): ClassifiedDepositError {
  if (
    error instanceof SupabaseConfigurationError ||
    error instanceof SecureSessionStorageError
  ) {
    return classifyAndMapFinancialError(
      error,
      operation === 'load_audit_logs'
        ? 'load_audit_logs'
        : operation === 'load_payment_methods'
          ? 'load_payment_methods'
          : 'load'
    );
  }

  const code = readStringField(error, 'code').toUpperCase();
  const name = readStringField(error, 'name').toLowerCase();
  const rawMessage = (
    typeof error === 'string' ? error : readStringField(error, 'message')
  ).toLowerCase();
  const rawDetails = readStringField(error, 'details').toLowerCase();
  const combined = `${rawMessage} ${rawDetails}`;
  const status = readNumberField(error, 'status');

  const isReadOnly =
    operation === 'load' ||
    operation === 'load_payment_methods' ||
    operation === 'load_audit_logs';

  if (
    name.includes('retryablefetcherror') ||
    name.includes('aborterror') ||
    combined.includes('network request failed') ||
    combined.includes('network connection lost') ||
    combined.includes('connection lost') ||
    combined.includes('connection reset') ||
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
      message: isReadOnly
        ? 'Unable to reach BinRo PG right now. Check your internet connection and try again.'
        : 'Connection was interrupted before confirmation was received. Refreshing deposit records to verify status.',
      isAmbiguousNetwork: !isReadOnly,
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
          : 'Only the owner of an active property can create, modify, reverse, or settle security deposits.',
      isAmbiguousNetwork: false,
    };
  }

  if (code === '40001') {
    return {
      category: 'concurrency',
      message:
        'Security deposit or stay state changed concurrently. Refreshing records before trying again.',
      isAmbiguousNetwork: false,
    };
  }

  if (code === '23505') {
    if (combined.includes('security_deposits_stay_uq')) {
      return {
        category: 'deposit_exists_for_stay',
        message:
          'A security deposit record already exists for this resident stay.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('security_deposit_txns_property_idempotency_uidx')) {
      return {
        category: 'idempotency_conflict',
        message:
          'A deposit receipt with this submission key already exists in this property. Refreshing deposit records to verify.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'conflict',
      message:
        'A conflicting security deposit record already exists. Refresh and verify before retrying.',
      isAmbiguousNetwork: false,
    };
  }

  if (
    code === '23503' ||
    combined.includes('foreign key') ||
    combined.includes('referenced security deposit not found')
  ) {
    return {
      category: 'relationship',
      message:
        'Referenced stay, security deposit, or payment method could not be verified in the active property.',
      isAmbiguousNetwork: false,
    };
  }

  if (code === '23514') {
    if (
      combined.includes('idempotency key already used with a different')
    ) {
      return {
        category: 'idempotency_conflict',
        message:
          'This receipt submission key was already used with different details. Review the form and submit as a fresh receipt.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('new security deposits can only be created for active stays')
    ) {
      return {
        category: 'stay_conflict',
        message:
          'New security deposits can only be created for currently active stays.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('settled security deposit') ||
      combined.includes('is already settled') ||
      combined.includes('settled security deposits are terminal')
    ) {
      return {
        category: 'deposit_settled',
        message:
          'This security deposit is already settled and locked against further changes.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('exceeds held balance') ||
      combined.includes('remaining held balance would become negative')
    ) {
      return {
        category: 'exceeds_held_balance',
        message: combined.includes('cannot reverse deposit receipt')
          ? 'Cannot reverse this receipt because held balance would drop below ₹0. Reverse deductions or refunds first.'
          : 'Requested deduction or refund exceeds the current held deposit balance.',
        isAmbiguousNetwork: false,
      };
    }

    if (
      combined.includes('non-zero held balance') ||
      combined.includes('held balance is non-zero')
    ) {
      return {
        category: 'held_balance_non_zero',
        message:
          'Security deposit cannot be settled until held balance reaches ₹0. Deduct or refund the remaining balance first.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('is already reversed')) {
      return {
        category: 'immutable',
        message:
          'This deposit transaction has already been reversed. Refreshing deposit records.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('requires a non-empty reference')) {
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
          'The selected payment method is inactive. Choose an active payment method.',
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

    if (combined.includes('settlement_notes')) {
      return {
        category: 'validation',
        message: 'Settlement notes cannot exceed 1,000 characters.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('expected_amount_paise')) {
      return {
        category: 'validation',
        message: 'Expected deposit amount cannot be negative.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('amount_paise')) {
      return {
        category: 'validation',
        message: 'Transaction amount must be greater than ₹0.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('reason')) {
      return {
        category: 'validation',
        message: 'Enter a clear reason within 500 characters.',
        isAmbiguousNetwork: false,
      };
    }

    if (combined.includes('notes')) {
      return {
        category: 'validation',
        message: 'Notes cannot be blank when provided and must stay within 1,000 characters.',
        isAmbiguousNetwork: false,
      };
    }

    return {
      category: 'validation',
      message:
        'This security deposit request failed validation checks. Refresh and verify your entries.',
      isAmbiguousNetwork: false,
    };
  }

  if (code === 'PGRST116') {
    return {
      category: 'not_found',
      message:
        'The requested security deposit record could not be found. Refreshing records.',
      isAmbiguousNetwork: false,
    };
  }

  return classifyAndMapFinancialError(
    error,
    operation === 'load_audit_logs'
      ? 'load_audit_logs'
      : operation === 'load_payment_methods'
        ? 'load_payment_methods'
        : 'load'
  );
}
