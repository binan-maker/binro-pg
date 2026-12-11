'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BedDouble,
  Building2,
  ChevronDown,
  ChevronRight,
  DoorOpen,
  Info,
  Layers,
} from 'lucide-react';

import { BusinessStatusTag } from '@/components/businesses/StatusHelpers';
import { PropertyStatusTag } from '@/components/tenants/TenantStatusHelpers';
import { Button } from '@/components/ui/button';
import { StatusTag, Surface } from '@/components/ui/surface';
import { formatCountIN, formatDateIST } from '@/lib/format';
import type { PropertyInventoryBedItem } from '@/types/admin';

interface PropertyInventoryBrowserProps {
  propertyId: string;
  beds: PropertyInventoryBedItem[];
  inventoryError: string | null;
  includeInactive: boolean;
  isUpdating: boolean;
  onToggleIncludeInactive: (includeInactive: boolean) => void;
}

interface RoomGroup {
  roomId: string;
  roomLabel: string;
  roomIsActive: boolean;
  beds: PropertyInventoryBedItem[];
}

interface FloorGroup {
  floorId: string;
  floorLabel: string;
  floorSortOrder: number;
  floorIsActive: boolean;
  rooms: RoomGroup[];
}

interface BuildingGroup {
  buildingId: string;
  buildingName: string;
  buildingIsActive: boolean;
  floors: FloorGroup[];
  totalBeds: number;
  availableBeds: number;
  occupiedBeds: number;
  inactiveBeds: number;
}

export function PropertyInventoryBrowser({
  propertyId,
  beds,
  inventoryError,
  includeInactive,
  isUpdating,
  onToggleIncludeInactive,
}: PropertyInventoryBrowserProps) {
  const [collapsedBuildings, setCollapsedBuildings] = useState<
    Record<string, boolean>
  >({});
  const [collapsedFloors, setCollapsedFloors] = useState<
    Record<string, boolean>
  >({});
  const [collapsedRooms, setCollapsedRooms] = useState<
    Record<string, boolean>
  >({});

  const metrics = useMemo(() => {
    let available = 0;
    let occupied = 0;
    let inactive = 0;

    for (const bed of beds) {
      if (bed.is_occupied) {
        occupied += 1;
      } else if (bed.is_effectively_active) {
        available += 1;
      }
      if (!bed.is_effectively_active) {
        inactive += 1;
      }
    }

    return {
      total: beds.length,
      available,
      occupied,
      inactive,
    };
  }, [beds]);

  const hierarchy = useMemo<BuildingGroup[]>(() => {
    const buildingMap = new Map<
      string,
      BuildingGroup & { floorMap: Map<string, FloorGroup & { roomMap: Map<string, RoomGroup> }> }
    >();

    for (const bed of beds) {
      let building = buildingMap.get(bed.building_id);
      if (!building) {
        building = {
          buildingId: bed.building_id,
          buildingName: bed.building_name,
          buildingIsActive: bed.building_is_active,
          floors: [],
          totalBeds: 0,
          availableBeds: 0,
          occupiedBeds: 0,
          inactiveBeds: 0,
          floorMap: new Map(),
        };
        buildingMap.set(bed.building_id, building);
      }

      building.totalBeds += 1;
      if (bed.is_occupied) {
        building.occupiedBeds += 1;
      } else if (bed.is_effectively_active) {
        building.availableBeds += 1;
      }
      if (!bed.is_effectively_active) {
        building.inactiveBeds += 1;
      }

      let floor = building.floorMap.get(bed.floor_id);
      if (!floor) {
        floor = {
          floorId: bed.floor_id,
          floorLabel: bed.floor_label,
          floorSortOrder: bed.floor_sort_order,
          floorIsActive: bed.floor_is_active,
          rooms: [],
          roomMap: new Map(),
        };
        building.floorMap.set(bed.floor_id, floor);
        building.floors.push(floor);
      }

      let room = floor.roomMap.get(bed.room_id);
      if (!room) {
        room = {
          roomId: bed.room_id,
          roomLabel: bed.room_label,
          roomIsActive: bed.room_is_active,
          beds: [],
        };
        floor.roomMap.set(bed.room_id, room);
        floor.rooms.push(room);
      }

      room.beds.push(bed);
    }

    return Array.from(buildingMap.values());
  }, [beds]);

  const defaultCollapsed = beds.length > 48 || hierarchy.length > 2;

  const isBuildingCollapsed = (buildingId: string) =>
    collapsedBuildings[buildingId] ?? defaultCollapsed;

  const isFloorCollapsed = (floorId: string) =>
    collapsedFloors[floorId] ?? defaultCollapsed;

  const isRoomCollapsed = (roomId: string) =>
    collapsedRooms[roomId] ?? beds.length > 72;

  const expandAll = () => {
    const nextBuildings: Record<string, boolean> = {};
    const nextFloors: Record<string, boolean> = {};
    const nextRooms: Record<string, boolean> = {};
    for (const b of hierarchy) {
      nextBuildings[b.buildingId] = false;
      for (const f of b.floors) {
        nextFloors[f.floorId] = false;
        for (const r of f.rooms) {
          nextRooms[r.roomId] = false;
        }
      }
    }
    setCollapsedBuildings(nextBuildings);
    setCollapsedFloors(nextFloors);
    setCollapsedRooms(nextRooms);
  };

  const collapseAll = () => {
    const nextBuildings: Record<string, boolean> = {};
    const nextFloors: Record<string, boolean> = {};
    const nextRooms: Record<string, boolean> = {};
    for (const b of hierarchy) {
      nextBuildings[b.buildingId] = true;
      for (const f of b.floors) {
        nextFloors[f.floorId] = true;
        for (const r of f.rooms) {
          nextRooms[r.roomId] = true;
        }
      }
    }
    setCollapsedBuildings(nextBuildings);
    setCollapsedFloors(nextFloors);
    setCollapsedRooms(nextRooms);
  };

  const headerContext = beds[0] ?? null;

  return (
    <Surface>
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <BedDouble className="h-4 w-4 text-[#0F5C63]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Property Bed &amp; Occupancy Browser
            </h2>
            {headerContext ? (
              <>
                <span className="text-xs text-slate-500">·</span>
                <span className="text-xs font-medium text-slate-700">
                  {headerContext.property_name}
                </span>
                <PropertyStatusTag status={headerContext.property_status} />
                <BusinessStatusTag status={headerContext.business_status} />
              </>
            ) : (
              <span className="font-mono text-xs text-slate-500">
                {propertyId}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Read-only hierarchy view (Building → Floor → Room → Bed) for the
            selected property.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUpdating}
            onClick={() => onToggleIncludeInactive(!includeInactive)}
          >
            {includeInactive ? 'Hide Inactive Beds' : 'Include Inactive Beds'}
          </Button>
          {hierarchy.length > 0 ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={expandAll}
              >
                Expand All
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={collapseAll}
              >
                Collapse All
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Limitation notice */}
      <div className="flex items-start gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs text-slate-600">
        <Info
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F5C63]"
          aria-hidden="true"
        />
        <span>
          Only configured beds are shown. Empty rooms, floors, or buildings
          without beds are not included in this view.
        </span>
      </div>

      {inventoryError ? (
        <div className="px-5 py-6">
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-[#92400E]"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-slate-900">
                Bed inventory browser unavailable for this property
              </p>
              <p className="mt-0.5 text-slate-700">{inventoryError}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4 p-5">
          {/* Summary metrics */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Total Beds
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                {formatCountIN(metrics.total)}
              </p>
            </div>
            <div className="rounded-md border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-600">
                Available Beds
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#16A34A]">
                {formatCountIN(metrics.available)}
              </p>
            </div>
            <div className="rounded-md border border-[#0F5C63]/20 bg-[#EEF6F7]/70 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-600">
                Occupied Beds
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0F5C63]">
                {formatCountIN(metrics.occupied)}
              </p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Inactive Beds
              </p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-700">
                {formatCountIN(metrics.inactive)}
              </p>
            </div>
          </div>

          {hierarchy.length === 0 ? (
            <div className="rounded-md border border-slate-200 bg-slate-50/50 px-5 py-10 text-center text-xs text-slate-600">
              {includeInactive
                ? 'No configured beds were returned for this property.'
                : 'No effectively active beds were returned for this property. Try enabling inactive beds.'}
            </div>
          ) : (
            <div className="space-y-3">
              {hierarchy.map((building) => {
                const buildingCollapsed = isBuildingCollapsed(
                  building.buildingId,
                );

                return (
                  <div
                    key={building.buildingId}
                    className="rounded-md border border-slate-200 bg-white"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedBuildings((prev) => ({
                          ...prev,
                          [building.buildingId]: !buildingCollapsed,
                        }))
                      }
                      aria-expanded={!buildingCollapsed}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {buildingCollapsed ? (
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                        ) : (
                          <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                        )}
                        <Building2
                          className="h-4 w-4 shrink-0 text-[#0F5C63]"
                          aria-hidden="true"
                        />
                        <span className="text-sm font-semibold text-slate-900">
                          {building.buildingName}
                        </span>
                        {!building.buildingIsActive ? (
                          <StatusTag tone="neutral">
                            Building Inactive
                          </StatusTag>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-slate-600 shrink-0">
                        <span>{formatCountIN(building.totalBeds)} beds</span>
                        <span className="text-[#16A34A]">
                          {formatCountIN(building.availableBeds)} avail
                        </span>
                        <span className="text-[#0F5C63]">
                          {formatCountIN(building.occupiedBeds)} occ
                        </span>
                        {building.inactiveBeds > 0 ? (
                          <span className="text-slate-500">
                            {formatCountIN(building.inactiveBeds)} inactive
                          </span>
                        ) : null}
                      </div>
                    </button>

                    {!buildingCollapsed ? (
                      <div className="space-y-3 border-t border-slate-200 bg-slate-50/40 p-3 sm:p-4">
                        {building.floors.map((floor) => {
                          const floorCollapsed = isFloorCollapsed(
                            floor.floorId,
                          );

                          return (
                            <div
                              key={floor.floorId}
                              className="rounded-md border border-slate-200 bg-white"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setCollapsedFloors((prev) => ({
                                    ...prev,
                                    [floor.floorId]: !floorCollapsed,
                                  }))
                                }
                                aria-expanded={!floorCollapsed}
                                className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-slate-50 cursor-pointer"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  {floorCollapsed ? (
                                    <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                                  )}
                                  <Layers
                                    className="h-3.5 w-3.5 text-slate-500"
                                    aria-hidden="true"
                                  />
                                  <span className="text-xs font-semibold text-slate-900">
                                    {floor.floorLabel}
                                  </span>
                                  {!floor.floorIsActive ? (
                                    <StatusTag tone="neutral">
                                      Floor Inactive
                                    </StatusTag>
                                  ) : null}
                                </div>
                                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                                  {formatCountIN(floor.rooms.length)}{' '}
                                  {floor.rooms.length === 1 ? 'room' : 'rooms'}
                                </span>
                              </button>

                              {!floorCollapsed ? (
                                <div className="space-y-2.5 border-t border-slate-200 p-3">
                                  {floor.rooms.map((room) => {
                                    const roomCollapsed = isRoomCollapsed(
                                      room.roomId,
                                    );

                                    return (
                                      <div
                                        key={room.roomId}
                                        className="rounded border border-slate-200 bg-slate-50/40"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setCollapsedRooms((prev) => ({
                                              ...prev,
                                              [room.roomId]: !roomCollapsed,
                                            }))
                                          }
                                          aria-expanded={!roomCollapsed}
                                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100/60 cursor-pointer"
                                        >
                                          <div className="flex flex-wrap items-center gap-2">
                                            {roomCollapsed ? (
                                              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                            ) : (
                                              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                                            )}
                                            <DoorOpen
                                              className="h-3.5 w-3.5 text-slate-500"
                                              aria-hidden="true"
                                            />
                                            <span className="text-xs font-medium text-slate-800">
                                              Room {room.roomLabel}
                                            </span>
                                            {!room.roomIsActive ? (
                                              <StatusTag tone="neutral">
                                                Room Inactive
                                              </StatusTag>
                                            ) : null}
                                          </div>
                                          <span className="font-mono text-[11px] tabular-nums text-slate-500">
                                            {formatCountIN(room.beds.length)}{' '}
                                            {room.beds.length === 1
                                              ? 'bed'
                                              : 'beds'}
                                          </span>
                                        </button>

                                        {!roomCollapsed ? (
                                          <div className="divide-y divide-slate-200 border-t border-slate-200 bg-white">
                                            {room.beds.map((bed) => (
                                              <div
                                                key={bed.bed_id}
                                                className="flex flex-col gap-2 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                                              >
                                                <div className="flex flex-wrap items-center gap-2">
                                                  <span className="font-mono font-semibold text-slate-900">
                                                    {bed.bed_label}
                                                  </span>
                                                  <StatusTag
                                                    tone={
                                                      bed.is_effectively_active
                                                        ? 'success'
                                                        : 'neutral'
                                                    }
                                                  >
                                                    {bed.is_effectively_active
                                                      ? 'Active'
                                                      : 'Inactive'}
                                                  </StatusTag>
                                                  <StatusTag
                                                    tone={
                                                      bed.is_occupied
                                                        ? 'brand'
                                                        : 'neutral'
                                                    }
                                                  >
                                                    {bed.is_occupied
                                                      ? 'Occupied'
                                                      : 'Vacant'}
                                                  </StatusTag>
                                                  {!bed.bed_is_active &&
                                                  !bed.is_effectively_active ? (
                                                    <span className="text-[11px] text-slate-500">
                                                      Bed disabled
                                                    </span>
                                                  ) : !bed.is_effectively_active ? (
                                                    <span className="text-[11px] text-slate-500">
                                                      Parent tier inactive
                                                    </span>
                                                  ) : null}
                                                </div>

                                                <div className="flex flex-wrap items-center gap-3 text-slate-600">
                                                  {bed.is_occupied &&
                                                  bed.active_tenant_id ? (
                                                    <>
                                                      <Link
                                                        href={`/tenants/${bed.active_tenant_id}`}
                                                        className="font-medium text-[#0F5C63] hover:text-[#0C4A50] hover:underline"
                                                      >
                                                        {bed.active_tenant_name ??
                                                          'View Tenant'}
                                                      </Link>
                                                      {bed.active_check_in_date ? (
                                                        <span className="font-mono text-[11px] tabular-nums text-slate-500">
                                                          Since{' '}
                                                          {formatDateIST(
                                                            bed.active_check_in_date,
                                                          )}
                                                        </span>
                                                      ) : null}
                                                    </>
                                                  ) : (
                                                    <span className="text-[11px] text-slate-400">
                                                      No active occupant
                                                    </span>
                                                  )}
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        ) : null}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Surface>
  );
}
