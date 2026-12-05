/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { formatIsoDateToIndian, formatPaiseInr } from '../../../utils/format';
import {
  addRentTermToAgreement,
  applyStayCloseToAgreements,
  calculateRentPeriodPreview,
  createDraftRentAgreement,
  getRentPermissions,
  parseRupeesInputToPaise,
  previewAgreementRentSchedule,
  reproduceHistoricalPeriod,
  roundHalfUpPaise,
  transitionRentAgreementStatus,
} from '../index';
import { RentCalculationError, type RentAgreement, type RentAgreementTerm } from '../types';

function makeTerm(
  id: string,
  effectiveFrom: string,
  rentAmountPaise: number,
): RentAgreementTerm {
  return { id, effectiveFrom, rentAmountPaise };
}

function makeMonthlyAgreement(overrides: Partial<RentAgreement> = {}): RentAgreement {
  return {
    id: 'agr-1',
    propertyId: 'prop-1',
    tenantId: 'ten-1',
    stayId: 'stay-1',
    agreementNumber: 'AGR-0001',
    billingCycle: 'monthly',
    startDate: '2026-01-01',
    endDate: null,
    dueDay: 1,
    status: 'active',
    terms: [makeTerm('term-1', '2026-01-01', 1_200_000)],
    ...overrides,
  };
}

describe('Stage 04 Rent Calculation Engine', () => {
  it('calculates a full calendar month without proration drift', () => {
    const result = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-01-01',
      agreementEndExclusive: null,
      dueDay: 5,
      periodStart: '2026-01-01',
      periodEndExclusive: '2026-02-01',
      terms: [makeTerm('t1', '2026-01-01', 1_200_000)],
    });

    assert.equal(result.occupiedDays, 31);
    assert.equal(result.denominatorDays, 31);
    assert.equal(result.dueDate, '2026-01-05');
    assert.equal(result.calculatedAmountPaise, 1_200_000);
    assert.equal(result.termSlices.length, 1);
    assert.equal(result.termSlices[0].exactNumeratorPaise, 37_200_000n);
  });

  it('calculates first partial month check-in due on check-in date using actual month days', () => {
    // Jan 15 inclusive to Feb 1 exclusive = 17 occupied days in 31-day January.
    // 17 * 1,200,000 / 31 = 20,400,000 / 31 = 658,064.5161... -> ROUND_HALF_UP = 658,065 paise.
    const result = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-01-15',
      agreementEndExclusive: null,
      dueDay: 5,
      periodStart: '2026-01-15',
      periodEndExclusive: '2026-02-01',
      terms: [makeTerm('t1', '2026-01-15', 1_200_000)],
    });

    assert.equal(result.occupiedDays, 17);
    assert.equal(result.denominatorDays, 31);
    assert.equal(result.dueDate, '2026-01-15');
    assert.equal(result.calculatedAmountPaise, 658_065);
  });

  it('calculates final partial month using exclusive checkout date', () => {
    // Feb 1 inclusive to Feb 11 exclusive (checkout on Feb 11) = 10 occupied days in 28-day Feb 2026.
    // 10 * 1,200,000 / 28 = 428,571.4285... -> 428,571 paise.
    const result = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-01-01',
      agreementEndExclusive: '2026-02-11',
      dueDay: 5,
      periodStart: '2026-02-01',
      periodEndExclusive: '2026-03-01',
      terms: [makeTerm('t1', '2026-01-01', 1_200_000)],
    });

    assert.equal(result.occupiedDays, 10);
    assert.equal(result.denominatorDays, 28);
    assert.equal(result.dueDate, '2026-02-05');
    assert.equal(result.calculatedAmountPaise, 428_571);
  });

  it('calculates mid-month check-in and mid-month checkout inside the same month', () => {
    // Apr 10 inclusive to Apr 20 exclusive = 10 days in 30-day April; rent = ₹15,000 (1,500,000 paise)
    // 10 * 1,500,000 / 30 = 500,000 paise (₹5,000)
    const agreement = makeMonthlyAgreement({
      startDate: '2026-04-10',
      endDate: '2026-04-20',
      dueDay: 5,
      status: 'ended',
      terms: [makeTerm('t1', '2026-04-10', 1_500_000)],
    });

    const schedule = previewAgreementRentSchedule({
      agreement,
      throughDateExclusive: '2026-05-01',
    });

    assert.equal(schedule.periods.length, 1);
    assert.equal(schedule.periods[0].occupiedDays, 10);
    assert.equal(schedule.periods[0].denominatorDays, 30);
    assert.equal(schedule.periods[0].dueDate, '2026-04-10');
    assert.equal(schedule.totalAmountPaise, 500_000);
  });

  it('treats same-day check-in and check-out as zero chargeable days and zero rent', () => {
    const period = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-05-12',
      agreementEndExclusive: '2026-05-12',
      dueDay: 1,
      periodStart: '2026-05-12',
      periodEndExclusive: '2026-06-01',
      terms: [makeTerm('t1', '2026-05-12', 1_000_000)],
    });

    assert.equal(period.occupiedDays, 0);
    assert.equal(period.calculatedAmountPaise, 0);
    assert.equal(period.termSlices.length, 0);

    const schedule = previewAgreementRentSchedule({
      agreement: makeMonthlyAgreement({
        startDate: '2026-05-12',
        endDate: '2026-05-12',
        status: 'ended',
        terms: [makeTerm('t1', '2026-05-12', 1_000_000)],
      }),
      throughDateExclusive: '2026-06-01',
    });

    assert.equal(schedule.periods.length, 0);
    assert.equal(schedule.totalOccupiedDays, 0);
    assert.equal(schedule.totalAmountPaise, 0);
  });

  it('handles non-leap February (28 days) vs leap-year February (29 days) accurately', () => {
    const nonLeap = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2025-02-01',
      agreementEndExclusive: null,
      dueDay: 31,
      periodStart: '2025-02-01',
      periodEndExclusive: '2025-03-01',
      terms: [makeTerm('t1', '2025-02-01', 1_400_000)],
    });

    assert.equal(nonLeap.occupiedDays, 28);
    assert.equal(nonLeap.denominatorDays, 28);
    assert.equal(nonLeap.dueDate, '2025-02-28');
    assert.equal(nonLeap.calculatedAmountPaise, 1_400_000);

    const leapPartial = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2024-02-15',
      agreementEndExclusive: null,
      dueDay: 31,
      periodStart: '2024-02-15',
      periodEndExclusive: '2024-03-01',
      terms: [makeTerm('t1', '2024-02-15', 1_400_000)],
    });

    // Feb 15..29 inclusive = 15 days in 29-day leap Feb 2024.
    // 15 * 1,400,000 / 29 = 21,000,000 / 29 = 724,137.931... -> 724,138 paise
    assert.equal(leapPartial.occupiedDays, 15);
    assert.equal(leapPartial.denominatorDays, 29);
    assert.equal(leapPartial.dueDate, '2024-02-15');
    assert.equal(leapPartial.calculatedAmountPaise, 724_138);

    const leapFull = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2024-02-01',
      agreementEndExclusive: null,
      dueDay: 31,
      periodStart: '2024-02-01',
      periodEndExclusive: '2024-03-01',
      terms: [makeTerm('t1', '2024-02-01', 1_400_000)],
    });
    assert.equal(leapFull.occupiedDays, 29);
    assert.equal(leapFull.denominatorDays, 29);
    assert.equal(leapFull.dueDate, '2024-02-29');
    assert.equal(leapFull.calculatedAmountPaise, 1_400_000);
  });

  it('handles 30-day, 31-day months, year rollover Dec->Jan, and clamps due_day cleanly', () => {
    const schedule = previewAgreementRentSchedule({
      agreement: makeMonthlyAgreement({
        startDate: '2023-12-20',
        dueDay: 31,
        terms: [makeTerm('t1', '2023-12-20', 930_000)],
      }),
      throughDateExclusive: '2024-05-01',
    });

    assert.equal(schedule.periods.length, 5);
    // Dec 20..Jan 1 = 12/31; first partial period due on Dec 20
    assert.equal(schedule.periods[0].dueDate, '2023-12-20');
    assert.equal(schedule.periods[0].denominatorDays, 31);
    assert.equal(schedule.periods[0].calculatedAmountPaise, 360_000);
    // Jan 2024: due_day 31 -> Jan 31
    assert.equal(schedule.periods[1].dueDate, '2024-01-31');
    assert.equal(schedule.periods[1].denominatorDays, 31);
    assert.equal(schedule.periods[1].calculatedAmountPaise, 930_000);
    // Feb 2024 (leap): due_day 31 clamped -> Feb 29
    assert.equal(schedule.periods[2].dueDate, '2024-02-29');
    assert.equal(schedule.periods[2].denominatorDays, 29);
    assert.equal(schedule.periods[2].calculatedAmountPaise, 930_000);
    // Mar 2024: due_day 31 -> Mar 31
    assert.equal(schedule.periods[3].dueDate, '2024-03-31');
    assert.equal(schedule.periods[3].denominatorDays, 31);
    // Apr 2024: due_day 31 clamped -> Apr 30
    assert.equal(schedule.periods[4].dueDate, '2024-04-30');
    assert.equal(schedule.periods[4].denominatorDays, 30);
  });

  it('prorates mid-period rent changes without intermediate slice rounding', () => {
    // 30-day April 2026:
    // Slice 1: Apr 1..16 (15 days) at 1,000,001 paise -> exact 15,000,015 / 30 = 500,000.5
    // Slice 2: Apr 16..May 1 (15 days) at 1,000,001 paise -> exact 15,000,015 / 30 = 500,000.5
    // If rounded per slice: 500,001 + 500,001 = 1,000,002 (WRONG).
    // Summing exact numerators first: 30,000,030 / 30 = 1,000,001 (EXACT).
    const noIntermediateRounding = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-04-01',
      agreementEndExclusive: null,
      dueDay: 1,
      periodStart: '2026-04-01',
      periodEndExclusive: '2026-05-01',
      terms: [
        makeTerm('t1', '2026-04-01', 1_000_001),
        makeTerm('t2', '2026-04-16', 1_000_001),
      ],
    });

    assert.equal(noIntermediateRounding.occupiedDays, 30);
    assert.equal(noIntermediateRounding.termSlices.length, 2);
    assert.equal(noIntermediateRounding.calculatedAmountPaise, 1_000_001);

    // Realistic rent hike mid-month: Apr 1..16 (15d) @ ₹10,000, Apr 16..May 1 (15d) @ ₹12,500
    const realisticHike = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-04-01',
      agreementEndExclusive: null,
      dueDay: 5,
      periodStart: '2026-04-01',
      periodEndExclusive: '2026-05-01',
      terms: [
        makeTerm('t2', '2026-04-16', 1_250_000),
        makeTerm('t1', '2026-04-01', 1_000_000), // intentionally unsorted input
      ],
    });

    assert.equal(realisticHike.calculatedAmountPaise, 1_125_000);
    assert.equal(realisticHike.termSlices[0].days, 15);
    assert.equal(realisticHike.termSlices[0].rentAmountPaise, 1_000_000);
    assert.equal(realisticHike.termSlices[1].days, 15);
    assert.equal(realisticHike.termSlices[1].rentAmountPaise, 1_250_000);
  });

  it('applies ROUND_HALF_UP exact tie-breaking consistently (no banker rounding)', () => {
    // Even quotient tie: 0.5 -> 1; 2.5 -> 3 (unlike round-half-to-even which gives 0 and 2)
    assert.equal(roundHalfUpPaise(1n, 2n), 1);
    assert.equal(roundHalfUpPaise(5n, 2n), 3);
    assert.equal(roundHalfUpPaise(4n, 3n), 1);
    assert.equal(roundHalfUpPaise(5n, 3n), 2);

    // 15 days of 30-day month at 1,000,001 paise = 500,000.5 -> 500,001
    const halfTie = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-04-01',
      agreementEndExclusive: '2026-04-16',
      dueDay: 1,
      periodStart: '2026-04-01',
      periodEndExclusive: '2026-05-01',
      terms: [makeTerm('t1', '2026-04-01', 1_000_001)],
    });
    assert.equal(halfTie.calculatedAmountPaise, 500_001);
  });

  it('calculates daily billing agreements across multiple days and rate updates', () => {
    const agreement = makeMonthlyAgreement({
      id: 'agr-daily',
      billingCycle: 'daily',
      startDate: '2026-03-10',
      endDate: '2026-03-14', // 4 occupied nights: Mar 10, 11, 12, 13
      dueDay: 1,
      status: 'ended',
      terms: [
        makeTerm('d1', '2026-03-10', 45_000), // ₹450/day
        makeTerm('d2', '2026-03-12', 55_000), // ₹550/day from Mar 12
      ],
    });

    const schedule = previewAgreementRentSchedule({
      agreement,
      throughDateExclusive: '2026-03-20',
    });

    assert.equal(schedule.periods.length, 4);
    assert.deepEqual(
      schedule.periods.map((p) => ({
        start: p.periodStart,
        end: p.periodEndExclusive,
        due: p.dueDate,
        amount: p.calculatedAmountPaise,
      })),
      [
        { start: '2026-03-10', end: '2026-03-11', due: '2026-03-10', amount: 45_000 },
        { start: '2026-03-11', end: '2026-03-12', due: '2026-03-11', amount: 45_000 },
        { start: '2026-03-12', end: '2026-03-13', due: '2026-03-12', amount: 55_000 },
        { start: '2026-03-13', end: '2026-03-14', due: '2026-03-13', amount: 55_000 },
      ],
    );
    assert.equal(schedule.totalOccupiedDays, 4);
    assert.equal(schedule.totalAmountPaise, 200_000);
  });

  it('rejects missing terms, ambiguous dates, non-positive amounts, invalid dates, and multi-month spans', () => {
    assert.throws(
      () =>
        calculateRentPeriodPreview({
          billingCycle: 'monthly',
          agreementStart: '2026-01-01',
          agreementEndExclusive: null,
          dueDay: 1,
          periodStart: '2026-01-01',
          periodEndExclusive: '2026-02-01',
          terms: [],
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'MISSING_TERMS',
    );

    assert.throws(
      () =>
        calculateRentPeriodPreview({
          billingCycle: 'monthly',
          agreementStart: '2026-01-01',
          agreementEndExclusive: null,
          dueDay: 1,
          periodStart: '2026-01-01',
          periodEndExclusive: '2026-02-01',
          terms: [
            makeTerm('t1', '2026-01-01', 1_000_000),
            makeTerm('t2', '2026-01-01', 1_200_000),
          ],
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'AMBIGUOUS_TERM_DATE',
    );

    assert.throws(
      () =>
        calculateRentPeriodPreview({
          billingCycle: 'monthly',
          agreementStart: '2026-01-01',
          agreementEndExclusive: null,
          dueDay: 1,
          periodStart: '2026-01-01',
          periodEndExclusive: '2026-02-01',
          terms: [makeTerm('t1', '2026-01-01', 0)],
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'INVALID_TERM_AMOUNT',
    );

    assert.throws(
      () =>
        calculateRentPeriodPreview({
          billingCycle: 'monthly',
          agreementStart: '2026-01-01',
          agreementEndExclusive: null,
          dueDay: 1,
          periodStart: '2026-01-01',
          periodEndExclusive: '2026-02-01',
          terms: [makeTerm('t1', '2026-01-05', 1_000_000)],
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'UNCOVERED_START_DATE',
    );

    assert.throws(
      () =>
        calculateRentPeriodPreview({
          billingCycle: 'monthly',
          agreementStart: '2025-02-29',
          agreementEndExclusive: null,
          dueDay: 1,
          periodStart: '2025-02-28',
          periodEndExclusive: '2025-03-01',
          terms: [makeTerm('t1', '2025-02-28', 1_000_000)],
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'INVALID_DATE',
    );

    assert.throws(
      () =>
        calculateRentPeriodPreview({
          billingCycle: 'monthly',
          agreementStart: '2026-01-01',
          agreementEndExclusive: null,
          dueDay: 1,
          periodStart: '2026-01-01',
          periodEndExclusive: '2026-03-01',
          terms: [makeTerm('t1', '2026-01-01', 1_000_000)],
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'MULTI_MONTH_PERIOD',
    );
  });

  it('handles stay transfer and checkout stop boundaries without silent cloning', () => {
    const stay1Active = makeMonthlyAgreement({
      id: 'agr-stay-1',
      stayId: 'stay-1',
      startDate: '2026-03-01',
      status: 'active',
      terms: [makeTerm('t1', '2026-03-01', 1_200_000)],
    });
    const stay1Draft = makeMonthlyAgreement({
      id: 'agr-stay-1-draft',
      stayId: 'stay-1',
      startDate: '2026-03-01',
      status: 'draft',
      terms: [makeTerm('t2', '2026-03-01', 1_300_000)],
    });
    const otherStayActive = makeMonthlyAgreement({
      id: 'agr-stay-other',
      stayId: 'stay-2',
      tenantId: 'ten-2',
      startDate: '2026-03-01',
      status: 'active',
      terms: [makeTerm('t3', '2026-03-01', 1_100_000)],
    });

    const updated = applyStayCloseToAgreements(
      [stay1Active, stay1Draft, otherStayActive],
      'stay-1',
      '2026-03-16',
    );

    assert.equal(updated.length, 3); // No cloned replacement agreement created
    assert.equal(updated[0].status, 'ended');
    assert.equal(updated[0].endDate, '2026-03-16');
    assert.equal(updated[1].status, 'cancelled');
    assert.equal(updated[2].status, 'active');
    assert.equal(updated[2].endDate, null);

    // Ended old-stay agreement produces exact March 1..16 (15/31 days) rent
    const oldSchedule = previewAgreementRentSchedule({
      agreement: updated[0],
      throughDateExclusive: '2026-04-01',
      stayCheckOutDate: '2026-03-16',
    });
    // 15 * 1,200,000 / 31 = 18,000,000 / 31 = 580,645.161... -> 580,645
    assert.equal(oldSchedule.periods[0].occupiedDays, 15);
    assert.equal(oldSchedule.totalAmountPaise, 580_645);
  });

  it('reproduces historical calculations identically across repeated runs', () => {
    const terms = [
      makeTerm('t1', '2026-01-10', 1_150_000),
      makeTerm('t2', '2026-01-21', 1_350_000),
    ];

    const baseline = calculateRentPeriodPreview({
      billingCycle: 'monthly',
      agreementStart: '2026-01-10',
      agreementEndExclusive: null,
      dueDay: 5,
      periodStart: '2026-01-10',
      periodEndExclusive: '2026-02-01',
      terms,
    });

    for (let i = 0; i < 50; i += 1) {
      const check = reproduceHistoricalPeriod({
        billingCycle: 'monthly',
        agreementStart: '2026-01-10',
        agreementEndExclusive: null,
        dueDay: 5,
        periodStart: '2026-01-10',
        periodEndExclusive: '2026-02-01',
        terms,
        expectedAmountPaise: baseline.calculatedAmountPaise,
        expectedOccupiedDays: baseline.occupiedDays,
        expectedDenominatorDays: baseline.denominatorDays,
        expectedDueDate: baseline.dueDate,
      });
      assert.equal(check.matches, true);
    }
  });

  it('enforces Rule 8 owner-only agreement/term lifecycle mutations vs warden read-only access', () => {
    const draft = createDraftRentAgreement({
      role: 'owner',
      id: '11111111-1111-1111-1111-111111111111',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      stayId: 'stay-1',
      billingCycle: 'monthly',
      startDate: '2026-05-01',
      endDate: null,
      dueDay: 5,
      initialRentAmountPaise: 1_200_000,
      stayCheckInDate: '2026-05-01',
    });

    assert.equal(draft.status, 'draft');
    assert.equal(getRentPermissions('warden', draft).canView, true);
    assert.equal(getRentPermissions('warden', draft).canEditDraft, false);
    assert.equal(getRentPermissions('warden', draft).canActivate, false);
    assert.equal(getRentPermissions('owner', draft).canActivate, true);

    assert.throws(
      () =>
        addRentTermToAgreement({
          role: 'warden',
          agreement: draft,
          term: makeTerm('t2', '2026-05-15', 1_300_000),
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'PERMISSION_DENIED',
    );

    const active = transitionRentAgreementStatus({
      role: 'owner',
      agreement: draft,
      nextStatus: 'active',
      stayStatus: 'active',
    });
    assert.equal(active.status, 'active');

    const withMidMonthHike = addRentTermToAgreement({
      role: 'owner',
      agreement: active,
      term: makeTerm('t2', '2026-05-16', 1_350_000),
    });
    assert.equal(withMidMonthHike.terms.length, 2);

    const ended = transitionRentAgreementStatus({
      role: 'owner',
      agreement: withMidMonthHike,
      nextStatus: 'ended',
      endDate: '2026-05-25',
    });
    assert.equal(ended.status, 'ended');

    assert.throws(
      () =>
        addRentTermToAgreement({
          role: 'owner',
          agreement: ended,
          term: makeTerm('t3', '2026-05-20', 1_400_000),
        }),
      (err: unknown) => err instanceof RentCalculationError && err.code === 'IMMUTABLE_AGREEMENT',
    );
  });

  it('formats paise INR and ISO calendar dates without floating-point or timezone drift', () => {
    assert.equal(parseRupeesInputToPaise('12,000'), 1_200_000);
    assert.equal(parseRupeesInputToPaise('19.99'), 1_999);
    assert.equal(parseRupeesInputToPaise('8225.81'), 822_581);

    assert.equal(formatPaiseInr(1_200_000), '₹12,000');
    assert.equal(formatPaiseInr(658_065), '₹6,580.65');
    assert.equal(formatPaiseInr(0), '₹0');

    assert.equal(formatIsoDateToIndian('2026-01-15'), '15 Jan 2026');
    assert.equal(formatIsoDateToIndian('2024-02-29'), '29 Feb 2024');
    assert.equal(formatIsoDateToIndian('2025-02-29'), '—');
  });
});
