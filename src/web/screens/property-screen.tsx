import { ArrowLeft, Building2, ChevronDown, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';

import { getRoomBedOccupancySnapshot } from '@/lib/bookings';
import { computeRoomsSummary } from '@/utils/rooms';

import { SheetModal } from '../components/sheet-modal';
import { useWorkspace } from '../store';
import { ALL_PROPERTIES_ID } from '../types-ext';

type PropertyScreenProps = {
  onBack: () => void;
  onOpenPropertyPicker: () => void;
  onShowNotice: (msg: string, tone?: 'success' | 'error') => void;
};

export function PropertyScreen({
  onBack,
  onOpenPropertyPicker,
  onShowNotice,
}: PropertyScreenProps) {
  const {
    properties,
    rooms,
    tenants,
    movedOutTenants,
    bookings,
    selectedPropertyId,
    addRoom,
  } = useWorkspace();

  const [addRoomOpen, setAddRoomOpen] = useState(false);
  const [roomNumber, setRoomNumber] = useState('');
  const [floor, setFloor] = useState('1st Floor');
  const [totalBeds, setTotalBeds] = useState('2');
  const [roomPropId, setRoomPropId] = useState(
    selectedPropertyId !== ALL_PROPERTIES_ID ? selectedPropertyId : properties[0]?.id ?? ''
  );

  const selectedPropertyName = useMemo(() => {
    if (selectedPropertyId === ALL_PROPERTIES_ID) return 'All Properties';
    return properties.find((p) => p.id === selectedPropertyId)?.name ?? 'All Properties';
  }, [properties, selectedPropertyId]);

  const propertyMap = useMemo(
    () => new Map(properties.map((p) => [p.id, p.name])),
    [properties]
  );

  const summary = useMemo(
    () => computeRoomsSummary(rooms, selectedPropertyId),
    [rooms, selectedPropertyId]
  );

  const scopedRooms = useMemo(
    () =>
      rooms.filter(
        (r) => selectedPropertyId === ALL_PROPERTIES_ID || r.propertyId === selectedPropertyId
      ),
    [rooms, selectedPropertyId]
  );

  const handleCreateRoom = () => {
    const res = addRoom({
      propertyId: roomPropId || properties[0]?.id || '',
      roomNumber,
      floor,
      totalBeds: Number(totalBeds) || 2,
    });
    if (!res.ok) {
      onShowNotice(res.message, 'error');
      return;
    }
    setRoomNumber('');
    setAddRoomOpen(false);
    onShowNotice(`Room ${roomNumber.trim()} added.`, 'success');
  };

  return (
    <div className="px-4 pt-3 pb-28">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#111827] hover:bg-white/60">
            <ArrowLeft className="h-5 w-5" strokeWidth={2.2} />
          </button>
          <h1 className="text-[19px] font-semibold text-[#111827]">Property</h1>
        </div>
        <button
          type="button"
          onClick={onOpenPropertyPicker}
          className="inline-flex h-9 max-w-[180px] cursor-pointer items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white/80 px-3.5 text-[13px] font-medium text-[#111827]">
          <span className="truncate">{selectedPropertyName}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-[#475569]" />
        </button>
      </div>

      {/* Rooms Summary */}
      <div className="mb-4 grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-3">
          <div className="text-[20px] font-bold text-[#111827] tabular-nums">
            {summary.totalRoomsCount}
          </div>
          <div className="text-[11.5px] font-medium text-[#64748B]">Total Rooms</div>
        </div>
        <div className="rounded-2xl border border-[#B8E6CF] bg-[#E8F7F0]/70 p-3">
          <div className="text-[20px] font-bold text-[#0F7A4D] tabular-nums">
            {summary.vacantRoomsCount}
          </div>
          <div className="text-[11.5px] font-medium text-[#0F7A4D]">Vacant</div>
        </div>
        <div className="rounded-2xl border border-[#F8B8BC] bg-[#FDECEC]/70 p-3">
          <div className="text-[20px] font-bold text-[#C81E2C] tabular-nums">
            {summary.fullRoomsCount}
          </div>
          <div className="text-[11.5px] font-medium text-[#C81E2C]">Full</div>
        </div>
      </div>

      {/* Room List */}
      <div className="flex flex-col gap-2.5">
        {scopedRooms.map((room) => {
          const snap = getRoomBedOccupancySnapshot({
            room,
            activeTenants: tenants,
            movedOutTenants,
            bookings,
          });
          const status =
            snap.freeBeds <= 0
              ? { label: 'Full', cls: 'bg-[#FDECEC] text-[#C81E2C]' }
              : snap.occupiedByTenants === 0 && snap.heldByBookings === 0
                ? { label: 'Vacant', cls: 'bg-[#E8F7F0] text-[#0F7A4D]' }
                : { label: `${snap.freeBeds} Free`, cls: 'bg-[#EAF2FF] text-[#2563EB]' };

          return (
            <div
              key={room.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EAF2FF] text-[#2563EB]">
                  <Building2 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[#111827]">
                    Room {room.roomNumber}
                  </div>
                  <div className="truncate text-[12.5px] text-[#64748B]">
                    {propertyMap.get(room.propertyId) ?? 'Property'} · {room.floor}
                  </div>
                  <div className="mt-1 text-[12px] font-medium text-[#475569] tabular-nums">
                    {snap.occupiedByTenants}/{snap.totalBeds} occupied
                    {snap.heldByBookings > 0 ? ` · ${snap.heldByBookings} reserved` : ''}
                  </div>
                </div>
              </div>
              <span className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-semibold ${status.cls}`}>
                {status.label}
              </span>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => {
          setRoomPropId(
            selectedPropertyId !== ALL_PROPERTIES_ID ? selectedPropertyId : properties[0]?.id ?? ''
          );
          setAddRoomOpen(true);
        }}
        className="fixed bottom-[86px] right-4 z-30 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#2563EB] px-5 py-3 text-[14.5px] font-semibold text-white shadow-[0_6px_18px_rgba(37,99,235,0.35)] transition hover:bg-[#1D4ED8] sm:right-[calc(50%-204px)]">
        <Plus className="h-[18px] w-[18px]" strokeWidth={2.4} />
        <span>Add Room</span>
      </button>

      <SheetModal open={addRoomOpen} onClose={() => setAddRoomOpen(false)} ariaLabel="Add Room">
        <div className="flex items-center justify-between pb-3">
          <h2 className="text-[18px] font-semibold text-[#111827]">Add Room</h2>
          <button
            type="button"
            onClick={() => setAddRoomOpen(false)}
            className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#111827]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-col gap-3 pb-2">
          <label className="text-[13px] font-semibold text-[#111827]">
            Property
            <select
              value={roomPropId}
              onChange={(e) => setRoomPropId(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]">
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[13px] font-semibold text-[#111827]">
            Room Number
            <input
              value={roomNumber}
              onChange={(e) => setRoomNumber(e.target.value)}
              placeholder="e.g. 204"
              className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]"
            />
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-[13px] font-semibold text-[#111827]">
              Floor
              <input
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]"
              />
            </label>
            <label className="text-[13px] font-semibold text-[#111827]">
              Total Beds
              <input
                type="number"
                min={1}
                max={10}
                value={totalBeds}
                onChange={(e) => setTotalBeds(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]"
              />
            </label>
          </div>
          <button
            type="button"
            onClick={handleCreateRoom}
            className="mt-2 h-12 w-full cursor-pointer rounded-xl bg-[#2563EB] text-[15px] font-semibold text-white">
            Save Room
          </button>
        </div>
      </SheetModal>
    </div>
  );
}
