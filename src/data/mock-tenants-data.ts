import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
} from '@/types/tenants';

/**
 * PHASE 4 MOCK DATA ONLY
 * ----------------------
 * Minimal isolated records used strictly to demonstrate the approved Tenants Page sections
 * (Notice, Tenants Moved Out, Tenants Ready to Move Out) without modifying Home or Finance
 * mock datasets or totals.
 * Replace with real Supabase queries in the backend integration phase.
 */

export const MOCK_ACTIVE_TENANT_STATUSES: readonly ActiveTenantStatusAssignment[] = [
  // Notice (references existing MOCK_TENANTS so Total Tenants is never double-counted)
  { tenantId: 'mock-ten-4', status: 'notice' }, // Priya (Sample) — Demo Residency A
  { tenantId: 'mock-ten-8', status: 'notice' }, // Sneha (Sample) — Demo Hostel B

  // Ready to Move Out (Demo Residency A has 1; Demo Hostel B intentionally has 0 to test empty state)
  { tenantId: 'mock-ten-5', status: 'ready_to_move_out' }, // Arjun (Sample) — Demo Residency A
];

/**
 * Historical moved-out records kept separate from active MOCK_TENANTS so Home's
 * Quick Summary tenant count and Finance's pending dues stay unchanged.
 */
export const MOCK_MOVED_OUT_TENANTS: readonly MovedOutTenantRecord[] = [
  {
    id: 'mock-ten-moved-1',
    propertyId: 'mock-prop-1',
    name: 'Rohan (Sample)',
    roomNumber: '202',
    bedLabel: 'Bed A',
    status: 'moved_out',
  },
  {
    id: 'mock-ten-moved-2',
    propertyId: 'mock-prop-2',
    name: 'Neha (Sample)',
    roomNumber: '303',
    bedLabel: 'Bed B',
    status: 'moved_out',
  },
];
