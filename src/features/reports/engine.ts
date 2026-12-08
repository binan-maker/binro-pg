import { computeDepositBalanceSummary } from '@/features/deposits/balance';
import {
  computePaymentAllocationSummary,
  computePeriodAllocationSummary,
} from '@/features/financial';
import { addPaiseSafe } from '@/features/financial/paise';
import { formatMonthYearLabelFromIso } from '@/features/home/metrics';
import {
  addDaysIso,
  compareIsoDates,
  diffDaysIso,
  formatIsoParts,
  getMonthStartIso,
  getNextMonthStartIso,
  isValidIsoDate,
  parseIsoDate,
} from '@/features/rent/dates';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import {
  buildActiveStayByBedMap,
  computeRoomSummary,
  resolveBedViewModelsForRoom,
  sortBuildingsDeterministically,
  sortFloorsDeterministically,
  sortRoomsDeterministically,
} from '@/features/structure/occupancy';
import type {
  PaymentAllocationSource,
  RentAgreementStatus,
  TenantStayStatus,
} from '@/lib/supabase/types';
import { formatIsoDateToIndian } from '@/utils/format';

import type {
  ActiveTenantRegisterFilter,
  ActiveTenantRegisterReportResult,
  ActiveTenantRegisterRow,
  MonthlyCollectionFilter,
  MonthlyCollectionRegisterRow,
  MonthlyCollectionReportResult,
  OccupancyBedItem,
  OccupancyBuildingSummaryRow,
  OccupancyReportFilter,
  OccupancyReportResult,
  OccupancyRoomReportRow,
  PendingRentFilter,
  PendingRentReportResult,
  PendingRentRow,
  ReportAgreementDbRow,
  ReportDateRangeValidationResult,
  ReportMonthOption,
  ReportStayContextInfo,
  ReportsRawPropertyDataset,
  SecurityDepositRegisterFilter,
  SecurityDepositRegisterReportResult,
  SecurityDepositRegisterRow,
} from './types';

const MONTH_KEY_PATTERN = /^(\d{4})-(\d{2})$/;

export function validateReportDateRange(
  startDateRaw?: string | null,
  endDateRaw?: string | null
): ReportDateRangeValidationResult {
  const trimmedStart = typeof startDateRaw === 'string' ? startDateRaw.trim() : '';
  const trimmedEnd = typeof endDateRaw === 'string' ? endDateRaw.trim() : '';

  const startDate = trimmedStart.length > 0 ? trimmedStart : null;
  const endDate = trimmedEnd.length > 0 ? trimmedEnd : null;

  if (startDate !== null && !isValidIsoDate(startDate)) {
    return {
      ok: false,
      error: 'Start date must be a valid calendar date in YYYY-MM-DD format.',
    };
  }

  if (endDate !== null && !isValidIsoDate(endDate)) {
    return {
      ok: false,
      error: 'End date must be a valid calendar date in YYYY-MM-DD format.',
    };
  }

  if (
    startDate !== null &&
    endDate !== null &&
    compareIsoDates(endDate, startDate) < 0
  ) {
    return {
      ok: false,
      error: 'End date cannot be earlier than start date.',
    };
  }

  return {
    ok: true,
    startDate,
    endDate,
  };
}

export function getMonthKeyFromIso(isoDate: string): string {
  const { year, month } = parseIsoDate(isoDate, 'report date');
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function buildReportMonthOption(monthKey: string): ReportMonthOption {
  const match = MONTH_KEY_PATTERN.exec(monthKey.trim());
  if (!match) {
    throw new RangeError('Month filter must follow YYYY-MM format.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new RangeError('Month filter has an invalid month value.');
  }
  const monthStartIso = formatIsoParts(year, month, 1);
  const nextMonthStartIso = getNextMonthStartIso(monthStartIso);
  return {
    monthKey: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`,
    monthStartIso,
    nextMonthStartIso,
    label: formatMonthYearLabelFromIso(monthStartIso),
  };
}

export function listSelectableReportMonths(
  todayIst: string,
  dataset: Pick<ReportsRawPropertyDataset, 'propertyId' | 'payments'> | null
): ReportMonthOption[] {
  const { year: curYear, month: curMonth } = parseIsoDate(
    todayIst,
    'today IST'
  );
  const monthKeys = new Set<string>();

  for (let i = 0; i < 12; i += 1) {
    const totalMonths = curYear * 12 + (curMonth - 1) - i;
    const y = Math.floor(totalMonths / 12);
    const m = (totalMonths % 12) + 1;
    if (y >= 2000) {
      monthKeys.add(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    }
  }

  if (dataset) {
    for (const payment of dataset.payments) {
      if (
        payment.property_id === dataset.propertyId &&
        isValidIsoDate(payment.payment_date)
      ) {
        monthKeys.add(getMonthKeyFromIso(payment.payment_date));
      }
    }
  }

  return [...monthKeys]
    .sort((a, b) => b.localeCompare(a))
    .map(buildReportMonthOption);
}

export function formatBillingPeriodRangeLabel(
  periodStart: string,
  periodEndExclusive: string
): string {
  const startLabel = formatIsoDateToIndian(periodStart);
  if (!isValidIsoDate(periodEndExclusive)) {
    return startLabel;
  }
  const inclusiveEnd = addDaysIso(periodEndExclusive, -1);
  if (compareIsoDates(inclusiveEnd, periodStart) <= 0) {
    return startLabel;
  }
  return `${startLabel} – ${formatIsoDateToIndian(inclusiveEnd)}`;
}

function isoDateFromTimestampIst(timestampIso: string | null | undefined): string | null {
  if (typeof timestampIso !== 'string' || timestampIso.trim().length === 0) {
    return null;
  }
  const ms = Date.parse(timestampIso.trim());
  if (!Number.isFinite(ms)) {
    return null;
  }
  return getTodayIndianIsoDate(new Date(ms));
}

function formatMethodFallbackLabel(code: string | null | undefined): string {
  if (!code || !code.trim()) {
    return 'Payment';
  }
  return code
    .trim()
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatStayStatusSuffix(status: TenantStayStatus): string {
  if (status === 'active') return '';
  if (status === 'transferred') return ' (Transferred)';
  return ' (Vacated)';
}

export function buildStayContextMap(
  dataset: ReportsRawPropertyDataset
): Map<string, ReportStayContextInfo> {
  const { propertyId } = dataset;
  const buildingsById = new Map(
    dataset.buildings
      .filter((b) => b.propertyId === propertyId)
      .map((b) => [b.id, b])
  );
  const floorsById = new Map(
    dataset.floors
      .filter((f) => f.propertyId === propertyId)
      .map((f) => [f.id, f])
  );
  const roomsById = new Map(
    dataset.rooms
      .filter((r) => r.propertyId === propertyId)
      .map((r) => [r.id, r])
  );
  const bedsById = new Map(
    dataset.beds
      .filter((b) => b.propertyId === propertyId)
      .map((b) => [b.id, b])
  );

  const map = new Map<string, ReportStayContextInfo>();
  for (const stay of dataset.stays) {
    if (stay.property_id !== propertyId) {
      continue;
    }
    const bed = bedsById.get(stay.bed_id);
    const room = bed ? roomsById.get(bed.roomId) : undefined;
    const floor = room ? floorsById.get(room.floorId) : undefined;
    const building = floor ? buildingsById.get(floor.buildingId) : undefined;

    const parts = [
      building?.name ?? null,
      floor?.floorLabel ?? null,
      room ? `Room ${room.roomLabel}` : null,
      bed?.bedLabel ?? null,
    ].filter((part): part is string => Boolean(part));

    const baseLocation =
      parts.length > 0
        ? parts.join(' · ')
        : `Check-in ${formatIsoDateToIndian(stay.check_in_date)}`;

    map.set(stay.id, {
      stayId: stay.id,
      stayStatus: stay.status,
      checkInDate: stay.check_in_date,
      checkOutDate: stay.check_out_date,
      buildingId: building?.id ?? null,
      buildingName: building?.name ?? null,
      floorId: floor?.id ?? null,
      floorLabel: floor?.floorLabel ?? null,
      roomId: room?.id ?? null,
      roomLabel: room?.roomLabel ?? null,
      bedId: stay.bed_id,
      bedLabel: bed?.bedLabel ?? null,
      locationLabel: `${baseLocation}${formatStayStatusSuffix(stay.status)}`,
    });
  }

  return map;
}

function matchesSearchQuery(
  query: string | undefined,
  fields: readonly (string | null | undefined)[]
): boolean {
  const q = query?.trim().toLowerCase() ?? '';
  if (!q) {
    return true;
  }
  return fields.some(
    (value) => typeof value === 'string' && value.toLowerCase().includes(q)
  );
}

function matchesLocationFilter(
  stayContext: ReportStayContextInfo | undefined,
  buildingId?: string | null,
  floorId?: string | null
): boolean {
  if (buildingId && stayContext?.buildingId !== buildingId) {
    return false;
  }
  if (floorId && stayContext?.floorId !== floorId) {
    return false;
  }
  return true;
}

/**
 * REPORT A — MONTHLY RENT COLLECTION REGISTER
 * Reuses the exact Home dashboard definition:
 * - Only `posted` payments whose `payment_date` falls in the selected month/range
 * - Only `active` `payment_allocations` linked to those `posted` payments
 * - Unallocated advances never counted as collected rent
 * - Reversed payments & reversed allocations excluded
 */
export function buildMonthlyRentCollectionReport(params: {
  dataset: ReportsRawPropertyDataset;
  filter: MonthlyCollectionFilter;
}): {
  ok: true;
  report: MonthlyCollectionReportResult;
} | {
  ok: false;
  error: string;
} {
  const { dataset, filter } = params;
  const { propertyId } = dataset;

  let monthOption: ReportMonthOption;
  try {
    monthOption = buildReportMonthOption(filter.monthKey);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid reporting month.',
    };
  }

  const rangeCheck = validateReportDateRange(filter.startDate, filter.endDate);
  if (!rangeCheck.ok) {
    return { ok: false, error: rangeCheck.error };
  }

  const monthLastInclusive = addDaysIso(monthOption.nextMonthStartIso, -1);
  let effectiveStartIso = monthOption.monthStartIso;
  let effectiveEndExclusiveIso = monthOption.nextMonthStartIso;

  if (
    rangeCheck.startDate !== null &&
    compareIsoDates(rangeCheck.startDate, effectiveStartIso) > 0
  ) {
    effectiveStartIso = rangeCheck.startDate;
  }

  if (rangeCheck.endDate !== null) {
    const requestedEndExclusive = addDaysIso(rangeCheck.endDate, 1);
    if (compareIsoDates(requestedEndExclusive, effectiveEndExclusiveIso) < 0) {
      effectiveEndExclusiveIso = requestedEndExclusive;
    }
  }

  const effectiveEndInclusiveIso =
    compareIsoDates(effectiveStartIso, effectiveEndExclusiveIso) < 0
      ? addDaysIso(effectiveEndExclusiveIso, -1)
      : monthLastInclusive;

  const stayContextById = buildStayContextMap(dataset);
  const tenantById = new Map(
    dataset.tenants
      .filter((t) => t.property_id === propertyId)
      .map((t) => [t.id, t])
  );
  const periodById = new Map(
    dataset.billingPeriods
      .filter((p) => p.property_id === propertyId)
      .map((p) => [p.id, p])
  );
  const methodLabelByCode = new Map(
    dataset.paymentMethods.map((m) => [m.code, m.label])
  );

  const allocationsByPayment = new Map<
    string,
    {
      id: string;
      paymentId: string;
      billingPeriodId: string;
      stayId: string;
      propertyId: string;
      amountPaise: number;
      status: 'active' | 'reversed';
      allocationSource: PaymentAllocationSource;
      createdAt: string;
    }[]
  >();

  for (const alloc of dataset.paymentAllocations) {
    if (alloc.property_id !== propertyId) {
      continue;
    }
    const bucket = allocationsByPayment.get(alloc.payment_id) ?? [];
    bucket.push({
      id: alloc.id,
      paymentId: alloc.payment_id,
      billingPeriodId: alloc.billing_period_id,
      stayId: alloc.stay_id,
      propertyId: alloc.property_id,
      amountPaise: alloc.amount_paise,
      status: alloc.status,
      allocationSource: alloc.allocation_source,
      createdAt: alloc.created_at,
    });
    allocationsByPayment.set(alloc.payment_id, bucket);
  }

  const rows: MonthlyCollectionRegisterRow[] = [];
  const postedReceiptAmounts: number[] = [];
  const unallocatedAdvanceAmounts: number[] = [];
  const allocatedAmounts: number[] = [];
  const matchingPaymentIds = new Set<string>();
  const matchingTenantIds = new Set<string>();

  const hasWindow =
    compareIsoDates(effectiveStartIso, effectiveEndExclusiveIso) < 0;

  if (hasWindow) {
    for (const payment of dataset.payments) {
      if (payment.property_id !== propertyId || payment.status !== 'posted') {
        continue;
      }

      if (
        compareIsoDates(payment.payment_date, effectiveStartIso) < 0 ||
        compareIsoDates(payment.payment_date, effectiveEndExclusiveIso) >= 0
      ) {
        continue;
      }

      const tenant = tenantById.get(payment.tenant_id);
      const tenantName = tenant?.full_name ?? 'Resident';
      const stayContext = stayContextById.get(payment.stay_id);
      const stayLabel = stayContext?.locationLabel ?? 'Stay Record';
      const methodLabel =
        methodLabelByCode.get(payment.payment_method_code) ??
        formatMethodFallbackLabel(payment.payment_method_code);
      const trimmedRef = payment.reference?.trim() ?? '';

      if (
        !matchesLocationFilter(
          stayContext,
          filter.buildingId,
          filter.floorId
        )
      ) {
        continue;
      }

      if (
        !matchesSearchQuery(filter.tenantQuery, [
          tenantName,
          stayLabel,
          trimmedRef,
          methodLabel,
        ])
      ) {
        continue;
      }

      const paymentAllocs = allocationsByPayment.get(payment.id) ?? [];
      const paymentSummary = computePaymentAllocationSummary(
        {
          id: payment.id,
          propertyId: payment.property_id,
          stayId: payment.stay_id,
          amountPaise: payment.amount_paise,
          status: payment.status,
        },
        paymentAllocs
      );

      matchingPaymentIds.add(payment.id);
      postedReceiptAmounts.push(payment.amount_paise);
      if (paymentSummary.unallocatedPaise > 0) {
        unallocatedAdvanceAmounts.push(paymentSummary.unallocatedPaise);
      }

      const paymentReferenceLabel = trimmedRef.length > 0 ? trimmedRef : '—';
      const paymentDisplayIdentifier =
        trimmedRef.length > 0 ? `${methodLabel} · ${trimmedRef}` : methodLabel;

      for (const alloc of paymentAllocs) {
        if (alloc.status !== 'active') {
          continue;
        }
        const period = periodById.get(alloc.billingPeriodId);
        const billingPeriodLabel = period
          ? formatBillingPeriodRangeLabel(
              period.period_start,
              period.period_end_exclusive
            )
          : 'Billing Period';

        allocatedAmounts.push(alloc.amountPaise);
        matchingTenantIds.add(payment.tenant_id);

        rows.push({
          allocationId: alloc.id,
          paymentId: payment.id,
          tenantId: payment.tenant_id,
          tenantName,
          stayId: payment.stay_id,
          stayLabel,
          stayStatus: stayContext?.stayStatus ?? null,
          buildingId: stayContext?.buildingId ?? null,
          floorId: stayContext?.floorId ?? null,
          paymentDate: payment.payment_date,
          paymentDateLabel: formatIsoDateToIndian(payment.payment_date),
          paymentMethodLabel: methodLabel,
          paymentReferenceLabel,
          paymentDisplayIdentifier,
          paymentTotalPaise: payment.amount_paise,
          isPartialPaymentAllocation: alloc.amountPaise < payment.amount_paise,
          allocatedAmountPaise: alloc.amountPaise,
          billingPeriodId: alloc.billingPeriodId,
          billingPeriodLabel,
          allocationStatus: alloc.status,
          allocationSource: alloc.allocationSource,
        });
      }
    }
  }

  rows.sort((a, b) => {
    const dateCmp = compareIsoDates(b.paymentDate, a.paymentDate);
    if (dateCmp !== 0) {
      return dateCmp;
    }
    const nameCmp = a.tenantName.localeCompare(b.tenantName);
    if (nameCmp !== 0) {
      return nameCmp;
    }
    return a.allocationId.localeCompare(b.allocationId);
  });

  return {
    ok: true,
    report: {
      monthOption,
      effectiveStartIso,
      effectiveEndInclusiveIso,
      rows,
      totalAllocatedRentPaise: addPaiseSafe(allocatedAmounts),
      totalPostedReceiptsInScopePaise: addPaiseSafe(postedReceiptAmounts),
      unallocatedAdvancesInScopePaise: addPaiseSafe(unallocatedAdvanceAmounts),
      allocationCount: rows.length,
      paymentCount: matchingPaymentIds.size,
      tenantCount: matchingTenantIds.size,
    },
  };
}

/**
 * REPORT B — PENDING RENT & OVERDUE DUES
 * Reuses authoritative `computePeriodAllocationSummary` and Home dashboard's IST overdue boundary:
 * - Only `calculated` billing periods (excludes `superseded`)
 * - Excludes reversed allocations from effective paid totals
 * - Excludes fully paid periods (`remainingDuePaise === 0`)
 * - Overdue ONLY when `due_date < todayIst` (`due_date === todayIst` or future is NOT overdue)
 */
export function buildPendingRentReport(params: {
  dataset: ReportsRawPropertyDataset;
  filter: PendingRentFilter;
  todayIst: string;
}): {
  ok: true;
  report: PendingRentReportResult;
} | {
  ok: false;
  error: string;
} {
  const { dataset, filter, todayIst } = params;
  const { propertyId } = dataset;

  const rangeCheck = validateReportDateRange(
    filter.dueStartDate,
    filter.dueEndDate
  );
  if (!rangeCheck.ok) {
    return { ok: false, error: rangeCheck.error };
  }

  const stayContextById = buildStayContextMap(dataset);
  const tenantById = new Map(
    dataset.tenants
      .filter((t) => t.property_id === propertyId)
      .map((t) => [t.id, t])
  );

  const allocationsByPeriod = new Map<
    string,
    {
      id: string;
      billingPeriodId: string;
      amountPaise: number;
      status: 'active' | 'reversed';
    }[]
  >();

  for (const alloc of dataset.paymentAllocations) {
    if (alloc.property_id !== propertyId || alloc.status !== 'active') {
      continue;
    }
    const bucket = allocationsByPeriod.get(alloc.billing_period_id) ?? [];
    bucket.push({
      id: alloc.id,
      billingPeriodId: alloc.billing_period_id,
      amountPaise: alloc.amount_paise,
      status: alloc.status,
    });
    allocationsByPeriod.set(alloc.billing_period_id, bucket);
  }

  const rows: PendingRentRow[] = [];
  const pendingAmounts: number[] = [];
  const overdueAmounts: number[] = [];
  const upcomingAmounts: number[] = [];
  const tenantIds = new Set<string>();
  let overduePeriodsCount = 0;
  let upcomingPeriodsCount = 0;

  for (const period of dataset.billingPeriods) {
    if (period.property_id !== propertyId || period.status !== 'calculated') {
      continue;
    }

    const periodSummary = computePeriodAllocationSummary(
      {
        id: period.id,
        calculatedAmountPaise: period.calculated_amount_paise,
      },
      allocationsByPeriod.get(period.id) ?? []
    );

    const remainingBalancePaise = periodSummary.remainingDuePaise ?? 0;
    const allocatedPaise = periodSummary.allocatedPaise ?? 0;
    if (remainingBalancePaise <= 0) {
      continue;
    }

    const isOverdue = compareIsoDates(period.due_date, todayIst) < 0;
    if (filter.status === 'overdue' && !isOverdue) {
      continue;
    }
    if (filter.status === 'upcoming' && isOverdue) {
      continue;
    }

    if (
      rangeCheck.startDate !== null &&
      compareIsoDates(period.due_date, rangeCheck.startDate) < 0
    ) {
      continue;
    }
    if (
      rangeCheck.endDate !== null &&
      compareIsoDates(period.due_date, rangeCheck.endDate) > 0
    ) {
      continue;
    }

    const stayContext = stayContextById.get(period.stay_id);
    if (!matchesLocationFilter(stayContext, filter.buildingId, filter.floorId)) {
      continue;
    }

    const tenant = tenantById.get(period.tenant_id);
    const tenantName = tenant?.full_name ?? 'Resident';
    const stayLabel = stayContext?.locationLabel ?? 'Stay Record';
    const billingPeriodLabel = formatBillingPeriodRangeLabel(
      period.period_start,
      period.period_end_exclusive
    );

    if (
      !matchesSearchQuery(filter.tenantQuery, [
        tenantName,
        stayLabel,
        billingPeriodLabel,
      ])
    ) {
      continue;
    }

    const overdueDays = isOverdue ? diffDaysIso(period.due_date, todayIst) : 0;

    rows.push({
      billingPeriodId: period.id,
      tenantId: period.tenant_id,
      tenantName,
      stayId: period.stay_id,
      stayLabel,
      stayStatus: stayContext?.stayStatus ?? null,
      isActiveStay: stayContext?.stayStatus === 'active',
      buildingId: stayContext?.buildingId ?? null,
      floorId: stayContext?.floorId ?? null,
      billingCycle: period.billing_cycle,
      periodStart: period.period_start,
      periodEndExclusive: period.period_end_exclusive,
      billingPeriodLabel,
      dueDate: period.due_date,
      dueDateLabel: formatIsoDateToIndian(period.due_date),
      expectedAmountPaise: period.calculated_amount_paise,
      allocatedPaise,
      remainingBalancePaise,
      isPartiallyPaid:
        allocatedPaise > 0 && remainingBalancePaise > 0,
      isOverdue,
      overdueDays,
    });

    pendingAmounts.push(remainingBalancePaise);
    tenantIds.add(period.tenant_id);
    if (isOverdue) {
      overduePeriodsCount += 1;
      overdueAmounts.push(remainingBalancePaise);
    } else {
      upcomingPeriodsCount += 1;
      upcomingAmounts.push(remainingBalancePaise);
    }
  }

  rows.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) {
      return a.isOverdue ? -1 : 1;
    }
    const dueCmp = compareIsoDates(a.dueDate, b.dueDate);
    if (dueCmp !== 0) {
      return dueCmp;
    }
    const nameCmp = a.tenantName.localeCompare(b.tenantName);
    if (nameCmp !== 0) {
      return nameCmp;
    }
    return a.billingPeriodId.localeCompare(b.billingPeriodId);
  });

  return {
    ok: true,
    report: {
      todayIst,
      rows,
      totalPendingPaise: addPaiseSafe(pendingAmounts),
      totalOverduePaise: addPaiseSafe(overdueAmounts),
      totalUpcomingPaise: addPaiseSafe(upcomingAmounts),
      pendingPeriodsCount: rows.length,
      overduePeriodsCount,
      upcomingPeriodsCount,
      tenantCount: tenantIds.size,
    },
  };
}

/**
 * REPORT C — OCCUPANCY & VACANT-BED REPORT
 * Reuses structure occupancy resolution (`resolveBedViewModelsForRoom`, `computeRoomSummary`)
 * so occupied, vacant (`available`), unavailable, and inactive counts match Home & Rooms.
 */
export function buildOccupancyReport(params: {
  dataset: ReportsRawPropertyDataset;
  filter: OccupancyReportFilter;
}): OccupancyReportResult {
  const { dataset, filter } = params;
  const { propertyId } = dataset;

  const buildings = sortBuildingsDeterministically(
    dataset.buildings.filter((b) => b.propertyId === propertyId)
  );
  const floors = dataset.floors.filter((f) => f.propertyId === propertyId);
  const rooms = dataset.rooms.filter((r) => r.propertyId === propertyId);
  const beds = dataset.beds.filter((b) => b.propertyId === propertyId);
  const activeStays = dataset.activeStays.filter(
    (s) => s.propertyId === propertyId && s.status === 'active'
  );
  const activeStayByBed = buildActiveStayByBedMap(activeStays, 'ready');

  const buildingSummaries: OccupancyBuildingSummaryRow[] = [];
  const roomRows: OccupancyRoomReportRow[] = [];

  for (const building of buildings) {
    if (filter.buildingId && building.id !== filter.buildingId) {
      continue;
    }

    const buildingFloors = sortFloorsDeterministically(
      floors.filter((f) => f.buildingId === building.id)
    );

    const activeFloorIds = new Set<string>();
    let buildingActiveRooms = 0;
    let buildingValidBeds = 0;
    let buildingOccupiedBeds = 0;
    let buildingVacantBeds = 0;
    let buildingUnavailableBeds = 0;
    let buildingInactiveBeds = 0;

    for (const floor of buildingFloors) {
      if (filter.floorId && floor.id !== filter.floorId) {
        continue;
      }

      const floorRooms = sortRoomsDeterministically(
        rooms.filter((r) => r.floorId === floor.id)
      );

      for (const room of floorRooms) {
        const roomSummary = computeRoomSummary({
          room,
          floor,
          building,
          beds,
          activeStayByBed,
          occupancyStatus: 'ready',
        });

        const bedModels = resolveBedViewModelsForRoom({
          room,
          floor,
          building,
          beds,
          activeStayByBed,
          occupancyStatus: 'ready',
        });

        const occupiedBedsCount = roomSummary.occupiedBeds ?? 0;
        const vacantBedsCount = roomSummary.availableBeds ?? 0;
        const unavailableBedsCount = roomSummary.unavailableBeds ?? 0;
        const inactiveBedsCount = roomSummary.inactiveBeds;
        const validBedsCount = occupiedBedsCount + vacantBedsCount;

        if (filter.roomFilter === 'has_vacant' && vacantBedsCount <= 0) {
          continue;
        }
        if (
          filter.roomFilter === 'fully_occupied' &&
          (validBedsCount === 0 || vacantBedsCount > 0)
        ) {
          continue;
        }
        if (
          filter.roomFilter === 'has_unavailable' &&
          unavailableBedsCount === 0 &&
          inactiveBedsCount === 0
        ) {
          continue;
        }

        const occupancyPercent =
          validBedsCount > 0
            ? Math.min(
                100,
                Math.max(0, Math.round((occupiedBedsCount * 100) / validBedsCount))
              )
            : 0;

        const bedItems: OccupancyBedItem[] = bedModels.map((model) => ({
          bedId: model.bed.id,
          bedLabel: model.bed.bedLabel,
          availabilityState: model.availabilityState,
          occupantName: model.activeStay?.tenantName ?? null,
        }));

        roomRows.push({
          roomId: room.id,
          roomLabel: room.roomLabel,
          roomIsActive: room.isActive,
          floorId: floor.id,
          floorLabel: floor.floorLabel,
          floorSortOrder: floor.sortOrder,
          floorIsActive: floor.isActive,
          buildingId: building.id,
          buildingName: building.name,
          buildingIsActive: building.isActive,
          totalBedsCount: roomSummary.totalBeds,
          validBedsCount,
          occupiedBedsCount,
          vacantBedsCount,
          unavailableBedsCount,
          inactiveBedsCount,
          occupancyPercent,
          beds: bedItems,
        });

        if (floor.isActive) {
          activeFloorIds.add(floor.id);
        }
        if (room.isActive) {
          buildingActiveRooms += 1;
        }
        buildingValidBeds += validBedsCount;
        buildingOccupiedBeds += occupiedBedsCount;
        buildingVacantBeds += vacantBedsCount;
        buildingUnavailableBeds += unavailableBedsCount;
        buildingInactiveBeds += inactiveBedsCount;
      }
    }

    if (
      buildingFloors.length > 0 ||
      !filter.floorId ||
      buildingActiveRooms > 0
    ) {
      const buildingOccupancyPercent =
        buildingValidBeds > 0
          ? Math.min(
              100,
              Math.max(
                0,
                Math.round((buildingOccupiedBeds * 100) / buildingValidBeds)
              )
            )
          : 0;

      buildingSummaries.push({
        buildingId: building.id,
        buildingName: building.name,
        buildingIsActive: building.isActive,
        activeFloorsCount: activeFloorIds.size,
        activeRoomsCount: buildingActiveRooms,
        validBedsCount: buildingValidBeds,
        occupiedBedsCount: buildingOccupiedBeds,
        vacantBedsCount: buildingVacantBeds,
        unavailableBedsCount: buildingUnavailableBeds,
        inactiveBedsCount: buildingInactiveBeds,
        occupancyPercent: buildingOccupancyPercent,
      });
    }
  }

  let totalValidBeds = 0;
  let totalOccupiedBeds = 0;
  let totalVacantBeds = 0;
  let totalUnavailableBeds = 0;
  let totalInactiveBeds = 0;

  for (const row of roomRows) {
    totalValidBeds += row.validBedsCount;
    totalOccupiedBeds += row.occupiedBedsCount;
    totalVacantBeds += row.vacantBedsCount;
    totalUnavailableBeds += row.unavailableBedsCount;
    totalInactiveBeds += row.inactiveBedsCount;
  }

  const totalOccupancyPercent =
    totalValidBeds > 0
      ? Math.min(
          100,
          Math.max(0, Math.round((totalOccupiedBeds * 100) / totalValidBeds))
        )
      : 0;

  return {
    totals: {
      buildingsCount: buildingSummaries.length,
      roomsCount: roomRows.length,
      validBedsCount: totalValidBeds,
      occupiedBedsCount: totalOccupiedBeds,
      vacantBedsCount: totalVacantBeds,
      unavailableBedsCount: totalUnavailableBeds,
      inactiveBedsCount: totalInactiveBeds,
      occupancyPercent: totalOccupancyPercent,
    },
    buildingSummaries,
    roomRows,
  };
}

function selectPrimaryStayAgreement(
  agreements: readonly ReportAgreementDbRow[]
): ReportAgreementDbRow | null {
  if (agreements.length === 0) {
    return null;
  }
  const priority: Record<RentAgreementStatus, number> = {
    active: 4,
    draft: 3,
    ended: 2,
    cancelled: 1,
  };
  const sorted = [...agreements].sort((a, b) => {
    const pDiff = priority[b.status] - priority[a.status];
    if (pDiff !== 0) return pDiff;
    return compareIsoDates(b.start_date, a.start_date);
  });
  return sorted[0] ?? null;
}

/**
 * REPORT D — ACTIVE TENANT / STAY REGISTER
 * Includes active stays only (`status === 'active'`), never historical/transferred/vacated stays.
 */
export function buildActiveTenantRegisterReport(params: {
  dataset: ReportsRawPropertyDataset;
  filter: ActiveTenantRegisterFilter;
  canViewPhone: boolean;
}): ActiveTenantRegisterReportResult {
  const { dataset, filter, canViewPhone } = params;
  const { propertyId } = dataset;

  const stayContextById = buildStayContextMap(dataset);
  const tenantById = new Map(
    dataset.tenants
      .filter((t) => t.property_id === propertyId)
      .map((t) => [t.id, t])
  );

  const agreementsByStay = new Map<string, ReportAgreementDbRow[]>();
  for (const agr of dataset.agreements) {
    if (agr.property_id !== propertyId) {
      continue;
    }
    const bucket = agreementsByStay.get(agr.stay_id) ?? [];
    bucket.push(agr);
    agreementsByStay.set(agr.stay_id, bucket);
  }

  const rows: ActiveTenantRegisterRow[] = [];
  let withActiveAgreementCount = 0;
  let withDraftAgreementCount = 0;
  let withoutAgreementCount = 0;

  for (const stay of dataset.stays) {
    if (stay.property_id !== propertyId || stay.status !== 'active') {
      continue;
    }

    const stayContext = stayContextById.get(stay.id);
    if (!matchesLocationFilter(stayContext, filter.buildingId, filter.floorId)) {
      continue;
    }

    const tenant = tenantById.get(stay.tenant_id);
    const tenantName = tenant?.full_name ?? 'Assigned Tenant';
    const tenantPhoneE164 = canViewPhone ? (tenant?.phone_e164 ?? null) : null;

    const stayAgreements = agreementsByStay.get(stay.id) ?? [];
    const primaryAgreement = selectPrimaryStayAgreement(stayAgreements);
    const agreementStatus: RentAgreementStatus | 'none' =
      primaryAgreement?.status ?? 'none';

    if (
      filter.agreementStatus === 'active' &&
      agreementStatus !== 'active'
    ) {
      continue;
    }
    if (filter.agreementStatus === 'draft' && agreementStatus !== 'draft') {
      continue;
    }
    if (
      filter.agreementStatus === 'no_agreement' &&
      (agreementStatus === 'active' || agreementStatus === 'draft')
    ) {
      continue;
    }

    const locationLabel = stayContext?.locationLabel ?? 'Assigned Bed';
    if (
      !matchesSearchQuery(filter.tenantQuery, [
        tenantName,
        locationLabel,
        canViewPhone ? tenantPhoneE164 : null,
        primaryAgreement?.agreement_number,
      ])
    ) {
      continue;
    }

    if (agreementStatus === 'active') {
      withActiveAgreementCount += 1;
    } else if (agreementStatus === 'draft') {
      withDraftAgreementCount += 1;
    } else {
      withoutAgreementCount += 1;
    }

    rows.push({
      stayId: stay.id,
      tenantId: stay.tenant_id,
      tenantName,
      tenantPhoneE164,
      buildingId: stayContext?.buildingId ?? null,
      buildingName: stayContext?.buildingName ?? '—',
      floorId: stayContext?.floorId ?? null,
      floorLabel: stayContext?.floorLabel ?? '—',
      roomId: stayContext?.roomId ?? null,
      roomLabel: stayContext?.roomLabel ?? '—',
      bedId: stay.bed_id,
      bedLabel: stayContext?.bedLabel ?? '—',
      locationLabel,
      checkInDate: stay.check_in_date,
      checkInDateLabel: formatIsoDateToIndian(stay.check_in_date),
      stayStatus: stay.status,
      agreementStatus,
      agreementBillingCycle: primaryAgreement?.billing_cycle ?? null,
      agreementNumber: primaryAgreement?.agreement_number ?? null,
    });
  }

  rows.sort((a, b) => {
    const locCmp = a.locationLabel.localeCompare(b.locationLabel, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
    if (locCmp !== 0) return locCmp;
    return a.tenantName.localeCompare(b.tenantName);
  });

  return {
    rows,
    activeStaysCount: rows.length,
    withActiveAgreementCount,
    withDraftAgreementCount,
    withoutAgreementCount,
  };
}

/**
 * REPORT E — SECURITY DEPOSIT REGISTER
 * Reuses accepted `computeDepositBalanceSummary` directly.
 */
export function buildSecurityDepositRegisterReport(params: {
  dataset: ReportsRawPropertyDataset;
  filter: SecurityDepositRegisterFilter;
}): {
  ok: true;
  report: SecurityDepositRegisterReportResult;
} | {
  ok: false;
  error: string;
} {
  const { dataset, filter } = params;
  const { propertyId } = dataset;

  const rangeCheck = validateReportDateRange(filter.startDate, filter.endDate);
  if (!rangeCheck.ok) {
    return { ok: false, error: rangeCheck.error };
  }

  const stayContextById = buildStayContextMap(dataset);
  const tenantById = new Map(
    dataset.tenants
      .filter((t) => t.property_id === propertyId)
      .map((t) => [t.id, t])
  );

  const txnsByDeposit = new Map<
    string,
    typeof dataset.depositTransactions
  >();
  for (const txn of dataset.depositTransactions) {
    if (txn.property_id !== propertyId) {
      continue;
    }
    const bucket = txnsByDeposit.get(txn.deposit_id) ?? [];
    bucket.push(txn);
    txnsByDeposit.set(txn.deposit_id, bucket);
  }

  const rows: SecurityDepositRegisterRow[] = [];
  let openCount = 0;
  let settledCount = 0;
  const expectedAmounts: number[] = [];
  const receiptAmounts: number[] = [];
  const deductionAmounts: number[] = [];
  const refundAmounts: number[] = [];
  const heldAmounts: number[] = [];
  const remainingCollectAmounts: number[] = [];

  for (const deposit of dataset.deposits) {
    if (deposit.property_id !== propertyId) {
      continue;
    }
    if (filter.status && filter.status !== 'all' && deposit.status !== filter.status) {
      continue;
    }

    const stayContext = stayContextById.get(deposit.stay_id);
    if (!matchesLocationFilter(stayContext, filter.buildingId, filter.floorId)) {
      continue;
    }

    const tenant = tenantById.get(deposit.tenant_id);
    const tenantName = tenant?.full_name ?? 'Resident';
    const stayLabel = stayContext?.locationLabel ?? 'Stay Record';

    if (
      !matchesSearchQuery(filter.tenantQuery, [
        tenantName,
        stayLabel,
        deposit.status,
      ])
    ) {
      continue;
    }

    const rawTxns = txnsByDeposit.get(deposit.id) ?? [];
    const balanceSummary = computeDepositBalanceSummary({
      deposit: {
        id: deposit.id,
        status: deposit.status,
        expectedAmountPaise: deposit.expected_amount_paise,
      },
      transactions: rawTxns.map((t) => ({
        depositId: t.deposit_id,
        transactionType: t.transaction_type,
        amountPaise: t.amount_paise,
        status: t.status,
      })),
    });

    let latestTransactionDate: string | null = null;
    for (const t of rawTxns) {
      if (t.status !== 'posted' || !isValidIsoDate(t.transaction_date)) {
        continue;
      }
      if (
        latestTransactionDate === null ||
        compareIsoDates(t.transaction_date, latestTransactionDate) > 0
      ) {
        latestTransactionDate = t.transaction_date;
      }
    }

    const createdDate = isoDateFromTimestampIst(deposit.created_at);
    const settledDate = isoDateFromTimestampIst(deposit.settled_at);
    const relevantDate =
      (deposit.status === 'settled' ? settledDate : null) ??
      latestTransactionDate ??
      createdDate ??
      getMonthStartIso(getTodayIndianIsoDate());

    if (
      rangeCheck.startDate !== null &&
      compareIsoDates(relevantDate, rangeCheck.startDate) < 0
    ) {
      continue;
    }
    if (
      rangeCheck.endDate !== null &&
      compareIsoDates(relevantDate, rangeCheck.endDate) > 0
    ) {
      continue;
    }

    if (deposit.status === 'open') {
      openCount += 1;
    } else {
      settledCount += 1;
    }

    if (deposit.expected_amount_paise !== null) {
      expectedAmounts.push(deposit.expected_amount_paise);
    }
    receiptAmounts.push(balanceSummary.receiptTotalPaise);
    deductionAmounts.push(balanceSummary.deductionTotalPaise);
    refundAmounts.push(balanceSummary.refundTotalPaise);
    heldAmounts.push(balanceSummary.heldBalancePaise);
    if (
      balanceSummary.remainingToCollectPaise !== null &&
      balanceSummary.remainingToCollectPaise > 0
    ) {
      remainingCollectAmounts.push(balanceSummary.remainingToCollectPaise);
    }

    rows.push({
      depositId: deposit.id,
      tenantId: deposit.tenant_id,
      tenantName,
      stayId: deposit.stay_id,
      stayLabel,
      stayStatus: stayContext?.stayStatus ?? null,
      buildingId: stayContext?.buildingId ?? null,
      floorId: stayContext?.floorId ?? null,
      status: deposit.status,
      expectedAmountPaise: deposit.expected_amount_paise,
      receiptTotalPaise: balanceSummary.receiptTotalPaise,
      deductionTotalPaise: balanceSummary.deductionTotalPaise,
      refundTotalPaise: balanceSummary.refundTotalPaise,
      heldBalancePaise: balanceSummary.heldBalancePaise,
      remainingToCollectPaise: balanceSummary.remainingToCollectPaise,
      reversedTransactionCount: balanceSummary.reversedTransactionCount,
      postedTransactionCount:
        balanceSummary.postedReceiptCount +
        balanceSummary.postedDeductionCount +
        balanceSummary.postedRefundCount,
      relevantDate,
      relevantDateLabel: formatIsoDateToIndian(relevantDate),
      settledDateLabel: settledDate ? formatIsoDateToIndian(settledDate) : null,
      latestTransactionDate,
      balanceSummary,
    });
  }

  rows.sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'open' ? -1 : 1;
    }
    const dateCmp = compareIsoDates(b.relevantDate, a.relevantDate);
    if (dateCmp !== 0) return dateCmp;
    return a.tenantName.localeCompare(b.tenantName);
  });

  return {
    ok: true,
    report: {
      rows,
      openCount,
      settledCount,
      totalDepositsCount: rows.length,
      totalExpectedPaise: addPaiseSafe(expectedAmounts),
      totalReceiptsPaise: addPaiseSafe(receiptAmounts),
      totalDeductionsPaise: addPaiseSafe(deductionAmounts),
      totalRefundsPaise: addPaiseSafe(refundAmounts),
      totalHeldBalancePaise: addPaiseSafe(heldAmounts),
      totalRemainingToCollectPaise: addPaiseSafe(remainingCollectAmounts),
    },
  };
}
