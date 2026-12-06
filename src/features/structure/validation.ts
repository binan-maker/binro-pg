import type {
  ActiveStayOccupancyRecord,
  BedRecord,
  BuildingRecord,
  FloorRecord,
  OccupancyAvailabilityStatus,
  RoomRecord,
} from './types';

export const BUILDING_NAME_MAX_LENGTH = 100;
export const FLOOR_LABEL_MAX_LENGTH = 60;
export const ROOM_LABEL_MAX_LENGTH = 60;
export const BED_LABEL_MAX_LENGTH = 60;
export const FLOOR_SORT_ORDER_MIN = -999;
export const FLOOR_SORT_ORDER_MAX = 9999;
export const INITIAL_ROOM_BEDS_MAX = 50;

export type ValidationResult<T> =
  | {
      isValid: true;
      value: T;
      summaryError: null;
      fieldErrors: Record<string, string>;
    }
  | {
      isValid: false;
      value: null;
      summaryError: string;
      fieldErrors: Record<string, string>;
    };

function normalizeLabelKey(value: string): string {
  return value.trim().toLowerCase();
}

export function doesFloorHaveActiveStay(
  floorId: string,
  rooms: readonly RoomRecord[],
  beds: readonly BedRecord[],
  activeStays: readonly ActiveStayOccupancyRecord[]
): boolean {
  const roomIds = new Set(
    rooms.filter((r) => r.floorId === floorId).map((r) => r.id)
  );
  if (roomIds.size === 0) {
    return false;
  }
  const bedIds = new Set(
    beds.filter((b) => roomIds.has(b.roomId)).map((b) => b.id)
  );
  if (bedIds.size === 0) {
    return false;
  }
  return activeStays.some((stay) => bedIds.has(stay.bedId));
}

export function doesRoomHaveActiveStay(
  roomId: string,
  beds: readonly BedRecord[],
  activeStays: readonly ActiveStayOccupancyRecord[]
): boolean {
  const bedIds = new Set(
    beds.filter((b) => b.roomId === roomId).map((b) => b.id)
  );
  if (bedIds.size === 0) {
    return false;
  }
  return activeStays.some((stay) => bedIds.has(stay.bedId));
}

export function doesBedHaveActiveStay(
  bedId: string,
  activeStays: readonly ActiveStayOccupancyRecord[]
): boolean {
  return activeStays.some((stay) => stay.bedId === bedId);
}

export function validateBuildingInput(
  input: { name: string },
  existingBuildings: readonly BuildingRecord[],
  editingBuildingId?: string
): ValidationResult<{ name: string }> {
  const trimmedName = input.name.trim();
  const fieldErrors: Record<string, string> = {};

  if (!trimmedName) {
    fieldErrors.name = 'Building name is required.';
  } else if (trimmedName.length > BUILDING_NAME_MAX_LENGTH) {
    fieldErrors.name = `Building name must be ${BUILDING_NAME_MAX_LENGTH} characters or less.`;
  } else {
    const normalized = normalizeLabelKey(trimmedName);
    const duplicate = existingBuildings.find(
      (b) =>
        b.id !== editingBuildingId &&
        normalizeLabelKey(b.name) === normalized
    );
    if (duplicate) {
      fieldErrors.name = `A building named "${duplicate.name}" already exists in this property.`;
    }
  }

  const firstError = Object.values(fieldErrors)[0];
  if (firstError) {
    return {
      isValid: false,
      value: null,
      summaryError: firstError,
      fieldErrors,
    };
  }

  return {
    isValid: true,
    value: { name: trimmedName },
    summaryError: null,
    fieldErrors: {},
  };
}

export function validateFloorSortOrder(
  rawSortOrder: number | string
): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof rawSortOrder === 'number') {
    if (!Number.isInteger(rawSortOrder)) {
      return { ok: false, error: 'Sort order must be a whole number.' };
    }
    if (
      rawSortOrder < FLOOR_SORT_ORDER_MIN ||
      rawSortOrder > FLOOR_SORT_ORDER_MAX
    ) {
      return {
        ok: false,
        error: `Sort order must be between ${FLOOR_SORT_ORDER_MIN} and ${FLOOR_SORT_ORDER_MAX}.`,
      };
    }
    return { ok: true, value: rawSortOrder };
  }

  const trimmed = rawSortOrder.trim();
  if (!trimmed) {
    return { ok: false, error: 'Sort order is required (e.g., 0 for Ground Floor).' };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { ok: false, error: 'Sort order must be a whole number (e.g., 0, 1, 2).' };
  }
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < FLOOR_SORT_ORDER_MIN ||
    parsed > FLOOR_SORT_ORDER_MAX
  ) {
    return {
      ok: false,
      error: `Sort order must be between ${FLOOR_SORT_ORDER_MIN} and ${FLOOR_SORT_ORDER_MAX}.`,
    };
  }

  return { ok: true, value: parsed };
}

export function validateFloorInput(
  input: {
    buildingId: string;
    floorLabel: string;
    sortOrder: number | string;
  },
  context: {
    propertyId: string;
    buildings: readonly BuildingRecord[];
    floors: readonly FloorRecord[];
    rooms: readonly RoomRecord[];
    beds: readonly BedRecord[];
    activeStays: readonly ActiveStayOccupancyRecord[];
    occupancyStatus: OccupancyAvailabilityStatus;
    editingFloorId?: string;
  }
): ValidationResult<{
  buildingId: string;
  floorLabel: string;
  sortOrder: number;
}> {
  const fieldErrors: Record<string, string> = {};
  const trimmedLabel = input.floorLabel.trim();
  const targetBuildingId = input.buildingId.trim();

  const existingFloor = context.editingFloorId
    ? context.floors.find(
        (f) => f.id === context.editingFloorId && f.propertyId === context.propertyId
      ) ?? null
    : null;

  if (context.editingFloorId && !existingFloor) {
    return {
      isValid: false,
      value: null,
      summaryError: 'Selected floor does not belong to the active property.',
      fieldErrors: { buildingId: 'Floor is not in the active property.' },
    };
  }

  const targetBuilding = context.buildings.find(
    (b) => b.id === targetBuildingId && b.propertyId === context.propertyId
  );

  if (!targetBuildingId || !targetBuilding) {
    fieldErrors.buildingId = 'Select a building belonging to the active property.';
  } else {
    const isParentChanging =
      !existingFloor || existingFloor.buildingId !== targetBuilding.id;
    if (isParentChanging && !targetBuilding.isActive) {
      fieldErrors.buildingId =
        'Cannot place or move a floor into an inactive building. Reactivate the building first.';
    } else if (existingFloor && existingFloor.buildingId !== targetBuilding.id) {
      if (context.occupancyStatus !== 'ready') {
        fieldErrors.buildingId =
          'Cannot move a floor between buildings while occupancy status is unavailable. Retry loading occupancy first.';
      } else if (
        doesFloorHaveActiveStay(
          existingFloor.id,
          context.rooms,
          context.beds,
          context.activeStays
        )
      ) {
        fieldErrors.buildingId =
          'This floor has active tenant stays and cannot be moved to another building.';
      }
    }
  }

  if (!trimmedLabel) {
    fieldErrors.floorLabel = 'Floor label is required.';
  } else if (trimmedLabel.length > FLOOR_LABEL_MAX_LENGTH) {
    fieldErrors.floorLabel = `Floor label must be ${FLOOR_LABEL_MAX_LENGTH} characters or less.`;
  } else if (targetBuilding) {
    const normalized = normalizeLabelKey(trimmedLabel);
    const duplicate = context.floors.find(
      (f) =>
        f.id !== context.editingFloorId &&
        f.buildingId === targetBuilding.id &&
        normalizeLabelKey(f.floorLabel) === normalized
    );
    if (duplicate) {
      fieldErrors.floorLabel = `Floor "${duplicate.floorLabel}" already exists in ${targetBuilding.name}.`;
    }
  }

  const sortOrderCheck = validateFloorSortOrder(input.sortOrder);
  if (!sortOrderCheck.ok) {
    fieldErrors.sortOrder = sortOrderCheck.error;
  }

  const firstError = Object.values(fieldErrors)[0];
  if (firstError || !sortOrderCheck.ok) {
    return {
      isValid: false,
      value: null,
      summaryError: firstError ?? 'Please check the floor details.',
      fieldErrors,
    };
  }

  return {
    isValid: true,
    value: {
      buildingId: targetBuildingId,
      floorLabel: trimmedLabel,
      sortOrder: sortOrderCheck.value,
    },
    summaryError: null,
    fieldErrors: {},
  };
}

export function validateRoomCapacityCount(
  rawCount: number | string | undefined
): { ok: true; value: number } | { ok: false; error: string } {
  if (rawCount === undefined) {
    return { ok: true, value: 0 };
  }

  if (typeof rawCount === 'number') {
    if (!Number.isInteger(rawCount) || rawCount < 0) {
      return { ok: false, error: 'Bed capacity must be 0 or a positive whole number.' };
    }
    if (rawCount > INITIAL_ROOM_BEDS_MAX) {
      return {
        ok: false,
        error: `Add at most ${INITIAL_ROOM_BEDS_MAX} beds when creating a room.`,
      };
    }
    return { ok: true, value: rawCount };
  }

  const trimmed = rawCount.trim();
  if (!trimmed) {
    return { ok: true, value: 0 };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: 'Bed capacity must be a non-negative whole number.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return { ok: false, error: 'Bed capacity must be 0 or a positive whole number.' };
  }
  if (parsed > INITIAL_ROOM_BEDS_MAX) {
    return {
      ok: false,
      error: `Add at most ${INITIAL_ROOM_BEDS_MAX} beds when creating a room.`,
    };
  }
  return { ok: true, value: parsed };
}

export function buildInitialBedLabels(count: number): string[] {
  const labels: string[] = [];
  for (let idx = 1; idx <= count; idx += 1) {
    labels.push(`Bed ${idx}`);
  }
  return labels;
}

export function validateRoomInput(
  input: {
    floorId: string;
    roomLabel: string;
    initialBedCount?: number | string;
  },
  context: {
    propertyId: string;
    buildings: readonly BuildingRecord[];
    floors: readonly FloorRecord[];
    rooms: readonly RoomRecord[];
    beds: readonly BedRecord[];
    activeStays: readonly ActiveStayOccupancyRecord[];
    occupancyStatus: OccupancyAvailabilityStatus;
    editingRoomId?: string;
  }
): ValidationResult<{
  floorId: string;
  roomLabel: string;
  initialBedCount: number;
}> {
  const fieldErrors: Record<string, string> = {};
  const trimmedLabel = input.roomLabel.trim();
  const targetFloorId = input.floorId.trim();

  const existingRoom = context.editingRoomId
    ? context.rooms.find(
        (r) => r.id === context.editingRoomId && r.propertyId === context.propertyId
      ) ?? null
    : null;

  if (context.editingRoomId && !existingRoom) {
    return {
      isValid: false,
      value: null,
      summaryError: 'Selected room does not belong to the active property.',
      fieldErrors: { floorId: 'Room is not in the active property.' },
    };
  }

  const targetFloor = context.floors.find(
    (f) => f.id === targetFloorId && f.propertyId === context.propertyId
  );
  const targetBuilding = targetFloor
    ? context.buildings.find(
        (b) => b.id === targetFloor.buildingId && b.propertyId === context.propertyId
      )
    : undefined;

  if (!targetFloorId || !targetFloor || !targetBuilding) {
    fieldErrors.floorId = 'Select a floor belonging to the active property.';
  } else {
    const isParentChanging =
      !existingRoom || existingRoom.floorId !== targetFloor.id;
    if (isParentChanging && !targetFloor.isActive) {
      fieldErrors.floorId =
        'Cannot place or move a room into an inactive floor. Reactivate the floor first.';
    } else if (existingRoom && existingRoom.floorId !== targetFloor.id) {
      if (context.occupancyStatus !== 'ready') {
        fieldErrors.floorId =
          'Cannot move a room to another floor while occupancy status is unavailable. Retry loading occupancy first.';
      } else if (
        doesRoomHaveActiveStay(
          existingRoom.id,
          context.beds,
          context.activeStays
        )
      ) {
        fieldErrors.floorId =
          'This room has active tenant stays and cannot be moved to another floor.';
      }
    }
  }

  if (!trimmedLabel) {
    fieldErrors.roomLabel = 'Room label is required.';
  } else if (trimmedLabel.length > ROOM_LABEL_MAX_LENGTH) {
    fieldErrors.roomLabel = `Room label must be ${ROOM_LABEL_MAX_LENGTH} characters or less.`;
  } else if (targetFloor) {
    const normalized = normalizeLabelKey(trimmedLabel);
    const duplicate = context.rooms.find(
      (r) =>
        r.id !== context.editingRoomId &&
        r.floorId === targetFloor.id &&
        normalizeLabelKey(r.roomLabel) === normalized
    );
    if (duplicate) {
      fieldErrors.roomLabel = `Room "${duplicate.roomLabel}" already exists on ${targetFloor.floorLabel}.`;
    }
  }

  const capacityCheck = context.editingRoomId
    ? ({ ok: true, value: 0 } as const)
    : validateRoomCapacityCount(input.initialBedCount);

  if (!capacityCheck.ok) {
    fieldErrors.initialBedCount = capacityCheck.error;
  }

  const firstError = Object.values(fieldErrors)[0];
  if (firstError || !capacityCheck.ok) {
    return {
      isValid: false,
      value: null,
      summaryError: firstError ?? 'Please check the room details.',
      fieldErrors,
    };
  }

  return {
    isValid: true,
    value: {
      floorId: targetFloorId,
      roomLabel: trimmedLabel,
      initialBedCount: capacityCheck.value,
    },
    summaryError: null,
    fieldErrors: {},
  };
}

export function validateBedInput(
  input: {
    roomId: string;
    bedLabel: string;
  },
  context: {
    propertyId: string;
    floors: readonly FloorRecord[];
    rooms: readonly RoomRecord[];
    beds: readonly BedRecord[];
    activeStays: readonly ActiveStayOccupancyRecord[];
    occupancyStatus: OccupancyAvailabilityStatus;
    editingBedId?: string;
  }
): ValidationResult<{
  roomId: string;
  bedLabel: string;
}> {
  const fieldErrors: Record<string, string> = {};
  const trimmedLabel = input.bedLabel.trim();
  const targetRoomId = input.roomId.trim();

  const existingBed = context.editingBedId
    ? context.beds.find(
        (b) => b.id === context.editingBedId && b.propertyId === context.propertyId
      ) ?? null
    : null;

  if (context.editingBedId && !existingBed) {
    return {
      isValid: false,
      value: null,
      summaryError: 'Selected bed does not belong to the active property.',
      fieldErrors: { roomId: 'Bed is not in the active property.' },
    };
  }

  const targetRoom = context.rooms.find(
    (r) => r.id === targetRoomId && r.propertyId === context.propertyId
  );
  const targetFloor = targetRoom
    ? context.floors.find(
        (f) => f.id === targetRoom.floorId && f.propertyId === context.propertyId
      )
    : undefined;

  if (!targetRoomId || !targetRoom || !targetFloor) {
    fieldErrors.roomId = 'Select a room belonging to the active property.';
  } else {
    const isParentChanging =
      !existingBed || existingBed.roomId !== targetRoom.id;
    if (isParentChanging && !targetRoom.isActive) {
      fieldErrors.roomId =
        'Cannot place or move a bed into an inactive room. Reactivate the room first.';
    } else if (existingBed && existingBed.roomId !== targetRoom.id) {
      if (context.occupancyStatus !== 'ready') {
        fieldErrors.roomId =
          'Cannot move a bed to another room while occupancy status is unavailable. Retry loading occupancy first.';
      } else if (doesBedHaveActiveStay(existingBed.id, context.activeStays)) {
        fieldErrors.roomId =
          'This bed has an active tenant stay and cannot be moved to another room.';
      }
    }
  }

  if (!trimmedLabel) {
    fieldErrors.bedLabel = 'Bed label is required.';
  } else if (trimmedLabel.length > BED_LABEL_MAX_LENGTH) {
    fieldErrors.bedLabel = `Bed label must be ${BED_LABEL_MAX_LENGTH} characters or less.`;
  } else if (targetRoom) {
    const normalized = normalizeLabelKey(trimmedLabel);
    const duplicate = context.beds.find(
      (b) =>
        b.id !== context.editingBedId &&
        b.roomId === targetRoom.id &&
        normalizeLabelKey(b.bedLabel) === normalized
    );
    if (duplicate) {
      fieldErrors.bedLabel = `Bed "${duplicate.bedLabel}" already exists in ${targetRoom.roomLabel}.`;
    }
  }

  const firstError = Object.values(fieldErrors)[0];
  if (firstError) {
    return {
      isValid: false,
      value: null,
      summaryError: firstError,
      fieldErrors,
    };
  }

  return {
    isValid: true,
    value: {
      roomId: targetRoomId,
      bedLabel: trimmedLabel,
    },
    summaryError: null,
    fieldErrors: {},
  };
}

export function validateBedActivationChange(params: {
  bed: BedRecord;
  nextIsActive: boolean;
  occupancyStatus: OccupancyAvailabilityStatus;
  activeStays: readonly ActiveStayOccupancyRecord[];
}): { ok: true } | { ok: false; error: string } {
  if (params.nextIsActive) {
    return { ok: true };
  }

  if (params.occupancyStatus !== 'ready') {
    return {
      ok: false,
      error:
        'Cannot deactivate a bed while occupancy data is unavailable. Refresh occupancy first.',
    };
  }

  if (doesBedHaveActiveStay(params.bed.id, params.activeStays)) {
    return {
      ok: false,
      error:
        'This bed has an active tenant stay and cannot be deactivated until the tenant vacates or transfers.',
    };
  }

  return { ok: true };
}
