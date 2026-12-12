export {
  fetchAuthenticatedAccountStateRpc,
  mapAuthAccountRpcError,
  parseAuthenticatedAccountStatePayload,
  parseRegisterVerifiedOwnerPayload,
  registerVerifiedOwnerRpc,
  type AuthAccountClientResolverResult,
  type AuthAccountRpcClientLike,
  type AuthAccountRpcErrorLike,
  type AuthAccountRpcResultLike,
  type AuthenticatedAccountStateData,
  type RegisterVerifiedOwnerOutcome,
} from './account';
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
  getOtpDeliveryPresentation,
  resolveOtpDeliveryChannel,
  type OtpDeliveryChannel,
  type OtpDeliveryPresentation,
} from './channel';
export {
  AUTH_CONSENT_CATEGORY,
  AUTH_PRIVACY_VERSION,
  AUTH_TERMS_VERSION,
  LEGAL_DOCUMENT_CONTENT,
  createConsentCoordinator,
  isMissingConsentRpcError,
  mapConsentRpcErrorToUserMessage,
  type ConsentClientResolverResult,
  type ConsentCoordinator,
  type ConsentCoordinatorOptions,
  type ConsentRpcClientLike,
  type ConsentRpcErrorLike,
  type ConsentStorageMode,
  type LegalDocumentContent,
  type LegalDocumentSection,
  type LegalDocumentType,
  type LinkVerifiedConsentOutcome,
  type LinkedConsentRecord,
  type PendingConsentEvidence,
  type RecordPreAuthConsentInput,
  type RecordPreAuthConsentOutcome,
} from './consent';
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
  applyOtpBoxBackspace,
  applyOtpBoxChange,
  otpSlotsFromCode,
  sanitizeOtpInput,
  validateOtpCode,
  type OtpBoxChangeResult,
  type OtpSanitizeResult,
  type OtpValidationResult,
} from './otp';
export {
  DEFAULT_PHONE_COUNTRY,
  SUPPORTED_PHONE_COUNTRIES,
  formatIndianPhoneDisplay,
  formatLocalPhoneDigits,
  getPhoneCountryConfig,
  maskIndianPhoneNumber,
  normalizeIndianPhoneNumber,
  sanitizeIndianPhoneInput,
  type IndianPhoneTypingResult,
  type IndianPhoneValidationErrorCode,
  type IndianPhoneValidationResult,
  type PhoneCountryConfig,
} from './phone';
export type {
  AuthActionResult,
  AuthClientResolverResult,
  AuthContextValue,
  AuthFlowDraft,
  AuthFlowOrigin,
  AuthResultErrorLike,
  AuthStateSnapshot,
  AuthSubscriptionLike,
  FetchAccountStateActionResult,
  RegisterOwnerActionResult,
  SupabaseAuthClientLike,
} from './types';
export { useOtpCooldown } from './use-otp-cooldown';
