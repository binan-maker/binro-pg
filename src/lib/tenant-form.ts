import {
  OTHER_CITY_LABEL,
  findCanonicalCityInState,
  getIndianStateByCode,
} from '@/lib/locations';
import { filterRentInput, parseRentPerBedToPaise } from '@/lib/room-form';
import type {
  AddTenantInput,
  MockProperty,
  MockRoom,
  MockTenant,
  RentBillingCycleType,
  TenantDuration,
  TenantDurationUnit,
  TenantExtraDueCategory,
  TenantExtraDueInput,
  TenantExtraDueRecord,
  TenantGender,
  TenantProfessionOption,
  TenantRentalType,
} from '@/types/home';
import type { MovedOutTenantRecord } from '@/types/tenants';
import { getTodayDateString, isValidDateString } from '@/utils/finance';

export const DEFAULT_PHONE_COUNTRY_CODE = '+91';
export const PHONE_DIGIT_LENGTH = 10;
export const PINCODE_DIGIT_LENGTH = 6;

export const MAX_TENANT_NAME_LENGTH = 100;
export const MAX_CUSTOM_PROFESSION_LENGTH = 60;
export const MAX_PERMANENT_ADDRESS_LENGTH = 250;
export const MAX_AREA_LENGTH = 100;
export const MAX_EXTRA_DUES_COUNT = 20;
export const MAX_DUE_CUSTOM_NAME_LENGTH = 60;
export const MAX_DUE_DESCRIPTION_LENGTH = 200;
export const MAX_CUSTOM_DURATION_VALUE = 120;

export const TENANT_GENDER_OPTIONS: readonly TenantGender[] = [
  'Male',
  'Female',
  'Other',
] as const;

export const TENANT_PROFESSION_OPTIONS: readonly TenantProfessionOption[] = [
  'Student',
  'Working Professional',
  'Business Owner',
  'Freelancer',
  'Other',
] as const;

export const TENANT_RENTAL_TYPE_OPTIONS: readonly TenantRentalType[] = [
  'Monthly',
  'Weekly',
  'Daily',
  'Fixed Term',
] as const;

export const TENANT_DURATION_UNITS: readonly { value: TenantDurationUnit; label: string }[] = [
  { value: 'days', label: 'Days' },
  { value: 'months', label: 'Months' },
  { value: 'years', label: 'Years' },
] as const;

export const LOCK_IN_PERIOD_PRESETS: readonly TenantDuration[] = [
  { value: 0, unit: 'months', label: 'No Lock-in' },
  { value: 1, unit: 'months', label: '1 Month' },
  { value: 2, unit: 'months', label: '2 Months' },
  { value: 3, unit: 'months', label: '3 Months' },
  { value: 6, unit: 'months', label: '6 Months' },
  { value: 12, unit: 'months', label: '12 Months' },
] as const;

export const NOTICE_PERIOD_PRESETS: readonly TenantDuration[] = [
  { value: 7, unit: 'days', label: '7 Days' },
  { value: 15, unit: 'days', label: '15 Days' },
  { value: 1, unit: 'months', label: '1 Month' },
  { value: 2, unit: 'months', label: '2 Months' },
  { value: 3, unit: 'months', label: '3 Months' },
] as const;

export const AGREEMENT_PERIOD_PRESETS: readonly TenantDuration[] = [
  { value: 3, unit: 'months', label: '3 Months' },
  { value: 6, unit: 'months', label: '6 Months' },
  { value: 11, unit: 'months', label: '11 Months' },
  { value: 12, unit: 'months', label: '12 Months' },
  { value: 24, unit: 'months', label: '24 Months' },
] as const;

export const EXTRA_DUE_CATEGORY_OPTIONS: readonly TenantExtraDueCategory[] = [
  'Maintenance',
  'Electricity',
  'Water',
  'Other',
] as const;

export const BILLING_CYCLE_DAY_OPTIONS: readonly number[] = Array.from(
  { length: 31 },
  (_, index) => index + 1
);

export const TENANT_STEPS = [
  { id: 1, label: 'Basic Info' },
  { id: 2, label: 'Room & Rent' },
  { id: 3, label: 'Money' },
] as const;

export type TenantFormStep = 1 | 2 | 3;

export const TENANT_STEP_1_FIELDS = [
  'fullName',
  'gender',
  'profession',
  'customProfession',
  'phoneNumber',
  'email',
  'permanentAddress',
  'pincode',
  'stateCode',
  'city',
  'area',
] as const;

export const TENANT_STEP_2_FIELDS = [
  'propertyId',
  'roomId',
  'joiningDate',
  'moveOutDate',
  'lockInPeriod',
  'noticePeriod',
  'agreementPeriod',
  'rentalType',
] as const;

export const TENANT_STEP_3_FIELDS = [
  'rentAmount',
  'securityDeposit',
  'rentBillingCycle',
  'extraDues',
] as const;

export type TenantFormField =
  | (typeof TENANT_STEP_1_FIELDS)[number]
  | (typeof TENANT_STEP_2_FIELDS)[number]
  | (typeof TENANT_STEP_3_FIELDS)[number];

export type TenantExtraDueErrors = Partial<Record<'category' | 'customName' | 'amount' | 'description', string>>;

export type TenantFormErrors = Partial<Record<TenantFormField, string>> & {
  extraDueItems?: Record<string, TenantExtraDueErrors>;
};

export type ValidatedTenantInput = {
  fullName: string;
  gender: TenantGender;
  profession: string;
  isCustomProfession: boolean;
  phoneCountryCode: string;
  phoneNumber: string;
  phone: string;
  email?: string;
  permanentAddress?: string;
  pincode?: string;
  state?: string;
  stateCode?: string;
  city?: string;
  isCustomCity?: boolean;
  area?: string;
  propertyId: string;
  roomId: string;
  joiningDate: string;
  moveOutDate?: string;
  lockInPeriod?: TenantDuration;
  noticePeriod?: TenantDuration;
  agreementPeriod: TenantDuration | null;
  rentalType: TenantRentalType;
  rentAmount: number;
  rentAmountPaise: number;
  securityDeposit: number;
  securityDepositPaise: number;
  rentBillingCycleType: RentBillingCycleType;
  rentBillingCycleDay: number | null;
  extraDues: TenantExtraDueRecord[];
};

export type TenantStepValidationResult =
  | { valid: true }
  | { valid: false; errors: TenantFormErrors; firstInvalidField: TenantFormField };

export type TenantFormValidationResult =
  | { valid: true; value: ValidatedTenantInput }
  | {
      valid: false;
      errors: TenantFormErrors;
      firstInvalidStep: TenantFormStep;
      firstInvalidField: TenantFormField;
    };

export type ValidateTenantContext = {
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants?: readonly MovedOutTenantRecord[];
  excludedTenantIds?: ReadonlySet<string>;
  today?: string;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DIGITS_ONLY_REGEX = /^[0-9]+$/;

function normalizeText(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ');
}

export function sanitizeDigits(raw: string, maxLength?: number): string {
  const digits = raw.replace(/[^0-9]/g, '');
  return maxLength !== undefined ? digits.slice(0, maxLength) : digits;
}

export function formatTenantPhone(countryCode: string, phoneNumber: string): string {
  const code = countryCode.trim() || DEFAULT_PHONE_COUNTRY_CODE;
  const digits = sanitizeDigits(phoneNumber, PHONE_DIGIT_LENGTH);
  return digits ? `${code} ${digits}` : '';
}

export function formatDurationLabel(value: number, unit: TenantDurationUnit): string {
  if (value === 0) {
    return unit === 'months' ? 'No Lock-in' : `0 ${unit}`;
  }
  const singular =
    unit === 'days' ? 'Day' : unit === 'months' ? 'Month' : 'Year';
  const plural =
    unit === 'days' ? 'Days' : unit === 'months' ? 'Months' : 'Years';
  return `${value} ${value === 1 ? singular : plural}`;
}

export function createCustomDuration(
  rawValue: string,
  unit: TenantDurationUnit,
  allowZero = false
): { valid: true; duration: TenantDuration } | { valid: false; error: string } {
  const trimmed = rawValue.trim();
  if (!trimmed || !DIGITS_ONLY_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: `Enter a whole number${allowZero ? ' (0 or more)' : ' greater than 0'}.`,
    };
  }
  const parsed = Number(trimmed);
  const min = allowZero ? 0 : 1;
  if (!Number.isInteger(parsed) || parsed < min || parsed > MAX_CUSTOM_DURATION_VALUE) {
    return {
      valid: false,
      error: `Enter a whole number between ${min} and ${MAX_CUSTOM_DURATION_VALUE}.`,
    };
  }
  return {
    valid: true,
    duration: {
      value: parsed,
      unit,
      label: formatDurationLabel(parsed, unit),
      isCustom: true,
    },
  };
}

export function filterMoneyInput(raw: string): string {
  return filterRentInput(raw);
}

/* -------------------------------------------------------------------------- */
/*                     Billing Cycle & Short-Month Preview                    */
/* -------------------------------------------------------------------------- */

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function getOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

export function formatBillingCycleLabel(
  cycleType: RentBillingCycleType | '',
  cycleDay: number | null
): string {
  if (cycleType === 'month_end') {
    return 'Month End';
  }
  if (cycleType === 'day_of_month' && cycleDay !== null && cycleDay >= 1 && cycleDay <= 31) {
    return `${getOrdinal(cycleDay)} of every month`;
  }
  return '';
}

export function resolveBillingDayForMonth(
  year: number,
  monthIndex: number,
  cycleType: RentBillingCycleType,
  cycleDay: number | null
): number {
  const daysInMonth = getDaysInMonth(year, monthIndex);
  if (cycleType === 'month_end') {
    return daysInMonth;
  }
  const safeDay = Math.min(31, Math.max(1, Math.round(cycleDay ?? 1)));
  return Math.min(safeDay, daysInMonth);
}

export function getBillingCyclePreview(
  cycleType: RentBillingCycleType | '',
  cycleDay: number | null,
  joiningDate?: string
): string {
  if (!cycleType) {
    return '';
  }

  if (cycleType === 'month_end') {
    const base =
      joiningDate && isValidDateString(joiningDate)
        ? joiningDate.split('-').map(Number)
        : null;
    if (base) {
      const [y, m] = base;
      const sampleFeb = getDaysInMonth(y, 1);
      const currentMonthDays = getDaysInMonth(y, m - 1);
      return `Rent is due on the last day of each month (e.g., ${currentMonthDays} in the joining month, ${sampleFeb} in Feb ${y}).`;
    }
    return 'Rent is due on the last day of each month (28/29 Feb, 30 Apr/Jun/Sep/Nov, 31 in longer months).';
  }

  if (cycleDay === null || !Number.isInteger(cycleDay) || cycleDay < 1 || cycleDay > 31) {
    return '';
  }

  if (cycleDay <= 28) {
    return `Rent is due on the ${getOrdinal(cycleDay)} of every month.`;
  }

  if (cycleDay === 29) {
    return 'Rent is due on the 29th of each month (28th in non-leap February).';
  }
  if (cycleDay === 30) {
    return 'Rent is due on the 30th of each month (28th/29th in February).';
  }
  return 'Rent is due on the 31st of longer months (last day in shorter months: 28th/29th Feb, 30th Apr/Jun/Sep/Nov).';
}

/* -------------------------------------------------------------------------- */
/*                     Extra Dues Helpers & Validation                        */
/* -------------------------------------------------------------------------- */

export function hasExtraDueContent(item: TenantExtraDueInput): boolean {
  return Boolean(
    item.category ||
      item.customName.trim() ||
      item.amount.trim() ||
      item.description.trim()
  );
}

export function getExtraDueDisplayLabel(item: {
  category: TenantExtraDueCategory | '';
  customName: string;
}): string {
  if (item.category === 'Other') {
    return normalizeText(item.customName) || 'Other';
  }
  return item.category || 'Extra Due';
}

/* -------------------------------------------------------------------------- */
/*          Stable roomId Resolution, Bed Allocation & Occupancy              */
/* -------------------------------------------------------------------------- */

const BED_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function getBedLabelForIndex(index: number): string {
  const safeIndex = Math.max(0, Math.round(index));
  if (safeIndex < BED_LETTERS.length) {
    return `Bed ${BED_LETTERS[safeIndex]}`;
  }
  return `Bed ${safeIndex + 1}`;
}

/**
 * Resolves a tenant's permanent roomId.
 * 1. If tenant.roomId is explicitly present (non-empty string), use it directly.
 *    (Even if the room was later renamed, roomId stays intact!)
 * 2. Legacy fallback for older mock tenants that lack roomId: resolve ONLY when
 *    there is a single unambiguous room matching (propertyId, trimmed case-insensitive roomNumber).
 * 3. Otherwise returns null.
 */
export function resolveTenantRoomId(
  tenant: Pick<MockTenant, 'propertyId' | 'roomId' | 'roomNumber'>,
  rooms: readonly MockRoom[]
): string | null {
  if (typeof tenant.roomId === 'string' && tenant.roomId.trim().length > 0) {
    return tenant.roomId.trim();
  }

  const targetRoom = normalizeText(tenant.roomNumber).toLowerCase();
  if (!tenant.propertyId || !targetRoom) {
    return null;
  }

  const matches = rooms.filter(
    (room) =>
      room.propertyId === tenant.propertyId &&
      normalizeText(room.roomNumber).toLowerCase() === targetRoom
  );

  return matches.length === 1 ? matches[0].id : null;
}

/**
 * Returns active tenants assigned to a given room using stable `roomId` as the
 * primary relationship, falling back to unambiguous legacy `(propertyId, roomNumber)`
 * only for tenants without a `roomId`.
 */
export function resolveActiveTenantsForRoomId(
  room: Pick<MockRoom, 'id' | 'propertyId' | 'roomNumber'>,
  allRooms: readonly MockRoom[],
  tenants: readonly MockTenant[],
  movedOutTenants: readonly MovedOutTenantRecord[] = [],
  excludedTenantIds?: ReadonlySet<string>
): MockTenant[] {
  if (!room.id) {
    return [];
  }
  const movedOutIds = new Set(movedOutTenants.map((tenant) => tenant.id));
  const roomsList = allRooms.length > 0 ? allRooms : [room as MockRoom];

  return tenants.filter((tenant) => {
    if (excludedTenantIds?.has(tenant.id)) return false;
    if (movedOutIds.has(tenant.id)) return false;
    if (tenant.propertyId !== room.propertyId) return false;
    const resolvedRoomId = resolveTenantRoomId(tenant, roomsList);
    return resolvedRoomId === room.id;
  });
}

/**
 * Single source of truth for a room's occupied bed count derived from active assigned tenants.
 * When `tenants` has no active match for a room that is a legacy/unlinked mock record
 * (no tenant array or only mock stats), callers may pass `fallbackOccupiedBeds`.
 */
export function computeRoomOccupiedBeds(params: {
  room: Pick<MockRoom, 'id' | 'propertyId' | 'roomNumber' | 'totalBeds' | 'occupiedBeds'>;
  allRooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants?: readonly MovedOutTenantRecord[];
  excludedTenantIds?: ReadonlySet<string>;
  useLegacyFallback?: boolean;
}): number {
  const activeCount = resolveActiveTenantsForRoomId(
    params.room,
    params.allRooms,
    params.tenants,
    params.movedOutTenants,
    params.excludedTenantIds
  ).length;

  if (params.useLegacyFallback && activeCount === 0 && params.room.occupiedBeds > 0) {
    return Math.min(Math.max(0, params.room.totalBeds), Math.max(0, params.room.occupiedBeds));
  }

  return Math.max(0, activeCount);
}

export function getRoomAvailableBeds(params: {
  room: Pick<MockRoom, 'id' | 'propertyId' | 'roomNumber' | 'totalBeds' | 'occupiedBeds'>;
  allRooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants?: readonly MovedOutTenantRecord[];
  excludedTenantIds?: ReadonlySet<string>;
}): number {
  const occupied = computeRoomOccupiedBeds({
    room: params.room,
    allRooms: params.allRooms,
    tenants: params.tenants,
    movedOutTenants: params.movedOutTenants,
    excludedTenantIds: params.excludedTenantIds,
  });
  return Math.max(0, Math.round(params.room.totalBeds) - occupied);
}

/**
 * Allocates the first available bed label in a room without double-allocating
 * or assigning to a full room.
 */
export function allocateFirstAvailableBed(
  room: Pick<MockRoom, 'id' | 'propertyId' | 'roomNumber' | 'totalBeds'>,
  activeTenantsForRoom: readonly MockTenant[]
): { ok: true; bedLabel: string; bedIndex: number } | { ok: false; error: string } {
  const totalBeds = Math.max(0, Math.round(room.totalBeds));
  if (totalBeds <= 0) {
    return { ok: false, error: `Room ${room.roomNumber} has no configured beds.` };
  }
  if (activeTenantsForRoom.length >= totalBeds) {
    return { ok: false, error: `Room ${room.roomNumber} is already full.` };
  }

  const occupiedLabels = new Set(
    activeTenantsForRoom.map((tenant) => normalizeText(tenant.bedLabel).toLowerCase())
  );

  for (let i = 0; i < totalBeds; i += 1) {
    const candidate = getBedLabelForIndex(i);
    if (!occupiedLabels.has(candidate.toLowerCase())) {
      return { ok: true, bedLabel: candidate, bedIndex: i };
    }
  }

  return { ok: false, error: `Room ${room.roomNumber} has no available beds.` };
}

/**
 * Returns rooms for a selected property that have at least one free bed,
 * sorted naturally by room number, enriched with exact free/occupied counts.
 */
export type SelectableRoomOption = {
  room: MockRoom;
  occupiedBeds: number;
  freeBeds: number;
  totalBeds: number;
};

export function getAvailableRoomsForProperty(params: {
  propertyId: string;
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants?: readonly MovedOutTenantRecord[];
  excludedTenantIds?: ReadonlySet<string>;
  searchQuery?: string;
}): SelectableRoomOption[] {
  if (!params.propertyId) {
    return [];
  }
  const normalizedQuery = normalizeText(params.searchQuery).toLowerCase();

  return params.rooms
    .filter((room) => room.propertyId === params.propertyId)
    .map((room) => {
      const occupiedBeds = computeRoomOccupiedBeds({
        room,
        allRooms: params.rooms,
        tenants: params.tenants,
        movedOutTenants: params.movedOutTenants,
        excludedTenantIds: params.excludedTenantIds,
      });
      const freeBeds = Math.max(0, Math.round(room.totalBeds) - occupiedBeds);
      return {
        room,
        occupiedBeds,
        freeBeds,
        totalBeds: Math.round(room.totalBeds),
      };
    })
    .filter((item) => {
      if (item.freeBeds < 1) return false;
      if (!normalizedQuery) return true;
      const haystack = `${item.room.roomNumber} ${item.room.floor}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    })
    .sort((a, b) =>
      a.room.roomNumber.localeCompare(b.room.roomNumber, undefined, { numeric: true })
    );
}

/**
 * Synchronizes every room's `occupiedBeds` count from the active assigned tenant list
 * using stable `roomId` matching so occupancy never drifts out of sync.
 */
export function syncRoomOccupancies(
  rooms: readonly MockRoom[],
  tenants: readonly MockTenant[],
  movedOutTenants: readonly MovedOutTenantRecord[] = [],
  excludedTenantIds?: ReadonlySet<string>
): MockRoom[] {
  return rooms.map((room) => {
    const occupiedBeds = computeRoomOccupiedBeds({
      room,
      allRooms: rooms,
      tenants,
      movedOutTenants,
      excludedTenantIds,
    });
    if (occupiedBeds === room.occupiedBeds) {
      return room;
    }
    return {
      ...room,
      occupiedBeds,
    };
  });
}

/* -------------------------------------------------------------------------- */
/*                          Step-by-Step Validation                           */
/* -------------------------------------------------------------------------- */

export function validateTenantStep1(input: AddTenantInput): TenantStepValidationResult {
  const errors: TenantFormErrors = {};

  const fullName = normalizeText(input.fullName);
  if (!fullName) {
    errors.fullName = 'Enter the tenant’s full name.';
  } else if (fullName.length > MAX_TENANT_NAME_LENGTH) {
    errors.fullName = `Full name must be ${MAX_TENANT_NAME_LENGTH} characters or fewer.`;
  }

  if (!input.gender || !TENANT_GENDER_OPTIONS.includes(input.gender)) {
    errors.gender = 'Select a gender.';
  }

  if (!input.profession || !TENANT_PROFESSION_OPTIONS.includes(input.profession)) {
    errors.profession = 'Select a profession.';
  } else if (input.profession === 'Other') {
    const customProfession = normalizeText(input.customProfession);
    if (!customProfession) {
      errors.customProfession = 'Enter the tenant’s profession.';
    } else if (customProfession.length > MAX_CUSTOM_PROFESSION_LENGTH) {
      errors.customProfession = `Profession must be ${MAX_CUSTOM_PROFESSION_LENGTH} characters or fewer.`;
    }
  }

  const phoneDigits = sanitizeDigits(input.phoneNumber);
  if (!phoneDigits) {
    errors.phoneNumber = 'Enter a 10-digit phone number.';
  } else if (phoneDigits.length !== PHONE_DIGIT_LENGTH) {
    errors.phoneNumber = 'Phone number must be exactly 10 digits.';
  }

  const email = input.email.trim();
  if (email && !EMAIL_REGEX.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  const permanentAddress = normalizeText(input.permanentAddress);
  if (permanentAddress.length > MAX_PERMANENT_ADDRESS_LENGTH) {
    errors.permanentAddress = `Address must be ${MAX_PERMANENT_ADDRESS_LENGTH} characters or fewer.`;
  }

  const pincode = input.pincode.trim();
  if (pincode) {
    if (!DIGITS_ONLY_REGEX.test(pincode) || pincode.length !== PINCODE_DIGIT_LENGTH) {
      errors.pincode = 'PIN Code must be exactly 6 digits.';
    }
  }

  const stateCode = input.stateCode.trim();
  if (stateCode) {
    const state = getIndianStateByCode(stateCode);
    if (!state) {
      errors.stateCode = 'Select a valid state.';
    } else {
      const city = normalizeText(input.city);
      if (city && !input.isCustomCity) {
        if (city === OTHER_CITY_LABEL) {
          errors.city = 'Enter a city name.';
        } else if (!findCanonicalCityInState(state.code, city)) {
          errors.city = 'Select a valid city for the selected state.';
        }
      }
    }
  }

  const area = normalizeText(input.area);
  if (area.length > MAX_AREA_LENGTH) {
    errors.area = `Area / Locality must be ${MAX_AREA_LENGTH} characters or fewer.`;
  }

  const firstInvalidField = TENANT_STEP_1_FIELDS.find((field) => Boolean(errors[field]));
  if (firstInvalidField) {
    return { valid: false, errors, firstInvalidField };
  }
  return { valid: true };
}

export function validateTenantStep2(
  input: AddTenantInput,
  context: ValidateTenantContext
): TenantStepValidationResult {
  const errors: TenantFormErrors = {};
  const today = context.today ?? getTodayDateString();

  const propertyId = input.propertyId.trim();
  const property = context.properties.find((item) => item.id === propertyId);
  if (!propertyId || !property) {
    errors.propertyId = 'Select a property.';
  }

  const roomId = input.roomId.trim();
  if (!errors.propertyId) {
    const room = context.rooms.find((item) => item.id === roomId && item.propertyId === propertyId);
    if (!roomId || !room) {
      errors.roomId = 'Select an available room for this property.';
    } else {
      const freeBeds = getRoomAvailableBeds({
        room,
        allRooms: context.rooms,
        tenants: context.tenants,
        movedOutTenants: context.movedOutTenants,
        excludedTenantIds: context.excludedTenantIds,
      });
      if (freeBeds < 1) {
        errors.roomId = `Room ${room.roomNumber} has no available beds left.`;
      }
    }
  } else if (!roomId) {
    errors.roomId = 'Select a room after selecting a property.';
  }

  const joiningDate = input.joiningDate.trim();
  if (!joiningDate) {
    errors.joiningDate = 'Select a joining date.';
  } else if (!isValidDateString(joiningDate)) {
    errors.joiningDate = 'Enter a valid date in YYYY-MM-DD format.';
  } else if (joiningDate > today) {
    errors.joiningDate = 'Joining date cannot be in the future.';
  }

  const moveOutDate = (input.moveOutDate ?? '').trim();
  if (moveOutDate) {
    if (!isValidDateString(moveOutDate)) {
      errors.moveOutDate = 'Select a valid move-out date.';
    } else if (joiningDate && isValidDateString(joiningDate) && moveOutDate < joiningDate) {
      errors.moveOutDate = 'Move-out date cannot be earlier than joining date.';
    }
  }

  if (
    input.lockInPeriod !== null &&
    (!Number.isInteger(input.lockInPeriod.value) ||
      input.lockInPeriod.value < 0 ||
      input.lockInPeriod.value > MAX_CUSTOM_DURATION_VALUE)
  ) {
    errors.lockInPeriod = 'Select a valid lock-in period.';
  }

  if (
    input.noticePeriod !== null &&
    (!Number.isInteger(input.noticePeriod.value) ||
      input.noticePeriod.value < 1 ||
      input.noticePeriod.value > MAX_CUSTOM_DURATION_VALUE)
  ) {
    errors.noticePeriod = 'Select a valid notice period.';
  }

  if (
    input.agreementPeriod !== null &&
    (!Number.isInteger(input.agreementPeriod.value) ||
      input.agreementPeriod.value < 1 ||
      input.agreementPeriod.value > MAX_CUSTOM_DURATION_VALUE)
  ) {
    errors.agreementPeriod = 'Select a valid agreement period.';
  }

  if (!input.rentalType || !TENANT_RENTAL_TYPE_OPTIONS.includes(input.rentalType)) {
    errors.rentalType = 'Select a rental type.';
  }

  const firstInvalidField = TENANT_STEP_2_FIELDS.find((field) => Boolean(errors[field]));
  if (firstInvalidField) {
    return { valid: false, errors, firstInvalidField };
  }
  return { valid: true };
}

export function validateTenantStep3(input: AddTenantInput): TenantStepValidationResult {
  const errors: TenantFormErrors = {};

  const rentParsed = parseRentPerBedToPaise(input.rentAmount);
  if (!input.rentAmount.trim()) {
    errors.rentAmount = 'Enter the rent amount.';
  } else if (!rentParsed.valid) {
    errors.rentAmount = 'Enter a valid rent amount (up to 2 decimal places).';
  } else if (rentParsed.paise <= 0) {
    errors.rentAmount = 'Rent amount must be greater than ₹0.';
  }

  const depositParsed = parseRentPerBedToPaise(input.securityDeposit);
  if (!input.securityDeposit.trim()) {
    errors.securityDeposit = 'Enter security deposit (enter 0 if none).';
  } else if (!depositParsed.valid) {
    errors.securityDeposit = 'Enter a valid security deposit (up to 2 decimal places).';
  }

  if (input.rentBillingCycleType === 'day_of_month') {
    if (
      input.rentBillingCycleDay === null ||
      !Number.isInteger(input.rentBillingCycleDay) ||
      input.rentBillingCycleDay < 1 ||
      input.rentBillingCycleDay > 31
    ) {
      errors.rentBillingCycle = 'Select a billing day between 1 and 31, or Month End.';
    }
  } else if (input.rentBillingCycleType !== 'month_end') {
    errors.rentBillingCycle = 'Select a rent billing cycle.';
  }

  if (input.extraDues.length > MAX_EXTRA_DUES_COUNT) {
    errors.extraDues = `You can add up to ${MAX_EXTRA_DUES_COUNT} extra dues.`;
  } else if (input.extraDues.length > 0) {
    const itemErrors: Record<string, TenantExtraDueErrors> = {};
    for (const item of input.extraDues) {
      const dueErr: TenantExtraDueErrors = {};
      if (!item.category || !EXTRA_DUE_CATEGORY_OPTIONS.includes(item.category)) {
        dueErr.category = 'Select a due category.';
      } else if (item.category === 'Other') {
        const customName = normalizeText(item.customName);
        if (!customName) {
          dueErr.customName = 'Enter a due name.';
        } else if (customName.length > MAX_DUE_CUSTOM_NAME_LENGTH) {
          dueErr.customName = `Due name must be ${MAX_DUE_CUSTOM_NAME_LENGTH} characters or fewer.`;
        }
      }

      const amountParsed = parseRentPerBedToPaise(item.amount);
      if (!item.amount.trim()) {
        dueErr.amount = 'Enter a due amount.';
      } else if (!amountParsed.valid) {
        dueErr.amount = 'Enter a valid amount (up to 2 decimal places).';
      } else if (amountParsed.paise <= 0) {
        dueErr.amount = 'Due amount must be greater than ₹0.';
      }

      const desc = normalizeText(item.description);
      if (desc.length > MAX_DUE_DESCRIPTION_LENGTH) {
        dueErr.description = `Description must be ${MAX_DUE_DESCRIPTION_LENGTH} characters or fewer.`;
      }

      if (Object.keys(dueErr).length > 0) {
        itemErrors[item.id] = dueErr;
      }
    }

    if (Object.keys(itemErrors).length > 0) {
      errors.extraDueItems = itemErrors;
      errors.extraDues = 'Fix the highlighted extra due fields.';
    }
  }

  const firstInvalidField = TENANT_STEP_3_FIELDS.find((field) => {
    if (field === 'rentBillingCycle') return Boolean(errors.rentBillingCycle);
    return Boolean(errors[field]);
  });

  if (firstInvalidField) {
    return { valid: false, errors, firstInvalidField };
  }
  return { valid: true };
}

export function validateTenantForm(
  input: AddTenantInput,
  context: ValidateTenantContext
): TenantFormValidationResult {
  const step1 = validateTenantStep1(input);
  if (!step1.valid) {
    return {
      valid: false,
      errors: step1.errors,
      firstInvalidStep: 1,
      firstInvalidField: step1.firstInvalidField,
    };
  }

  const step2 = validateTenantStep2(input, context);
  if (!step2.valid) {
    return {
      valid: false,
      errors: step2.errors,
      firstInvalidStep: 2,
      firstInvalidField: step2.firstInvalidField,
    };
  }

  const step3 = validateTenantStep3(input);
  if (!step3.valid) {
    return {
      valid: false,
      errors: step3.errors,
      firstInvalidStep: 3,
      firstInvalidField: step3.firstInvalidField,
    };
  }

  const fullName = normalizeText(input.fullName);
  const gender = input.gender as TenantGender;
  const isCustomProfession = input.profession === 'Other';
  const profession = isCustomProfession
    ? normalizeText(input.customProfession)
    : (input.profession as TenantProfessionOption);
  const phoneCountryCode = input.phoneCountryCode.trim() || DEFAULT_PHONE_COUNTRY_CODE;
  const phoneNumber = sanitizeDigits(input.phoneNumber, PHONE_DIGIT_LENGTH);
  const phone = formatTenantPhone(phoneCountryCode, phoneNumber);
  const email = input.email.trim() || undefined;
  const permanentAddress = normalizeText(input.permanentAddress) || undefined;
  const pincode = input.pincode.trim() || undefined;
  const stateObj = input.stateCode.trim()
    ? getIndianStateByCode(input.stateCode.trim())
    : null;
  const canonicalCity =
    stateObj && input.city.trim() && !input.isCustomCity
      ? findCanonicalCityInState(stateObj.code, input.city.trim())
      : null;
  const city = input.city.trim()
    ? input.isCustomCity
      ? normalizeText(input.city)
      : (canonicalCity ?? normalizeText(input.city))
    : undefined;
  const area = normalizeText(input.area) || undefined;

  const rentParsed = parseRentPerBedToPaise(input.rentAmount);
  const depositParsed = parseRentPerBedToPaise(input.securityDeposit);
  if (!rentParsed.valid || !depositParsed.valid) {
    return {
      valid: false,
      errors: { rentAmount: 'Enter valid amounts.' },
      firstInvalidStep: 3,
      firstInvalidField: 'rentAmount',
    };
  }

  const extraDues: TenantExtraDueRecord[] = [];
  for (const item of input.extraDues) {
    const parsed = parseRentPerBedToPaise(item.amount);
    if (!parsed.valid || !item.category) continue;
    const customName = item.category === 'Other' ? normalizeText(item.customName) : undefined;
    const description = normalizeText(item.description) || undefined;
    extraDues.push({
      id: item.id,
      category: item.category,
      customName,
      label: customName ?? item.category,
      amount: parsed.rupees,
      amountPaise: parsed.paise,
      description,
    });
  }

  return {
    valid: true,
    value: {
      fullName,
      gender,
      profession,
      isCustomProfession,
      phoneCountryCode,
      phoneNumber,
      phone,
      email,
      permanentAddress,
      pincode,
      state: stateObj?.name,
      stateCode: stateObj?.code,
      city,
      isCustomCity: city ? input.isCustomCity : undefined,
      area,
      propertyId: input.propertyId.trim(),
      roomId: input.roomId.trim(),
      joiningDate: input.joiningDate.trim(),
      moveOutDate: (input.moveOutDate ?? '').trim() || undefined,
      lockInPeriod: input.lockInPeriod ?? undefined,
      noticePeriod: input.noticePeriod ?? undefined,
      agreementPeriod: input.agreementPeriod,
      rentalType: input.rentalType as TenantRentalType,
      rentAmount: rentParsed.rupees,
      rentAmountPaise: rentParsed.paise,
      securityDeposit: depositParsed.rupees,
      securityDepositPaise: depositParsed.paise,
      rentBillingCycleType: input.rentBillingCycleType as RentBillingCycleType,
      rentBillingCycleDay:
        input.rentBillingCycleType === 'month_end' ? null : input.rentBillingCycleDay,
      extraDues,
    },
  };
}

export function createEmptyTenantForm(defaults?: {
  propertyId?: string;
  roomId?: string;
  rentAmount?: string;
  joiningDate?: string;
}): AddTenantInput {
  return {
    fullName: '',
    gender: '',
    profession: '',
    customProfession: '',
    phoneCountryCode: DEFAULT_PHONE_COUNTRY_CODE,
    phoneNumber: '',
    email: '',
    permanentAddress: '',
    pincode: '',
    stateCode: '',
    city: '',
    isCustomCity: false,
    area: '',
    propertyId: defaults?.propertyId ?? '',
    roomId: defaults?.roomId ?? '',
    joiningDate: defaults?.joiningDate ?? getTodayDateString(),
    moveOutDate: '',
    lockInPeriod: null,
    noticePeriod: null,
    agreementPeriod: null,
    rentalType: '',
    rentAmount: defaults?.rentAmount ?? '',
    securityDeposit: '',
    rentBillingCycleType: '',
    rentBillingCycleDay: null,
    extraDues: [],
  };
}

export function getFirstErrorMessageForStep(
  errors: TenantFormErrors,
  step: TenantFormStep
): string | null {
  const fields =
    step === 1
      ? TENANT_STEP_1_FIELDS
      : step === 2
        ? TENANT_STEP_2_FIELDS
        : TENANT_STEP_3_FIELDS;
  for (const field of fields) {
    const msg = errors[field];
    if (msg) return msg;
  }
  return null;
}
