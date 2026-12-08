export { resolveSingletonSettingsAdapter } from './client';
export { classifyAndMapSettingsError } from './errors';
export {
  createOwnerProfileController,
  type OwnerProfileController,
  type OwnerProfileControllerOptions,
} from './profile-controller';
export {
  createPropertyManagementController,
  type PropertyManagementContextInput,
  type PropertyManagementController,
  type PropertyManagementControllerOptions,
} from './property-controller';
export {
  OWNED_PROPERTY_SELECT_COLUMNS,
  PROFILE_SELECT_COLUMNS,
  buildArchiveBlockingReasons,
  checkPropertyArchiveEligibility,
  createAdditionalOwnedProperty,
  fetchOwnProfile,
  fetchOwnedArchivedProperties,
  fetchOwnedPropertyDetails,
  parseOwnedPropertyRow,
  parseProfileRow,
  transitionOwnedPropertyStatus,
  updateOwnProfileFullName,
  updateOwnedPropertyDetails,
} from './repository';
export type {
  ArchiveEligibilitySnapshot,
  ClassifiedSettingsError,
  IdOnlyRowRaw,
  OwnedPropertyRecord,
  OwnerProfileSnapshot,
  ProfileRowRaw,
  ProfileSaveOutcome,
  PropertyCreateColumnsInsert,
  PropertyEditableColumnsUpdate,
  PropertyFormErrors,
  PropertyFormInput,
  PropertyManagementSnapshot,
  PropertyMutationOutcome,
  PropertyRowRaw,
  PropertyStatusColumnsUpdate,
  SettingsActionFeedback,
  SettingsAdapterResolverResult,
  SettingsDataAdapter,
  SettingsErrorCategory,
  SettingsLoadStatus,
  SettingsQueryErrorLike,
  SettingsQueryResponse,
  UserProfileRecord,
  ValidatedPropertyDetailsPayload,
} from './types';
export {
  formatPropertyAddressSummary,
  propertyRecordToFormInput,
  validateAdditionalPropertyForm,
  validateOwnerProfileFullName,
  validatePropertyEditForm,
  type ProfileNameValidationResult,
  type PropertyFormValidationResult,
} from './validation';
