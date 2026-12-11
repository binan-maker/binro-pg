import { normalizeIndianPhoneNumber } from '@/features/auth/phone';
import { containsDisallowedControlChars } from '@/features/onboarding/validation';
import type { SemanticTone } from '@/types/common';
import type { OwnershipTransferStatus } from '@/lib/supabase/types';

import {
  OWNERSHIP_TRANSFER_EXPIRY_DEFAULT_DAYS,
  OWNERSHIP_TRANSFER_EXPIRY_MAX_DAYS,
  OWNERSHIP_TRANSFER_EXPIRY_MIN_DAYS,
} from './types';

export interface OutgoingTransferFormInput {
  businessId: string;
  targetOwnerPhone: string;
  targetOwnerName?: string | null;
  expiresInDays?: number | null;
}

export interface OutgoingTransferFormErrors {
  businessId?: string;
  targetOwnerPhone?: string;
  targetOwnerName?: string;
  expiresInDays?: string;
}

export interface ValidatedOutgoingTransferInput {
  businessId: string;
  targetOwnerPhoneE164: string;
  targetOwnerName: string | null;
  expiresInDays: number;
}

export type OutgoingTransferValidationResult =
  | {
      isValid: true;
      payload: ValidatedOutgoingTransferInput;
      errors: OutgoingTransferFormErrors;
    }
  | {
      isValid: false;
      payload: null;
      errors: OutgoingTransferFormErrors;
      summaryError: string;
    };

export type OptionalOwnerNameValidationResult =
  | {
      isValid: true;
      ownerFullName: string | null;
      error: null;
    }
  | {
      isValid: false;
      ownerFullName: null;
      error: string;
    };

export type OptionalCancelReasonValidationResult =
  | {
      isValid: true;
      reason: string | null;
      error: null;
    }
  | {
      isValid: false;
      reason: null;
      error: string;
    };

function collapseTrimmedText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * Validates outgoing ownership transfer inputs before RPC submission:
 * - Requires a selected owned active business ID.
 * - Normalizes Indian mobile numbers strictly via `normalizeIndianPhoneNumber` (+91XXXXXXXXXX).
 * - Optionally accepts a recipient owner full name (<= 120 chars, no control characters).
 * - Validates expiry days (integer between 1 and 90, defaulting to 14 days).
 */
export function validateOutgoingTransferInput(
  input: OutgoingTransferFormInput
): OutgoingTransferValidationResult {
  const errors: OutgoingTransferFormErrors = {};

  const businessId = input.businessId.trim();
  if (!businessId) {
    errors.businessId = 'Select an active business to transfer.';
  }

  const phoneResult = normalizeIndianPhoneNumber(input.targetOwnerPhone);
  if (!phoneResult.isValid) {
    errors.targetOwnerPhone = phoneResult.error;
  }

  let cleanTargetOwnerName: string | null = null;
  if (input.targetOwnerName !== null && input.targetOwnerName !== undefined) {
    if (containsDisallowedControlChars(input.targetOwnerName)) {
      errors.targetOwnerName =
        'Recipient name contains invalid control characters.';
    } else {
      const collapsed = collapseTrimmedText(input.targetOwnerName);
      if (collapsed.length > 120) {
        errors.targetOwnerName =
          'Recipient name must be 120 characters or fewer.';
      } else if (collapsed.length > 0) {
        cleanTargetOwnerName = collapsed;
      }
    }
  }

  const rawDays =
    input.expiresInDays === null || input.expiresInDays === undefined
      ? OWNERSHIP_TRANSFER_EXPIRY_DEFAULT_DAYS
      : input.expiresInDays;

  if (
    typeof rawDays !== 'number' ||
    !Number.isInteger(rawDays) ||
    rawDays < OWNERSHIP_TRANSFER_EXPIRY_MIN_DAYS ||
    rawDays > OWNERSHIP_TRANSFER_EXPIRY_MAX_DAYS
  ) {
    errors.expiresInDays = `Expiry window must be between ${OWNERSHIP_TRANSFER_EXPIRY_MIN_DAYS} and ${OWNERSHIP_TRANSFER_EXPIRY_MAX_DAYS} days.`;
  }

  const errorMessages = Object.values(errors).filter(
    (msg): msg is string => typeof msg === 'string' && msg.length > 0
  );

  if (errorMessages.length > 0 || !phoneResult.isValid) {
    return {
      isValid: false,
      payload: null,
      errors,
      summaryError: errorMessages[0] ?? 'Please review the highlighted fields.',
    };
  }

  return {
    isValid: true,
    payload: {
      businessId,
      targetOwnerPhoneE164: phoneResult.e164,
      targetOwnerName: cleanTargetOwnerName,
      expiresInDays: rawDays,
    },
    errors: {},
  };
}

/**
 * Validates optional `p_owner_full_name` supplied when accepting a transfer.
 * Database rules allow NULL when the caller already has a profile name or the
 * transfer includes a target name; when supplied, disallow control chars and >120 chars.
 */
export function validateAcceptTransferOwnerName(
  rawName: string | null | undefined
): OptionalOwnerNameValidationResult {
  if (rawName === null || rawName === undefined) {
    return { isValid: true, ownerFullName: null, error: null };
  }
  if (containsDisallowedControlChars(rawName)) {
    return {
      isValid: false,
      ownerFullName: null,
      error: 'Full name contains invalid control characters.',
    };
  }
  const collapsed = collapseTrimmedText(rawName);
  if (collapsed.length === 0) {
    return { isValid: true, ownerFullName: null, error: null };
  }
  if (collapsed.length > 120) {
    return {
      isValid: false,
      ownerFullName: null,
      error: 'Full name must be 120 characters or fewer.',
    };
  }
  return { isValid: true, ownerFullName: collapsed, error: null };
}

/**
 * Validates optional cancellation reason (`<= 500` chars, no control chars).
 */
export function validateCancelTransferReason(
  rawReason: string | null | undefined
): OptionalCancelReasonValidationResult {
  if (rawReason === null || rawReason === undefined) {
    return { isValid: true, reason: null, error: null };
  }
  if (containsDisallowedControlChars(rawReason)) {
    return {
      isValid: false,
      reason: null,
      error: 'Cancellation reason contains invalid control characters.',
    };
  }
  const collapsed = collapseTrimmedText(rawReason);
  if (collapsed.length === 0) {
    return { isValid: true, reason: null, error: null };
  }
  if (collapsed.length > 500) {
    return {
      isValid: false,
      reason: null,
      error: 'Cancellation reason must be 500 characters or fewer.',
    };
  }
  return { isValid: true, reason: collapsed, error: null };
}

export function formatTransferDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return 'Not available';
  }
  const parsedMs = Date.parse(iso);
  if (!Number.isFinite(parsedMs)) {
    return 'Not available';
  }
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(parsedMs));
  } catch {
    return new Date(parsedMs).toISOString();
  }
}

export function getOwnershipTransferStatusMeta(
  status: OwnershipTransferStatus | null | undefined
): { label: string; tone: SemanticTone } {
  switch (status) {
    case 'pending_acceptance':
      return { label: 'Pending Acceptance', tone: 'warning' };
    case 'accepted':
      return { label: 'Accepted', tone: 'success' };
    case 'cancelled':
      return { label: 'Cancelled', tone: 'neutral' };
    case 'expired':
      return { label: 'Expired', tone: 'neutral' };
    default:
      return { label: 'No Active Transfer', tone: 'neutral' };
  }
}
