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

function normalizeText(value: string | undefined | null): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

export function validateOwnerOnboardingForm(
  input: OwnerOnboardingFormInput
): OwnerOnboardingValidationResult {
  const errors: OwnerOnboardingFormErrors = {};

  const fullName = normalizeText(input.fullName);
  const propertyName = normalizeText(input.propertyName);
  const addressLine = normalizeText(input.addressLine);
  const locality = normalizeText(input.locality);
  const city = normalizeText(input.city);
  const state = normalizeText(input.state);
  const postalCode = (input.postalCode ?? '').trim();

  if (!fullName) {
    errors.fullName = 'Enter your full name.';
  } else if (fullName.length < 2) {
    errors.fullName = 'Full name must be at least 2 characters.';
  } else if (fullName.length > 120) {
    errors.fullName = 'Full name must be 120 characters or fewer.';
  }

  if (!propertyName) {
    errors.propertyName = 'Enter your PG or hostel name.';
  } else if (propertyName.length < 2) {
    errors.propertyName = 'PG or hostel name must be at least 2 characters.';
  } else if (propertyName.length > 120) {
    errors.propertyName = 'PG or hostel name must be 120 characters or fewer.';
  }

  if (!addressLine) {
    errors.addressLine = 'Enter the street or building address.';
  } else if (addressLine.length < 3) {
    errors.addressLine = 'Address must be at least 3 characters.';
  } else if (addressLine.length > 240) {
    errors.addressLine = 'Address must be 240 characters or fewer.';
  }

  if (locality.length > 120) {
    errors.locality = 'Area / locality must be 120 characters or fewer.';
  }

  if (!city) {
    errors.city = 'Enter the city.';
  } else if (city.length < 2) {
    errors.city = 'City must be at least 2 characters.';
  } else if (city.length > 120) {
    errors.city = 'City must be 120 characters or fewer.';
  }

  if (!state) {
    errors.state = 'Enter the state.';
  } else if (state.length < 2) {
    errors.state = 'State must be at least 2 characters.';
  } else if (state.length > 120) {
    errors.state = 'State must be 120 characters or fewer.';
  }

  if (!postalCode) {
    errors.postalCode = 'Enter the 6-digit PIN code.';
  } else if (!INDIAN_PIN_CODE_REGEX.test(postalCode)) {
    errors.postalCode = 'Enter a valid 6-digit Indian PIN code (e.g., 560029).';
  }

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
      fullName,
      propertyName,
      addressLine,
      locality: locality.length > 0 ? locality : null,
      city,
      state,
      postalCode,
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
