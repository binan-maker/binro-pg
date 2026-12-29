import type { MockProperty, PropertyType } from '@/types/home';

export const MAX_PROPERTY_NAME_LENGTH = 100;
export const MAX_OWNER_NAME_LENGTH = 100;
export const OWNER_PHONE_DIGIT_LENGTH = 10;
export const PINCODE_DIGIT_LENGTH = 6;

export const PROPERTY_TYPE_OPTIONS: readonly PropertyType[] = ['PG', 'Flat', 'House'] as const;

export const PROPERTY_FORM_FIELD_ORDER = [
  'name',
  'ownerName',
  'ownerPhone',
  'type',
  'pincode',
] as const;

export type PropertyFormField = (typeof PROPERTY_FORM_FIELD_ORDER)[number];

export type PropertyFormInput = {
  name: string;
  ownerName?: string | null;
  ownerPhone?: string | null;
  type?: string | null;
  pincode: string;
};

export type PropertyFormFieldErrors = Partial<Record<PropertyFormField, string>>;

export type ValidatedPropertyInput = {
  name: string;
  ownerName?: string;
  ownerPhone?: string;
  type?: PropertyType;
  pincode: string;
};

export type PropertyFormValidationResult =
  | {
      valid: true;
      value: ValidatedPropertyInput;
    }
  | {
      valid: false;
      errors: PropertyFormFieldErrors;
      firstInvalidField: PropertyFormField;
    };

export type FilteredDigitsResult = {
  digits: string;
  rejectedNonDigit: boolean;
  exceededMaxLength: boolean;
};

const INDIAN_MOBILE_START_REGEX = /^[6-9]/;

export function filterDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

function filterBoundedDigits(raw: string, maxLength: number): FilteredDigitsResult {
  const rejectedNonDigit = /[^0-9]/.test(raw);
  const allDigits = filterDigits(raw);
  const exceededMaxLength = allDigits.length > maxLength;
  const digits = allDigits.slice(0, maxLength);

  return {
    digits,
    rejectedNonDigit,
    exceededMaxLength,
  };
}

export function filterOwnerPhoneInput(raw: string): FilteredDigitsResult {
  return filterBoundedDigits(raw, OWNER_PHONE_DIGIT_LENGTH);
}

export function filterPincodeInput(raw: string): FilteredDigitsResult {
  return filterBoundedDigits(raw, PINCODE_DIGIT_LENGTH);
}

export function isValidPropertyType(value: unknown): value is PropertyType {
  return value === 'PG' || value === 'Flat' || value === 'House';
}

export function validatePropertyForm(input: PropertyFormInput): PropertyFormValidationResult {
  const errors: PropertyFormFieldErrors = {};

  const trimmedName = input.name.trim();
  if (!trimmedName) {
    errors.name = 'Property name is required.';
  } else if (trimmedName.length > MAX_PROPERTY_NAME_LENGTH) {
    errors.name = `Property name must be ${MAX_PROPERTY_NAME_LENGTH} characters or fewer.`;
  }

  const trimmedOwnerName = (input.ownerName ?? '').trim();
  if (trimmedOwnerName.length > MAX_OWNER_NAME_LENGTH) {
    errors.ownerName = `Owner name must be ${MAX_OWNER_NAME_LENGTH} characters or fewer.`;
  }

  const rawOwnerPhone = (input.ownerPhone ?? '').trim();
  let normalizedOwnerPhone: string | undefined;
  if (rawOwnerPhone.length > 0) {
    if (/[^0-9]/.test(rawOwnerPhone)) {
      errors.ownerPhone = 'Owner phone number must contain digits only.';
    } else if (rawOwnerPhone.length !== OWNER_PHONE_DIGIT_LENGTH) {
      errors.ownerPhone = 'Owner phone number must be exactly 10 digits.';
    } else if (!INDIAN_MOBILE_START_REGEX.test(rawOwnerPhone)) {
      errors.ownerPhone = 'Indian mobile number must start with 6, 7, 8, or 9.';
    } else {
      normalizedOwnerPhone = rawOwnerPhone;
    }
  }

  const rawType = (input.type ?? '').trim();
  let normalizedType: PropertyType | undefined;
  if (rawType.length > 0) {
    if (!isValidPropertyType(rawType)) {
      errors.type = 'Property type must be PG, Flat, or House.';
    } else {
      normalizedType = rawType;
    }
  }

  const rawPincode = input.pincode.trim();
  if (!rawPincode) {
    errors.pincode = 'Pincode is required.';
  } else if (/[^0-9]/.test(rawPincode)) {
    errors.pincode = 'Pincode must contain digits only.';
  } else if (rawPincode.length !== PINCODE_DIGIT_LENGTH) {
    errors.pincode = 'Pincode must be exactly 6 digits.';
  }

  const firstInvalidField = PROPERTY_FORM_FIELD_ORDER.find((field) => Boolean(errors[field]));
  if (firstInvalidField) {
    return {
      valid: false,
      errors,
      firstInvalidField,
    };
  }

  const value: ValidatedPropertyInput = {
    name: trimmedName,
    pincode: rawPincode,
  };

  if (trimmedOwnerName.length > 0) {
    value.ownerName = trimmedOwnerName;
  }
  if (normalizedOwnerPhone) {
    value.ownerPhone = normalizedOwnerPhone;
  }
  if (normalizedType) {
    value.type = normalizedType;
  }

  return {
    valid: true,
    value,
  };
}

/**
 * Checks whether the required fields (Property Name and Pincode) are currently valid.
 */
export function areRequiredPropertyFieldsValid(
  input: Pick<PropertyFormInput, 'name' | 'pincode'>
): boolean {
  const trimmedName = input.name.trim();
  if (!trimmedName || trimmedName.length > MAX_PROPERTY_NAME_LENGTH) {
    return false;
  }
  const rawPincode = input.pincode.trim();
  return /^[0-9]{6}$/.test(rawPincode);
}

/**
 * Returns true when all required fields are valid and any provided optional fields are valid.
 */
export function isPropertyFormSubmittable(input: PropertyFormInput): boolean {
  return validatePropertyForm(input).valid;
}

/**
 * Formats a concise property subtitle for both newly created properties
 * (type / owner / pincode) and legacy mock properties (type / area / city).
 */
export function formatPropertySubtitle(
  property: Pick<MockProperty, 'type' | 'city' | 'area' | 'pincode' | 'ownerName'>
): string {
  const parts: string[] = [];

  if (property.type) {
    parts.push(property.type);
  }

  const locationParts = [property.area?.trim(), property.city?.trim()].filter(
    (part): part is string => Boolean(part)
  );
  if (locationParts.length > 0) {
    parts.push(locationParts.join(', '));
  }

  const trimmedPincode = property.pincode?.trim();
  if (trimmedPincode) {
    parts.push(trimmedPincode);
  }

  if (locationParts.length === 0 && !trimmedPincode && property.ownerName?.trim()) {
    parts.push(property.ownerName.trim());
  }

  return parts.length > 0 ? parts.join(' · ') : 'Property';
}
