import { resolveBillingDayForMonth } from '@/lib/tenant-form';
import type {
  MockFinancialRecord,
  MockTenant,
  RentBillingCycleType,
} from '@/types/home';
import type { MovedOutTenantRecord } from '@/types/tenants';
import {
  determineDuePeriod,
  getTodayDateString,
  isValidDateString,
} from '@/utils/finance';

const MAX_RECURRING_MONTHS_AHEAD_GUARD = 36;
const MONTH_NAMES = [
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

export function paiseToRupeesExact(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function rupeesToPaiseExact(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

export function getFinancialRecordAmountPaise(
  record: Pick<MockFinancialRecord, 'amount' | 'amountPaise'>
): number {
  if (
    typeof record.amountPaise === 'number' &&
    Number.isFinite(record.amountPaise) &&
    Number.isSafeInteger(record.amountPaise)
  ) {
    return Math.max(0, record.amountPaise);
  }
  return Math.max(0, rupeesToPaiseExact(record.amount));
}

export function getFinancialRecordOriginalAmountPaise(
  record: Pick<
    MockFinancialRecord,
    'amount' | 'amountPaise' | 'originalAmount' | 'originalAmountPaise'
  >
): number {
  if (
    typeof record.originalAmountPaise === 'number' &&
    Number.isFinite(record.originalAmountPaise) &&
    Number.isSafeInteger(record.originalAmountPaise)
  ) {
    return Math.max(0, record.originalAmountPaise);
  }
  if (typeof record.originalAmount === 'number' && record.originalAmount > 0) {
    return Math.max(0, rupeesToPaiseExact(record.originalAmount));
  }
  return getFinancialRecordAmountPaise(record);
}

export function getTenantRentPaise(
  tenant: Pick<MockTenant, 'rentAmount' | 'rentAmountPaise'>
): number {
  if (
    typeof tenant.rentAmountPaise === 'number' &&
    Number.isFinite(tenant.rentAmountPaise) &&
    Number.isSafeInteger(tenant.rentAmountPaise)
  ) {
    return Math.max(0, tenant.rentAmountPaise);
  }
  if (typeof tenant.rentAmount === 'number' && tenant.rentAmount > 0) {
    return Math.max(0, rupeesToPaiseExact(tenant.rentAmount));
  }
  return 0;
}

export function getTenantSecurityDepositPaise(
  tenant: Pick<MockTenant, 'securityDeposit' | 'securityDepositPaise'>
): number {
  if (
    typeof tenant.securityDepositPaise === 'number' &&
    Number.isFinite(tenant.securityDepositPaise) &&
    Number.isSafeInteger(tenant.securityDepositPaise)
  ) {
    return Math.max(0, tenant.securityDepositPaise);
  }
  if (typeof tenant.securityDeposit === 'number' && tenant.securityDeposit > 0) {
    return Math.max(0, rupeesToPaiseExact(tenant.securityDeposit));
  }
  return 0;
}

export function getSecurityDepositDueId(tenantId: string): string {
  return `auto-deposit-${tenantId}`;
}

export function getRentDueId(tenantId: string, dueDateISO: string): string {
  return `auto-rent-${tenantId}-${dueDateISO}`;
}

function getAllowedPropertyIds(
  tenant: Pick<MockTenant, 'propertyId' | 'previousPropertyIds'>
): Set<string> {
  const ids = new Set<string>();
  if (tenant.propertyId) {
    ids.add(tenant.propertyId);
  }
  if (Array.isArray(tenant.previousPropertyIds)) {
    for (const prevId of tenant.previousPropertyIds) {
      if (prevId) ids.add(prevId);
    }
  }
  return ids;
}

function parseISODate(dateISO: string): { year: number; monthIndex: number; day: number } | null {
  if (!isValidDateString(dateISO)) return null;
  const [y, m, d] = dateISO.split('-').map(Number);
  return { year: y, monthIndex: m - 1, day: d };
}

function formatISODate(year: number, monthIndex: number, day: number): string {
  const month = String(monthIndex + 1).padStart(2, '0');
  const paddedDay = String(day).padStart(2, '0');
  return `${year}-${month}-${paddedDay}`;
}

function getYearMonthKey(dateISO: string): string | null {
  if (!isValidDateString(dateISO)) return null;
  return dateISO.slice(0, 7);
}

function formatMonthYearLabel(year: number, monthIndex: number): string {
  return `${MONTH_NAMES[monthIndex]} ${year}`;
}

function hasValidBillingCycle(
  tenant: Pick<MockTenant, 'rentBillingCycleType' | 'rentBillingCycleDay'>
): tenant is { rentBillingCycleType: RentBillingCycleType; rentBillingCycleDay?: number | null } {
  if (tenant.rentBillingCycleType === 'month_end') {
    return true;
  }
  if (tenant.rentBillingCycleType === 'day_of_month') {
    const day = tenant.rentBillingCycleDay;
    return typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 31;
  }
  return false;
}

/**
 * Returns the first scheduled recurring rent due date strictly AFTER `afterDateISO`.
 * Preserves the joining-date rule: the initial rent due is always on `joiningDate`,
 * and subsequent recurring periods follow the configured billing cycle.
 */
export function getNextBillingDueDate(
  afterDateISO: string,
  cycleType: RentBillingCycleType,
  cycleDay: number | null | undefined
): string | null {
  const parts = parseISODate(afterDateISO);
  if (!parts) return null;

  const sameMonthDay = resolveBillingDayForMonth(
    parts.year,
    parts.monthIndex,
    cycleType,
    cycleDay ?? null
  );
  const sameMonthCandidate = formatISODate(parts.year, parts.monthIndex, sameMonthDay);
  if (sameMonthCandidate > afterDateISO) {
    return sameMonthCandidate;
  }

  return getNextMonthBillingDueDate(parts.year, parts.monthIndex, cycleType, cycleDay);
}

function getNextMonthBillingDueDate(
  year: number,
  monthIndex: number,
  cycleType: RentBillingCycleType,
  cycleDay: number | null | undefined
): string {
  const nextMonthDate = new Date(year, monthIndex + 1, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextMonthIndex = nextMonthDate.getMonth();
  const day = resolveBillingDayForMonth(nextYear, nextMonthIndex, cycleType, cycleDay ?? null);
  return formatISODate(nextYear, nextMonthIndex, day);
}

/**
 * Checks whether a Rent due or collection record already covers the target month or date.
 */
function recordCoversRentDateOrMonth(
  record: MockFinancialRecord,
  targetDateISO: string,
  targetYearMonth: string
): boolean {
  if (record.category !== 'Rent') return false;
  if (record.type !== 'due' && record.type !== 'collection') return false;

  if (record.dueFrom === targetDateISO || record.dueTo === targetDateISO) {
    return true;
  }
  if (
    record.dueFrom &&
    record.dueTo &&
    isValidDateString(record.dueFrom) &&
    isValidDateString(record.dueTo) &&
    record.dueFrom <= targetDateISO &&
    record.dueTo >= targetDateISO
  ) {
    return true;
  }
  const fromMonth = record.dueFrom ? getYearMonthKey(record.dueFrom) : null;
  const toMonth = record.dueTo ? getYearMonthKey(record.dueTo) : null;
  if (fromMonth === targetYearMonth || toMonth === targetYearMonth) {
    return true;
  }
  if (!record.dueFrom && !record.dueTo && record.recordedAt) {
    return getYearMonthKey(record.recordedAt) === targetYearMonth;
  }
  return false;
}

/**
 * Creates a pending Security Deposit due record for a tenant without recording any payment.
 * Returns null if the agreed security deposit is zero or invalid.
 */
export function createSecurityDepositDueRecord(params: {
  tenant: Pick<
    MockTenant,
    'id' | 'propertyId' | 'joiningDate' | 'securityDeposit' | 'securityDepositPaise'
  >;
  amountPaise?: number;
  originalAmountPaise?: number;
  paymentStatus?: 'due' | 'partial';
  dueDate?: string;
  createdAt?: string;
}): MockFinancialRecord | null {
  const configuredPaise = getTenantSecurityDepositPaise(params.tenant);
  const amountPaise =
    params.amountPaise !== undefined ? Math.max(0, Math.round(params.amountPaise)) : configuredPaise;
  if (amountPaise <= 0) {
    return null;
  }
  const originalPaise = Math.max(
    amountPaise,
    params.originalAmountPaise !== undefined
      ? Math.round(params.originalAmountPaise)
      : configuredPaise || amountPaise
  );
  const dueDate =
    params.dueDate && isValidDateString(params.dueDate)
      ? params.dueDate
      : params.tenant.joiningDate && isValidDateString(params.tenant.joiningDate)
        ? params.tenant.joiningDate
        : getTodayDateString();
  const status = params.paymentStatus ?? (amountPaise < originalPaise ? 'partial' : 'due');

  return {
    id: getSecurityDepositDueId(params.tenant.id),
    propertyId: params.tenant.propertyId,
    tenantId: params.tenant.id,
    type: 'due',
    period: determineDuePeriod(dueDate),
    amount: paiseToRupeesExact(amountPaise),
    amountPaise,
    originalAmount: paiseToRupeesExact(originalPaise),
    originalAmountPaise: originalPaise,
    category: 'Security Deposit',
    dueFrom: dueDate,
    dueTo: dueDate,
    paymentStatus: status,
    createdAt: params.createdAt ?? new Date().toISOString(),
    description: 'Security Deposit',
  };
}

/**
 * Creates a pending initial Rent due record dated on the tenant's joining date.
 * Never creates a collection or marks the due as paid.
 */
export function createInitialRentDueRecord(params: {
  tenant: Pick<
    MockTenant,
    'id' | 'propertyId' | 'joiningDate' | 'rentAmount' | 'rentAmountPaise'
  >;
  createdAt?: string;
}): MockFinancialRecord | null {
  const rentPaise = getTenantRentPaise(params.tenant);
  if (rentPaise <= 0) {
    return null;
  }
  const joiningDate = params.tenant.joiningDate;
  if (!joiningDate || !isValidDateString(joiningDate)) {
    return null;
  }

  return {
    id: getRentDueId(params.tenant.id, joiningDate),
    propertyId: params.tenant.propertyId,
    tenantId: params.tenant.id,
    type: 'due',
    period: determineDuePeriod(joiningDate),
    amount: paiseToRupeesExact(rentPaise),
    amountPaise: rentPaise,
    originalAmount: paiseToRupeesExact(rentPaise),
    originalAmountPaise: rentPaise,
    category: 'Rent',
    dueFrom: joiningDate,
    dueTo: joiningDate,
    paymentStatus: 'due',
    createdAt: params.createdAt ?? new Date().toISOString(),
    description: 'Initial Rent',
  };
}

/**
 * Builds the initial financial due records created atomically during `addTenant`.
 * Strictly separates Rent and Security Deposit into distinct `type: 'due'` records
 * and NEVER creates any `collection` record.
 */
export function createInitialObligationsForNewTenant(
  tenant: Pick<
    MockTenant,
    | 'id'
    | 'propertyId'
    | 'joiningDate'
    | 'rentAmount'
    | 'rentAmountPaise'
    | 'securityDeposit'
    | 'securityDepositPaise'
  >,
  createdAt?: string
): MockFinancialRecord[] {
  const obligations: MockFinancialRecord[] = [];
  const rentDue = createInitialRentDueRecord({ tenant, createdAt });
  if (rentDue) {
    obligations.push(rentDue);
  }
  const depositDue = createSecurityDepositDueRecord({ tenant, createdAt });
  if (depositDue) {
    obligations.push(depositDue);
  }
  return obligations;
}

/**
 * Generates any missing, non-future recurring Rent dues according to the tenant's
 * configured billing cycle (never duplicating a period and never generating future periods).
 *
 * When `currentCycleOnly` is true, only the latest billing cycle due on or before `todayISO`
 * is considered (used during safe backfill so existing tenants aren't flooded with
 * historical monthly dues).
 */
export function generateRecurringRentDuesForTenant(params: {
  tenant: MockTenant;
  existingRecords: readonly MockFinancialRecord[];
  todayISO?: string;
  currentCycleOnly?: boolean;
  createdAt?: string;
}): MockFinancialRecord[] {
  const { tenant, existingRecords } = params;
  const todayISO = params.todayISO ?? getTodayDateString();
  if (!isValidDateString(todayISO)) return [];

  // Only monthly (or unspecified legacy) tenants generate monthly recurring rent dues.
  if (tenant.rentalType && tenant.rentalType !== 'Monthly') {
    return [];
  }

  const rentPaise = getTenantRentPaise(tenant);
  if (rentPaise <= 0) return [];

  const joiningDate = tenant.joiningDate;
  if (!joiningDate || !isValidDateString(joiningDate) || joiningDate > todayISO) {
    return [];
  }

  if (!hasValidBillingCycle(tenant)) return [];

  const allowedPropertyIds = getAllowedPropertyIds(tenant);
  const tenantRentRecords = existingRecords.filter(
    (record) =>
      record.tenantId === tenant.id &&
      allowedPropertyIds.has(record.propertyId) &&
      record.category === 'Rent' &&
      (record.type === 'due' || record.type === 'collection')
  );
  const existingIds = new Set(existingRecords.map((record) => record.id));

  let candidateDate = getNextBillingDueDate(
    joiningDate,
    tenant.rentBillingCycleType,
    tenant.rentBillingCycleDay
  );
  if (!candidateDate || candidateDate > todayISO) {
    return [];
  }

  const dueDates: string[] = [];
  let steps = 0;
  while (candidateDate <= todayISO && steps < MAX_RECURRING_MONTHS_AHEAD_GUARD) {
    dueDates.push(candidateDate);
    const parts = parseISODate(candidateDate);
    if (!parts) break;
    candidateDate = getNextMonthBillingDueDate(
      parts.year,
      parts.monthIndex,
      tenant.rentBillingCycleType,
      tenant.rentBillingCycleDay
    );
    steps += 1;
  }

  const datesToCheck = params.currentCycleOnly
    ? dueDates.slice(-1)
    : dueDates;

  const created: MockFinancialRecord[] = [];
  const createdAt = params.createdAt ?? new Date().toISOString();

  for (const dueDateISO of datesToCheck) {
    const dueId = getRentDueId(tenant.id, dueDateISO);
    const yearMonth = getYearMonthKey(dueDateISO);
    if (!yearMonth) continue;
    if (existingIds.has(dueId)) continue;

    const alreadyCovered = tenantRentRecords.some((record) =>
      recordCoversRentDateOrMonth(record, dueDateISO, yearMonth)
    );
    if (alreadyCovered) continue;

    const parts = parseISODate(dueDateISO);
    const description = parts
      ? `Rent - ${formatMonthYearLabel(parts.year, parts.monthIndex)}`
      : 'Rent';

    const newDue: MockFinancialRecord = {
      id: dueId,
      propertyId: tenant.propertyId,
      tenantId: tenant.id,
      type: 'due',
      period: determineDuePeriod(dueDateISO),
      amount: paiseToRupeesExact(rentPaise),
      amountPaise: rentPaise,
      originalAmount: paiseToRupeesExact(rentPaise),
      originalAmountPaise: rentPaise,
      category: 'Rent',
      dueFrom: dueDateISO,
      dueTo: dueDateISO,
      paymentStatus: 'due',
      createdAt,
      description,
    };

    created.push(newDue);
    existingIds.add(dueId);
    tenantRentRecords.push(newDue);
  }

  return created;
}

/**
 * Computes a missing Security Deposit due record for an existing tenant if and only if:
 * 1. The tenant has an agreed deposit > 0.
 * 2. Total received deposit collections are still less than the agreed deposit.
 * 3. No outstanding Security Deposit due record (and no prior auto-deposit record) exists.
 * Never mutates or deletes historical records.
 */
export function buildMissingSecurityDepositDueForTenant(params: {
  tenant: MockTenant;
  existingRecords: readonly MockFinancialRecord[];
  createdAt?: string;
}): MockFinancialRecord | null {
  const { tenant, existingRecords } = params;
  const configuredPaise = getTenantSecurityDepositPaise(tenant);
  if (configuredPaise <= 0) {
    return null;
  }

  const autoId = getSecurityDepositDueId(tenant.id);
  if (existingRecords.some((record) => record.id === autoId)) {
    return null;
  }

  const allowedPropertyIds = getAllowedPropertyIds(tenant);
  const tenantRecords = existingRecords.filter(
    (record) => record.tenantId === tenant.id && allowedPropertyIds.has(record.propertyId)
  );

  let receivedDepositPaise = 0;
  let hasOutstandingDepositDue = false;

  for (const record of tenantRecords) {
    if (record.category !== 'Security Deposit') continue;
    const amountPaise = getFinancialRecordAmountPaise(record);
    if (record.type === 'collection' && amountPaise > 0) {
      receivedDepositPaise += amountPaise;
    } else if (record.type === 'due' && amountPaise > 0) {
      hasOutstandingDepositDue = true;
    }
  }

  const remainingDepositPaise = Math.max(0, configuredPaise - receivedDepositPaise);
  if (remainingDepositPaise <= 0) {
    return null;
  }
  if (hasOutstandingDepositDue) {
    return null;
  }

  return createSecurityDepositDueRecord({
    tenant,
    amountPaise: remainingDepositPaise,
    originalAmountPaise: configuredPaise,
    paymentStatus: receivedDepositPaise > 0 ? 'partial' : 'due',
    createdAt: params.createdAt,
  });
}

/**
 * Computes a missing initial Rent due record for an existing tenant if and only if:
 * 1. The tenant has an agreed rent > 0 and a valid joiningDate.
 * 2. No initial rent due (nor any prior Rent due/collection) already exists for the tenant.
 *
 * Checking all existing Rent records avoids inventing unexpected back-dated dues for
 * tenants whose rent was already tracked manually starting in a later period.
 */
export function buildMissingInitialRentDueForTenant(params: {
  tenant: MockTenant;
  existingRecords: readonly MockFinancialRecord[];
  createdAt?: string;
}): MockFinancialRecord | null {
  const { tenant, existingRecords } = params;
  const rentPaise = getTenantRentPaise(tenant);
  if (rentPaise <= 0) {
    return null;
  }
  const joiningDate = tenant.joiningDate;
  if (!joiningDate || !isValidDateString(joiningDate)) {
    return null;
  }

  const autoId = getRentDueId(tenant.id, joiningDate);
  if (existingRecords.some((record) => record.id === autoId)) {
    return null;
  }

  const allowedPropertyIds = getAllowedPropertyIds(tenant);
  const joiningYearMonth = getYearMonthKey(joiningDate);
  const hasExistingRentHistory = existingRecords.some((record) => {
    if (record.tenantId !== tenant.id || !allowedPropertyIds.has(record.propertyId)) {
      return false;
    }
    if (record.category !== 'Rent') return false;
    if (record.type !== 'due' && record.type !== 'collection') return false;
    if (joiningYearMonth && recordCoversRentDateOrMonth(record, joiningDate, joiningYearMonth)) {
      return true;
    }
    // Preserve manually tracked rent history without creating back-dated duplicate obligations.
    return true;
  });

  if (hasExistingRentHistory) {
    return null;
  }

  return createInitialRentDueRecord({ tenant, createdAt: params.createdAt });
}

export type WorkspaceFinancialBackfillResult = {
  financialRecords: readonly MockFinancialRecord[];
  addedRecords: MockFinancialRecord[];
  changed: boolean;
};

/**
 * Idempotent workspace financial reconciliation & backfill.
 * - Never deletes, modifies, or marks existing records as paid.
 * - Never creates collection records.
 * - Skips moved-out tenants.
 * - Safe to run repeatedly on startup, foreground, or tests with zero duplicates.
 */
export function backfillAndReconcileWorkspaceDues(params: {
  tenants: readonly MockTenant[];
  movedOutTenants?: readonly MovedOutTenantRecord[];
  financialRecords: readonly MockFinancialRecord[];
  todayISO?: string;
  includeRecurringCurrentCycle?: boolean;
  includeAllRecurringDuePeriods?: boolean;
  createdAt?: string;
}): WorkspaceFinancialBackfillResult {
  const todayISO = params.todayISO ?? getTodayDateString();
  const movedOutIds = new Set((params.movedOutTenants ?? []).map((item) => item.id));
  const createdAt = params.createdAt ?? new Date().toISOString();

  const addedRecords: MockFinancialRecord[] = [];
  const workingRecords: MockFinancialRecord[] = [...params.financialRecords];

  for (const tenant of params.tenants) {
    if (movedOutIds.has(tenant.id)) continue;

    // 1. Security deposit obligation backfill (remaining unpaid amount only).
    const missingDepositDue = buildMissingSecurityDepositDueForTenant({
      tenant,
      existingRecords: workingRecords,
      createdAt,
    });
    if (missingDepositDue) {
      addedRecords.push(missingDepositDue);
      workingRecords.unshift(missingDepositDue);
    }

    // 2. Initial rent obligation backfill (dated to joining date).
    const missingInitialRentDue = buildMissingInitialRentDueForTenant({
      tenant,
      existingRecords: workingRecords,
      createdAt,
    });
    if (missingInitialRentDue) {
      addedRecords.push(missingInitialRentDue);
      workingRecords.unshift(missingInitialRentDue);
    }

    // 3. Optional recurring rent generation (non-future billing cycles only).
    if (params.includeAllRecurringDuePeriods || params.includeRecurringCurrentCycle) {
      const recurringDues = generateRecurringRentDuesForTenant({
        tenant,
        existingRecords: workingRecords,
        todayISO,
        currentCycleOnly: !params.includeAllRecurringDuePeriods,
        createdAt,
      });
      for (const due of recurringDues) {
        addedRecords.push(due);
        workingRecords.unshift(due);
      }
    }
  }

  if (addedRecords.length === 0) {
    return {
      financialRecords: params.financialRecords,
      addedRecords: [],
      changed: false,
    };
  }

  return {
    financialRecords: [...addedRecords, ...params.financialRecords],
    addedRecords,
    changed: true,
  };
}
