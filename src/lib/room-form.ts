import type { AddRoomInput, MockRoom } from '@/types/home';

export const MAX_ROOM_NAME_LENGTH = 60;
export const MIN_BEDS = 1;
export const MAX_BEDS = 10;
export const BED_OPTIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const BUILT_IN_FLOORS: readonly string[] = [
  'Ground Floor',
  'First Floor',
  'Second Floor',
  'Third Floor',
  'Fourth Floor',
  'Fifth Floor',
  'Sixth Floor',
  'Seventh Floor',
  'Eighth Floor',
  'Ninth Floor',
  'Tenth Floor',
  'Eleventh Floor',
  'Twelfth Floor',
  'Thirteenth Floor',
  'Fourteenth Floor',
  'Fifteenth Floor',
] as const;

export const OTHER_FLOOR_LABEL = 'Other Floor';
export const MIN_CUSTOM_FLOOR = 0;
export const MAX_CUSTOM_FLOOR = 200;

export const BUILT_IN_AMENITIES: readonly string[] = [
  'WiFi',
  'AC',
  'Washing Machine',
  'TV',
  'Refrigerator',
  'Microwave',
  'Water Purifier',
  'Bed',
  'Mattress',
  'Wardrobe',
  'Study Table',
  'Chair',
  'Fan',
  'Parking',
  'Power Backup',
  'CCTV',
  'Elevator',
  'Security Guard',
  'Common Kitchen',
] as const;

export const MAX_CUSTOM_AMENITY_LENGTH = 40;
export const MAX_CUSTOM_AMENITIES_PER_PROPERTY = 100;
export const MAX_ROOM_PHOTOS = 10;

export const ROOM_FORM_FIELD_ORDER = [
  'propertyId',
  'roomNumber',
  'totalBeds',
  'floor',
  'rentPerBed',
  'photos',
] as const;

export type RoomFormField = (typeof ROOM_FORM_FIELD_ORDER)[number];
export type RoomFormFieldErrors = Partial<Record<RoomFormField, string>>;

export type ValidatedRoomInput = {
  propertyId: string;
  roomNumber: string;
  totalBeds: number;
  floor: string;
  rentPerBed: number;
  rentPerBedPaise: number;
  hasIndividualMeter: boolean;
  isAC: boolean;
  amenities: string[];
  photos: string[];
};

export type RoomFormValidationResult =
  | {
      valid: true;
      value: ValidatedRoomInput;
    }
  | {
      valid: false;
      errors: RoomFormFieldErrors;
      firstInvalidField: RoomFormField;
    };

export type ValidateRoomFormContext = {
  existingRooms: readonly MockRoom[];
  validPropertyIds: readonly string[];
  configuredCustomFloor?: string | null;
  excludeRoomId?: string;
  existingOccupiedBeds?: number;
};

const INTEGER_ONLY_REGEX = /^[0-9]+$/;
const MONEY_STRING_REGEX = /^[0-9]+(?:\.[0-9]{1,2})?$/;

function normalizeText(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ');
}

export function formatBedsLabel(count: number): string {
  return `${count} ${count === 1 ? 'bed' : 'beds'}`;
}

export function formatCustomFloorLabel(floorNumber: number): string {
  return `Floor ${floorNumber}`;
}

export function validateCustomFloorInput(
  raw: string
): { valid: true; floorNumber: number; label: string } | { valid: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a floor number between 0 and 200.' };
  }
  if (!INTEGER_ONLY_REGEX.test(trimmed)) {
    return { valid: false, error: 'Enter a whole number between 0 and 200.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < MIN_CUSTOM_FLOOR || parsed > MAX_CUSTOM_FLOOR) {
    return { valid: false, error: 'Floor number must be between 0 and 200.' };
  }
  return {
    valid: true,
    floorNumber: parsed,
    label: formatCustomFloorLabel(parsed),
  };
}

export function evaluateCustomFloorAssignment(
  existingCustomFloor: string | null | undefined,
  rawFloor: string
): { ok: true; value: string } | { ok: false; error: string } {
  const validation = validateCustomFloorInput(rawFloor);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  const normalizedExisting = normalizeText(existingCustomFloor);
  if (normalizedExisting) {
    if (normalizedExisting.toLowerCase() === validation.label.toLowerCase()) {
      return { ok: true, value: normalizedExisting };
    }
    return {
      ok: false,
      error: `Only one custom floor is allowed per property (${normalizedExisting} is already configured).`,
    };
  }

  return { ok: true, value: validation.label };
}

/**
 * Keeps only digits and at most one decimal separator with up to 2 decimal places.
 */
export function filterRentInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const dotIndex = cleaned.indexOf('.');
  if (dotIndex === -1) {
    return cleaned;
  }
  const intPart = cleaned.slice(0, dotIndex);
  const fracPart = cleaned.slice(dotIndex + 1).replace(/\./g, '').slice(0, 2);
  return `${intPart}.${fracPart}`;
}

export function formatPaiseAsRupeesString(paise: number): string {
  const intPart = Math.trunc(paise / 100);
  const fracPart = Math.abs(paise % 100);
  if (fracPart === 0) {
    return String(intPart);
  }
  return `${intPart}.${String(fracPart).padStart(2, '0')}`;
}

export function formatInrAmount(rupees: number): string {
  if (!Number.isFinite(rupees) || rupees < 0) {
    return '₹0';
  }
  const hasFraction = !Number.isInteger(rupees);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
  return `₹${formatted}`;
}

/**
 * Parses a non-negative monetary rent value into exact integer paise without
 * binary floating-point multiplication errors.
 */
export function parseRentPerBedToPaise(
  raw: string | number
): { valid: true; paise: number; rupees: number; formatted: string } | { valid: false; error: string } {
  let str: string;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { valid: false, error: 'Enter a valid rent amount.' };
    }
    if (raw < 0) {
      return { valid: false, error: 'Rent per bed cannot be negative.' };
    }
    // Use fixed decimal formatting only after checking finite non-negative input.
    str = String(raw);
    if (str.includes('e') || str.includes('E')) {
      return { valid: false, error: 'Enter a valid rent amount.' };
    }
  } else {
    str = raw.trim();
  }

  if (!str) {
    return { valid: false, error: 'Enter rent per bed.' };
  }
  if (str.startsWith('-')) {
    return { valid: false, error: 'Rent per bed cannot be negative.' };
  }
  if (!MONEY_STRING_REGEX.test(str)) {
    return { valid: false, error: 'Enter a valid amount (up to 2 decimal places).' };
  }

  const [intPartRaw, fracPartRaw = ''] = str.split('.');
  const intPart = Number(intPartRaw);
  const fracPart = Number(fracPartRaw.padEnd(2, '0'));
  const paise = intPart * 100 + fracPart;

  if (!Number.isSafeInteger(paise) || paise < 0) {
    return { valid: false, error: 'Rent amount is too large.' };
  }

  const normalizedString = formatPaiseAsRupeesString(paise);
  return {
    valid: true,
    paise,
    rupees: Number(normalizedString),
    formatted: normalizedString,
  };
}

export function getVacantBeds(room: Pick<MockRoom, 'totalBeds' | 'occupiedBeds'>): number {
  if (!Number.isFinite(room.totalBeds) || !Number.isFinite(room.occupiedBeds)) {
    return 0;
  }
  return Math.max(0, Math.round(room.totalBeds) - Math.max(0, Math.round(room.occupiedBeds)));
}

export function buildRoomShareMessage(params: {
  roomNumber: string;
  propertyName: string;
  totalBeds: number;
  occupiedBeds: number;
  rentPerBed?: number;
  floor: string;
}): string {
  const safeTotal = Math.max(0, Math.round(params.totalBeds));
  const vacant = getVacantBeds({ totalBeds: safeTotal, occupiedBeds: params.occupiedBeds });
  const lines = [
    `Room ${params.roomNumber.trim()} at ${params.propertyName.trim()}`,
    '',
    `${vacant} of ${safeTotal} ${safeTotal === 1 ? 'bed' : 'beds'} vacant`,
  ];
  if (params.rentPerBed !== undefined && Number.isFinite(params.rentPerBed) && params.rentPerBed >= 0) {
    lines.push(`${formatInrAmount(params.rentPerBed)} per bed`);
  }
  if (params.floor.trim()) {
    lines.push(params.floor.trim());
  }
  return lines.join('\n');
}

export function formatTenantBlockingDeleteMessage(
  roomNumber: string,
  activeTenantCount: number
): string {
  const count = Math.max(1, Math.round(activeTenantCount));
  const noun = count === 1 ? 'tenant' : 'tenants';
  return `Room ${roomNumber.trim()} still has ${count} ${noun} assigned. Move them out before deleting this room.`;
}

export function isDuplicateRoomName(
  roomNumber: string,
  propertyId: string,
  existingRooms: readonly MockRoom[],
  excludeRoomId?: string
): boolean {
  const target = normalizeText(roomNumber).toLowerCase();
  if (!target || !propertyId) {
    return false;
  }
  return existingRooms.some(
    (room) =>
      room.id !== excludeRoomId &&
      room.propertyId === propertyId &&
      normalizeText(room.roomNumber).toLowerCase() === target
  );
}

export function validateCustomAmenityInput(
  rawName: string,
  existingCustomAmenities: readonly string[],
  builtInAmenities: readonly string[] = BUILT_IN_AMENITIES
): { valid: true; value: string } | { valid: false; error: string } {
  const normalized = normalizeText(rawName);
  if (!normalized) {
    return { valid: false, error: 'Enter an amenity name.' };
  }
  if (normalized.length > MAX_CUSTOM_AMENITY_LENGTH) {
    return {
      valid: false,
      error: `Amenity name must be ${MAX_CUSTOM_AMENITY_LENGTH} characters or fewer.`,
    };
  }
  if (existingCustomAmenities.length >= MAX_CUSTOM_AMENITIES_PER_PROPERTY) {
    return {
      valid: false,
      error: `You can add up to ${MAX_CUSTOM_AMENITIES_PER_PROPERTY} custom amenities per property.`,
    };
  }

  const lower = normalized.toLowerCase();
  const isBuiltInDuplicate = builtInAmenities.some((item) => item.toLowerCase() === lower);
  if (isBuiltInDuplicate) {
    return { valid: false, error: `"${normalized}" is already in the built-in amenities list.` };
  }
  const isCustomDuplicate = existingCustomAmenities.some(
    (item) => normalizeText(item).toLowerCase() === lower
  );
  if (isCustomDuplicate) {
    return { valid: false, error: `"${normalized}" has already been added.` };
  }

  return { valid: true, value: normalized };
}

export function deduplicateAmenities(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const cleaned = normalizeText(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function formatRoomAmenitiesSummary(amenities: readonly string[]): string {
  const unique = deduplicateAmenities(amenities);
  if (unique.length === 0) {
    return '';
  }
  if (unique.length <= 2) {
    return unique.join(', ');
  }
  return `${unique.slice(0, 2).join(', ')} +${unique.length - 2} more`;
}

export function canAddRoomPhoto(
  currentPhotos: readonly string[],
  nextUri: string
): { ok: true; uri: string } | { ok: false; reason: 'empty' | 'limit' | 'duplicate'; message: string } {
  const trimmed = nextUri.trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty', message: 'Could not read the selected photo.' };
  }
  if (currentPhotos.length >= MAX_ROOM_PHOTOS) {
    return {
      ok: false,
      reason: 'limit',
      message: `You can add up to ${MAX_ROOM_PHOTOS} photos per room.`,
    };
  }
  if (currentPhotos.some((existing) => existing.trim() === trimmed)) {
    return {
      ok: false,
      reason: 'duplicate',
      message: 'This photo has already been added.',
    };
  }
  return { ok: true, uri: trimmed };
}

export function deduplicatePhotoUris(photos: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of photos) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function isValidBedCount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_BEDS &&
    value <= MAX_BEDS
  );
}

export function isAllowedFloorValue(
  floor: string,
  configuredCustomFloor?: string | null
): boolean {
  const normalized = normalizeText(floor);
  if (!normalized) return false;
  if (BUILT_IN_FLOORS.includes(normalized)) return true;
  if (
    configuredCustomFloor &&
    normalizeText(configuredCustomFloor).toLowerCase() === normalized.toLowerCase()
  ) {
    return true;
  }
  return false;
}

export function validateRoomForm(
  input: AddRoomInput,
  context: ValidateRoomFormContext
): RoomFormValidationResult {
  const errors: RoomFormFieldErrors = {};

  const propertyId = input.propertyId.trim();
  if (!propertyId || !context.validPropertyIds.includes(propertyId)) {
    errors.propertyId = 'Select a property before adding a room.';
  }

  const trimmedRoomNumber = normalizeText(input.roomNumber);
  if (!trimmedRoomNumber) {
    errors.roomNumber = 'Enter a room name or number.';
  } else if (trimmedRoomNumber.length > MAX_ROOM_NAME_LENGTH) {
    errors.roomNumber = `Room name / number must be ${MAX_ROOM_NAME_LENGTH} characters or fewer.`;
  } else if (
    !errors.propertyId &&
    isDuplicateRoomName(
      trimmedRoomNumber,
      propertyId,
      context.existingRooms,
      context.excludeRoomId
    )
  ) {
    errors.roomNumber = `Room "${trimmedRoomNumber}" already exists in this property.`;
  }

  if (!isValidBedCount(input.totalBeds)) {
    errors.totalBeds = 'Select between 1 and 10 beds.';
  } else if (
    context.existingOccupiedBeds !== undefined &&
    input.totalBeds < context.existingOccupiedBeds
  ) {
    errors.totalBeds = `Total beds cannot be less than ${context.existingOccupiedBeds} occupied ${context.existingOccupiedBeds === 1 ? 'bed' : 'beds'}.`;
  }

  const trimmedFloor = normalizeText(input.floor);
  if (!trimmedFloor) {
    errors.floor = 'Select a floor.';
  } else if (
    context.configuredCustomFloor !== undefined &&
    !isAllowedFloorValue(trimmedFloor, context.configuredCustomFloor)
  ) {
    errors.floor = 'Select a listed floor or the property’s configured custom floor.';
  }

  const rentResult = parseRentPerBedToPaise(input.rentPerBed);
  if (!rentResult.valid) {
    errors.rentPerBed = rentResult.error;
  }

  const uniquePhotos = deduplicatePhotoUris(input.photos);
  if (uniquePhotos.length > MAX_ROOM_PHOTOS) {
    errors.photos = `You can add up to ${MAX_ROOM_PHOTOS} photos per room.`;
  }

  const firstInvalidField = ROOM_FORM_FIELD_ORDER.find((field) => Boolean(errors[field]));
  if (firstInvalidField || !isValidBedCount(input.totalBeds) || !rentResult.valid) {
    return {
      valid: false,
      errors,
      firstInvalidField: firstInvalidField ?? 'roomNumber',
    };
  }

  return {
    valid: true,
    value: {
      propertyId,
      roomNumber: trimmedRoomNumber,
      totalBeds: input.totalBeds,
      floor: trimmedFloor,
      rentPerBed: rentResult.rupees,
      rentPerBedPaise: rentResult.paise,
      hasIndividualMeter: Boolean(input.hasIndividualMeter),
      isAC: Boolean(input.isAC),
      amenities: deduplicateAmenities(input.amenities),
      photos: uniquePhotos,
    },
  };
}
