import { getVacantBeds } from '@/lib/room-form';
import {
  formatTenantPhone,
  resolveActiveTenantsForRoomId,
} from '@/lib/tenant-form';
import type { MockFinancialRecord, MockProperty, MockRoom, MockTenant } from '@/types/home';
import type {
  RoomListItem,
  RoomOccupancyStatus,
  RoomTab,
  RoomsSummaryData,
} from '@/types/property';
import type { ActiveTenantStatusAssignment, MovedOutTenantRecord } from '@/types/tenants';
import { filterByProperty } from '@/utils/finance';

export { getVacantBeds };

/**
 * Classifies a room strictly from its recorded occupiedBeds and totalBeds values.
 * - vacant: no current occupants (occupiedBeds <= 0)
 * - full: occupancy has reached recorded capacity (totalBeds > 0 && occupiedBeds >= totalBeds)
 * - occupied: partially occupied (0 < occupiedBeds < totalBeds)
 */
export function getRoomOccupancyStatus(room: Pick<MockRoom, 'totalBeds' | 'occupiedBeds'>): RoomOccupancyStatus {
  if (room.occupiedBeds <= 0) {
    return 'vacant';
  }
  if (room.totalBeds > 0 && room.occupiedBeds >= room.totalBeds) {
    return 'full';
  }
  return 'occupied';
}

function getDeduplicatedScopedRooms(
  rooms: readonly MockRoom[],
  selectedPropertyId: string
): MockRoom[] {
  const scoped = filterByProperty(rooms, selectedPropertyId);
  const seen = new Set<string>();
  const unique: MockRoom[] = [];

  for (const room of scoped) {
    if (seen.has(room.id)) continue;
    seen.add(room.id);
    unique.push(room);
  }

  return unique;
}

/**
 * Computes Total Rooms, Vacant Rooms, and Full Rooms without double-counting room IDs.
 * Note: Occupied-but-not-full rooms are counted in Total Rooms only (not Vacant or Full).
 */
export function computeRoomsSummary(
  rooms: readonly MockRoom[],
  selectedPropertyId: string
): RoomsSummaryData {
  const scopedRooms = getDeduplicatedScopedRooms(rooms, selectedPropertyId);

  let vacantRoomsCount = 0;
  let fullRoomsCount = 0;

  for (const room of scopedRooms) {
    const status = getRoomOccupancyStatus(room);
    if (status === 'vacant') {
      vacantRoomsCount += 1;
    } else if (status === 'full') {
      fullRoomsCount += 1;
    }
  }

  return {
    totalRoomsCount: scopedRooms.length,
    vacantRoomsCount,
    fullRoomsCount,
  };
}

/**
 * Builds the room list filtered by selected property, internal Room tab
 * (All Rooms, Vacant, Occupied), and optional room name/number search query
 * without duplicating records.
 * Both partially occupied and full rooms appear under the Occupied tab.
 */
export function buildFilteredRooms(
  rooms: readonly MockRoom[],
  properties: readonly MockProperty[],
  selectedPropertyId: string,
  activeTab: RoomTab,
  searchQuery?: string
): RoomListItem[] {
  const propertyMap = new Map(properties.map((property) => [property.id, property.name]));
  const scopedRooms = getDeduplicatedScopedRooms(rooms, selectedPropertyId);
  const normalizedQuery = (searchQuery ?? '').trim().toLowerCase();

  const items: RoomListItem[] = [];
  for (const room of scopedRooms) {
    const status = getRoomOccupancyStatus(room);

    if (activeTab === 'vacant' && status !== 'vacant') continue;
    if (activeTab === 'occupied' && room.occupiedBeds <= 0) continue;
    if (normalizedQuery && !room.roomNumber.trim().toLowerCase().includes(normalizedQuery)) {
      continue;
    }

    items.push({
      id: room.id,
      propertyId: room.propertyId,
      propertyName: propertyMap.get(room.propertyId) ?? 'Property',
      roomNumber: room.roomNumber,
      floor: room.floor,
      totalBeds: room.totalBeds,
      occupiedBeds: room.occupiedBeds,
      status,
      rentPerBed: room.rentPerBed,
      hasIndividualMeter: room.hasIndividualMeter,
      isAC: room.isAC,
      amenities: room.amenities,
      photos: room.photos,
      createdAt: room.createdAt,
    });
  }

  return items.sort((a, b) =>
    a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
  );
}

/**
 * Finds active tenants assigned to a specific room using permanent `roomId`
 * as the primary relationship, falling back to unambiguous `(propertyId, roomNumber)`
 * only for legacy mock tenants that do not have a `roomId`.
 * Excludes any tenant IDs recorded in movedOutTenants or excludedTenantIds.
 */
export function getActiveTenantsForRoom(
  room: Pick<MockRoom, 'propertyId' | 'roomNumber'> & Partial<Pick<MockRoom, 'id'>>,
  tenants: readonly MockTenant[],
  movedOutTenants: readonly MovedOutTenantRecord[] = [],
  excludedTenantIds?: ReadonlySet<string>,
  allRooms?: readonly MockRoom[]
): MockTenant[] {
  if (room.id) {
    return resolveActiveTenantsForRoomId(
      { id: room.id, propertyId: room.propertyId, roomNumber: room.roomNumber },
      allRooms ?? [],
      tenants,
      movedOutTenants,
      excludedTenantIds
    );
  }

  const targetRoom = room.roomNumber.trim().toLowerCase();
  if (!room.propertyId || !targetRoom) {
    return [];
  }
  const movedOutIds = new Set(movedOutTenants.map((tenant) => tenant.id));
  return tenants.filter((tenant) => {
    if (excludedTenantIds?.has(tenant.id)) return false;
    if (movedOutIds.has(tenant.id)) return false;
    return (
      tenant.propertyId === room.propertyId &&
      tenant.roomNumber.trim().toLowerCase() === targetRoom
    );
  });
}

export type RoomTenantDetailItem = MockTenant & {
  statusLabel: 'Active' | 'Under Notice' | 'Ready to Move Out';
  isUnderNotice: boolean;
  pendingDueAmount: number;
  phone?: string;
  avatarUri?: string;
};

export function computeRoomDetailsSnapshot(params: {
  room: MockRoom;
  allRooms?: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  financialRecords: readonly MockFinancialRecord[];
  excludedTenantIds?: ReadonlySet<string>;
}): {
  status: RoomOccupancyStatus;
  occupiedBeds: number;
  vacantBeds: number;
  assignedTenants: RoomTenantDetailItem[];
  rentDueTenantsCount: number;
  underNoticeCount: number;
} {
  const {
    room,
    allRooms,
    tenants,
    movedOutTenants,
    activeTenantStatuses,
    financialRecords,
    excludedTenantIds,
  } = params;

  const activeTenants = getActiveTenantsForRoom(
    room,
    tenants,
    movedOutTenants,
    excludedTenantIds,
    allRooms
  );
  const occupiedBeds = Math.max(0, activeTenants.length);
  const derivedRoom = { ...room, occupiedBeds };
  const status = getRoomOccupancyStatus(derivedRoom);
  const vacantBeds = getVacantBeds(derivedRoom);

  const statusMap = new Map(activeTenantStatuses.map((item) => [item.tenantId, item.status]));
  const duePaiseByTenant = new Map<string, number>();

  for (const record of financialRecords) {
    if (record.type !== 'due' || !record.tenantId || record.propertyId !== room.propertyId) {
      continue;
    }
    const amountPaise =
      typeof record.amountPaise === 'number' &&
      Number.isFinite(record.amountPaise) &&
      Number.isSafeInteger(record.amountPaise)
        ? Math.max(0, record.amountPaise)
        : Math.max(0, Math.round(record.amount * 100));
    if (amountPaise <= 0) continue;
    duePaiseByTenant.set(
      record.tenantId,
      (duePaiseByTenant.get(record.tenantId) ?? 0) + amountPaise
    );
  }

  const assignedTenants: RoomTenantDetailItem[] = activeTenants.map((tenant) => {
    const assignment = statusMap.get(tenant.id);
    const isUnderNotice = assignment === 'notice';
    const statusLabel =
      assignment === 'notice'
        ? 'Under Notice'
        : assignment === 'ready_to_move_out'
          ? 'Ready to Move Out'
          : 'Active';
    const pendingDueAmount = Math.round(duePaiseByTenant.get(tenant.id) ?? 0) / 100;

    const displayPhone =
      tenant.phone ||
      (tenant.phoneNumber
        ? formatTenantPhone(tenant.phoneCountryCode ?? '+91', tenant.phoneNumber)
        : undefined);

    return {
      ...tenant,
      statusLabel,
      isUnderNotice,
      pendingDueAmount,
      phone: displayPhone,
      avatarUri: tenant.avatarUri,
    };
  });

  return {
    status,
    occupiedBeds,
    vacantBeds,
    assignedTenants,
    rentDueTenantsCount: assignedTenants.filter((item) => item.pendingDueAmount > 0).length,
    underNoticeCount: assignedTenants.filter((item) => item.isUnderNotice).length,
  };
}
