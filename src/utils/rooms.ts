import type { MockProperty, MockRoom } from '@/types/home';
import type {
  RoomListItem,
  RoomOccupancyStatus,
  RoomTab,
  RoomsSummaryData,
} from '@/types/property';
import { filterByProperty } from '@/utils/finance';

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
 * Builds the room list filtered by selected property and internal Room tab
 * (All Rooms, Vacant, Occupied) without duplicating records.
 * Both partially occupied and full rooms appear under the Occupied tab.
 */
export function buildFilteredRooms(
  rooms: readonly MockRoom[],
  properties: readonly MockProperty[],
  selectedPropertyId: string,
  activeTab: RoomTab
): RoomListItem[] {
  const propertyMap = new Map(properties.map((property) => [property.id, property.name]));
  const scopedRooms = getDeduplicatedScopedRooms(rooms, selectedPropertyId);

  const items: RoomListItem[] = [];
  for (const room of scopedRooms) {
    const status = getRoomOccupancyStatus(room);

    if (activeTab === 'vacant' && status !== 'vacant') continue;
    if (activeTab === 'occupied' && room.occupiedBeds <= 0) continue;

    items.push({
      id: room.id,
      propertyId: room.propertyId,
      propertyName: propertyMap.get(room.propertyId) ?? 'Property',
      roomNumber: room.roomNumber,
      floor: room.floor,
      totalBeds: room.totalBeds,
      occupiedBeds: room.occupiedBeds,
      status,
    });
  }

  return items.sort((a, b) =>
    a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true })
  );
}
