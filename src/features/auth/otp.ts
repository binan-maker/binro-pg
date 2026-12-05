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
