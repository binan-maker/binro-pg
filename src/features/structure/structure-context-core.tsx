import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type PropertyInvalidationBus,
  attachPropertyInvalidationSubscriber,
} from '@/features/access/property-invalidation';

import {
  buildActiveStayByBedMap,
  computeBuildingSummary,
  computeFloorSummary,
  computePropertyStructureSummary,
  computeRoomSummary,
  resolveBedViewModelsForRoom,
  sortBuildingsDeterministically,
  sortFloorsDeterministically,
  sortRoomsDeterministically,
} from './occupancy';
import {
  type StructureAccessSyncInput,
  type StructureController,
  createStructureController,
} from './structure-controller';
import type {
  BedRecord,
  BedViewModel,
  BuildingRecord,
  BuildingSummary,
  CreateBedInput,
  CreateBuildingInput,
  CreateFloorInput,
  CreateRoomInput,
  FloorRecord,
  FloorSummary,
  PropertyStructureSummary,
  RoomRecord,
  RoomSummary,
  StructureActionResult,
  StructureClientResolverResult,
  StructureSnapshot,
  UpdateBedInput,
  UpdateBuildingInput,
  UpdateFloorInput,
  UpdateRoomInput,
} from './types';

export interface StructureContextValue extends StructureSnapshot {
  propertySummary: PropertyStructureSummary;
  buildingSummaries: BuildingSummary[];
  getBuildingSummary: (buildingId: string) => BuildingSummary | null;
  getFloorsForBuilding: (buildingId: string) => FloorSummary[];
  getFloorSummary: (floorId: string) => FloorSummary | null;
  getRoomsForFloor: (floorId: string) => RoomSummary[];
  getRoomSummary: (roomId: string) => RoomSummary | null;
  getBedsForRoom: (roomId: string) => BedViewModel[];
  refreshStructure: () => Promise<void>;
  createBuilding: (
    input: CreateBuildingInput
  ) => Promise<StructureActionResult<BuildingRecord>>;
  updateBuilding: (
    input: UpdateBuildingInput
  ) => Promise<StructureActionResult<BuildingRecord>>;
  setBuildingActive: (
    buildingId: string,
    isActive: boolean
  ) => Promise<StructureActionResult<BuildingRecord>>;
  createFloor: (
    input: CreateFloorInput
  ) => Promise<StructureActionResult<FloorRecord>>;
  updateFloor: (
    input: UpdateFloorInput
  ) => Promise<StructureActionResult<FloorRecord>>;
  setFloorActive: (
    floorId: string,
    isActive: boolean
  ) => Promise<StructureActionResult<FloorRecord>>;
  createRoom: (
    input: CreateRoomInput
  ) => Promise<StructureActionResult<RoomRecord>>;
  updateRoom: (
    input: UpdateRoomInput
  ) => Promise<StructureActionResult<RoomRecord>>;
  setRoomActive: (
    roomId: string,
    isActive: boolean
  ) => Promise<StructureActionResult<RoomRecord>>;
  createBed: (input: CreateBedInput) => Promise<StructureActionResult<BedRecord>>;
  updateBed: (input: UpdateBedInput) => Promise<StructureActionResult<BedRecord>>;
  setBedActive: (
    bedId: string,
    isActive: boolean
  ) => Promise<StructureActionResult<BedRecord>>;
  clearActionError: () => void;
}

export const StructureContext = createContext<StructureContextValue | null>(
  null
);

export interface StructureProviderBaseProps {
  children?: ReactNode;
  access: StructureAccessSyncInput;
  resolveClient: () => StructureClientResolverResult;
  invalidationBus?: PropertyInvalidationBus;
}

const INITIAL_CONTEXT_SNAPSHOT: StructureSnapshot = {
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

export function StructureProviderBase({
  children,
  access,
  resolveClient,
  invalidationBus,
}: StructureProviderBaseProps) {
  const controllerRef = useRef<StructureController | null>(null);
  const [snapshot, setSnapshot] = useState<StructureSnapshot>(
    INITIAL_CONTEXT_SNAPSHOT
  );

  useEffect(() => {
    const controller = createStructureController({
      resolveClient,
      invalidationBus,
    });
    controllerRef.current = controller;

    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });

    return () => {
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [resolveClient, invalidationBus]);

  useEffect(() => {
    controllerRef.current?.syncAccess({
      userId: access.userId,
      activePropertyId: access.activePropertyId,
      activeRole: access.activeRole,
      propertyStatus: access.propertyStatus,
      isAccessResolving: access.isAccessResolving,
    });
  }, [
    access.userId,
    access.activePropertyId,
    access.activeRole,
    access.propertyStatus,
    access.isAccessResolving,
    resolveClient,
    invalidationBus,
  ]);

  useEffect(() => {
    if (!invalidationBus || access.isAccessResolving) {
      return;
    }
    return attachPropertyInvalidationSubscriber({
      bus: invalidationBus,
      userId: access.userId,
      propertyId: access.activePropertyId,
      targetDomains: ['structure'],
      ignoreSources: ['structure'],
      onInvalidate: async () => {
        await controllerRef.current?.refreshStructure();
      },
    });
  }, [
    invalidationBus,
    access.userId,
    access.activePropertyId,
    access.isAccessResolving,
  ]);

  const refreshStructure = useCallback(async () => {
    await controllerRef.current?.refreshStructure();
  }, []);

  const createBuilding = useCallback(
    async (input: CreateBuildingInput): Promise<StructureActionResult<BuildingRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.createBuilding(input);
    },
    []
  );

  const updateBuilding = useCallback(
    async (input: UpdateBuildingInput): Promise<StructureActionResult<BuildingRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.updateBuilding(input);
    },
    []
  );

  const setBuildingActive = useCallback(
    async (
      buildingId: string,
      isActive: boolean
    ): Promise<StructureActionResult<BuildingRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.setBuildingActive(buildingId, isActive);
    },
    []
  );

  const createFloor = useCallback(
    async (input: CreateFloorInput): Promise<StructureActionResult<FloorRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.createFloor(input);
    },
    []
  );

  const updateFloor = useCallback(
    async (input: UpdateFloorInput): Promise<StructureActionResult<FloorRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.updateFloor(input);
    },
    []
  );

  const setFloorActive = useCallback(
    async (
      floorId: string,
      isActive: boolean
    ): Promise<StructureActionResult<FloorRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.setFloorActive(floorId, isActive);
    },
    []
  );

  const createRoom = useCallback(
    async (input: CreateRoomInput): Promise<StructureActionResult<RoomRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.createRoom(input);
    },
    []
  );

  const updateRoom = useCallback(
    async (input: UpdateRoomInput): Promise<StructureActionResult<RoomRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.updateRoom(input);
    },
    []
  );

  const setRoomActive = useCallback(
    async (
      roomId: string,
      isActive: boolean
    ): Promise<StructureActionResult<RoomRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.setRoomActive(roomId, isActive);
    },
    []
  );

  const createBed = useCallback(
    async (input: CreateBedInput): Promise<StructureActionResult<BedRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.createBed(input);
    },
    []
  );

  const updateBed = useCallback(
    async (input: UpdateBedInput): Promise<StructureActionResult<BedRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.updateBed(input);
    },
    []
  );

  const setBedActive = useCallback(
    async (
      bedId: string,
      isActive: boolean
    ): Promise<StructureActionResult<BedRecord>> => {
      if (!controllerRef.current) {
        return {
          ok: false,
          error: 'Property structure is still initializing.',
          category: 'unknown',
        };
      }
      return controllerRef.current.setBedActive(bedId, isActive);
    },
    []
  );

  const clearActionError = useCallback(() => {
    controllerRef.current?.clearActionError();
  }, []);

  const activeStayByBed = useMemo(
    () =>
      buildActiveStayByBedMap(snapshot.activeStays, snapshot.occupancyStatus),
    [snapshot.activeStays, snapshot.occupancyStatus]
  );

  const propertySummary = useMemo(
    () =>
      computePropertyStructureSummary({
        buildings: snapshot.buildings,
        floors: snapshot.floors,
        rooms: snapshot.rooms,
        beds: snapshot.beds,
        activeStays: snapshot.activeStays,
        occupancyStatus: snapshot.occupancyStatus,
      }),
    [
      snapshot.buildings,
      snapshot.floors,
      snapshot.rooms,
      snapshot.beds,
      snapshot.activeStays,
      snapshot.occupancyStatus,
    ]
  );

  const buildingSummaries = useMemo(
    () =>
      sortBuildingsDeterministically(snapshot.buildings).map((building) =>
        computeBuildingSummary({
          building,
          floors: snapshot.floors,
          rooms: snapshot.rooms,
          beds: snapshot.beds,
          activeStayByBed,
          occupancyStatus: snapshot.occupancyStatus,
        })
      ),
    [
      snapshot.buildings,
      snapshot.floors,
      snapshot.rooms,
      snapshot.beds,
      activeStayByBed,
      snapshot.occupancyStatus,
    ]
  );

  const getBuildingSummary = useCallback(
    (buildingId: string): BuildingSummary | null =>
      buildingSummaries.find((item) => item.building.id === buildingId) ?? null,
    [buildingSummaries]
  );

  const getFloorsForBuilding = useCallback(
    (buildingId: string): FloorSummary[] => {
      const building = snapshot.buildings.find((b) => b.id === buildingId);
      if (!building) {
        return [];
      }
      return sortFloorsDeterministically(
        snapshot.floors.filter((f) => f.buildingId === buildingId)
      ).map((floor) =>
        computeFloorSummary({
          floor,
          building,
          rooms: snapshot.rooms,
          beds: snapshot.beds,
          activeStayByBed,
          occupancyStatus: snapshot.occupancyStatus,
        })
      );
    },
    [
      snapshot.buildings,
      snapshot.floors,
      snapshot.rooms,
      snapshot.beds,
      activeStayByBed,
      snapshot.occupancyStatus,
    ]
  );

  const getFloorSummary = useCallback(
    (floorId: string): FloorSummary | null => {
      const floor = snapshot.floors.find((f) => f.id === floorId);
      if (!floor) {
        return null;
      }
      const building = snapshot.buildings.find(
        (b) => b.id === floor.buildingId
      );
      return computeFloorSummary({
        floor,
        building,
        rooms: snapshot.rooms,
        beds: snapshot.beds,
        activeStayByBed,
        occupancyStatus: snapshot.occupancyStatus,
      });
    },
    [
      snapshot.buildings,
      snapshot.floors,
      snapshot.rooms,
      snapshot.beds,
      activeStayByBed,
      snapshot.occupancyStatus,
    ]
  );

  const getRoomsForFloor = useCallback(
    (floorId: string): RoomSummary[] => {
      const floor = snapshot.floors.find((f) => f.id === floorId);
      if (!floor) {
        return [];
      }
      const building = snapshot.buildings.find(
        (b) => b.id === floor.buildingId
      );
      return sortRoomsDeterministically(
        snapshot.rooms.filter((r) => r.floorId === floorId)
      ).map((room) =>
        computeRoomSummary({
          room,
          floor,
          building,
          beds: snapshot.beds,
          activeStayByBed,
          occupancyStatus: snapshot.occupancyStatus,
        })
      );
    },
    [
      snapshot.buildings,
      snapshot.floors,
      snapshot.rooms,
      snapshot.beds,
      activeStayByBed,
      snapshot.occupancyStatus,
    ]
  );

  const getRoomSummary = useCallback(
    (roomId: string): RoomSummary | null => {
      const room = snapshot.rooms.find((r) => r.id === roomId);
      if (!room) {
        return null;
      }
      const floor = snapshot.floors.find((f) => f.id === room.floorId);
      const building = floor
        ? snapshot.buildings.find((b) => b.id === floor.buildingId)
        : undefined;
      return computeRoomSummary({
        room,
        floor,
        building,
        beds: snapshot.beds,
        activeStayByBed,
        occupancyStatus: snapshot.occupancyStatus,
      });
    },
    [
      snapshot.buildings,
      snapshot.floors,
      snapshot.rooms,
      snapshot.beds,
      activeStayByBed,
      snapshot.occupancyStatus,
    ]
  );

  const getBedsForRoom = useCallback(
    (roomId: string): BedViewModel[] => {
      const room = snapshot.rooms.find((r) => r.id === roomId);
      if (!room) {
        return [];
      }
      const floor = snapshot.floors.find((f) => f.id === room.floorId);
      const building = floor
        ? snapshot.buildings.find((b) => b.id === floor.buildingId)
        : undefined;
      return resolveBedViewModelsForRoom({
        room,
        floor,
        building,
        beds: snapshot.beds,
        activeStayByBed,
        occupancyStatus: snapshot.occupancyStatus,
      });
    },
    [
      snapshot.buildings,
      snapshot.floors,
      snapshot.rooms,
      snapshot.beds,
      activeStayByBed,
      snapshot.occupancyStatus,
    ]
  );

  const value = useMemo<StructureContextValue>(
    () => ({
      ...snapshot,
      propertySummary,
      buildingSummaries,
      getBuildingSummary,
      getFloorsForBuilding,
      getFloorSummary,
      getRoomsForFloor,
      getRoomSummary,
      getBedsForRoom,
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
    }),
    [
      snapshot,
      propertySummary,
      buildingSummaries,
      getBuildingSummary,
      getFloorsForBuilding,
      getFloorSummary,
      getRoomsForFloor,
      getRoomSummary,
      getBedsForRoom,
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
    ]
  );

  return (
    <StructureContext.Provider value={value}>
      {children}
    </StructureContext.Provider>
  );
}

export function useStructure(): StructureContextValue {
  const ctx = useContext(StructureContext);
  if (!ctx) {
    throw new Error('useStructure must be used within a StructureProvider.');
  }
  return ctx;
}
