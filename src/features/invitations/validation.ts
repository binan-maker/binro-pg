import { normalizeIndianPhoneNumber } from '@/features/auth/phone';

import {
  INVITATION_EXPIRY_MAX_HOURS,
  INVITATION_EXPIRY_MIN_HOURS,
  type OnboardingDataForAccess,
  type OwnerAccessCheck,
} from './types';

export type ExpiryValidationResult =
  | {
      isValid: true;
      hours: number;
    }
  | {
      isValid: false;
      error: string;
    };

/**
 * Validates expiry duration strictly against Stage 07F database limits (1..720 hours).
 */
export function validateInvitationExpiryHours(
  rawHours: number | string
): ExpiryValidationResult {
  let numericHours: number;

  if (typeof rawHours === 'string') {
    const trimmed = rawHours.trim();
    if (!/^\d+$/.test(trimmed)) {
      return {
        isValid: false,
        error: 'Enter whole hours between 1 and 720 (30 days maximum).',
      };
    }
    numericHours = Number(trimmed);
  } else {
    numericHours = rawHours;
  }

  if (
    !Number.isFinite(numericHours) ||
    !Number.isInteger(numericHours) ||
    numericHours < INVITATION_EXPIRY_MIN_HOURS ||
    numericHours > INVITATION_EXPIRY_MAX_HOURS
  ) {
    return {
      isValid: false,
      error: `Invitation expiry must be between ${INVITATION_EXPIRY_MIN_HOURS} hour and ${INVITATION_EXPIRY_MAX_HOURS} hours (30 days).`,
    };
  }

  return {
    isValid: true,
    hours: numericHours,
  };
}

export type CreateInvitationFormValidationResult =
  | {
      isValid: true;
      invitedPhoneE164: string;
      expiresInHours: number;
    }
  | {
      isValid: false;
      phoneError?: string;
      expiryError?: string;
      summaryError: string;
    };

export function validateCreateInvitationInput(
  rawPhone: string,
  rawHours: number | string,
  ownerPhoneE164?: string | null
): CreateInvitationFormValidationResult {
  const phoneCheck = normalizeIndianPhoneNumber(rawPhone);
  const expiryCheck = validateInvitationExpiryHours(rawHours);

  const phoneError = !phoneCheck.isValid ? phoneCheck.error : undefined;
  let resolvedPhoneError = phoneError;

  if (phoneCheck.isValid && ownerPhoneE164) {
    const ownerNorm = normalizeIndianPhoneNumber(ownerPhoneE164);
    if (ownerNorm.isValid && ownerNorm.e164 === phoneCheck.e164) {
      resolvedPhoneError =
        'You cannot invite your own owner mobile number as a warden.';
    }
  }

  const expiryError = !expiryCheck.isValid ? expiryCheck.error : undefined;

  if (resolvedPhoneError || expiryError || !phoneCheck.isValid || !expiryCheck.isValid) {
    return {
      isValid: false,
      phoneError: resolvedPhoneError,
      expiryError,
      summaryError:
        resolvedPhoneError ??
        expiryError ??
        'Enter a valid Indian mobile number and expiry duration.',
    };
  }

  return {
    isValid: true,
    invitedPhoneE164: phoneCheck.e164,
    expiresInHours: expiryCheck.hours,
  };
}

/**
 * Authorizes owner UI visibility strictly from verified onboarding status data.
 * Server-side RPCs independently enforce ownership via public.properties.owner_user_id.
 */
export function resolveOwnerInvitationAccess(
  data: OnboardingDataForAccess | null | undefined
): OwnerAccessCheck {
  if (
    data &&
    data.ownedPropertyCount > 0 &&
    typeof data.firstPropertyId === 'string' &&
    data.firstPropertyId.trim().length > 0
  ) {
    return {
      allowed: true,
      propertyId: data.firstPropertyId,
      propertyName: data.firstPropertyName?.trim() || 'Your PG Property',
    };
  }

  if (data && data.activeWardenMembershipCount > 0) {
    return {
      allowed: false,
      reason: 'warden_only',
    };
  }

  return {
    allowed: false,
    reason: 'onboarding_required',
  };
}
