import { countUpcomingCheckIns } from '@/lib/bookings';
import type { BookingRecord } from '@/types/bookings';
import type { HomeDataset, MockFinancialRecord, MockTenant } from '@/types/home';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
  TenantStatusListItem,
  TenantStatusSectionsData,
  TenantsFilterState,
  TenantsSummaryData,
} from '@/types/tenants';
import { buildPendingDueTenants, filterByProperty, getTodayDateString } from '@/utils/finance';
import { computeTenantDepositBook } from '@/utils/tenant-details';

/**
 * Computes the four approved Tenants Page summary cards from real active tenants,
 * status assignments, financial records, and accepted upcoming bookings without double-counting.
 * `bookings` and `todayISO` remain optional for backward compatibility with existing callers.
 */
export function computeTenantsSummary(
  dataset: HomeDataset,
  statusAssignments: readonly ActiveTenantStatusAssignment[],
  selectedPropertyId: string,
  bookings?: readonly BookingRecord[],
  todayISO: string = getTodayDateString()
): TenantsSummaryData {
  const scopedTenants = filterByProperty(dataset.tenants, selectedPropertyId);
  const scopedTenantIds = new Set(scopedTenants.map((tenant) => tenant.id));

  const noticeTenantIds = new Set<string>();
  for (const assignment of statusAssignments) {
    if (
      (assignment.status === 'notice' || assignment.status === 'ready_to_move_out') &&
      scopedTenantIds.has(assignment.tenantId)
    ) {
      noticeTenantIds.add(assignment.tenantId);
    }
  }

  const pendingDueTenants = buildPendingDueTenants(dataset, selectedPropertyId);
  const pendingDuesAmount = pendingDueTenants.reduce(
    (sum, item) => sum + item.totalAmount,
    0
  );

  const upcomingCheckInsCount = countUpcomingCheckIns(
    bookings,
    selectedPropertyId,
    todayISO
  );

  return {
    totalTenantsCount: scopedTenants.length,
    noticeCount: noticeTenantIds.size,
    pendingDuesTenantsCount: pendingDueTenants.length,
    pendingDuesAmount,
    upcomingCheckInsCount,
  };
}

/**
 * Builds the "Tenants Moved Out" and "Tenants Ready to Move Out" lists scoped
 * to the currently selected property (or aggregated across All Properties).
 */
export function buildTenantStatusSections(
  dataset: HomeDataset,
  statusAssignments: readonly ActiveTenantStatusAssignment[],
  movedOutRecords: readonly MovedOutTenantRecord[],
  selectedPropertyId: string
): TenantStatusSectionsData {
  const propertyMap = new Map(dataset.properties.map((property) => [property.id, property.name]));
  const scopedActiveTenants = filterByProperty(dataset.tenants, selectedPropertyId);
  const activeTenantMap = new Map(scopedActiveTenants.map((tenant) => [tenant.id, tenant]));

  const readySeen = new Set<string>();
  const readyToMoveOut: TenantStatusListItem[] = [];

  for (const assignment of statusAssignments) {
    if (assignment.status !== 'ready_to_move_out') continue;
    if (readySeen.has(assignment.tenantId)) continue;

    const tenant = activeTenantMap.get(assignment.tenantId);
    if (!tenant) continue;

    readySeen.add(tenant.id);
    readyToMoveOut.push({
      id: tenant.id,
      propertyId: tenant.propertyId,
      propertyName: propertyMap.get(tenant.propertyId) ?? 'Property',
      name: tenant.name,
      roomNumber: tenant.roomNumber,
      bedLabel: tenant.bedLabel,
      avatarUri: tenant.avatarUri,
      status: 'ready_to_move_out',
    });
  }

  const scopedMovedOut = filterByProperty(movedOutRecords, selectedPropertyId);
  const movedOutSeen = new Set<string>();
  const movedOut: TenantStatusListItem[] = [];

  for (const record of scopedMovedOut) {
    if (movedOutSeen.has(record.id)) continue;
    movedOutSeen.add(record.id);
    movedOut.push({
      id: record.id,
      propertyId: record.propertyId,
      propertyName: propertyMap.get(record.propertyId) ?? 'Property',
      name: record.name,
      roomNumber: record.roomNumber,
      bedLabel: record.bedLabel,
      avatarUri: record.avatarUri,
      status: 'moved_out',
    });
  }

  return { movedOut, readyToMoveOut };
}

function normalizeSearchText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Case-insensitive partial matcher against a tenant's name, room number,
 * and normalized "Room <number>" label. Empty/whitespace queries match all items.
 */
export function matchesTenantSearch(
  candidate: { name: string; roomNumber: string },
  query: string
): boolean {
  const normalized = normalizeSearchText(query);
  if (!normalized) {
    return true;
  }

  const name = normalizeSearchText(candidate.name);
  const roomNumber = normalizeSearchText(candidate.roomNumber);
  const roomLabel = `room ${roomNumber}`;

  return (
    name.includes(normalized) ||
    roomNumber.includes(normalized) ||
    roomLabel.includes(normalized)
  );
}

/**
 * Filters an already property-scoped list of tenant items by name or room search query.
 */
export function filterTenantsBySearch<T extends { name: string; roomNumber: string }>(
  items: readonly T[],
  query: string
): T[] {
  if (!normalizeSearchText(query)) {
    return [...items];
  }
  return items.filter((item) => matchesTenantSearch(item, query));
}

export function createDefaultTenantFilters(): TenantsFilterState {
  return {
    propertyIds: [],
    roomNumbers: [],
    status: 'all',
    dueStatus: 'all',
    depositStatus: 'all',
    moveOut: 'all',
    genders: [],
    rentalTypes: [],
    sortBy: 'name_asc',
  };
}

export function countActiveTenantFilters(filters: TenantsFilterState): number {
  let count = 0;
  if (filters.propertyIds.length > 0) count += 1;
  if (filters.roomNumbers.length > 0) count += 1;
  if (filters.status !== 'all') count += 1;
  if (filters.dueStatus !== 'all') count += 1;
  if (filters.depositStatus !== 'all') count += 1;
  if (filters.moveOut !== 'all') count += 1;
  if (filters.genders.length > 0) count += 1;
  if (filters.rentalTypes.length > 0) count += 1;
  if (filters.sortBy !== 'name_asc') count += 1;
  return count;
}

export function filterAndSortTenants<T extends { tenant: MockTenant; pendingDueAmount: number }>(params: {
  items: readonly T[];
  statusAssignments: readonly ActiveTenantStatusAssignment[];
  financialRecords: readonly MockFinancialRecord[];
  searchQuery: string;
  filters: TenantsFilterState;
}): T[] {
  const { items, statusAssignments, financialRecords, searchQuery, filters } = params;
  const statusMap = new Map(statusAssignments.map((s) => [s.tenantId, s]));
  const propertySet = new Set(filters.propertyIds);
  const roomSet = new Set(filters.roomNumbers.map((r) => r.trim().toLowerCase()));
  const genderSet = new Set(filters.genders);
  const rentalSet = new Set(filters.rentalTypes);

  const filtered = items.filter((item) => {
    const { tenant, pendingDueAmount } = item;

    if (!matchesTenantSearch(tenant, searchQuery)) return false;
    if (propertySet.size > 0 && !propertySet.has(tenant.propertyId)) return false;
    if (roomSet.size > 0 && !roomSet.has(tenant.roomNumber.trim().toLowerCase())) return false;

    const assigned = statusMap.get(tenant.id);
    if (filters.status !== 'all') {
      if (filters.status === 'active') {
        if (assigned?.status === 'notice' || assigned?.status === 'ready_to_move_out') {
          return false;
        }
      } else if (assigned?.status !== filters.status) {
        return false;
      }
    }

    if (filters.dueStatus === 'has_dues' && pendingDueAmount <= 0) return false;
    if (filters.dueStatus === 'no_dues' && pendingDueAmount > 0) return false;

    if (filters.depositStatus !== 'all') {
      const depositBook = computeTenantDepositBook(tenant, financialRecords);
      if (filters.depositStatus === 'has_held' && depositBook.remainingHeld <= 0) return false;
      if (
        filters.depositStatus === 'pending_collection' &&
        depositBook.stillDue <= 0
      ) {
        return false;
      }
      if (
        filters.depositStatus === 'settled_zero' &&
        (depositBook.remainingHeld > 0 || depositBook.stillDue > 0)
      ) {
        return false;
      }
    }

    if (filters.moveOut !== 'all') {
      const scheduledMoveOut = Boolean(tenant.moveOutDate);
      if (filters.moveOut === 'has_scheduled_date' && !scheduledMoveOut) return false;
      if (filters.moveOut === 'no_scheduled_date' && scheduledMoveOut) return false;
    }

    if (genderSet.size > 0 && (!tenant.gender || !genderSet.has(tenant.gender))) {
      return false;
    }

    if (rentalSet.size > 0 && (!tenant.rentalType || !rentalSet.has(tenant.rentalType))) {
      return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    switch (filters.sortBy) {
      case 'name_desc':
        return b.tenant.name.localeCompare(a.tenant.name);
      case 'joining_newest':
        return (b.tenant.joiningDate ?? '').localeCompare(a.tenant.joiningDate ?? '');
      case 'joining_oldest':
        return (a.tenant.joiningDate ?? '').localeCompare(b.tenant.joiningDate ?? '');
      case 'rent_high':
        return (b.tenant.rentAmount ?? 0) - (a.tenant.rentAmount ?? 0);
      case 'rent_low':
        return (a.tenant.rentAmount ?? 0) - (b.tenant.rentAmount ?? 0);
      case 'dues_high':
        return b.pendingDueAmount - a.pendingDueAmount;
      case 'name_asc':
      default:
        return a.tenant.name.localeCompare(b.tenant.name);
    }
  });

  return filtered;
}
