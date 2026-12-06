import type { PostgrestError } from '@supabase/supabase-js';

export type StructureLoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type OccupancyAvailabilityStatus = 'loading' | 'ready' | 'unavailable';

export type BedAvailabilityState =
  | 'available'
  | 'occupied'
  | 'inactive'
  | 'unavailable'
  | 'unknown';

export type StructureErrorCategory =
  | 'validation'
  | 'duplicate'
  | 'permission'
  | 'occupancy_guard'
  | 'inactive_parent'
  | 'relationship'
  | 'auth'
  | 'network'
  | 'config'
  | 'unknown';

export interface BuildingRecord {
  id: string;
  propertyId: string;
  name: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FloorRecord {
  id: string;
  propertyId: string;
  buildingId: string;
  floorLabel: string;
  sortOrder: number;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface RoomRecord {
  id: string;
  propertyId: string;
  floorId: string;
  roomLabel: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BedRecord {
  id: string;
  propertyId: string;
  roomId: string;
  bedLabel: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveStayOccupancyRecord {
  stayId: string;
  propertyId: string;
  tenantId: string;
  bedId: string;
  checkInDate: string;
  status: 'active';
  tenantName: string;
  tenantPhoneE164: string | null;
  tenantStatus: 'active' | 'archived';
}

export interface BedViewModel {
  bed: BedRecord;
  availabilityState: BedAvailabilityState;
  isEffectivelyActive: boolean;
  activeStay: ActiveStayOccupancyRecord | null;
}

export interface RoomSummary {
  room: RoomRecord;
  totalBeds: number;
  activeBeds: number;
  inactiveBeds: number;
  occupiedBeds: number | null;
  availableBeds: number | null;
  unavailableBeds: number | null;
  occupancyAvailable: boolean;
}

export interface FloorSummary {
  floor: FloorRecord;
  totalRooms: number;
  activeRooms: number;
  totalBeds: number;
  activeBeds: number;
  inactiveBeds: number;
  occupiedBeds: number | null;
  availableBeds: number | null;
  occupancyAvailable: boolean;
}

export interface BuildingSummary {
  building: BuildingRecord;
  totalFloors: number;
  activeFloors: number;
  totalRooms: number;
  activeRooms: number;
  totalBeds: number;
  activeBeds: number;
  inactiveBeds: number;
  occupiedBeds: number | null;
  availableBeds: number | null;
  occupancyAvailable: boolean;
}

export interface PropertyStructureSummary {
  totalBuildings: number;
  activeBuildings: number;
  totalFloors: number;
  activeFloors: number;
  totalRooms: number;
  activeRooms: number;
  totalBeds: number;
  activeBeds: number;
  inactiveBeds: number;
  occupiedBeds: number | null;
  availableBeds: number | null;
  occupancyAvailable: boolean;
}

export interface StructureSnapshot {
  propertyId: string | null;
  loadStatus: StructureLoadStatus;
  occupancyStatus: OccupancyAvailabilityStatus;
  buildings: BuildingRecord[];
  floors: FloorRecord[];
  rooms: RoomRecord[];
  beds: BedRecord[];
  activeStays: ActiveStayOccupancyRecord[];
  loadError: string | null;
  occupancyError: string | null;
  actionError: string | null;
  isRefreshing: boolean;
  isMutating: boolean;
  activeMutationKey: string | null;
}

export type StructureActionResult<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      error: string;
      category: StructureErrorCategory;
    };

export interface BuildingDbRow {
  id: string;
  property_id: string;
  name: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface FloorDbRow {
  id: string;
  property_id: string;
  building_id: string;
  floor_label: string;
  sort_order: number;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface RoomDbRow {
  id: string;
  property_id: string;
  floor_id: string;
  room_label: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface BedDbRow {
  id: string;
  property_id: string;
  room_id: string;
  bed_label: string;
  is_active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TenantStayDbRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  check_in_date: string;
  status: string;
}

export interface TenantOccupantDbRow {
  id: string;
  property_id: string;
  full_name: string;
  phone_e164: string | null;
  status: string;
}

export type StructurePostgrestErrorLike =
  | Pick<PostgrestError, 'message' | 'code' | 'details' | 'hint'>
  | {
      message?: string;
      code?: string;
      details?: string | null;
      hint?: string | null;
      status?: number;
    };

export interface StructureQueryListResponse<Row> {
  data: Row[] | null;
  error: StructurePostgrestErrorLike | null;
}

export interface StructureQuerySingleResponse<Row> {
  data: Row | null;
  error: StructurePostgrestErrorLike | null;
}

export interface StructureDbClientLike {
  listBuildings(propertyId: string): Promise<StructureQueryListResponse<BuildingDbRow>>;
  createBuilding(input: {
    propertyId: string;
    name: string;
  }): Promise<StructureQuerySingleResponse<BuildingDbRow>>;
  updateBuilding(input: {
    propertyId: string;
    buildingId: string;
    name?: string;
    isActive?: boolean;
  }): Promise<StructureQuerySingleResponse<BuildingDbRow>>;

  listFloors(propertyId: string): Promise<StructureQueryListResponse<FloorDbRow>>;
  createFloor(input: {
    propertyId: string;
    buildingId: string;
    floorLabel: string;
    sortOrder: number;
  }): Promise<StructureQuerySingleResponse<FloorDbRow>>;
  updateFloor(input: {
    propertyId: string;
    floorId: string;
    buildingId?: string;
    floorLabel?: string;
    sortOrder?: number;
    isActive?: boolean;
  }): Promise<StructureQuerySingleResponse<FloorDbRow>>;

  listRooms(propertyId: string): Promise<StructureQueryListResponse<RoomDbRow>>;
  createRoom(input: {
    propertyId: string;
    floorId: string;
    roomLabel: string;
  }): Promise<StructureQuerySingleResponse<RoomDbRow>>;
  updateRoom(input: {
    propertyId: string;
    roomId: string;
    floorId?: string;
    roomLabel?: string;
    isActive?: boolean;
  }): Promise<StructureQuerySingleResponse<RoomDbRow>>;

  listBeds(propertyId: string): Promise<StructureQueryListResponse<BedDbRow>>;
  createBeds(input: {
    propertyId: string;
    roomId: string;
    bedLabels: readonly string[];
  }): Promise<StructureQueryListResponse<BedDbRow>>;
  updateBed(input: {
    propertyId: string;
    bedId: string;
    roomId?: string;
    bedLabel?: string;
    isActive?: boolean;
  }): Promise<StructureQuerySingleResponse<BedDbRow>>;

  listActiveStays(
    propertyId: string
  ): Promise<StructureQueryListResponse<TenantStayDbRow>>;
  listTenantsByIds(
    propertyId: string,
    tenantIds: readonly string[]
  ): Promise<StructureQueryListResponse<TenantOccupantDbRow>>;
}

export type StructureClientResolverResult =
  | {
      ok: true;
      client: StructureDbClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export interface CreateBuildingInput {
  name: string;
}

export interface UpdateBuildingInput {
  buildingId: string;
  name: string;
  isActive?: boolean;
}

export interface CreateFloorInput {
  buildingId: string;
  floorLabel: string;
  sortOrder: number | string;
}

export interface UpdateFloorInput {
  floorId: string;
  buildingId?: string;
  floorLabel: string;
  sortOrder: number | string;
  isActive?: boolean;
}

export interface CreateRoomInput {
  floorId: string;
  roomLabel: string;
  initialBedCount?: number | string;
}

export interface UpdateRoomInput {
  roomId: string;
  floorId?: string;
  roomLabel: string;
  isActive?: boolean;
}

export interface CreateBedInput {
  roomId: string;
  bedLabel: string;
}

export interface UpdateBedInput {
  bedId: string;
  roomId?: string;
  bedLabel: string;
  isActive?: boolean;
}
