import type { MockTenant } from '@/types/home';

export type TenantsSectionTab = 'tenants' | 'next_booking';

export type TenantStatus = 'notice' | 'ready_to_move_out' | 'moved_out';

/**
 * Links an existing active tenant ID to an explicitly approved status from PLAN.md Section 5.
 * Does not duplicate or alter active tenant records in MOCK_TENANTS.
 */
export type ActiveTenantStatusAssignment = {
  tenantId: string;
  status: Extract<TenantStatus, 'notice' | 'ready_to_move_out'>;
};

/**
 * Minimal historical tenant record for the "Tenants Moved Out" section.
 * Uses only existing MockTenant fields plus the approved 'moved_out' status.
 */
export type MovedOutTenantRecord = MockTenant & {
  status: 'moved_out';
};

export type TenancyHistoryEventType =
  | 'move_in'
  | 'room_transfer'
  | 'property_transfer'
  | 'checkout';

/**
 * Structured occupancy history entry linked to a tenant's permanent ID (`tenantId`).
 * Preserves previous property, room, bed, and occupancy dates across transfers and checkout.
 */
export type TenancyHistoryEntry = {
  id: string;
  tenantId: string;
  ownerId?: string;
  propertyId: string;
  roomId: string | null;
  roomNumber: string;
  bedLabel: string;
  eventType: TenancyHistoryEventType;
  startDate: string;
  endDate: string | null;
  previousPropertyId?: string | null;
  previousRoomId?: string | null;
  previousRoomNumber?: string | null;
  previousBedLabel?: string | null;
  createdAt: string;
  updatedAt?: string;
};

export type TenantStatusListItem = {
  id: string;
  propertyId: string;
  propertyName: string;
  name: string;
  roomNumber: string;
  bedLabel: string;
  avatarUri?: string;
  status: Extract<TenantStatus, 'ready_to_move_out' | 'moved_out'>;
};

export type TenantsSummaryData = {
  totalTenantsCount: number;
  noticeCount: number;
  pendingDuesTenantsCount: number;
  pendingDuesAmount: number;
  upcomingCheckInsCount: number;
};

export type TenantStatusSectionsData = {
  movedOut: TenantStatusListItem[];
  readyToMoveOut: TenantStatusListItem[];
};

export type TenantDetailsTab = 'profile' | 'rentbook' | 'documents';

export type TenantRentbookFilter = 'dues' | 'collections' | 'deposit';

export type TenantRentCycleEditStatus = {
  locked: boolean;
  reason?: string;
  unlockDateLabel?: string;
};

export type UpdateTenantProfileInput = {
  name?: string;
  gender?: MockTenant['gender'];
  profession?: string;
  isCustomProfession?: boolean;
  phoneCountryCode?: string;
  phoneNumber?: string;
  email?: string;
  permanentAddress?: string;
  pincode?: string;
  state?: string;
  stateCode?: string;
  avatarUri?: string;
  rentAmount?: number;
  securityDeposit?: number;
  rentalType?: MockTenant['rentalType'];
  joiningDate?: string;
  moveOutDate?: string | null;
  lockInPeriod?: MockTenant['lockInPeriod'];
  noticePeriod?: MockTenant['noticePeriod'];
  agreementPeriod?: MockTenant['agreementPeriod'];
  rentBillingCycleType?: MockTenant['rentBillingCycleType'];
  rentBillingCycleDay?: MockTenant['rentBillingCycleDay'];
};

export type UpdateMockDueInput = {
  category: NonNullable<import('@/types/home').MockFinancialRecord['category']>;
  amount: number;
  dueFrom: string;
  dueTo: string;
  description?: string;
};

export type DepositDueAllocationInput = {
  dueId: string;
  amount: number;
};

export type AdjustDepositForDuesInput = {
  tenantId: string;
  allocations: readonly DepositDueAllocationInput[];
  reason?: string;
  recordedBy?: string;
  date?: string;
};

export type RecordDepositRefundInput = {
  tenantId: string;
  amount: number;
  refundDate: string;
  paymentMode: import('@/types/home').DepositPaymentMode;
  note?: string;
  recordedBy?: string;
};

export type RecordDuePaymentInput = {
  dueId: string;
  amount: number;
  paymentDate: string;
  paymentMode: import('@/types/home').DepositPaymentMode;
  referenceNumber?: string;
  note?: string;
  recordedBy?: string;
};

export type UpdateCollectionInput = {
  amount: number;
  paymentDate: string;
  paymentMode: import('@/types/home').DepositPaymentMode | 'Online';
  referenceNumber?: string;
  note?: string;
};

export type TenantStatusFilter = 'all' | 'active' | 'notice' | 'ready_to_move_out';
export type TenantDueFilter = 'all' | 'has_dues' | 'no_dues';
export type TenantDepositFilter = 'all' | 'has_held' | 'pending_collection' | 'settled_zero';
export type TenantMoveOutFilter = 'all' | 'has_scheduled_date' | 'no_scheduled_date';
export type TenantSortBy =
  | 'name_asc'
  | 'name_desc'
  | 'joining_newest'
  | 'joining_oldest'
  | 'rent_high'
  | 'rent_low'
  | 'dues_high';

export type TenantsFilterState = {
  propertyIds: string[];
  roomNumbers: string[];
  status: TenantStatusFilter;
  dueStatus: TenantDueFilter;
  depositStatus: TenantDepositFilter;
  moveOut: TenantMoveOutFilter;
  genders: import('@/types/home').TenantGender[];
  rentalTypes: import('@/types/home').TenantRentalType[];
  sortBy: TenantSortBy;
};

export type TenantIdProofType =
  | 'aadhaar'
  | 'pan'
  | 'voter_id'
  | 'passport'
  | 'driving_licence'
  | 'other_id';

export type TenantOtherDocumentCategory =
  | 'company_college_id'
  | 'address_proof'
  | 'photo'
  | 'utility_bill'
  | 'income_proof'
  | 'other';

export type TenantDocumentCategory = 'id_proof' | 'rental_agreement' | 'other';

export type TenantDocumentFileType = 'pdf' | 'image';

export type TenantDocumentRecord = {
  id: string;
  ownerId?: string;
  tenantId: string;
  category: TenantDocumentCategory;
  idProofType?: TenantIdProofType;
  otherCategory?: TenantOtherDocumentCategory;
  displayName: string;
  fileName: string;
  uri: string;
  mimeType: string;
  fileType: TenantDocumentFileType;
  sizeBytes: number | null;
  uploadedAt: string;
  updatedAt: string;
};

export type PersistedTenantDocumentsSnapshot = {
  version: number;
  ownerId: string;
  updatedAt: string;
  documents: TenantDocumentRecord[];
};

