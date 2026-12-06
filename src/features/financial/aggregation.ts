import { compareIsoDates } from '@/features/rent/dates';

import { addPaiseSafe, subtractPaiseNonNegativeSafe } from './paise';
import type {
  AggregatableBillingPeriod,
  AgreementBillingSummary,
  BillingPeriodAllocationLike,
  PeriodAllocationSummary,
  ScheduleComparisonResult,
  ScheduleComparisonTargetRow,
  TermSliceRecord,
} from './types';

/**
 * Pure integer-paise sum of calculated (non-superseded) billing periods.
 */
export function sumCalculatedBillingPeriodsPaise(
  periods: readonly Pick<AggregatableBillingPeriod, 'status' | 'calculatedAmountPaise'>[]
): number {
  const calculatedAmounts: number[] = [];
  for (const period of periods) {
    if (period.status === 'calculated') {
      calculatedAmounts.push(period.calculatedAmountPaise);
    }
  }
  return addPaiseSafe(calculatedAmounts);
}

/**
 * Computes paid/remaining figures ONLY when authoritative allocation rows are provided.
 * When `allocations` is undefined, returns null allocation/remaining fields so UI
 * never fabricates collected or due figures.
 */
export function computePeriodAllocationSummary(
  period: Pick<AggregatableBillingPeriod, 'id' | 'calculatedAmountPaise'>,
  allocations?: readonly BillingPeriodAllocationLike[]
): PeriodAllocationSummary {
  if (!allocations) {
    return {
      periodId: period.id,
      calculatedAmountPaise: period.calculatedAmountPaise,
      hasAllocationData: false,
      allocatedPaise: null,
      remainingDuePaise: null,
    };
  }

  const periodActiveAllocations: number[] = [];
  for (const alloc of allocations) {
    if (alloc.status === 'active' && alloc.billingPeriodId === period.id) {
      periodActiveAllocations.push(alloc.amountPaise);
    }
  }

  const allocatedPaise = addPaiseSafe(periodActiveAllocations);
  return {
    periodId: period.id,
    calculatedAmountPaise: period.calculatedAmountPaise,
    hasAllocationData: true,
    allocatedPaise,
    remainingDuePaise: subtractPaiseNonNegativeSafe(
      period.calculatedAmountPaise,
      allocatedPaise
    ),
  };
}

/**
 * Aggregates calculated vs superseded period counts, total calculated paise,
 * total occupied days, and optional allocation totals when explicit allocations exist.
 */
export function summarizeAgreementBilling(
  periods: readonly AggregatableBillingPeriod[],
  allocations?: readonly BillingPeriodAllocationLike[]
): AgreementBillingSummary {
  let calculatedPeriodCount = 0;
  let supersededPeriodCount = 0;
  let totalOccupiedDays = 0;
  let coveredStartDate: string | null = null;
  let coveredEndExclusive: string | null = null;

  const calculatedAmounts: number[] = [];
  const calculatedPeriodIds = new Set<string>();

  for (const period of periods) {
    if (period.status === 'superseded') {
      supersededPeriodCount += 1;
      continue;
    }

    calculatedPeriodCount += 1;
    calculatedPeriodIds.add(period.id);
    calculatedAmounts.push(period.calculatedAmountPaise);
    totalOccupiedDays += period.occupiedDays;

    if (
      coveredStartDate === null ||
      compareIsoDates(period.periodStart, coveredStartDate) < 0
    ) {
      coveredStartDate = period.periodStart;
    }
    if (
      coveredEndExclusive === null ||
      compareIsoDates(period.periodEndExclusive, coveredEndExclusive) > 0
    ) {
      coveredEndExclusive = period.periodEndExclusive;
    }
  }

  const totalCalculatedPaise = addPaiseSafe(calculatedAmounts);

  if (!allocations) {
    return {
      calculatedPeriodCount,
      supersededPeriodCount,
      totalCalculatedPaise,
      totalOccupiedDays,
      coveredStartDate,
      coveredEndExclusive,
      hasAllocationData: false,
      totalAllocatedPaise: null,
      totalRemainingDuePaise: null,
    };
  }

  const activeAllocations: number[] = [];
  for (const alloc of allocations) {
    if (
      alloc.status === 'active' &&
      calculatedPeriodIds.has(alloc.billingPeriodId)
    ) {
      activeAllocations.push(alloc.amountPaise);
    }
  }

  const totalAllocatedPaise = addPaiseSafe(activeAllocations);

  return {
    calculatedPeriodCount,
    supersededPeriodCount,
    totalCalculatedPaise,
    totalOccupiedDays,
    coveredStartDate,
    coveredEndExclusive,
    hasAllocationData: true,
    totalAllocatedPaise,
    totalRemainingDuePaise: subtractPaiseNonNegativeSafe(
      totalCalculatedPaise,
      totalAllocatedPaise
    ),
  };
}

function slicesEqual(
  left: readonly TermSliceRecord[],
  right: readonly TermSliceRecord[]
): boolean {
  if (left.length !== right.length) {
    return false;
  }

  for (let i = 0; i < left.length; i += 1) {
    const a = left[i];
    const b = right[i];
    if (
      a.effectiveFrom !== b.effectiveFrom ||
      a.sliceStart !== b.sliceStart ||
      a.sliceEndExclusive !== b.sliceEndExclusive ||
      a.days !== b.days ||
      a.rentAmountPaise !== b.rentAmountPaise ||
      a.exactNumeratorPaise !== b.exactNumeratorPaise
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Compares a target rent schedule preview against persisted `calculated` billing periods.
 * Used both to detect out-of-date billing schedules in UI and to reconcile ambiguous
 * network outcomes after calling `generate_rent_billing_periods`.
 */
export function compareSchedulePreviewToPersisted(
  previewPeriods: readonly ScheduleComparisonTargetRow[],
  persistedPeriods: readonly AggregatableBillingPeriod[]
): ScheduleComparisonResult {
  const persistedActiveByStart = new Map<string, AggregatableBillingPeriod>();
  for (const p of persistedPeriods) {
    if (p.status === 'calculated') {
      persistedActiveByStart.set(p.periodStart, p);
    }
  }

  const previewStarts = new Set<string>();
  const missingPeriodStarts: string[] = [];
  const mismatchedPeriodStarts: string[] = [];

  for (const preview of previewPeriods) {
    previewStarts.add(preview.periodStart);
    const saved = persistedActiveByStart.get(preview.periodStart);
    if (!saved) {
      missingPeriodStarts.push(preview.periodStart);
      continue;
    }

    const isSame =
      saved.periodEndExclusive === preview.periodEndExclusive &&
      saved.dueDate === preview.dueDate &&
      saved.occupiedDays === preview.occupiedDays &&
      saved.denominatorDays === preview.denominatorDays &&
      saved.calculatedAmountPaise === preview.calculatedAmountPaise &&
      slicesEqual(saved.termSlices, preview.termSlices);

    if (!isSame) {
      mismatchedPeriodStarts.push(preview.periodStart);
    }
  }

  const extraPersistedStarts: string[] = [];
  for (const start of persistedActiveByStart.keys()) {
    if (!previewStarts.has(start)) {
      extraPersistedStarts.push(start);
    }
  }

  missingPeriodStarts.sort();
  mismatchedPeriodStarts.sort();
  extraPersistedStarts.sort();

  return {
    matches:
      missingPeriodStarts.length === 0 &&
      mismatchedPeriodStarts.length === 0 &&
      extraPersistedStarts.length === 0,
    previewCount: previewPeriods.length,
    persistedCalculatedCount: persistedActiveByStart.size,
    missingPeriodStarts,
    mismatchedPeriodStarts,
    extraPersistedStarts,
  };
}
