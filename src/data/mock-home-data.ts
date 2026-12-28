import type {
  HomeDataset,
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockStaffMember,
  MockTenant,
} from '@/types/home';

/**
 * PHASE 2 MOCK DATA ONLY
 * ----------------------
 * Isolated sample records used strictly for UI development and layout testing.
 * Do NOT treat these values as real properties, tenants, staff, or financials.
 * Replace with real Supabase queries in the backend integration phase.
 */

export const BINRO_SUPPORT_CONFIG: { whatsappNumber: string | null } = {
  whatsappNumber: null,
};

export const MOCK_PROPERTIES: readonly MockProperty[] = [
  {
    id: 'mock-prop-1',
    name: 'Demo Residency A',
    type: 'PG',
    city: 'Bengaluru',
    area: 'Sample Layout',
  },
  {
    id: 'mock-prop-2',
    name: 'Demo Hostel B',
    type: 'Hostel',
    city: 'Pune',
    area: 'Sample Colony',
  },
];

export const MOCK_ROOMS: readonly MockRoom[] = [
  { id: 'mock-room-101', propertyId: 'mock-prop-1', roomNumber: '101', floor: '1st Floor', totalBeds: 2, occupiedBeds: 2 },
  { id: 'mock-room-102', propertyId: 'mock-prop-1', roomNumber: '102', floor: '1st Floor', totalBeds: 3, occupiedBeds: 2 },
  { id: 'mock-room-201', propertyId: 'mock-prop-1', roomNumber: '201', floor: '2nd Floor', totalBeds: 3, occupiedBeds: 1 },
  { id: 'mock-room-202', propertyId: 'mock-prop-1', roomNumber: '202', floor: '2nd Floor', totalBeds: 2, occupiedBeds: 0 },
  { id: 'mock-room-301', propertyId: 'mock-prop-2', roomNumber: '301', floor: '3rd Floor', totalBeds: 3, occupiedBeds: 2 },
  { id: 'mock-room-302', propertyId: 'mock-prop-2', roomNumber: '302', floor: '3rd Floor', totalBeds: 3, occupiedBeds: 1 },
  { id: 'mock-room-303', propertyId: 'mock-prop-2', roomNumber: '303', floor: '3rd Floor', totalBeds: 2, occupiedBeds: 0 },
];

export const MOCK_TENANTS: readonly MockTenant[] = [
  { id: 'mock-ten-1', propertyId: 'mock-prop-1', name: 'Raghav (Sample)', roomNumber: '101', bedLabel: 'Bed A' },
  { id: 'mock-ten-2', propertyId: 'mock-prop-1', name: 'Ananya (Sample)', roomNumber: '101', bedLabel: 'Bed B' },
  { id: 'mock-ten-3', propertyId: 'mock-prop-1', name: 'Vikram (Sample)', roomNumber: '102', bedLabel: 'Bed A' },
  { id: 'mock-ten-4', propertyId: 'mock-prop-1', name: 'Priya (Sample)', roomNumber: '102', bedLabel: 'Bed B' },
  { id: 'mock-ten-5', propertyId: 'mock-prop-1', name: 'Arjun (Sample)', roomNumber: '201', bedLabel: 'Bed A' },
  { id: 'mock-ten-6', propertyId: 'mock-prop-2', name: 'Meera (Sample)', roomNumber: '301', bedLabel: 'Bed A' },
  { id: 'mock-ten-7', propertyId: 'mock-prop-2', name: 'Karan (Sample)', roomNumber: '301', bedLabel: 'Bed B' },
  { id: 'mock-ten-8', propertyId: 'mock-prop-2', name: 'Sneha (Sample)', roomNumber: '302', bedLabel: 'Bed A' },
];

export const MOCK_STAFF: readonly MockStaffMember[] = [
  { id: 'mock-staff-1', propertyId: 'mock-prop-1', name: 'Staff Member A (Sample)', role: 'Warden' },
  { id: 'mock-staff-2', propertyId: 'mock-prop-1', name: 'Staff Member B (Sample)', role: 'Housekeeping' },
  { id: 'mock-staff-3', propertyId: 'mock-prop-2', name: 'Staff Member C (Sample)', role: 'Caretaker' },
];

export const MOCK_FINANCIAL_RECORDS: readonly MockFinancialRecord[] = [
  // Property 1 — Due
  {
    id: 'mock-fin-1',
    propertyId: 'mock-prop-1',
    type: 'due',
    period: 'this_month',
    amount: 8500,
    description: 'Sample current-month rent due',
    tenantId: 'mock-ten-1',
    category: 'Rent',
    dueFrom: '2026-12-01',
    dueTo: '2026-12-31',
  },
  {
    id: 'mock-fin-2',
    propertyId: 'mock-prop-1',
    type: 'due',
    period: 'this_month',
    amount: 1200,
    description: 'Sample water charge due',
    tenantId: 'mock-ten-2',
    category: 'Water',
    dueFrom: '2026-12-01',
    dueTo: '2026-12-31',
  },
  {
    id: 'mock-fin-3',
    propertyId: 'mock-prop-1',
    type: 'due',
    period: 'previous_month',
    amount: 4500,
    description: 'Sample previous-month balance',
    tenantId: 'mock-ten-3',
    category: 'Rent',
    dueFrom: '2026-11-01',
    dueTo: '2026-11-30',
  },
  // Property 1 — Collection
  { id: 'mock-fin-4', propertyId: 'mock-prop-1', type: 'collection', period: 'today', amount: 9000, description: 'Sample payment collected today' },
  { id: 'mock-fin-5', propertyId: 'mock-prop-1', type: 'collection', period: 'this_month', amount: 36000, description: 'Sample payments this month' },
  { id: 'mock-fin-6', propertyId: 'mock-prop-1', type: 'collection', period: 'previous_month', amount: 42000, description: 'Sample payments previous month' },
  { id: 'mock-fin-7', propertyId: 'mock-prop-1', type: 'collection', period: 'earlier', amount: 84000, description: 'Sample earlier collections' },
  // Property 1 — Expenses
  { id: 'mock-fin-8', propertyId: 'mock-prop-1', type: 'expense', period: 'this_month', amount: 11500, description: 'Sample utilities & upkeep' },
  { id: 'mock-fin-9', propertyId: 'mock-prop-1', type: 'expense', period: 'previous_month', amount: 13200, description: 'Sample previous-month expenses' },
  { id: 'mock-fin-10', propertyId: 'mock-prop-1', type: 'expense', period: 'earlier', amount: 24800, description: 'Sample earlier expenses' },

  // Property 2 — Due
  {
    id: 'mock-fin-11',
    propertyId: 'mock-prop-2',
    type: 'due',
    period: 'this_month',
    amount: 6500,
    description: 'Sample current-month rent due',
    tenantId: 'mock-ten-6',
    category: 'Rent',
    dueFrom: '2026-12-01',
    dueTo: '2026-12-31',
  },
  {
    id: 'mock-fin-12',
    propertyId: 'mock-prop-2',
    type: 'due',
    period: 'previous_month',
    amount: 2500,
    description: 'Sample previous-month balance',
    tenantId: 'mock-ten-7',
    category: 'Maintenance',
    dueFrom: '2026-11-01',
    dueTo: '2026-11-30',
  },
  // Property 2 — Collection
  { id: 'mock-fin-13', propertyId: 'mock-prop-2', type: 'collection', period: 'today', amount: 6500, description: 'Sample payment collected today' },
  { id: 'mock-fin-14', propertyId: 'mock-prop-2', type: 'collection', period: 'this_month', amount: 19500, description: 'Sample payments this month' },
  { id: 'mock-fin-15', propertyId: 'mock-prop-2', type: 'collection', period: 'previous_month', amount: 24000, description: 'Sample payments previous month' },
  { id: 'mock-fin-16', propertyId: 'mock-prop-2', type: 'collection', period: 'earlier', amount: 46000, description: 'Sample earlier collections' },
  // Property 2 — Expenses
  { id: 'mock-fin-17', propertyId: 'mock-prop-2', type: 'expense', period: 'this_month', amount: 7400, description: 'Sample utilities & maintenance' },
  { id: 'mock-fin-18', propertyId: 'mock-prop-2', type: 'expense', period: 'previous_month', amount: 8100, description: 'Sample previous-month expenses' },
  { id: 'mock-fin-19', propertyId: 'mock-prop-2', type: 'expense', period: 'earlier', amount: 15200, description: 'Sample earlier expenses' },
];

export const MOCK_HOME_DATASET: HomeDataset = {
  properties: MOCK_PROPERTIES,
  rooms: MOCK_ROOMS,
  tenants: MOCK_TENANTS,
  staff: MOCK_STAFF,
  financialRecords: MOCK_FINANCIAL_RECORDS,
};
