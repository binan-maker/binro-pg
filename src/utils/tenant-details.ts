import { getIndianStateByCode } from '@/lib/locations';
import {
  MAX_CUSTOM_PROFESSION_LENGTH,
  MAX_PERMANENT_ADDRESS_LENGTH,
  MAX_TENANT_NAME_LENGTH,
  PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  TENANT_GENDER_OPTIONS,
  TENANT_PROFESSION_OPTIONS,
  formatBillingCycleLabel,
  formatTenantPhone,
  resolveBillingDayForMonth,
  sanitizeDigits,
} from '@/lib/tenant-form';
import type { MockFinancialRecord, MockTenant, TenantDuration, TenantGender } from '@/types/home';
import type { TenantRentCycleEditStatus, UpdateTenantProfileInput } from '@/types/tenants';
import { formatShortDate, getTodayDateString, isValidDateString } from '@/utils/finance';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function getTenantInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export function getTenantDisplayPhone(
  tenant: Pick<MockTenant, 'phone' | 'phoneCountryCode' | 'phoneNumber'>
): string | undefined {
  if (tenant.phone && tenant.phone.trim()) {
    return tenant.phone.trim();
  }
  if (tenant.phoneNumber && tenant.phoneNumber.trim()) {
    return formatTenantPhone(tenant.phoneCountryCode ?? '+91', tenant.phoneNumber);
  }
  return undefined;
}

export function sanitizePhoneForDial(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9+]/g, '');
  const digits = cleaned.replace(/[^0-9]/g, '');
  return digits.length >= 10 ? cleaned : null;
}

export function sanitizePhoneForWhatsApp(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export function buildWhatsAppPaymentReminderUrl(params: {
  phone?: string;
  tenantName: string;
  category: string;
  amountFormatted: string;
  dueTo?: string;
  propertyName?: string;
}): string | null {
  const waNumber = sanitizePhoneForWhatsApp(params.phone);
  if (!waNumber) return null;
  const dueDatePart = params.dueTo ? ` due on ${formatShortDate(params.dueTo)}` : '';
  const propertyPart = params.propertyName ? ` (${params.propertyName})` : '';
  const message = `Hi ${params.tenantName}, this is a gentle reminder for your ${params.category} payment of ${params.amountFormatted}${dueDatePart}${propertyPart}. Please let me know once paid. Thank you!`;
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppOnboardingReminderUrl(params: {
  phone?: string;
  tenantName: string;
  propertyName?: string;
  roomNumber?: string;
}): string | null {
  const waNumber = sanitizePhoneForWhatsApp(params.phone);
  if (!waNumber) return null;
  const locationParts = [
    params.propertyName ? params.propertyName : null,
    params.roomNumber ? `Room ${params.roomNumber}` : null,
  ].filter(Boolean);
  const locationLabel = locationParts.length > 0 ? ` for ${locationParts.join(', ')}` : '';
  const message = `Hi ${params.tenantName}, please complete your tenant onboarding details and share your ID proof${locationLabel}. Thank you!`;
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
}

export function formatShortDayMonth(dateString?: string): string {
  if (!dateString || !isValidDateString(dateString)) {
    return dateString ?? '';
  }
  const [, m, d] = dateString.split('-').map(Number);
  return `${String(d).padStart(2, '0')} ${SHORT_MONTHS[m - 1]}`;
}

export function formatDatePeriodRange(dueFrom?: string, dueTo?: string): string {
  if (!dueFrom && !dueTo) return 'Not specified';
  if (dueFrom && dueTo && dueFrom !== dueTo) {
    return `${formatShortDayMonth(dueFrom)} - ${formatShortDayMonth(dueTo)}`;
  }
  return formatShortDayMonth(dueFrom || dueTo);
}

function parseDateParts(dateString: string): { year: number; month: number; day: number } | null {
  if (!isValidDateString(dateString)) return null;
  const [year, month, day] = dateString.split('-').map(Number);
  return { year, month, day };
}

function addDaysToDate(year: number, month: number, day: number, days: number): Date {
  return new Date(year, month - 1, day + days);
}

function formatDateObjectToISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDurationToISO(startDate: string, duration: TenantDuration): string | null {
  const parts = parseDateParts(startDate);
  if (!parts || duration.value <= 0) return null;

  if (duration.unit === 'days') {
    return formatDateObjectToISO(addDaysToDate(parts.year, parts.month, parts.day, duration.value));
  }

  if (duration.unit === 'months') {
    const targetMonthIndex = parts.month - 1 + duration.value;
    const targetYear = parts.year + Math.floor(targetMonthIndex / 12);
    const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
    const maxDay = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    return formatDateObjectToISO(new Date(targetYear, normalizedMonth, Math.min(parts.day, maxDay)));
  }

  const targetYear = parts.year + duration.value;
  const maxDay = new Date(targetYear, parts.month, 0).getDate();
  return formatDateObjectToISO(new Date(targetYear, parts.month - 1, Math.min(parts.day, maxDay)));
}

export function computeEstimatedMoveOutDate(
  joiningDate?: string,
  agreementPeriod?: TenantDuration | null
): string | null {
  if (!joiningDate || !agreementPeriod || agreementPeriod.value <= 0) {
    return null;
  }
  return addDurationToISO(joiningDate, agreementPeriod);
}

export function formatStayDuration(joiningDate?: string, todayISO = getTodayDateString()): string {
  if (!joiningDate) return '—';
  const start = parseDateParts(joiningDate);
  const end = parseDateParts(todayISO);
  if (!start || !end) return '—';

  const startDate = new Date(start.year, start.month - 1, start.day);
  const endDate = new Date(end.year, end.month - 1, end.day);
  const diffDays = Math.floor((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'Upcoming';
  if (diffDays === 0) return 'Joined today';
  if (diffDays < 30) {
    return `${diffDays} ${diffDays === 1 ? 'Day' : 'Days'}`;
  }

  let months = (end.year - start.year) * 12 + (end.month - start.month);
  if (end.day < start.day) {
    months -= 1;
  }
  if (months < 1) {
    return `${diffDays} ${diffDays === 1 ? 'Day' : 'Days'}`;
  }
  if (months < 12) {
    return `${months} ${months === 1 ? 'Month' : 'Months'}`;
  }
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  if (remMonths === 0) {
    return `${years} ${years === 1 ? 'Year' : 'Years'}`;
  }
  return `${years} ${years === 1 ? 'Yr' : 'Yrs'} ${remMonths} ${remMonths === 1 ? 'Mo' : 'Mos'}`;
}

/**
 * Evaluates whether editing a tenant's rent billing cycle is temporarily locked near the rent day.
 * Only locks when the tenant actually has a billing cycle configured and today is within
 * 3 days before the rent day through the rent day itself (unlocks the day after rent day).
 */
export function getRentCycleEditStatus(
  tenant: Pick<MockTenant, 'rentBillingCycleType' | 'rentBillingCycleDay'>,
  todayISO = getTodayDateString()
): TenantRentCycleEditStatus {
  const cycleType = tenant.rentBillingCycleType;
  if (!cycleType) {
    return { locked: false };
  }

  const todayParts = parseDateParts(todayISO);
  if (!todayParts) {
    return { locked: false };
  }

  const todayDate = new Date(todayParts.year, todayParts.month - 1, todayParts.day);
  const candidateOffsets = [0, 1];

  for (const monthOffset of candidateOffsets) {
    const refMonthDate = new Date(todayParts.year, todayParts.month - 1 + monthOffset, 1);
    const rentDay = resolveBillingDayForMonth(
      refMonthDate.getFullYear(),
      refMonthDate.getMonth(),
      cycleType,
      tenant.rentBillingCycleDay ?? null
    );
    const rentDate = new Date(refMonthDate.getFullYear(), refMonthDate.getMonth(), rentDay);
    const daysUntilRent = Math.round(
      (rentDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24)
    );

    if (daysUntilRent >= 0 && daysUntilRent <= 3) {
      const unlockDate = new Date(rentDate.getFullYear(), rentDate.getMonth(), rentDate.getDate() + 1);
      const unlockDateLabel = `${unlockDate.getDate()} ${SHORT_MONTHS[unlockDate.getMonth()]}`;
      return {
        locked: true,
        reason: `Locked near the rent day · opens ${unlockDateLabel}`,
        unlockDateLabel,
      };
    }
  }

  return { locked: false };
}

export function getTenantBillingCycleSummary(
  tenant: Pick<MockTenant, 'rentBillingCycleType' | 'rentBillingCycleDay'>
): string {
  const label = formatBillingCycleLabel(
    tenant.rentBillingCycleType ?? '',
    tenant.rentBillingCycleDay ?? null
  );
  return label || 'Not set';
}

export function isTenantOnboardingComplete(tenant: MockTenant): boolean {
  const hasPhone = Boolean(getTenantDisplayPhone(tenant));
  const hasEmail = Boolean(tenant.email?.trim());
  const hasAddress = Boolean(tenant.permanentAddress?.trim());
  const hasJoiningDate = Boolean(tenant.joiningDate);
  const hasRent = typeof tenant.rentAmount === 'number' && tenant.rentAmount > 0;
  return hasPhone && hasEmail && hasAddress && hasJoiningDate && hasRent;
}

export type TenantRentbookData = {
  dueRecords: MockFinancialRecord[];
  collectionRecords: MockFinancialRecord[];
  depositRecords: MockFinancialRecord[];
  duesPendingTotal: number;
  collectionsTotal: number;
  securityDepositPaid: number;
  securityDepositTotal: number;
  refundsTotal: number;
};

export function computeTenantRentbookData(
  tenant: Pick<MockTenant, 'id' | 'propertyId' | 'securityDeposit'>,
  allRecords: readonly MockFinancialRecord[]
): TenantRentbookData {
  // Strictly scoped by both tenantId and propertyId to prevent any cross-tenant leakage.
  const tenantRecords = allRecords.filter(
    (record) => record.tenantId === tenant.id && record.propertyId === tenant.propertyId
  );

  const dueRecords = tenantRecords.filter((record) => record.type === 'due' && record.amount > 0);
  const collectionRecords = tenantRecords.filter(
    (record) => record.type === 'collection' && record.amount > 0
  );
  const depositRecords = tenantRecords.filter(
    (record) =>
      record.category === 'Security Deposit' &&
      (record.type === 'collection' || record.type === 'due')
  );

  const duesPendingTotal = dueRecords.reduce((sum, item) => sum + item.amount, 0);
  const collectionsTotal = collectionRecords.reduce((sum, item) => sum + item.amount, 0);
  const securityDepositPaid = collectionRecords
    .filter((item) => item.category === 'Security Deposit')
    .reduce((sum, item) => sum + item.amount, 0);
  const securityDepositTotal =
    typeof tenant.securityDeposit === 'number' && tenant.securityDeposit > 0
      ? tenant.securityDeposit
      : 0;

  return {
    dueRecords,
    collectionRecords,
    depositRecords,
    duesPendingTotal,
    collectionsTotal,
    securityDepositPaid,
    securityDepositTotal,
    refundsTotal: 0,
  };
}

const EDIT_PROFILE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EDIT_PROFILE_DIGITS_ONLY = /^[0-9]+$/;

/**
 * Extracts the 10-digit Indian mobile number for prefilling the Edit Tenant Profile input.
 * Prefers `phoneNumber` when present; falls back to stripping country code from `phone`.
 */
export function extractIndianPhoneInputDigits(
  tenant: Pick<MockTenant, 'phone' | 'phoneNumber'>
): string {
  const fromPhoneNumber = sanitizeDigits(tenant.phoneNumber ?? '');
  if (fromPhoneNumber.length > 0) {
    if (fromPhoneNumber.length === 12 && fromPhoneNumber.startsWith('91')) {
      return fromPhoneNumber.slice(2);
    }
    return fromPhoneNumber.slice(-PHONE_DIGIT_LENGTH);
  }
  const fromFormatted = sanitizeDigits(tenant.phone ?? '');
  if (!fromFormatted) return '';
  if (fromFormatted.length === 12 && fromFormatted.startsWith('91')) {
    return fromFormatted.slice(2);
  }
  if (fromFormatted.length > PHONE_DIGIT_LENGTH) {
    return fromFormatted.slice(-PHONE_DIGIT_LENGTH);
  }
  return fromFormatted;
}

export type EditTenantProfileFormInput = {
  fullName: string;
  gender: TenantGender | '';
  profession: string;
  phoneNumber: string;
  email: string;
  permanentAddress: string;
  pincode: string;
  stateCode: string;
  stateName: string;
  avatarUri?: string;
  phoneCountryCode?: string;
};

export type EditTenantProfileField =
  | 'fullName'
  | 'gender'
  | 'profession'
  | 'phoneNumber'
  | 'email'
  | 'permanentAddress'
  | 'pincode'
  | 'stateCode';

export type EditTenantProfileFormErrors = Partial<Record<EditTenantProfileField, string>>;

export type EditTenantProfileValidationResult =
  | { valid: true; patch: UpdateTenantProfileInput }
  | {
      valid: false;
      errors: EditTenantProfileFormErrors;
      firstInvalidField: EditTenantProfileField;
    };

const EDIT_PROFILE_FIELD_ORDER: readonly EditTenantProfileField[] = [
  'fullName',
  'gender',
  'profession',
  'phoneNumber',
  'email',
  'permanentAddress',
  'pincode',
  'stateCode',
];

function collapseSpaces(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function validateEditTenantProfileInput(
  input: EditTenantProfileFormInput
): EditTenantProfileValidationResult {
  const errors: EditTenantProfileFormErrors = {};

  const fullName = collapseSpaces(input.fullName);
  if (!fullName) {
    errors.fullName = 'Full name is required.';
  } else if (fullName.length > MAX_TENANT_NAME_LENGTH) {
    errors.fullName = `Full name must be ${MAX_TENANT_NAME_LENGTH} characters or fewer.`;
  }

  let gender: TenantGender | undefined;
  if (input.gender !== '') {
    if (!TENANT_GENDER_OPTIONS.includes(input.gender)) {
      errors.gender = 'Select a valid gender.';
    } else {
      gender = input.gender;
    }
  }

  const profession = collapseSpaces(input.profession);
  if (profession.length > MAX_CUSTOM_PROFESSION_LENGTH) {
    errors.profession = `Profession must be ${MAX_CUSTOM_PROFESSION_LENGTH} characters or fewer.`;
  }

  const phoneDigits = sanitizeDigits(input.phoneNumber);
  if (phoneDigits.length > 0 && phoneDigits.length !== PHONE_DIGIT_LENGTH) {
    errors.phoneNumber = 'Enter a valid 10-digit Indian mobile number.';
  }

  const email = input.email.trim();
  if (email.length > 0 && !EDIT_PROFILE_EMAIL_REGEX.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  const permanentAddress = input.permanentAddress.trim();
  if (permanentAddress.length > MAX_PERMANENT_ADDRESS_LENGTH) {
    errors.permanentAddress = `Address must be ${MAX_PERMANENT_ADDRESS_LENGTH} characters or fewer.`;
  }

  const pincode = input.pincode.trim();
  if (
    pincode.length > 0 &&
    (!EDIT_PROFILE_DIGITS_ONLY.test(pincode) || pincode.length !== PINCODE_DIGIT_LENGTH)
  ) {
    errors.pincode = 'Enter a valid 6-digit pincode.';
  }

  const trimmedStateCode = input.stateCode.trim().toUpperCase();
  const trimmedStateName = collapseSpaces(input.stateName);
  let resolvedStateCode: string | undefined;
  let resolvedStateName: string | undefined;

  if (trimmedStateCode) {
    const matched = getIndianStateByCode(trimmedStateCode);
    if (!matched) {
      errors.stateCode = 'Select a valid state.';
    } else {
      resolvedStateCode = matched.code;
      resolvedStateName = matched.name;
    }
  } else if (trimmedStateName) {
    resolvedStateName = trimmedStateName;
  }

  const firstInvalidField = EDIT_PROFILE_FIELD_ORDER.find((field) => Boolean(errors[field]));
  if (firstInvalidField) {
    return { valid: false, errors, firstInvalidField };
  }

  const presetProfessions = TENANT_PROFESSION_OPTIONS.filter((opt) => opt !== 'Other');
  const isCustomProfession = profession
    ? !presetProfessions.some((preset) => preset.toLowerCase() === profession.toLowerCase())
    : undefined;

  return {
    valid: true,
    patch: {
      name: fullName,
      gender,
      profession,
      isCustomProfession,
      phoneCountryCode: input.phoneCountryCode?.trim() || '+91',
      phoneNumber: phoneDigits,
      email,
      permanentAddress,
      pincode,
      state: resolvedStateName ?? '',
      stateCode: resolvedStateCode ?? '',
      avatarUri: input.avatarUri,
    },
  };
}

