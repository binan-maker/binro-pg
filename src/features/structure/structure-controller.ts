import type { PropertyInvalidationBus } from '@/features/access/property-invalidation';

import { classifyAndMapStructureError } from './errors';
import { fetchPropertyStructure, mapBedRow, mapBuildingRow, mapFloorRow, mapRoomRow } from './repository';
import type {
  BedRecord,
  BuildingRecord,
  CreateBedInput,
  CreateBuildingInput,
  CreateFloorInput,
  CreateRoomInput,
  FloorRecord,
  RoomRecord,
  StructureActionResult,
  StructureClientResolverResult,
  StructureSnapshot,
  UpdateBedInput,
  UpdateBuildingInput,
  UpdateFloorInput,
  UpdateRoomInput,
} from './types';
import {
  buildInitialBedLabels,
  validateBedActivationChange,
  validateBedInput,
  validateBuildingInput,
  validateFloorInput,
  validateRoomInput,
} from './validation';

export interface StructureAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activeRole: 'owner' | 'warden' | null;
  propertyStatus: 'active' | 'archived' | null;
  isAccessResolving: boolean;
}

export interface StructureControllerOptions {
  resolveClient: () => StructureClientResolverResult;
  invalidationBus?: PropertyInvalidationBus;
  onStructureChanged?: () => Promise<void> | void;
}

export interface StructureController {
  getSnapshot(): StructureSnapshot;
  subscribe(listener: (snapshot: StructureSnapshot) => void): () => void;
  syncAccess(access: StructureAccessSyncInput): void;
  refreshStructure(): Promise<void>;
  createBuilding(input: CreateBuildingInput): Promise<StructureActionResult<BuildingRecord>>;
  updateBuilding(input: UpdateBuildingInput): Promise<StructureActionResult<BuildingRecord>>;
  setBuildingActive(
    buildingId: string,
    isActive: boolean
  ): Promise<StructureActionResult<BuildingRecord>>;
  createFloor(input: CreateFloorInput): Promise<StructureActionResult<FloorRecord>>;
  updateFloor(input: UpdateFloorInput): Promise<StructureActionResult<FloorRecord>>;
  setFloorActive(
    floorId: string,
    isActive: boolean
  ): Promise<StructureActionResult<FloorRecord>>;
  createRoom(input: CreateRoomInput): Promise<StructureActionResult<RoomRecord>>;
  updateRoom(input: UpdateRoomInput): Promise<StructureActionResult<RoomRecord>>;
  setRoomActive(
    roomId: string,
    isActive: boolean
  ): Promise<StructureActionResult<RoomRecord>>;
  createBed(input: CreateBedInput): Promise<StructureActionResult<BedRecord>>;
  updateBed(input: UpdateBedInput): Promise<StructureActionResult<BedRecord>>;
  setBedActive(
    bedId: string,
    isActive: boolean
  ): Promise<StructureActionResult<BedRecord>>;
  clearActionError(): void;
  dispose(): void;
}

const INITIAL_SNAPSHOT: StructureSnapshot = {
  propertyId: null,
  loadStatus: 'idle',
  occupancyStatus: 'loading',
  buildings: [],
  floors: [],
  rooms: [],
  beds: [],
  activeStays: [],
  loadError: null,
  occupancyError: null,
  actionError: null,
  isRefreshing: false,
  isMutating: false,
  activeMutationKey: null,
};

export function createStructureController(
  options: StructureControllerOptions
): StructureController {
  const listeners = new Set<(snapshot: StructureSnapshot) => void>();

  let state: StructureSnapshot = { ...INITIAL_SNAPSHOT };
  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activeRole: 'owner' | 'warden' | null = null;
  let activePropertyStatus: 'active' | 'archived' | null = null;
  let requestEpoch = 0;
  let mutationInFlight = false;
  let disposed = false;

  function emit(next: StructureSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function isContextCurrent(
    epoch: number,
    propertyId: string,
    userId: string
  ): boolean {
    return (
      !disposed &&
      epoch === requestEpoch &&
      activePropertyId === propertyId &&
      activeUserId === userId
    );
  }

  async function loadForProperty(
    targetPropertyId: string,
    targetUserId: string,
    epoch: number,
    isRefresh: boolean
  ): Promise<void> {
    const resolved = options.resolveClient();
    if (!resolved.ok) {
      if (!isContextCurrent(epoch, targetPropertyId, targetUserId)) {
        return;
      }
      const mapped = classifyAndMapStructureError(
        resolved.error ?? new Error(resolved.message),
        'load'
      );
      emit({
        ...INITIAL_SNAPSHOT,
        propertyId: targetPropertyId,
        loadStatus: 'error',
        occupancyStatus: 'unavailable',
        loadError: mapped.message,
        occupancyError: mapped.message,
      });
      return;
    }

    if (isRefresh && state.loadStatus === 'ready') {
      emit({
        ...state,
        isRefreshing: true,
        loadError: null,
      });
    }

    try {
      const fetched = await fetchPropertyStructure(
        resolved.client,
        targetPropertyId
      );
      if (!isContextCurrent(epoch, targetPropertyId, targetUserId)) {
        return;
      }
      emit({
        ...state,
        propertyId: targetPropertyId,
        loadStatus: 'ready',
        occupancyStatus: fetched.occupancyStatus,
        buildings: fetched.buildings,
        floors: fetched.floors,
        rooms: fetched.rooms,
        beds: fetched.beds,
        activeStays: fetched.activeStays,
        loadError: null,
        occupancyError: fetched.occupancyError,
        isRefreshing: false,
      });
    } catch (error) {
      if (!isContextCurrent(epoch, targetPropertyId, targetUserId)) {
        return;
      }
      const mapped = classifyAndMapStructureError(error, 'load');
      emit({
        ...INITIAL_SNAPSHOT,
        propertyId: targetPropertyId,
        loadStatus: 'error',
        occupancyStatus: 'unavailable',
        loadError: mapped.message,
        occupancyError: mapped.message,
      });
    }
  }

  function syncAccess(access: StructureAccessSyncInput): void {
    if (disposed) {
      return;
    }

    const canView =
      !access.isAccessResolving &&
      Boolean(access.userId) &&
      Boolean(access.activePropertyId) &&
      (access.activeRole === 'owner' || access.activeRole === 'warden') &&
      access.propertyStatus === 'active';

    const nextUserId = canView ? access.userId : null;
    const nextPropertyId = canView ? access.activePropertyId : null;
    const nextRole = canView ? access.activeRole : null;
    const nextStatus = canView ? access.propertyStatus : null;

    if (
      activeUserId === nextUserId &&
      activePropertyId === nextPropertyId &&
      activeRole === nextRole &&
      activePropertyStatus === nextStatus
    ) {
      return;
    }

    activeUserId = nextUserId;
    activePropertyId = nextPropertyId;
    activeRole = nextRole;
    activePropertyStatus = nextStatus;
    requestEpoch += 1;
    mutationInFlight = false;

    if (!nextPropertyId || !nextUserId) {
      emit({ ...INITIAL_SNAPSHOT });
      return;
    }

    const epoch = requestEpoch;
    emit({
      ...INITIAL_SNAPSHOT,
      propertyId: nextPropertyId,
      loadStatus: 'loading',
      occupancyStatus: 'loading',
    });

    void loadForProperty(nextPropertyId, nextUserId, epoch, false);
  }

  async function refreshStructure(): Promise<void> {
    if (disposed || !activePropertyId || !activeUserId) {
      return;
    }
    requestEpoch += 1;
    const epoch = requestEpoch;
    await loadForProperty(activePropertyId, activeUserId, epoch, true);
  }

  function checkMutationPreconditions(mutationKey: string):
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
      }
    | {
        ok: false;
        result: StructureActionResult<never>;
      } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Property structure controller is no longer active.',
          category: 'unknown',
        },
      };
    }

    if (
      !activeUserId ||
      !activePropertyId ||
      activePropertyStatus !== 'active' ||
      activeRole !== 'owner'
    ) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Only the property owner of an active property can add or edit buildings, floors, rooms, and beds.',
          category: 'permission',
        },
      };
    }

    if (mutationInFlight) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Another update is already in progress. Please wait.',
          category: 'validation',
        },
      };
    }

    void mutationKey;
    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      epoch: requestEpoch,
    };
  }

  async function runOwnerMutation<T>(params: {
    mutationKey: string;
    operation: Parameters<typeof classifyAndMapStructureError>[1];
    execute: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
    }) => Promise<StructureActionResult<T>>;
  }): Promise<StructureActionResult<T>> {
    const pre = checkMutationPreconditions(params.mutationKey);
    if (!pre.ok) {
      return pre.result;
    }

    mutationInFlight = true;
    emit({
      ...state,
      isMutating: true,
      activeMutationKey: params.mutationKey,
      actionError: null,
    });

    try {
      const outcome = await params.execute({
        propertyId: pre.propertyId,
        userId: pre.userId,
        epoch: pre.epoch,
      });

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while updating structure.',
          category: 'unknown',
        };
      }

      if (!outcome.ok) {
        emit({
          ...state,
          isMutating: false,
          activeMutationKey: null,
          actionError: outcome.error,
        });
        return outcome;
      }

      emit({
        ...state,
        isMutating: false,
        activeMutationKey: null,
        actionError: null,
      });

      await loadForProperty(pre.propertyId, pre.userId, pre.epoch, true);
      if (isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        options.invalidationBus?.publish({
          propertyId: pre.propertyId,
          userId: pre.userId,
          source: 'structure',
          domains: ['structure', 'home'],
          reason: 'confirmed',
          mutationKey: params.mutationKey,
        });
        if (options.onStructureChanged) {
          try {
            await options.onStructureChanged();
          } catch {
            // Observer failures remain isolated.
          }
        }
      }
      return outcome;
    } catch (error) {
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while updating structure.',
          category: 'unknown',
        };
      }
      const mapped = classifyAndMapStructureError(error, params.operation);
      emit({
        ...state,
        isMutating: false,
        activeMutationKey: null,
        actionError: mapped.message,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      mutationInFlight = false;
    }
  }

  async function createBuilding(
    input: CreateBuildingInput
  ): Promise<StructureActionResult<BuildingRecord>> {
    return runOwnerMutation({
      mutationKey: 'create_building',
      operation: 'create_building',
      execute: async ({ propertyId }) => {
        const validation = validateBuildingInput(input, state.buildings);
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'create_building'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.createBuilding({
          propertyId,
          name: validation.value.name,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing created building'),
            'create_building'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapBuildingRow(data) };
      },
    });
  }

  async function updateBuilding(
    input: UpdateBuildingInput
  ): Promise<StructureActionResult<BuildingRecord>> {
    return runOwnerMutation({
      mutationKey: `update_building:${input.buildingId}`,
      operation: 'update_building',
      execute: async ({ propertyId }) => {
        const target = state.buildings.find(
          (b) => b.id === input.buildingId && b.propertyId === propertyId
        );
        if (!target) {
          return {
            ok: false,
            error: 'Building does not belong to the active property.',
            category: 'relationship',
          };
        }

        const validation = validateBuildingInput(
          { name: input.name },
          state.buildings,
          input.buildingId
        );
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_building'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateBuilding({
          propertyId,
          buildingId: input.buildingId,
          name: validation.value.name,
          isActive: input.isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated building'),
            'update_building'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapBuildingRow(data) };
      },
    });
  }

  async function setBuildingActive(
    buildingId: string,
    isActive: boolean
  ): Promise<StructureActionResult<BuildingRecord>> {
    return runOwnerMutation({
      mutationKey: `toggle_building:${buildingId}`,
      operation: 'update_building',
      execute: async ({ propertyId }) => {
        const target = state.buildings.find(
          (b) => b.id === buildingId && b.propertyId === propertyId
        );
        if (!target) {
          return {
            ok: false,
            error: 'Building does not belong to the active property.',
            category: 'relationship',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_building'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateBuilding({
          propertyId,
          buildingId,
          isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated building'),
            'update_building'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapBuildingRow(data) };
      },
    });
  }

  async function createFloor(
    input: CreateFloorInput
  ): Promise<StructureActionResult<FloorRecord>> {
    return runOwnerMutation({
      mutationKey: 'create_floor',
      operation: 'create_floor',
      execute: async ({ propertyId }) => {
        const validation = validateFloorInput(input, {
          propertyId,
          buildings: state.buildings,
          floors: state.floors,
          rooms: state.rooms,
          beds: state.beds,
          activeStays: state.activeStays,
          occupancyStatus: state.occupancyStatus,
        });
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'create_floor'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.createFloor({
          propertyId,
          buildingId: validation.value.buildingId,
          floorLabel: validation.value.floorLabel,
          sortOrder: validation.value.sortOrder,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing created floor'),
            'create_floor'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapFloorRow(data) };
      },
    });
  }

  async function updateFloor(
    input: UpdateFloorInput
  ): Promise<StructureActionResult<FloorRecord>> {
    return runOwnerMutation({
      mutationKey: `update_floor:${input.floorId}`,
      operation: 'update_floor',
      execute: async ({ propertyId }) => {
        const existing = state.floors.find(
          (f) => f.id === input.floorId && f.propertyId === propertyId
        );
        if (!existing) {
          return {
            ok: false,
            error: 'Floor does not belong to the active property.',
            category: 'relationship',
          };
        }

        const nextBuildingId = input.buildingId ?? existing.buildingId;
        const validation = validateFloorInput(
          {
            buildingId: nextBuildingId,
            floorLabel: input.floorLabel,
            sortOrder: input.sortOrder,
          },
          {
            propertyId,
            buildings: state.buildings,
            floors: state.floors,
            rooms: state.rooms,
            beds: state.beds,
            activeStays: state.activeStays,
            occupancyStatus: state.occupancyStatus,
            editingFloorId: input.floorId,
          }
        );
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_floor'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateFloor({
          propertyId,
          floorId: input.floorId,
          buildingId:
            validation.value.buildingId !== existing.buildingId
              ? validation.value.buildingId
              : undefined,
          floorLabel: validation.value.floorLabel,
          sortOrder: validation.value.sortOrder,
          isActive: input.isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated floor'),
            'update_floor'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapFloorRow(data) };
      },
    });
  }

  async function setFloorActive(
    floorId: string,
    isActive: boolean
  ): Promise<StructureActionResult<FloorRecord>> {
    return runOwnerMutation({
      mutationKey: `toggle_floor:${floorId}`,
      operation: 'update_floor',
      execute: async ({ propertyId }) => {
        const existing = state.floors.find(
          (f) => f.id === floorId && f.propertyId === propertyId
        );
        if (!existing) {
          return {
            ok: false,
            error: 'Floor does not belong to the active property.',
            category: 'relationship',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_floor'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateFloor({
          propertyId,
          floorId,
          isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated floor'),
            'update_floor'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapFloorRow(data) };
      },
    });
  }

  async function createRoom(
    input: CreateRoomInput
  ): Promise<StructureActionResult<RoomRecord>> {
    return runOwnerMutation({
      mutationKey: 'create_room',
      operation: 'create_room',
      execute: async ({ propertyId, userId, epoch }) => {
        const validation = validateRoomInput(input, {
          propertyId,
          buildings: state.buildings,
          floors: state.floors,
          rooms: state.rooms,
          beds: state.beds,
          activeStays: state.activeStays,
          occupancyStatus: state.occupancyStatus,
        });
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'create_room'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.createRoom({
          propertyId,
          floorId: validation.value.floorId,
          roomLabel: validation.value.roomLabel,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing created room'),
            'create_room'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const createdRoom = mapRoomRow(data);

        if (validation.value.initialBedCount > 0) {
          const bedLabels = buildInitialBedLabels(
            validation.value.initialBedCount
          );
          const bedsRes = await resolved.client.createBeds({
            propertyId,
            roomId: createdRoom.id,
            bedLabels,
          });
          if (bedsRes.error) {
            if (isContextCurrent(epoch, propertyId, userId)) {
              await loadForProperty(propertyId, userId, epoch, true);
            }
            const mapped = classifyAndMapStructureError(
              bedsRes.error,
              'create_bed'
            );
            return {
              ok: false,
              error: `Room "${createdRoom.roomLabel}" was created, but initial beds could not be added: ${mapped.message}`,
              category: mapped.category,
            };
          }
        }

        return { ok: true, data: createdRoom };
      },
    });
  }

  async function updateRoom(
    input: UpdateRoomInput
  ): Promise<StructureActionResult<RoomRecord>> {
    return runOwnerMutation({
      mutationKey: `update_room:${input.roomId}`,
      operation: 'update_room',
      execute: async ({ propertyId }) => {
        const existing = state.rooms.find(
          (r) => r.id === input.roomId && r.propertyId === propertyId
        );
        if (!existing) {
          return {
            ok: false,
            error: 'Room does not belong to the active property.',
            category: 'relationship',
          };
        }

        const nextFloorId = input.floorId ?? existing.floorId;
        const validation = validateRoomInput(
          {
            floorId: nextFloorId,
            roomLabel: input.roomLabel,
          },
          {
            propertyId,
            buildings: state.buildings,
            floors: state.floors,
            rooms: state.rooms,
            beds: state.beds,
            activeStays: state.activeStays,
            occupancyStatus: state.occupancyStatus,
            editingRoomId: input.roomId,
          }
        );
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_room'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateRoom({
          propertyId,
          roomId: input.roomId,
          floorId:
            validation.value.floorId !== existing.floorId
              ? validation.value.floorId
              : undefined,
          roomLabel: validation.value.roomLabel,
          isActive: input.isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated room'),
            'update_room'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapRoomRow(data) };
      },
    });
  }

  async function setRoomActive(
    roomId: string,
    isActive: boolean
  ): Promise<StructureActionResult<RoomRecord>> {
    return runOwnerMutation({
      mutationKey: `toggle_room:${roomId}`,
      operation: 'update_room',
      execute: async ({ propertyId }) => {
        const existing = state.rooms.find(
          (r) => r.id === roomId && r.propertyId === propertyId
        );
        if (!existing) {
          return {
            ok: false,
            error: 'Room does not belong to the active property.',
            category: 'relationship',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_room'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateRoom({
          propertyId,
          roomId,
          isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated room'),
            'update_room'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapRoomRow(data) };
      },
    });
  }

  async function createBed(
    input: CreateBedInput
  ): Promise<StructureActionResult<BedRecord>> {
    return runOwnerMutation({
      mutationKey: 'create_bed',
      operation: 'create_bed',
      execute: async ({ propertyId }) => {
        const validation = validateBedInput(input, {
          propertyId,
          floors: state.floors,
          rooms: state.rooms,
          beds: state.beds,
          activeStays: state.activeStays,
          occupancyStatus: state.occupancyStatus,
        });
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'create_bed'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.createBeds({
          propertyId,
          roomId: validation.value.roomId,
          bedLabels: [validation.value.bedLabel],
        });
        const firstCreated = data?.[0];
        if (error || !firstCreated) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing created bed'),
            'create_bed'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapBedRow(firstCreated) };
      },
    });
  }

  async function updateBed(
    input: UpdateBedInput
  ): Promise<StructureActionResult<BedRecord>> {
    return runOwnerMutation({
      mutationKey: `update_bed:${input.bedId}`,
      operation: 'update_bed',
      execute: async ({ propertyId }) => {
        const existing = state.beds.find(
          (b) => b.id === input.bedId && b.propertyId === propertyId
        );
        if (!existing) {
          return {
            ok: false,
            error: 'Bed does not belong to the active property.',
            category: 'relationship',
          };
        }

        const nextRoomId = input.roomId ?? existing.roomId;
        const validation = validateBedInput(
          {
            roomId: nextRoomId,
            bedLabel: input.bedLabel,
          },
          {
            propertyId,
            floors: state.floors,
            rooms: state.rooms,
            beds: state.beds,
            activeStays: state.activeStays,
            occupancyStatus: state.occupancyStatus,
            editingBedId: input.bedId,
          }
        );
        if (!validation.isValid) {
          return {
            ok: false,
            error: validation.summaryError,
            category: 'validation',
          };
        }

        if (input.isActive !== undefined && input.isActive !== existing.isActive) {
          const activationCheck = validateBedActivationChange({
            bed: existing,
            nextIsActive: input.isActive,
            occupancyStatus: state.occupancyStatus,
            activeStays: state.activeStays,
          });
          if (!activationCheck.ok) {
            return {
              ok: false,
              error: activationCheck.error,
              category: 'occupancy_guard',
            };
          }
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_bed'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateBed({
          propertyId,
          bedId: input.bedId,
          roomId:
            validation.value.roomId !== existing.roomId
              ? validation.value.roomId
              : undefined,
          bedLabel: validation.value.bedLabel,
          isActive: input.isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated bed'),
            'update_bed'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapBedRow(data) };
      },
    });
  }

  async function setBedActive(
    bedId: string,
    isActive: boolean
  ): Promise<StructureActionResult<BedRecord>> {
    return runOwnerMutation({
      mutationKey: `toggle_bed:${bedId}`,
      operation: 'update_bed',
      execute: async ({ propertyId }) => {
        const existing = state.beds.find(
          (b) => b.id === bedId && b.propertyId === propertyId
        );
        if (!existing) {
          return {
            ok: false,
            error: 'Bed does not belong to the active property.',
            category: 'relationship',
          };
        }

        const activationCheck = validateBedActivationChange({
          bed: existing,
          nextIsActive: isActive,
          occupancyStatus: state.occupancyStatus,
          activeStays: state.activeStays,
        });
        if (!activationCheck.ok) {
          return {
            ok: false,
            error: activationCheck.error,
            category: 'occupancy_guard',
          };
        }

        const resolved = options.resolveClient();
        if (!resolved.ok) {
          const mapped = classifyAndMapStructureError(
            resolved.error ?? new Error(resolved.message),
            'update_bed'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }

        const { data, error } = await resolved.client.updateBed({
          propertyId,
          bedId,
          isActive,
        });
        if (error || !data) {
          const mapped = classifyAndMapStructureError(
            error ?? new Error('Missing updated bed'),
            'update_bed'
          );
          return { ok: false, error: mapped.message, category: mapped.category };
        }
        return { ok: true, data: mapBedRow(data) };
      },
    });
  }

  function clearActionError(): void {
    if (disposed || state.actionError === null) {
      return;
    }
    emit({
      ...state,
      actionError: null,
    });
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    requestEpoch += 1;
    activeUserId = null;
    activePropertyId = null;
    activeRole = null;
    activePropertyStatus = null;
    mutationInFlight = false;
    listeners.clear();
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncAccess,
    refreshStructure,
    createBuilding,
    updateBuilding,
    setBuildingActive,
    createFloor,
    updateFloor,
    setFloorActive,
    createRoom,
    updateRoom,
    setRoomActive,
    createBed,
    updateBed,
    setBedActive,
    clearActionError,
    dispose,
  };
}
