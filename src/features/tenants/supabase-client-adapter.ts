import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
  type TypedSupabaseClient,
} from '@/lib/supabase';

import type {
  StayBedRow,
  StayBuildingRow,
  StayFloorRow,
  StayRoomRow,
  TenantClientResolverResult,
  TenantDbClientLike,
  TenantDbRow,
  TenantStayRow,
} from './types';
import {
  extractSearchPhoneDigits,
  sanitizeTenantSearchTerm,
} from './validation';

const TENANT_COLUMNS =
  'id, property_id, full_name, phone_e164, alternate_phone_e164, emergency_contact_name, emergency_contact_phone_e164, notes, status, created_by, created_at, updated_at' as const;

const TENANT_STAY_COLUMNS =
  'id, property_id, tenant_id, bed_id, previous_stay_id, check_in_date, check_out_date, status, notes, created_at, updated_at' as const;

const BED_LOCATION_COLUMNS = 'id, property_id, room_id, bed_label' as const;
const ROOM_LOCATION_COLUMNS = 'id, property_id, floor_id, room_label' as const;
const FLOOR_LOCATION_COLUMNS =
  'id, property_id, building_id, floor_label' as const;
const BUILDING_LOCATION_COLUMNS = 'id, property_id, name' as const;

export function createTenantDbClientFromSupabase(
  supabase: TypedSupabaseClient
): TenantDbClientLike {
  return {
    async listTenantsPage({
      propertyId,
      searchQuery,
      filter,
      offset,
      limit,
      activeStayTenantIds,
    }) {
      if (filter === 'with_active_stay') {
        const ids = Array.from(new Set(activeStayTenantIds ?? []));
        if (ids.length === 0) {
          return { data: [], count: 0, error: null };
        }
      }

      let query = supabase
        .from('tenants')
        .select(TENANT_COLUMNS, { count: 'exact' })
        .eq('property_id', propertyId);

      if (filter === 'active') {
        query = query.eq('status', 'active');
      } else if (filter === 'archived') {
        query = query.eq('status', 'archived');
      } else if (filter === 'with_active_stay') {
        const ids = Array.from(new Set(activeStayTenantIds ?? []));
        query = query.in('id', ids);
      }

      const sanitized = sanitizeTenantSearchTerm(searchQuery);
      const phoneDigits = extractSearchPhoneDigits(searchQuery);
      if (sanitized && phoneDigits) {
        query = query.or(
          `full_name.ilike.%${sanitized}%,phone_e164.ilike.%${phoneDigits}%`
        );
      } else if (sanitized) {
        query = query.or(
          `full_name.ilike.%${sanitized}%,phone_e164.ilike.%${sanitized}%`
        );
      }

      const { data, count, error } = await query
        .order('status', { ascending: true })
        .order('full_name', { ascending: true })
        .order('id', { ascending: true })
        .range(offset, Math.max(offset, offset + limit - 1));

      return {
        data: (data ?? null) as TenantDbRow[] | null,
        count: typeof count === 'number' ? count : null,
        error,
      };
    },

    async getTenantById(propertyId, tenantId) {
      const { data, error } = await supabase
        .from('tenants')
        .select(TENANT_COLUMNS)
        .eq('id', tenantId)
        .eq('property_id', propertyId)
        .maybeSingle();

      return {
        data: (data ?? null) as TenantDbRow | null,
        error,
      };
    },

    async createTenant({
      propertyId,
      fullName,
      phoneE164,
      alternatePhoneE164,
      emergencyContactName,
      emergencyContactPhoneE164,
      notes,
    }) {
      const { data, error } = await supabase
        .from('tenants')
        .insert({
          property_id: propertyId,
          full_name: fullName,
          phone_e164: phoneE164,
          alternate_phone_e164: alternatePhoneE164,
          emergency_contact_name: emergencyContactName,
          emergency_contact_phone_e164: emergencyContactPhoneE164,
          notes,
        })
        .select(TENANT_COLUMNS)
        .single();

      return {
        data: (data ?? null) as TenantDbRow | null,
        error,
      };
    },

    async updateTenant({
      propertyId,
      tenantId,
      fullName,
      phoneE164,
      alternatePhoneE164,
      emergencyContactName,
      emergencyContactPhoneE164,
      notes,
      status,
    }) {
      const patch: {
        full_name?: string;
        phone_e164?: string | null;
        alternate_phone_e164?: string | null;
        emergency_contact_name?: string | null;
        emergency_contact_phone_e164?: string | null;
        notes?: string | null;
        status?: 'active' | 'archived';
      } = {};

      if (fullName !== undefined) {
        patch.full_name = fullName;
      }
      if (phoneE164 !== undefined) {
        patch.phone_e164 = phoneE164;
      }
      if (alternatePhoneE164 !== undefined) {
        patch.alternate_phone_e164 = alternatePhoneE164;
      }
      if (emergencyContactName !== undefined) {
        patch.emergency_contact_name = emergencyContactName;
      }
      if (emergencyContactPhoneE164 !== undefined) {
        patch.emergency_contact_phone_e164 = emergencyContactPhoneE164;
      }
      if (notes !== undefined) {
        patch.notes = notes;
      }
      if (status !== undefined) {
        patch.status = status;
      }

      const { data, error } = await supabase
        .from('tenants')
        .update(patch)
        .eq('id', tenantId)
        .eq('property_id', propertyId)
        .select(TENANT_COLUMNS)
        .single();

      return {
        data: (data ?? null) as TenantDbRow | null,
        error,
      };
    },

    async listActiveStaysForProperty(propertyId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(TENANT_STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('status', 'active');

      return {
        data: (data ?? null) as TenantStayRow[] | null,
        error,
      };
    },

    async listStaysForTenant(propertyId, tenantId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(TENANT_STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('tenant_id', tenantId)
        .order('check_in_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });

      return {
        data: (data ?? null) as TenantStayRow[] | null,
        error,
      };
    },

    async listBedLocations(propertyId, bedIds) {
      const uniqueBedIds = Array.from(new Set(bedIds.filter(Boolean)));
      if (uniqueBedIds.length === 0) {
        return { data: [], error: null };
      }

      const bedsRes = await supabase
        .from('beds')
        .select(BED_LOCATION_COLUMNS)
        .eq('property_id', propertyId)
        .in('id', uniqueBedIds);

      if (bedsRes.error) {
        return { data: null, error: bedsRes.error };
      }

      const beds = ((bedsRes.data ?? []) as StayBedRow[]).filter(
        (b) => b.property_id === propertyId
      );
      if (beds.length === 0) {
        return { data: [], error: null };
      }

      const roomIds = Array.from(new Set(beds.map((b) => b.room_id)));
      const roomsRes = await supabase
        .from('rooms')
        .select(ROOM_LOCATION_COLUMNS)
        .eq('property_id', propertyId)
        .in('id', roomIds);

      if (roomsRes.error) {
        return { data: null, error: roomsRes.error };
      }

      const rooms = ((roomsRes.data ?? []) as StayRoomRow[]).filter(
        (r) => r.property_id === propertyId
      );
      const roomById = new Map(rooms.map((r) => [r.id, r]));

      const floorIds = Array.from(new Set(rooms.map((r) => r.floor_id)));
      const floorsRes =
        floorIds.length > 0
          ? await supabase
              .from('floors')
              .select(FLOOR_LOCATION_COLUMNS)
              .eq('property_id', propertyId)
              .in('id', floorIds)
          : { data: [] as StayFloorRow[], error: null };

      if (floorsRes.error) {
        return { data: null, error: floorsRes.error };
      }

      const floors = ((floorsRes.data ?? []) as StayFloorRow[]).filter(
        (f) => f.property_id === propertyId
      );
      const floorById = new Map(floors.map((f) => [f.id, f]));

      const buildingIds = Array.from(new Set(floors.map((f) => f.building_id)));
      const buildingsRes =
        buildingIds.length > 0
          ? await supabase
              .from('buildings')
              .select(BUILDING_LOCATION_COLUMNS)
              .eq('property_id', propertyId)
              .in('id', buildingIds)
          : { data: [] as StayBuildingRow[], error: null };

      if (buildingsRes.error) {
        return { data: null, error: buildingsRes.error };
      }

      const buildings = ((buildingsRes.data ?? []) as StayBuildingRow[]).filter(
        (b) => b.property_id === propertyId
      );
      const buildingById = new Map(buildings.map((b) => [b.id, b]));

      const resolved = beds.map((bed) => {
        const room = roomById.get(bed.room_id) ?? null;
        const floor = room ? floorById.get(room.floor_id) ?? null : null;
        const building = floor
          ? buildingById.get(floor.building_id) ?? null
          : null;
        return { bed, room, floor, building };
      });

      return { data: resolved, error: null };
    },
  };
}

export function resolveSingletonTenantClient(): TenantClientResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new SupabaseConfigurationError(
        initResult.message,
        initResult.issues
      ),
      message: initResult.message,
    };
  }

  return {
    ok: true,
    client: createTenantDbClientFromSupabase(initResult.client),
  };
}
