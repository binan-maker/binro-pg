import {
  validateFullNameField,
  validatePropertyAddressFields,
} from '@/features/onboarding/validation';

import type {
  OwnedPropertyRecord,
  PropertyFormErrors,
  PropertyFormInput,
  ValidatedPropertyDetailsPayload,
} from './types';

export type ProfileNameValidationResult =
  | { isValid: true; fullName: string; error: null }
  | { isValid: false; fullName: null; error: string };

export type PropertyFormValidationResult =
  | {
      isValid: true;
      payload: ValidatedPropertyDetailsPayload;
      errors: PropertyFormErrors;
    }
  | {
      isValid: false;
      payload: null;
      errors: PropertyFormErrors;
      summaryError: string;
    };

/**
 * Validates the owner's profile full name using the shared onboarding name rules:
 * trims/collapses whitespace, rejects empty/whitespace-only/control chars, 2..120 chars.
 */
export function validateOwnerProfileFullName(
  rawFullName: string
): ProfileNameValidationResult {
  const result = validateFullNameField(rawFullName);
  if (result.error) {
    return {
      isValid: false,
      fullName: null,
      error: result.error,
    };
  }
  return {
    isValid: true,
    fullName: result.value,
    error: null,
  };
}

/**
 * Validates editing an existing property.
 * - `propertyName` is required (2..120 chars).
 * - Optional address fields may be omitted/cleared to `null` (preserving legacy rows).
 * - `postalCode` accepts flexible formats (3..20 alphanumeric, spaces, hyphens)
 *   matching `public.properties.postal_code` constraint without assuming one country format.
 */
export function validatePropertyEditForm(
  input: PropertyFormInput
): PropertyFormValidationResult {
  const result = validatePropertyAddressFields(
    {
      propertyName: input.propertyName,
      addressLine: input.addressLine,
      locality: input.locality,
      city: input.city,
      state: input.state,
      postalCode: input.postalCode,
    },
    { requireAddressFields: false, postalMode: 'flexible' }
  );

  if (!result.isValid) {
    return {
      isValid: false,
      payload: null,
      errors: result.errors,
      summaryError:
        result.summaryError ?? 'Please review the highlighted fields.',
    };
  }

  return {
    isValid: true,
    payload: {
      name: result.values.propertyName,
      addressLine: result.values.addressLine,
      locality: result.values.locality,
      city: result.values.city,
      state: result.values.state,
      postalCode: result.values.postalCode,
    },
    errors: {},
  };
}

/**
 * Validates creating an additional property after initial onboarding.
 * Reuses onboarding's required address fields (`propertyName`, `addressLine`,
 * `city`, `state`, `postalCode`) while allowing flexible postal code formats
 * (accepts 6-digit Indian PIN codes as well as other valid postal codes).
 */
export function validateAdditionalPropertyForm(
  input: PropertyFormInput
): PropertyFormValidationResult {
  const result = validatePropertyAddressFields(
    {
      propertyName: input.propertyName,
      addressLine: input.addressLine,
      locality: input.locality,
      city: input.city,
      state: input.state,
      postalCode: input.postalCode,
    },
    { requireAddressFields: true, postalMode: 'flexible' }
  );

  if (!result.isValid) {
    return {
      isValid: false,
      payload: null,
      errors: result.errors,
      summaryError:
        result.summaryError ?? 'Please review the highlighted fields.',
    };
  }

  return {
    isValid: true,
    payload: {
      name: result.values.propertyName,
      addressLine: result.values.addressLine,
      locality: result.values.locality,
      city: result.values.city,
      state: result.values.state,
      postalCode: result.values.postalCode,
    },
    errors: {},
  };
}

export function propertyRecordToFormInput(
  record: OwnedPropertyRecord
): PropertyFormInput {
  return {
    propertyName: record.name,
    addressLine: record.addressLine ?? '',
    locality: record.locality ?? '',
    city: record.city ?? '',
    state: record.state ?? '',
    postalCode: record.postalCode ?? '',
  };
}

export function formatPropertyAddressSummary(
  record: OwnedPropertyRecord
): string {
  const parts = [
    record.addressLine,
    record.locality,
    record.city,
    record.state,
    record.postalCode,
  ].filter((value): value is string => Boolean(value && value.trim().length > 0));
  return parts.length > 0 ? parts.join(', ') : 'Address not added yet';
}
