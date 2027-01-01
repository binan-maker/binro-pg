import { DEMO_OWNER_ID } from '@/lib/staff-service';
import { getBedLabelForIndex } from '@/lib/tenant-form';
import {
  generateTenantId,
  normalizeOptionalEmail,
  normalizeOwnerId,
  validateTenantPropertyRoomRelationship,
} from '@/lib/tenant-foundation';
import type {
  AddBookingInput,
  BookingActionResult,
  BookingDatePreset,
  BookingFilterState,
  BookingFormErrors,
  BookingHistoryEvent,
  BookingRecord,
  BookingStatus,
  BookingsSummaryData,
  MoveInHistoryDatePreset,
  MoveInHistoryFilterState,
  MoveInHistoryItem,
} from '@/types/bookings';
import type { MockProperty, MockRoom, MockTenant } from '@/types/home';
import type { MovedOutTenantRecord, TenancyHistoryEntry } from '@/types/tenants';
import { getTodayDateString, isValidDateString } from '@/utils/finance';

const VALID_BOOKING_STATUSES = new Set<BookingStatus>(['pending', 'accepted', 'cancelled']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizePhoneDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 10);
}

function formatBookingPhone(countryCode: string, phoneNumber: string): string {
  const code = countryCode.trim() || '+91';
  const digits = sanitizePhoneDigits(phoneNumber);
  if (digits.length === 10) {
    return `${code} ${digits}`;
  }
  return `${code} ${phoneNumber.trim()}`.trim();
}

function parseOptionalAmount(raw?: string | number): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return undefined;
    return Math.round(raw);
  }
  const cleaned = raw.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.round(parsed);
}

function shiftDateISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getMonthPrefix(dateISO: string): string {
  return dateISO.slice(0, 7);
}

function getPreviousMonthPrefix(dateISO: string): string {
  const [y, m] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 2, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function buildEvent(params: {
  type: BookingHistoryEvent['type'];
  timestamp: string;
  actorName?: string;
  note?: string;
}): BookingHistoryEvent {
  return {
    id: generateTenantId(),
    type: params.type,
    timestamp: params.timestamp,
    ...(params.actorName?.trim() ? { actorName: params.actorName.trim() } : {}),
    ...(params.note?.trim() ? { note: params.note.trim() } : {}),
  };
}

function resolveMutationOwnerId(params: {
  currentOwnerId?: string | null;
  isDemoMode: boolean;
}): { ok: true; ownerId: string } | { ok: false; message: string } {
  if (params.isDemoMode) {
    return { ok: true, ownerId: DEMO_OWNER_ID };
  }
  const normalized = normalizeOwnerId(params.currentOwnerId);
  if (!normalized || normalized === DEMO_OWNER_ID) {
    return {
      ok: false,
      message: 'Please sign in as the property owner before managing bookings.',
    };
  }
  return { ok: true, ownerId: normalized };
}

function checkBookingOwnerAccess(params: {
  booking: BookingRecord;
  currentOwnerId?: string | null;
  isDemoMode: boolean;
}): { ok: true; ownerId: string } | { ok: false; message: string } {
  const ownerCheck = resolveMutationOwnerId(params);
  if (!ownerCheck.ok) return ownerCheck;

  if (params.isDemoMode) {
    return ownerCheck;
  }

  const bookingOwnerId = normalizeOwnerId(params.booking.ownerId);
  if (!bookingOwnerId || bookingOwnerId !== ownerCheck.ownerId) {
    return {
      ok: false,
      message: 'This booking belongs to a different owner account.',
    };
  }
  return ownerCheck;
}

/**
 * Normalizes persisted bookings safely for backward compatibility with older snapshots.
 * Never fabricates missing owner IDs unless explicitly opted in.
 */
export function normalizeWorkspaceBookings(params: {
  bookings?: readonly BookingRecord[];
  authenticatedOwnerId?: string | null;
  allowMissingOwnerBackfill?: boolean;
}): { bookings: BookingRecord[]; changed: boolean } {
  const rawList = Array.isArray(params.bookings) ? params.bookings : [];
  if (rawList.length === 0) {
    return { bookings: [], changed: false };
  }

  const seenIds = new Set<string>();
  const normalizedOwner = normalizeOwnerId(params.authenticatedOwnerId);
  let changed = false;
  const result: BookingRecord[] = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') {
      changed = true;
      continue;
    }

    let id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || seenIds.has(id)) {
      id = generateTenantId(seenIds);
      changed = true;
    }
    seenIds.add(id);

    const status: BookingStatus = VALID_BOOKING_STATUSES.has(item.status)
      ? item.status
      : 'pending';
    if (status !== item.status) changed = true;

    const existingOwner = normalizeOwnerId(item.ownerId);
    const ownerId =
      existingOwner ??
      (params.allowMissingOwnerBackfill && normalizedOwner ? normalizedOwner : undefined);
    if (ownerId !== item.ownerId) changed = true;

    const history = Array.isArray(item.history) ? [...item.history] : [];
    if (!Array.isArray(item.history)) changed = true;

    const linkedTenantId =
      typeof item.linkedTenantId === 'string' && item.linkedTenantId.trim()
        ? item.linkedTenantId.trim()
        : null;
    if (linkedTenantId !== item.linkedTenantId) changed = true;

    const actualMoveInDate =
      typeof item.actualMoveInDate === 'string' && isValidDateString(item.actualMoveInDate)
        ? item.actualMoveInDate
        : null;
    if (actualMoveInDate !== item.actualMoveInDate) changed = true;

    const normalizedEmail = normalizeOptionalEmail(item.email);
    if (normalizedEmail !== item.email) changed = true;

    result.push({
      ...item,
      id,
      ...(ownerId ? { ownerId } : {}),
      email: normalizedEmail,
      status,
      linkedTenantId,
      actualMoveInDate,
      history,
    });
  }

  return { bookings: result, changed };
}

function resolveBedSlotIndex(label?: string): number | null {
  if (!label) return null;
  const normalized = label.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return null;

  const numericMatch = /^bed\s+(\d+)$/.exec(normalized);
  if (numericMatch) {
    const parsed = Number(numericMatch[1]);
    return Number.isInteger(parsed) && parsed > 0 ? parsed - 1 : null;
  }

  const letterMatch = /^bed\s+([a-z])$/.exec(normalized);
  if (letterMatch) {
    return letterMatch[1].charCodeAt(0) - 97;
  }

  return null;
}

function bedLabelMatchesTakenSet(label: string, takenLabels: ReadonlySet<string>): boolean {
  const normalized = label.trim().toLowerCase();
  if (!normalized) return false;
  if (takenLabels.has(normalized)) return true;

  const targetSlot = resolveBedSlotIndex(normalized);
  if (targetSlot === null) return false;

  for (const taken of takenLabels) {
    if (resolveBedSlotIndex(taken) === targetSlot) {
      return true;
    }
  }
  return false;
}

/**
 * Counts active occupants and accepted un-moved-in booking holds for a given room.
 * Prevents double allocation of beds across active tenants and accepted bookings.
 */
export function getRoomBedOccupancySnapshot(params: {
  room: MockRoom;
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  bookings: readonly BookingRecord[];
  excludeBookingId?: string;
  excludedTenantIds?: ReadonlySet<string>;
}): {
  totalBeds: number;
  occupiedByTenants: number;
  heldByBookings: number;
  freeBeds: number;
  takenBedLabels: Set<string>;
} {
  const movedOutIds = new Set(params.movedOutTenants.map((item) => item.id));
  const roomOwnerId = normalizeOwnerId(params.room.ownerId);
  const takenBedLabels = new Set<string>();
  let occupiedByTenants = 0;

  for (const tenant of params.activeTenants) {
    if (params.excludedTenantIds?.has(tenant.id)) continue;
    if (movedOutIds.has(tenant.id)) continue;
    const matchesRoom =
      tenant.roomId === params.room.id ||
      (!tenant.roomId &&
        tenant.propertyId === params.room.propertyId &&
        tenant.roomNumber === params.room.roomNumber);
    if (!matchesRoom) continue;
    occupiedByTenants += 1;
    if (tenant.bedLabel?.trim()) {
      takenBedLabels.add(tenant.bedLabel.trim().toLowerCase());
    }
  }

  let heldByBookings = 0;
  for (const booking of params.bookings) {
    if (params.excludeBookingId && booking.id === params.excludeBookingId) continue;
    if (booking.status !== 'accepted') continue;
    if (booking.linkedTenantId) continue;
    if (booking.roomId !== params.room.id) continue;
    const bookingOwnerId = normalizeOwnerId(booking.ownerId);
    if (roomOwnerId && bookingOwnerId && roomOwnerId !== bookingOwnerId) continue;
    heldByBookings += 1;
    if (booking.bedLabel?.trim()) {
      takenBedLabels.add(booking.bedLabel.trim().toLowerCase());
    }
  }

  const totalBeds = Math.max(0, Math.round(params.room.totalBeds));
  const freeBeds = Math.max(0, totalBeds - occupiedByTenants - heldByBookings);

  return {
    totalBeds,
    occupiedByTenants,
    heldByBookings,
    freeBeds,
    takenBedLabels,
  };
}

export function getAvailableBedLabelsForRoom(params: {
  room: MockRoom;
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  bookings: readonly BookingRecord[];
  excludeBookingId?: string;
  excludedTenantIds?: ReadonlySet<string>;
}): string[] {
  const snapshot = getRoomBedOccupancySnapshot(params);
  const labels: string[] = [];
  for (let i = 1; i <= snapshot.totalBeds; i += 1) {
    const label = `Bed ${i}`;
    if (!bedLabelMatchesTakenSet(label, snapshot.takenBedLabels)) {
      labels.push(label);
    }
  }
  return labels;
}

/**
 * Allocates a bed in a room while respecting both active tenant occupancy and
 * accepted, un-moved-in booking reservations via getRoomBedOccupancySnapshot().
 * When `preferredBedLabel` is supplied (e.g., completing move-in from an accepted
 * booking), it fails if that specific bed is already occupied or reserved instead
 * of silently reassigning a different bed.
 */
export function allocateBedWithBookingHolds(params: {
  room: MockRoom;
  activeTenantsForRoom: readonly MockTenant[];
  bookings: readonly BookingRecord[];
  movedOutTenants?: readonly MovedOutTenantRecord[];
  excludeBookingId?: string;
  excludedTenantIds?: ReadonlySet<string>;
  preferredBedLabel?: string;
}): { ok: true; bedLabel: string; bedIndex: number } | { ok: false; error: string } {
  const occupancy = getRoomBedOccupancySnapshot({
    room: params.room,
    activeTenants: params.activeTenantsForRoom,
    movedOutTenants: params.movedOutTenants ?? [],
    bookings: params.bookings,
    excludeBookingId: params.excludeBookingId,
    excludedTenantIds: params.excludedTenantIds,
  });

  if (occupancy.totalBeds <= 0) {
    return { ok: false, error: `Room ${params.room.roomNumber} has no configured beds.` };
  }

  if (occupancy.freeBeds <= 0) {
    if (occupancy.heldByBookings > 0 && occupancy.occupiedByTenants < occupancy.totalBeds) {
      return {
        ok: false,
        error: `Room ${params.room.roomNumber} has no available beds because remaining beds are reserved by accepted bookings.`,
      };
    }
    return { ok: false, error: `Room ${params.room.roomNumber} is already full.` };
  }

  const preferred = params.preferredBedLabel?.trim();
  if (preferred) {
    if (bedLabelMatchesTakenSet(preferred, occupancy.takenBedLabels)) {
      return {
        ok: false,
        error: `${preferred} in Room ${params.room.roomNumber} is already occupied or reserved.`,
      };
    }
    const slotIndex = resolveBedSlotIndex(preferred);
    return {
      ok: true,
      bedLabel: preferred,
      bedIndex: slotIndex !== null ? slotIndex : 0,
    };
  }

  for (let i = 0; i < occupancy.totalBeds; i += 1) {
    const candidate = getBedLabelForIndex(i);
    if (!bedLabelMatchesTakenSet(candidate, occupancy.takenBedLabels)) {
      return { ok: true, bedLabel: candidate, bedIndex: i };
    }
  }

  return { ok: false, error: `Room ${params.room.roomNumber} has no available beds.` };
}

/**
 * Validates ownership, lifecycle status, and strict property/room match when
 * completing tenant move-in from an accepted booking.
 */
export function validateBookingMoveInTarget(params: {
  booking: BookingRecord;
  propertyId: string;
  roomId: string;
  currentOwnerId?: string | null;
  isDemoMode: boolean;
}):
  | { ok: true; ownerId: string }
  | { ok: false; message: string; field?: 'propertyId' | 'roomId' } {
  const ownerCheck = checkBookingOwnerAccess({
    booking: params.booking,
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
  });
  if (!ownerCheck.ok) return ownerCheck;

  if (params.booking.status !== 'accepted') {
    return {
      ok: false,
      message: 'Accept this booking before completing tenant move-in.',
    };
  }
  if (params.booking.linkedTenantId) {
    return {
      ok: false,
      message: 'A tenant has already been moved in from this booking.',
    };
  }
  if (params.propertyId !== params.booking.propertyId) {
    return {
      ok: false,
      field: 'propertyId',
      message: 'Selected property does not match the accepted booking.',
    };
  }
  if (params.roomId !== params.booking.roomId) {
    return {
      ok: false,
      field: 'roomId',
      message: `Selected room does not match the accepted booking (Room ${params.booking.roomNumber}).`,
    };
  }

  return { ok: true, ownerId: ownerCheck.ownerId };
}

export function createBookingRecord(params: {
  input: AddBookingInput;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  bookings: readonly BookingRecord[];
  currentOwnerId?: string | null;
  isDemoMode: boolean;
  nowISO?: string;
  todayISO?: string;
}): BookingActionResult {
  const ownerCheck = resolveMutationOwnerId({
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
  });
  if (!ownerCheck.ok) {
    return ownerCheck;
  }

  const errors: BookingFormErrors = {};
  const fullName = params.input.fullName.trim();
  if (fullName.length < 2) {
    errors.fullName = 'Enter the guest name (at least 2 characters).';
  }

  const phoneCountryCode = (params.input.phoneCountryCode ?? '+91').trim() || '+91';
  const phoneDigits = sanitizePhoneDigits(params.input.phoneNumber ?? '');
  if (phoneDigits.length !== 10) {
    errors.phoneNumber = 'Enter a valid 10-digit mobile number.';
  }

  const email = normalizeOptionalEmail(params.input.email);
  if (email && !EMAIL_REGEX.test(email)) {
    errors.email = 'Enter a valid email address or leave it blank.';
  }

  const today = params.todayISO ?? getTodayDateString();
  const bookingDate = params.input.bookingDate?.trim() || today;
  if (!isValidDateString(bookingDate)) {
    errors.bookingDate = 'Enter a valid booking date.';
  }

  const expectedMoveInDate = params.input.expectedMoveInDate?.trim() || '';
  if (!isValidDateString(expectedMoveInDate)) {
    errors.expectedMoveInDate = 'Select a valid expected move-in date.';
  } else if (isValidDateString(bookingDate) && expectedMoveInDate < bookingDate) {
    errors.expectedMoveInDate = 'Expected move-in date cannot be before the booking date.';
  }

  const relationship = validateTenantPropertyRoomRelationship({
    propertyId: params.input.propertyId?.trim() || '',
    roomId: params.input.roomId?.trim() || '',
    properties: params.properties,
    rooms: params.rooms,
  });
  if (!relationship.ok) {
    if (!params.input.propertyId?.trim()) {
      errors.propertyId = relationship.message;
    } else {
      errors.roomId = relationship.message;
    }
  }

  if (Object.keys(errors).length > 0 || !relationship.ok) {
    const firstMsg = Object.values(errors)[0] ?? 'Please review the booking details.';
    return { ok: false, message: firstMsg, errors };
  }

  const targetRoom = relationship.room;
  const requestedBed = params.input.bedLabel?.trim() || undefined;
  const occupancy = getRoomBedOccupancySnapshot({
    room: targetRoom,
    activeTenants: params.activeTenants,
    movedOutTenants: params.movedOutTenants,
    bookings: params.bookings,
  });

  if (occupancy.freeBeds <= 0) {
    return {
      ok: false,
      message: `Room ${targetRoom.roomNumber} has no available beds right now.`,
      errors: { roomId: `Room ${targetRoom.roomNumber} is currently full.` },
    };
  }

  if (requestedBed && bedLabelMatchesTakenSet(requestedBed, occupancy.takenBedLabels)) {
    return {
      ok: false,
      message: `${requestedBed} in Room ${targetRoom.roomNumber} is already occupied or reserved.`,
      errors: { bedLabel: `${requestedBed} is already taken.` },
    };
  }

  const existingIds = new Set(params.bookings.map((item) => item.id));
  const nowISO = params.nowISO ?? new Date().toISOString();
  const expectedRentAmount = parseOptionalAmount(params.input.expectedRentAmount);
  const expectedDepositAmount = parseOptionalAmount(params.input.expectedDepositAmount);

  const booking: BookingRecord = {
    id: generateTenantId(existingIds),
    ownerId: ownerCheck.ownerId,
    propertyId: relationship.property.id,
    roomId: targetRoom.id,
    roomNumber: targetRoom.roomNumber,
    ...(requestedBed ? { bedLabel: requestedBed } : {}),
    fullName,
    phoneCountryCode,
    phoneNumber: phoneDigits,
    phone: formatBookingPhone(phoneCountryCode, phoneDigits),
    ...(email ? { email } : {}),
    ...(params.input.gender ? { gender: params.input.gender } : {}),
    ...(params.input.rentalType ? { rentalType: params.input.rentalType } : {}),
    ...(expectedRentAmount !== undefined ? { expectedRentAmount } : {}),
    ...(expectedDepositAmount !== undefined ? { expectedDepositAmount } : {}),
    bookingDate,
    expectedMoveInDate,
    actualMoveInDate: null,
    ...(params.input.notes?.trim() ? { notes: params.input.notes.trim() } : {}),
    status: 'pending',
    linkedTenantId: null,
    createdAt: nowISO,
    updatedAt: nowISO,
    history: [
      buildEvent({
        type: 'created',
        timestamp: nowISO,
        actorName: params.input.actorName,
        note: `Booking created for Room ${targetRoom.roomNumber}${requestedBed ? ` (${requestedBed})` : ''}`,
      }),
    ],
  };

  return { ok: true, booking };
}

/**
 * Accepts a pending booking ONLY after validating ownership, status transition,
 * property/room relationship, and bed availability (including other accepted holds).
 * Never creates a tenant record and never sets `actualMoveInDate`.
 */
export function evaluateBookingAcceptance(params: {
  booking: BookingRecord;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  bookings: readonly BookingRecord[];
  currentOwnerId?: string | null;
  isDemoMode: boolean;
  acceptedAt?: string;
  actorName?: string;
}): BookingActionResult {
  const ownerCheck = checkBookingOwnerAccess({
    booking: params.booking,
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
  });
  if (!ownerCheck.ok) return ownerCheck;

  if (params.booking.status === 'accepted') {
    return { ok: false, message: 'This booking has already been accepted.' };
  }
  if (params.booking.status === 'cancelled') {
    return { ok: false, message: 'Cancelled bookings cannot be accepted.' };
  }
  if (params.booking.linkedTenantId) {
    return { ok: false, message: 'This booking is already linked to a tenant.' };
  }

  const relationship = validateTenantPropertyRoomRelationship({
    propertyId: params.booking.propertyId,
    roomId: params.booking.roomId,
    properties: params.properties,
    rooms: params.rooms,
  });
  if (!relationship.ok) {
    return { ok: false, message: relationship.message };
  }

  const occupancy = getRoomBedOccupancySnapshot({
    room: relationship.room,
    activeTenants: params.activeTenants,
    movedOutTenants: params.movedOutTenants,
    bookings: params.bookings,
    excludeBookingId: params.booking.id,
  });

  if (occupancy.freeBeds <= 0) {
    return {
      ok: false,
      message: `Room ${relationship.room.roomNumber} has no free beds available to accept this booking.`,
    };
  }

  if (
    params.booking.bedLabel?.trim() &&
    bedLabelMatchesTakenSet(params.booking.bedLabel, occupancy.takenBedLabels)
  ) {
    return {
      ok: false,
      message: `${params.booking.bedLabel} in Room ${relationship.room.roomNumber} is already occupied or held by another accepted booking.`,
    };
  }

  const acceptedAt = params.acceptedAt ?? new Date().toISOString();
  const updated: BookingRecord = {
    ...params.booking,
    ownerId: ownerCheck.ownerId,
    status: 'accepted',
    acceptedAt,
    updatedAt: acceptedAt,
    roomNumber: relationship.room.roomNumber,
    history: [
      ...params.booking.history,
      buildEvent({
        type: 'accepted',
        timestamp: acceptedAt,
        actorName: params.actorName,
        note: `Booking accepted for Room ${relationship.room.roomNumber}${params.booking.bedLabel ? ` (${params.booking.bedLabel})` : ''}`,
      }),
    ],
  };

  return { ok: true, booking: updated };
}

/**
 * Cancels a booking while preserving its record and history.
 * Rejects already-cancelled bookings and bookings already converted to a tenant move-in.
 */
export function evaluateBookingCancellation(params: {
  booking: BookingRecord;
  currentOwnerId?: string | null;
  isDemoMode: boolean;
  cancelledAt?: string;
  reason?: string;
  actorName?: string;
}): BookingActionResult {
  const ownerCheck = checkBookingOwnerAccess({
    booking: params.booking,
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
  });
  if (!ownerCheck.ok) return ownerCheck;

  if (params.booking.linkedTenantId) {
    return {
      ok: false,
      message: 'This booking has already moved in as a tenant and cannot be cancelled.',
    };
  }
  if (params.booking.status === 'cancelled') {
    return { ok: false, message: 'This booking is already cancelled.' };
  }

  const cancelledAt = params.cancelledAt ?? new Date().toISOString();
  const reason = params.reason?.trim() || undefined;
  const updated: BookingRecord = {
    ...params.booking,
    ownerId: ownerCheck.ownerId,
    status: 'cancelled',
    cancelledAt,
    ...(reason ? { cancelReason: reason } : {}),
    updatedAt: cancelledAt,
    history: [
      ...params.booking.history,
      buildEvent({
        type: 'cancelled',
        timestamp: cancelledAt,
        actorName: params.actorName,
        note: reason ? `Booking cancelled: ${reason}` : 'Booking cancelled.',
      }),
    ],
  };

  return { ok: true, booking: updated };
}

/**
 * Links an accepted booking to a newly created tenant upon actual move-in.
 * Enforces single-conversion so duplicate tenant records cannot be created from one booking.
 */
export function linkBookingToMovedInTenant(params: {
  booking: BookingRecord;
  tenant: MockTenant;
  currentOwnerId?: string | null;
  isDemoMode: boolean;
  actualMoveInDate?: string;
  timestamp?: string;
  actorName?: string;
}): BookingActionResult {
  const ownerCheck = checkBookingOwnerAccess({
    booking: params.booking,
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
  });
  if (!ownerCheck.ok) return ownerCheck;

  if (params.booking.status !== 'accepted') {
    return {
      ok: false,
      message: 'Only accepted bookings can be converted into a tenant move-in.',
    };
  }
  if (params.booking.linkedTenantId) {
    return {
      ok: false,
      message: 'This booking has already been linked to a tenant.',
    };
  }

  if (params.tenant.propertyId !== params.booking.propertyId) {
    return {
      ok: false,
      message: 'Selected property does not match the accepted booking.',
    };
  }
  if (params.tenant.roomId && params.tenant.roomId !== params.booking.roomId) {
    return {
      ok: false,
      message: `Selected room does not match the accepted booking (Room ${params.booking.roomNumber}).`,
    };
  }

  const moveInDate: string | null =
    params.actualMoveInDate && isValidDateString(params.actualMoveInDate)
      ? params.actualMoveInDate
      : params.tenant.joiningDate && isValidDateString(params.tenant.joiningDate)
        ? params.tenant.joiningDate
        : null;
  const timestamp = params.timestamp ?? new Date().toISOString();

  const resolvedBedLabel = params.booking.bedLabel?.trim() || params.tenant.bedLabel;
  const updated: BookingRecord = {
    ...params.booking,
    ownerId: ownerCheck.ownerId,
    linkedTenantId: params.tenant.id,
    actualMoveInDate: moveInDate,
    updatedAt: timestamp,
    ...(resolvedBedLabel ? { bedLabel: resolvedBedLabel } : {}),
    history: [
      ...params.booking.history,
      buildEvent({
        type: 'moved_in',
        timestamp,
        actorName: params.actorName,
        note: `Moved in as tenant in Room ${params.booking.roomNumber}`,
      }),
    ],
  };

  return { ok: true, booking: updated };
}

/**
 * Updates an existing pending booking in place without creating duplicates.
 * Validates ownership, editable status, property/room relationship, and bed availability.
 */
export function updateBookingRecord(params: {
  booking: BookingRecord;
  input: AddBookingInput;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  bookings: readonly BookingRecord[];
  currentOwnerId?: string | null;
  isDemoMode: boolean;
  updatedAt?: string;
}): BookingActionResult {
  const ownerCheck = checkBookingOwnerAccess({
    booking: params.booking,
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
  });
  if (!ownerCheck.ok) {
    return ownerCheck;
  }

  if (params.booking.linkedTenantId) {
    return {
      ok: false,
      message: 'This booking has already moved in as a tenant and cannot be edited.',
    };
  }
  if (params.booking.status === 'cancelled') {
    return {
      ok: false,
      message: 'Cancelled bookings cannot be edited.',
    };
  }

  const errors: BookingFormErrors = {};
  const fullName = params.input.fullName.trim();
  if (fullName.length < 2) {
    errors.fullName = 'Enter the guest name (at least 2 characters).';
  }

  const phoneCountryCode = (params.input.phoneCountryCode ?? params.booking.phoneCountryCode ?? '+91').trim() || '+91';
  const phoneDigits = sanitizePhoneDigits(params.input.phoneNumber ?? '');
  if (phoneDigits.length !== 10) {
    errors.phoneNumber = 'Enter a valid 10-digit mobile number.';
  }

  const email = normalizeOptionalEmail(params.input.email);
  if (email && !EMAIL_REGEX.test(email)) {
    errors.email = 'Enter a valid email address or leave it blank.';
  }

  const bookingDate = params.booking.bookingDate;
  const expectedMoveInDate = params.input.expectedMoveInDate?.trim() || '';
  if (!isValidDateString(expectedMoveInDate)) {
    errors.expectedMoveInDate = 'Select a valid expected move-in date.';
  } else if (isValidDateString(bookingDate) && expectedMoveInDate < bookingDate) {
    errors.expectedMoveInDate = 'Expected move-in date cannot be before the booking date.';
  }

  const relationship = validateTenantPropertyRoomRelationship({
    propertyId: params.input.propertyId?.trim() || '',
    roomId: params.input.roomId?.trim() || '',
    properties: params.properties,
    rooms: params.rooms,
  });
  if (!relationship.ok) {
    if (!params.input.propertyId?.trim()) {
      errors.propertyId = relationship.message;
    } else {
      errors.roomId = relationship.message;
    }
  }

  if (Object.keys(errors).length > 0 || !relationship.ok) {
    const firstMsg = Object.values(errors)[0] ?? 'Please review the booking details.';
    return { ok: false, message: firstMsg, errors };
  }

  const targetRoom = relationship.room;
  const requestedBed = params.input.bedLabel?.trim() || undefined;
  const occupancy = getRoomBedOccupancySnapshot({
    room: targetRoom,
    activeTenants: params.activeTenants,
    movedOutTenants: params.movedOutTenants,
    bookings: params.bookings,
    excludeBookingId: params.booking.id,
  });

  if (occupancy.freeBeds <= 0) {
    return {
      ok: false,
      message: `Room ${targetRoom.roomNumber} has no available beds right now.`,
      errors: { roomId: `Room ${targetRoom.roomNumber} is currently full.` },
    };
  }

  if (requestedBed && bedLabelMatchesTakenSet(requestedBed, occupancy.takenBedLabels)) {
    return {
      ok: false,
      message: `${requestedBed} in Room ${targetRoom.roomNumber} is already occupied or reserved.`,
      errors: { bedLabel: `${requestedBed} is already taken.` },
    };
  }

  const updatedAt = params.updatedAt ?? new Date().toISOString();
  const expectedRentAmount = parseOptionalAmount(params.input.expectedRentAmount);
  const expectedDepositAmount = parseOptionalAmount(params.input.expectedDepositAmount);

  const updated: BookingRecord = {
    ...params.booking,
    ownerId: ownerCheck.ownerId,
    propertyId: relationship.property.id,
    roomId: targetRoom.id,
    roomNumber: targetRoom.roomNumber,
    bedLabel: requestedBed,
    fullName,
    phoneCountryCode,
    phoneNumber: phoneDigits,
    phone: formatBookingPhone(phoneCountryCode, phoneDigits),
    email: email || undefined,
    gender: params.input.gender,
    rentalType: params.input.rentalType,
    expectedRentAmount,
    expectedDepositAmount,
    expectedMoveInDate,
    notes: params.input.notes?.trim() || undefined,
    updatedAt,
  };

  return { ok: true, booking: updated };
}

/**
 * Atomically validates and prepares accepting a booking and moving the guest
 * directly into the existing "Moved In" state with a linked tenant record.
 * Prevents duplicate tenants, double-allocation, and invalid transitions.
 */
export function prepareBookingDirectMoveIn(params: {
  booking: BookingRecord;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  activeTenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  bookings: readonly BookingRecord[];
  currentOwnerId?: string | null;
  isDemoMode: boolean;
  excludedTenantIds?: ReadonlySet<string>;
  timestamp?: string;
  todayISO?: string;
  actorName?: string;
}):
  | { ok: true; booking: BookingRecord; tenant: MockTenant }
  | { ok: false; message: string } {
  const ownerCheck = checkBookingOwnerAccess({
    booking: params.booking,
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
  });
  if (!ownerCheck.ok) return ownerCheck;

  if (params.booking.linkedTenantId) {
    return {
      ok: false,
      message: 'This booking has already moved in as a tenant.',
    };
  }
  if (params.booking.status === 'cancelled') {
    return {
      ok: false,
      message: 'Cancelled bookings cannot be accepted.',
    };
  }

  const relationship = validateTenantPropertyRoomRelationship({
    propertyId: params.booking.propertyId,
    roomId: params.booking.roomId,
    properties: params.properties,
    rooms: params.rooms,
  });
  if (!relationship.ok) {
    return { ok: false, message: relationship.message };
  }

  const timestamp = params.timestamp ?? new Date().toISOString();
  const moveInDate =
    params.booking.expectedMoveInDate && isValidDateString(params.booking.expectedMoveInDate)
      ? params.booking.expectedMoveInDate
      : params.todayISO ?? getTodayDateString();

  let acceptedBooking: BookingRecord = params.booking;
  if (params.booking.status === 'pending') {
    const acceptResult = evaluateBookingAcceptance({
      booking: params.booking,
      properties: params.properties,
      rooms: params.rooms,
      activeTenants: params.activeTenants,
      movedOutTenants: params.movedOutTenants,
      bookings: params.bookings,
      currentOwnerId: params.currentOwnerId,
      isDemoMode: params.isDemoMode,
      acceptedAt: timestamp,
      actorName: params.actorName,
    });
    if (!acceptResult.ok) {
      return { ok: false, message: acceptResult.message };
    }
    acceptedBooking = acceptResult.booking;
  }

  const targetRoom = relationship.room;
  const activeInRoom = params.activeTenants.filter(
    (tenant) =>
      !params.excludedTenantIds?.has(tenant.id) &&
      (tenant.roomId === targetRoom.id ||
        (!tenant.roomId &&
          tenant.propertyId === targetRoom.propertyId &&
          tenant.roomNumber === targetRoom.roomNumber))
  );

  const allocation = allocateBedWithBookingHolds({
    room: targetRoom,
    activeTenantsForRoom: activeInRoom,
    movedOutTenants: params.movedOutTenants,
    bookings: params.bookings,
    excludeBookingId: acceptedBooking.id,
    excludedTenantIds: params.excludedTenantIds,
    preferredBedLabel: acceptedBooking.bedLabel,
  });
  if (!allocation.ok) {
    return { ok: false, message: allocation.error };
  }

  const existingTenantIds = new Set<string>([
    ...params.activeTenants.map((item) => item.id),
    ...params.movedOutTenants.map((item) => item.id),
  ]);
  const tenantId = generateTenantId(existingTenantIds);
  const rentAmount =
    typeof acceptedBooking.expectedRentAmount === 'number' &&
    Number.isFinite(acceptedBooking.expectedRentAmount) &&
    acceptedBooking.expectedRentAmount >= 0
      ? Math.round(acceptedBooking.expectedRentAmount)
      : 0;
  const securityDeposit =
    typeof acceptedBooking.expectedDepositAmount === 'number' &&
    Number.isFinite(acceptedBooking.expectedDepositAmount) &&
    acceptedBooking.expectedDepositAmount >= 0
      ? Math.round(acceptedBooking.expectedDepositAmount)
      : 0;

  const newTenant: MockTenant = {
    id: tenantId,
    ownerId: ownerCheck.ownerId,
    propertyId: relationship.property.id,
    roomId: targetRoom.id,
    roomNumber: targetRoom.roomNumber,
    bedLabel: allocation.bedLabel,
    name: acceptedBooking.fullName,
    ...(acceptedBooking.gender ? { gender: acceptedBooking.gender } : {}),
    phoneCountryCode: acceptedBooking.phoneCountryCode || '+91',
    phoneNumber: acceptedBooking.phoneNumber,
    phone: acceptedBooking.phone,
    email: normalizeOptionalEmail(acceptedBooking.email),
    joiningDate: moveInDate,
    ...(acceptedBooking.rentalType ? { rentalType: acceptedBooking.rentalType } : {}),
    rentAmount,
    rentAmountPaise: rentAmount * 100,
    securityDeposit,
    securityDepositPaise: securityDeposit * 100,
    createdAt: timestamp,
  };

  const linkResult = linkBookingToMovedInTenant({
    booking: acceptedBooking,
    tenant: newTenant,
    currentOwnerId: params.currentOwnerId,
    isDemoMode: params.isDemoMode,
    actualMoveInDate: moveInDate,
    timestamp,
    actorName: params.actorName,
  });
  if (!linkResult.ok) {
    return { ok: false, message: linkResult.message };
  }

  return { ok: true, booking: linkResult.booking, tenant: newTenant };
}

export function computeBookingsSummary(
  bookings: readonly BookingRecord[],
  selectedPropertyId: string,
  todayISO: string = getTodayDateString()
): BookingsSummaryData {
  const yesterdayISO = shiftDateISO(todayISO, -1);
  const sevenDaysAgoISO = shiftDateISO(todayISO, -6);

  let todayCount = 0;
  let yesterdayCount = 0;
  let last7DaysCount = 0;

  for (const booking of bookings) {
    if (selectedPropertyId !== 'all' && booking.propertyId !== selectedPropertyId) {
      continue;
    }
    const dateStr = booking.bookingDate;
    if (!dateStr) continue;
    if (dateStr === todayISO) {
      todayCount += 1;
    } else if (dateStr === yesterdayISO) {
      yesterdayCount += 1;
    }
    if (dateStr >= sevenDaysAgoISO && dateStr <= todayISO) {
      last7DaysCount += 1;
    }
  }

  return { todayCount, yesterdayCount, last7DaysCount };
}

export function countUpcomingCheckIns(
  bookings: readonly BookingRecord[] | undefined,
  selectedPropertyId: string,
  todayISO: string = getTodayDateString()
): number {
  if (!bookings || bookings.length === 0) return 0;
  let count = 0;
  for (const booking of bookings) {
    if (booking.status !== 'accepted') continue;
    if (booking.linkedTenantId) continue;
    if (selectedPropertyId !== 'all' && booking.propertyId !== selectedPropertyId) {
      continue;
    }
    if (booking.expectedMoveInDate && booking.expectedMoveInDate >= todayISO) {
      count += 1;
    }
  }
  return count;
}

export function createDefaultBookingFilters(): BookingFilterState {
  return {
    status: 'all',
    datePreset: 'all_time',
    sortBy: 'latest_booking',
    propertyIds: [],
    roomNumbers: [],
  };
}

export function countActiveBookingFilters(filters: BookingFilterState): number {
  let count = 0;
  if (filters.status !== 'all') count += 1;
  if (filters.datePreset !== 'all_time') count += 1;
  if (filters.sortBy !== 'latest_booking') count += 1;
  if (filters.propertyIds.length > 0) count += 1;
  if (filters.roomNumbers.length > 0) count += 1;
  return count;
}

function matchesBookingDatePreset(
  dateISO: string,
  preset: BookingDatePreset,
  todayISO: string
): boolean {
  if (preset === 'all_time') return true;
  if (!dateISO) return false;
  if (preset === 'today') return dateISO === todayISO;
  if (preset === 'yesterday') return dateISO === shiftDateISO(todayISO, -1);
  if (preset === 'last_7_days') {
    return dateISO >= shiftDateISO(todayISO, -6) && dateISO <= todayISO;
  }
  if (preset === 'this_month') {
    return getMonthPrefix(dateISO) === getMonthPrefix(todayISO);
  }
  return true;
}

export function filterAndSortBookings(params: {
  bookings: readonly BookingRecord[];
  selectedPropertyId: string;
  searchQuery: string;
  filters: BookingFilterState;
  todayISO?: string;
}): BookingRecord[] {
  const todayISO = params.todayISO ?? getTodayDateString();
  const query = params.searchQuery.trim().toLowerCase();
  const propertyFilterSet = new Set(params.filters.propertyIds);
  const roomFilterSet = new Set(params.filters.roomNumbers.map((r) => r.trim().toLowerCase()));

  const filtered = params.bookings.filter((booking) => {
    if (propertyFilterSet.size > 0) {
      if (!propertyFilterSet.has(booking.propertyId)) return false;
    } else if (
      params.selectedPropertyId !== 'all' &&
      booking.propertyId !== params.selectedPropertyId
    ) {
      return false;
    }

    if (params.filters.status !== 'all') {
      if (params.filters.status === 'moved_in') {
        if (!booking.linkedTenantId) return false;
      } else if (booking.status !== params.filters.status) {
        return false;
      } else if (params.filters.status === 'accepted' && booking.linkedTenantId) {
        return false;
      }
    }

    if (!matchesBookingDatePreset(booking.bookingDate, params.filters.datePreset, todayISO)) {
      return false;
    }

    if (roomFilterSet.size > 0 && !roomFilterSet.has(booking.roomNumber.trim().toLowerCase())) {
      return false;
    }

    if (query) {
      const haystack = [
        booking.fullName,
        booking.phone,
        booking.phoneNumber,
        booking.roomNumber,
        `room ${booking.roomNumber}`,
        booking.email ?? '',
        booking.bedLabel ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    switch (params.filters.sortBy) {
      case 'earliest_booking':
        return a.bookingDate.localeCompare(b.bookingDate) || a.createdAt.localeCompare(b.createdAt);
      case 'expected_move_in_asc':
        return a.expectedMoveInDate.localeCompare(b.expectedMoveInDate);
      case 'expected_move_in_desc':
        return b.expectedMoveInDate.localeCompare(a.expectedMoveInDate);
      case 'name_asc':
        return a.fullName.localeCompare(b.fullName);
      case 'latest_booking':
      default:
        return b.bookingDate.localeCompare(a.bookingDate) || b.createdAt.localeCompare(a.createdAt);
    }
  });

  return filtered;
}

export function createDefaultMoveInHistoryFilters(): MoveInHistoryFilterState {
  return {
    status: 'all',
    datePreset: 'all_time',
    sortBy: 'latest',
    propertyIds: [],
  };
}

export function countActiveMoveInHistoryFilters(filters: MoveInHistoryFilterState): number {
  let count = 0;
  if (filters.status !== 'all') count += 1;
  if (filters.datePreset !== 'all_time') count += 1;
  if (filters.sortBy !== 'latest') count += 1;
  if (filters.propertyIds.length > 0) count += 1;
  return count;
}

function matchesHistoryDatePreset(
  dateISO: string,
  preset: MoveInHistoryDatePreset,
  todayISO: string
): boolean {
  if (preset === 'all_time') return true;
  if (!dateISO) return false;
  if (preset === 'today') return dateISO === todayISO;
  if (preset === 'yesterday') return dateISO === shiftDateISO(todayISO, -1);
  if (preset === 'this_month') return getMonthPrefix(dateISO) === getMonthPrefix(todayISO);
  if (preset === 'last_month') return getMonthPrefix(dateISO) === getPreviousMonthPrefix(todayISO);
  return true;
}

/**
 * Builds deduplicated Move-In History combining:
 * 1. Accepted bookings (clearly marked `accepted` awaiting move-in)
 * 2. Bookings linked to tenants (marked `moved_in`, preserving archived/checked-out tenants)
 * 3. Direct `tenancyHistory` move-in entries not already linked to a booking
 */
export function buildMoveInHistoryItems(params: {
  bookings: readonly BookingRecord[];
  tenancyHistory: readonly TenancyHistoryEntry[];
  tenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  properties: readonly MockProperty[];
  selectedPropertyId: string;
}): MoveInHistoryItem[] {
  const propertyMap = new Map(params.properties.map((p) => [p.id, p.name]));
  const activeTenantMap = new Map(params.tenants.map((t) => [t.id, t]));
  const movedOutTenantMap = new Map(params.movedOutTenants.map((t) => [t.id, t]));

  const items: MoveInHistoryItem[] = [];
  const linkedTenantIds = new Set<string>();

  for (const booking of params.bookings) {
    if (booking.status !== 'accepted') continue;
    if (params.selectedPropertyId !== 'all' && booking.propertyId !== params.selectedPropertyId) {
      if (booking.linkedTenantId) {
        linkedTenantIds.add(booking.linkedTenantId);
      }
      continue;
    }

    const activeTenant = booking.linkedTenantId
      ? activeTenantMap.get(booking.linkedTenantId)
      : undefined;
    const movedOutTenant = booking.linkedTenantId
      ? movedOutTenantMap.get(booking.linkedTenantId)
      : undefined;

    if (booking.linkedTenantId) {
      linkedTenantIds.add(booking.linkedTenantId);
      items.push({
        id: `booking-${booking.id}`,
        source: 'booking',
        bookingId: booking.id,
        tenantId: booking.linkedTenantId,
        isArchivedTenant: !activeTenant && Boolean(movedOutTenant),
        fullName: activeTenant?.name ?? movedOutTenant?.name ?? booking.fullName,
        phone: activeTenant?.phone ?? movedOutTenant?.phone ?? booking.phone,
        propertyId: booking.propertyId,
        propertyName: propertyMap.get(booking.propertyId) ?? 'Unknown Property',
        roomId: booking.roomId,
        roomNumber: booking.roomNumber,
        bedLabel: booking.bedLabel ?? activeTenant?.bedLabel,
        bookingDate: booking.bookingDate,
        expectedMoveInDate: booking.expectedMoveInDate,
        actualMoveInDate:
          booking.actualMoveInDate ?? activeTenant?.joiningDate ?? movedOutTenant?.joiningDate ?? null,
        rentAmount:
          activeTenant?.rentAmount ?? movedOutTenant?.rentAmount ?? booking.expectedRentAmount,
        securityDeposit:
          activeTenant?.securityDeposit ??
          movedOutTenant?.securityDeposit ??
          booking.expectedDepositAmount,
        profession: activeTenant?.profession ?? movedOutTenant?.profession,
        status: 'moved_in',
        sortDate:
          booking.actualMoveInDate ?? booking.expectedMoveInDate ?? booking.bookingDate,
      });
    } else {
      items.push({
        id: `booking-${booking.id}`,
        source: 'booking',
        bookingId: booking.id,
        tenantId: null,
        isArchivedTenant: false,
        fullName: booking.fullName,
        phone: booking.phone,
        propertyId: booking.propertyId,
        propertyName: propertyMap.get(booking.propertyId) ?? 'Unknown Property',
        roomId: booking.roomId,
        roomNumber: booking.roomNumber,
        bedLabel: booking.bedLabel,
        bookingDate: booking.bookingDate,
        expectedMoveInDate: booking.expectedMoveInDate,
        actualMoveInDate: null,
        rentAmount: booking.expectedRentAmount,
        securityDeposit: booking.expectedDepositAmount,
        status: 'accepted',
        sortDate: booking.expectedMoveInDate || booking.bookingDate,
      });
    }
  }

  for (const entry of params.tenancyHistory) {
    if (entry.eventType !== 'move_in') continue;
    if (linkedTenantIds.has(entry.tenantId)) continue;
    if (params.selectedPropertyId !== 'all' && entry.propertyId !== params.selectedPropertyId) {
      continue;
    }

    const activeTenant = activeTenantMap.get(entry.tenantId);
    const movedOutTenant = movedOutTenantMap.get(entry.tenantId);
    if (!activeTenant && !movedOutTenant) continue;

    items.push({
      id: `history-${entry.id}`,
      source: 'tenancy_history',
      bookingId: null,
      tenantId: entry.tenantId,
      isArchivedTenant: !activeTenant && Boolean(movedOutTenant),
      fullName: activeTenant?.name ?? movedOutTenant?.name ?? 'Tenant',
      phone: activeTenant?.phone ?? movedOutTenant?.phone ?? '',
      propertyId: entry.propertyId,
      propertyName: propertyMap.get(entry.propertyId) ?? 'Unknown Property',
      roomId: entry.roomId ?? activeTenant?.roomId ?? movedOutTenant?.roomId ?? '',
      roomNumber: entry.roomNumber,
      bedLabel: entry.bedLabel ?? activeTenant?.bedLabel,
      bookingDate: null,
      expectedMoveInDate: null,
      actualMoveInDate: entry.startDate,
      rentAmount: activeTenant?.rentAmount ?? movedOutTenant?.rentAmount,
      securityDeposit: activeTenant?.securityDeposit ?? movedOutTenant?.securityDeposit,
      profession: activeTenant?.profession ?? movedOutTenant?.profession,
      status: 'moved_in',
      sortDate: entry.startDate,
    });
  }

  return items;
}

export function filterAndSortMoveInHistory(params: {
  items: readonly MoveInHistoryItem[];
  searchQuery: string;
  filters: MoveInHistoryFilterState;
  todayISO?: string;
}): MoveInHistoryItem[] {
  const todayISO = params.todayISO ?? getTodayDateString();
  const query = params.searchQuery.trim().toLowerCase();
  const propertySet = new Set(params.filters.propertyIds);

  const filtered = params.items.filter((item) => {
    if (propertySet.size > 0 && !propertySet.has(item.propertyId)) return false;
    if (params.filters.status !== 'all' && item.status !== params.filters.status) return false;
    if (!matchesHistoryDatePreset(item.sortDate, params.filters.datePreset, todayISO)) {
      return false;
    }
    if (query) {
      const haystack = [
        item.fullName,
        item.phone,
        item.roomNumber,
        `room ${item.roomNumber}`,
        item.propertyName,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (params.filters.sortBy === 'earliest') {
      return a.sortDate.localeCompare(b.sortDate) || a.fullName.localeCompare(b.fullName);
    }
    if (params.filters.sortBy === 'name_asc') {
      return a.fullName.localeCompare(b.fullName);
    }
    return b.sortDate.localeCompare(a.sortDate) || a.fullName.localeCompare(b.fullName);
  });

  return filtered;
}
