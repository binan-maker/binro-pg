import {
  OTHER_CITY_LABEL,
  SUPPORTED_COUNTRY_CODE,
  SUPPORTED_COUNTRY_NAME,
  findCanonicalCityInState,
  getIndianStateByCode,
} from '@/lib/locations';
import type { MockProperty, PropertyType } from '@/types/home';

export const MAX_PROPERTY_NAME_LENGTH = 100;
export const MAX_OWNER_NAME_LENGTH = 100;
export const MAX_CITY_NAME_LENGTH = 80;
export const MAX_AREA_LENGTH = 100;
export const MAX_FULL_ADDRESS_LENGTH = 300;
export const OWNER_PHONE_DIGIT_LENGTH = 10;
export const PINCODE_DIGIT_LENGTH = 6;

export const PROPERTY_TYPE_OPTIONS: readonly PropertyType[] = ['PG', 'Flat', 'House'] as const;

export const PROPERTY_FORM_FIELD_ORDER = [
  'name',
  'ownerName',
  'ownerPhone',
  'type',
  'country',
  'state',
  'city',
  'area',
  'pincode',
  'fullAddress',
] as const;

export type PropertyFormField = (typeof PROPERTY_FORM_FIELD_ORDER)[number];

export type PropertyFormInput = {
  name: string;
  ownerName?: string | null;
  ownerPhone?: string | null;
  type?: string | null;
  country?: string | null;
  countryCode?: string | null;
  state?: string | null;
  stateCode?: string | null;
  city?: string | null;
  isCustomCity?: boolean;
  area?: string | null;
  pincode: string;
  fullAddress?: string | null;
};

export type PropertyFormFieldErrors = Partial<Record<PropertyFormField, string>>;

export type ValidatedPropertyInput = {
  name: string;
  ownerName?: string;
  ownerPhone?: string;
  type: PropertyType;
  country: typeof SUPPORTED_COUNTRY_NAME;
  countryCode: typeof SUPPORTED_COUNTRY_CODE;
  state: string;
  stateCode: string;
  city: string;
  area?: string;
  pincode: string;
  fullAddress?: string;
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
const HAS_ALPHANUMERIC_REGEX = /[A-Za-z0-9]/;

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

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

function validateCitySelection(
  stateCode: string | null,
  cityRaw: string,
  isCustomCity: boolean
): { error?: string; value?: string } {
  const trimmedCity = normalizeText(cityRaw);

  if (!stateCode) {
    return {
      error: trimmedCity ? 'Select a state first.' : 'Select a city or town.',
    };
  }

  if (isCustomCity) {
    if (!trimmedCity) {
      return { error: 'Enter the city or town name.' };
    }
    if (trimmedCity.toLowerCase() === OTHER_CITY_LABEL.toLowerCase()) {
      return { error: 'Enter your actual city or town name instead of "Other".' };
    }
    if (trimmedCity.length > MAX_CITY_NAME_LENGTH) {
      return { error: `City / Town must be ${MAX_CITY_NAME_LENGTH} characters or fewer.` };
    }
    if (!HAS_ALPHANUMERIC_REGEX.test(trimmedCity)) {
      return { error: 'Enter a valid city or town name.' };
    }
    return { value: trimmedCity };
  }

  if (!trimmedCity) {
    return { error: 'Select a city or town.' };
  }
  if (trimmedCity.toLowerCase() === OTHER_CITY_LABEL.toLowerCase()) {
    return { error: 'Enter the city or town name.' };
  }

  const canonical = findCanonicalCityInState(stateCode, trimmedCity);
  if (!canonical) {
    return {
      error: 'Select a listed city or town for the chosen state, or choose Other.',
    };
  }

  return { value: canonical };
}

export function validatePropertyForm(input: PropertyFormInput): PropertyFormValidationResult {
  const errors: PropertyFormFieldErrors = {};

  const trimmedName = input.name.trim();
  if (!trimmedName) {
    errors.name = 'Enter a property name.';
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
      errors.ownerPhone = 'Enter a valid 10-digit mobile number.';
    } else if (rawOwnerPhone.length !== OWNER_PHONE_DIGIT_LENGTH) {
      errors.ownerPhone = 'Enter a valid 10-digit mobile number.';
    } else if (!INDIAN_MOBILE_START_REGEX.test(rawOwnerPhone)) {
      errors.ownerPhone = 'Enter a valid 10-digit mobile number starting with 6–9.';
    } else {
      normalizedOwnerPhone = rawOwnerPhone;
    }
  }

  const rawType = (input.type ?? '').trim();
  let normalizedType: PropertyType | undefined;
  if (!rawType) {
    errors.type = 'Select a property type.';
  } else if (!isValidPropertyType(rawType)) {
    errors.type = 'Select PG, Flat, or House.';
  } else {
    normalizedType = rawType;
  }

  // Country is always normalized to India (IN) for valid records; reject only explicit empty/null input.
  const hasExplicitEmptyCountry =
    (input.countryCode !== undefined && (input.countryCode === null || input.countryCode.trim() === '')) ||
    (input.country !== undefined && (input.country === null || input.country.trim() === ''));
  if (hasExplicitEmptyCountry) {
    errors.country = 'Country is required.';
  }

  const rawStateCode = (input.stateCode ?? '').trim();
  const matchedState = rawStateCode ? getIndianStateByCode(rawStateCode) : null;
  if (!rawStateCode) {
    errors.state = 'Select a state.';
  } else if (!matchedState) {
    errors.state = 'Select a valid Indian State or Union Territory.';
  }

  const cityCheck = validateCitySelection(
    matchedState?.code ?? null,
    input.city ?? '',
    Boolean(input.isCustomCity)
  );
  if (cityCheck.error) {
    errors.city = cityCheck.error;
  }

  const trimmedArea = (input.area ?? '').trim();
  if (trimmedArea.length > MAX_AREA_LENGTH) {
    errors.area = `Area / Locality must be ${MAX_AREA_LENGTH} characters or fewer.`;
  }

  const rawPincode = input.pincode.trim();
  if (!rawPincode || /[^0-9]/.test(rawPincode) || rawPincode.length !== PINCODE_DIGIT_LENGTH) {
    errors.pincode = 'Enter a valid 6-digit pincode.';
  }

  const trimmedFullAddress = (input.fullAddress ?? '').trim();
  if (trimmedFullAddress.length > MAX_FULL_ADDRESS_LENGTH) {
    errors.fullAddress = `Full Address must be ${MAX_FULL_ADDRESS_LENGTH} characters or fewer.`;
  }

  const firstInvalidField = PROPERTY_FORM_FIELD_ORDER.find((field) => Boolean(errors[field]));
  if (firstInvalidField || !normalizedType || !matchedState || !cityCheck.value) {
    return {
      valid: false,
      errors,
      firstInvalidField: firstInvalidField ?? 'name',
    };
  }

  const value: ValidatedPropertyInput = {
    name: trimmedName,
    type: normalizedType,
    country: SUPPORTED_COUNTRY_NAME,
    countryCode: SUPPORTED_COUNTRY_CODE,
    state: matchedState.name,
    stateCode: matchedState.code,
    city: cityCheck.value,
    pincode: rawPincode,
  };

  if (trimmedOwnerName.length > 0) {
    value.ownerName = trimmedOwnerName;
  }
  if (normalizedOwnerPhone) {
    value.ownerPhone = normalizedOwnerPhone;
  }
  if (trimmedArea.length > 0) {
    value.area = trimmedArea;
  }
  if (trimmedFullAddress.length > 0) {
    value.fullAddress = trimmedFullAddress;
  }

  return {
    valid: true,
    value,
  };
}

/**
 * Checks whether all required fields (Property Name, Property Type, Country,
 * State, City / Town, and Pincode) are currently valid.
 */
export function areRequiredPropertyFieldsValid(
  input: Pick<
    PropertyFormInput,
    'name' | 'type' | 'country' | 'countryCode' | 'stateCode' | 'city' | 'isCustomCity' | 'pincode'
  >
): boolean {
  const trimmedName = input.name.trim();
  if (!trimmedName || trimmedName.length > MAX_PROPERTY_NAME_LENGTH) {
    return false;
  }

  if (!isValidPropertyType((input.type ?? '').trim())) {
    return false;
  }

  const hasExplicitEmptyCountry =
    (input.countryCode !== undefined && (input.countryCode === null || input.countryCode.trim() === '')) ||
    (input.country !== undefined && (input.country === null || input.country.trim() === ''));
  if (hasExplicitEmptyCountry) {
    return false;
  }

  const matchedState = getIndianStateByCode(input.stateCode);
  if (!matchedState) {
    return false;
  }

  const cityCheck = validateCitySelection(
    matchedState.code,
    input.city ?? '',
    Boolean(input.isCustomCity)
  );
  if (cityCheck.error || !cityCheck.value) {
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
 * (type / area, city, state / pincode) and legacy mock properties (type / area, city).
 */
export function formatPropertySubtitle(
  property: Pick<MockProperty, 'type' | 'city' | 'area' | 'state' | 'pincode' | 'ownerName'>
): string {
  const parts: string[] = [];

  if (property.type) {
    parts.push(property.type);
  }

  const locationParts = [
    property.area?.trim(),
    property.city?.trim(),
    property.state?.trim(),
  ].filter((part): part is string => Boolean(part));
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
