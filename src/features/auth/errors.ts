import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

export type AuthErrorContext =
  | 'init'
  | 'send_otp'
  | 'verify_otp'
  | 'resend_otp'
  | 'sign_out';

interface AuthErrorLike {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  message?: unknown;
}

function asAuthErrorLike(error: unknown): AuthErrorLike {
  if (typeof error === 'object' && error !== null) {
    return error as AuthErrorLike;
  }
  return { message: typeof error === 'string' ? error : '' };
}

/**
 * Maps Supabase Auth and storage exceptions into calm, safe user-facing messages
 * without exposing provider internals, URLs, credentials, OTPs, or session tokens.
 */
export function mapAuthErrorToUserMessage(
  error: unknown,
  context: AuthErrorContext
): string {
  if (error instanceof SupabaseConfigurationError) {
    return 'Authentication is not configured in this environment yet.';
  }

  if (error instanceof SecureSessionStorageError) {
    if (error.code === 'STORAGE_UNAVAILABLE') {
      return 'Secure device storage is unavailable. Unable to store your sign-in session safely.';
    }
    return 'Unable to access secure session storage on this device. Please sign in again.';
  }

  const candidate = asAuthErrorLike(error);
  const code =
    typeof candidate.code === 'string' ? candidate.code.toLowerCase() : '';
  const name =
    typeof candidate.name === 'string' ? candidate.name.toLowerCase() : '';
  const message =
    typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  const status = typeof candidate.status === 'number' ? candidate.status : null;

  if (
    status === 429 ||
    code.includes('rate_limit') ||
    message.includes('rate limit') ||
    message.includes('too many requests') ||
    message.includes('for security purposes, you can only request this after')
  ) {
    return 'Too many OTP requests. Please wait a minute before trying again.';
  }

  if (
    name.includes('retryablefetcherror') ||
    message.includes('network request failed') ||
    message.includes('failed to fetch') ||
    message.includes('network error') ||
    message.includes('timed out') ||
    message.includes('timeout')
  ) {
    return 'Unable to reach the authentication service. Check your internet connection and try again.';
  }

  if (context === 'verify_otp') {
    if (code === 'otp_expired' || message.includes('expired')) {
      return 'This verification code has expired. Request a new OTP and try again.';
    }

    if (
      code === 'otp_disabled' ||
      code === 'invalid_credentials' ||
      code === 'validation_failed' ||
      status === 400 ||
      status === 401 ||
      status === 403 ||
      message.includes('token') ||
      message.includes('invalid')
    ) {
      return 'The verification code is incorrect. Check the 6-digit SMS code and try again.';
    }

    return 'Unable to verify the code right now. Please try again.';
  }

  if (context === 'send_otp' || context === 'resend_otp') {
    if (
      code === 'phone_provider_disabled' ||
      code === 'sms_send_failed' ||
      message.includes('sms') ||
      message.includes('provider')
    ) {
      return 'SMS verification is temporarily unavailable. Please try again later.';
    }

    if (
      code === 'validation_failed' ||
      message.includes('invalid phone') ||
      message.includes('unable to validate')
    ) {
      return 'Enter a valid 10-digit Indian mobile number.';
    }

    return 'Unable to send the verification code right now. Please try again.';
  }

  if (context === 'sign_out') {
    return 'Unable to sign out right now. Please try again.';
  }

  if (
    message.includes('not configured') ||
    message.includes('missing') ||
    message.includes('expo_public_supabase')
  ) {
    return 'Authentication is not configured in this environment yet.';
  }

  return 'Unable to restore your sign-in session. Please sign in again.';
}
