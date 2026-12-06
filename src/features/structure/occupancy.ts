import type {
  ActiveStayOccupancyRecord,
  BedAvailabilityState,
  BedRecord,
  BedViewModel,
  BuildingRecord,
  BuildingSummary,
  FloorRecord,
  FloorSummary,
  OccupancyAvailabilityStatus,
  PropertyStructureSummary,
  RoomRecord,
  RoomSummary,
} from './types';

function compareNaturalLabels(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function sortBuildingsDeterministically(
  buildings: readonly BuildingRecord[]
): BuildingRecord[] {
  return [...buildings].sort((a, b) => {
    if (a.isActive !== b.isActive) {
      return a.isActive ? -1 : 1;
    }
    const nameCmp = compareNaturalLabels(a.name, b.name);
    if (nameCmp !== 0) {
      return nameCmp;
    }
    return a.id.localeCompare(b.id);
  });
}

export function sortFloorsDeterministically(
  floors: readonly FloorRecord[]
): FloorRecord[] {
  return [...floors].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    const labelCmp = compareNaturalLabels(a.floorLabel, b.floorLabel);
    if (labelCmp !== 0) {
      return labelCmp;
    }
    return a.id.localeCompare(b.id);
  });
}

export function sortRoomsDeterministically(
  rooms: readonly RoomRecord[]
): RoomRecord[] {
  return [...rooms].sort((a, b) => {
    if (a.isActive !== b.isActive) {
      return a.isActive ? -1 : 1;
    }
    const labelCmp = compareNaturalLabels(a.roomLabel, b.roomLabel);
    if (labelCmp !== 0) {
      return labelCmp;
    }
    return a.id.localeCompare(b.id);
  });
}

export function sortBedsDeterministically(
  beds: readonly BedRecord[]
): BedRecord[] {
  return [...beds].sort((a, b) => {
    if (a.isActive !== b.isActive) {
      return a.isActive ? -1 : 1;
    }
    const labelCmp = compareNaturalLabels(a.bedLabel, b.bedLabel);
    if (labelCmp !== 0) {
      return labelCmp;
    }
    return a.id.localeCompare(b.id);
  });
}

export function buildActiveStayByBedMap(
  activeStays: readonly ActiveStayOccupancyRecord[],
  occupancyStatus: OccupancyAvailabilityStatus
): Map<string, ActiveStayOccupancyRecord> {
  const map = new Map<string, ActiveStayOccupancyRecord>();
  if (occupancyStatus !== 'ready') {
    return map;
  }
  for (const stay of activeStays) {
    if (stay.status === 'active') {
      map.set(stay.bedId, stay);
    }
  }
  return map;
}

export function resolveBedViewModelsForRoom(params: {
  room: RoomRecord;
  floor: FloorRecord | undefined;
  building: BuildingRecord | undefined;
  beds: readonly BedRecord[];
  activeStayByBed: ReadonlyMap<string, ActiveStayOccupancyRecord>;
  occupancyStatus: OccupancyAvailabilityStatus;
}): BedViewModel[] {
  const { room, floor, building, beds, activeStayByBed, occupancyStatus } = params;
  const parentsActive = Boolean(
    room.isActive && floor?.isActive && building?.isActive
  );

  const roomBeds = sortBedsDeterministically(
    beds.filter((b) => b.roomId === room.id && b.propertyId === room.propertyId)
  );

  return roomBeds.map((bed) => {
    const isEffectivelyActive = bed.isActive && parentsActive;
    const activeStay =
      occupancyStatus === 'ready' ? (activeStayByBed.get(bed.id) ?? null) : null;

    let availabilityState: BedAvailabilityState;
    if (occupancyStatus !== 'ready') {
      availabilityState = bed.isActive ? 'unknown' : 'inactive';
    } else if (activeStay !== null) {
      availabilityState = 'occupied';
    } else if (!bed.isActive) {
      availabilityState = 'inactive';
    } else if (!isEffectivelyActive) {
      availabilityState = 'unavailable';
    } else {
      availabilityState = 'available';
    }

    return {
      bed,
      availabilityState,
      isEffectivelyActive,
      activeStay,
    };
  });
}

export function computeRoomSummary(params: {
  room: RoomRecord;
  floor: FloorRecord | undefined;
  building: BuildingRecord | undefined;
  beds: readonly BedRecord[];
  activeStayByBed: ReadonlyMap<string, ActiveStayOccupancyRecord>;
  occupancyStatus: OccupancyAvailabilityStatus;
}): RoomSummary {
  const bedModels = resolveBedViewModelsForRoom(params);
  const totalBeds = bedModels.length;
  const activeBeds = bedModels.filter((b) => b.bed.isActive).length;
  const inactiveBeds = totalBeds - activeBeds;
  const occupancyAvailable = params.occupancyStatus === 'ready';

  if (!occupancyAvailable) {
    return {
      room: params.room,
      totalBeds,
      activeBeds,
      inactiveBeds,
      occupiedBeds: null,
      availableBeds: null,
      unavailableBeds: null,
      occupancyAvailable: false,
    };
  }

  let occupiedBeds = 0;
  let availableBeds = 0;
  let unavailableBeds = 0;
  for (const item of bedModels) {
    if (item.availabilityState === 'occupied') {
      occupiedBeds += 1;
    } else if (item.availabilityState === 'available') {
      availableBeds += 1;
    } else if (item.availabilityState === 'unavailable') {
      unavailableBeds += 1;
    }
  }

  return {
    room: params.room,
    totalBeds,
    activeBeds,
    inactiveBeds,
    occupiedBeds,
    availableBeds,
    unavailableBeds,
    occupancyAvailable: true,
  };
}

export function computeFloorSummary(params: {
  floor: FloorRecord;
  building: BuildingRecord | undefined;
  rooms: readonly RoomRecord[];
  beds: readonly BedRecord[];
  activeStayByBed: ReadonlyMap<string, ActiveStayOccupancyRecord>;
  occupancyStatus: OccupancyAvailabilityStatus;
}): FloorSummary {
  const floorRooms = sortRoomsDeterministically(
    params.rooms.filter(
      (r) =>
        r.floorId === params.floor.id &&
        r.propertyId === params.floor.propertyId
    )
  );
  const occupancyAvailable = params.occupancyStatus === 'ready';

  let activeRooms = 0;
  let totalBeds = 0;
  let activeBeds = 0;
  let inactiveBeds = 0;
  let occupiedBeds = 0;
  let availableBeds = 0;

  for (const room of floorRooms) {
    if (room.isActive) {
      activeRooms += 1;
    }
    const roomSummary = computeRoomSummary({
      room,
      floor: params.floor,
      building: params.building,
      beds: params.beds,
      activeStayByBed: params.activeStayByBed,
      occupancyStatus: params.occupancyStatus,
    });
    totalBeds += roomSummary.totalBeds;
    activeBeds += roomSummary.activeBeds;
    inactiveBeds += roomSummary.inactiveBeds;
    if (occupancyAvailable) {
      occupiedBeds += roomSummary.occupiedBeds ?? 0;
      availableBeds += roomSummary.availableBeds ?? 0;
    }
  }

  return {
    floor: params.floor,
    totalRooms: floorRooms.length,
    activeRooms,
    totalBeds,
    activeBeds,
    inactiveBeds,
    occupiedBeds: occupancyAvailable ? occupiedBeds : null,
    availableBeds: occupancyAvailable ? availableBeds : null,
    occupancyAvailable,
  };
}

export function computeBuildingSummary(params: {
  building: BuildingRecord;
  floors: readonly FloorRecord[];
  rooms: readonly RoomRecord[];
  beds: readonly BedRecord[];
  activeStayByBed: ReadonlyMap<string, ActiveStayOccupancyRecord>;
  occupancyStatus: OccupancyAvailabilityStatus;
}): BuildingSummary {
  const buildingFloors = sortFloorsDeterministically(
    params.floors.filter(
      (f) =>
        f.buildingId === params.building.id &&
        f.propertyId === params.building.propertyId
    )
  );
  const occupancyAvailable = params.occupancyStatus === 'ready';

  let activeFloors = 0;
  let totalRooms = 0;
  let activeRooms = 0;
  let totalBeds = 0;
  let activeBeds = 0;
  let inactiveBeds = 0;
  let occupiedBeds = 0;
  let availableBeds = 0;

  for (const floor of buildingFloors) {
    if (floor.isActive) {
      activeFloors += 1;
    }
    const floorSummary = computeFloorSummary({
      floor,
      building: params.building,
      rooms: params.rooms,
      beds: params.beds,
      activeStayByBed: params.activeStayByBed,
      occupancyStatus: params.occupancyStatus,
    });
    totalRooms += floorSummary.totalRooms;
    activeRooms += floorSummary.activeRooms;
    totalBeds += floorSummary.totalBeds;
    activeBeds += floorSummary.activeBeds;
    inactiveBeds += floorSummary.inactiveBeds;
    if (occupancyAvailable) {
      occupiedBeds += floorSummary.occupiedBeds ?? 0;
      availableBeds += floorSummary.availableBeds ?? 0;
    }
  }

  return {
    building: params.building,
    totalFloors: buildingFloors.length,
    activeFloors,
    totalRooms,
    activeRooms,
    totalBeds,
    activeBeds,
    inactiveBeds,
    occupiedBeds: occupancyAvailable ? occupiedBeds : null,
    availableBeds: occupancyAvailable ? availableBeds : null,
    occupancyAvailable,
  };
}

export function computePropertyStructureSummary(params: {
  buildings: readonly BuildingRecord[];
  floors: readonly FloorRecord[];
  rooms: readonly RoomRecord[];
  beds: readonly BedRecord[];
  activeStays: readonly ActiveStayOccupancyRecord[];
  occupancyStatus: OccupancyAvailabilityStatus;
}): PropertyStructureSummary {
  const activeStayByBed = buildActiveStayByBedMap(
    params.activeStays,
    params.occupancyStatus
  );
  const occupancyAvailable = params.occupancyStatus === 'ready';

  let activeBuildings = 0;
  let totalFloors = 0;
  let activeFloors = 0;
  let totalRooms = 0;
  let activeRooms = 0;
  let totalBeds = 0;
  let activeBeds = 0;
  let inactiveBeds = 0;
  let occupiedBeds = 0;
  let availableBeds = 0;

  for (const building of params.buildings) {
    if (building.isActive) {
      activeBuildings += 1;
    }
    const summary = computeBuildingSummary({
      building,
      floors: params.floors,
      rooms: params.rooms,
      beds: params.beds,
      activeStayByBed,
      occupancyStatus: params.occupancyStatus,
    });
    totalFloors += summary.totalFloors;
    activeFloors += summary.activeFloors;
    totalRooms += summary.totalRooms;
    activeRooms += summary.activeRooms;
    totalBeds += summary.totalBeds;
    activeBeds += summary.activeBeds;
    inactiveBeds += summary.inactiveBeds;
    if (occupancyAvailable) {
      occupiedBeds += summary.occupiedBeds ?? 0;
      availableBeds += summary.availableBeds ?? 0;
    }
  }

  return {
    totalBuildings: params.buildings.length,
    activeBuildings,
    totalFloors,
    activeFloors,
    totalRooms,
    activeRooms,
    totalBeds,
    activeBeds,
    inactiveBeds,
    occupiedBeds: occupancyAvailable ? occupiedBeds : null,
    availableBeds: occupancyAvailable ? availableBeds : null,
    occupancyAvailable,
  };
}
