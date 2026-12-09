import type { PropertyStatus } from '@/lib/supabase/types';

export type SettingsLoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

export type SettingsErrorCategory =
  | 'auth'
  | 'permission'
  | 'validation'
  | 'blocked_by_records'
  | 'network'
  | 'config'
  | 'not_found'
  | 'unknown';

export interface ClassifiedSettingsError {
  category: SettingsErrorCategory;
  message: string;
  isAmbiguous: boolean;
}

export interface SettingsActionFeedback {
  tone: 'success' | 'info' | 'warning' | 'error';
  message: string;
  isAmbiguous: boolean;
}

export interface UserProfileRecord {
  id: string;
  fullName: string | null;
  phoneE164: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OwnedPropertyRecord {
  id: string;
  ownerUserId: string;
  name: string;
  addressLine: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  countryCode: string;
  timezone: string;
  currencyCode: string;
  status: PropertyStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PropertyFormInput {
  propertyName: string;
  addressLine: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface PropertyFormErrors {
  propertyName?: string;
  addressLine?: string;
  locality?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

export interface ValidatedPropertyDetailsPayload {
  name: string;
  addressLine: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
}

export interface ArchiveEligibilitySnapshot {
  propertyId: string;
  activeStayCount: number;
  activeAgreementCount: number;
  openDepositCount: number;
  canArchive: boolean;
  blockingReasons: string[];
  checkedAt: string;
}

export interface SettingsQueryErrorLike {
  message?: string;
  code?: string;
  status?: number;
  details?: string | null;
  hint?: string | null;
}

export interface SettingsQueryResponse<Row> {
  data: Row[] | null;
  error: SettingsQueryErrorLike | null;
}

export interface ProfileRowRaw {
  id: string;
  full_name: string | null;
  phone_e164: string | null;
  created_at: string;
  updated_at: string;
}

export interface PropertyRowRaw {
  id: string;
  owner_user_id: string | null;
  name: string;
  address_line: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country_code: string;
  timezone: string;
  currency_code: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface IdOnlyRowRaw {
  id: string;
}

export interface PropertyEditableColumnsUpdate {
  name: string;
  address_line: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
}

export interface PropertyStatusColumnsUpdate {
  status: PropertyStatus;
}

export interface PropertyCreateColumnsInsert {
  owner_user_id: string;
  name: string;
  address_line: string | null;
  locality: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country_code: 'IN';
  timezone: 'Asia/Kolkata';
  currency_code: 'INR';
  status: 'active';
}

/**
 * Narrow, strictly typed query client contract covering only the existing
 * RLS-protected operations authorized for Stage 12 Phase 6:
 * - `public.profiles`: SELECT own row, UPDATE (full_name) own row
 * - `public.properties`: SELECT owned rows, INSERT owned row (post-onboarding),
 *   UPDATE editable details or status on owned rows
 * - `public.tenant_stays` / `public.rent_agreements` / `public.security_deposits`:
 *   SELECT id only for pre-archive safety counts (zero mutations or deletes)
 */
export interface SettingsDataAdapter {
  selectOwnProfile(userId: string): Promise<SettingsQueryResponse<ProfileRowRaw>>;
  updateOwnProfileFullName(
    userId: string,
    fullName: string
  ): Promise<SettingsQueryResponse<ProfileRowRaw>>;
  selectOwnedPropertyById(
    ownerUserId: string,
    propertyId: string
  ): Promise<SettingsQueryResponse<PropertyRowRaw>>;
  selectOwnedArchivedProperties(
    ownerUserId: string
  ): Promise<SettingsQueryResponse<PropertyRowRaw>>;
  updateOwnedPropertyDetails(
    ownerUserId: string,
    propertyId: string,
    values: PropertyEditableColumnsUpdate
  ): Promise<SettingsQueryResponse<PropertyRowRaw>>;
  insertOwnedProperty(
    values: PropertyCreateColumnsInsert
  ): Promise<SettingsQueryResponse<PropertyRowRaw>>;
  updateOwnedPropertyStatus(
    ownerUserId: string,
    propertyId: string,
    expectedCurrentStatus: PropertyStatus,
    nextStatus: PropertyStatus
  ): Promise<SettingsQueryResponse<PropertyRowRaw>>;
  selectActiveStayIds(propertyId: string): Promise<SettingsQueryResponse<IdOnlyRowRaw>>;
  selectActiveAgreementIds(
    propertyId: string
  ): Promise<SettingsQueryResponse<IdOnlyRowRaw>>;
  selectOpenDepositIds(
    propertyId: string
  ): Promise<SettingsQueryResponse<IdOnlyRowRaw>>;
}

export type SettingsAdapterResolverResult =
  | {
      ok: true;
      adapter: SettingsDataAdapter;
    }
  | {
      ok: false;
      error?: unknown;
      message: string;
    };

export interface OwnerProfileSnapshot {
  userId: string | null;
  loadStatus: SettingsLoadStatus;
  profile: UserProfileRecord | null;
  loadError: string | null;
  loadErrorCategory: SettingsErrorCategory | null;
  isSaving: boolean;
  feedback: SettingsActionFeedback | null;
  lastLoadedAt: string | null;
}

export type ProfileSaveOutcome =
  | {
      ok: true;
      profile: UserProfileRecord;
      message: string;
    }
  | {
      ok: false;
      error: string;
      category: SettingsErrorCategory;
      isAmbiguous: boolean;
    };

export interface PropertyManagementSnapshot {
  userId: string | null;
  activePropertyId: string | null;
  canManageActiveProperty: boolean;
  canCreateProperty: boolean;
  detailLoadStatus: SettingsLoadStatus;
  currentProperty: OwnedPropertyRecord | null;
  detailError: string | null;
  archivedLoadStatus: SettingsLoadStatus;
  archivedProperties: OwnedPropertyRecord[];
  archivedError: string | null;
  eligibilityStatus: SettingsLoadStatus;
  archiveEligibility: ArchiveEligibilitySnapshot | null;
  eligibilityError: string | null;
  isSavingDetails: boolean;
  isCreatingProperty: boolean;
  mutatingStatusPropertyId: string | null;
  mutatingStatusAction: 'archive' | 'reactivate' | null;
  createdProperty: OwnedPropertyRecord | null;
  feedback: SettingsActionFeedback | null;
}

export type PropertyMutationOutcome =
  | {
      ok: true;
      property: OwnedPropertyRecord;
      changed: boolean;
      message: string;
    }
  | {
      ok: false;
      error: string;
      category: SettingsErrorCategory;
      isAmbiguous: boolean;
      eligibility?: ArchiveEligibilitySnapshot;
    };
