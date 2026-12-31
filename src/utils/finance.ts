import {
  ALL_PROPERTIES_ID,
  type FinanceFilter,
  type FinanceMetrics,
  type FinanceSection,
  type FinancialPeriod,
  type HomeDataset,
  type MockFinancialRecord,
  type PendingDueTenantItem,
  type QuickSummaryData,
  type QuickViewData,
  type QuickViewUnpaidTenant,
} from '@/types/home';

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
  const staff = filterByProperty(dataset.staff, selectedPropertyId);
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
    const tenant = tenantMap.get(record.tenantId);
    if (!tenant) continue;

    if (record.type === 'due') {
      const amountPaise = getRecordPaise(record);
      if (amountPaise > 0 && record.paymentStatus !== 'paid') {
        const propertyName = propertyMap.get(tenant.propertyId)?.name ?? 'Property';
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
            propertyId: tenant.propertyId,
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
  selectedPropertyId: string
): PendingDueTenantItem[] {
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
    const propertyName = propertyMap.get(tenant.propertyId)?.name ?? 'Property';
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
    } else {
      grouped.set(tenantId, {
        tenantId: tenant.id,
        tenantName: tenant.name,
        roomNumber: tenant.roomNumber,
        bedLabel: tenant.bedLabel,
        propertyId: tenant.propertyId,
        propertyName,
        totalAmount: toRupeesFromPaise(amountPaise),
        dueCount: 1,
        categories: record.category ? [record.category] : [],
        descriptions: record.description ? [record.description] : [],
        latestDueTo: record.dueTo,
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
