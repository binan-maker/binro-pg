export { AgreementProvider, type AgreementProviderProps } from './AgreementContext';
export {
  AgreementFormModal,
  type AgreementFormModalConfig,
  type AgreementFormModalProps,
} from './components/AgreementFormModal';
export {
  AgreementTermModal,
  type AgreementTermModalConfig,
  type AgreementTermModalProps,
} from './components/AgreementTermModal';
export {
  BillingScheduleModal,
  type BillingScheduleModalProps,
} from './components/BillingScheduleModal';
export {
  EndAgreementModal,
  type EndAgreementModalProps,
} from './components/EndAgreementModal';
export {
  StayRentAgreementSection,
  type StayRentAgreementSectionProps,
} from './components/StayRentAgreementSection';
export {
  AgreementContext,
  AgreementProviderBase,
  type AgreementContextValue,
  type AgreementProviderBaseProps,
  useAgreements,
} from './agreement-context-core';
export {
  createAgreementController,
  type AgreementAccessSyncInput,
  type AgreementController,
  type AgreementControllerOptions,
  type AgreementControllerSnapshot,
  type CreateAgreementMutationResult,
  type EndAgreementMutationResult,
  type GeneratePeriodsMutationResult,
} from './agreement-controller';
export { classifyAndMapAgreementError } from './errors';
export {
  assembleAgreementBundles,
  fetchAgreementBundleById,
  fetchPropertyBillingHubData,
  fetchTenantAgreementBundles,
  findAmbiguouslyCreatedAgreement,
  mapBillingPeriodRecord,
  mapRentAgreementRecord,
  mapRentAgreementTermRecord,
  mapSchedulePreviewRow,
  parseTermSlicesJson,
  sortAgreementsDeterministic,
  sortBillingPeriodsChronological,
  sortTermsChronological,
  verifyGeneratedPeriodsMatchPreview,
} from './repository';
export {
  createAgreementDbClientFromSupabase,
  resolveSingletonAgreementClient,
} from './supabase-client-adapter';
export type {
  ActiveStayWithoutAgreementSummary,
  AddAgreementTermInput,
  AgreementActionResult,
  AgreementBundle,
  AgreementClientResolverResult,
  AgreementDbClientLike,
  AgreementMutationOutcome,
  AgreementMutationSnapshot,
  AgreementStayContextDbRow,
  AgreementStayValidationContext,
  AgreementTenantSummaryDbRow,
  CreateAgreementInput,
  DatabaseSchedulePreviewRow,
  EndAgreementInput,
  GenerateBillingPeriodsInput,
  PersistedBillingPeriod,
  PersistedRentAgreement,
  PersistedRentAgreementTerm,
  PropertyAgreementSummary,
  PropertyBillingHubState,
  TenantAgreementsState,
  UpdateDraftAgreementInput,
  UpdateDraftTermInput,
} from './types';
export {
  AGREEMENT_NOTES_MAX_LENGTH,
  AGREEMENT_NUMBER_MAX_LENGTH,
  AGREEMENT_TERM_NOTES_MAX_LENGTH,
  isValidUuid,
  validateActivateDraftPreconditions,
  validateAddAgreementTermInput,
  validateCancelDraftPreconditions,
  validateCreateAgreementInput,
  validateEndAgreementInput,
  validateGenerateBillingPeriodsInput,
  validateUpdateDraftAgreementInput,
  validateUpdateDraftTermInput,
} from './validation';
export {
  resolveActivationBillingGuidance,
  type ActivationBillingGuidance,
  type ActivationBillingGuidanceStatus,
} from './activation-guidance';
export {
  resolveActivationBillingGuidance,
  type ActivationBillingGuidance,
  type ActivationBillingGuidanceStatus,
} from './activation-guidance';
