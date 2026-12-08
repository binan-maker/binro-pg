export {
  StayContext,
  StayProvider,
  useStays,
  type StayProviderProps,
} from './StayContext';
export {
  StayProviderBase,
  type StayContextValue,
  type StayProviderBaseProps,
} from './stay-context-core';
export {
  createStayController,
  type StayAccessSyncInput,
  type StayController,
  type StayControllerOptions,
} from './stay-controller';
export {
  classifyAndMapStayError,
  type ClassifiedStayError,
  type StayOperationKind,
} from './errors';
export {
  getTodayIndianIsoDate,
  getYesterdayIndianIsoDate,
  validateStayIsoDate,
  type StayDateValidationResult,
} from './dates';
export {
  buildAllocatableTenantOptions,
  buildAvailableBedOptions,
  fetchAllocatableTenants,
  fetchStayFinancialPrecheck,
  mapStayRecord,
  resolveStayResultForActiveProperty,
} from './repository';
export {
  createStayDbClientFromSupabase,
  resolveSingletonStayClient,
} from './supabase-client-adapter';
export {
  STAY_NOTES_MAX_LENGTH,
  isValidUuid,
  normalizeRouteUuidParam,
  normalizeStayNotes,
  validateActiveStayNotesInput,
  validateAllocationInput,
  validateCheckoutInput,
  validateTransferInput,
  type StayFormFieldErrorKey,
  type StayNotesNormalizationResult,
  type StayValidationResult,
  type ValidatedAllocationValues,
  type ValidatedCheckoutValues,
  type ValidatedStayNotesValues,
  type ValidatedTransferValues,
} from './validation';
export type {
  AllocatableTenantOption,
  AllocateTenantInput,
  AvailableBedOption,
  InsertStayDbPayload,
  StayActionResult,
  StayActiveTenantDbRow,
  StayClientResolverResult,
  StayDbClientLike,
  StayDbRow,
  StayErrorCategory,
  StayFinancialPrecheck,
  StayFinancialPrecheckAgreement,
  StayFinancialPrecheckDeposit,
  StayMutationOutcome,
  StayPostgrestErrorLike,
  StayQueryListResponse,
  StayQuerySingleResponse,
  StayRecord,
  StayRentAgreementPrecheckDbRow,
  StaySecurityDepositPrecheckDbRow,
  StaySnapshot,
  StayWithContextRecord,
  TransferStayRpcPayload,
  TransferTenantInput,
  UpdateActiveStayNotesInput,
  UpdateStayNotesDbPayload,
  VacateStayDbPayload,
  VacateStayInput,
} from './types';
export { StayDateField, type StayDateFieldProps } from './components/StayDateField';
export {
  StayNotesModal,
  type StayNotesModalProps,
} from './components/StayNotesModal';
export {
  StayCheckoutModal,
  type StayCheckoutModalProps,
} from './components/StayCheckoutModal';
export {
  resolvePostTransferAgreementGuidance,
  type PostTransferAgreementGuidance,
  type PostTransferAgreementGuidanceStatus,
} from './post-transfer-guidance';
export {
  resolvePostTransferAgreementGuidance,
  type PostTransferAgreementGuidance,
  type PostTransferAgreementGuidanceStatus,
} from './post-transfer-guidance';
