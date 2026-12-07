/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  type StayPaymentsLoadCursor,
  advanceFocusRecoveryOnFocus,
  evaluateStayPaymentsSync,
} from '../focus-recovery';
import { createPaymentController } from '../payment-controller';
import type {
  PaymentAllocationDbRow,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentDbRow,
  PaymentMethodDbRow,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
  StayPaymentsState,
} from '../types';

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_2 = '33333333-3333-4333-8333-333333333332';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const STAY_2 = '44444444-4444-4444-8444-444444444442';
const STAY_T2 = '44444444-4444-4444-8444-444444444443';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const BED_2 = '55555555-5555-4555-8555-555555555552';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const AGR_2 = '66666666-6666-4666-8666-666666666662';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PER_2 = '77777777-7777-4777-8777-777777777772';
const PER_STAY_2 = '77777777-7777-4777-8777-777777777775';
const PAY_1 = '88888888-8888-4888-8888-888888888881';
const PAY_2 = '88888888-8888-4888-8888-888888888882';
const PAY_3 = '88888888-8888-4888-8888-888888888883';
const PAY_4 = '88888888-8888-4888-8888-888888888884';
const ALLOC_1 = '99999999-9999-4999-8999-999999999991';

function defaultMethodsRows(): PaymentMethodDbRow[] {
  return [
    {
      code: 'cash',
      label: 'Cash',
      requires_reference: false,
      is_active: true,
      sort_order: 10,
      created_at: '2026-10-01T00:00:00Z',
    },
    {
      code: 'upi',
      label: 'UPI',
      requires_reference: false,
      is_active: true,
      sort_order: 20,
      created_at: '2026-10-01T00:00:00Z',
    },
  ];
}

function makeStayRow(
  overrides: Partial<PaymentStayContextDbRow> = {}
): PaymentStayContextDbRow {
  return {
    id: STAY_1,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    bed_id: BED_1,
    previous_stay_id: null,
    check_in_date: '2026-10-01',
    check_out_date: null,
    status: 'active',
    ...overrides,
  };
}

function makePeriodRow(
  overrides: Partial<PaymentBillingPeriodDbRow> = {}
): PaymentBillingPeriodDbRow {
  return {
    id: PER_1,
    property_id: PROP_1,
    agreement_id: AGR_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    billing_cycle: 'monthly',
    period_start: '2026-10-01',
    period_end_exclusive: '2026-11-01',
    due_date: '2026-10-05',
    occupied_days: 31,
    denominator_days: 31,
    calculated_amount_paise: 850000,
    status: 'calculated',
    created_at: '2026-10-01T10:00:00Z',
    ...overrides,
  };
}

function makePaymentRow(overrides: Partial<PaymentDbRow> = {}): PaymentDbRow {
  return {
    id: PAY_1,
    property_id: PROP_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    payment_date: '2026-10-10',
    amount_paise: 850000,
    payment_method_code: 'upi',
    reference: 'UTR-1001',
    notes: null,
    status: 'posted',
    supersedes_payment_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_reason: null,
    idempotency_key: null,
    idempotency_request_hash: null,
    recorded_by: USER_OWNER,
    created_at: '2026-10-10T10:00:00Z',
    updated_at: '2026-10-10T10:00:00Z',
    ...overrides,
  };
}

function makeAllocationRow(
  overrides: Partial<PaymentAllocationDbRow> = {}
): PaymentAllocationDbRow {
  return {
    id: ALLOC_1,
    payment_id: PAY_1,
    billing_period_id: PER_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    property_id: PROP_1,
    amount_paise: 500000,
    status: 'active',
    allocation_source: 'manual',
    reconciled_from_allocation_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_reason: null,
    created_by: USER_OWNER,
    created_at: '2026-10-10T10:01:00Z',
    updated_at: '2026-10-10T10:01:00Z',
    ...overrides,
  };
}

function createFakeDb(
  overrides: Partial<PaymentDbClientLike> = {},
  initialData: {
    stays?: PaymentStayContextDbRow[];
    tenants?: PaymentTenantSummaryDbRow[];
    periods?: PaymentBillingPeriodDbRow[];
    payments?: PaymentDbRow[];
    allocations?: PaymentAllocationDbRow[];
  } = {}
) {
  const store = {
    methods: defaultMethodsRows(),
    stays: initialData.stays ?? [makeStayRow()],
    tenants: initialData.tenants ?? [
      {
        id: TENANT_1,
        property_id: PROP_1,
        full_name: 'Aarav Mehta',
        status: 'active',
      },
      {
        id: TENANT_2,
        property_id: PROP_1,
        full_name: 'Diya Nair',
        status: 'active',
      },
    ],
    periods: initialData.periods ?? [
      makePeriodRow({ id: PER_1, stay_id: STAY_1, calculated_amount_paise: 850000 }),
      makePeriodRow({
        id: PER_2,
        stay_id: STAY_1,
        period_start: '2026-11-01',
        period_end_exclusive: '2026-12-01',
        due_date: '2026-11-05',
        calculated_amount_paise: 850000,
      }),
    ],
    payments: initialData.payments ?? [],
    allocations: initialData.allocations ?? [],
  };

  const calls = {
    stayPaymentLoads: [] as { tenantId?: string; stayId: string }[],
    ledgerLoads: [] as { limit: number; offset: number }[],
    recordPayloads: [] as Parameters<PaymentDbClientLike['recordRentPayment']>[0][],
    reconcileIdempotencyLookups: 0,
  };

  let nextAllocSeq = 20;
  let nextPaySeq = 50;

  const base: PaymentDbClientLike = {
    async listPaymentMethods() {
      return { data: [...store.methods], error: null };
    },
    async listPaymentsForProperty(propertyId, opts) {
      calls.ledgerLoads.push({ limit: opts.limit, offset: opts.offset });
      const filtered = store.payments
        .filter((p) => {
          if (p.property_id !== propertyId) return false;
          if (opts.statusFilter && opts.statusFilter !== 'all') {
            return p.status === opts.statusFilter;
          }
          return true;
        })
        .sort((a, b) => b.payment_date.localeCompare(a.payment_date));
      return {
        data: filtered.slice(opts.offset, opts.offset + opts.limit),
        error: null,
      };
    },
    async listPaymentsForStay(propertyId, stayId) {
      calls.stayPaymentLoads.push({ stayId });
      return {
        data: store.payments.filter(
          (p) => p.property_id === propertyId && p.stay_id === stayId
        ),
        error: null,
      };
    },
    async getPaymentById(propertyId, paymentId) {
      return {
        data:
          store.payments.find(
            (p) => p.property_id === propertyId && p.id === paymentId
          ) ?? null,
        error: null,
      };
    },
    async getPaymentByIdempotencyKey(propertyId, key) {
      calls.reconcileIdempotencyLookups += 1;
      return {
        data:
          store.payments.find(
            (p) => p.property_id === propertyId && p.idempotency_key === key
          ) ?? null,
        error: null,
      };
    },
    async getPaymentBySupersedesPaymentId(propertyId, supersedesPaymentId) {
      return {
        data:
          store.payments.find(
            (p) =>
              p.property_id === propertyId &&
              p.supersedes_payment_id === supersedesPaymentId
          ) ?? null,
        error: null,
      };
    },
    async listSupersedingPaymentsForIds(propertyId, supersededIds) {
      return {
        data: store.payments.filter(
          (p) =>
            p.property_id === propertyId &&
            p.supersedes_payment_id !== null &&
            supersededIds.includes(p.supersedes_payment_id)
        ),
        error: null,
      };
    },
    async getAllocationById(propertyId, allocationId) {
      return {
        data:
          store.allocations.find(
            (a) => a.property_id === propertyId && a.id === allocationId
          ) ?? null,
        error: null,
      };
    },
    async listAllocationsForPaymentIds(propertyId, paymentIds) {
      return {
        data: store.allocations.filter(
          (a) => a.property_id === propertyId && paymentIds.includes(a.payment_id)
        ),
        error: null,
      };
    },
    async listAllocationsForStay(propertyId, stayId) {
      return {
        data: store.allocations.filter(
          (a) => a.property_id === propertyId && a.stay_id === stayId
        ),
        error: null,
      };
    },
    async listBillingPeriodsForIds(propertyId, periodIds) {
      return {
        data: store.periods.filter(
          (p) => p.property_id === propertyId && periodIds.includes(p.id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForStay(propertyId, stayId) {
      return {
        data: store.periods.filter(
          (p) => p.property_id === propertyId && p.stay_id === stayId
        ),
        error: null,
      };
    },
    async getStayById(propertyId, stayId) {
      return {
        data:
          store.stays.find(
            (s) => s.property_id === propertyId && s.id === stayId
          ) ?? null,
        error: null,
      };
    },
    async listStaysForTenant(propertyId, tenantId) {
      return {
        data: store.stays.filter(
          (s) => s.property_id === propertyId && s.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listStaysForIds(propertyId, stayIds) {
      return {
        data: store.stays.filter(
          (s) => s.property_id === propertyId && stayIds.includes(s.id)
        ),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      return {
        data: store.tenants.filter(
          (t) => t.property_id === propertyId && tenantIds.includes(t.id)
        ),
        error: null,
      };
    },
    async listFinancialAuditLogsForPayment() {
      return { data: [], error: null };
    },
    async recordRentPayment(payload) {
      calls.recordPayloads.push(payload);
      nextPaySeq += 1;
      const paymentId = `88888888-8888-4888-8888-8888888888${String(nextPaySeq).padStart(2, '0')}`;
      const stay = store.stays.find((s) => s.id === payload.stayId);
      store.payments.push(
        makePaymentRow({
          id: paymentId,
          property_id: stay?.property_id ?? PROP_1,
          stay_id: payload.stayId,
          tenant_id: stay?.tenant_id ?? TENANT_1,
          payment_date: payload.paymentDate,
          amount_paise: payload.amountPaise,
          payment_method_code: payload.paymentMethodCode,
          reference: payload.reference,
          notes: payload.notes,
          idempotency_key: payload.idempotencyKey,
          status: 'posted',
        })
      );
      if (payload.allocations) {
        for (const item of payload.allocations) {
          nextAllocSeq += 1;
          store.allocations.push(
            makeAllocationRow({
              id: `99999999-9999-4999-8999-9999999999${String(nextAllocSeq).padStart(2, '0')}`,
              payment_id: paymentId,
              billing_period_id: item.billing_period_id,
              stay_id: payload.stayId,
              tenant_id: stay?.tenant_id ?? TENANT_1,
              property_id: stay?.property_id ?? PROP_1,
              amount_paise: item.amount_paise,
              status: 'active',
            })
          );
        }
      }
      return { data: paymentId, error: null };
    },
    async allocatePaymentToPeriod() {
      return { data: ALLOC_1, error: null };
    },
    async reversePaymentAllocation() {
      return { error: null };
    },
    async reverseRentPayment() {
      return { error: null };
    },
    async recordReplacementPayment() {
      return { data: PAY_2, error: null };
    },
  };

  return {
    client: { ...base, ...overrides },
    calls,
    store,
  };
}

describe('Stage 11C-C Corrective Hardening — Regression Tests', () => {
  it('1. Returning to Tenant Detail after cancelling payment recording reloads stay financial data', async () => {
    const { client, calls } = createFakeDb(
      {},
      {
        payments: [makePaymentRow({ id: PAY_1, amount_paise: 500000 })],
        allocations: [
          makeAllocationRow({
            id: ALLOC_1,
            payment_id: PAY_1,
            billing_period_id: PER_1,
            amount_paise: 500000,
          }),
        ],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Simulate Tenant Detail initial mount load
    let wasBlurred = false;
    let focusNonce = 0;
    let lastLoaded: StayPaymentsLoadCursor | null = null;
    let prevStatus: StayPaymentsState['loadStatus'] = 'idle';

    const initialFocus = advanceFocusRecoveryOnFocus(wasBlurred, focusNonce);
    wasBlurred = initialFocus.nextWasBlurred;
    focusNonce = initialFocus.nextNonce;
    assert.equal(initialFocus.didRecoverFocus, false);

    const initialDecision = evaluateStayPaymentsSync({
      canViewPayments: true,
      stayStatus: 'ready',
      tenantId: TENANT_1,
      selectedStayId: STAY_1,
      focusNonce,
      stayPaymentsLoadStatus: controller.getSnapshot().stayPayments.loadStatus,
      lastLoaded,
      prevLoadStatus: prevStatus,
    });
    lastLoaded = initialDecision.nextLastLoaded;
    prevStatus = initialDecision.nextPrevLoadStatus;
    assert.equal(initialDecision.shouldLoad, true);
    await controller.loadStayPayments(TENANT_1, STAY_1);
    assert.equal(calls.stayPaymentLoads.length, 1);
    assert.equal(controller.getSnapshot().stayPayments.loadStatus, 'ready');

    // Navigate to Record Payment -> Tenant Detail blurs, Record Payment loads another tenant or cancels back
    wasBlurred = true;
    await controller.loadStayPayments(TENANT_2, STAY_T2);

    // Cancel and return to Tenant Detail -> RecordPaymentScreen does NOT call clearStayPayments on unmount
    const recordSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/record.tsx'),
      'utf8'
    );
    assert.equal(/\bclearStayPayments\b/.test(recordSrc), false);

    // Tenant Detail regains focus
    const returnFocus = advanceFocusRecoveryOnFocus(wasBlurred, focusNonce);
    wasBlurred = returnFocus.nextWasBlurred;
    focusNonce = returnFocus.nextNonce;
    assert.equal(returnFocus.didRecoverFocus, true);
    assert.equal(focusNonce, 1);

    const returnDecision = evaluateStayPaymentsSync({
      canViewPayments: true,
      stayStatus: 'ready',
      tenantId: TENANT_1,
      selectedStayId: STAY_1,
      focusNonce,
      stayPaymentsLoadStatus: controller.getSnapshot().stayPayments.loadStatus,
      lastLoaded,
      prevLoadStatus: prevStatus,
    });
    assert.equal(returnDecision.shouldLoad, true);
    assert.equal(returnDecision.reason, 'focus_recovery');

    await controller.loadStayPayments(TENANT_1, STAY_1);
    const snap = controller.getSnapshot().stayPayments;
    assert.equal(snap.loadStatus, 'ready');
    assert.equal(snap.tenantId, TENANT_1);
    assert.equal(snap.stayId, STAY_1);
    assert.equal(snap.items.length, 1);
    assert.equal(snap.financialSummary?.activeAllocatedToCalculatedPeriodsPaise, 500000);
    controller.dispose();
  });

  it('2. Returning after successful recording displays updated payment and allocation balances', async () => {
    const { client } = createFakeDb();
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadStayPayments(TENANT_1, STAY_1);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.calculatedRentOutstandingPaise,
      1700000
    );

    // Owner records ₹12,000 payment (₹8,500 allocated to PER_1, ₹3,500 left as advance)
    const rec = await controller.recordRentPayment(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '12000',
        paymentMethodCode: 'upi',
        reference: 'UTR-NEW-1',
        allocations: [{ billingPeriodId: PER_1, amountPaise: 850000 }],
      },
      { blockEditedPayloadWhenAmbiguous: true }
    );
    assert.equal(rec.ok, true);

    // Tenant Detail regains focus after navigating back from confirmation
    const returnFocus = advanceFocusRecoveryOnFocus(true, 0);
    const decision = evaluateStayPaymentsSync({
      canViewPayments: true,
      stayStatus: 'ready',
      tenantId: TENANT_1,
      selectedStayId: STAY_1,
      focusNonce: returnFocus.nextNonce,
      stayPaymentsLoadStatus: controller.getSnapshot().stayPayments.loadStatus,
      lastLoaded: { tenantId: TENANT_1, stayId: STAY_1, focusNonce: 0 },
      prevLoadStatus: 'ready',
    });
    assert.equal(decision.shouldLoad, true);

    await controller.loadStayPayments(TENANT_1, STAY_1);
    const updated = controller.getSnapshot().stayPayments;
    assert.equal(updated.loadStatus, 'ready');
    assert.equal(updated.items.length, 1);
    assert.equal(updated.financialSummary?.postedPaymentTotalPaise, 1200000);
    assert.equal(updated.financialSummary?.activeAllocatedToCalculatedPeriodsPaise, 850000);
    assert.equal(updated.financialSummary?.calculatedRentOutstandingPaise, 850000);
    assert.equal(updated.financialSummary?.unallocatedAdvancePaise, 350000);
    controller.dispose();
  });

  it('3. A cleared stay-payment context can be safely rehydrated', async () => {
    const { client } = createFakeDb(
      {},
      {
        payments: [makePaymentRow({ id: PAY_1, amount_paise: 400000 })],
      }
    );
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadStayPayments(TENANT_1, STAY_1);
    assert.equal(controller.getSnapshot().stayPayments.loadStatus, 'ready');

    // Simulate external clearStayPayments()
    controller.clearStayPayments();
    assert.equal(controller.getSnapshot().stayPayments.tenantId, null);
    assert.equal(controller.getSnapshot().stayPayments.stayId, null);
    assert.equal(controller.getSnapshot().stayPayments.loadStatus, 'idle');

    // Both focus/clear sync recovery AND fallback refreshStayPayments safely rehydrate
    const syncDecision = evaluateStayPaymentsSync({
      canViewPayments: true,
      stayStatus: 'ready',
      tenantId: TENANT_1,
      selectedStayId: STAY_1,
      focusNonce: 0,
      stayPaymentsLoadStatus: controller.getSnapshot().stayPayments.loadStatus,
      lastLoaded: { tenantId: TENANT_1, stayId: STAY_1, focusNonce: 0 },
      prevLoadStatus: 'ready',
    });
    assert.equal(syncDecision.shouldLoad, true);
    assert.equal(syncDecision.reason, 'cleared_rehydration');

    // Without fallback args, refreshStayPayments keeps backward-compatible error
    const noArgRefresh = await controller.refreshStayPayments();
    assert.equal(noArgRefresh.ok, false);

    // With Tenant Detail fallback context, refreshStayPayments rehydrates cleanly
    const rehydrated = await controller.refreshStayPayments({
      tenantId: TENANT_1,
      stayId: STAY_1,
    });
    assert.equal(rehydrated.ok, true);
    const snap = controller.getSnapshot().stayPayments;
    assert.equal(snap.loadStatus, 'ready');
    assert.equal(snap.tenantId, TENANT_1);
    assert.equal(snap.stayId, STAY_1);
    assert.equal(snap.items.length, 1);
    controller.dispose();
  });

  it('4. Manual pull-to-refresh works after returning from payment recording', async () => {
    const { client, store } = createFakeDb();
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadStayPayments(TENANT_1, STAY_1);
    assert.equal(controller.getSnapshot().stayPayments.items.length, 0);

    // Simulate returning and a new payment existing on the server before pull-to-refresh
    store.payments.push(makePaymentRow({ id: PAY_1, amount_paise: 850000 }));
    const refreshRes = await controller.refreshStayPayments({
      tenantId: TENANT_1,
      stayId: STAY_1,
    });
    assert.equal(refreshRes.ok, true);
    assert.equal(controller.getSnapshot().stayPayments.loadStatus, 'ready');
    assert.equal(controller.getSnapshot().stayPayments.items.length, 1);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.postedPaymentTotalPaise,
      850000
    );

    const tenantDetailSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/tenants/[tenantId].tsx'),
      'utf8'
    );
    assert.match(tenantDetailSrc, /refreshStayPayments\(\{\s*tenantId,\s*stayId:\s*fallbackStayId/);
    controller.dispose();
  });

  it('5. Stay switching continues to isolate financial records across focus cycles', async () => {
    const stay1 = makeStayRow({
      id: STAY_1,
      bed_id: BED_1,
      status: 'transferred',
      check_out_date: '2026-10-20',
    });
    const stay2 = makeStayRow({
      id: STAY_2,
      bed_id: BED_2,
      previous_stay_id: STAY_1,
      check_in_date: '2026-10-20',
      status: 'active',
    });
    const perStay1 = makePeriodRow({
      id: PER_1,
      stay_id: STAY_1,
      agreement_id: AGR_1,
      calculated_amount_paise: 500000,
    });
    const perStay2 = makePeriodRow({
      id: PER_STAY_2,
      stay_id: STAY_2,
      agreement_id: AGR_2,
      calculated_amount_paise: 900000,
    });
    const payStay1 = makePaymentRow({
      id: PAY_1,
      stay_id: STAY_1,
      amount_paise: 700000,
    });
    const allocStay1 = makeAllocationRow({
      id: ALLOC_1,
      payment_id: PAY_1,
      billing_period_id: PER_1,
      stay_id: STAY_1,
      amount_paise: 500000,
    });

    const { client } = createFakeDb(
      {},
      {
        stays: [stay1, stay2],
        periods: [perStay1, perStay2],
        payments: [payStay1],
        allocations: [allocStay1],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Switch to historical transferred stay STAY_1
    await controller.loadStayPayments(TENANT_1, STAY_1);
    assert.equal(controller.getSnapshot().stayPayments.stayId, STAY_1);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.unallocatedAdvancePaise,
      200000
    );

    // Switch to active stay STAY_2
    await controller.loadStayPayments(TENANT_1, STAY_2);
    assert.equal(controller.getSnapshot().stayPayments.stayId, STAY_2);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.unallocatedAdvancePaise,
      0
    );
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.calculatedRentOutstandingPaise,
      900000
    );

    // Return to STAY_1 and simulate focus return after visiting Record Payment
    await controller.loadStayPayments(TENANT_1, STAY_1);
    const refocused = await controller.refreshStayPayments({
      tenantId: TENANT_1,
      stayId: STAY_1,
    });
    assert.equal(refocused.ok, true);
    assert.equal(controller.getSnapshot().stayPayments.stayId, STAY_1);
    assert.equal(controller.getSnapshot().stayPayments.items.length, 1);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.unallocatedAdvancePaise,
      200000
    );
    controller.dispose();
  });

  it('6. No repeated focus-refresh loop occurs on mount, ready transitions, failed stay reloads, or steady focus', () => {
    let wasBlurred = false;
    let focusNonce = 0;
    let lastLoaded: StayPaymentsLoadCursor | null = null;
    let prevStatus: StayPaymentsState['loadStatus'] = 'idle';
    let loadCalls = 0;

    const runSync = (status: StayPaymentsState['loadStatus']) => {
      const decision = evaluateStayPaymentsSync({
        canViewPayments: true,
        stayStatus: 'ready',
        tenantId: TENANT_1,
        selectedStayId: STAY_1,
        focusNonce,
        stayPaymentsLoadStatus: status,
        lastLoaded,
        prevLoadStatus: prevStatus,
      });
      lastLoaded = decision.nextLastLoaded;
      prevStatus = decision.nextPrevLoadStatus;
      if (decision.shouldLoad) {
        loadCalls += 1;
      }
      return decision;
    };

    // Initial focus on mount does NOT bump nonce; mount loads once
    const mountFocus = advanceFocusRecoveryOnFocus(wasBlurred, focusNonce);
    wasBlurred = mountFocus.nextWasBlurred;
    focusNonce = mountFocus.nextNonce;
    assert.equal(focusNonce, 0);

    assert.equal(runSync('idle').shouldLoad, true);
    assert.equal(loadCalls, 1);

    // State transitions loading -> ready -> steady renders must NEVER re-trigger
    assert.equal(runSync('loading').shouldLoad, false);
    assert.equal(runSync('ready').shouldLoad, false);
    assert.equal(runSync('ready').shouldLoad, false);
    // Repeated focus callback without blur must NOT bump nonce or reload
    const steadyFocus = advanceFocusRecoveryOnFocus(wasBlurred, focusNonce);
    focusNonce = steadyFocus.nextNonce;
    assert.equal(steadyFocus.didRecoverFocus, false);
    assert.equal(runSync('ready').shouldLoad, false);
    assert.equal(loadCalls, 1);

    // Blur -> Focus triggers exactly ONE reload
    wasBlurred = true;
    const recovered = advanceFocusRecoveryOnFocus(wasBlurred, focusNonce);
    wasBlurred = recovered.nextWasBlurred;
    focusNonce = recovered.nextNonce;
    assert.equal(recovered.didRecoverFocus, true);
    assert.equal(focusNonce, 1);

    assert.equal(runSync('ready').shouldLoad, true);
    assert.equal(loadCalls, 2);
    assert.equal(runSync('loading').shouldLoad, false);
    assert.equal(runSync('ready').shouldLoad, false);
    assert.equal(runSync('error').shouldLoad, false);
    assert.equal(loadCalls, 2);

    // External clear followed by synchronous failure leaving status='idle' fires ONLY once (no loop)
    assert.equal(runSync('idle').shouldLoad, true);
    assert.equal(runSync('idle').shouldLoad, false);
    assert.equal(runSync('idle').shouldLoad, false);
    assert.equal(loadCalls, 3);
  });

  it('7. Ambiguous unresolved payment submissions cannot be changed into a new idempotency-key submission without resolution', async () => {
    let keyCounter = 0;
    let shouldTimeout = true;
    const { client, calls, store } = createFakeDb({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        if (shouldTimeout) {
          throw { status: 504, message: 'Gateway timeout' };
        }
        store.payments.push(
          makePaymentRow({
            id: PAY_1,
            payment_date: payload.paymentDate,
            amount_paise: payload.amountPaise,
            payment_method_code: payload.paymentMethodCode,
            idempotency_key: payload.idempotencyKey,
          })
        );
        return { data: PAY_1, error: null };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_lock_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Submission times out without confirmation -> unresolved ambiguous state recorded
    const first = await controller.recordRentPayment(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      },
      { blockEditedPayloadWhenAmbiguous: true }
    );
    assert.equal(first.ok, false);
    if (!first.ok) assert.equal(first.outcome, 'ambiguous');
    assert.equal(calls.recordPayloads.length, 1);
    assert.equal(calls.recordPayloads[0]?.idempotencyKey, 'pay_lock_1');
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_lock_1'
    );

    // Attempting to submit edited payload while unresolved MUST be blocked without minting pay_lock_2 or calling RPC
    shouldTimeout = false;
    const editedBlocked = await controller.recordRentPayment(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5500',
        paymentMethodCode: 'upi',
      },
      { blockEditedPayloadWhenAmbiguous: true }
    );
    assert.equal(editedBlocked.ok, false);
    if (!editedBlocked.ok) {
      assert.equal(editedBlocked.category, 'idempotency_conflict');
    }
    assert.equal(calls.recordPayloads.length, 1);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_lock_1'
    );

    // Verify status when server actually DID commit original key -> resolves via reconciliation without blind RPC retry
    store.payments.push(
      makePaymentRow({
        id: PAY_1,
        payment_date: '2026-10-12',
        amount_paise: 500000,
        payment_method_code: 'upi',
        reference: null,
        notes: null,
        idempotency_key: 'pay_lock_1',
      })
    );
    const verified = await controller.verifyPendingRentPayment();
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.reconciled, true);
      assert.equal(verified.data.paymentId, PAY_1);
    }
    // No extra RPC write occurred; resolved cleanly via read-only idempotency lookup
    assert.equal(calls.recordPayloads.length, 1);
    assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);

    // Now a subsequent new payment can safely mint pay_lock_2
    const nextPayment = await controller.recordRentPayment(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-15',
        amountRupeesInput: '3500',
        paymentMethodCode: 'cash',
      },
      { blockEditedPayloadWhenAmbiguous: true }
    );
    assert.equal(nextPayment.ok, true);
    assert.equal(calls.recordPayloads.length, 2);
    assert.equal(calls.recordPayloads[1]?.idempotencyKey, 'pay_lock_2');

    // UI locks inputs & wires blockEditedPayloadWhenAmbiguous + verifyPendingRentPayment + clearPendingAmbiguousPayment
    const recordSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/record.tsx'),
      'utf8'
    );
    assert.match(recordSrc, /blockEditedPayloadWhenAmbiguous:\s*true/);
    assert.match(recordSrc, /verifyPendingRentPayment/);
    assert.match(recordSrc, /clearPendingAmbiguousPayment/);
    assert.match(recordSrc, /!hasUnresolvedAmbiguous/);
    controller.dispose();
  });

  it('8. Ledger load-more and refresh errors are surfaced while previously loaded rows remain visible', async () => {
    const p1 = makePaymentRow({ id: PAY_1, payment_date: '2026-10-20', amount_paise: 850000 });
    const p2 = makePaymentRow({ id: PAY_2, payment_date: '2026-10-18', amount_paise: 700000 });
    const p3 = makePaymentRow({ id: PAY_3, payment_date: '2026-10-15', amount_paise: 600000 });
    const p4 = makePaymentRow({ id: PAY_4, payment_date: '2026-10-12', amount_paise: 500000 });

    let failMode: 'none' | 'load_more' | 'refresh' = 'none';
    const baseDb = createFakeDb({}, { payments: [p1, p2, p3, p4] });
    const client: PaymentDbClientLike = {
      ...baseDb.client,
      async listPaymentsForProperty(propertyId, opts) {
        if (failMode === 'load_more' && opts.offset > 0) {
          throw { status: 503, message: 'Pagination backend unavailable' };
        }
        if (failMode === 'refresh' && opts.offset === 0) {
          throw { status: 503, message: 'Refresh backend unavailable' };
        }
        return baseDb.client.listPaymentsForProperty(propertyId, opts);
      },
    };

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pageSize: 2,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Initial page loads 2 rows with hasMore = true
    const page1 = await controller.loadPropertyLedger();
    assert.equal(page1.ok, true);
    assert.equal(controller.getSnapshot().ledger.items.length, 2);
    assert.equal(controller.getSnapshot().ledger.hasMore, true);

    // Load-more fails -> loadStatus stays 'ready', existing 2 rows preserved, loadError & source surfaced
    failMode = 'load_more';
    const failedMore = await controller.loadMorePropertyLedger();
    assert.equal(failedMore.ok, false);
    const snapAfterMoreFail = controller.getSnapshot().ledger;
    assert.equal(snapAfterMoreFail.loadStatus, 'ready');
    assert.equal(snapAfterMoreFail.isLoadingMore, false);
    assert.equal(snapAfterMoreFail.items.length, 2);
    assert.equal(snapAfterMoreFail.hasMore, true);
    assert.ok(snapAfterMoreFail.loadError);
    assert.equal(snapAfterMoreFail.loadErrorSource, 'load_more');

    // Retry load-more succeeds -> clears loadError and appends remaining rows
    failMode = 'none';
    const retryMore = await controller.loadMorePropertyLedger();
    assert.equal(retryMore.ok, true);
    assert.equal(controller.getSnapshot().ledger.items.length, 4);
    assert.equal(controller.getSnapshot().ledger.loadError, null);
    assert.equal(controller.getSnapshot().ledger.loadErrorSource, null);

    // Refresh fails -> loadStatus stays 'ready', all 4 previously loaded rows preserved, loadError & source surfaced
    failMode = 'refresh';
    const failedRefresh = await controller.refreshPropertyLedger();
    assert.equal(failedRefresh.ok, false);
    const snapAfterRefreshFail = controller.getSnapshot().ledger;
    assert.equal(snapAfterRefreshFail.loadStatus, 'ready');
    assert.equal(snapAfterRefreshFail.isRefreshing, false);
    assert.equal(snapAfterRefreshFail.items.length, 4);
    assert.ok(snapAfterRefreshFail.loadError);
    assert.equal(snapAfterRefreshFail.loadErrorSource, 'refresh');

    // Retry refresh succeeds -> clears loadError
    failMode = 'none';
    const retryRefresh = await controller.refreshPropertyLedger();
    assert.equal(retryRefresh.ok, true);
    assert.equal(controller.getSnapshot().ledger.loadError, null);
    assert.equal(controller.getSnapshot().ledger.items.length, 4);

    // Payments Hub UI renders inline ledger.loadError banner when ledger is ready
    const paymentsTabSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/(tabs)/payments.tsx'),
      'utf8'
    );
    assert.match(paymentsTabSrc, /ledger\.loadError\s*\?/);
    assert.match(paymentsTabSrc, /Retry Load More/);
    assert.match(paymentsTabSrc, /Retry Refresh/);
    controller.dispose();
  });
});
