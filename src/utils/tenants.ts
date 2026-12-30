import type { HomeDataset } from '@/types/home';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
  TenantStatusListItem,
  TenantStatusSectionsData,
  TenantsSummaryData,
} from '@/types/tenants';
import { buildPendingDueTenants, filterByProperty } from '@/utils/finance';

/**
 * Computes the three approved Tenants Page summary cards from existing active tenants,
 * status assignments, and financial records without double-counting records.
 */
export function computeTenantsSummary(
  dataset: HomeDataset,
  statusAssignments: readonly ActiveTenantStatusAssignment[],
  selectedPropertyId: string
): TenantsSummaryData {
  const scopedTenants = filterByProperty(dataset.tenants, selectedPropertyId);
  const scopedTenantIds = new Set(scopedTenants.map((tenant) => tenant.id));

  const noticeTenantIds = new Set<string>();
  for (const assignment of statusAssignments) {
    if (assignment.status === 'notice' && scopedTenantIds.has(assignment.tenantId)) {
      noticeTenantIds.add(assignment.tenantId);
    }
  }

  const pendingDueTenants = buildPendingDueTenants(dataset, selectedPropertyId);
  const pendingDuesAmount = pendingDueTenants.reduce(
    (sum, item) => sum + item.totalAmount,
    0
  );

  return {
    totalTenantsCount: scopedTenants.length,
    noticeCount: noticeTenantIds.size,
    pendingDuesTenantsCount: pendingDueTenants.length,
    pendingDuesAmount,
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

