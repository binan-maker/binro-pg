import type { PostgrestError } from '@supabase/supabase-js';

export type TenantStatus = 'active' | 'archived';
export type TenantStayStatus = 'active' | 'vacated' | 'transferred';

export type TenantLoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type TenantDetailLoadStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'not_found'
  | 'error';
export type TenantStayAvailabilityStatus = 'loading' | 'ready' | 'unavailable';

export type TenantDirectoryFilter =
  | 'all'
  | 'active'
  | 'archived'
  | 'with_active_stay';

export type TenantErrorCategory =
  | 'validation'
  | 'permission'
  | 'archive_guard'
  | 'relationship'
  | 'not_found'
  | 'auth'
  | 'network'
  | 'config'
  | 'unknown';

export interface TenantRecord {
  id: string;
  propertyId: string;
  fullName: string;
  phoneE164: string | null;
  alternatePhoneE164: string | null;
  emergencyContactName: string | null;
  emergencyContactPhoneE164: string | null;
  notes: string | null;
  status: TenantStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TenantStayLocation {
  bedId: string;
  bedLabel: string;
  roomId: string;
  roomLabel: string;
  floorId: string;
  floorLabel: string;
  buildingId: string;
  buildingName: string;
}

export interface TenantStayRecord {
  id: string;
  propertyId: string;
  tenantId: string;
  bedId: string;
  previousStayId: string | null;
  checkInDate: string;
  checkOutDate: string | null;
  status: TenantStayStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  location: TenantStayLocation | null;
}

export interface TenantDirectoryItem {
  tenant: TenantRecord;
  activeStay: TenantStayRecord | null;
  stayStatus: TenantStayAvailabilityStatus;
}

export interface TenantDirectoryCounts {
  loadedCount: number;
  totalMatchingCount: number | null;
  activeStayCount: number | null;
}

export interface TenantDetailState {
  tenantId: string | null;
  propertyId: string | null;
  loadStatus: TenantDetailLoadStatus;
  stayStatus: TenantStayAvailabilityStatus;
  tenant: TenantRecord | null;
  stays: TenantStayRecord[];
  activeStay: TenantStayRecord | null;
  loadError: string | null;
  stayError: string | null;
  isRefreshing: boolean;
}

export interface TenantSnapshot {
  propertyId: string | null;
  loadStatus: TenantLoadStatus;
  stayStatus: TenantStayAvailabilityStatus;
  searchQuery: string;
  filter: TenantDirectoryFilter;
  items: TenantDirectoryItem[];
  totalCount: number | null;
  hasMore: boolean;
  isLoadingMore: boolean;
  isRefreshing: boolean;
  isMutating: boolean;
  activeMutationKey: string | null;
  loadError: string | null;
  stayError: string | null;
  actionError: string | null;
  detail: TenantDetailState;
}

export type TenantActionResult<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      error: string;
      category: TenantErrorCategory;
    };

export interface CreateTenantInput {
  fullName: string;
  phone?: string | null;
  alternatePhone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  notes?: string | null;
}

export interface UpdateTenantInput {
  tenantId: string;
  fullName: string;
  phone?: string | null;
  alternatePhone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  notes?: string | null;
}

export interface TenantDbRow {
  id: string;
  property_id: string;
  full_name: string;
  phone_e164: string | null;
  alternate_phone_e164: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone_e164: string | null;
  notes: string | null;
  status: TenantStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface TenantStayRow {
  id: string;
  property_id: string;
  tenant_id: string;
  bed_id: string;
  previous_stay_id: string | null;
  check_in_date: string;
  check_out_date: string | null;
  status: TenantStayStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface StayBedRow {
  id: string;
  property_id: string;
  room_id: string;
  bed_label: string;
}

export interface StayRoomRow {
  id: string;
  property_id: string;
  floor_id: string;
  room_label: string;
}

export interface StayFloorRow {
  id: string;
  property_id: string;
  building_id: string;
  floor_label: string;
}

export interface StayBuildingRow {
  id: string;
  property_id: string;
  name: string;
}

export type TenantPostgrestErrorLike =
  | Pick<PostgrestError, 'message' | 'code' | 'details' | 'hint'>
  | {
      message?: string;
      code?: string;
      details?: string | null;
      hint?: string | null;
      status?: number;
    };

export interface TenantQueryListResponse<Row> {
  data: Row[] | null;
  count?: number | null;
  error: TenantPostgrestErrorLike | null;
}

export interface TenantQuerySingleResponse<Row> {
  data: Row | null;
  error: TenantPostgrestErrorLike | null;
}

export interface ListTenantsPageParams {
  propertyId: string;
  searchQuery: string;
  filter: TenantDirectoryFilter;
  offset: number;
  limit: number;
  activeStayTenantIds?: readonly string[];
}

export interface CreateTenantDbPayload {
  propertyId: string;
  fullName: string;
  phoneE164: string | null;
  alternatePhoneE164: string | null;
  emergencyContactName: string | null;
  emergencyContactPhoneE164: string | null;
  notes: string | null;
}

export interface UpdateTenantDbPayload {
  propertyId: string;
  tenantId: string;
  fullName?: string;
  phoneE164?: string | null;
  alternatePhoneE164?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhoneE164?: string | null;
  notes?: string | null;
  status?: TenantStatus;
}

export interface TenantDbClientLike {
  listTenantsPage(
    params: ListTenantsPageParams
  ): Promise<TenantQueryListResponse<TenantDbRow>>;
  getTenantById(
    propertyId: string,
    tenantId: string
  ): Promise<TenantQuerySingleResponse<TenantDbRow>>;
  createTenant(
    payload: CreateTenantDbPayload
  ): Promise<TenantQuerySingleResponse<TenantDbRow>>;
  updateTenant(
    payload: UpdateTenantDbPayload
  ): Promise<TenantQuerySingleResponse<TenantDbRow>>;
  listActiveStaysForProperty(
    propertyId: string
  ): Promise<TenantQueryListResponse<TenantStayRow>>;
  listStaysForTenant(
    propertyId: string,
    tenantId: string
  ): Promise<TenantQueryListResponse<TenantStayRow>>;
  listBedLocations(
    propertyId: string,
    bedIds: readonly string[]
  ): Promise<
    TenantQueryListResponse<{
      bed: StayBedRow;
      room: StayRoomRow | null;
      floor: StayFloorRow | null;
      building: StayBuildingRow | null;
    }>
  >;
}

export type TenantClientResolverResult =
  | {
      ok: true;
      client: TenantDbClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };
