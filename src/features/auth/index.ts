export {
  AuthContext,
  AuthProvider,
  useAuth,
  type AuthProviderProps,
} from './AuthContext';
export {
  AuthProviderBase,
  type AuthProviderBaseProps,
} from './auth-context-core';
export {
  createAuthController,
  type AuthController,
  type AuthControllerOptions,
} from './auth-controller';
export {
  OTP_RESEND_COOLDOWN_MS,
  OTP_RESEND_COOLDOWN_SECONDS,
  createCooldownDeadline,
  getRemainingCooldownSeconds,
  isCooldownActive,
} from './cooldown';
export { mapAuthErrorToUserMessage, type AuthErrorContext } from './errors';
export {
  OTP_CODE_LENGTH,
  sanitizeOtpInput,
  validateOtpCode,
  type OtpSanitizeResult,
  type OtpValidationResult,
} from './otp';
export {
  formatIndianPhoneDisplay,
  formatLocalPhoneDigits,
  maskIndianPhoneNumber,
  normalizeIndianPhoneNumber,
  sanitizeIndianPhoneInput,
  type IndianPhoneTypingResult,
  type IndianPhoneValidationErrorCode,
  type IndianPhoneValidationResult,
} from './phone';
export type {
  AuthActionResult,
  AuthClientResolverResult,
  AuthContextValue,
  AuthResultErrorLike,
  AuthStateSnapshot,
  AuthSubscriptionLike,
  SupabaseAuthClientLike,
} from './types';
export { useOtpCooldown } from './use-otp-cooldown';
