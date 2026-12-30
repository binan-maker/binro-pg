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

export type TenantStatusListItem = {
  id: string;
  propertyId: string;
  propertyName: string;
  name: string;
  roomNumber: string;
  bedLabel: string;
  status: Extract<TenantStatus, 'ready_to_move_out' | 'moved_out'>;
};

export type TenantsSummaryData = {
  totalTenantsCount: number;
  noticeCount: number;
  pendingDuesTenantsCount: number;
  pendingDuesAmount: number;
};

export type TenantStatusSectionsData = {
  movedOut: TenantStatusListItem[];
  readyToMoveOut: TenantStatusListItem[];
};

export type TenantDetailsTab = 'profile' | 'rentbook' | 'documents';

export type TenantRentbookFilter = 'dues' | 'collections' | 'deposit' | 'refunds';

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

