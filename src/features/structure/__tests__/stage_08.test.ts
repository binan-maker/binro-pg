/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import {
  evaluateRouteNavigation,
  type RoutingSnapshotInput,
} from '@/features/access/route-guards';
import { SupabaseConfigurationError } from '@/lib/supabase/types';

import { classifyAndMapStructureError } from '../errors';
import {
  computeBuildingSummary,
  computeFloorSummary,
  computePropertyStructureSummary,
  computeRoomSummary,
  resolveBedViewModelsForRoom,
} from '../occupancy';
import { fetchPropertyStructure } from '../repository';
import { StructureProviderBase, useStructure } from '../structure-context-core';
import { createStructureController } from '../structure-controller';
import type {
  BedDbRow,
  BuildingDbRow,
  FloorDbRow,
  RoomDbRow,
  StructureDbClientLike,
  StructureQueryListResponse,
  StructureQuerySingleResponse,
  TenantOccupantDbRow,
  TenantStayDbRow,
} from '../types';
import {
  validateBedInput,
  validateBuildingInput,
  validateFloorInput,
  validateRoomCapacityCount,
  validateRoomInput,
} from '../validation';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface MockStructureDbState {
  buildings: BuildingDbRow[];
  floors: FloorDbRow[];
  rooms: RoomDbRow[];
  beds: BedDbRow[];
  stays: TenantStayDbRow[];
  tenants: TenantOccupantDbRow[];
  listBuildingsOverride?: (
    propertyId: string
  ) => Promise<StructureQueryListResponse<BuildingDbRow>>;
  createBuildingOverride?: (input: {
    propertyId: string;
    name: string;
  }) => Promise<StructureQuerySingleResponse<BuildingDbRow>>;
  updateBuildingOverride?: (input: {
    propertyId: string;
    buildingId: string;
    name?: string;
    isActive?: boolean;
  }) => Promise<StructureQuerySingleResponse<BuildingDbRow>>;
  createFloorOverride?: (input: {
    propertyId: string;
    buildingId: string;
    floorLabel: string;
    sortOrder: number;
  }) => Promise<StructureQuerySingleResponse<FloorDbRow>>;
  updateFloorOverride?: (input: {
    propertyId: string;
    floorId: string;
    buildingId?: string;
    floorLabel?: string;
    sortOrder?: number;
    isActive?: boolean;
  }) => Promise<StructureQuerySingleResponse<FloorDbRow>>;
  createRoomOverride?: (input: {
    propertyId: string;
    floorId: string;
    roomLabel: string;
  }) => Promise<StructureQuerySingleResponse<RoomDbRow>>;
  updateRoomOverride?: (input: {
    propertyId: string;
    roomId: string;
    floorId?: string;
    roomLabel?: string;
    isActive?: boolean;
  }) => Promise<StructureQuerySingleResponse<RoomDbRow>>;
  createBedsOverride?: (input: {
    propertyId: string;
    roomId: string;
    bedLabels: readonly string[];
  }) => Promise<StructureQueryListResponse<BedDbRow>>;
  updateBedOverride?: (input: {
    propertyId: string;
    bedId: string;
    roomId?: string;
    bedLabel?: string;
    isActive?: boolean;
  }) => Promise<StructureQuerySingleResponse<BedDbRow>>;
  staysError?: StructureQueryListResponse<TenantStayDbRow>['error'];
  tenantsError?: StructureQueryListResponse<TenantOccupantDbRow>['error'];
}

function createMockStructureDb(
  initial: Partial<MockStructureDbState> = {}
): {
  state: MockStructureDbState;
  client: StructureDbClientLike;
  callCounts: {
    listBuildings: number;
    createBuilding: number;
    updateBuilding: number;
    createFloor: number;
    updateFloor: number;
    createRoom: number;
    updateRoom: number;
    createBeds: number;
    updateBed: number;
  };
} {
  let seq = 100;
  const nextId = (prefix: string) => {
    seq += 1;
    return `${prefix}-${seq}`;
  };
  const now = '2026-12-05T08:00:00.000Z';

  const state: MockStructureDbState = {
    buildings: [...(initial.buildings ?? [])],
    floors: [...(initial.floors ?? [])],
    rooms: [...(initial.rooms ?? [])],
    beds: [...(initial.beds ?? [])],
    stays: [...(initial.stays ?? [])],
    tenants: [...(initial.tenants ?? [])],
    listBuildingsOverride: initial.listBuildingsOverride,
    createBuildingOverride: initial.createBuildingOverride,
    updateBuildingOverride: initial.updateBuildingOverride,
    createFloorOverride: initial.createFloorOverride,
    updateFloorOverride: initial.updateFloorOverride,
    createRoomOverride: initial.createRoomOverride,
    updateRoomOverride: initial.updateRoomOverride,
    createBedsOverride: initial.createBedsOverride,
    updateBedOverride: initial.updateBedOverride,
    staysError: initial.staysError,
    tenantsError: initial.tenantsError,
  };

  const callCounts = {
    listBuildings: 0,
    createBuilding: 0,
    updateBuilding: 0,
    createFloor: 0,
    updateFloor: 0,
    createRoom: 0,
    updateRoom: 0,
    createBeds: 0,
    updateBed: 0,
  };

  const client: StructureDbClientLike = {
    async listBuildings(propertyId) {
      callCounts.listBuildings += 1;
      if (state.listBuildingsOverride) {
        return state.listBuildingsOverride(propertyId);
      }
      return {
        data: state.buildings.filter((b) => b.property_id === propertyId),
        error: null,
      };
    },
    async createBuilding(input) {
      callCounts.createBuilding += 1;
      if (state.createBuildingOverride) {
        return state.createBuildingOverride(input);
      }
      const trimmed = input.name.trim();
      const dup = state.buildings.find(
        (b) =>
          b.property_id === input.propertyId &&
          b.name.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (dup) {
        return {
          data: null,
          error: {
            code: '23505',
            message: 'duplicate key value violates unique constraint buildings_property_lower_name_uidx',
          },
        };
      }
      const created: BuildingDbRow = {
        id: nextId('bld'),
        property_id: input.propertyId,
        name: trimmed,
        is_active: true,
        created_by: 'owner-1',
        created_at: now,
        updated_at: now,
      };
      state.buildings.push(created);
      return { data: created, error: null };
    },
    async updateBuilding(input) {
      callCounts.updateBuilding += 1;
      if (state.updateBuildingOverride) {
        return state.updateBuildingOverride(input);
      }
      const row = state.buildings.find(
        (b) => b.id === input.buildingId && b.property_id === input.propertyId
      );
      if (!row) {
        return {
          data: null,
          error: { code: '42501', message: 'row-level security violation' },
        };
      }
      if (input.name !== undefined) {
        const trimmed = input.name.trim();
        const dup = state.buildings.find(
          (b) =>
            b.id !== row.id &&
            b.property_id === input.propertyId &&
            b.name.trim().toLowerCase() === trimmed.toLowerCase()
        );
        if (dup) {
          return {
            data: null,
            error: {
              code: '23505',
              message: 'buildings_property_lower_name_uidx',
            },
          };
        }
        row.name = trimmed;
      }
      if (input.isActive !== undefined) {
        row.is_active = input.isActive;
      }
      row.updated_at = now;
      return { data: { ...row }, error: null };
    },

    async listFloors(propertyId) {
      return {
        data: state.floors.filter((f) => f.property_id === propertyId),
        error: null,
      };
    },
    async createFloor(input) {
      callCounts.createFloor += 1;
      if (state.createFloorOverride) {
        return state.createFloorOverride(input);
      }
      const building = state.buildings.find(
        (b) => b.id === input.buildingId && b.property_id === input.propertyId
      );
      if (!building || !building.is_active) {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'cannot create floor in inactive building',
          },
        };
      }
      const created: FloorDbRow = {
        id: nextId('flr'),
        property_id: input.propertyId,
        building_id: input.buildingId,
        floor_label: input.floorLabel.trim(),
        sort_order: input.sortOrder,
        is_active: true,
        created_by: 'owner-1',
        created_at: now,
        updated_at: now,
      };
      state.floors.push(created);
      return { data: created, error: null };
    },
    async updateFloor(input) {
      callCounts.updateFloor += 1;
      if (state.updateFloorOverride) {
        return state.updateFloorOverride(input);
      }
      const row = state.floors.find(
        (f) => f.id === input.floorId && f.property_id === input.propertyId
      );
      if (!row) {
        return { data: null, error: { code: '42501', message: 'not accessible' } };
      }
      if (input.buildingId !== undefined && input.buildingId !== row.building_id) {
        const hasStay = state.stays.some((s) => {
          if (s.status !== 'active') return false;
          const bed = state.beds.find((b) => b.id === s.bed_id);
          const room = bed ? state.rooms.find((r) => r.id === bed.room_id) : null;
          return room?.floor_id === row.id;
        });
        if (hasStay) {
          return {
            data: null,
            error: {
              code: '23514',
              message:
                'Cannot move a floor to another building while it contains a bed with an active stay',
            },
          };
        }
        row.building_id = input.buildingId;
      }
      if (input.floorLabel !== undefined) row.floor_label = input.floorLabel.trim();
      if (input.sortOrder !== undefined) row.sort_order = input.sortOrder;
      if (input.isActive !== undefined) row.is_active = input.isActive;
      return { data: { ...row }, error: null };
    },

    async listRooms(propertyId) {
      return {
        data: state.rooms.filter((r) => r.property_id === propertyId),
        error: null,
      };
    },
    async createRoom(input) {
      callCounts.createRoom += 1;
      if (state.createRoomOverride) {
        return state.createRoomOverride(input);
      }
      const created: RoomDbRow = {
        id: nextId('rm'),
        property_id: input.propertyId,
        floor_id: input.floorId,
        room_label: input.roomLabel.trim(),
        is_active: true,
        created_by: 'owner-1',
        created_at: now,
        updated_at: now,
      };
      state.rooms.push(created);
      return { data: created, error: null };
    },
    async updateRoom(input) {
      callCounts.updateRoom += 1;
      if (state.updateRoomOverride) {
        return state.updateRoomOverride(input);
      }
      const row = state.rooms.find(
        (r) => r.id === input.roomId && r.property_id === input.propertyId
      );
      if (!row) {
        return { data: null, error: { code: '42501', message: 'not accessible' } };
      }
      if (input.floorId !== undefined) row.floor_id = input.floorId;
      if (input.roomLabel !== undefined) row.room_label = input.roomLabel.trim();
      if (input.isActive !== undefined) row.is_active = input.isActive;
      return { data: { ...row }, error: null };
    },

    async listBeds(propertyId) {
      return {
        data: state.beds.filter((b) => b.property_id === propertyId),
        error: null,
      };
    },
    async createBeds(input) {
      callCounts.createBeds += 1;
      if (state.createBedsOverride) {
        return state.createBedsOverride(input);
      }
      const createdRows: BedDbRow[] = input.bedLabels.map((label) => ({
        id: nextId('bed'),
        property_id: input.propertyId,
        room_id: input.roomId,
        bed_label: label.trim(),
        is_active: true,
        created_by: 'owner-1',
        created_at: now,
        updated_at: now,
      }));
      state.beds.push(...createdRows);
      return { data: createdRows, error: null };
    },
    async updateBed(input) {
      callCounts.updateBed += 1;
      if (state.updateBedOverride) {
        return state.updateBedOverride(input);
      }
      const row = state.beds.find(
        (b) => b.id === input.bedId && b.property_id === input.propertyId
      );
      if (!row) {
        return { data: null, error: { code: '42501', message: 'not accessible' } };
      }
      if (input.isActive === false) {
        const hasStay = state.stays.some(
          (s) => s.bed_id === row.id && s.status === 'active'
        );
        if (hasStay) {
          return {
            data: null,
            error: {
              code: '23514',
              message: 'Cannot deactivate a bed that has an active stay',
            },
          };
        }
      }
      if (input.roomId !== undefined && input.roomId !== row.room_id) {
        const hasStay = state.stays.some(
          (s) => s.bed_id === row.id && s.status === 'active'
        );
        if (hasStay) {
          return {
            data: null,
            error: {
              code: '23514',
              message:
                'Cannot move a bed to another room while it has an active stay',
            },
          };
        }
        row.room_id = input.roomId;
      }
      if (input.bedLabel !== undefined) row.bed_label = input.bedLabel.trim();
      if (input.isActive !== undefined) row.is_active = input.isActive;
      return { data: { ...row }, error: null };
    },

    async listActiveStays(propertyId) {
      if (state.staysError) {
        return { data: null, error: state.staysError };
      }
      return {
        data: state.stays.filter(
          (s) => s.property_id === propertyId && s.status === 'active'
        ),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      if (state.tenantsError) {
        return { data: null, error: state.tenantsError };
      }
      return {
        data: state.tenants.filter(
          (t) => t.property_id === propertyId && tenantIds.includes(t.id)
        ),
        error: null,
      };
    },
  };

  return { state, client, callCounts };
}

function seedBaselinePropertyData(): Partial<MockStructureDbState> {
  const ts = '2026-12-01T00:00:00.000Z';
  return {
    buildings: [
      {
        id: 'b-1',
        property_id: 'prop-1',
        name: 'Main Block',
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'b-2',
        property_id: 'prop-1',
        name: 'Annex Block',
        is_active: false,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'b-other',
        property_id: 'prop-2',
        name: 'Foreign PG Building',
        is_active: true,
        created_by: 'owner-2',
        created_at: ts,
        updated_at: ts,
      },
    ],
    floors: [
      {
        id: 'f-1',
        property_id: 'prop-1',
        building_id: 'b-1',
        floor_label: 'Ground Floor',
        sort_order: 0,
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'f-2',
        property_id: 'prop-1',
        building_id: 'b-1',
        floor_label: 'First Floor',
        sort_order: 1,
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'f-annex',
        property_id: 'prop-1',
        building_id: 'b-2',
        floor_label: 'Annex Ground',
        sort_order: 0,
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'f-other',
        property_id: 'prop-2',
        building_id: 'b-other',
        floor_label: 'Foreign Floor',
        sort_order: 0,
        is_active: true,
        created_by: 'owner-2',
        created_at: ts,
        updated_at: ts,
      },
    ],
    rooms: [
      {
        id: 'r-101',
        property_id: 'prop-1',
        floor_id: 'f-1',
        room_label: '101',
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'r-annex-1',
        property_id: 'prop-1',
        floor_id: 'f-annex',
        room_label: 'A-01',
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
    ],
    beds: [
      {
        id: 'bed-1',
        property_id: 'prop-1',
        room_id: 'r-101',
        bed_label: 'Bed 1',
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'bed-2',
        property_id: 'prop-1',
        room_id: 'r-101',
        bed_label: 'Bed 2',
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'bed-3',
        property_id: 'prop-1',
        room_id: 'r-101',
        bed_label: 'Bed 3',
        is_active: false,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
      {
        id: 'bed-annex-1',
        property_id: 'prop-1',
        room_id: 'r-annex-1',
        bed_label: 'Bed 1',
        is_active: true,
        created_by: 'owner-1',
        created_at: ts,
        updated_at: ts,
      },
    ],
    stays: [
      {
        id: 'stay-1',
        property_id: 'prop-1',
        tenant_id: 'ten-1',
        bed_id: 'bed-1',
        check_in_date: '2026-11-15',
        status: 'active',
      },
    ],
    tenants: [
      {
        id: 'ten-1',
        property_id: 'prop-1',
        full_name: 'Karthik Rao',
        phone_e164: '+919876543210',
        status: 'active',
      },
    ],
  };
}

describe('Stage 08 Test 1 & 7: Property Scoping & Occupancy Derivation', () => {
  it('loads buildings/floors/rooms/beds strictly scoped to propertyId and discards leaked cross-property rows', async () => {
    const seeded = seedBaselinePropertyData();
    const { client } = createMockStructureDb({
      ...seeded,
      // Simulate server returning leaked cross-property building alongside prop-1 buildings
      listBuildingsOverride: async () => ({
        data: seeded.buildings ?? [],
        error: null,
      }),
    });

    const result = await fetchPropertyStructure(client, 'prop-1');
    assert.equal(result.buildings.length, 2);
    assert.ok(result.buildings.every((b) => b.propertyId === 'prop-1'));
    assert.ok(result.floors.every((f) => f.propertyId === 'prop-1'));
    assert.ok(result.rooms.every((r) => r.propertyId === 'prop-1'));
    assert.ok(result.beds.every((b) => b.propertyId === 'prop-1'));
    assert.equal(result.occupancyStatus, 'ready');
    assert.equal(result.activeStays.length, 1);
    assert.equal(result.activeStays[0]?.tenantName, 'Karthik Rao');
  });

  it('derives available, occupied, inactive, and unavailable (inactive parent) bed states accurately', async () => {
    const { client } = createMockStructureDb(seedBaselinePropertyData());
    const data = await fetchPropertyStructure(client, 'prop-1');

    const activeStayByBed = new Map(data.activeStays.map((s) => [s.bedId, s]));
    const mainBuilding = data.buildings.find((b) => b.id === 'b-1')!;
    const annexBuilding = data.buildings.find((b) => b.id === 'b-2')!;
    const groundFloor = data.floors.find((f) => f.id === 'f-1')!;
    const annexFloor = data.floors.find((f) => f.id === 'f-annex')!;
    const room101 = data.rooms.find((r) => r.id === 'r-101')!;
    const roomAnnex = data.rooms.find((r) => r.id === 'r-annex-1')!;

    const r101Beds = resolveBedViewModelsForRoom({
      room: room101,
      floor: groundFloor,
      building: mainBuilding,
      beds: data.beds,
      activeStayByBed,
      occupancyStatus: 'ready',
    });

    assert.equal(
      r101Beds.find((b) => b.bed.id === 'bed-1')?.availabilityState,
      'occupied'
    );
    assert.equal(
      r101Beds.find((b) => b.bed.id === 'bed-1')?.activeStay?.tenantName,
      'Karthik Rao'
    );
    assert.equal(
      r101Beds.find((b) => b.bed.id === 'bed-2')?.availabilityState,
      'available'
    );
    assert.equal(
      r101Beds.find((b) => b.bed.id === 'bed-3')?.availabilityState,
      'inactive'
    );

    // Active bed inside inactive Annex Block must be 'unavailable', not 'available'
    const annexBeds = resolveBedViewModelsForRoom({
      room: roomAnnex,
      floor: annexFloor,
      building: annexBuilding,
      beds: data.beds,
      activeStayByBed,
      occupancyStatus: 'ready',
    });
    assert.equal(annexBeds[0]?.availabilityState, 'unavailable');
    assert.equal(annexBeds[0]?.isEffectivelyActive, false);

    const summary = computePropertyStructureSummary(data);
    assert.equal(summary.totalBuildings, 2);
    assert.equal(summary.activeBuildings, 1);
    assert.equal(summary.totalBeds, 4);
    assert.equal(summary.activeBeds, 3);
    assert.equal(summary.inactiveBeds, 1);
    assert.equal(summary.occupiedBeds, 1);
    assert.equal(summary.availableBeds, 1); // Only bed-2 is effectively available!
  });

  it('never treats failed occupancy queries as 0 occupied beds', async () => {
    const { client } = createMockStructureDb({
      ...seedBaselinePropertyData(),
      staysError: { message: 'Network request failed', status: 0 },
    });

    const data = await fetchPropertyStructure(client, 'prop-1');
    assert.equal(data.occupancyStatus, 'unavailable');
    assert.ok(data.occupancyError);

    const summary = computePropertyStructureSummary(data);
    assert.equal(summary.occupancyAvailable, false);
    assert.equal(summary.occupiedBeds, null);
    assert.equal(summary.availableBeds, null);

    const room101 = data.rooms.find((r) => r.id === 'r-101')!;
    const roomSummary = computeRoomSummary({
      room: room101,
      floor: data.floors.find((f) => f.id === 'f-1'),
      building: data.buildings.find((b) => b.id === 'b-1'),
      beds: data.beds,
      activeStayByBed: new Map(),
      occupancyStatus: 'unavailable',
    });
    assert.equal(roomSummary.occupiedBeds, null);
    assert.equal(roomSummary.availableBeds, null);

    const floorSummary = computeFloorSummary({
      floor: data.floors[0]!,
      building: data.buildings[0],
      rooms: data.rooms,
      beds: data.beds,
      activeStayByBed: new Map(),
      occupancyStatus: 'unavailable',
    });
    assert.equal(floorSummary.occupiedBeds, null);

    const buildingSummary = computeBuildingSummary({
      building: data.buildings[0]!,
      floors: data.floors,
      rooms: data.rooms,
      beds: data.beds,
      activeStayByBed: new Map(),
      occupancyStatus: 'unavailable',
    });
    assert.equal(buildingSummary.availableBeds, null);
  });
});

describe('Stage 08 Test 2, 4, 5, 6: Owner Mutations & Schema Validations', () => {
  it('validates trimmed building names, rejects blanks/duplicates, and handles owner create/edit/toggle', async () => {
    const { client } = createMockStructureDb(seedBaselinePropertyData());
    const controller = createStructureController({
      resolveClient: () => ({ ok: true, client }),
    });

    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    const blankRes = await controller.createBuilding({ name: '   ' });
    assert.equal(blankRes.ok, false);
    assert.equal(blankRes.category, 'validation');

    const dupRes = await controller.createBuilding({ name: '  main block ' });
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.category, 'validation');

    const createRes = await controller.createBuilding({ name: '  Tower B  ' });
    assert.equal(createRes.ok, true);
    if (createRes.ok) {
      assert.equal(createRes.data.name, 'Tower B');
      const editRes = await controller.updateBuilding({
        buildingId: createRes.data.id,
        name: 'Tower Beta',
      });
      assert.equal(editRes.ok, true);

      const deactivateRes = await controller.setBuildingActive(
        createRes.data.id,
        false
      );
      assert.equal(deactivateRes.ok, true);
      assert.equal(
        controller
          .getSnapshot()
          .buildings.find((b) => b.id === createRes.data.id)?.isActive,
        false
      );
    }

    controller.dispose();
  });

  it('enforces floor building-property relationship, inactive parent check, sort order, and active-stay reassignment guard', () => {
    const seeded = seedBaselinePropertyData();
    const buildings = seeded.buildings!.map((b) => ({
      id: b.id,
      propertyId: b.property_id,
      name: b.name,
      isActive: b.is_active,
      createdBy: b.created_by,
      createdAt: b.created_at,
      updatedAt: b.updated_at,
    }));
    const floors = seeded.floors!.map((f) => ({
      id: f.id,
      propertyId: f.property_id,
      buildingId: f.building_id,
      floorLabel: f.floor_label,
      sortOrder: f.sort_order,
      isActive: f.is_active,
      createdBy: f.created_by,
      createdAt: f.created_at,
      updatedAt: f.updated_at,
    }));
    const rooms = seeded.rooms!.map((r) => ({
      id: r.id,
      propertyId: r.property_id,
      floorId: r.floor_id,
      roomLabel: r.room_label,
      isActive: r.is_active,
      createdBy: r.created_by,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
    const beds = seeded.beds!.map((b) => ({
      id: b.id,
      propertyId: b.property_id,
      roomId: b.room_id,
      bedLabel: b.bed_label,
      isActive: b.is_active,
      createdBy: b.created_by,
      createdAt: b.created_at,
      updatedAt: b.updated_at,
    }));
    const activeStays = [
      {
        stayId: 'stay-1',
        propertyId: 'prop-1',
        tenantId: 'ten-1',
        bedId: 'bed-1',
        checkInDate: '2026-11-15',
        status: 'active' as const,
        tenantName: 'Karthik Rao',
        tenantPhoneE164: '+919876543210',
        tenantStatus: 'active' as const,
      },
    ];

    // Cross-property building rejected
    const crossProp = validateFloorInput(
      { buildingId: 'b-other', floorLabel: 'Second Floor', sortOrder: '2' },
      {
        propertyId: 'prop-1',
        buildings,
        floors,
        rooms,
        beds,
        activeStays,
        occupancyStatus: 'ready',
      }
    );
    assert.equal(crossProp.isValid, false);

    // Inactive building rejected
    const inactiveBuilding = validateFloorInput(
      { buildingId: 'b-2', floorLabel: 'Second Floor', sortOrder: '2' },
      {
        propertyId: 'prop-1',
        buildings,
        floors,
        rooms,
        beds,
        activeStays,
        occupancyStatus: 'ready',
      }
    );
    assert.equal(inactiveBuilding.isValid, false);

    // Invalid decimal sortOrder rejected
    const badSort = validateFloorInput(
      { buildingId: 'b-1', floorLabel: 'Second Floor', sortOrder: '1.5' },
      {
        propertyId: 'prop-1',
        buildings,
        floors,
        rooms,
        beds,
        activeStays,
        occupancyStatus: 'ready',
      }
    );
    assert.equal(badSort.isValid, false);

    // Moving floor f-1 (which contains occupied bed-1) to another active building is blocked
    const withAnotherActiveBuilding = [
      ...buildings,
      {
        id: 'b-3',
        propertyId: 'prop-1',
        name: 'East Wing',
        isActive: true,
        createdBy: 'owner-1',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const moveOccupiedFloor = validateFloorInput(
      { buildingId: 'b-3', floorLabel: 'Ground Floor', sortOrder: '0' },
      {
        propertyId: 'prop-1',
        buildings: withAnotherActiveBuilding,
        floors,
        rooms,
        beds,
        activeStays,
        occupancyStatus: 'ready',
        editingFloorId: 'f-1',
      }
    );
    assert.equal(moveOccupiedFloor.isValid, false);
    assert.match(moveOccupiedFloor.summaryError ?? '', /active tenant stays/i);
  });

  it('validates room relationships, initial bed capacity (0..50), and partial-failure recovery', async () => {
    assert.equal(validateRoomCapacityCount('3').ok, true);
    assert.equal(validateRoomCapacityCount('-1').ok, false);
    assert.equal(validateRoomCapacityCount('2.5').ok, false);
    assert.equal(validateRoomCapacityCount('51').ok, false);

    // Partial failure: createRoom succeeds, createBeds fails -> controller refreshes and returns helpful error
    const { client, state } = createMockStructureDb({
      ...seedBaselinePropertyData(),
      createBedsOverride: async () => ({
        data: null,
        error: { code: '23514', message: 'bed error' },
      }),
    });

    const controller = createStructureController({
      resolveClient: () => ({ ok: true, client }),
    });
    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    const partialRes = await controller.createRoom({
      floorId: 'f-1',
      roomLabel: '102',
      initialBedCount: '3',
    });
    assert.equal(partialRes.ok, false);
    assert.match(partialRes.error, /Room "102" was created/i);
    assert.ok(state.rooms.some((r) => r.room_label === '102'));

    // Happy path with initial beds auto-created
    state.createBedsOverride = undefined;
    const happyRes = await controller.createRoom({
      floorId: 'f-1',
      roomLabel: '103',
      initialBedCount: '2',
    });
    assert.equal(happyRes.ok, true);
    if (happyRes.ok) {
      const createdBeds = controller
        .getSnapshot()
        .beds.filter((b) => b.roomId === happyRes.data.id);
      assert.deepEqual(
        createdBeds.map((b) => b.bedLabel),
        ['Bed 1', 'Bed 2']
      );
    }

    controller.dispose();
  });

  it('blocks deactivating or moving an occupied bed, and blocks deactivating when occupancy is unavailable', async () => {
    const { client } = createMockStructureDb(seedBaselinePropertyData());
    const controller = createStructureController({
      resolveClient: () => ({ ok: true, client }),
    });

    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    // Deactivating occupied bed-1 blocked
    const deactivateOccupied = await controller.setBedActive('bed-1', false);
    assert.equal(deactivateOccupied.ok, false);
    assert.equal(deactivateOccupied.category, 'occupancy_guard');

    // Deactivating empty active bed-2 allowed
    const deactivateEmpty = await controller.setBedActive('bed-2', false);
    assert.equal(deactivateEmpty.ok, true);

    // Reactivating bed-2 allowed
    const reactivateEmpty = await controller.setBedActive('bed-2', true);
    assert.equal(reactivateEmpty.ok, true);

    // Moving occupied bed-1 to another room blocked
    const createRoom2 = await controller.createRoom({
      floorId: 'f-1',
      roomLabel: '105',
      initialBedCount: 0,
    });
    assert.equal(createRoom2.ok, true);
    if (createRoom2.ok) {
      const moveOccupied = await controller.updateBed({
        bedId: 'bed-1',
        roomId: createRoom2.data.id,
        bedLabel: 'Bed 1',
      });
      assert.equal(moveOccupied.ok, false);
      assert.match(moveOccupied.error, /active tenant stay/i);
    }

    controller.dispose();

    // Unavailable occupancy -> bed deactivation blocked fail-closed
    const { client: unavailClient } = createMockStructureDb({
      ...seedBaselinePropertyData(),
      staysError: { message: 'Failed to fetch', status: 0 },
    });
    const unavailController = createStructureController({
      resolveClient: () => ({ ok: true, client: unavailClient }),
    });
    unavailController.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    const blockedWhenUnavail = await unavailController.setBedActive(
      'bed-2',
      false
    );
    assert.equal(blockedWhenUnavail.ok, false);
    assert.equal(blockedWhenUnavail.category, 'occupancy_guard');
    unavailController.dispose();
  });

  it('validates duplicate building/room/bed checks directly', () => {
    const dupBuilding = validateBuildingInput(
      { name: 'Main Block' },
      [
        {
          id: 'b-1',
          propertyId: 'prop-1',
          name: 'Main Block',
          isActive: true,
          createdBy: 'owner-1',
          createdAt: '',
          updatedAt: '',
        },
      ]
    );
    assert.equal(dupBuilding.isValid, false);

    const badRoomParent = validateRoomInput(
      { floorId: 'f-missing', roomLabel: '101' },
      {
        propertyId: 'prop-1',
        buildings: [],
        floors: [],
        rooms: [],
        beds: [],
        activeStays: [],
        occupancyStatus: 'ready',
      }
    );
    assert.equal(badRoomParent.isValid, false);

    const badBedParent = validateBedInput(
      { roomId: 'r-missing', bedLabel: 'Bed 1' },
      {
        propertyId: 'prop-1',
        floors: [],
        rooms: [],
        beds: [],
        activeStays: [],
        occupancyStatus: 'ready',
      }
    );
    assert.equal(badBedParent.isValid, false);
  });
});

describe('Stage 08 Test 3 & 11: Warden Read-Only & Permission Boundaries', () => {
  it('allows warden to read structure & occupancy but blocks all mutations without calling DB', async () => {
    const { client, callCounts } = createMockStructureDb(
      seedBaselinePropertyData()
    );
    const controller = createStructureController({
      resolveClient: () => ({ ok: true, client }),
    });

    controller.syncAccess({
      userId: 'warden-1',
      activePropertyId: 'prop-1',
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(controller.getSnapshot().loadStatus, 'ready');
    assert.equal(controller.getSnapshot().buildings.length, 2);
    assert.equal(controller.getSnapshot().activeStays.length, 1);

    const mutations = await Promise.all([
      controller.createBuilding({ name: 'Warden Block' }),
      controller.updateBuilding({ buildingId: 'b-1', name: 'Renamed' }),
      controller.setBuildingActive('b-1', false),
      controller.createFloor({
        buildingId: 'b-1',
        floorLabel: '2nd',
        sortOrder: 2,
      }),
      controller.updateFloor({
        floorId: 'f-1',
        floorLabel: 'G',
        sortOrder: 0,
      }),
      controller.setFloorActive('f-1', false),
      controller.createRoom({ floorId: 'f-1', roomLabel: '109' }),
      controller.updateRoom({ roomId: 'r-101', roomLabel: '101-A' }),
      controller.setRoomActive('r-101', false),
      controller.createBed({ roomId: 'r-101', bedLabel: 'Bed 9' }),
      controller.updateBed({ bedId: 'bed-2', bedLabel: 'Bed 2B' }),
      controller.setBedActive('bed-2', false),
    ]);

    for (const res of mutations) {
      assert.equal(res.ok, false);
      assert.equal(res.category, 'permission');
    }

    assert.equal(callCounts.createBuilding, 0);
    assert.equal(callCounts.updateBuilding, 0);
    assert.equal(callCounts.createFloor, 0);
    assert.equal(callCounts.updateFloor, 0);
    assert.equal(callCounts.createRoom, 0);
    assert.equal(callCounts.updateRoom, 0);
    assert.equal(callCounts.createBeds, 0);
    assert.equal(callCounts.updateBed, 0);

    controller.dispose();
  });

  it('rejects mutations when property is archived or access is null, and keeps route guards intact', async () => {
    const { client, callCounts } = createMockStructureDb(
      seedBaselinePropertyData()
    );
    const controller = createStructureController({
      resolveClient: () => ({ ok: true, client }),
    });

    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });

    assert.equal(controller.getSnapshot().loadStatus, 'idle');
    const archivedMut = await controller.createBuilding({ name: 'Should Fail' });
    assert.equal(archivedMut.ok, false);
    assert.equal(archivedMut.category, 'permission');
    assert.equal(callCounts.createBuilding, 0);
    controller.dispose();

    const wardenRouting: RoutingSnapshotInput = {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'warden',
      activeRole: 'warden',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };
    assert.equal(
      evaluateRouteNavigation('/structure/building/[buildingId]', wardenRouting)
        .allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation('/structure/floor/[floorId]', wardenRouting)
        .allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation('/structure/room/[roomId]', wardenRouting).allowed,
      true
    );

    const noAccessRouting: RoutingSnapshotInput = {
      ...wardenRouting,
      accessStatus: 'no_access',
      activeRole: null,
    };
    assert.equal(
      evaluateRouteNavigation(
        '/structure/building/[buildingId]',
        noAccessRouting
      ).allowed,
      false
    );
  });
});

describe('Stage 08 Test 8, 9, 10: Property Switching, Stale Responses, Lifecycle States, & Duplicate Submit Guard', () => {
  it('discards stale responses when switching properties mid-flight and clears structure when access is revoked', async () => {
    const slowProp1 = createDeferred<StructureQueryListResponse<BuildingDbRow>>();
    const { client } = createMockStructureDb({
      ...seedBaselinePropertyData(),
      listBuildingsOverride: async (propertyId) => {
        if (propertyId === 'prop-1') {
          return slowProp1.promise;
        }
        return {
          data: [
            {
              id: 'b-p2',
              property_id: 'prop-2',
              name: 'Property Two Block',
              is_active: true,
              created_by: 'owner-1',
              created_at: '',
              updated_at: '',
            },
          ],
          error: null,
        };
      },
    });

    const controller = createStructureController({
      resolveClient: () => ({ ok: true, client }),
    });

    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    assert.equal(controller.getSnapshot().loadStatus, 'loading');
    assert.equal(controller.getSnapshot().propertyId, 'prop-1');

    // Switch to prop-2 BEFORE prop-1 resolves
    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-2',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(controller.getSnapshot().propertyId, 'prop-2');
    assert.equal(controller.getSnapshot().loadStatus, 'ready');
    assert.equal(
      controller.getSnapshot().buildings[0]?.name,
      'Property Two Block'
    );

    // Resolve stale prop-1 response — must be ignored!
    slowProp1.resolve({
      data: seedBaselinePropertyData().buildings!,
      error: null,
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(controller.getSnapshot().propertyId, 'prop-2');
    assert.equal(
      controller.getSnapshot().buildings[0]?.name,
      'Property Two Block'
    );

    // Lose access -> immediately wipes data fail-closed
    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: null,
      activeRole: null,
      propertyStatus: null,
      isAccessResolving: false,
    });
    assert.equal(controller.getSnapshot().propertyId, null);
    assert.equal(controller.getSnapshot().buildings.length, 0);
    assert.equal(controller.getSnapshot().activeStays.length, 0);

    controller.dispose();
  });

  it('prevents duplicate concurrent mutations while a mutation is in flight', async () => {
    const createDeferredRes =
      createDeferred<StructureQuerySingleResponse<BuildingDbRow>>();
    const { client, callCounts } = createMockStructureDb({
      ...seedBaselinePropertyData(),
      createBuildingOverride: () => createDeferredRes.promise,
    });

    const controller = createStructureController({
      resolveClient: () => ({ ok: true, client }),
    });
    controller.syncAccess({
      userId: 'owner-1',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await new Promise((r) => setTimeout(r, 10));

    const firstPromise = controller.createBuilding({ name: 'North Block' });
    assert.equal(controller.getSnapshot().isMutating, true);

    const duplicatePromise = controller.createBuilding({ name: 'South Block' });
    const dupRes = await duplicatePromise;
    assert.equal(dupRes.ok, false);
    assert.match(dupRes.error, /already in progress/i);
    assert.equal(callCounts.createBuilding, 1);

    createDeferredRes.resolve({
      data: {
        id: 'b-north',
        property_id: 'prop-1',
        name: 'North Block',
        is_active: true,
        created_by: 'owner-1',
        created_at: '',
        updated_at: '',
      },
      error: null,
    });
    const firstRes = await firstPromise;
    assert.equal(firstRes.ok, true);
    assert.equal(controller.getSnapshot().isMutating, false);
    controller.dispose();
  });

  it('maps SQL/network/config errors cleanly and renders StructureProviderBase in SSR', () => {
    assert.equal(
      classifyAndMapStructureError(
        new SupabaseConfigurationError('missing', []),
        'load'
      ).category,
      'config'
    );
    assert.equal(
      classifyAndMapStructureError(
        { code: '23505', message: 'duplicate key' },
        'create_building'
      ).category,
      'duplicate'
    );
    assert.equal(
      classifyAndMapStructureError(
        {
          code: '23514',
          message: 'Cannot deactivate a bed that has an active stay',
        },
        'update_bed'
      ).category,
      'occupancy_guard'
    );
    assert.equal(
      classifyAndMapStructureError(
        { code: '42501', message: 'row-level security' },
        'create_room'
      ).category,
      'permission'
    );

    function Consumer() {
      const ctx = useStructure();
      return React.createElement(
        'span',
        null,
        `${ctx.loadStatus}:${ctx.occupancyStatus}:${ctx.buildingSummaries.length}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        StructureProviderBase,
        {
          access: {
            userId: null,
            activePropertyId: null,
            activeRole: null,
            propertyStatus: null,
            isAccessResolving: true,
          },
          resolveClient: () => ({
            ok: false as const,
            error: new Error('not needed'),
            message: 'not needed',
          }),
        },
        React.createElement(Consumer)
      )
    );
    assert.equal(html, '<span>idle:loading:0</span>');
  });
});

describe('Stage 08 Security & Architecture Invariants', () => {
  const repoRoot = path.resolve(process.cwd());

  function collectTsFiles(dir: string): string[] {
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const out: string[] = [];
    for (const entry of entries) {
      if (entry.name === '__tests__') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...collectTsFiles(fullPath));
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        out.push(fullPath);
      }
    }
    return out;
  }

  it('never writes to tenants/tenant_stays/property_members, references app_private, or uses service_role in Stage 08 code', () => {
    const files = [
      ...collectTsFiles(path.join(repoRoot, 'src', 'features', 'structure')),
      path.join(repoRoot, 'src/app/(app)/(tabs)/rooms.tsx'),
      path.join(repoRoot, 'src/app/(app)/structure/building/[buildingId].tsx'),
      path.join(repoRoot, 'src/app/(app)/structure/floor/[floorId].tsx'),
      path.join(repoRoot, 'src/app/(app)/structure/room/[roomId].tsx'),
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');

      assert.equal(
        /app_private/i.test(codeOnly),
        false,
        `Forbidden app_private reference in ${file}`
      );
      assert.equal(
        /service_role/i.test(codeOnly),
        false,
        `Forbidden service_role reference in ${file}`
      );
      assert.equal(
        /\.from\(\s*['"](tenants|tenant_stays|property_members)['"]\s*\)[\s\S]{0,120}\.(insert|update|upsert|delete)\s*\(/m.test(
          codeOnly
        ),
        false,
        `Forbidden tenant/stay/member mutation in Stage 08 file ${file}`
      );
    }
  });

  it('gates mutation UI behind permissions.canManageRooms on all 4 Stage 08 screens', () => {
    const screenPaths = [
      'src/app/(app)/(tabs)/rooms.tsx',
      'src/app/(app)/structure/building/[buildingId].tsx',
      'src/app/(app)/structure/floor/[floorId].tsx',
      'src/app/(app)/structure/room/[roomId].tsx',
    ];

    for (const rel of screenPaths) {
      const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
      assert.match(content, /usePermissions/);
      assert.match(content, /canManageRooms/);
      assert.match(content, /useStructure/);
    }
  });
});
