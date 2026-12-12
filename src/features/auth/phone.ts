export interface PhoneCountryConfig {
  iso2: 'IN';
  name: string;
  dialCode: '+91';
  flagEmoji: string;
  localDigitCount: 10;
  placeholder: string;
  isEnabled: boolean;
}

export const DEFAULT_PHONE_COUNTRY: PhoneCountryConfig = {
  iso2: 'IN',
  name: 'India',
  dialCode: '+91',
  flagEmoji: '🇮🇳',
  localDigitCount: 10,
  placeholder: '98765 43210',
  isEnabled: true,
};

/**
 * Extensible country registry for future international phone support.
 * V1 UI supports India (+91) exclusively without displaying a country picker.
 */
export const SUPPORTED_PHONE_COUNTRIES: readonly PhoneCountryConfig[] = [
  DEFAULT_PHONE_COUNTRY,
];

export function getPhoneCountryConfig(iso2?: string | null): PhoneCountryConfig {
  if (!iso2) {
    return DEFAULT_PHONE_COUNTRY;
  }
  const normalized = iso2.trim().toUpperCase();
  const match = SUPPORTED_PHONE_COUNTRIES.find(
    (entry) => entry.isEnabled && entry.iso2 === normalized
  );
  return match ?? DEFAULT_PHONE_COUNTRY;
}

export type IndianPhoneValidationErrorCode =
  | 'EMPTY_PHONE'
  | 'INVALID_CHARACTERS'
  | 'INVALID_COUNTRY_CODE'
  | 'TOO_FEW_DIGITS'
  | 'TOO_MANY_DIGITS'
  | 'INVALID_MOBILE_PREFIX';

export type IndianPhoneValidationResult =
  | {
      isValid: true;
      e164: string;
      localNumber: string;
      masked: string;
    }
  | {
      isValid: false;
      code: IndianPhoneValidationErrorCode;
      error: string;
    };

const VALID_ALLOWED_CHARS_PATTERN = /^[0-9+\s-]+$/;
const VALID_INDIAN_MOBILE_PREFIX_PATTERN = /^[6-9]\d{9}$/;

/**
 * Masks an E.164 Indian mobile number for OTP verification display
 * without revealing the full number on screen.
 */
export function maskIndianPhoneNumber(e164Phone: string): string {
  const digits = e164Phone.replace(/\D/g, '');
  const local = digits.length >= 10 ? digits.slice(-10) : digits;
  if (local.length < 4) {
    return '+91 ••••••••••';
  }
  return `+91 ••••••${local.slice(-4)}`;
}

/**
 * Formats an E.164 Indian mobile number cleanly for authenticated UI display.
 */
export function formatIndianPhoneDisplay(phone: string | null | undefined): string {
  if (!phone) {
    return 'Phone verified';
  }
  const normalized = normalizeIndianPhoneNumber(phone);
  if (!normalized.isValid) {
    return phone;
  }
  return `+91 ${normalized.localNumber.slice(0, 5)} ${normalized.localNumber.slice(5)}`;
}

/**
 * Validates and normalizes an Indian mobile number into strict E.164 format (+91XXXXXXXXXX).
 * Allows harmless spaces and hyphens, accepts 10-digit local numbers or +91-prefixed numbers,
 * and rejects invalid characters, invalid country prefixes, non-Indian mobile starts, and wrong lengths
 * without ever truncating input.
 */
export function normalizeIndianPhoneNumber(
  rawInput: string
): IndianPhoneValidationResult {
  if (typeof rawInput !== 'string') {
    return {
      isValid: false,
      code: 'EMPTY_PHONE',
      error: 'Enter your 10-digit mobile number.',
    };
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return {
      isValid: false,
      code: 'EMPTY_PHONE',
      error: 'Enter your 10-digit mobile number.',
    };
  }

  if (!VALID_ALLOWED_CHARS_PATTERN.test(trimmed)) {
    return {
      isValid: false,
      code: 'INVALID_CHARACTERS',
      error: 'Mobile number can contain only digits, spaces, hyphens, or +91.',
    };
  }

  const compact = trimmed.replace(/[\s-]+/g, '');
  if (compact.length === 0 || compact === '+') {
    return {
      isValid: false,
      code: 'EMPTY_PHONE',
      error: 'Enter your 10-digit mobile number.',
    };
  }

  const plusIndex = compact.indexOf('+');
  if (plusIndex > 0 || (plusIndex === 0 && compact.indexOf('+', 1) !== -1)) {
    return {
      isValid: false,
      code: 'INVALID_CHARACTERS',
      error: 'Enter a valid 10-digit Indian mobile number or +91XXXXXXXXXX.',
    };
  }

  let localNumber: string;
  if (compact.startsWith('+')) {
    if (!compact.startsWith('+91')) {
      return {
        isValid: false,
        code: 'INVALID_COUNTRY_CODE',
        error: 'Only Indian mobile numbers (+91) are supported.',
      };
    }
    localNumber = compact.slice(3);
  } else {
    localNumber = compact;
  }

  if (localNumber.length === 0) {
    return {
      isValid: false,
      code: 'TOO_FEW_DIGITS',
      error: 'Enter all 10 digits of your mobile number.',
    };
  }

  if (!/^\d+$/.test(localNumber)) {
    return {
      isValid: false,
      code: 'INVALID_CHARACTERS',
      error: 'Mobile number must contain digits only.',
    };
  }

  if (localNumber.length < 10) {
    return {
      isValid: false,
      code: 'TOO_FEW_DIGITS',
      error: 'Enter a valid 10-digit Indian mobile number.',
    };
  }

  if (localNumber.length > 10) {
    return {
      isValid: false,
      code: 'TOO_MANY_DIGITS',
      error: 'Mobile number cannot exceed 10 digits after +91.',
    };
  }

  if (!VALID_INDIAN_MOBILE_PREFIX_PATTERN.test(localNumber)) {
    return {
      isValid: false,
      code: 'INVALID_MOBILE_PREFIX',
      error: 'Indian mobile numbers must start with 6, 7, 8, or 9.',
    };
  }

  const e164 = `+91${localNumber}`;
  return {
    isValid: true,
    e164,
    localNumber,
    masked: maskIndianPhoneNumber(e164),
  };
}

export interface IndianPhoneTypingResult {
  digits: string;
  displayValue: string;
  ignoredInvalidChars: boolean;
  notice: string | null;
}

/**
 * Formats up to 10 local Indian mobile digits cleanly as `XXXXX XXXXX` for field display
 * without adding trailing whitespace at length 5 so Android backspace never sticks.
 */
export function formatLocalPhoneDigits(rawDigits: string): string {
  const digits = rawDigits.replace(/\D/g, '').slice(0, 10);
  if (digits.length <= 5) {
    return digits;
  }
  return `${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/**
 * Sanitizes live typing and pasted phone numbers for the Indian (+91) mobile field.
 * Strips `+91`, `0091`, `91` (12-digit paste), and leading `0` (11-digit paste) cleanly,
 * rejects alphabetic input without letting letters enter the field, and flags unsupported
 * non-Indian country prefixes immediately.
 */
export function sanitizeIndianPhoneInput(rawText: string): IndianPhoneTypingResult {
  if (typeof rawText !== 'string' || rawText.length === 0) {
    return {
      digits: '',
      displayValue: '',
      ignoredInvalidChars: false,
      notice: null,
    };
  }

  const trimmed = rawText.trim();
  const hasLetters = /[a-zA-Z]/.test(trimmed);

  // Detect explicit non-Indian country code paste such as +44... or +1...
  if (
    trimmed.startsWith('+') &&
    trimmed.length >= 2 &&
    !trimmed.startsWith('+91') &&
    trimmed !== '+9'
  ) {
    const cleaned = trimmed.replace(/\D/g, '').slice(0, 10);
    return {
      digits: cleaned,
      displayValue: formatLocalPhoneDigits(cleaned),
      ignoredInvalidChars: true,
      notice: 'Only Indian mobile numbers (+91) are supported.',
    };
  }

  let working = trimmed;
  if (working.startsWith('+91')) {
    working = working.slice(3);
  } else if (working.startsWith('0091')) {
    working = working.slice(4);
  }

  let digits = working.replace(/\D/g, '');

  // Handle pasted 12-digit `91XXXXXXXXXX` or 11-digit `0XXXXXXXXXX` Indian mobile formats.
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  const hadOverflow = digits.length > 10;
  digits = digits.slice(0, 10);

  let notice: string | null = null;
  if (hasLetters) {
    notice = 'Enter digits only for your 10-digit mobile number.';
  } else if (hadOverflow) {
    notice = 'Mobile number is limited to 10 digits after +91.';
  }

  return {
    digits,
    displayValue: formatLocalPhoneDigits(digits),
    ignoredInvalidChars: hasLetters || hadOverflow,
    notice,
  };
}

