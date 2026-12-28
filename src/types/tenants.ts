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
