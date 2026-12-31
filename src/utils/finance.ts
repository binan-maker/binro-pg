import { staffMatchesPropertyScope } from '@/lib/staff';
import {
  ALL_PROPERTIES_ID,
  type FinanceFilter,
  type FinanceMetrics,
  type FinanceSection,
  type FinancialPeriod,
  type HomeDataset,
  type MockFinancialRecord,
  type MockTenant,
  type PendingDueTenantItem,
  type QuickSummaryData,
  type QuickViewData,
  type QuickViewUnpaidTenant,
} from '@/types/home';

/**
 * Builds a deduplicated tenant lookup map across moved-out and active tenants.
 * Active tenants take precedence if an ID is ever present in both lists.
 */
export function buildFinanceTenantMap(dataset: HomeDataset): Map<string, MockTenant> {
  const map = new Map<string, MockTenant>();
  for (const movedOut of dataset.movedOutTenants ?? []) {
    map.set(movedOut.id, movedOut);
  }
  for (const active of dataset.tenants) {
    map.set(active.id, active);
  }
  return map;
}

/**
 * Strictly scopes Finance Overview cards/records to a single selected category
 * ('due', 'collection', or 'expenses'), or returns all items when filter is 'all'.
 */
export function filterFinanceCardsByCategory<T extends { section: FinanceSection }>(
  items: readonly T[],
  filter: FinanceFilter
): T[] {
  if (filter === 'all') {
    return [...items];
  }
  return items.filter((item) => item.section === filter);
}

export function formatINR(amount: number): string {
  const safeAmount = Number.isFinite(amount) ? Math.round(amount) : 0;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(safeAmount);
  } catch {
    return `₹${safeAmount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  }
}

export function filterByProperty<T extends { propertyId: string }>(
  items: readonly T[],
  selectedPropertyId: string
): T[] {
  if (selectedPropertyId === ALL_PROPERTIES_ID) {
    return [...items];
  }
  return items.filter((item) => item.propertyId === selectedPropertyId);
}

function getRecordPaise(record: Pick<MockFinancialRecord, 'amount' | 'amountPaise'>): number {
  if (
    typeof record.amountPaise === 'number' &&
    Number.isFinite(record.amountPaise) &&
    Number.isSafeInteger(record.amountPaise)
  ) {
    return Math.max(0, record.amountPaise);
  }
  return Math.max(0, Math.round(record.amount * 100));
}

function toRupeesFromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

/**
 * Computes all 10 Finance Overview metrics from the given records without double-counting.
 * Uses integer paise internally to preserve exact precision.
 * Note: 'today' records are counted inside both today's metric and this month's / total metrics.
 */
export function computeFinanceMetrics(
  records: readonly MockFinancialRecord[],
  selectedPropertyId: string
): FinanceMetrics {
  const scoped = filterByProperty(records, selectedPropertyId);

  let thisMonthDuePaise = 0;
  let previousMonthDuePaise = 0;
  let totalDuePaise = 0;

  let todayCollectionPaise = 0;
  let thisMonthCollectionPaise = 0;
  let previousMonthCollectionPaise = 0;
  let totalCollectionPaise = 0;

  let thisMonthExpensesPaise = 0;
  let previousMonthExpensesPaise = 0;
  let totalExpensesPaise = 0;

  for (const record of scoped) {
    const amountPaise = getRecordPaise(record);
    if (record.type === 'due') {
      totalDuePaise += amountPaise;
      if (record.period === 'today' || record.period === 'this_month') {
        thisMonthDuePaise += amountPaise;
      } else if (record.period === 'previous_month') {
        previousMonthDuePaise += amountPaise;
      }
    } else if (record.type === 'collection') {
      totalCollectionPaise += amountPaise;
      if (record.period === 'today') {
        todayCollectionPaise += amountPaise;
        thisMonthCollectionPaise += amountPaise;
      } else if (record.period === 'this_month') {
        thisMonthCollectionPaise += amountPaise;
      } else if (record.period === 'previous_month') {
        previousMonthCollectionPaise += amountPaise;
      }
    } else if (record.type === 'expense') {
      totalExpensesPaise += amountPaise;
      if (record.period === 'today' || record.period === 'this_month') {
        thisMonthExpensesPaise += amountPaise;
      } else if (record.period === 'previous_month') {
        previousMonthExpensesPaise += amountPaise;
      }
    }
  }

  return {
    thisMonthDue: toRupeesFromPaise(thisMonthDuePaise),
    previousMonthDue: toRupeesFromPaise(previousMonthDuePaise),
    totalDue: toRupeesFromPaise(totalDuePaise),
    todayCollection: toRupeesFromPaise(todayCollectionPaise),
    thisMonthCollection: toRupeesFromPaise(thisMonthCollectionPaise),
    previousMonthCollection: toRupeesFromPaise(previousMonthCollectionPaise),
    totalCollection: toRupeesFromPaise(totalCollectionPaise),
    thisMonthExpenses: toRupeesFromPaise(thisMonthExpensesPaise),
    previousMonthExpenses: toRupeesFromPaise(previousMonthExpensesPaise),
    totalExpenses: toRupeesFromPaise(totalExpensesPaise),
  };
}

export function computeQuickSummary(
  dataset: HomeDataset,
  selectedPropertyId: string
): QuickSummaryData {
  const tenants = filterByProperty(dataset.tenants, selectedPropertyId);
  const rooms = filterByProperty(dataset.rooms, selectedPropertyId);
  const availablePropertyIds = dataset.properties.map((p) => p.id);
  const staff = dataset.staff.filter((member) =>
    staffMatchesPropertyScope(member, selectedPropertyId, availablePropertyIds)
  );
  const duesRecords = filterByProperty(dataset.financialRecords, selectedPropertyId).filter(
    (record) => record.type === 'due' && getRecordPaise(record) > 0
  );

  const bedsCount = rooms.reduce((sum, room) => sum + room.totalBeds, 0);
  const duesAmountPaise = duesRecords.reduce((sum, record) => sum + getRecordPaise(record), 0);

  return {
    tenantsCount: tenants.length,
    bedsCount,
    staffCount: staff.length,
    duesCount: duesRecords.length,
    duesAmount: toRupeesFromPaise(duesAmountPaise),
  };
}

/**
 * Computes real Paid, Unpaid, and On-time tenant counts for the selected property
 * and current billing period ('today' / 'this_month').
 * On-time counts only paid tenants whose dated current-period payment records
 * were received on or before their due dates (recordedAt <= dueTo).
 */
export function computeQuickViewSummary(
  dataset: HomeDataset,
  selectedPropertyId: string
): QuickViewData {
  const tenants = filterByProperty(dataset.tenants, selectedPropertyId);
  const scopedRecords = filterByProperty(dataset.financialRecords, selectedPropertyId);

  const tenantMap = new Map(tenants.map((t) => [t.id, t]));
  const allActiveTenantMap = new Map(dataset.tenants.map((t) => [t.id, t]));
  const propertyMap = new Map(dataset.properties.map((p) => [p.id, p]));
  const dueById = new Map<string, MockFinancialRecord>();

  for (const record of scopedRecords) {
    if (record.type === 'due') {
      dueById.set(record.id, record);
    }
  }

  const isCurrentPeriod = (record: MockFinancialRecord) =>
    record.period === 'today' || record.period === 'this_month';

  const unpaidMap = new Map<string, QuickViewUnpaidTenant>();
  const settledDueTenantIds = new Set<string>();
  const collectedTenantIds = new Set<string>();
  const collectionsByTenant = new Map<string, MockFinancialRecord[]>();

  for (const record of scopedRecords) {
    if (!isCurrentPeriod(record) || !record.tenantId) continue;
    const directTenant = tenantMap.get(record.tenantId);
    const candidateTenant = directTenant ?? allActiveTenantMap.get(record.tenantId);
    const tenant =
      directTenant ??
      (candidateTenant &&
      candidateTenant.previousPropertyIds?.includes(record.propertyId)
        ? candidateTenant
        : undefined);
    if (!tenant) continue;

    if (record.type === 'due') {
      const amountPaise = getRecordPaise(record);
      if (amountPaise > 0 && record.paymentStatus !== 'paid') {
        const propertyName = propertyMap.get(record.propertyId)?.name ?? 'Property';
        const existing = unpaidMap.get(tenant.id);
        if (existing) {
          existing.totalAmount = toRupeesFromPaise(
            Math.round(existing.totalAmount * 100) + amountPaise
          );
          if (record.category && !existing.categories.includes(record.category)) {
            existing.categories.push(record.category);
          }
          if (
            record.dueTo &&
            (!existing.earliestDueTo || record.dueTo < existing.earliestDueTo)
          ) {
            existing.earliestDueTo = record.dueTo;
          }
        } else {
          unpaidMap.set(tenant.id, {
            tenantId: tenant.id,
            tenantName: tenant.name,
            roomNumber: tenant.roomNumber,
            bedLabel: tenant.bedLabel,
            phone: tenant.phone || tenant.phoneNumber || undefined,
            propertyId: record.propertyId,
            propertyName,
            totalAmount: toRupeesFromPaise(amountPaise),
            categories: record.category ? [record.category] : [],
            earliestDueTo: record.dueTo,
          });
        }
      } else if (record.paymentStatus === 'paid' || amountPaise <= 0) {
        settledDueTenantIds.add(tenant.id);
      }
    } else if (record.type === 'collection' && getRecordPaise(record) > 0) {
      collectedTenantIds.add(tenant.id);
      const list = collectionsByTenant.get(tenant.id) ?? [];
      list.push(record);
      collectionsByTenant.set(tenant.id, list);
    }
  }

  let paidCount = 0;
  let onTimeCount = 0;

  for (const tenantId of tenantMap.keys()) {
    if (unpaidMap.has(tenantId)) continue;
    if (!collectedTenantIds.has(tenantId) && !settledDueTenantIds.has(tenantId)) continue;

    paidCount += 1;

    const tenantCollections = collectionsByTenant.get(tenantId) ?? [];
    const datedLogs: { recordedAt: string; dueTo: string }[] = [];

    for (const payment of tenantCollections) {
      const dueDate =
        payment.dueTo && isValidDateString(payment.dueTo)
          ? payment.dueTo
          : payment.relatedDueId
            ? dueById.get(payment.relatedDueId)?.dueTo
            : undefined;

      if (
        payment.recordedAt &&
        dueDate &&
        isValidDateString(payment.recordedAt) &&
        isValidDateString(dueDate)
      ) {
        datedLogs.push({ recordedAt: payment.recordedAt, dueTo: dueDate });
      }
    }

    if (datedLogs.length > 0 && datedLogs.every((log) => log.recordedAt <= log.dueTo)) {
      onTimeCount += 1;
    }
  }

  const unpaidTenants = Array.from(unpaidMap.values()).sort(
    (a, b) => b.totalAmount - a.totalAmount
  );

  return {
    paidCount,
    unpaidCount: unpaidTenants.length,
    onTimeCount,
    unpaidTenants,
  };
}

export function buildPendingDueTenants(
  dataset: HomeDataset,
  selectedPropertyId: string,
  todayOverride?: string
): PendingDueTenantItem[] {
  const today = todayOverride && isValidDateString(todayOverride) ? todayOverride : getTodayDateString();
  const scopedDues = filterByProperty(dataset.financialRecords, selectedPropertyId).filter(
    (record) => record.type === 'due' && getRecordPaise(record) > 0 && record.tenantId
  );

  const tenantMap = new Map(dataset.tenants.map((t) => [t.id, t]));
  const propertyMap = new Map(dataset.properties.map((p) => [p.id, p]));
  const grouped = new Map<string, PendingDueTenantItem>();

  for (const record of scopedDues) {
    const tenantId = record.tenantId;
    if (!tenantId) continue;

    const tenant = tenantMap.get(tenantId);
    if (!tenant) continue;

    const amountPaise = getRecordPaise(record);
    const propertyName = propertyMap.get(record.propertyId)?.name ?? 'Property';
    const rawTenantPhone = tenant.phone || tenant.phoneNumber || undefined;
    const rawTenantWhatsApp = (tenant as { whatsappNumber?: string }).whatsappNumber || undefined;
    const dueDaysOverdue =
      record.dueTo && isValidDateString(record.dueTo) && record.dueTo < today
        ? computeDaysBetweenISO(record.dueTo, today)
        : 0;
    const existing = grouped.get(tenantId);

    if (existing) {
      existing.totalAmount = toRupeesFromPaise(
        Math.round(existing.totalAmount * 100) + amountPaise
      );
      existing.dueCount += 1;
      if (record.category && !existing.categories.includes(record.category)) {
        existing.categories.push(record.category);
      }
      if (record.description && !existing.descriptions.includes(record.description)) {
        existing.descriptions.push(record.description);
      }
      if (record.dueTo && (!existing.latestDueTo || record.dueTo > existing.latestDueTo)) {
        existing.latestDueTo = record.dueTo;
      }
      if (
        record.dueTo &&
        (!existing.earliestDueTo || record.dueTo < existing.earliestDueTo)
      ) {
        existing.earliestDueTo = record.dueTo;
        existing.primaryDueId = record.id;
      } else if (!existing.primaryDueId) {
        existing.primaryDueId = record.id;
      }
      if (dueDaysOverdue > (existing.maxDaysOverdue ?? 0)) {
        existing.maxDaysOverdue = dueDaysOverdue;
      }
    } else {
      grouped.set(tenantId, {
        tenantId: tenant.id,
        tenantName: tenant.name,
        roomNumber: tenant.roomNumber,
        bedLabel: tenant.bedLabel,
        propertyId: record.propertyId,
        propertyName,
        totalAmount: toRupeesFromPaise(amountPaise),
        dueCount: 1,
        categories: record.category ? [record.category] : [],
        descriptions: record.description ? [record.description] : [],
        latestDueTo: record.dueTo,
        earliestDueTo: record.dueTo,
        primaryDueId: record.id,
        avatarUri: tenant.avatarUri,
        phone: rawTenantPhone,
        whatsappNumber: rawTenantWhatsApp,
        maxDaysOverdue: dueDaysOverdue,
      });
    }
  }

  return Array.from(grouped.values()).sort((a, b) => b.totalAmount - a.totalAmount);
}

export function filterPendingDueTenants(
  items: readonly PendingDueTenantItem[],
  query: string
): PendingDueTenantItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [...items];
  }

  return items.filter((item) => {
    const haystack = [
      item.tenantName,
      `room ${item.roomNumber}`,
      item.bedLabel,
      item.propertyName,
      ...item.categories,
      ...item.descriptions,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const parsed = new Date(year, month - 1, day);
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  );
}

export function determineDuePeriod(dueFrom: string): FinancialPeriod {
  if (!isValidDateString(dueFrom)) {
    return 'this_month';
  }
  const [y, m] = dueFrom.split('-').map(Number);
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  if (y === currentYear && m === currentMonth) {
    return 'this_month';
  }
  const prevDate = new Date(currentYear, currentMonth - 2, 1);
  if (y === prevDate.getFullYear() && m === prevDate.getMonth() + 1) {
    return 'previous_month';
  }
  return 'earlier';
}

export function formatShortDate(dateString?: string): string {
  if (!dateString || !isValidDateString(dateString)) {
    return dateString ?? '';
  }
  const [y, m, d] = dateString.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]} ${y}`;
}

export function computeDaysBetweenISO(earlier: string, later: string): number {
  if (!isValidDateString(earlier) || !isValidDateString(later)) return 0;
  const [y1, m1, d1] = earlier.split('-').map(Number);
  const [y2, m2, d2] = later.split('-').map(Number);
  const ms1 = Date.UTC(y1, m1 - 1, d1);
  const ms2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(0, Math.floor((ms2 - ms1) / 86_400_000));
}

export type RefundMetrics = {
  totalRefunds: number;
  todayRefunds: number;
  thisMonthRefunds: number;
  previousMonthRefunds: number;
};

/**
 * Computes real refund metrics exclusively from actual `deposit_refund` financial records
 * using integer paise. Does not generate or fabricate placeholder refund records.
 */
export function computeRefundMetrics(
  records: readonly MockFinancialRecord[],
  selectedPropertyId: string,
  todayOverride?: string
): RefundMetrics {
  const today =
    todayOverride && isValidDateString(todayOverride) ? todayOverride : getTodayDateString();
  const [todayY, todayM] = today.split('-').map(Number);
  const prevMonthDate = new Date(todayY, todayM - 2, 1);
  const prevY = prevMonthDate.getFullYear();
  const prevM = prevMonthDate.getMonth() + 1;

  const scoped = filterByProperty(records, selectedPropertyId);

  let totalPaise = 0;
  let todayPaise = 0;
  let thisMonthPaise = 0;
  let prevMonthPaise = 0;

  for (const record of scoped) {
    if (record.type !== 'deposit_refund') continue;
    const amountPaise = getRecordPaise(record);
    if (amountPaise <= 0) continue;

    totalPaise += amountPaise;

    const recordDate =
      record.recordedAt && isValidDateString(record.recordedAt) ? record.recordedAt : undefined;
    if (recordDate) {
      const [ry, rm] = recordDate.split('-').map(Number);
      if (recordDate === today) {
        todayPaise += amountPaise;
      }
      if (ry === todayY && rm === todayM) {
        thisMonthPaise += amountPaise;
      } else if (ry === prevY && rm === prevM) {
        prevMonthPaise += amountPaise;
      }
    } else if (record.period === 'today') {
      todayPaise += amountPaise;
      thisMonthPaise += amountPaise;
    } else if (record.period === 'this_month') {
      thisMonthPaise += amountPaise;
    } else if (record.period === 'previous_month') {
      prevMonthPaise += amountPaise;
    }
  }

  return {
    totalRefunds: toRupeesFromPaise(totalPaise),
    todayRefunds: toRupeesFromPaise(todayPaise),
    thisMonthRefunds: toRupeesFromPaise(thisMonthPaise),
    previousMonthRefunds: toRupeesFromPaise(prevMonthPaise),
  };
}

export type OnTimePaymentStats = {
  percent: number | null;
  paidCount: number;
  onTimeCount: number;
};

/**
 * Computes real On-Time Payment (%) reusing `computeQuickViewSummary`.
 * Returns `percent: null` when no current-period paid tenant exists yet.
 */
export function computeOnTimePaymentPercent(
  dataset: HomeDataset,
  selectedPropertyId: string
): OnTimePaymentStats {
  const summary = computeQuickViewSummary(dataset, selectedPropertyId);
  if (summary.paidCount <= 0) {
    return { percent: null, paidCount: 0, onTimeCount: 0 };
  }
  const percent = Math.round((summary.onTimeCount / summary.paidCount) * 100);
  return {
    percent: Math.min(100, Math.max(0, percent)),
    paidCount: summary.paidCount,
    onTimeCount: summary.onTimeCount,
  };
}

export type FinanceDatePreset =
  | 'all_time'
  | 'today'
  | 'yesterday'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'last_quarter'
  | 'this_fy'
  | 'last_fy'
  | 'custom';

export type FinanceOverdueFilter =
  | 'all'
  | 'any'
  | '7_plus'
  | '10_plus'
  | '15_plus'
  | '30_plus';

export type FinanceSortBy = 'max_amount' | 'min_amount' | 'recent' | 'oldest';

export const FINANCE_DUE_TYPE_FILTER_OPTIONS = [
  'Rent',
  'Electricity',
  'Water',
  'Maintenance',
  'Security Deposit',
  'Fine',
  'Other',
] as const;

export type FinanceDueTypeFilterOption = (typeof FINANCE_DUE_TYPE_FILTER_OPTIONS)[number];

export type FinanceFilterState = {
  datePreset: FinanceDatePreset;
  customFrom: string;
  customTo: string;
  overdueFilter: FinanceOverdueFilter;
  dueTypes: string[];
  sortBy: FinanceSortBy;
  propertyIds: string[];
};

export function createDefaultFinanceFilters(): FinanceFilterState {
  return {
    datePreset: 'all_time',
    customFrom: '',
    customTo: '',
    overdueFilter: 'all',
    dueTypes: [],
    sortBy: 'max_amount',
    propertyIds: [],
  };
}

export function getFinancialYearLabels(todayOverride?: string): {
  thisFyLabel: string;
  lastFyLabel: string;
} {
  const today =
    todayOverride && isValidDateString(todayOverride) ? todayOverride : getTodayDateString();
  const [y, m] = today.split('-').map(Number);
  const fyStartYear = m >= 4 ? y : y - 1;
  const formatFy = (start: number) => `FY ${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  return {
    thisFyLabel: formatFy(fyStartYear),
    lastFyLabel: formatFy(fyStartYear - 1),
  };
}

function formatDateObjISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateRangeForPreset(
  preset: FinanceDatePreset,
  customFrom?: string,
  customTo?: string,
  todayOverride?: string
): { from: string | null; to: string | null } {
  const today =
    todayOverride && isValidDateString(todayOverride) ? todayOverride : getTodayDateString();
  const [y, m, d] = today.split('-').map(Number);

  switch (preset) {
    case 'all_time':
      return { from: null, to: null };
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const yDate = formatDateObjISO(new Date(y, m - 1, d - 1));
      return { from: yDate, to: yDate };
    }
    case 'this_month':
      return {
        from: formatDateObjISO(new Date(y, m - 1, 1)),
        to: formatDateObjISO(new Date(y, m, 0)),
      };
    case 'last_month':
      return {
        from: formatDateObjISO(new Date(y, m - 2, 1)),
        to: formatDateObjISO(new Date(y, m - 1, 0)),
      };
    case 'this_quarter': {
      const qStartMonth = Math.floor((m - 1) / 3) * 3;
      return {
        from: formatDateObjISO(new Date(y, qStartMonth, 1)),
        to: formatDateObjISO(new Date(y, qStartMonth + 3, 0)),
      };
    }
    case 'last_quarter': {
      const qStartMonth = Math.floor((m - 1) / 3) * 3 - 3;
      return {
        from: formatDateObjISO(new Date(y, qStartMonth, 1)),
        to: formatDateObjISO(new Date(y, qStartMonth + 3, 0)),
      };
    }
    case 'this_fy': {
      const fyStart = m >= 4 ? y : y - 1;
      return {
        from: `${fyStart}-04-01`,
        to: `${fyStart + 1}-03-31`,
      };
    }
    case 'last_fy': {
      const fyStart = (m >= 4 ? y : y - 1) - 1;
      return {
        from: `${fyStart}-04-01`,
        to: `${fyStart + 1}-03-31`,
      };
    }
    case 'custom': {
      const from = customFrom && isValidDateString(customFrom) ? customFrom : null;
      const to = customTo && isValidDateString(customTo) ? customTo : null;
      return { from, to };
    }
  }
}

function isDateWithinRange(
  dateValue: string | undefined,
  range: { from: string | null; to: string | null }
): boolean {
  if (!range.from && !range.to) return true;
  if (!dateValue || !isValidDateString(dateValue)) return false;
  if (range.from && dateValue < range.from) return false;
  if (range.to && dateValue > range.to) return false;
  return true;
}

function normalizeCategoryForFilter(category?: string): string {
  const lower = (category ?? '').trim().toLowerCase();
  if (lower.includes('water')) return 'Water';
  if (lower.includes('electric')) return 'Electricity';
  if (lower.includes('maintenance')) return 'Maintenance';
  if (lower.includes('deposit')) return 'Security Deposit';
  if (lower.includes('fine') || lower.includes('penalty')) return 'Fine';
  if (lower.includes('rent')) return 'Rent';
  return 'Other';
}

export function countActiveFinanceFilters(
  filters: FinanceFilterState,
  mode: 'due' | 'collection' | 'refunds'
): number {
  let count = 0;
  if (filters.datePreset !== 'all_time') count += 1;
  if (mode === 'due' && filters.overdueFilter !== 'all') count += 1;
  if (mode === 'due' && filters.dueTypes.length > 0) count += 1;
  if (filters.sortBy !== 'max_amount') count += 1;
  if (filters.propertyIds.length > 0) count += 1;
  return count;
}

function matchesOverdueThreshold(daysOverdue: number, filter: FinanceOverdueFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'any') return daysOverdue > 0;
  if (filter === '7_plus') return daysOverdue >= 7;
  if (filter === '10_plus') return daysOverdue >= 10;
  if (filter === '15_plus') return daysOverdue >= 15;
  if (filter === '30_plus') return daysOverdue >= 30;
  return true;
}

/**
 * Filters and sorts pending-due tenants using the real underlying due records,
 * supporting search query, date range, overdue buckets, due type multi-select,
 * multi-property selection, and sort order.
 */
export function filterAndSortPendingDueTenants(
  dataset: HomeDataset,
  selectedPropertyId: string,
  query: string,
  filters: FinanceFilterState,
  todayOverride?: string
): PendingDueTenantItem[] {
  const today =
    todayOverride && isValidDateString(todayOverride) ? todayOverride : getTodayDateString();
  const range = getDateRangeForPreset(
    filters.datePreset,
    filters.customFrom,
    filters.customTo,
    today
  );
  const hasPropertyFilter = filters.propertyIds.length > 0;
  const propertyFilterSet = new Set(filters.propertyIds);
  const dueTypeSet = new Set(filters.dueTypes);

  const filteredRecords = dataset.financialRecords.filter((record) => {
    if (record.type !== 'due' || getRecordPaise(record) <= 0 || !record.tenantId) {
      return false;
    }
    if (hasPropertyFilter) {
      if (!propertyFilterSet.has(record.propertyId)) return false;
    } else if (
      selectedPropertyId !== ALL_PROPERTIES_ID &&
      record.propertyId !== selectedPropertyId
    ) {
      return false;
    }

    if (dueTypeSet.size > 0) {
      const normalized = normalizeCategoryForFilter(record.category);
      if (!dueTypeSet.has(normalized)) return false;
    }

    const recordDate = record.dueTo || record.dueFrom || record.recordedAt;
    if (!isDateWithinRange(recordDate, range)) {
      return false;
    }

    return true;
  });

  const built = buildPendingDueTenants(
    { ...dataset, financialRecords: filteredRecords },
    hasPropertyFilter ? ALL_PROPERTIES_ID : selectedPropertyId,
    today
  );

  const overdueFiltered = built.filter((item) =>
    matchesOverdueThreshold(item.maxDaysOverdue ?? 0, filters.overdueFilter)
  );

  const searched = filterPendingDueTenants(overdueFiltered, query);

  const sorted = [...searched];
  sorted.sort((a, b) => {
    if (filters.sortBy === 'min_amount') {
      return a.totalAmount - b.totalAmount;
    }
    if (filters.sortBy === 'recent') {
      return (b.latestDueTo ?? '').localeCompare(a.latestDueTo ?? '');
    }
    if (filters.sortBy === 'oldest') {
      const aDate = a.earliestDueTo ?? '9999-12-31';
      const bDate = b.earliestDueTo ?? '9999-12-31';
      return aDate.localeCompare(bDate);
    }
    return b.totalAmount - a.totalAmount;
  });

  return sorted;
}

export type FinanceCollectionListItem = {
  id: string;
  propertyId: string;
  propertyName: string;
  tenantId?: string;
  tenantName: string;
  roomNumber: string;
  avatarUri?: string;
  phone?: string;
  whatsappNumber?: string;
  amount: number;
  paymentMode: string;
  paidDate?: string;
  receivedBy: string;
  receiptNumber?: string;
  description: string;
  referenceNumber?: string;
  sortKey: string;
};

export function buildCollectionRecordsList(
  dataset: HomeDataset,
  selectedPropertyId: string,
  filters?: FinanceFilterState,
  query?: string,
  todayOverride?: string
): FinanceCollectionListItem[] {
  const today =
    todayOverride && isValidDateString(todayOverride) ? todayOverride : getTodayDateString();
  const range = filters
    ? getDateRangeForPreset(filters.datePreset, filters.customFrom, filters.customTo, today)
    : { from: null, to: null };
  const hasPropertyFilter = Boolean(filters && filters.propertyIds.length > 0);
  const propertyFilterSet = new Set(filters?.propertyIds ?? []);

  const tenantMap = buildFinanceTenantMap(dataset);
  const propertyMap = new Map(dataset.properties.map((p) => [p.id, p]));

  const items: FinanceCollectionListItem[] = [];

  for (const record of dataset.financialRecords) {
    if (record.type !== 'collection') continue;
    const amountPaise = getRecordPaise(record);
    if (amountPaise <= 0) continue;

    if (hasPropertyFilter) {
      if (!propertyFilterSet.has(record.propertyId)) continue;
    } else if (
      selectedPropertyId !== ALL_PROPERTIES_ID &&
      record.propertyId !== selectedPropertyId
    ) {
      continue;
    }

    const paidDate =
      record.recordedAt && isValidDateString(record.recordedAt)
        ? record.recordedAt
        : record.createdAt && isValidDateString(record.createdAt.slice(0, 10))
          ? record.createdAt.slice(0, 10)
          : undefined;

    if (!isDateWithinRange(paidDate, range)) {
      continue;
    }

    const tenant = record.tenantId ? tenantMap.get(record.tenantId) : undefined;
    const propertyName = propertyMap.get(record.propertyId)?.name ?? 'Property';
    const tenantName = tenant?.name ?? 'Tenant';
    const roomNumber = tenant?.roomNumber ?? '—';
    const rawTenantPhone = tenant ? tenant.phone || tenant.phoneNumber || undefined : undefined;
    const rawTenantWhatsApp = tenant
      ? (tenant as { whatsappNumber?: string }).whatsappNumber || undefined
      : undefined;

    const item: FinanceCollectionListItem = {
      id: record.id,
      propertyId: record.propertyId,
      propertyName,
      tenantId: tenant?.id ?? record.tenantId,
      tenantName,
      roomNumber,
      avatarUri: tenant?.avatarUri,
      phone: rawTenantPhone,
      whatsappNumber: rawTenantWhatsApp,
      amount: toRupeesFromPaise(amountPaise),
      paymentMode: record.paymentMode ?? 'UPI',
      paidDate,
      receivedBy: record.recordedBy?.trim() || 'Management',
      receiptNumber: record.receiptNumber,
      description: record.description,
      referenceNumber: record.referenceNumber,
      sortKey: record.createdAt ?? paidDate ?? record.id,
    };

    if (query && query.trim()) {
      const normalized = query.trim().toLowerCase();
      const haystack = [
        item.tenantName,
        `room ${item.roomNumber}`,
        item.propertyName,
        item.paymentMode,
        item.receivedBy,
        item.receiptNumber ?? '',
        item.description,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(normalized)) continue;
    }

    items.push(item);
  }

  const sortBy = filters?.sortBy ?? 'recent';
  items.sort((a, b) => {
    if (sortBy === 'max_amount') return b.amount - a.amount;
    if (sortBy === 'min_amount') return a.amount - b.amount;
    if (sortBy === 'oldest') {
      return (a.paidDate ?? a.sortKey).localeCompare(b.paidDate ?? b.sortKey);
    }
    return (b.paidDate ?? b.sortKey).localeCompare(a.paidDate ?? a.sortKey);
  });

  return items;
}

export type FinanceRefundListItem = {
  id: string;
  propertyId: string;
  propertyName: string;
  tenantId?: string;
  tenantName: string;
  roomNumber: string;
  avatarUri?: string;
  phone?: string;
  amount: number;
  paymentMode: string;
  refundDate?: string;
  recordedBy: string;
  receiptNumber?: string;
  description: string;
  sortKey: string;
};

export function buildRefundRecordsList(
  dataset: HomeDataset,
  selectedPropertyId: string,
  filters?: FinanceFilterState,
  query?: string,
  todayOverride?: string
): FinanceRefundListItem[] {
  const today =
    todayOverride && isValidDateString(todayOverride) ? todayOverride : getTodayDateString();
  const range = filters
    ? getDateRangeForPreset(filters.datePreset, filters.customFrom, filters.customTo, today)
    : { from: null, to: null };
  const hasPropertyFilter = Boolean(filters && filters.propertyIds.length > 0);
  const propertyFilterSet = new Set(filters?.propertyIds ?? []);

  const tenantMap = buildFinanceTenantMap(dataset);
  const propertyMap = new Map(dataset.properties.map((p) => [p.id, p]));

  const items: FinanceRefundListItem[] = [];

  for (const record of dataset.financialRecords) {
    if (record.type !== 'deposit_refund') continue;
    const amountPaise = getRecordPaise(record);
    if (amountPaise <= 0) continue;

    if (hasPropertyFilter) {
      if (!propertyFilterSet.has(record.propertyId)) continue;
    } else if (
      selectedPropertyId !== ALL_PROPERTIES_ID &&
      record.propertyId !== selectedPropertyId
    ) {
      continue;
    }

    const refundDate =
      record.recordedAt && isValidDateString(record.recordedAt)
        ? record.recordedAt
        : record.createdAt && isValidDateString(record.createdAt.slice(0, 10))
          ? record.createdAt.slice(0, 10)
          : undefined;

    if (!isDateWithinRange(refundDate, range)) {
      continue;
    }

    const tenant = record.tenantId ? tenantMap.get(record.tenantId) : undefined;
    const propertyName = propertyMap.get(record.propertyId)?.name ?? 'Property';
    const tenantName = tenant?.name ?? 'Tenant';
    const roomNumber = tenant?.roomNumber ?? '—';

    const item: FinanceRefundListItem = {
      id: record.id,
      propertyId: record.propertyId,
      propertyName,
      tenantId: tenant?.id ?? record.tenantId,
      tenantName,
      roomNumber,
      avatarUri: tenant?.avatarUri,
      phone: tenant ? tenant.phone || tenant.phoneNumber || undefined : undefined,
      amount: toRupeesFromPaise(amountPaise),
      paymentMode: record.paymentMode ?? 'Cash',
      refundDate,
      recordedBy: record.recordedBy?.trim() || 'Management',
      receiptNumber: record.receiptNumber,
      description: record.description,
      sortKey: record.createdAt ?? refundDate ?? record.id,
    };

    if (query && query.trim()) {
      const normalized = query.trim().toLowerCase();
      const haystack = [
        item.tenantName,
        `room ${item.roomNumber}`,
        item.propertyName,
        item.paymentMode,
        item.recordedBy,
        item.receiptNumber ?? '',
        item.description,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(normalized)) continue;
    }

    items.push(item);
  }

  const sortBy = filters?.sortBy ?? 'recent';
  items.sort((a, b) => {
    if (sortBy === 'max_amount') return b.amount - a.amount;
    if (sortBy === 'min_amount') return a.amount - b.amount;
    if (sortBy === 'oldest') {
      return (a.refundDate ?? a.sortKey).localeCompare(b.refundDate ?? b.sortKey);
    }
    return (b.refundDate ?? b.sortKey).localeCompare(a.refundDate ?? a.sortKey);
  });

  return items;
}
