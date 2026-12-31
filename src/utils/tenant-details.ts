import { getIndianStateByCode } from '@/lib/locations';
import { formatPaiseAsRupeesString, parseRentPerBedToPaise } from '@/lib/room-form';
import {
  MAX_CUSTOM_DURATION_VALUE,
  MAX_CUSTOM_PROFESSION_LENGTH,
  MAX_PERMANENT_ADDRESS_LENGTH,
  MAX_TENANT_NAME_LENGTH,
  PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  TENANT_GENDER_OPTIONS,
  TENANT_PROFESSION_OPTIONS,
  TENANT_RENTAL_TYPE_OPTIONS,
  formatBillingCycleLabel,
  formatTenantPhone,
  resolveBillingDayForMonth,
  sanitizeDigits,
} from '@/lib/tenant-form';
import type {
  DepositPaymentMode,
  DepositTransactionType,
  MockFinancialRecord,
  MockTenant,
  TenantDuration,
  TenantGender,
  TenantRentalType,
} from '@/types/home';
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

export function buildWhatsAppDueSummaryReminderMessage(params: {
  totalOutstandingAmount: number;
  numberOfPendingDues: number;
  propertyName: string;
}): string {
  const amountText = Number.isFinite(params.totalOutstandingAmount)
    ? Math.round(params.totalOutstandingAmount).toLocaleString('en-IN')
    : '0';
  const propertyLabel = params.propertyName.trim() || 'Property';
  return `Hello,\n\nTotal pending: ₹${amountText}\n\nNo. of dues: ${params.numberOfPendingDues}\n\nPlease pay at the earliest.\n\nThank you,\n${propertyLabel} Management`;
}

export function buildWhatsAppDueSummaryReminderUrl(params: {
  phone?: string;
  totalOutstandingAmount: number;
  numberOfPendingDues: number;
  propertyName: string;
}): string | null {
  const waNumber = sanitizePhoneForWhatsApp(params.phone);
  if (!waNumber) return null;
  const message = buildWhatsAppDueSummaryReminderMessage({
    totalOutstandingAmount: params.totalOutstandingAmount,
    numberOfPendingDues: params.numberOfPendingDues,
    propertyName: params.propertyName,
  });
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppPaymentReceiptUrl(params: {
  phone?: string;
  tenantName: string;
  amountFormatted: string;
  paidDateLabel?: string;
  paymentMode?: string;
  receiptNumber?: string;
  receivedBy?: string;
  propertyName?: string;
}): string | null {
  const waNumber = sanitizePhoneForWhatsApp(params.phone);
  if (!waNumber) return null;
  const lines = [
    `Hello ${params.tenantName},`,
    '',
    `Payment received: ${params.amountFormatted}`,
    ...(params.paymentMode ? [`Mode: ${params.paymentMode}`] : []),
    ...(params.paidDateLabel ? [`Date: ${params.paidDateLabel}`] : []),
    ...(params.receiptNumber ? [`Receipt No.: ${params.receiptNumber}`] : []),
    ...(params.receivedBy ? [`Received By: ${params.receivedBy}`] : []),
    '',
    `Thank you,`,
    `${params.propertyName?.trim() || 'Property'} Management`,
  ];
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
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

/**
 * Resolves the tenant's displayed move-out date.
 * - `null` explicitly means no fixed move-out date (cleared by owner).
 * - A non-empty valid date string overrides the estimated calculation.
 * - `undefined` falls back to estimating from joiningDate + agreementPeriod.
 */
export function resolveTenantMoveOutDate(
  tenant: Pick<MockTenant, 'moveOutDate' | 'joiningDate' | 'agreementPeriod'>
): string | null {
  if (tenant.moveOutDate === null) {
    return null;
  }
  if (typeof tenant.moveOutDate === 'string' && tenant.moveOutDate.trim()) {
    return tenant.moveOutDate.trim();
  }
  return computeEstimatedMoveOutDate(tenant.joiningDate, tenant.agreementPeriod);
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

export function getRecordAmountPaise(
  record: Pick<MockFinancialRecord, 'amount' | 'amountPaise'>
): number {
  if (typeof record.amountPaise === 'number' && Number.isSafeInteger(record.amountPaise)) {
    return Math.max(0, record.amountPaise);
  }
  if (Number.isFinite(record.amount) && record.amount > 0) {
    return Math.round(record.amount * 100);
  }
  return 0;
}

export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise) || paise <= 0) return 0;
  return Number(formatPaiseAsRupeesString(Math.round(paise)));
}

export function getTenantAllowedPropertyIds(
  tenant: Pick<MockTenant, 'propertyId' | 'previousPropertyIds'>
): Set<string> {
  const allowed = new Set<string>();
  if (tenant.propertyId) allowed.add(tenant.propertyId);
  if (tenant.previousPropertyIds) {
    for (const id of tenant.previousPropertyIds) {
      if (id) allowed.add(id);
    }
  }
  return allowed;
}

export type DepositPaymentStatus = 'fully_paid' | 'partially_paid' | 'not_received';

export type DepositHistoryEntry = {
  id: string;
  type: DepositTransactionType;
  amount: number;
  amountPaise: number;
  date: string;
  createdAt?: string;
  receiptNumber?: string;
  heldBalanceAfter: number;
  heldBalanceAfterPaise: number;
  remainingDueAfter?: number;
  remainingDueAfterPaise?: number;
  paymentMode?: DepositPaymentMode | 'Online';
  recordedBy?: string;
  referenceNumber?: string;
  relatedDueId?: string;
  relatedDueLabel?: string;
  category?: string;
  description?: string;
};

export type TenantDepositBookData = {
  configuredTotal: number;
  configuredTotalPaise: number;
  received: number;
  receivedPaise: number;
  stillDue: number;
  stillDuePaise: number;
  adjusted: number;
  adjustedPaise: number;
  refunded: number;
  refundedPaise: number;
  remainingHeld: number;
  remainingHeldPaise: number;
  progressRatio: number;
  status: DepositPaymentStatus;
  statusLabel: string;
  history: DepositHistoryEntry[];
  pendingDues: MockFinancialRecord[];
};

function getRecordSortDate(record: MockFinancialRecord): string {
  const candidate = record.recordedAt || record.dueTo || record.dueFrom || '';
  return isValidDateString(candidate) ? candidate : '';
}

function getDepositTxSortOrder(type: DepositTransactionType): number {
  if (type === 'received') return 0;
  if (type === 'adjustment') return 1;
  return 2;
}

/**
 * Authoritative Deposit Book reconciliation scoped to a single tenant (including
 * prior properties recorded when the tenant was genuinely shifted).
 * Guarantee: Received − Adjusted on dues − Refunded = Remaining held (clamped >= 0).
 */
export function computeTenantDepositBook(
  tenant: Pick<
    MockTenant,
    'id' | 'propertyId' | 'previousPropertyIds' | 'securityDeposit' | 'securityDepositPaise'
  >,
  allRecords: readonly MockFinancialRecord[]
): TenantDepositBookData {
  const allowedPropertyIds = getTenantAllowedPropertyIds(tenant);
  const tenantRecords = allRecords.filter(
    (record) => record.tenantId === tenant.id && allowedPropertyIds.has(record.propertyId)
  );

  const configuredTotalPaise =
    typeof tenant.securityDepositPaise === 'number' && Number.isSafeInteger(tenant.securityDepositPaise)
      ? Math.max(0, tenant.securityDepositPaise)
      : typeof tenant.securityDeposit === 'number' && tenant.securityDeposit > 0
        ? Math.round(tenant.securityDeposit * 100)
        : 0;

  type RawEntry = {
    record: MockFinancialRecord;
    txType: DepositTransactionType;
    amountPaise: number;
    sortDate: string;
    originalIndex: number;
  };

  const rawEntries: RawEntry[] = [];
  tenantRecords.forEach((record, originalIndex) => {
    const amountPaise = getRecordAmountPaise(record);
    if (amountPaise <= 0) return;

    if (record.type === 'collection' && record.category === 'Security Deposit') {
      rawEntries.push({
        record,
        txType: 'received',
        amountPaise,
        sortDate: getRecordSortDate(record),
        originalIndex,
      });
    } else if (record.type === 'deposit_adjustment') {
      rawEntries.push({
        record,
        txType: 'adjustment',
        amountPaise,
        sortDate: getRecordSortDate(record),
        originalIndex,
      });
    } else if (record.type === 'deposit_refund') {
      rawEntries.push({
        record,
        txType: 'refund',
        amountPaise,
        sortDate: getRecordSortDate(record),
        originalIndex,
      });
    }
  });

  // Sort chronologically (oldest first) to compute accurate running held balance.
  // Because `financialRecords` prepends newer records at index 0, higher originalIndex is older.
  rawEntries.sort((a, b) => {
    if (a.sortDate !== b.sortDate) {
      if (!a.sortDate) return -1;
      if (!b.sortDate) return 1;
      return a.sortDate.localeCompare(b.sortDate);
    }
    const typeOrderDiff = getDepositTxSortOrder(a.txType) - getDepositTxSortOrder(b.txType);
    if (typeOrderDiff !== 0) return typeOrderDiff;
    return b.originalIndex - a.originalIndex;
  });

  let receivedPaise = 0;
  let adjustedPaise = 0;
  let refundedPaise = 0;
  let runningHeldPaise = 0;

  const chronologicalHistory: DepositHistoryEntry[] = rawEntries.map(({ record, txType, amountPaise, sortDate }) => {
    if (txType === 'received') {
      receivedPaise += amountPaise;
      runningHeldPaise += amountPaise;
    } else if (txType === 'adjustment') {
      adjustedPaise += amountPaise;
      runningHeldPaise = Math.max(0, runningHeldPaise - amountPaise);
    } else {
      refundedPaise += amountPaise;
      runningHeldPaise = Math.max(0, runningHeldPaise - amountPaise);
    }

    return {
      id: record.id,
      type: txType,
      amount: paiseToRupees(amountPaise),
      amountPaise,
      date: sortDate,
      createdAt: record.createdAt,
      receiptNumber: record.receiptNumber,
      heldBalanceAfter: paiseToRupees(runningHeldPaise),
      heldBalanceAfterPaise: runningHeldPaise,
      remainingDueAfter: record.remainingDueAfter,
      remainingDueAfterPaise: record.remainingDueAfterPaise,
      paymentMode: record.paymentMode,
      recordedBy: record.recordedBy,
      referenceNumber: record.referenceNumber,
      relatedDueId: record.relatedDueId,
      relatedDueLabel: record.relatedDueLabel,
      category: record.category,
      description: record.description,
    };
  });

  const remainingHeldPaise = Math.max(0, receivedPaise - adjustedPaise - refundedPaise);
  const stillDuePaise = Math.max(0, configuredTotalPaise - receivedPaise);

  let status: DepositPaymentStatus = 'not_received';
  let statusLabel = 'Not received';
  if (receivedPaise > 0) {
    if (configuredTotalPaise > 0 && receivedPaise < configuredTotalPaise) {
      status = 'partially_paid';
      statusLabel = 'Partially paid';
    } else {
      status = 'fully_paid';
      statusLabel = 'Fully paid';
    }
  }

  const progressRatio =
    configuredTotalPaise > 0
      ? Math.min(1, Math.max(0, receivedPaise / configuredTotalPaise))
      : receivedPaise > 0
        ? 1
        : 0;

  const pendingDues = tenantRecords.filter(
    (record) => record.type === 'due' && getRecordAmountPaise(record) > 0
  );

  return {
    configuredTotal: paiseToRupees(configuredTotalPaise),
    configuredTotalPaise,
    received: paiseToRupees(receivedPaise),
    receivedPaise,
    stillDue: paiseToRupees(stillDuePaise),
    stillDuePaise,
    adjusted: paiseToRupees(adjustedPaise),
    adjustedPaise,
    refunded: paiseToRupees(refundedPaise),
    refundedPaise,
    remainingHeld: paiseToRupees(remainingHeldPaise),
    remainingHeldPaise,
    progressRatio,
    status,
    statusLabel,
    history: chronologicalHistory.reverse(),
    pendingDues,
  };
}

export type TenantRentbookData = {
  dueRecords: MockFinancialRecord[];
  collectionRecords: MockFinancialRecord[];
  depositRecords: MockFinancialRecord[];
  adjustmentRecords: MockFinancialRecord[];
  refundRecords: MockFinancialRecord[];
  duesPendingTotal: number;
  collectionsTotal: number;
  securityDepositPaid: number;
  securityDepositTotal: number;
  securityDepositStillDue: number;
  depositAdjustedTotal: number;
  depositRemainingHeld: number;
  refundsTotal: number;
};

export function isDueOverdue(dueTo?: string, todayISO = getTodayDateString()): boolean {
  if (!dueTo || !isValidDateString(dueTo) || !isValidDateString(todayISO)) {
    return false;
  }
  return dueTo < todayISO;
}

export function formatReceiptNumber(
  record: Pick<MockFinancialRecord, 'id' | 'type' | 'receiptNumber'>
): string {
  if (record.receiptNumber && record.receiptNumber.trim()) {
    return record.receiptNumber.trim();
  }
  const prefix =
    record.type === 'deposit_refund'
      ? 'REF'
      : record.type === 'deposit_adjustment'
        ? 'ADJ'
        : 'RCP';
  const suffix = record.id.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase() || '00000001';
  return `${prefix}-${suffix}`;
}

export function formatRupeesPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const hasFraction = Math.round(safe * 100) % 100 !== 0;
  return `₹${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

export function buildRefundReceiptText(params: {
  receiptNumber: string;
  amount: number;
  refundDate?: string;
  tenantName: string;
  roomNumber?: string;
  propertyName?: string;
  paymentMode?: string;
  recordedBy?: string;
  note?: string;
}): string {
  const lines = [
    'BinRo PG — Security Deposit Refund Receipt',
    `Receipt No: ${params.receiptNumber}`,
    `Amount Refunded: ${formatRupeesPlain(params.amount)}`,
    `Refund Date: ${params.refundDate ? formatShortDate(params.refundDate) : 'Not recorded'}`,
    `Tenant: ${params.tenantName}`,
    params.roomNumber ? `Room: ${params.roomNumber}` : null,
    params.propertyName ? `Property: ${params.propertyName}` : null,
    params.paymentMode ? `Refund Mode: ${params.paymentMode}` : null,
    params.recordedBy ? `Refunded By: ${params.recordedBy}` : null,
    params.note ? `Note: ${params.note}` : null,
  ].filter(Boolean);
  return lines.join('\n');
}

export function buildCollectionReceiptText(params: {
  receiptNumber: string;
  amount: number;
  category?: string;
  paidOn?: string;
  tenantName: string;
  roomNumber?: string;
  propertyName?: string;
  paymentMode?: string;
  referenceNumber?: string;
  collectedBy?: string;
  billingPeriod?: string;
  remainingDueAfter?: number;
  note?: string;
}): string {
  const lines = [
    'BinRo PG — Payment Receipt',
    `Receipt No: ${params.receiptNumber}`,
    `Status: PAID`,
    `Total Received: ${formatRupeesPlain(params.amount)}`,
    params.category ? `Category: ${params.category}` : null,
    params.billingPeriod ? `Billing Period: ${params.billingPeriod}` : null,
    `Paid On: ${params.paidOn ? formatShortDate(params.paidOn) : 'Not recorded'}`,
    `Tenant: ${params.tenantName}`,
    params.roomNumber ? `Room: ${params.roomNumber}` : null,
    params.propertyName ? `Property: ${params.propertyName}` : null,
    params.paymentMode ? `Payment Mode: ${params.paymentMode}` : null,
    params.referenceNumber ? `Transaction ID: ${params.referenceNumber}` : null,
    params.collectedBy ? `Collected By: ${params.collectedBy}` : null,
    typeof params.remainingDueAfter === 'number'
      ? `Remaining Due After Payment: ${formatRupeesPlain(params.remainingDueAfter)}`
      : null,
    params.note ? `Note: ${params.note}` : null,
  ].filter(Boolean);
  return lines.join('\n');
}

export function computeTenantRentbookData(
  tenant: Pick<
    MockTenant,
    'id' | 'propertyId' | 'previousPropertyIds' | 'securityDeposit' | 'securityDepositPaise'
  >,
  allRecords: readonly MockFinancialRecord[]
): TenantRentbookData {
  // Strictly scoped to this tenant (including prior properties if genuinely shifted).
  const allowedPropertyIds = getTenantAllowedPropertyIds(tenant);
  const tenantRecords = allRecords.filter(
    (record) => record.tenantId === tenant.id && allowedPropertyIds.has(record.propertyId)
  );

  const dueRecords = tenantRecords.filter(
    (record) => record.type === 'due' && getRecordAmountPaise(record) > 0
  );
  const collectionRecords = tenantRecords.filter(
    (record) => record.type === 'collection' && getRecordAmountPaise(record) > 0
  );
  const adjustmentRecords = tenantRecords.filter(
    (record) => record.type === 'deposit_adjustment' && getRecordAmountPaise(record) > 0
  );
  const refundRecords = tenantRecords.filter(
    (record) => record.type === 'deposit_refund' && getRecordAmountPaise(record) > 0
  );
  const depositRecords = tenantRecords.filter(
    (record) =>
      (record.category === 'Security Deposit' &&
        (record.type === 'collection' || record.type === 'due')) ||
      record.type === 'deposit_adjustment' ||
      record.type === 'deposit_refund'
  );

  const duesPendingTotal = paiseToRupees(
    dueRecords.reduce((sum, item) => sum + getRecordAmountPaise(item), 0)
  );
  const collectionsTotal = paiseToRupees(
    collectionRecords.reduce((sum, item) => sum + getRecordAmountPaise(item), 0)
  );
  const securityDepositPaidPaise = collectionRecords
    .filter((item) => item.category === 'Security Deposit')
    .reduce((sum, item) => sum + getRecordAmountPaise(item), 0);
  const depositAdjustedPaise = adjustmentRecords.reduce(
    (sum, item) => sum + getRecordAmountPaise(item),
    0
  );
  const refundsPaise = refundRecords.reduce((sum, item) => sum + getRecordAmountPaise(item), 0);
  const securityDepositTotalPaise =
    typeof tenant.securityDepositPaise === 'number' &&
    Number.isSafeInteger(tenant.securityDepositPaise)
      ? Math.max(0, tenant.securityDepositPaise)
      : typeof tenant.securityDeposit === 'number' && tenant.securityDeposit > 0
        ? Math.round(tenant.securityDeposit * 100)
        : 0;
  const securityDepositStillDuePaise = Math.max(
    0,
    securityDepositTotalPaise - securityDepositPaidPaise
  );

  return {
    dueRecords,
    collectionRecords,
    depositRecords,
    adjustmentRecords,
    refundRecords,
    duesPendingTotal,
    collectionsTotal,
    securityDepositPaid: paiseToRupees(securityDepositPaidPaise),
    securityDepositTotal: paiseToRupees(securityDepositTotalPaise),
    securityDepositStillDue: paiseToRupees(securityDepositStillDuePaise),
    depositAdjustedTotal: paiseToRupees(depositAdjustedPaise),
    depositRemainingHeld: paiseToRupees(
      Math.max(0, securityDepositPaidPaise - depositAdjustedPaise - refundsPaise)
    ),
    refundsTotal: paiseToRupees(refundsPaise),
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

/**
 * Formats a raw numeric rupee string with Indian digit grouping for unfocused input display.
 */
export function formatInrNumberForInput(raw: string): string {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return '';
  const parsed = parseRentPerBedToPaise(cleaned);
  if (!parsed.valid) return raw;
  const hasFraction = parsed.paise % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(parsed.rupees);
}

export type EditRentalDetailsFormInput = {
  joiningDate?: string;
  moveOutDate: string;
  lockInPeriod: TenantDuration | null;
  noticePeriod: TenantDuration | null;
  rentAmount: string;
  securityDeposit: string;
  agreementPeriod: TenantDuration | null;
  rentalType: TenantRentalType | '';
};

export type EditRentalDetailsField =
  | 'moveOutDate'
  | 'lockInPeriod'
  | 'noticePeriod'
  | 'rentAmount'
  | 'securityDeposit'
  | 'agreementPeriod'
  | 'rentalType';

export type EditRentalDetailsFormErrors = Partial<Record<EditRentalDetailsField, string>>;

export type EditRentalDetailsValidationResult =
  | { valid: true; patch: UpdateTenantProfileInput }
  | {
      valid: false;
      errors: EditRentalDetailsFormErrors;
      firstInvalidField: EditRentalDetailsField;
    };

const EDIT_RENTAL_FIELD_ORDER: readonly EditRentalDetailsField[] = [
  'moveOutDate',
  'lockInPeriod',
  'noticePeriod',
  'rentAmount',
  'securityDeposit',
  'agreementPeriod',
  'rentalType',
];

function isValidDurationValue(duration: TenantDuration, allowZero: boolean): boolean {
  const min = allowZero ? 0 : 1;
  return (
    Number.isInteger(duration.value) &&
    duration.value >= min &&
    duration.value <= MAX_CUSTOM_DURATION_VALUE &&
    (duration.unit === 'days' || duration.unit === 'months' || duration.unit === 'years')
  );
}

/**
 * Validates only the editable rental fields for the Edit Rental Details screen.
 * Property, Room Number, and Joining Date are intentionally excluded from the returned patch.
 */
export function validateEditRentalDetailsInput(
  input: EditRentalDetailsFormInput
): EditRentalDetailsValidationResult {
  const errors: EditRentalDetailsFormErrors = {};

  const trimmedMoveOut = input.moveOutDate.trim();
  const trimmedJoining = input.joiningDate?.trim() ?? '';
  let resolvedMoveOutDate: string | null = null;

  if (trimmedMoveOut) {
    if (!isValidDateString(trimmedMoveOut)) {
      errors.moveOutDate = 'Select a valid move-out date.';
    } else if (trimmedJoining && isValidDateString(trimmedJoining) && trimmedMoveOut < trimmedJoining) {
      errors.moveOutDate = 'Move-out date cannot be earlier than joining date.';
    } else {
      resolvedMoveOutDate = trimmedMoveOut;
    }
  }

  if (input.lockInPeriod !== null && !isValidDurationValue(input.lockInPeriod, true)) {
    errors.lockInPeriod = `Enter a lock-in period between 0 and ${MAX_CUSTOM_DURATION_VALUE}.`;
  }

  if (input.noticePeriod !== null && !isValidDurationValue(input.noticePeriod, false)) {
    errors.noticePeriod = `Enter a notice period between 1 and ${MAX_CUSTOM_DURATION_VALUE}.`;
  }

  const rentRaw = input.rentAmount.replace(/,/g, '').trim();
  let resolvedRent: number | undefined;
  if (rentRaw) {
    const parsedRent = parseRentPerBedToPaise(rentRaw);
    if (!parsedRent.valid) {
      errors.rentAmount = 'Enter a valid rent amount (up to 2 decimal places).';
    } else if (parsedRent.paise <= 0) {
      errors.rentAmount = 'Rent amount must be greater than ₹0.';
    } else {
      resolvedRent = parsedRent.rupees;
    }
  }

  const depositRaw = input.securityDeposit.replace(/,/g, '').trim();
  let resolvedDeposit: number | undefined;
  if (depositRaw) {
    const parsedDeposit = parseRentPerBedToPaise(depositRaw);
    if (!parsedDeposit.valid) {
      errors.securityDeposit = 'Enter a valid security deposit (up to 2 decimal places).';
    } else {
      resolvedDeposit = parsedDeposit.rupees;
    }
  }

  if (input.agreementPeriod !== null && !isValidDurationValue(input.agreementPeriod, false)) {
    errors.agreementPeriod = `Select an agreement period between 1 and ${MAX_CUSTOM_DURATION_VALUE}.`;
  }

  let resolvedRentalType: TenantRentalType | undefined;
  if (input.rentalType !== '') {
    if (!TENANT_RENTAL_TYPE_OPTIONS.includes(input.rentalType)) {
      errors.rentalType = 'Select a valid rental type.';
    } else {
      resolvedRentalType = input.rentalType;
    }
  }

  const firstInvalidField = EDIT_RENTAL_FIELD_ORDER.find((field) => Boolean(errors[field]));
  if (firstInvalidField) {
    return { valid: false, errors, firstInvalidField };
  }

  const patch: UpdateTenantProfileInput = {
    moveOutDate: resolvedMoveOutDate,
    lockInPeriod: input.lockInPeriod ?? undefined,
    noticePeriod: input.noticePeriod ?? undefined,
    agreementPeriod: input.agreementPeriod,
    rentalType: resolvedRentalType,
  };

  if (resolvedRent !== undefined) {
    patch.rentAmount = resolvedRent;
  }
  if (resolvedDeposit !== undefined) {
    patch.securityDeposit = resolvedDeposit;
  }

  return { valid: true, patch };
}


