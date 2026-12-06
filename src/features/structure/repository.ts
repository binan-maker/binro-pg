import { classifyAndMapStructureError } from './errors';
import {
  sortBedsDeterministically,
  sortBuildingsDeterministically,
  sortFloorsDeterministically,
  sortRoomsDeterministically,
} from './occupancy';
import type {
  ActiveStayOccupancyRecord,
  BedDbRow,
  BedRecord,
  BuildingDbRow,
  BuildingRecord,
  FloorDbRow,
  FloorRecord,
  OccupancyAvailabilityStatus,
  RoomDbRow,
  RoomRecord,
  StructureDbClientLike,
  TenantOccupantDbRow,
  TenantStayDbRow,
} from './types';

function assertPropertyId(propertyId: string): string {
  const trimmed = propertyId.trim();
  if (!trimmed) {
    throw new Error('Active property identifier is required.');
  }
  return trimmed;
}

export function mapBuildingRow(row: BuildingDbRow): BuildingRecord {
  return {
    id: row.id,
    propertyId: row.property_id,
    name: row.name,
    isActive: row.is_active,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapFloorRow(row: FloorDbRow): FloorRecord {
  return {
    id: row.id,
    propertyId: row.property_id,
    buildingId: row.building_id,
    floorLabel: row.floor_label,
    sortOrder: row.sort_order,
    isActive: row.is_active,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRoomRow(row: RoomDbRow): RoomRecord {
  return {
    id: row.id,
    propertyId: row.property_id,
    floorId: row.floor_id,
    roomLabel: row.room_label,
    isActive: row.is_active,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapBedRow(row: BedDbRow): BedRecord {
  return {
    id: row.id,
    propertyId: row.property_id,
    roomId: row.room_id,
    bedLabel: row.bed_label,
    isActive: row.is_active,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface FetchPropertyStructureResult {
  buildings: BuildingRecord[];
  floors: FloorRecord[];
  rooms: RoomRecord[];
  beds: BedRecord[];
  activeStays: ActiveStayOccupancyRecord[];
  occupancyStatus: OccupancyAvailabilityStatus;
  occupancyError: string | null;
}

/**
 * Loads all inventory tables and active stay occupancy strictly scoped to `propertyId`.
 *
 * Security & data integrity invariants:
 * - Every table query is filtered by `property_id = propertyId` and guarded by RLS.
 * - Client-side defense-in-depth discards any row whose `property_id !== propertyId`.
 * - Failed occupancy queries NEVER collapse into 0 occupied beds; instead they return
 *   `occupancyStatus = 'unavailable'` with an explicit user-facing retry message.
 */
export async function fetchPropertyStructure(
  client: StructureDbClientLike,
  propertyId: string
): Promise<FetchPropertyStructureResult> {
  const scopedPropertyId = assertPropertyId(propertyId);

  const [buildingsRes, floorsRes, roomsRes, bedsRes, staysRes] =
    await Promise.all([
      client.listBuildings(scopedPropertyId),
      client.listFloors(scopedPropertyId),
      client.listRooms(scopedPropertyId),
      client.listBeds(scopedPropertyId),
      client.listActiveStays(scopedPropertyId),
    ]);

  if (buildingsRes.error) {
    throw buildingsRes.error;
  }
  if (floorsRes.error) {
    throw floorsRes.error;
  }
  if (roomsRes.error) {
    throw roomsRes.error;
  }
  if (bedsRes.error) {
    throw bedsRes.error;
  }

  const buildings = sortBuildingsDeterministically(
    (buildingsRes.data ?? [])
      .filter((row) => row.property_id === scopedPropertyId)
      .map(mapBuildingRow)
  );
  const buildingIds = new Set(buildings.map((b) => b.id));

  const floors = sortFloorsDeterministically(
    (floorsRes.data ?? [])
      .filter(
        (row) =>
          row.property_id === scopedPropertyId &&
          buildingIds.has(row.building_id)
      )
      .map(mapFloorRow)
  );
  const floorIds = new Set(floors.map((f) => f.id));

  const rooms = sortRoomsDeterministically(
    (roomsRes.data ?? [])
      .filter(
        (row) =>
          row.property_id === scopedPropertyId && floorIds.has(row.floor_id)
      )
      .map(mapRoomRow)
  );
  const roomIds = new Set(rooms.map((r) => r.id));

  const beds = sortBedsDeterministically(
    (bedsRes.data ?? [])
      .filter(
        (row) =>
          row.property_id === scopedPropertyId && roomIds.has(row.room_id)
      )
      .map(mapBedRow)
  );
  const bedIds = new Set(beds.map((b) => b.id));

  if (staysRes.error) {
    const mapped = classifyAndMapStructureError(staysRes.error, 'occupancy');
    return {
      buildings,
      floors,
      rooms,
      beds,
      activeStays: [],
      occupancyStatus: 'unavailable',
      occupancyError: mapped.message,
    };
  }

  const stayRows: TenantStayDbRow[] = (staysRes.data ?? []).filter(
    (row) =>
      row.property_id === scopedPropertyId &&
      row.status === 'active' &&
      bedIds.has(row.bed_id)
  );

  if (stayRows.length === 0) {
    return {
      buildings,
      floors,
      rooms,
      beds,
      activeStays: [],
      occupancyStatus: 'ready',
      occupancyError: null,
    };
  }

  const tenantIds = Array.from(new Set(stayRows.map((row) => row.tenant_id)));
  const tenantsRes = await client.listTenantsByIds(scopedPropertyId, tenantIds);

  if (tenantsRes.error) {
    // Active stays loaded, so we still know which beds are occupied, OR fail occupancy cleanly?
    // Keep occupancy unavailable so we never misreport occupant names or stale availability.
    const mapped = classifyAndMapStructureError(tenantsRes.error, 'occupancy');
    return {
      buildings,
      floors,
      rooms,
      beds,
      activeStays: [],
      occupancyStatus: 'unavailable',
      occupancyError: mapped.message,
    };
  }

  const tenantById = new Map<string, TenantOccupantDbRow>();
  for (const tenant of tenantsRes.data ?? []) {
    if (tenant.property_id === scopedPropertyId) {
      tenantById.set(tenant.id, tenant);
    }
  }

  const activeStays: ActiveStayOccupancyRecord[] = stayRows.map((stay) => {
    const tenant = tenantById.get(stay.tenant_id);
    const tenantStatus: 'active' | 'archived' =
      tenant?.status === 'archived' ? 'archived' : 'active';
    return {
      stayId: stay.id,
      propertyId: stay.property_id,
      tenantId: stay.tenant_id,
      bedId: stay.bed_id,
      checkInDate: stay.check_in_date,
      status: 'active',
      tenantName: tenant?.full_name ?? 'Assigned Tenant',
      tenantPhoneE164: tenant?.phone_e164 ?? null,
      tenantStatus,
    };
  });

  return {
    buildings,
    floors,
    rooms,
    beds,
    activeStays,
    occupancyStatus: 'ready',
    occupancyError: null,
  };
}
