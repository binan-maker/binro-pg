import {
  addDaysIso,
  compareIsoDates,
  daysInMonth,
  diffDaysIso,
  formatIsoParts,
  getMonthStartIso,
  getNextMonthStartIso,
  maxIsoDate,
  minIsoDate,
  parseIsoDate,
} from './dates';
import {
  type BillingCycle,
  type CalculateRentPeriodInput,
  type PreviewAgreementScheduleInput,
  type RentAgreementTerm,
  RentCalculationError,
  type RentPeriodCalculationResult,
  type RentPeriodSlice,
  type RentSchedulePreviewResult,
} from './types';

/**
 * Parses a decimal INR string (e.g. "12000" or "12000.50") into integer paise
 * using pure string/integer arithmetic without floating-point conversion.
 */
export function parseRupeesInputToPaise(rawInput: string): number {
  const trimmed = rawInput.trim().replaceAll(',', '');
  if (!trimmed) {
    throw new RentCalculationError('INVALID_TERM_AMOUNT', 'Rent amount is required.');
  }

  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(trimmed);
  if (!match) {
    throw new RentCalculationError(
      'INVALID_TERM_AMOUNT',
      'Enter a valid positive INR amount with at most 2 decimal places.',
    );
  }

  const wholePart = Number(match[1]);
  const fracPart = (match[2] ?? '').padEnd(2, '0');
  const paisePart = Number(fracPart || '0');
  const totalPaise = wholePart * 100 + paisePart;

  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    throw new RentCalculationError(
      'INVALID_TERM_AMOUNT',
      'Rent amount must be a positive integer paise value within safe numeric limits.',
    );
  }

  return totalPaise;
}

export function roundHalfUpPaise(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n || numerator < 0n) {
    throw new RentCalculationError(
      'INVALID_NUMBER_PRECISION',
      'Numerator must be non-negative and denominator must be positive.',
    );
  }

  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;

  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RentCalculationError(
      'INVALID_NUMBER_PRECISION',
      'Calculated rent exceeds safe integer paise precision.',
    );
  }

  return Number(rounded);
}

export function computeMonthlyDueDate(
  year: number,
  month: number,
  dueDay: number,
  periodStart: string,
  agreementStart: string,
): string {
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    throw new RentCalculationError('INVALID_DUE_DAY', 'dueDay must be an integer between 1 and 31.');
  }

  const monthStart = formatIsoParts(year, month, 1);

  // First partial monthly period started mid-month is due on agreement start/check-in.
  if (periodStart === agreementStart && compareIsoDates(agreementStart, monthStart) > 0) {
    return agreementStart;
  }

  const maxMonthDay = daysInMonth(year, month);
  return formatIsoParts(year, month, Math.min(dueDay, maxMonthDay));
}

export function validateAndSortTerms(
  terms: readonly RentAgreementTerm[],
  agreementStart: string,
): RentAgreementTerm[] {
  parseIsoDate(agreementStart, 'agreementStart');

  if (!Array.isArray(terms) || terms.length === 0) {
    throw new RentCalculationError(
      'MISSING_TERMS',
      'At least one rent agreement term is required for calculation.',
    );
  }

  const normalized = terms.map((term, index) => {
    parseIsoDate(term.effectiveFrom, `terms[${index}].effectiveFrom`);

    if (!Number.isSafeInteger(term.rentAmountPaise)) {
      throw new RentCalculationError(
        'INVALID_NUMBER_PRECISION',
        `Rent term ${term.id || index} must use an integer paise amount.`,
      );
    }

    if (term.rentAmountPaise <= 0) {
      throw new RentCalculationError(
        'INVALID_TERM_AMOUNT',
        `Rent term ${term.id || index} must have a positive rent amount in paise.`,
      );
    }

    return {
      ...term,
      effectiveFrom: term.effectiveFrom.trim(),
    };
  });

  normalized.sort((a, b) => compareIsoDates(a.effectiveFrom, b.effectiveFrom));

  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i].effectiveFrom === normalized[i - 1].effectiveFrom) {
      throw new RentCalculationError(
        'AMBIGUOUS_TERM_DATE',
        `Ambiguous overlapping rent terms sharing effectiveFrom ${normalized[i].effectiveFrom}.`,
      );
    }
  }

  if (compareIsoDates(normalized[0].effectiveFrom, agreementStart) > 0) {
    throw new RentCalculationError(
      'UNCOVERED_START_DATE',
      `Missing rent term covering agreement startDate ${agreementStart}.`,
    );
  }

  return normalized;
}

export function calculateRentPeriodPreview(
  input: CalculateRentPeriodInput,
): RentPeriodCalculationResult {
  const {
    billingCycle,
    agreementStart,
    agreementEndExclusive,
    dueDay,
    periodStart,
    periodEndExclusive,
    terms,
  } = input;

  if (billingCycle !== 'monthly' && billingCycle !== 'daily') {
    throw new RentCalculationError(
      'INVALID_BILLING_CYCLE',
      'billingCycle must be either "monthly" or "daily".',
    );
  }

  parseIsoDate(agreementStart, 'agreementStart');
  parseIsoDate(periodStart, 'periodStart');
  parseIsoDate(periodEndExclusive, 'periodEndExclusive');

  if (agreementEndExclusive !== null) {
    parseIsoDate(agreementEndExclusive, 'agreementEndExclusive');
    if (compareIsoDates(agreementEndExclusive, agreementStart) < 0) {
      throw new RentCalculationError(
        'INVALID_AGREEMENT_RANGE',
        'agreementEndExclusive cannot precede agreementStart.',
      );
    }
  }

  if (compareIsoDates(periodEndExclusive, periodStart) < 0) {
    throw new RentCalculationError(
      'INVALID_PERIOD_RANGE',
      'periodEndExclusive cannot precede periodStart.',
    );
  }

  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    throw new RentCalculationError('INVALID_DUE_DAY', 'dueDay must be an integer between 1 and 31.');
  }

  const sortedTerms = validateAndSortTerms(terms, agreementStart);

  const effStart = maxIsoDate(periodStart, agreementStart);
  let effEnd = periodEndExclusive;
  if (agreementEndExclusive !== null) {
    effEnd = minIsoDate(effEnd, agreementEndExclusive);
  }

  let denominatorDays: number;
  let dueDate: string;

  if (billingCycle === 'monthly') {
    const monthStart = getMonthStartIso(periodStart);
    const nextMonthStart = getNextMonthStartIso(periodStart);

    if (compareIsoDates(periodEndExclusive, nextMonthStart) > 0) {
      throw new RentCalculationError(
        'MULTI_MONTH_PERIOD',
        'Monthly billing period cannot span multiple calendar months.',
      );
    }

    const { year, month } = parseIsoDate(monthStart, 'monthStart');
    denominatorDays = daysInMonth(year, month);
    dueDate = computeMonthlyDueDate(year, month, dueDay, effStart, agreementStart);
  } else {
    denominatorDays = 1;
    dueDate = effStart;
  }

  if (compareIsoDates(effEnd, effStart) <= 0) {
    return {
      periodStart,
      periodEndExclusive,
      dueDate,
      occupiedDays: 0,
      denominatorDays,
      calculatedAmountPaise: 0,
      termSlices: [],
    };
  }

  const occupiedDays = diffDaysIso(effStart, effEnd);
  if (compareIsoDates(sortedTerms[0].effectiveFrom, effStart) > 0) {
    throw new RentCalculationError(
      'UNCOVERED_START_DATE',
      `Missing rent term covering period start ${effStart}.`,
    );
  }

  const termSlices: RentPeriodSlice[] = [];
  let totalNumerator = 0n;

  for (let i = 0; i < sortedTerms.length; i += 1) {
    const cur = sortedTerms[i];
    const nextEff = i + 1 < sortedTerms.length ? sortedTerms[i + 1].effectiveFrom : null;

    const sliceStart = maxIsoDate(effStart, cur.effectiveFrom);
    const sliceEndExclusive = nextEff === null ? effEnd : minIsoDate(effEnd, nextEff);

    if (compareIsoDates(sliceEndExclusive, sliceStart) > 0) {
      const sliceDays = diffDaysIso(sliceStart, sliceEndExclusive);
      const exactNumeratorPaise = BigInt(sliceDays) * BigInt(cur.rentAmountPaise);
      totalNumerator += exactNumeratorPaise;

      termSlices.push({
        termId: cur.id || null,
        effectiveFrom: cur.effectiveFrom,
        sliceStart,
        sliceEndExclusive,
        days: sliceDays,
        rentAmountPaise: cur.rentAmountPaise,
        exactNumeratorPaise,
      });
    }
  }

  const calculatedAmountPaise = roundHalfUpPaise(totalNumerator, BigInt(denominatorDays));

  return {
    periodStart,
    periodEndExclusive,
    dueDate,
    occupiedDays,
    denominatorDays,
    calculatedAmountPaise,
    termSlices,
  };
}

export function previewAgreementRentSchedule(
  input: PreviewAgreementScheduleInput,
): RentSchedulePreviewResult {
  const { agreement, throughDateExclusive, stayCheckOutDate = null } = input;

  parseIsoDate(agreement.startDate, 'agreement.startDate');
  parseIsoDate(throughDateExclusive, 'throughDateExclusive');

  if (agreement.endDate !== null) {
    parseIsoDate(agreement.endDate, 'agreement.endDate');
    if (compareIsoDates(agreement.endDate, agreement.startDate) < 0) {
      throw new RentCalculationError(
        'INVALID_AGREEMENT_RANGE',
        'agreement.endDate cannot precede agreement.startDate.',
      );
    }
  }

  if (stayCheckOutDate !== null) {
    parseIsoDate(stayCheckOutDate, 'stayCheckOutDate');
  }

  validateAndSortTerms(agreement.terms, agreement.startDate);

  let effectiveEndExclusive = throughDateExclusive;
  if (agreement.endDate !== null) {
    effectiveEndExclusive = minIsoDate(effectiveEndExclusive, agreement.endDate);
  }
  if (stayCheckOutDate !== null) {
    effectiveEndExclusive = minIsoDate(effectiveEndExclusive, stayCheckOutDate);
  }

  if (
    agreement.status === 'cancelled' ||
    compareIsoDates(effectiveEndExclusive, agreement.startDate) <= 0
  ) {
    return {
      agreementId: agreement.id,
      billingCycle: agreement.billingCycle,
      throughDateExclusive,
      effectiveEndExclusive,
      periods: [],
      totalOccupiedDays: 0,
      totalAmountPaise: 0,
    };
  }

  const periods: RentPeriodCalculationResult[] = [];
  let totalOccupiedDays = 0;
  let totalAmountPaise = 0;
  let cursor = agreement.startDate;

  while (compareIsoDates(cursor, effectiveEndExclusive) < 0) {
    const nextCursor =
      agreement.billingCycle === 'monthly'
        ? minIsoDate(getNextMonthStartIso(cursor), effectiveEndExclusive)
        : addDaysIso(cursor, 1);

    const periodResult = calculateRentPeriodPreview({
      billingCycle: agreement.billingCycle,
      agreementStart: agreement.startDate,
      agreementEndExclusive: effectiveEndExclusive,
      dueDay: agreement.dueDay,
      periodStart: cursor,
      periodEndExclusive: nextCursor,
      terms: agreement.terms,
    });

    periods.push(periodResult);
    totalOccupiedDays += periodResult.occupiedDays;
    totalAmountPaise += periodResult.calculatedAmountPaise;
    cursor = nextCursor;
  }

  return {
    agreementId: agreement.id,
    billingCycle: agreement.billingCycle,
    throughDateExclusive,
    effectiveEndExclusive,
    periods,
    totalOccupiedDays,
    totalAmountPaise,
  };
}

export function reproduceHistoricalPeriod(params: {
  billingCycle: BillingCycle;
  agreementStart: string;
  agreementEndExclusive: string | null;
  dueDay: number;
  periodStart: string;
  periodEndExclusive: string;
  terms: RentAgreementTerm[];
  expectedAmountPaise: number;
  expectedOccupiedDays?: number;
  expectedDenominatorDays?: number;
  expectedDueDate?: string;
}): {
  matches: boolean;
  recalculated: RentPeriodCalculationResult;
} {
  const recalculated = calculateRentPeriodPreview({
    billingCycle: params.billingCycle,
    agreementStart: params.agreementStart,
    agreementEndExclusive: params.agreementEndExclusive,
    dueDay: params.dueDay,
    periodStart: params.periodStart,
    periodEndExclusive: params.periodEndExclusive,
    terms: params.terms,
  });

  const matches =
    recalculated.calculatedAmountPaise === params.expectedAmountPaise &&
    (params.expectedOccupiedDays === undefined ||
      recalculated.occupiedDays === params.expectedOccupiedDays) &&
    (params.expectedDenominatorDays === undefined ||
      recalculated.denominatorDays === params.expectedDenominatorDays) &&
    (params.expectedDueDate === undefined || recalculated.dueDate === params.expectedDueDate);

  return { matches, recalculated };
}
