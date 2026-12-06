/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  addPaiseSafe,
  buildFifoAllocationPlan,
  classifyAndMapFinancialError,
  compareSchedulePreviewToPersisted,
  computePaymentAllocationSummary,
  computePeriodAllocationSummary,
  formatPaiseForInput,
  parseRupeesToPaise,
  subtractPaiseNonNegativeSafe,
  sumCalculatedBillingPeriodsPaise,
  summarizeAgreementBilling,
  summarizeStayFinancials,
} from '@/features/financial';
import type {
  AggregatableBillingPeriod,
  FifoAllocationPeriodInput,
  PaymentLikeForSummary,
  PaymentScopedAllocationLike,
  ScheduleComparisonTargetRow,
  TermSliceRecord,
} from '@/features/financial';
import {
  SecureSessionStorageError,
  SupabaseConfigurationError,
} from '@/lib/supabase/types';

function makeSlice(overrides: Partial<TermSliceRecord> = {}): TermSliceRecord {
  return {
    termId: '11111111-1111-4111-8111-111111111111',
    effectiveFrom: '2026-10-01',
    sliceStart: '2026-10-01',
    sliceEndExclusive: '2026-11-01',
    days: 31,
    rentAmountPaise: 850000,
    exactNumeratorPaise: 26350000,
    ...overrides,
  };
}

function makePeriod(
  overrides: Partial<AggregatableBillingPeriod> = {}
): AggregatableBillingPeriod {
  return {
    id: '22222222-2222-4222-8222-222222222221',
    billingCycle: 'monthly',
    periodStart: '2026-10-01',
    periodEndExclusive: '2026-11-01',
    dueDate: '2026-10-05',
    occupiedDays: 31,
    denominatorDays: 31,
    calculatedAmountPaise: 850000,
    termSlices: [makeSlice()],
    status: 'calculated',
    ...overrides,
  };
}

function makePreviewRow(
  overrides: Partial<ScheduleComparisonTargetRow> = {}
): ScheduleComparisonTargetRow {
  return {
    periodStart: '2026-10-01',
    periodEndExclusive: '2026-11-01',
    dueDate: '2026-10-05',
    occupiedDays: 31,
    denominatorDays: 31,
    calculatedAmountPaise: 850000,
    termSlices: [makeSlice()],
    ...overrides,
  };
}

describe('Shared Financial Foundation — Paise Parsing & Arithmetic', () => {
  it('parses whole rupees, 1-decimal, 2-decimal, Indian commas, and ₹ symbol cleanly without float drift', () => {
    assert.deepEqual(parseRupeesToPaise('8500'), { ok: true, paise: 850000 });
    assert.deepEqual(parseRupeesToPaise('8500.5'), { ok: true, paise: 850050 });
    assert.deepEqual(parseRupeesToPaise('8500.50'), { ok: true, paise: 850050 });
    assert.deepEqual(parseRupeesToPaise('₹12,500.75'), {
      ok: true,
      paise: 1250075,
    });
    assert.deepEqual(parseRupeesToPaise('  1,00,000.01  '), {
      ok: true,
      paise: 10000001,
    });
    // Classic IEEE-754 float trap values: 19.99 * 100 = 1998.9999999999998 in float
    assert.deepEqual(parseRupeesToPaise('19.99'), { ok: true, paise: 1999 });
    assert.deepEqual(parseRupeesToPaise('0.01'), { ok: true, paise: 1 });
  });

  it('rejects zero by default but permits zero when allowZero is true', () => {
    const defaultZero = parseRupeesToPaise('0');
    assert.equal(defaultZero.ok, false);
    if (!defaultZero.ok) {
      assert.match(defaultZero.error, /greater than ₹0/);
    }

    assert.deepEqual(parseRupeesToPaise('0.00', { allowZero: true }), {
      ok: true,
      paise: 0,
    });
  });

  it('rejects malformed, negative, >2-decimal, scientific, and unsafe-integer amounts', () => {
    const invalidInputs = [
      '',
      '   ',
      '-500',
      '₹-10',
      '100.123',
      '100.',
      '.50',
      '1e5',
      'abc',
      '12.3.4',
      '900719925474100', // * 100 exceeds Number.MAX_SAFE_INTEGER
    ];

    for (const raw of invalidInputs) {
      const res = parseRupeesToPaise(raw, { fieldLabel: 'Rent amount' });
      assert.equal(res.ok, false, `Expected "${raw}" to be rejected`);
    }
  });

  it('formats paise back for editable input without currency symbols or trailing .00', () => {
    assert.equal(formatPaiseForInput(850000), '8500');
    assert.equal(formatPaiseForInput(850050), '8500.50');
    assert.equal(formatPaiseForInput(850005), '8500.05');
    assert.equal(formatPaiseForInput(0), '0');
    assert.equal(formatPaiseForInput(-100), '');
  });

  it('performs safe integer paise addition and clamped non-negative subtraction', () => {
    assert.equal(addPaiseSafe([850000, 900050, 125]), 1750175);
    assert.equal(addPaiseSafe([]), 0);
    assert.throws(() => addPaiseSafe([100.5]), RangeError);

    assert.equal(subtractPaiseNonNegativeSafe(850000, 500000), 350000);
    assert.equal(subtractPaiseNonNegativeSafe(500000, 850000), 0);
    assert.throws(() => subtractPaiseNonNegativeSafe(10.5, 5), RangeError);
  });
});

describe('Shared Financial Foundation — SQLSTATE Error Mapping', () => {
  it('maps 42501 / PGRST301 / 403 to permission without raw SQL leakage', () => {
    const rls = classifyAndMapFinancialError(
      { code: '42501', message: 'new row violates row-level security policy' },
      'create_agreement'
    );
    assert.equal(rls.category, 'permission');
    assert.equal(rls.isAmbiguousNetwork, false);
    assert.match(rls.message, /Only the owner of an active property/i);
    assert.doesNotMatch(rls.message, /row-level security/i);
  });

  it('maps 40001 concurrency and all 23505 unique constraint violations accurately', () => {
    assert.equal(
      classifyAndMapFinancialError(
        { code: '40001', message: 'could not serialize access' },
        'generate_periods'
      ).category,
      'concurrency'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "rent_agreements_property_number_uidx"',
        },
        'create_agreement'
      ).category,
      'duplicate_number'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23505',
          details: 'Key violates rent_agreements_one_active_per_stay_uidx',
        },
        'activate_agreement'
      ).category,
      'duplicate_active_agreement'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "rent_agreement_terms_agreement_effective_uq"',
        },
        'add_term'
      ).category,
      'duplicate_term_date'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "rent_billing_periods_active_period_uidx"',
        },
        'generate_periods'
      ).category,
      'conflict'
    );
  });

  it('maps 23503 and 23514 domain constraint checks cleanly without raw DB strings', () => {
    assert.equal(
      classifyAndMapFinancialError(
        { code: '23503', message: 'violates foreign key constraint' },
        'create_agreement'
      ).category,
      'relationship'
    );

    assert.equal(
      classifyAndMapFinancialError(
        { code: '23514', message: 'Closed rent agreements are immutable.' },
        'end_agreement'
      ).category,
      'immutable'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message:
            'Rent terms cannot be modified once an agreement is active.',
        },
        'update_draft_term'
      ).category,
      'immutable'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message: 'Active rent agreements require an active tenant stay.',
        },
        'activate_agreement'
      ).category,
      'stay_conflict'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message:
            'Effective_from cannot precede agreement start_date (2026-10-01).',
        },
        'add_term'
      ).category,
      'validation'
    );
  });

  it('distinguishes PGRST116 stale_record on mutations from not_found on loads', () => {
    assert.equal(
      classifyAndMapFinancialError(
        { code: 'PGRST116', message: '0 rows' },
        'activate_agreement'
      ).category,
      'stale_record'
    );
    assert.equal(
      classifyAndMapFinancialError(
        { code: 'PGRST116', message: '0 rows' },
        'load'
      ).category,
      'not_found'
    );
  });

  it('classifies auth, config, and ambiguous write network vs safe read network errors', () => {
    assert.equal(
      classifyAndMapFinancialError(
        new SupabaseConfigurationError('missing url', [
          {
            code: 'MISSING_SUPABASE_URL',
            variable: 'EXPO_PUBLIC_SUPABASE_URL',
            message: 'Missing URL',
          },
        ]),
        'load'
      ).category,
      'config'
    );
    assert.equal(
      classifyAndMapFinancialError(
        new SecureSessionStorageError('STORAGE_UNAVAILABLE', 'locked'),
        'load'
      ).category,
      'config'
    );
    assert.equal(
      classifyAndMapFinancialError(
        { status: 401, message: 'JWT expired' },
        'create_agreement'
      ).category,
      'auth'
    );

    const readNet = classifyAndMapFinancialError(
      { name: 'AbortError', message: 'Network request failed' },
      'load'
    );
    assert.equal(readNet.category, 'network');
    assert.equal(readNet.isAmbiguousNetwork, false);

    const writeNet = classifyAndMapFinancialError(
      { status: 504, message: 'Gateway timeout' },
      'generate_periods'
    );
    assert.equal(writeNet.category, 'network');
    assert.equal(writeNet.isAmbiguousNetwork, true);
  });
});

describe('Shared Financial Foundation — Aggregators & Schedule Comparator', () => {
  it('sums only calculated periods and never fabricates paid/remaining without explicit allocations', () => {
    const periods: AggregatableBillingPeriod[] = [
      makePeriod({
        id: 'p-1',
        periodStart: '2026-10-01',
        periodEndExclusive: '2026-11-01',
        occupiedDays: 31,
        calculatedAmountPaise: 850000,
        status: 'calculated',
      }),
      makePeriod({
        id: 'p-2-old',
        periodStart: '2026-11-01',
        periodEndExclusive: '2026-12-01',
        occupiedDays: 30,
        calculatedAmountPaise: 850000,
        status: 'superseded',
      }),
      makePeriod({
        id: 'p-2-new',
        periodStart: '2026-11-01',
        periodEndExclusive: '2026-12-01',
        occupiedDays: 30,
        calculatedAmountPaise: 920050,
        status: 'calculated',
      }),
    ];

    assert.equal(sumCalculatedBillingPeriodsPaise(periods), 1770050);

    const withoutAlloc = computePeriodAllocationSummary(periods[0]);
    assert.equal(withoutAlloc.hasAllocationData, false);
    assert.equal(withoutAlloc.allocatedPaise, null);
    assert.equal(withoutAlloc.remainingDuePaise, null);

    const summaryWithoutAlloc = summarizeAgreementBilling(periods);
    assert.equal(summaryWithoutAlloc.calculatedPeriodCount, 2);
    assert.equal(summaryWithoutAlloc.supersededPeriodCount, 1);
    assert.equal(summaryWithoutAlloc.totalCalculatedPaise, 1770050);
    assert.equal(summaryWithoutAlloc.totalOccupiedDays, 61);
    assert.equal(summaryWithoutAlloc.coveredStartDate, '2026-10-01');
    assert.equal(summaryWithoutAlloc.coveredEndExclusive, '2026-12-01');
    assert.equal(summaryWithoutAlloc.hasAllocationData, false);
    assert.equal(summaryWithoutAlloc.totalAllocatedPaise, null);
    assert.equal(summaryWithoutAlloc.totalRemainingDuePaise, null);

    const withAlloc = summarizeAgreementBilling(periods, [
      { billingPeriodId: 'p-1', amountPaise: 500000, status: 'active' },
      { billingPeriodId: 'p-1', amountPaise: 200000, status: 'reversed' },
      { billingPeriodId: 'p-2-old', amountPaise: 850000, status: 'active' },
    ]);
    assert.equal(withAlloc.hasAllocationData, true);
    assert.equal(withAlloc.totalAllocatedPaise, 500000);
    assert.equal(withAlloc.totalRemainingDuePaise, 1270050);
  });

  it('compares schedule preview accurately against persisted calculated periods', () => {
    const persisted = [
      makePeriod({
        id: 'p-1',
        periodStart: '2026-10-01',
        periodEndExclusive: '2026-11-01',
        calculatedAmountPaise: 850000,
        status: 'calculated',
      }),
      makePeriod({
        id: 'p-1-superseded',
        periodStart: '2026-10-01',
        periodEndExclusive: '2026-11-01',
        calculatedAmountPaise: 700000,
        status: 'superseded',
      }),
    ];

    const matchingPreview = [makePreviewRow()];
    assert.equal(
      compareSchedulePreviewToPersisted(matchingPreview, persisted).matches,
      true
    );

    const changedAmountPreview = [
      makePreviewRow({ calculatedAmountPaise: 900000 }),
    ];
    const diff = compareSchedulePreviewToPersisted(
      changedAmountPreview,
      persisted
    );
    assert.equal(diff.matches, false);
    assert.deepEqual(diff.mismatchedPeriodStarts, ['2026-10-01']);

    const extraMissingPreview = [
      makePreviewRow(),
      makePreviewRow({
        periodStart: '2026-11-01',
        periodEndExclusive: '2026-12-01',
      }),
    ];
    const missingDiff = compareSchedulePreviewToPersisted(
      extraMissingPreview,
      persisted
    );
    assert.equal(missingDiff.matches, false);
    assert.deepEqual(missingDiff.missingPeriodStarts, ['2026-11-01']);
  });
});

describe('Shared Financial Foundation — Stage 11C Payment SQLSTATE Mapping', () => {
  it('maps payment unique constraints, concurrency, permissions, and PGRST116 accurately', () => {
    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "payments_property_idempotency_uidx"',
        },
        'record_payment'
      ).category,
      'idempotency_conflict'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "payments_supersedes_uidx"',
        },
        'replace_payment'
      ).category,
      'already_superseded'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "payment_allocations_one_active_pair_uidx"',
        },
        'allocate_payment'
      ).category,
      'conflict'
    );

    const permPayment = classifyAndMapFinancialError(
      { code: '42501', message: 'permission denied' },
      'record_payment'
    );
    assert.equal(permPayment.category, 'permission');
    assert.match(permPayment.message, /record, allocate, reverse, or replace/i);

    const permAudit = classifyAndMapFinancialError(
      { code: '42501', message: 'permission denied' },
      'load_audit_logs'
    );
    assert.equal(permAudit.category, 'permission');
    assert.match(permAudit.message, /audit logs/i);

    assert.equal(
      classifyAndMapFinancialError(
        { code: '40001', message: 'serialization failure' },
        'allocate_payment'
      ).category,
      'concurrency'
    );

    assert.equal(
      classifyAndMapFinancialError(
        { code: 'PGRST116', message: '0 rows' },
        'reverse_payment'
      ).category,
      'stale_record'
    );
  });

  it('maps 23514 payment and allocation domain constraints cleanly without raw SQL exposure', () => {
    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message: 'Payment method bank_transfer requires a non-empty reference',
        },
        'record_payment'
      ).category,
      'reference_required'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message: 'Inactive payment method legacy_wallet cannot be used',
        },
        'record_payment'
      ).category,
      'inactive_method'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message:
            'Idempotency key already used with a different rent payment payload',
        },
        'record_payment'
      ).category,
      'idempotency_conflict'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message:
            'Allocation amount 900000 exceeds billing period remaining balance (500000)',
        },
        'allocate_payment'
      ).category,
      'over_allocation'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message:
            'Cannot reverse payment pay-1 while active allocations still exist; reverse active allocations first',
        },
        'reverse_payment'
      ).category,
      'active_allocations_exist'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message: 'Cannot allocate payment to a superseded billing period',
        },
        'allocate_payment'
      ).category,
      'immutable'
    );

    assert.equal(
      classifyAndMapFinancialError(
        {
          code: '23514',
          message:
            'payment_id and non-empty reversal_reason (<= 500 chars) are required',
        },
        'reverse_payment'
      ).category,
      'validation'
    );
  });

  it('treats load_payment_methods and load_audit_logs network errors as non-ambiguous', () => {
    assert.equal(
      classifyAndMapFinancialError(
        { name: 'AbortError', message: 'timeout' },
        'load_payment_methods'
      ).isAmbiguousNetwork,
      false
    );
    assert.equal(
      classifyAndMapFinancialError(
        { status: 504, message: 'timeout' },
        'load_audit_logs'
      ).isAmbiguousNetwork,
      false
    );
    assert.equal(
      classifyAndMapFinancialError(
        { status: 504, message: 'timeout' },
        'record_payment'
      ).isAmbiguousNetwork,
      true
    );
  });
});

describe('Shared Financial Foundation — Payment Math, Conservation & FIFO Planner', () => {
  it('enforces payment allocation conservation and strips advance credit from reversed payments', () => {
    const postedPayment: PaymentLikeForSummary = {
      id: 'pay-1',
      propertyId: 'prop-1',
      stayId: 'stay-1',
      amountPaise: 1500000,
      status: 'posted',
    };

    const allocs: PaymentScopedAllocationLike[] = [
      {
        id: 'a-1',
        paymentId: 'pay-1',
        billingPeriodId: 'per-1',
        amountPaise: 850000,
        status: 'active',
      },
      {
        id: 'a-2',
        paymentId: 'pay-1',
        billingPeriodId: 'per-2',
        amountPaise: 200000,
        status: 'reversed',
      },
      {
        id: 'a-3',
        paymentId: 'pay-other',
        billingPeriodId: 'per-1',
        amountPaise: 100000,
        status: 'active',
      },
    ];

    const summary = computePaymentAllocationSummary(postedPayment, allocs);
    assert.equal(summary.activeAllocatedPaise, 850000);
    assert.equal(summary.unallocatedPaise, 650000);
    assert.equal(
      summary.activeAllocatedPaise + summary.unallocatedPaise,
      postedPayment.amountPaise
    );
    assert.equal(summary.reversedAllocationTotalPaise, 200000);
    assert.equal(summary.hasUnallocatedAdvance, true);
    assert.equal(summary.isFullyAllocated, false);

    const reversedPayment: PaymentLikeForSummary = {
      id: 'pay-2',
      amountPaise: 500000,
      status: 'reversed',
    };
    const revSummary = computePaymentAllocationSummary(reversedPayment, [
      {
        id: 'a-rev',
        paymentId: 'pay-2',
        billingPeriodId: 'per-1',
        amountPaise: 500000,
        status: 'reversed',
      },
    ]);
    assert.equal(revSummary.activeAllocatedPaise, 0);
    assert.equal(revSummary.unallocatedPaise, 0);
    assert.equal(revSummary.hasUnallocatedAdvance, false);

    assert.throws(
      () =>
        computePaymentAllocationSummary(postedPayment, [
          {
            paymentId: 'pay-1',
            billingPeriodId: 'per-1',
            amountPaise: 1600000,
            status: 'active',
          },
        ]),
      RangeError
    );
  });

  it('builds deterministic FIFO suggestions skipping superseded, settled, and already-paired periods', () => {
    const periods: FifoAllocationPeriodInput[] = [
      {
        id: 'per-dec',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        periodStart: '2026-12-01',
        periodEndExclusive: '2027-01-01',
        dueDate: '2026-12-05',
        calculatedAmountPaise: 850000,
        status: 'calculated',
      },
      {
        id: 'per-oct-sup',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        periodStart: '2026-10-01',
        periodEndExclusive: '2026-11-01',
        dueDate: '2026-10-05',
        calculatedAmountPaise: 850000,
        status: 'superseded',
      },
      {
        id: 'per-oct',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        periodStart: '2026-10-01',
        periodEndExclusive: '2026-11-01',
        dueDate: '2026-10-05',
        calculatedAmountPaise: 850000,
        status: 'calculated',
      },
      {
        id: 'per-nov',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        periodStart: '2026-11-01',
        periodEndExclusive: '2026-12-01',
        dueDate: '2026-11-05',
        calculatedAmountPaise: 850000,
        status: 'calculated',
      },
    ];

    const existingAllocs: PaymentScopedAllocationLike[] = [
      // per-oct already has 5000 INR active allocation from pay-existing (not pay-new)
      {
        paymentId: 'pay-existing',
        billingPeriodId: 'per-oct',
        amountPaise: 500000,
        status: 'active',
      },
      // per-nov already has an active allocation from pay-2 (so pay-2 must skip per-nov!)
      {
        paymentId: 'pay-2',
        billingPeriodId: 'per-nov',
        amountPaise: 100000,
        status: 'active',
      },
    ];

    // New payment of 15,000 INR: fills per-oct remaining (3,500), per-nov remaining (7,500),
    // and puts 4,000 into per-dec.
    const planNew = buildFifoAllocationPlan({
      availablePaise: 1500000,
      propertyId: 'prop-1',
      stayId: 'stay-1',
      periods,
      existingAllocations: existingAllocs,
    });
    assert.equal(planNew.items.length, 3);
    assert.deepEqual(
      planNew.items.map((i) => ({
        id: i.billingPeriodId,
        suggested: i.suggestedAmountPaise,
        isSuggested: i.isSuggested,
      })),
      [
        { id: 'per-oct', suggested: 350000, isSuggested: true },
        { id: 'per-nov', suggested: 750000, isSuggested: true },
        { id: 'per-dec', suggested: 400000, isSuggested: true },
      ]
    );
    assert.equal(planNew.totalSuggestedPaise, 1500000);
    assert.equal(planNew.leftoverAdvancePaise, 0);

    // Existing payment pay-2 allocating 14,000 INR must skip per-nov (already active pair)
    // and leave 2,000 INR unallocated advance after filling per-oct (3,500) + per-dec (8,500).
    const planExistingPay2 = buildFifoAllocationPlan({
      availablePaise: 1400000,
      paymentId: 'pay-2',
      propertyId: 'prop-1',
      stayId: 'stay-1',
      periods,
      existingAllocations: existingAllocs,
    });
    assert.deepEqual(
      planExistingPay2.items.map((i) => ({
        id: i.billingPeriodId,
        suggested: i.suggestedAmountPaise,
      })),
      [
        { id: 'per-oct', suggested: 350000 },
        { id: 'per-dec', suggested: 850000 },
      ]
    );
    assert.equal(planExistingPay2.totalSuggestedPaise, 1200000);
    assert.equal(planExistingPay2.leftoverAdvancePaise, 200000);
  });

  it('summarizes stay financials cleanly without cross-stay contamination', () => {
    const periods: FifoAllocationPeriodInput[] = [
      {
        id: 'per-s1',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        periodStart: '2026-10-01',
        periodEndExclusive: '2026-11-01',
        dueDate: '2026-10-05',
        calculatedAmountPaise: 850000,
        status: 'calculated',
      },
      {
        id: 'per-s2',
        propertyId: 'prop-1',
        stayId: 'stay-2',
        periodStart: '2026-11-01',
        periodEndExclusive: '2026-12-01',
        dueDate: '2026-11-05',
        calculatedAmountPaise: 900000,
        status: 'calculated',
      },
    ];

    const payments: PaymentLikeForSummary[] = [
      {
        id: 'pay-s1',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        amountPaise: 1000000,
        status: 'posted',
      },
      {
        id: 'pay-s1-rev',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        amountPaise: 200000,
        status: 'reversed',
      },
      {
        id: 'pay-s2',
        propertyId: 'prop-1',
        stayId: 'stay-2',
        amountPaise: 900000,
        status: 'posted',
      },
    ];

    const allocations: PaymentScopedAllocationLike[] = [
      {
        paymentId: 'pay-s1',
        billingPeriodId: 'per-s1',
        propertyId: 'prop-1',
        stayId: 'stay-1',
        amountPaise: 850000,
        status: 'active',
      },
      {
        paymentId: 'pay-s2',
        billingPeriodId: 'per-s2',
        propertyId: 'prop-1',
        stayId: 'stay-2',
        amountPaise: 900000,
        status: 'active',
      },
    ];

    const summary = summarizeStayFinancials({
      stayId: 'stay-1',
      propertyId: 'prop-1',
      periods,
      payments,
      allocations,
    });

    assert.equal(summary.calculatedPeriodCount, 1);
    assert.equal(summary.calculatedRentTotalPaise, 850000);
    assert.equal(summary.activeAllocatedToCalculatedPeriodsPaise, 850000);
    assert.equal(summary.calculatedRentOutstandingPaise, 0);
    assert.equal(summary.postedPaymentCount, 1);
    assert.equal(summary.postedPaymentTotalPaise, 1000000);
    assert.equal(summary.activeAllocatedFromPostedPaymentsPaise, 850000);
    assert.equal(summary.unallocatedAdvancePaise, 150000);
    assert.equal(summary.reversedPaymentCount, 1);
    assert.equal(summary.reversedPaymentTotalPaise, 200000);
  });
});
