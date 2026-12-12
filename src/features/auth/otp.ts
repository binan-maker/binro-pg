export const OTP_CODE_LENGTH = 6;

export type OtpValidationResult =
  | {
      isValid: true;
      token: string;
    }
  | {
      isValid: false;
      error: string;
    };

/**
 * Validates a 6-digit SMS OTP before calling Supabase Auth.
 */
export function validateOtpCode(rawCode: string): OtpValidationResult {
  if (typeof rawCode !== 'string') {
    return {
      isValid: false,
      error: 'Enter the 6-digit verification code.',
    };
  }

  const trimmed = rawCode.trim();
  if (trimmed.length === 0) {
    return {
      isValid: false,
      error: 'Enter the 6-digit verification code.',
    };
  }

  if (!/^\d+$/.test(trimmed)) {
    return {
      isValid: false,
      error: 'Verification code must contain digits only.',
    };
  }

  if (trimmed.length !== OTP_CODE_LENGTH) {
    return {
      isValid: false,
      error: 'Enter the complete 6-digit verification code.',
    };
  }

  return {
    isValid: true,
    token: trimmed,
  };
}

export interface OtpSanitizeResult {
  code: string;
  ignoredInvalidChars: boolean;
}

/**
 * Sanitizes typed or pasted 6-digit OTP input.
 * Supports full SMS message pastes (extracting the 6-digit code) as well as
 * hyphen/space-separated codes while filtering out accidental alphabetic characters.
 */
export function sanitizeOtpInput(rawText: string): OtpSanitizeResult {
  if (typeof rawText !== 'string' || rawText.length === 0) {
    return {
      code: '',
      ignoredInvalidChars: false,
    };
  }

  const trimmed = rawText.trim();
  // Support pasting an SMS snippet containing a 6-digit OTP code.
  if (trimmed.length > OTP_CODE_LENGTH) {
    const sixDigitMatch = trimmed.match(/(?:^|\D)(\d{6})(?:\D|$)/);
    if (sixDigitMatch?.[1]) {
      return {
        code: sixDigitMatch[1],
        ignoredInvalidChars: false,
      };
    }
  }

  const hasLetters = /[a-zA-Z]/.test(trimmed);
  const digits = trimmed.replace(/\D/g, '').slice(0, OTP_CODE_LENGTH);

  return {
    code: digits,
    ignoredInvalidChars: hasLetters,
  };
}

export function otpSlotsFromCode(rawCode: string): string[] {
  const digits = (typeof rawCode === 'string' ? rawCode : '')
    .replace(/\D/g, '')
    .slice(0, OTP_CODE_LENGTH);
  return Array.from({ length: OTP_CODE_LENGTH }, (_, idx) => digits[idx] ?? '');
}

export interface OtpBoxChangeResult {
  slots: string[];
  code: string;
  nextFocusIndex: number | null;
  ignoredInvalidChars: boolean;
}

/**
 * Applies typing or pasting in a specific OTP box (`0..5`), handling:
 * - Clearing the active box (`rawText === ''`)
 * - Full 6-digit code or SMS snippet paste into any box
 * - Fast two-digit typing rollover when OS delivers `prevDigit + newDigit` before focus shifts
 * - Multi-digit partial paste starting at `boxIndex`
 */
export function applyOtpBoxChange(
  currentSlots: readonly string[],
  boxIndex: number,
  rawText: string
): OtpBoxChangeResult {
  const slots = Array.from({ length: OTP_CODE_LENGTH }, (_, idx) => {
    const ch = currentSlots[idx] ?? '';
    return /^\d$/.test(ch) ? ch : '';
  });

  if (boxIndex < 0 || boxIndex >= OTP_CODE_LENGTH) {
    return {
      slots,
      code: slots.join(''),
      nextFocusIndex: null,
      ignoredInvalidChars: false,
    };
  }

  if (rawText === '') {
    slots[boxIndex] = '';
    return {
      slots,
      code: slots.join(''),
      nextFocusIndex: boxIndex,
      ignoredInvalidChars: false,
    };
  }

  // Full SMS message or >=6 character paste/autofill
  const trimmed = rawText.trim();
  if (trimmed.length >= OTP_CODE_LENGTH) {
    const sanitized = sanitizeOtpInput(trimmed);
    if (sanitized.code.length === OTP_CODE_LENGTH) {
      const nextSlots = sanitized.code.split('');
      return {
        slots: nextSlots,
        code: sanitized.code,
        nextFocusIndex: OTP_CODE_LENGTH - 1,
        ignoredInvalidChars: sanitized.ignoredInvalidChars,
      };
    }
  }

  const hasLetters = /[a-zA-Z]/.test(rawText);
  const digitsOnly = rawText.replace(/\D/g, '');

  if (digitsOnly.length === 0) {
    return {
      slots,
      code: slots.join(''),
      nextFocusIndex: boxIndex,
      ignoredInvalidChars: hasLetters || rawText.trim().length > 0,
    };
  }

  // Fast typing rollover: box already held 1 digit and new digit appended/prepended before focus moved
  const currentChar = slots[boxIndex];
  if (
    digitsOnly.length === 2 &&
    currentChar.length === 1 &&
    boxIndex < OTP_CODE_LENGTH - 1
  ) {
    const typedChar =
      digitsOnly[0] === currentChar
        ? digitsOnly[1]
        : digitsOnly[1] === currentChar
          ? digitsOnly[0]
          : digitsOnly[1];
    if (digitsOnly[0] === currentChar || digitsOnly[1] === currentChar) {
      slots[boxIndex] = currentChar;
      slots[boxIndex + 1] = typedChar;
      const targetFocus = Math.min(boxIndex + 2, OTP_CODE_LENGTH - 1);
      return {
        slots,
        code: slots.join(''),
        nextFocusIndex: targetFocus,
        ignoredInvalidChars: hasLetters,
      };
    }
  }

  if (digitsOnly.length === 1) {
    slots[boxIndex] = digitsOnly;
    const nextEmpty = slots.findIndex((ch, idx) => idx > boxIndex && ch === '');
    const nextFocusIndex =
      nextEmpty !== -1
        ? nextEmpty
        : boxIndex < OTP_CODE_LENGTH - 1
          ? boxIndex + 1
          : OTP_CODE_LENGTH - 1;
    return {
      slots,
      code: slots.join(''),
      nextFocusIndex,
      ignoredInvalidChars: hasLetters,
    };
  }

  // Partial multi-digit paste starting at boxIndex
  let cursor = boxIndex;
  for (const ch of digitsOnly) {
    if (cursor >= OTP_CODE_LENGTH) {
      break;
    }
    slots[cursor] = ch;
    cursor += 1;
  }

  return {
    slots,
    code: slots.join(''),
    nextFocusIndex: Math.min(cursor, OTP_CODE_LENGTH - 1),
    ignoredInvalidChars: hasLetters,
  };
}

/**
 * Handles Backspace on an empty OTP box by moving focus back and clearing the previous box.
 */
export function applyOtpBoxBackspace(
  currentSlots: readonly string[],
  boxIndex: number
): OtpBoxChangeResult {
  const slots = Array.from({ length: OTP_CODE_LENGTH }, (_, idx) => {
    const ch = currentSlots[idx] ?? '';
    return /^\d$/.test(ch) ? ch : '';
  });

  if (boxIndex <= 0 || boxIndex >= OTP_CODE_LENGTH) {
    return {
      slots,
      code: slots.join(''),
      nextFocusIndex: 0,
      ignoredInvalidChars: false,
    };
  }

  if (slots[boxIndex] !== '') {
    slots[boxIndex] = '';
    return {
      slots,
      code: slots.join(''),
      nextFocusIndex: boxIndex,
      ignoredInvalidChars: false,
    };
  }

  slots[boxIndex - 1] = '';
  return {
    slots,
    code: slots.join(''),
    nextFocusIndex: boxIndex - 1,
    ignoredInvalidChars: false,
  };
}


