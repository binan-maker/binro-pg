import {
  AlertCircle,
  BedDouble,
  Building2,
  Camera,
  ChevronRight,
  CirclePlus,
  DoorOpen,
  Edit3,
  Gauge,
  Share2,
  Trash2,
  UserPlus,
  Wind,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  BUILT_IN_AMENITIES,
  BUILT_IN_FLOORS,
  MAX_ROOM_NAME_LENGTH,
  MAX_ROOM_PHOTOS,
  buildRoomShareMessage,
  formatInrAmount,
  formatPaiseAsRupeesString,
  validateRoomForm,
  type RoomFormFieldErrors,
} from '@/lib/room-form';
import type { MockRoom } from '@/types/home';
import type { RoomTab } from '@/types/property';
import {
  buildFilteredRooms,
  computeRoomDetailsSnapshot,
  computeRoomsSummary,
} from '@/utils/rooms';
import {
  PropertyPillButton,
  PropertySelectionSheet,
  SearchBar,
  SectionTabs,
  SubScreenHeader,
  SuccessModal,
} from '@/web/components/ui';
import { useAppState } from '@/web/context/AppStateContext';

const ROOM_TABS: readonly { id: RoomTab; label: string }[] = [
  { id: 'all', label: 'All Rooms' },
  { id: 'vacant', label: 'Vacant' },
  { id: 'occupied', label: 'Occupied' },
];

export function PropertyScreen() {
  const {
    properties,
    rooms,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
    navigate,
    setNotice,
  } = useAppState();

  const [activeTab, setActiveTab] = useState<RoomTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [propertySheetOpen, setPropertySheetOpen] = useState(false);

  const scopedRooms = useMemo(() => {
    const propIds = new Set(properties.map((p) => p.id));
    return rooms.filter((r) => propIds.has(r.propertyId));
  }, [properties, rooms]);

  const summary = useMemo(
    () => computeRoomsSummary(scopedRooms, selectedPropertyId),
    [scopedRooms, selectedPropertyId]
  );

  const filteredRooms = useMemo(
    () => buildFilteredRooms(scopedRooms, properties, selectedPropertyId, activeTab, searchQuery),
    [scopedRooms, properties, selectedPropertyId, activeTab, searchQuery]
  );

  const handleShare = async (e: React.MouseEvent, room: (typeof filteredRooms)[number]) => {
    e.stopPropagation();
    const message = buildRoomShareMessage({
      roomNumber: room.roomNumber,
      propertyName: room.propertyName,
      totalBeds: room.totalBeds,
      occupiedBeds: room.occupiedBeds,
      rentPerBed: room.rentPerBed,
      floor: room.floor,
    });
    try {
      if (navigator.share) {
        await navigator.share({ title: `Room ${room.roomNumber}`, text: message });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(message);
        setNotice({ title: 'Copied', message: 'Room details copied to clipboard.' });
      } else {
        setNotice({ title: `Room ${room.roomNumber}`, message });
      }
    } catch {
      // User dismissed share dialog
    }
  };

  return (
    <div className="min-h-full flex flex-col relative">
      <div className="w-full bg-primary-muted border-b border-primary-border px-4">
        <div className="max-w-[800px] mx-auto space-y-2.5 pt-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[20px] font-semibold text-ink">Property</h1>
            <PropertyPillButton
              label={selectedPropertyLabel}
              onClick={() => setPropertySheetOpen(true)}
            />
          </div>
          {properties.length > 0 && summary.totalRoomsCount > 0 && (
            <SectionTabs tabs={ROOM_TABS} activeTab={activeTab} onChange={setActiveTab} />
          )}
        </div>
      </div>

      <div className="max-w-[800px] w-full mx-auto px-4 pt-3.5 pb-24 space-y-3.5">
        {properties.length === 0 ? (
          <div className="bg-surface rounded-[16px] border border-line px-6 py-10 text-center">
            <div className="w-12 h-12 mx-auto rounded-[14px] bg-primary-muted text-primary flex items-center justify-center mb-3">
              <Building2 className="w-6 h-6" />
            </div>
            <h2 className="text-[16px] font-semibold text-ink">No properties added yet</h2>
            <p className="mt-1 text-[13.5px] text-ink-secondary">
              Add a property first to view rooms, occupancy summaries, and availability.
            </p>
          </div>
        ) : summary.totalRoomsCount === 0 ? (
          <div className="bg-surface rounded-[16px] border border-line px-6 py-10 text-center">
            <div className="w-12 h-12 mx-auto rounded-[14px] bg-primary-muted text-primary flex items-center justify-center mb-3">
              <DoorOpen className="w-6 h-6" />
            </div>
            <h2 className="text-[16px] font-semibold text-ink">No rooms added yet</h2>
            <p className="mt-1 text-[13.5px] text-ink-secondary">
              Tap Add Room to create your first room and configure beds and rent.
            </p>
          </div>
        ) : (
          <>
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder='Search "Room 101"'
            />

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Total Rooms', value: summary.totalRoomsCount, tone: 'text-ink' },
                { label: 'Vacant Rooms', value: summary.vacantRoomsCount, tone: 'text-success-text' },
                { label: 'Full Rooms', value: summary.fullRoomsCount, tone: 'text-primary' },
              ].map((s) => (
                <div
                  key={s.label}
                  className="bg-surface rounded-[14px] border border-line p-3 text-center"
                >
                  <div className={`text-[19px] font-semibold tabular-nums ${s.tone}`}>
                    {s.value}
                  </div>
                  <div className="text-[12px] font-medium text-ink-secondary mt-0.5 truncate">
                    {s.label}
                  </div>
                </div>
              ))}
            </div>

            {filteredRooms.length === 0 ? (
              <div className="bg-surface rounded-[14px] border border-line p-6 text-center text-[13.5px] text-ink-secondary">
                No rooms match this filter or search query.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredRooms.map((room) => {
                  const statusBadge =
                    room.status === 'vacant'
                      ? { label: 'Vacant', cls: 'bg-success-muted text-success-text' }
                      : room.status === 'full'
                        ? { label: 'Full', cls: 'bg-expense-muted text-expense-text' }
                        : { label: 'Occupied', cls: 'bg-primary-muted text-primary' };
                  return (
                    <div
                      key={room.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => navigate({ name: 'property-room-detail', roomId: room.id })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          navigate({ name: 'property-room-detail', roomId: room.id });
                        }
                      }}
                      className="bg-surface rounded-[16px] border border-line p-3.5 hover:border-primary-border transition cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[16px] font-semibold text-ink">
                              Room {room.roomNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-[8px] text-[11.5px] font-semibold ${statusBadge.cls}`}
                            >
                              {statusBadge.label}
                            </span>
                          </div>
                          <div className="text-[12.5px] text-ink-secondary mt-0.5 truncate">
                            {room.floor} · {room.propertyName}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleShare(e, room)}
                            aria-label={`Share Room ${room.roomNumber}`}
                            className="w-8.5 h-8.5 rounded-full border border-line bg-canvas flex items-center justify-center text-ink-secondary hover:text-primary cursor-pointer"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                          <ChevronRight className="w-4.5 h-4.5 text-ink-muted" />
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-line flex items-center justify-between text-[13px]">
                        <div className="flex items-center gap-3 text-ink-secondary tabular-nums">
                          <span className="flex items-center gap-1">
                            <BedDouble className="w-4 h-4 text-primary" />
                            {room.occupiedBeds}/{room.totalBeds} beds
                          </span>
                          {room.isAC && (
                            <span className="flex items-center gap-1 text-[12px]">
                              <Wind className="w-3.5 h-3.5 text-primary" /> AC
                            </span>
                          )}
                          {room.hasIndividualMeter && (
                            <span className="flex items-center gap-1 text-[12px]">
                              <Gauge className="w-3.5 h-3.5 text-primary" /> Meter
                            </span>
                          )}
                        </div>
                        {room.rentPerBed !== undefined && (
                          <span className="font-semibold text-ink tabular-nums">
                            {formatInrAmount(room.rentPerBed)}/bed
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => navigate({ name: 'property-add-room' })}
        className="fixed right-4 bottom-20 z-30 min-h-[50px] px-4.5 rounded-full bg-primary text-white text-[15px] font-semibold flex items-center gap-2 shadow-lg hover:bg-primary-accent transition cursor-pointer"
      >
        <CirclePlus className="w-5 h-5" />
        <span>Add Room</span>
      </button>

      <PropertySelectionSheet
        open={propertySheetOpen}
        properties={properties}
        selectedPropertyId={selectedPropertyId}
        onClose={() => setPropertySheetOpen(false)}
        onSelect={selectProperty}
        onAddNewProperty={openAddPropertyModal}
      />
    </div>
  );
}

export function RoomDetailScreen({ roomId }: { roomId: string }) {
  const {
    properties,
    rooms,
    tenants,
    movedOutTenants,
    activeTenantStatuses,
    financialRecords,
    deleteRoom,
    goBack,
    navigate,
    setNotice,
  } = useAppState();

  const room = rooms.find((r) => r.id === roomId) ?? null;
  const property = room ? properties.find((p) => p.id === room.propertyId) : undefined;

  const snapshot = useMemo(() => {
    if (!room) return null;
    return computeRoomDetailsSnapshot({
      room,
      allRooms: rooms,
      tenants,
      movedOutTenants,
      activeTenantStatuses,
      financialRecords,
    });
  }, [room, rooms, tenants, movedOutTenants, activeTenantStatuses, financialRecords]);

  if (!room || !snapshot) {
    return (
      <div className="max-w-[800px] mx-auto px-4 pb-8">
        <SubScreenHeader title="Room Details" onBack={() => goBack({ name: 'property' })} />
        <div className="mt-6 bg-surface rounded-[16px] border border-line p-8 text-center">
          <p className="text-[16px] font-semibold text-ink">Room not found</p>
          <p className="mt-1 text-[13.5px] text-ink-secondary">
            This room may have been deleted.
          </p>
        </div>
      </div>
    );
  }

  const handleDelete = () => {
    const res = deleteRoom(room.id);
    if (!res.ok) {
      setNotice({ title: 'Cannot Delete Room', message: res.message });
      return;
    }
    navigate({ name: 'property' });
  };

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title={`Room ${room.roomNumber}`}
        subtitle={`${room.floor} · ${property?.name ?? 'Property'}`}
        onBack={() => goBack({ name: 'property' })}
        rightAction={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigate({ name: 'property-edit-room', roomId: room.id })}
              aria-label="Edit room"
              className="w-9 h-9 rounded-full bg-surface border border-line flex items-center justify-center text-primary hover:bg-primary-muted cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDelete}
              aria-label="Delete room"
              className="w-9 h-9 rounded-full bg-expense-muted border border-expense-border flex items-center justify-center text-expense cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        }
      />

      <div className="pt-4 space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-surface rounded-[14px] border border-line p-3 text-center">
            <div className="text-[19px] font-semibold text-ink tabular-nums">
              {snapshot.occupiedBeds}/{room.totalBeds}
            </div>
            <div className="text-[12px] text-ink-secondary">Occupied</div>
          </div>
          <div className="bg-surface rounded-[14px] border border-line p-3 text-center">
            <div className="text-[19px] font-semibold text-success-text tabular-nums">
              {snapshot.vacantBeds}
            </div>
            <div className="text-[12px] text-ink-secondary">Vacant Beds</div>
          </div>
          <div className="bg-surface rounded-[14px] border border-line p-3 text-center">
            <div className="text-[19px] font-semibold text-primary tabular-nums">
              {room.rentPerBed !== undefined ? formatInrAmount(room.rentPerBed) : '—'}
            </div>
            <div className="text-[12px] text-ink-secondary">Rent / Bed</div>
          </div>
        </div>

        <div className="bg-surface rounded-[16px] border border-line p-4 space-y-2.5">
          <h2 className="text-[15px] font-semibold text-ink">Room Configuration</h2>
          <div className="flex flex-wrap gap-2 text-[12.5px]">
            <span className="px-2.5 py-1 rounded-[8px] bg-canvas border border-line text-ink-secondary">
              {room.isAC ? 'AC Room' : 'Non-AC Room'}
            </span>
            <span className="px-2.5 py-1 rounded-[8px] bg-canvas border border-line text-ink-secondary">
              {room.hasIndividualMeter ? 'Individual Meter' : 'Shared Meter'}
            </span>
            {room.amenities?.map((a) => (
              <span
                key={a}
                className="px-2.5 py-1 rounded-[8px] bg-primary-muted text-primary font-medium"
              >
                {a}
              </span>
            ))}
          </div>
        </div>

        {room.photos && room.photos.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {room.photos.map((src, i) => (
              <img
                key={i}
                src={src}
                alt={`Room ${room.roomNumber} photo ${i + 1}`}
                className="w-full h-32 object-cover rounded-[12px] border border-line"
              />
            ))}
          </div>
        )}

        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-ink">
              Assigned Tenants ({snapshot.assignedTenants.length})
            </h2>
            {snapshot.vacantBeds > 0 && (
              <button
                type="button"
                onClick={() =>
                  navigate({
                    name: 'tenants-add',
                    propertyId: room.propertyId,
                    roomId: room.id,
                  })
                }
                className="flex items-center gap-1 text-[13.5px] font-semibold text-primary cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                Assign Tenant
              </button>
            )}
          </div>

          {snapshot.assignedTenants.length === 0 ? (
            <div className="bg-surface rounded-[14px] border border-line p-6 text-center text-[13.5px] text-ink-secondary">
              No active tenants assigned to this room yet.
            </div>
          ) : (
            <div className="space-y-2">
              {snapshot.assignedTenants.map((t) => (
                <div
                  key={t.id}
                  className="bg-surface rounded-[14px] border border-line p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-semibold text-ink truncate">{t.name}</div>
                    <div className="text-[12.5px] text-ink-secondary">
                      {t.bedLabel} · {t.statusLabel}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-[13.5px] font-semibold tabular-nums ${
                        t.pendingDueAmount > 0 ? 'text-expense-text' : 'text-success-text'
                      }`}
                    >
                      {t.pendingDueAmount > 0
                        ? `Due ${formatInrAmount(t.pendingDueAmount)}`
                        : 'No dues'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function RoomFormScreen({
  mode,
  roomId,
}: {
  mode: 'create' | 'edit';
  roomId?: string;
}) {
  const {
    properties,
    rooms,
    selectedPropertyId,
    addRoom,
    updateRoom,
    openAddPropertyModal,
    goBack,
    navigate,
  } = useAppState();

  const initialRoom: MockRoom | undefined =
    mode === 'edit' && roomId ? rooms.find((r) => r.id === roomId) : undefined;

  const [propertyId, setPropertyId] = useState(
    initialRoom?.propertyId ??
      (selectedPropertyId !== 'all' ? selectedPropertyId : (properties[0]?.id ?? ''))
  );
  const [roomNumber, setRoomNumber] = useState(initialRoom?.roomNumber ?? '');
  const [totalBeds, setTotalBeds] = useState<number>(initialRoom?.totalBeds ?? 2);
  const [floor, setFloor] = useState(initialRoom?.floor ?? BUILT_IN_FLOORS[0] ?? 'Ground Floor');
  const [rentPerBed, setRentPerBed] = useState(
    initialRoom?.rentPerBedPaise
      ? formatPaiseAsRupeesString(initialRoom.rentPerBedPaise)
      : initialRoom?.rentPerBed
        ? String(initialRoom.rentPerBed)
        : ''
  );
  const [hasIndividualMeter, setHasIndividualMeter] = useState(
    Boolean(initialRoom?.hasIndividualMeter)
  );
  const [isAC, setIsAC] = useState(Boolean(initialRoom?.isAC));
  const [amenities, setAmenities] = useState<string[]>(
    initialRoom?.amenities ? [...initialRoom.amenities] : []
  );
  const [photos, setPhotos] = useState<string[]>(
    initialRoom?.photos ? [...initialRoom.photos] : []
  );
  const [errors, setErrors] = useState<RoomFormFieldErrors>({});
  const [savedRoom, setSavedRoom] = useState<string | null>(null);

  const toggleAmenity = (name: string) => {
    setAmenities((prev) =>
      prev.includes(name) ? prev.filter((a) => a !== name) : [...prev, name]
    );
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    files.slice(0, MAX_ROOM_PHOTOS - photos.length).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setPhotos((prev) =>
            prev.length < MAX_ROOM_PHOTOS ? [...prev, reader.result as string] : prev
          );
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateRoomForm(
      {
        propertyId,
        roomNumber,
        totalBeds,
        floor,
        rentPerBed,
        hasIndividualMeter,
        isAC,
        amenities,
        photos,
      },
      {
        existingRooms: rooms,
        validPropertyIds: properties.map((p) => p.id),
        excludeRoomId: initialRoom?.id,
        existingOccupiedBeds: initialRoom?.occupiedBeds ?? 0,
      }
    );

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    const payload = {
      propertyId,
      roomNumber,
      totalBeds,
      floor,
      rentPerBed,
      hasIndividualMeter,
      isAC,
      amenities,
      photos,
    };

    const result =
      mode === 'edit' && initialRoom ? updateRoom(initialRoom.id, payload) : addRoom(payload);
    setSavedRoom(result.roomNumber);
  };

  const inputClass =
    'w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary';

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title={mode === 'edit' ? 'Edit Room' : 'Add Room'}
        onBack={() => goBack({ name: 'property' })}
      />

      {properties.length === 0 ? (
        <div className="mt-6 bg-surface rounded-[16px] border border-line p-8 text-center">
          <p className="text-[16px] font-semibold text-ink">Add a property first</p>
          <p className="mt-1 text-[13.5px] text-ink-secondary">
            Rooms must belong to a property.
          </p>
          <button
            type="button"
            onClick={openAddPropertyModal}
            className="mt-4 px-5 min-h-[44px] rounded-[12px] bg-primary text-white text-[14.5px] font-semibold cursor-pointer"
          >
            Add Property
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="pt-4 space-y-4">
          {mode === 'create' && (
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Property <span className="text-expense-text">*</span>
              </label>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className={inputClass}
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {errors.propertyId && (
                <p className="mt-1 flex items-center gap-1 text-[12.5px] text-expense-text">
                  <AlertCircle className="w-3.5 h-3.5" /> {errors.propertyId}
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Room Number / Name <span className="text-expense-text">*</span>
              </label>
              <input
                type="text"
                maxLength={MAX_ROOM_NAME_LENGTH}
                value={roomNumber}
                onChange={(e) => {
                  setRoomNumber(e.target.value);
                  setErrors((p) => ({ ...p, roomNumber: undefined }));
                }}
                placeholder="e.g. 101"
                className={inputClass}
              />
              {errors.roomNumber && (
                <p className="mt-1 text-[12.5px] text-expense-text">{errors.roomNumber}</p>
              )}
            </div>

            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Total Beds <span className="text-expense-text">*</span>
              </label>
              <select
                value={totalBeds}
                onChange={(e) => setTotalBeds(Number(e.target.value))}
                className={inputClass}
              >
                {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'Bed' : 'Beds'}
                  </option>
                ))}
              </select>
              {errors.totalBeds && (
                <p className="mt-1 text-[12.5px] text-expense-text">{errors.totalBeds}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Floor <span className="text-expense-text">*</span>
              </label>
              <select
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className={inputClass}
              >
                {BUILT_IN_FLOORS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              {errors.floor && <p className="mt-1 text-[12.5px] text-expense-text">{errors.floor}</p>}
            </div>

            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Rent per Bed (₹) <span className="text-expense-text">*</span>
              </label>
              <input
                type="number"
                min="0"
                value={rentPerBed}
                onChange={(e) => {
                  setRentPerBed(e.target.value);
                  setErrors((p) => ({ ...p, rentPerBed: undefined }));
                }}
                placeholder="e.g. 7500"
                className={`${inputClass} tabular-nums`}
              />
              {errors.rentPerBed && (
                <p className="mt-1 text-[12.5px] text-expense-text">{errors.rentPerBed}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="bg-surface rounded-[12px] border border-line p-3 flex items-center justify-between cursor-pointer">
              <span className="text-[14px] font-medium text-ink">AC Room</span>
              <input
                type="checkbox"
                checked={isAC}
                onChange={(e) => setIsAC(e.target.checked)}
                className="w-4.5 h-4.5 accent-primary"
              />
            </label>
            <label className="bg-surface rounded-[12px] border border-line p-3 flex items-center justify-between cursor-pointer">
              <span className="text-[14px] font-medium text-ink">Individual Meter</span>
              <input
                type="checkbox"
                checked={hasIndividualMeter}
                onChange={(e) => setHasIndividualMeter(e.target.checked)}
                className="w-4.5 h-4.5 accent-primary"
              />
            </label>
          </div>

          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-2">Amenities</label>
            <div className="flex flex-wrap gap-2">
              {BUILT_IN_AMENITIES.map((a) => {
                const selected = amenities.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAmenity(a)}
                    className={`px-3 py-1.5 rounded-full border text-[13px] font-medium transition cursor-pointer ${
                      selected
                        ? 'bg-primary-muted border-primary text-primary'
                        : 'bg-surface border-line text-ink-secondary hover:bg-canvas'
                    }`}
                  >
                    {a}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-2">
              Photos (Optional, up to {MAX_ROOM_PHOTOS})
            </label>
            <div className="flex flex-wrap gap-2">
              {photos.map((src, i) => (
                <div key={i} className="relative w-20 h-20 rounded-[12px] overflow-hidden border border-line">
                  <img src={src} alt={`Room preview ${i + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white text-[11px] flex items-center justify-center cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}
              {photos.length < MAX_ROOM_PHOTOS && (
                <label className="w-20 h-20 rounded-[12px] border border-dashed border-primary bg-primary-muted text-primary flex flex-col items-center justify-center gap-0.5 cursor-pointer">
                  <Camera className="w-5 h-5" />
                  <span className="text-[11px] font-medium">Add</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          <button
            type="submit"
            className="w-full min-h-[50px] rounded-[14px] bg-primary text-white text-[15.5px] font-semibold hover:bg-primary-accent transition cursor-pointer"
          >
            {mode === 'edit' ? 'Save Changes' : 'Add Room'}
          </button>
        </form>
      )}

      <SuccessModal
        open={savedRoom !== null}
        title={mode === 'edit' ? 'Room Updated' : 'Room Added'}
        message={`Room ${savedRoom ?? ''} has been saved successfully.`}
        buttonLabel="Back to Rooms"
        onConfirm={() => {
          setSavedRoom(null);
          navigate({ name: 'property' });
        }}
      />
    </div>
  );
}
