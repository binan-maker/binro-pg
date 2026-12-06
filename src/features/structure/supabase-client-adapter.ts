import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
  type TypedSupabaseClient,
} from '@/lib/supabase';

import type {
  BedDbRow,
  BuildingDbRow,
  FloorDbRow,
  RoomDbRow,
  StructureClientResolverResult,
  StructureDbClientLike,
  TenantOccupantDbRow,
  TenantStayDbRow,
} from './types';

const BUILDING_COLUMNS =
  'id, property_id, name, is_active, created_by, created_at, updated_at' as const;
const FLOOR_COLUMNS =
  'id, property_id, building_id, floor_label, sort_order, is_active, created_by, created_at, updated_at' as const;
const ROOM_COLUMNS =
  'id, property_id, floor_id, room_label, is_active, created_by, created_at, updated_at' as const;
const BED_COLUMNS =
  'id, property_id, room_id, bed_label, is_active, created_by, created_at, updated_at' as const;
const ACTIVE_STAY_COLUMNS =
  'id, property_id, tenant_id, bed_id, check_in_date, status' as const;
const TENANT_OCCUPANT_COLUMNS =
  'id, property_id, full_name, phone_e164, status' as const;

export function createStructureDbClientFromSupabase(
  supabase: TypedSupabaseClient
): StructureDbClientLike {
  return {
    async listBuildings(propertyId) {
      const { data, error } = await supabase
        .from('buildings')
        .select(BUILDING_COLUMNS)
        .eq('property_id', propertyId)
        .order('name', { ascending: true })
        .order('id', { ascending: true });
      return { data: (data ?? null) as BuildingDbRow[] | null, error };
    },

    async createBuilding({ propertyId, name }) {
      const { data, error } = await supabase
        .from('buildings')
        .insert({
          property_id: propertyId,
          name,
        })
        .select(BUILDING_COLUMNS)
        .single();
      return { data: (data ?? null) as BuildingDbRow | null, error };
    },

    async updateBuilding({ propertyId, buildingId, name, isActive }) {
      const patch: { name?: string; is_active?: boolean } = {};
      if (name !== undefined) {
        patch.name = name;
      }
      if (isActive !== undefined) {
        patch.is_active = isActive;
      }
      const { data, error } = await supabase
        .from('buildings')
        .update(patch)
        .eq('id', buildingId)
        .eq('property_id', propertyId)
        .select(BUILDING_COLUMNS)
        .single();
      return { data: (data ?? null) as BuildingDbRow | null, error };
    },

    async listFloors(propertyId) {
      const { data, error } = await supabase
        .from('floors')
        .select(FLOOR_COLUMNS)
        .eq('property_id', propertyId)
        .order('sort_order', { ascending: true })
        .order('floor_label', { ascending: true })
        .order('id', { ascending: true });
      return { data: (data ?? null) as FloorDbRow[] | null, error };
    },

    async createFloor({ propertyId, buildingId, floorLabel, sortOrder }) {
      const { data, error } = await supabase
        .from('floors')
        .insert({
          property_id: propertyId,
          building_id: buildingId,
          floor_label: floorLabel,
          sort_order: sortOrder,
        })
        .select(FLOOR_COLUMNS)
        .single();
      return { data: (data ?? null) as FloorDbRow | null, error };
    },

    async updateFloor({
      propertyId,
      floorId,
      buildingId,
      floorLabel,
      sortOrder,
      isActive,
    }) {
      const patch: {
        building_id?: string;
        floor_label?: string;
        sort_order?: number;
        is_active?: boolean;
      } = {};
      if (buildingId !== undefined) {
        patch.building_id = buildingId;
      }
      if (floorLabel !== undefined) {
        patch.floor_label = floorLabel;
      }
      if (sortOrder !== undefined) {
        patch.sort_order = sortOrder;
      }
      if (isActive !== undefined) {
        patch.is_active = isActive;
      }
      const { data, error } = await supabase
        .from('floors')
        .update(patch)
        .eq('id', floorId)
        .eq('property_id', propertyId)
        .select(FLOOR_COLUMNS)
        .single();
      return { data: (data ?? null) as FloorDbRow | null, error };
    },

    async listRooms(propertyId) {
      const { data, error } = await supabase
        .from('rooms')
        .select(ROOM_COLUMNS)
        .eq('property_id', propertyId)
        .order('room_label', { ascending: true })
        .order('id', { ascending: true });
      return { data: (data ?? null) as RoomDbRow[] | null, error };
    },

    async createRoom({ propertyId, floorId, roomLabel }) {
      const { data, error } = await supabase
        .from('rooms')
        .insert({
          property_id: propertyId,
          floor_id: floorId,
          room_label: roomLabel,
        })
        .select(ROOM_COLUMNS)
        .single();
      return { data: (data ?? null) as RoomDbRow | null, error };
    },

    async updateRoom({ propertyId, roomId, floorId, roomLabel, isActive }) {
      const patch: {
        floor_id?: string;
        room_label?: string;
        is_active?: boolean;
      } = {};
      if (floorId !== undefined) {
        patch.floor_id = floorId;
      }
      if (roomLabel !== undefined) {
        patch.room_label = roomLabel;
      }
      if (isActive !== undefined) {
        patch.is_active = isActive;
      }
      const { data, error } = await supabase
        .from('rooms')
        .update(patch)
        .eq('id', roomId)
        .eq('property_id', propertyId)
        .select(ROOM_COLUMNS)
        .single();
      return { data: (data ?? null) as RoomDbRow | null, error };
    },

    async listBeds(propertyId) {
      const { data, error } = await supabase
        .from('beds')
        .select(BED_COLUMNS)
        .eq('property_id', propertyId)
        .order('bed_label', { ascending: true })
        .order('id', { ascending: true });
      return { data: (data ?? null) as BedDbRow[] | null, error };
    },

    async createBeds({ propertyId, roomId, bedLabels }) {
      const rows = bedLabels.map((bedLabel) => ({
        property_id: propertyId,
        room_id: roomId,
        bed_label: bedLabel,
      }));
      const { data, error } = await supabase
        .from('beds')
        .insert(rows)
        .select(BED_COLUMNS);
      return { data: (data ?? null) as BedDbRow[] | null, error };
    },

    async updateBed({ propertyId, bedId, roomId, bedLabel, isActive }) {
      const patch: {
        room_id?: string;
        bed_label?: string;
        is_active?: boolean;
      } = {};
      if (roomId !== undefined) {
        patch.room_id = roomId;
      }
      if (bedLabel !== undefined) {
        patch.bed_label = bedLabel;
      }
      if (isActive !== undefined) {
        patch.is_active = isActive;
      }
      const { data, error } = await supabase
        .from('beds')
        .update(patch)
        .eq('id', bedId)
        .eq('property_id', propertyId)
        .select(BED_COLUMNS)
        .single();
      return { data: (data ?? null) as BedDbRow | null, error };
    },

    async listActiveStays(propertyId) {
      const { data, error } = await supabase
        .from('tenant_stays')
        .select(ACTIVE_STAY_COLUMNS)
        .eq('property_id', propertyId)
        .eq('status', 'active');
      return { data: (data ?? null) as TenantStayDbRow[] | null, error };
    },

    async listTenantsByIds(propertyId, tenantIds) {
      if (tenantIds.length === 0) {
        return { data: [], error: null };
      }
      const { data, error } = await supabase
        .from('tenants')
        .select(TENANT_OCCUPANT_COLUMNS)
        .eq('property_id', propertyId)
        .in('id', [...tenantIds]);
      return { data: (data ?? null) as TenantOccupantDbRow[] | null, error };
    },
  };
}

export function resolveSingletonStructureClient(): StructureClientResolverResult {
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
    client: createStructureDbClientFromSupabase(initResult.client),
  };
}
