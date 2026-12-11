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

