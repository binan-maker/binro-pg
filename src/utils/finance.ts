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

/**
 * Computes all 10 Finance Overview metrics from the given records without double-counting.
 * Note: 'today' records are counted inside both today's metric and this month's / total metrics.
 */
export function computeFinanceMetrics(
  records: readonly MockFinancialRecord[],
  selectedPropertyId: string
): FinanceMetrics {
  const scoped = filterByProperty(records, selectedPropertyId);

  let thisMonthDue = 0;
  let previousMonthDue = 0;
  let totalDue = 0;

  let todayCollection = 0;
  let thisMonthCollection = 0;
  let previousMonthCollection = 0;
  let totalCollection = 0;

  let thisMonthExpenses = 0;
  let previousMonthExpenses = 0;
  let totalExpenses = 0;

  for (const record of scoped) {
    const amount = record.amount;
    if (record.type === 'due') {
      totalDue += amount;
      if (record.period === 'today' || record.period === 'this_month') {
        thisMonthDue += amount;
      } else if (record.period === 'previous_month') {
        previousMonthDue += amount;
      }
    } else if (record.type === 'collection') {
      totalCollection += amount;
      if (record.period === 'today') {
        todayCollection += amount;
        thisMonthCollection += amount;
      } else if (record.period === 'this_month') {
        thisMonthCollection += amount;
      } else if (record.period === 'previous_month') {
        previousMonthCollection += amount;
      }
    } else if (record.type === 'expense') {
      totalExpenses += amount;
      if (record.period === 'today' || record.period === 'this_month') {
        thisMonthExpenses += amount;
      } else if (record.period === 'previous_month') {
        previousMonthExpenses += amount;
      }
    }
  }

  return {
    thisMonthDue,
    previousMonthDue,
    totalDue,
    todayCollection,
    thisMonthCollection,
    previousMonthCollection,
    totalCollection,
    thisMonthExpenses,
    previousMonthExpenses,
    totalExpenses,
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
    (record) => record.type === 'due' && record.amount > 0
  );

  const bedsCount = rooms.reduce((sum, room) => sum + room.totalBeds, 0);
  const duesAmount = duesRecords.reduce((sum, record) => sum + record.amount, 0);

  return {
    tenantsCount: tenants.length,
    bedsCount,
    staffCount: staff.length,
    duesCount: duesRecords.length,
    duesAmount,
  };
}

export function buildPendingDueTenants(
  dataset: HomeDataset,
  selectedPropertyId: string
): PendingDueTenantItem[] {
  const scopedDues = filterByProperty(dataset.financialRecords, selectedPropertyId).filter(
    (record) => record.type === 'due' && record.amount > 0 && record.tenantId
  );

  const tenantMap = new Map(dataset.tenants.map((t) => [t.id, t]));
  const propertyMap = new Map(dataset.properties.map((p) => [p.id, p]));
  const grouped = new Map<string, PendingDueTenantItem>();

  for (const record of scopedDues) {
    const tenantId = record.tenantId;
    if (!tenantId) continue;

    const tenant = tenantMap.get(tenantId);
    if (!tenant) continue;

    const propertyName = propertyMap.get(tenant.propertyId)?.name ?? 'Property';
    const existing = grouped.get(tenantId);

    if (existing) {
      existing.totalAmount += record.amount;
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
        totalAmount: record.amount,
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
