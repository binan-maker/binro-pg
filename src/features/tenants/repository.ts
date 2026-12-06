import { classifyAndMapTenantError } from './errors';
import type {
  TenantDbClientLike,
  TenantDbRow,
  TenantDirectoryFilter,
  TenantDirectoryItem,
  TenantRecord,
  TenantStayAvailabilityStatus,
  TenantStayLocation,
  TenantStayRecord,
  TenantStayRow,
} from './types';

export const DEFAULT_TENANT_PAGE_SIZE = 25;

function assertPropertyId(propertyId: string): string {
  const trimmed = propertyId.trim();
  if (!trimmed) {
    throw new Error('Active property identifier is required.');
  }
  return trimmed;
}

export function mapTenantRow(row: TenantDbRow): TenantRecord {
  return {
    id: row.id,
    propertyId: row.property_id,
    fullName: row.full_name,
    phoneE164: row.phone_e164,
    alternatePhoneE164: row.alternate_phone_e164,
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhoneE164: row.emergency_contact_phone_e164,
    notes: row.notes,
    status: row.status === 'archived' ? 'archived' : 'active',
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapStayRow(
  row: TenantStayRow,
  location: TenantStayLocation | null
): TenantStayRecord {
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    location,
  };
}

export function sortTenantsDeterministically(
  tenants: readonly TenantRecord[]
): TenantRecord[] {
  return [...tenants].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'active' ? -1 : 1;
    }
    const nameDiff = a.fullName.localeCompare(b.fullName, 'en-IN', {
      sensitivity: 'base',
    });
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return a.id.localeCompare(b.id);
  });
}

export function sortTenantStaysDeterministically(
  stays: readonly TenantStayRecord[]
): TenantStayRecord[] {
  return [...stays].sort((a, b) => {
    if (a.status !== b.status) {
      if (a.status === 'active') return -1;
      if (b.status === 'active') return 1;
    }
    const dateDiff = b.checkInDate.localeCompare(a.checkInDate);
    if (dateDiff !== 0) {
      return dateDiff;
    }
    const createdDiff = b.createdAt.localeCompare(a.createdAt);
    if (createdDiff !== 0) {
      return createdDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

async function resolveBedLocationMap(
  client: TenantDbClientLike,
  propertyId: string,
  stays: readonly TenantStayRow[]
): Promise<Map<string, TenantStayLocation>> {
  const bedIds = Array.from(new Set(stays.map((s) => s.bed_id).filter(Boolean)));
  const locationMap = new Map<string, TenantStayLocation>();
  if (bedIds.length === 0) {
    return locationMap;
  }

  const res = await client.listBedLocations(propertyId, bedIds);
  if (res.error || !res.data) {
    return locationMap;
  }

  for (const item of res.data) {
    if (
      item.bed.property_id !== propertyId ||
      !item.room ||
      item.room.property_id !== propertyId ||
      !item.floor ||
      item.floor.property_id !== propertyId ||
      !item.building ||
      item.building.property_id !== propertyId
    ) {
      continue;
    }

    locationMap.set(item.bed.id, {
      bedId: item.bed.id,
      bedLabel: item.bed.bed_label,
      roomId: item.room.id,
      roomLabel: item.room.room_label,
      floorId: item.floor.id,
      floorLabel: item.floor.floor_label,
      buildingId: item.building.id,
      buildingName: item.building.name,
    });
  }

  return locationMap;
}

export interface FetchTenantDirectoryPageResult {
  items: TenantDirectoryItem[];
  totalCount: number | null;
  hasMore: boolean;
  stayStatus: TenantStayAvailabilityStatus;
  stayError: string | null;
}

export async function fetchTenantDirectoryPage(
  client: TenantDbClientLike,
  params: {
    propertyId: string;
    searchQuery: string;
    filter: TenantDirectoryFilter;
    offset: number;
    limit?: number;
  }
): Promise<FetchTenantDirectoryPageResult> {
  const scopedPropertyId = assertPropertyId(params.propertyId);
  const limit = params.limit ?? DEFAULT_TENANT_PAGE_SIZE;

  // When filtering specifically by active stays, stay lookup is required first
  // and must fail closed if stay data cannot be loaded.
  if (params.filter === 'with_active_stay') {
    const staysRes = await client.listActiveStaysForProperty(scopedPropertyId);
    if (staysRes.error) {
      throw staysRes.error;
    }

    const activeStayRows = (staysRes.data ?? []).filter(
      (row) =>
        row.property_id === scopedPropertyId && row.status === 'active'
    );
    const activeTenantIds = Array.from(
      new Set(activeStayRows.map((row) => row.tenant_id))
    );

    const tenantsRes = await client.listTenantsPage({
      propertyId: scopedPropertyId,
      searchQuery: params.searchQuery,
      filter: params.filter,
      offset: params.offset,
      limit,
      activeStayTenantIds: activeTenantIds,
    });

    if (tenantsRes.error) {
      throw tenantsRes.error;
    }

    const tenants = (tenantsRes.data ?? [])
      .filter((row) => row.property_id === scopedPropertyId)
      .map(mapTenantRow);
    const loadedTenantIds = new Set(tenants.map((t) => t.id));
    const relevantStays = activeStayRows.filter((s) =>
      loadedTenantIds.has(s.tenant_id)
    );
    const locationMap = await resolveBedLocationMap(
      client,
      scopedPropertyId,
      relevantStays
    );

    const activeStayByTenant = new Map<string, TenantStayRecord>();
    for (const stayRow of relevantStays) {
      activeStayByTenant.set(
        stayRow.tenant_id,
        mapStayRow(stayRow, locationMap.get(stayRow.bed_id) ?? null)
      );
    }

    const items: TenantDirectoryItem[] = tenants.map((tenant) => ({
      tenant,
      activeStay: activeStayByTenant.get(tenant.id) ?? null,
      stayStatus: 'ready',
    }));

    const totalCount =
      typeof tenantsRes.count === 'number' ? tenantsRes.count : null;
    const loadedEnd = params.offset + items.length;
    const hasMore =
      totalCount !== null ? loadedEnd < totalCount : items.length >= limit;

    return {
      items,
      totalCount,
      hasMore,
      stayStatus: 'ready',
      stayError: null,
    };
  }

  const [tenantsRes, staysRes] = await Promise.all([
    client.listTenantsPage({
      propertyId: scopedPropertyId,
      searchQuery: params.searchQuery,
      filter: params.filter,
      offset: params.offset,
      limit,
    }),
    client.listActiveStaysForProperty(scopedPropertyId),
  ]);

  if (tenantsRes.error) {
    throw tenantsRes.error;
  }

  const tenants = (tenantsRes.data ?? [])
    .filter((row) => row.property_id === scopedPropertyId)
    .map(mapTenantRow);

  const totalCount =
    typeof tenantsRes.count === 'number' ? tenantsRes.count : null;
  const loadedEnd = params.offset + tenants.length;
  const hasMore =
    totalCount !== null ? loadedEnd < totalCount : tenants.length >= limit;

  if (staysRes.error) {
    const mapped = classifyAndMapTenantError(staysRes.error, 'load_stays');
    return {
      items: tenants.map((tenant) => ({
        tenant,
        activeStay: null,
        stayStatus: 'unavailable',
      })),
      totalCount,
      hasMore,
      stayStatus: 'unavailable',
      stayError: mapped.message,
    };
  }

  const loadedTenantIds = new Set(tenants.map((t) => t.id));
  const relevantStays = (staysRes.data ?? []).filter(
    (row) =>
      row.property_id === scopedPropertyId &&
      row.status === 'active' &&
      loadedTenantIds.has(row.tenant_id)
  );

  const locationMap = await resolveBedLocationMap(
    client,
    scopedPropertyId,
    relevantStays
  );

  const activeStayByTenant = new Map<string, TenantStayRecord>();
  for (const stayRow of relevantStays) {
    activeStayByTenant.set(
      stayRow.tenant_id,
      mapStayRow(stayRow, locationMap.get(stayRow.bed_id) ?? null)
    );
  }

  return {
    items: tenants.map((tenant) => ({
      tenant,
      activeStay: activeStayByTenant.get(tenant.id) ?? null,
      stayStatus: 'ready',
    })),
    totalCount,
    hasMore,
    stayStatus: 'ready',
    stayError: null,
  };
}

export type FetchTenantDetailResult =
  | {
      found: false;
    }
  | {
      found: true;
      tenant: TenantRecord;
      stays: TenantStayRecord[];
      activeStay: TenantStayRecord | null;
      stayStatus: TenantStayAvailabilityStatus;
      stayError: string | null;
    };

export async function fetchTenantDetail(
  client: TenantDbClientLike,
  propertyId: string,
  tenantId: string
): Promise<FetchTenantDetailResult> {
  const scopedPropertyId = assertPropertyId(propertyId);
  const scopedTenantId = tenantId.trim();
  if (!scopedTenantId) {
    return { found: false };
  }

  const [tenantRes, staysRes] = await Promise.all([
    client.getTenantById(scopedPropertyId, scopedTenantId),
    client.listStaysForTenant(scopedPropertyId, scopedTenantId),
  ]);

  if (tenantRes.error) {
    throw tenantRes.error;
  }

  if (
    !tenantRes.data ||
    tenantRes.data.property_id !== scopedPropertyId ||
    tenantRes.data.id !== scopedTenantId
  ) {
    return { found: false };
  }

  const tenant = mapTenantRow(tenantRes.data);

  if (staysRes.error) {
    const mapped = classifyAndMapTenantError(staysRes.error, 'load_stays');
    return {
      found: true,
      tenant,
      stays: [],
      activeStay: null,
      stayStatus: 'unavailable',
      stayError: mapped.message,
    };
  }

  const stayRows = (staysRes.data ?? []).filter(
    (row) =>
      row.property_id === scopedPropertyId && row.tenant_id === tenant.id
  );
  const locationMap = await resolveBedLocationMap(
    client,
    scopedPropertyId,
    stayRows
  );

  const stays = sortTenantStaysDeterministically(
    stayRows.map((row) => mapStayRow(row, locationMap.get(row.bed_id) ?? null))
  );
  const activeStay = stays.find((s) => s.status === 'active') ?? null;

  return {
    found: true,
    tenant,
    stays,
    activeStay,
    stayStatus: 'ready',
    stayError: null,
  };
}

export function formatStayLocationLabel(
  location: TenantStayLocation | null
): string {
  if (!location) {
    return 'Assigned Bed';
  }
  return `${location.buildingName} · ${location.floorLabel} · Room ${location.roomLabel} · ${location.bedLabel}`;
}
