import type {
  OwnerOnboardingFormErrors,
  OwnerOnboardingFormInput,
  ValidatedOwnerOnboardingPayload,
} from './types';

export const INDIAN_PIN_CODE_REGEX = /^[1-9][0-9]{5}$/;

export type OwnerOnboardingValidationResult =
  | {
      isValid: true;
      payload: ValidatedOwnerOnboardingPayload;
      errors: OwnerOnboardingFormErrors;
    }
  | {
      isValid: false;
      payload: null;
      errors: OwnerOnboardingFormErrors;
      summaryError: string;
    };

export const FLEXIBLE_POSTAL_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s-]{1,18}[A-Za-z0-9]$/;

export function normalizeOnboardingText(
  value: string | undefined | null
): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

export function containsDisallowedControlChars(
  value: string | undefined | null
): boolean {
  const text = value ?? '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function validateFullNameField(rawValue: string | undefined | null): {
  value: string;
  error?: string;
} {
  if (containsDisallowedControlChars(rawValue)) {
    return {
      value: '',
      error: 'Full name contains invalid control characters.',
    };
  }

  const fullName = normalizeOnboardingText(rawValue);
  if (!fullName) {
    return { value: '', error: 'Enter your full name.' };
  }
  if (fullName.length < 2) {
    return {
      value: fullName,
      error: 'Full name must be at least 2 characters.',
    };
  }
  if (fullName.length > 120) {
    return {
      value: fullName,
      error: 'Full name must be 120 characters or fewer.',
    };
  }
  return { value: fullName };
}

export interface PropertyAddressFieldsInput {
  propertyName: string;
  addressLine?: string | null;
  locality?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
}

export interface PropertyAddressFieldErrors {
  propertyName?: string;
  addressLine?: string;
  locality?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

export interface ValidatedPropertyAddressFields {
  propertyName: string;
  addressLine: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
}

export interface ValidatePropertyAddressOptions {
  requireAddressFields: boolean;
  postalMode: 'indian_pin' | 'flexible';
}

export function validatePropertyAddressFields(
  input: PropertyAddressFieldsInput,
  options: ValidatePropertyAddressOptions
): {
  isValid: boolean;
  values: ValidatedPropertyAddressFields;
  errors: PropertyAddressFieldErrors;
  summaryError?: string;
} {
  const errors: PropertyAddressFieldErrors = {};

  const propertyName = normalizeOnboardingText(input.propertyName);
  const addressLine = normalizeOnboardingText(input.addressLine);
  const locality = normalizeOnboardingText(input.locality);
  const city = normalizeOnboardingText(input.city);
  const state = normalizeOnboardingText(input.state);
  const postalCode = normalizeOnboardingText(input.postalCode);

  if (containsDisallowedControlChars(input.propertyName)) {
    errors.propertyName = 'Property name contains invalid characters.';
  } else if (!propertyName) {
    errors.propertyName = 'Enter your PG or hostel name.';
  } else if (propertyName.length < 2) {
    errors.propertyName = 'PG or hostel name must be at least 2 characters.';
  } else if (propertyName.length > 120) {
    errors.propertyName = 'PG or hostel name must be 120 characters or fewer.';
  }

  if (containsDisallowedControlChars(input.addressLine)) {
    errors.addressLine = 'Address contains invalid characters.';
  } else if (!addressLine) {
    if (options.requireAddressFields) {
      errors.addressLine = 'Enter the street or building address.';
    }
  } else if (addressLine.length < 3) {
    errors.addressLine = 'Address must be at least 3 characters.';
  } else if (addressLine.length > 240) {
    errors.addressLine = 'Address must be 240 characters or fewer.';
  }

  if (containsDisallowedControlChars(input.locality)) {
    errors.locality = 'Area / locality contains invalid characters.';
  } else if (locality.length > 120) {
    errors.locality = 'Area / locality must be 120 characters or fewer.';
  }

  if (containsDisallowedControlChars(input.city)) {
    errors.city = 'City contains invalid characters.';
  } else if (!city) {
    if (options.requireAddressFields) {
      errors.city = 'Enter the city.';
    }
  } else if (city.length < 2) {
    errors.city = 'City must be at least 2 characters.';
  } else if (city.length > 120) {
    errors.city = 'City must be 120 characters or fewer.';
  }

  if (containsDisallowedControlChars(input.state)) {
    errors.state = 'State contains invalid characters.';
  } else if (!state) {
    if (options.requireAddressFields) {
      errors.state = 'Enter the state.';
    }
  } else if (state.length < 2) {
    errors.state = 'State must be at least 2 characters.';
  } else if (state.length > 120) {
    errors.state = 'State must be 120 characters or fewer.';
  }

  if (containsDisallowedControlChars(input.postalCode)) {
    errors.postalCode = 'Postal code contains invalid characters.';
  } else if (!postalCode) {
    if (options.requireAddressFields) {
      errors.postalCode =
        options.postalMode === 'indian_pin'
          ? 'Enter the 6-digit PIN code.'
          : 'Enter the postal / PIN code.';
    }
  } else if (options.postalMode === 'indian_pin') {
    const rawTrimmedPostal = (input.postalCode ?? '').trim();
    if (!INDIAN_PIN_CODE_REGEX.test(rawTrimmedPostal)) {
      errors.postalCode =
        'Enter a valid 6-digit Indian PIN code (e.g., 560029).';
    }
  } else if (postalCode.length < 3 || postalCode.length > 20) {
    errors.postalCode = 'Postal code must be between 3 and 20 characters.';
  } else if (!FLEXIBLE_POSTAL_CODE_REGEX.test(postalCode)) {
    errors.postalCode =
      'Postal code may contain only letters, numbers, spaces, and hyphens.';
  }

  const errorMessages = Object.values(errors).filter(
    (value): value is string => typeof value === 'string' && value.length > 0
  );

  return {
    isValid: errorMessages.length === 0,
    values: {
      propertyName,
      addressLine: addressLine.length > 0 ? addressLine : null,
      locality: locality.length > 0 ? locality : null,
      city: city.length > 0 ? city : null,
      state: state.length > 0 ? state : null,
      postalCode: postalCode.length > 0 ? postalCode : null,
    },
    errors,
    summaryError: errorMessages[0],
  };
}

export function validateOwnerOnboardingForm(
  input: OwnerOnboardingFormInput
): OwnerOnboardingValidationResult {
  const errors: OwnerOnboardingFormErrors = {};
  const fullNameResult = validateFullNameField(input.fullName);
  if (fullNameResult.error) {
    errors.fullName = fullNameResult.error;
  }

  const addressResult = validatePropertyAddressFields(
    {
      propertyName: input.propertyName,
      addressLine: input.addressLine,
      locality: input.locality,
      city: input.city,
      state: input.state,
      postalCode: input.postalCode,
    },
    { requireAddressFields: true, postalMode: 'indian_pin' }
  );

  Object.assign(errors, addressResult.errors);

  const errorMessages = Object.values(errors).filter(
    (value): value is string => typeof value === 'string' && value.length > 0
  );

  if (errorMessages.length > 0) {
    return {
      isValid: false,
      payload: null,
      errors,
      summaryError: errorMessages[0],
    };
  }

  return {
    isValid: true,
    payload: {
      fullName: fullNameResult.value,
      propertyName: addressResult.values.propertyName,
      addressLine: addressResult.values.addressLine ?? '',
      locality: addressResult.values.locality,
      city: addressResult.values.city ?? '',
      state: addressResult.values.state ?? '',
      postalCode: (input.postalCode ?? '').trim(),
    },
    errors: {},
  };
}

export function createOnboardingPayloadSignature(
  payload: ValidatedOwnerOnboardingPayload
): string {
  return JSON.stringify([
    payload.fullName,
    payload.propertyName,
    payload.addressLine,
    payload.locality,
    payload.city,
    payload.state,
    payload.postalCode,
  ]);
}

let fallbackCounter = 0;

export function generateOnboardingIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `onboard_${cryptoObj.randomUUID().replace(/-/g, '')}`;
  }

  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `onboard_${hex}`;
  }

  fallbackCounter += 1;
  return `onboard_${Date.now().toString(36)}_${fallbackCounter.toString(36)}`;
}
