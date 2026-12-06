import { compareIsoDates } from '@/features/rent/dates';

import { computePeriodAllocationSummary } from './aggregation';
import { addPaiseSafe, subtractPaiseNonNegativeSafe } from './paise';
import type {
  FifoAllocationPeriodInput,
  FifoAllocationPlan,
  FifoAllocationPlanItem,
  PaymentAllocationSummary,
  PaymentLikeForSummary,
  PaymentScopedAllocationLike,
  PeriodAllocationSummary,
  StayFinancialSummary,
} from './types';

function assertSafeNonNegativeInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer.`);
  }
}

function assertSafePositiveInt(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive safe integer.`);
  }
}

/**
 * Computes allocated vs unallocated advance balance for a single payment
 * using pure integer paise arithmetic.
 *
 * Conservation guarantee for posted payments:
 *   `activeAllocatedPaise + unallocatedPaise === payment.amountPaise`
 * Reversed payments never carry unallocated advance credit (`unallocatedPaise === 0`).
 */
export function computePaymentAllocationSummary(
  payment: PaymentLikeForSummary,
  allocations: readonly PaymentScopedAllocationLike[]
): PaymentAllocationSummary {
  assertSafePositiveInt(payment.amountPaise, 'Payment amount');

  const activeAmounts: number[] = [];
  const reversedAmounts: number[] = [];

  for (const alloc of allocations) {
    if (alloc.paymentId !== payment.id) {
      continue;
    }
    if (
      payment.propertyId !== undefined &&
      alloc.propertyId !== undefined &&
      alloc.propertyId !== payment.propertyId
    ) {
      continue;
    }
    if (
      payment.stayId !== undefined &&
      alloc.stayId !== undefined &&
      alloc.stayId !== payment.stayId
    ) {
      continue;
    }

    assertSafePositiveInt(alloc.amountPaise, 'Allocation amount');

    if (alloc.status === 'active') {
      activeAmounts.push(alloc.amountPaise);
    } else if (alloc.status === 'reversed') {
      reversedAmounts.push(alloc.amountPaise);
    }
  }

  const activeAllocatedPaise = addPaiseSafe(activeAmounts);
  const reversedAllocationTotalPaise = addPaiseSafe(reversedAmounts);

  if (activeAllocatedPaise > payment.amountPaise) {
    throw new RangeError(
      'Active allocation total cannot exceed payment amount.'
    );
  }

  if (payment.status === 'reversed') {
    return {
      paymentId: payment.id,
      amountPaise: payment.amountPaise,
      status: payment.status,
      activeAllocatedPaise,
      unallocatedPaise: 0,
      reversedAllocationTotalPaise,
      activeAllocationCount: activeAmounts.length,
      reversedAllocationCount: reversedAmounts.length,
      isFullyAllocated: false,
      hasUnallocatedAdvance: false,
    };
  }

  const unallocatedPaise = subtractPaiseNonNegativeSafe(
    payment.amountPaise,
    activeAllocatedPaise
  );

  return {
    paymentId: payment.id,
    amountPaise: payment.amountPaise,
    status: payment.status,
    activeAllocatedPaise,
    unallocatedPaise,
    reversedAllocationTotalPaise,
    activeAllocationCount: activeAmounts.length,
    reversedAllocationCount: reversedAmounts.length,
    isFullyAllocated: unallocatedPaise === 0,
    hasUnallocatedAdvance: unallocatedPaise > 0,
  };
}

/**
 * Generates an explicit, user-reviewable FIFO allocation suggestion plan across
 * eligible `'calculated'` billing periods sorted deterministically by
 * `(periodStart ASC, dueDate ASC, id ASC)`.
 *
 * Excludes superseded periods, periods with zero remaining balance, and any period
 * that already has an active allocation for `paymentId` (mirroring the database
 * `payment_allocations_one_active_pair_uidx` constraint).
 */
export function buildFifoAllocationPlan(params: {
  availablePaise: number;
  paymentId?: string | null;
  stayId?: string | null;
  propertyId?: string | null;
  periods: readonly FifoAllocationPeriodInput[];
  existingAllocations: readonly PaymentScopedAllocationLike[];
}): FifoAllocationPlan {
  assertSafeNonNegativeInt(params.availablePaise, 'Available payment amount');

  if (params.availablePaise === 0) {
    return {
      requestedAvailablePaise: 0,
      items: [],
      totalSuggestedPaise: 0,
      leftoverAdvancePaise: 0,
    };
  }

  const activelyAllocatedPeriodIdsForPayment = new Set<string>();
  if (params.paymentId) {
    for (const alloc of params.existingAllocations) {
      if (alloc.status === 'active' && alloc.paymentId === params.paymentId) {
        activelyAllocatedPeriodIdsForPayment.add(alloc.billingPeriodId);
      }
    }
  }

  const eligible: {
    period: FifoAllocationPeriodInput;
    remainingDuePaise: number;
  }[] = [];

  for (const period of params.periods) {
    if (period.status !== 'calculated') {
      continue;
    }
    if (
      params.propertyId &&
      period.propertyId !== undefined &&
      period.propertyId !== params.propertyId
    ) {
      continue;
    }
    if (
      params.stayId &&
      period.stayId !== undefined &&
      period.stayId !== params.stayId
    ) {
      continue;
    }
    if (activelyAllocatedPeriodIdsForPayment.has(period.id)) {
      continue;
    }

    const summary = computePeriodAllocationSummary(
      period,
      params.existingAllocations
    );
    const remainingDue = summary.remainingDuePaise ?? 0;
    if (remainingDue > 0) {
      eligible.push({
        period,
        remainingDuePaise: remainingDue,
      });
    }
  }

  eligible.sort((a, b) => {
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

  let remainingAvailable = BigInt(params.availablePaise);
  const items: FifoAllocationPlanItem[] = [];
  const suggestedAmounts: number[] = [];

  for (const entry of eligible) {
    if (remainingAvailable <= 0n) {
      break;
    }

    const periodRemainingBig = BigInt(entry.remainingDuePaise);
    const allocBig =
      remainingAvailable < periodRemainingBig
        ? remainingAvailable
        : periodRemainingBig;
    const suggestedAmountPaise = Number(allocBig);

    items.push({
      billingPeriodId: entry.period.id,
      periodStart: entry.period.periodStart,
      periodEndExclusive: entry.period.periodEndExclusive,
      dueDate: entry.period.dueDate,
      calculatedAmountPaise: entry.period.calculatedAmountPaise,
      remainingBeforePaise: entry.remainingDuePaise,
      suggestedAmountPaise,
      remainingAfterPaise: subtractPaiseNonNegativeSafe(
        entry.remainingDuePaise,
        suggestedAmountPaise
      ),
      isSuggested: true,
    });

    suggestedAmounts.push(suggestedAmountPaise);
    remainingAvailable -= allocBig;
  }

  const totalSuggestedPaise = addPaiseSafe(suggestedAmounts);
  const leftoverAdvancePaise = subtractPaiseNonNegativeSafe(
    params.availablePaise,
    totalSuggestedPaise
  );

  return {
    requestedAvailablePaise: params.availablePaise,
    items,
    totalSuggestedPaise,
    leftoverAdvancePaise,
  };
}

/**
 * Summarizes stay-scoped billing periods, posted payments, active allocations,
 * unallocated advance credit, and reversed payment history without cross-stay mixing.
 */
export function summarizeStayFinancials(params: {
  stayId: string;
  propertyId: string;
  periods: readonly FifoAllocationPeriodInput[];
  payments: readonly PaymentLikeForSummary[];
  allocations: readonly PaymentScopedAllocationLike[];
}): StayFinancialSummary {
  const scopedPeriods = params.periods.filter(
    (p) =>
      p.status === 'calculated' &&
      (p.propertyId === undefined || p.propertyId === params.propertyId) &&
      (p.stayId === undefined || p.stayId === params.stayId)
  );

  const scopedPayments = params.payments.filter(
    (p) =>
      (p.propertyId === undefined || p.propertyId === params.propertyId) &&
      (p.stayId === undefined || p.stayId === params.stayId)
  );

  const scopedAllocations = params.allocations.filter(
    (a) =>
      (a.propertyId === undefined || a.propertyId === params.propertyId) &&
      (a.stayId === undefined || a.stayId === params.stayId)
  );

  const calculatedPeriodIds = new Set(scopedPeriods.map((p) => p.id));
  const calculatedRentAmounts = scopedPeriods.map(
    (p) => p.calculatedAmountPaise
  );
  const calculatedRentTotalPaise = addPaiseSafe(calculatedRentAmounts);

  const periodSummaries: PeriodAllocationSummary[] = scopedPeriods.map(
    (period) => computePeriodAllocationSummary(period, scopedAllocations)
  );

  const activePeriodAllocationAmounts: number[] = [];
  for (const alloc of scopedAllocations) {
    if (alloc.status === 'active' && calculatedPeriodIds.has(alloc.billingPeriodId)) {
      assertSafePositiveInt(alloc.amountPaise, 'Allocation amount');
      activePeriodAllocationAmounts.push(alloc.amountPaise);
    }
  }
  const activeAllocatedToCalculatedPeriodsPaise = addPaiseSafe(
    activePeriodAllocationAmounts
  );
  const calculatedRentOutstandingPaise = subtractPaiseNonNegativeSafe(
    calculatedRentTotalPaise,
    activeAllocatedToCalculatedPeriodsPaise
  );

  const postedPaymentAmounts: number[] = [];
  const activeAllocatedFromPostedAmounts: number[] = [];
  const unallocatedAdvanceAmounts: number[] = [];
  const reversedPaymentAmounts: number[] = [];

  for (const payment of scopedPayments) {
    const summary = computePaymentAllocationSummary(payment, scopedAllocations);
    if (payment.status === 'posted') {
      postedPaymentAmounts.push(payment.amountPaise);
      activeAllocatedFromPostedAmounts.push(summary.activeAllocatedPaise);
      unallocatedAdvanceAmounts.push(summary.unallocatedPaise);
    } else {
      reversedPaymentAmounts.push(payment.amountPaise);
    }
  }

  return {
    stayId: params.stayId,
    propertyId: params.propertyId,
    calculatedPeriodCount: scopedPeriods.length,
    calculatedRentTotalPaise,
    activeAllocatedToCalculatedPeriodsPaise,
    calculatedRentOutstandingPaise,
    postedPaymentCount: postedPaymentAmounts.length,
    postedPaymentTotalPaise: addPaiseSafe(postedPaymentAmounts),
    activeAllocatedFromPostedPaymentsPaise: addPaiseSafe(
      activeAllocatedFromPostedAmounts
    ),
    unallocatedAdvancePaise: addPaiseSafe(unallocatedAdvanceAmounts),
    reversedPaymentCount: reversedPaymentAmounts.length,
    reversedPaymentTotalPaise: addPaiseSafe(reversedPaymentAmounts),
    periodSummaries,
  };
}
