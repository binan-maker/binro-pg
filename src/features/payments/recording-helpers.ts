import {
  addPaiseSafe,
  buildFifoAllocationPlan,
  computePeriodAllocationSummary,
  type FifoAllocationPlan,
  formatPaiseForInput,
  formatPaiseInr,
  parseRupeesToPaise,
  type PeriodAllocationSummary,
  subtractPaiseNonNegativeSafe,
} from '@/features/financial';
import { compareIsoDates } from '@/features/rent/dates';
import type {
  BedRecord,
  BuildingRecord,
  FloorRecord,
  RoomRecord,
} from '@/features/structure/types';
import type {
  PaymentAllocationStatus,
  PaymentStatus,
  TenantStayStatus,
} from '@/lib/supabase/types';
import type { SemanticTone } from '@/types/common';
import { formatIsoDateToIndian } from '@/utils/format';

import type {
  PaymentAllocationRequestInput,
  PaymentMethodRecord,
  PaymentStayContextDbRow,
  PersistedPayment,
  PersistedPaymentAllocation,
  PersistedPaymentBillingPeriod,
} from './types';

export interface EligiblePeriodDraftRow {
  period: PersistedPaymentBillingPeriod;
  calculatedAmountPaise: number;
  alreadyAllocatedPaise: number;
  remainingDuePaise: number;
  draftInput: string;
  draftAmountPaise: number | null;
  inputError: string | null;
  remainingAfterDraftPaise: number | null;
}

export interface PeriodEligibilityBreakdown {
  eligiblePeriods: EligiblePeriodDraftRow[];
  settledCalculatedPeriodCount: number;
  supersededPeriodCount: number;
  blockedByExistingPaymentPairCount: number;
  totalRemainingDuePaise: number;
}

export interface DraftPaymentAllocationSummary {
  paymentAmountPaise: number | null;
  paymentAmountError: string | null;
  totalAllocatedPaise: number;
  remainingUnallocatedPaise: number | null;
  exceedsPaymentAmount: boolean;
  exceedsMessage: string | null;
  hasPeriodInputErrors: boolean;
  selectedPeriodCount: number;
  allocationRequests: PaymentAllocationRequestInput[];
}

export function buildEligiblePeriodRows(params: {
  periods: readonly PersistedPaymentBillingPeriod[];
  existingAllocations: readonly PersistedPaymentAllocation[];
  draftInputsByPeriodId: Readonly<Record<string, string>>;
  stayId?: string | null;
  propertyId?: string | null;
  excludePaymentId?: string | null;
  stayPeriodSummaries?: readonly PeriodAllocationSummary[];
}): PeriodEligibilityBreakdown {
  const activeAllocatedPeriodIdsForPayment = new Set<string>();
  if (params.excludePaymentId) {
    for (const alloc of params.existingAllocations) {
      if (
        alloc.status === 'active' &&
        alloc.paymentId === params.excludePaymentId
      ) {
        activeAllocatedPeriodIdsForPayment.add(alloc.billingPeriodId);
      }
    }
  }

  const staySummaryByPeriodId = new Map<string, PeriodAllocationSummary>();
  if (params.stayPeriodSummaries) {
    for (const ps of params.stayPeriodSummaries) {
      staySummaryByPeriodId.set(ps.periodId, ps);
    }
  }

  let settledCalculatedPeriodCount = 0;
  let supersededPeriodCount = 0;
  let blockedByExistingPaymentPairCount = 0;

  const eligibleRaw: {
    period: PersistedPaymentBillingPeriod;
    alreadyAllocatedPaise: number;
    remainingDuePaise: number;
  }[] = [];

  for (const period of params.periods) {
    if (params.propertyId && period.propertyId !== params.propertyId) {
      continue;
    }
    if (params.stayId && period.stayId !== params.stayId) {
      continue;
    }
    if (period.status !== 'calculated') {
      supersededPeriodCount += 1;
      continue;
    }

    const summary =
      staySummaryByPeriodId.get(period.id) ??
      computePeriodAllocationSummary(period, params.existingAllocations);
    const remainingDuePaise = summary.remainingDuePaise ?? 0;

    if (remainingDuePaise <= 0) {
      settledCalculatedPeriodCount += 1;
      continue;
    }

    if (activeAllocatedPeriodIdsForPayment.has(period.id)) {
      blockedByExistingPaymentPairCount += 1;
      continue;
    }

    eligibleRaw.push({
      period,
      alreadyAllocatedPaise: summary.allocatedPaise ?? 0,
      remainingDuePaise,
    });
  }

  eligibleRaw.sort((a, b) => {
    const startDiff = compareIsoDates(
      a.period.periodStart,
      b.period.periodStart
    );
    if (startDiff !== 0) {
      return startDiff;
    }
    const dueDiff = compareIsoDates(a.period.dueDate, b.period.dueDate);
    if (dueDiff !== 0) {
      return dueDiff;
    }
    return a.period.id.localeCompare(b.period.id);
  });

  const remainingDueList: number[] = [];
  const eligiblePeriods: EligiblePeriodDraftRow[] = eligibleRaw.map((entry) => {
    remainingDueList.push(entry.remainingDuePaise);
    const rawDraft = params.draftInputsByPeriodId[entry.period.id] ?? '';
    const trimmed = rawDraft.trim();

    if (!trimmed) {
      return {
        period: entry.period,
        calculatedAmountPaise: entry.period.calculatedAmountPaise,
        alreadyAllocatedPaise: entry.alreadyAllocatedPaise,
        remainingDuePaise: entry.remainingDuePaise,
        draftInput: rawDraft,
        draftAmountPaise: 0,
        inputError: null,
        remainingAfterDraftPaise: entry.remainingDuePaise,
      };
    }

    const parsed = parseRupeesToPaise(rawDraft, {
      allowZero: false,
      fieldLabel: 'Allocation amount',
    });

    if (!parsed.ok) {
      return {
        period: entry.period,
        calculatedAmountPaise: entry.period.calculatedAmountPaise,
        alreadyAllocatedPaise: entry.alreadyAllocatedPaise,
        remainingDuePaise: entry.remainingDuePaise,
        draftInput: rawDraft,
        draftAmountPaise: null,
        inputError: parsed.error,
        remainingAfterDraftPaise: null,
      };
    }

    if (BigInt(parsed.paise) > BigInt(entry.remainingDuePaise)) {
      return {
        period: entry.period,
        calculatedAmountPaise: entry.period.calculatedAmountPaise,
        alreadyAllocatedPaise: entry.alreadyAllocatedPaise,
        remainingDuePaise: entry.remainingDuePaise,
        draftInput: rawDraft,
        draftAmountPaise: parsed.paise,
        inputError: `Exceeds period outstanding (${formatPaiseInr(entry.remainingDuePaise)}).`,
        remainingAfterDraftPaise: null,
      };
    }

    return {
      period: entry.period,
      calculatedAmountPaise: entry.period.calculatedAmountPaise,
      alreadyAllocatedPaise: entry.alreadyAllocatedPaise,
      remainingDuePaise: entry.remainingDuePaise,
      draftInput: rawDraft,
      draftAmountPaise: parsed.paise,
      inputError: null,
      remainingAfterDraftPaise: subtractPaiseNonNegativeSafe(
        entry.remainingDuePaise,
        parsed.paise
      ),
    };
  });

  return {
    eligiblePeriods,
    settledCalculatedPeriodCount,
    supersededPeriodCount,
    blockedByExistingPaymentPairCount,
    totalRemainingDuePaise: addPaiseSafe(remainingDueList),
  };
}

export function computeDraftPaymentAllocationTotals(params: {
  paymentAmountInput: string;
  periodRows: readonly EligiblePeriodDraftRow[];
}): DraftPaymentAllocationSummary {
  const paymentTrimmed = params.paymentAmountInput.trim();
  let paymentAmountPaise: number | null = null;
  let paymentAmountError: string | null = null;

  if (paymentTrimmed.length > 0) {
    const parsedPayment = parseRupeesToPaise(params.paymentAmountInput, {
      allowZero: false,
      fieldLabel: 'Payment amount',
    });
    if (parsedPayment.ok) {
      paymentAmountPaise = parsedPayment.paise;
    } else {
      paymentAmountError = parsedPayment.error;
    }
  }

  const validPositiveAmounts: number[] = [];
  const allocationRequests: PaymentAllocationRequestInput[] = [];
  let hasPeriodInputErrors = false;

  for (const row of params.periodRows) {
    if (row.inputError) {
      hasPeriodInputErrors = true;
    }
    if (row.draftAmountPaise !== null && row.draftAmountPaise > 0) {
      validPositiveAmounts.push(row.draftAmountPaise);
      allocationRequests.push({
        billingPeriodId: row.period.id,
        amountPaise: row.draftAmountPaise,
      });
    }
  }

  let totalAllocatedPaise = 0;
  try {
    totalAllocatedPaise = addPaiseSafe(validPositiveAmounts);
  } catch {
    hasPeriodInputErrors = true;
  }

  if (paymentAmountPaise === null) {
    return {
      paymentAmountPaise: null,
      paymentAmountError,
      totalAllocatedPaise,
      remainingUnallocatedPaise: null,
      exceedsPaymentAmount: false,
      exceedsMessage: null,
      hasPeriodInputErrors,
      selectedPeriodCount: allocationRequests.length,
      allocationRequests,
    };
  }

  const exceedsPaymentAmount =
    BigInt(totalAllocatedPaise) > BigInt(paymentAmountPaise);
  const exceedsMessage = exceedsPaymentAmount
    ? `Allocated total (${formatPaiseInr(totalAllocatedPaise)}) exceeds payment amount (${formatPaiseInr(paymentAmountPaise)}).`
    : null;

  const remainingUnallocatedPaise = exceedsPaymentAmount
    ? 0
    : subtractPaiseNonNegativeSafe(paymentAmountPaise, totalAllocatedPaise);

  return {
    paymentAmountPaise,
    paymentAmountError,
    totalAllocatedPaise,
    remainingUnallocatedPaise,
    exceedsPaymentAmount,
    exceedsMessage,
    hasPeriodInputErrors,
    selectedPeriodCount: allocationRequests.length,
    allocationRequests,
  };
}

export function computeFillPeriodInput(params: {
  paymentAmountPaise: number | null;
  targetPeriodId: string;
  periodRows: readonly EligiblePeriodDraftRow[];
}): string {
  if (params.paymentAmountPaise === null || params.paymentAmountPaise <= 0) {
    return '';
  }

  const targetRow = params.periodRows.find(
    (row) => row.period.id === params.targetPeriodId
  );
  if (!targetRow || targetRow.remainingDuePaise <= 0) {
    return '';
  }

  const otherAmounts: number[] = [];
  for (const row of params.periodRows) {
    if (
      row.period.id !== params.targetPeriodId &&
      row.draftAmountPaise !== null &&
      row.draftAmountPaise > 0
    ) {
      otherAmounts.push(row.draftAmountPaise);
    }
  }

  let otherAllocatedPaise = 0;
  try {
    otherAllocatedPaise = addPaiseSafe(otherAmounts);
  } catch {
    return '';
  }

  const remainingPaymentPaise = subtractPaiseNonNegativeSafe(
    params.paymentAmountPaise,
    otherAllocatedPaise
  );

  const fillBig =
    BigInt(remainingPaymentPaise) < BigInt(targetRow.remainingDuePaise)
      ? BigInt(remainingPaymentPaise)
      : BigInt(targetRow.remainingDuePaise);

  const fillPaise = Number(fillBig);
  return fillPaise > 0 ? formatPaiseForInput(fillPaise) : '';
}

export function applyFifoSuggestionInputs(params: {
  paymentAmountPaise: number;
  stayId: string;
  propertyId: string;
  periods: readonly PersistedPaymentBillingPeriod[];
  existingAllocations: readonly PersistedPaymentAllocation[];
}): {
  inputsByPeriodId: Record<string, string>;
  plan: FifoAllocationPlan;
} {
  const plan = buildFifoAllocationPlan({
    availablePaise: params.paymentAmountPaise,
    stayId: params.stayId,
    propertyId: params.propertyId,
    periods: params.periods,
    existingAllocations: params.existingAllocations,
  });

  const inputsByPeriodId: Record<string, string> = {};
  for (const item of plan.items) {
    inputsByPeriodId[item.billingPeriodId] = formatPaiseForInput(
      item.suggestedAmountPaise
    );
  }

  return { inputsByPeriodId, plan };
}

export function computeMaxAllocatablePaise(
  availablePaise: number,
  periodRemainingDuePaise: number
): number {
  if (availablePaise <= 0 || periodRemainingDuePaise <= 0) {
    return 0;
  }
  const availBig = BigInt(availablePaise);
  const dueBig = BigInt(periodRemainingDuePaise);
  return Number(availBig < dueBig ? availBig : dueBig);
}

export function formatBillingPeriodRangeLabel(
  periodStart: string,
  periodEndExclusive: string
): string {
  return `${formatIsoDateToIndian(periodStart)} → ${formatIsoDateToIndian(periodEndExclusive)}`;
}

export function buildBedLocationLabelMap(params: {
  propertyId: string | null;
  buildings: readonly BuildingRecord[];
  floors: readonly FloorRecord[];
  rooms: readonly RoomRecord[];
  beds: readonly BedRecord[];
}): Map<string, string> {
  const map = new Map<string, string>();
  if (!params.propertyId) {
    return map;
  }

  const buildingNameById = new Map<string, string>();
  for (const b of params.buildings) {
    if (b.propertyId === params.propertyId) {
      buildingNameById.set(b.id, b.name);
    }
  }

  const floorById = new Map<string, FloorRecord>();
  for (const f of params.floors) {
    if (f.propertyId === params.propertyId) {
      floorById.set(f.id, f);
    }
  }

  const roomById = new Map<string, RoomRecord>();
  for (const r of params.rooms) {
    if (r.propertyId === params.propertyId) {
      roomById.set(r.id, r);
    }
  }

  for (const bed of params.beds) {
    if (bed.propertyId !== params.propertyId) {
      continue;
    }
    const room = roomById.get(bed.roomId);
    const floor = room ? floorById.get(room.floorId) : undefined;
    const buildingName = floor ? buildingNameById.get(floor.buildingId) : undefined;
    if (room && floor && buildingName) {
      map.set(
        bed.id,
        `${buildingName} · ${floor.floorLabel} · Room ${room.roomLabel} · ${bed.bedLabel}`
      );
    } else if (room) {
      map.set(bed.id, `Room ${room.roomLabel} · ${bed.bedLabel}`);
    } else {
      map.set(bed.id, bed.bedLabel);
    }
  }

  return map;
}

export function formatStayDescriptor(
  stay: PaymentStayContextDbRow,
  bedLocationMap?: ReadonlyMap<string, string>
): string {
  const location = bedLocationMap?.get(stay.bed_id);
  const statusLabel =
    stay.status === 'active'
      ? 'Active'
      : stay.status === 'transferred'
        ? 'Transferred'
        : 'Vacated';
  const dateRange = stay.check_out_date
    ? `${formatIsoDateToIndian(stay.check_in_date)} → ${formatIsoDateToIndian(stay.check_out_date)}`
    : `Checked in ${formatIsoDateToIndian(stay.check_in_date)}`;

  if (location) {
    return `${statusLabel} · ${location} (${dateRange})`;
  }
  return `${statusLabel} Stay (${dateRange})`;
}

export function resolveSelectedPaymentMethod(
  activeMethods: readonly PaymentMethodRecord[],
  selectedCode: string
): PaymentMethodRecord | null {
  return activeMethods.find((m) => m.code === selectedCode) ?? null;
}

export function getPaymentStatusBadge(status: PaymentStatus): {
  label: string;
  tone: SemanticTone;
} {
  if (status === 'posted') {
    return { label: 'POSTED', tone: 'success' };
  }
  return { label: 'REVERSED', tone: 'warning' };
}

export function getAllocationStatusBadge(status: PaymentAllocationStatus): {
  label: string;
  tone: SemanticTone;
} {
  if (status === 'active') {
    return { label: 'ACTIVE', tone: 'success' };
  }
  return { label: 'REVERSED', tone: 'warning' };
}

export function getStayBadgeConfigForPayment(
  status: TenantStayStatus | null
): {
  label: string;
  tone: SemanticTone;
} {
  switch (status) {
    case 'active':
      return { label: 'Active Stay', tone: 'success' };
    case 'transferred':
      return { label: 'Transferred Stay', tone: 'info' };
    case 'vacated':
      return { label: 'Vacated Stay', tone: 'neutral' };
    default:
      return { label: 'Stay', tone: 'neutral' };
  }
}

export function filterEligibleAdvanceAllocationPeriods(params: {
  payment: PersistedPayment;
  periods: readonly PersistedPaymentBillingPeriod[];
  existingAllocations: readonly PersistedPaymentAllocation[];
  stayPeriodSummaries?: readonly PeriodAllocationSummary[];
}): {
  eligiblePeriods: EligiblePeriodDraftRow[];
  blockedByExistingPairPeriods: PersistedPaymentBillingPeriod[];
  supersededCount: number;
  settledCount: number;
} {
  const breakdown = buildEligiblePeriodRows({
    periods: params.periods,
    existingAllocations: params.existingAllocations,
    draftInputsByPeriodId: {},
    stayId: params.payment.stayId,
    propertyId: params.payment.propertyId,
    excludePaymentId: params.payment.id,
    stayPeriodSummaries: params.stayPeriodSummaries,
  });

  const activePairPeriodIds = new Set(
    params.existingAllocations
      .filter(
        (a) =>
          a.status === 'active' &&
          a.paymentId === params.payment.id
      )
      .map((a) => a.billingPeriodId)
  );

  const staySummaryByPeriodId = new Map<string, PeriodAllocationSummary>();
  if (params.stayPeriodSummaries) {
    for (const ps of params.stayPeriodSummaries) {
      staySummaryByPeriodId.set(ps.periodId, ps);
    }
  }

  const blockedByExistingPairPeriods = params.periods.filter((period) => {
    if (
      period.status !== 'calculated' ||
      period.stayId !== params.payment.stayId ||
      period.propertyId !== params.payment.propertyId
    ) {
      return false;
    }
    if (!activePairPeriodIds.has(period.id)) {
      return false;
    }
    const summary =
      staySummaryByPeriodId.get(period.id) ??
      computePeriodAllocationSummary(period, params.existingAllocations);
    return (summary.remainingDuePaise ?? 0) > 0;
  });

  return {
    eligiblePeriods: breakdown.eligiblePeriods,
    blockedByExistingPairPeriods,
    supersededCount: breakdown.supersededPeriodCount,
    settledCount: breakdown.settledCalculatedPeriodCount,
  };
}
