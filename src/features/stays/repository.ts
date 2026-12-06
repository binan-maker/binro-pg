import {
  buildActiveStayByBedMap,
  sortBedsDeterministically,
  sortBuildingsDeterministically,
  sortFloorsDeterministically,
  sortRoomsDeterministically,
} from '@/features/structure/occupancy';
import type {
  ActiveStayOccupancyRecord,
  BedRecord,
  BuildingRecord,
  FloorRecord,
  OccupancyAvailabilityStatus,
  RoomRecord,
} from '@/features/structure/types';

import type {
  AllocatableTenantOption,
  AvailableBedOption,
  StayActiveTenantDbRow,
  StayDbClientLike,
  StayDbRow,
  StayFinancialPrecheck,
  StayFinancialPrecheckAgreement,
  StayRecord,
} from './types';

export function mapStayRecord(row: StayDbRow): StayRecord {
  return {
    id: row.id,
    propertyId: row.property_id,
    tenantId: row.tenant_id,
    bedId: row.bed_id,
    previousStayId: row.previous_stay_id,
    checkInDate: row.check_in_date,
    checkOutDate: row.check_out_date,
    status:
      row.status === 'vacated' || row.status === 'transferred'
        ? row.status
        : 'active',
    notes: row.notes,
    createdBy: row.created_by,
    closedBy: row.closed_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Computes strictly vacant, effectively active beds in the active property.
 * Returns an empty list whenever occupancyStatus !== 'ready' so unverified beds
 * are never presented as available.
 */
export function buildAvailableBedOptions(params: {
  propertyId: string;
  buildings: readonly BuildingRecord[];
  floors: readonly FloorRecord[];
  rooms: readonly RoomRecord[];
  beds: readonly BedRecord[];
  activeStays: readonly ActiveStayOccupancyRecord[];
  occupancyStatus: OccupancyAvailabilityStatus;
  excludeBedId?: string | null;
}): AvailableBedOption[] {
  if (params.occupancyStatus !== 'ready') {
    return [];
  }

  const activeStayByBed = buildActiveStayByBedMap(
    params.activeStays,
    params.occupancyStatus
  );

  const sortedBuildings = sortBuildingsDeterministically(
    params.buildings.filter(
      (b) => b.propertyId === params.propertyId && b.isActive
    )
  );
  const floorsByBuilding = new Map<string, FloorRecord[]>();
  for (const floor of sortFloorsDeterministically(
    params.floors.filter(
      (f) => f.propertyId === params.propertyId && f.isActive
    )
  )) {
    const bucket = floorsByBuilding.get(floor.buildingId) ?? [];
    bucket.push(floor);
    floorsByBuilding.set(floor.buildingId, bucket);
  }

  const roomsByFloor = new Map<string, RoomRecord[]>();
  for (const room of sortRoomsDeterministically(
    params.rooms.filter(
      (r) => r.propertyId === params.propertyId && r.isActive
    )
  )) {
    const bucket = roomsByFloor.get(room.floorId) ?? [];
    bucket.push(room);
    roomsByFloor.set(room.floorId, bucket);
  }

  const bedsByRoom = new Map<string, BedRecord[]>();
  for (const bed of sortBedsDeterministically(
    params.beds.filter((b) => b.propertyId === params.propertyId && b.isActive)
  )) {
    const bucket = bedsByRoom.get(bed.roomId) ?? [];
    bucket.push(bed);
    bedsByRoom.set(bed.roomId, bucket);
  }

  const options: AvailableBedOption[] = [];
  for (const building of sortedBuildings) {
    const floors = floorsByBuilding.get(building.id) ?? [];
    for (const floor of floors) {
      const rooms = roomsByFloor.get(floor.id) ?? [];
      for (const room of rooms) {
        const beds = bedsByRoom.get(room.id) ?? [];
        for (const bed of beds) {
          if (params.excludeBedId && bed.id === params.excludeBedId) {
            continue;
          }
          if (activeStayByBed.has(bed.id)) {
            continue;
          }
          options.push({
            bedId: bed.id,
            bedLabel: bed.bedLabel,
            roomId: room.id,
            roomLabel: room.roomLabel,
            floorId: floor.id,
            floorLabel: floor.floorLabel,
            buildingId: building.id,
            buildingName: building.name,
            locationLabel: `${building.name} · ${floor.floorLabel} · Room ${room.roomLabel} · ${bed.bedLabel}`,
          });
        }
      }
    }
  }

  return options;
}

export function buildAllocatableTenantOptions(params: {
  propertyId: string;
  activeTenants: readonly StayActiveTenantDbRow[];
  activeStays: readonly StayDbRow[];
}): AllocatableTenantOption[] {
  const occupiedTenantIds = new Set(
    params.activeStays
      .filter((s) => s.property_id === params.propertyId && s.status === 'active')
      .map((s) => s.tenant_id)
  );

  return params.activeTenants
    .filter(
      (t) =>
        t.property_id === params.propertyId &&
        t.status === 'active' &&
        !occupiedTenantIds.has(t.id)
    )
    .map((t) => ({
      id: t.id,
      propertyId: t.property_id,
      fullName: t.full_name,
      phoneE164: t.phone_e164,
      status: 'active' as const,
    }))
    .sort((a, b) => {
      const cmp = a.fullName.localeCompare(b.fullName, 'en-IN', {
        sensitivity: 'base',
      });
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });
}

export async function fetchAllocatableTenants(
  client: StayDbClientLike,
  propertyId: string
): Promise<AllocatableTenantOption[]> {
  const [tenantsRes, staysRes] = await Promise.all([
    client.listActiveTenantsForProperty(propertyId),
    client.listActiveStaysForProperty(propertyId),
  ]);

  if (tenantsRes.error) {
    throw tenantsRes.error;
  }
  if (staysRes.error) {
    throw staysRes.error;
  }

  return buildAllocatableTenantOptions({
    propertyId,
    activeTenants: tenantsRes.data ?? [],
    activeStays: staysRes.data ?? [],
  });
}

export async function fetchStayFinancialPrecheck(
  client: StayDbClientLike,
  propertyId: string,
  stayId: string
): Promise<StayFinancialPrecheck> {
  try {
    const res = await client.getStayFinancialPrecheck(propertyId, stayId);
    if (res.agreements.error || res.deposit.error) {
      return {
        status: 'unavailable',
        agreements: [],
        deposit: null,
      };
    }

    const agreements: StayFinancialPrecheckAgreement[] = (
      res.agreements.data ?? []
    )
      .filter((a) => a.status === 'draft' || a.status === 'active')
      .map((a) => ({
        id: a.id,
        status: a.status === 'draft' ? 'draft' : 'active',
        startDate: a.start_date,
        endDate: a.end_date,
      }));

    const deposit = res.deposit.data
      ? {
          id: res.deposit.data.id,
          status: res.deposit.data.status,
        }
      : null;

    return {
      status: 'ready',
      agreements,
      deposit,
    };
  } catch {
    return {
      status: 'unavailable',
      agreements: [],
      deposit: null,
    };
  }
}

/**
 * Ensures transient stay mutation result banners only apply to the active property
 * that produced them, preventing stale cross-property banners after a property switch.
 */
export function resolveStayResultForActiveProperty<T>(
  result: T | null,
  resultPropertyId: string | null | undefined,
  activePropertyId: string | null | undefined
): T | null {
  if (!result || !resultPropertyId || !activePropertyId) {
    return null;
  }
  return resultPropertyId === activePropertyId ? result : null;
}
