/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createChunkedSecureStorage } from '@/lib/supabase/chunked-storage';
import type {
  AuthSessionStorageAdapter,
  SecureStoreDriver,
} from '@/lib/supabase/types';

import { createChunkedSecureStorage } from '@/lib/supabase/chunked-storage';
import type {
  AuthSessionStorageAdapter,
  SecureStoreDriver,
} from '@/lib/supabase/types';

import {
  type StayPaymentsLoadCursor,
  advanceFocusRecoveryOnFocus,
  evaluateStayPaymentsSync,
} from '../focus-recovery';
import { createPaymentController } from '../payment-controller';
import {
  buildPendingRentPaymentStorageKey,
  readPendingRentPayment,
} from '../pending-payment-storage';
import {
  buildPendingRentPaymentStorageKey,
  readPendingRentPayment,
} from '../pending-payment-storage';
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

    // UI locks inputs, wires blockEditedPayloadWhenAmbiguous + verifyPendingRentPayment, and omits unsafe discard
    const recordSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/record.tsx'),
      'utf8'
    );
    assert.match(recordSrc, /blockEditedPayloadWhenAmbiguous:\s*true/);
    assert.match(recordSrc, /verifyPendingRentPayment/);
    assert.equal(/\bclearPendingAmbiguousPayment\b/.test(recordSrc), false);
    assert.equal(/Discard Lock/i.test(recordSrc), false);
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

  it('9. Ambiguous submission followed by immediate attempted discard preserves lock and blocks edited submissions', async () => {
    let keyCounter = 0;
    const { client, calls } = createFakeDb({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_nodiscard_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const res = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
      reference: 'UTR-900',
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.outcome, 'ambiguous');

    const beforeDiscard = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.ok(beforeDiscard);
    assert.equal(beforeDiscard.idempotencyKey, 'pay_nodiscard_1');

    // Immediate attempted discard MUST be a no-op while ambiguous payment is unresolved
    controller.clearPendingAmbiguousPayment();
    const afterDiscard = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.deepEqual(afterDiscard, beforeDiscard);

    // Edited submission MUST still be blocked without minting a second key
    const edited = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5200',
      paymentMethodCode: 'upi',
      reference: 'UTR-900',
    });
    assert.equal(edited.ok, false);
    if (!edited.ok) assert.equal(edited.category, 'idempotency_conflict');
    assert.equal(calls.recordPayloads.length, 1);
    assert.equal(keyCounter, 1);
    controller.dispose();
  });

  it('10. Verification network failure preserves key and full pending payload', async () => {
    let keyCounter = 0;
    let failLookupWithNetwork = false;
    const baseDb = createFakeDb({
      async recordRentPayment(payload) {
        baseDb.calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
      async getPaymentByIdempotencyKey(propertyId, key) {
        if (failLookupWithNetwork) {
          throw { name: 'AbortError', message: 'Network request failed' };
        }
        return {
          data:
            baseDb.store.payments.find(
              (p) => p.property_id === propertyId && p.idempotency_key === key
            ) ?? null,
          error: null,
        };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: baseDb.client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_netverify_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '6500',
      paymentMethodCode: 'upi',
      reference: 'UTR-NET-1',
      notes: 'October partial rent',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 400000 }],
    });

    const pendingBefore = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.ok(pendingBefore);

    failLookupWithNetwork = true;
    const verifyRes = await controller.verifyPendingRentPayment();
    assert.equal(verifyRes.ok, false);
    if (!verifyRes.ok) {
      assert.equal(verifyRes.outcome, 'ambiguous');
      assert.equal(verifyRes.category, 'network');
    }

    const pendingAfter = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.deepEqual(pendingAfter, pendingBefore);
    assert.equal(pendingAfter?.idempotencyKey, 'pay_netverify_1');
    assert.equal(pendingAfter?.amountPaise, 650000);
    assert.equal(pendingAfter?.reference, 'UTR-NET-1');
    assert.equal(pendingAfter?.notes, 'October partial rent');
    assert.deepEqual(pendingAfter?.allocations, [
      { billing_period_id: PER_1, amount_paise: 400000 },
    ]);
    controller.dispose();
  });

  it('11. Verification not_found preserves key and payload', async () => {
    let keyCounter = 0;
    const { client, calls } = createFakeDb({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_notfound_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '7000',
      paymentMethodCode: 'cash',
      notes: 'Cash at desk',
    });

    const pendingBefore = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.ok(pendingBefore);

    const verifyRes = await controller.verifyPendingRentPayment();
    assert.equal(verifyRes.ok, false);
    if (!verifyRes.ok) {
      assert.equal(verifyRes.outcome, 'ambiguous');
      assert.equal(/discard/i.test(verifyRes.error), false);
    }

    const pendingAfter = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.deepEqual(pendingAfter, pendingBefore);
    assert.equal(pendingAfter?.idempotencyKey, 'pay_notfound_1');
    assert.equal(pendingAfter?.amountPaise, 700000);
    assert.equal(pendingAfter?.notes, 'Cash at desk');
    controller.dispose();
  });

  it('12. Same-payload retry reuses the original key after timeout and not_found verification', async () => {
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
            reference: payload.reference,
            notes: payload.notes,
            idempotency_key: payload.idempotencyKey,
          })
        );
        return { data: PAY_1, error: null };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_same_retry_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const payload = {
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '4500',
      paymentMethodCode: 'upi',
      reference: 'UTR-RETRY-1',
    };

    const first = await controller.recordRentPayment(payload);
    assert.equal(first.ok, false);
    await controller.verifyPendingRentPayment(); // not_found

    shouldTimeout = false;
    const retry = await controller.recordRentPayment(payload);
    assert.equal(retry.ok, true);
    if (retry.ok) assert.equal(retry.data.paymentId, PAY_1);
    assert.equal(calls.recordPayloads.length, 2);
    assert.equal(calls.recordPayloads[0]?.idempotencyKey, 'pay_same_retry_1');
    assert.equal(calls.recordPayloads[1]?.idempotencyKey, 'pay_same_retry_1');
    assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
    controller.dispose();
  });

  it('13. Edited-payload retry is blocked unconditionally without minting a new key', async () => {
    let keyCounter = 0;
    const { client, calls } = createFakeDb({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_blockedit_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
    });

    // Call recordRentPayment WITHOUT recordOptions — must STILL block edited payload
    const edited = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5001',
      paymentMethodCode: 'upi',
    });
    assert.equal(edited.ok, false);
    if (!edited.ok) {
      assert.equal(edited.category, 'idempotency_conflict');
      assert.equal(edited.outcome, 'failed');
    }
    assert.equal(calls.recordPayloads.length, 1);
    assert.equal(keyCounter, 1);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_blockedit_1'
    );
    controller.dispose();
  });

  it('14. Matching payment with detail-fetch failure still returns confirmed success across all 4 paths', async () => {
    // Path A: Direct recordRentPayment RPC success when detail fetch fails
    {
      let keyCounter = 0;
      const baseDb = createFakeDb({
        async getPaymentById() {
          throw { status: 503, message: 'Detail read unavailable' };
        },
      });
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client: baseDb.client }),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_det_direct_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });

      const res = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '4000',
        paymentMethodCode: 'cash',
      });
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.ok(res.data.paymentId);
        assert.equal(res.data.detail, null);
      }
      assert.equal(controller.getSnapshot().mutation.lastOutcome, 'confirmed');
      assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
      controller.dispose();
    }

    // Path B: reconcileOnAmbiguousNetwork matched when detail fetch fails
    {
      let keyCounter = 0;
      const baseDb = createFakeDb({
        async recordRentPayment(payload) {
          baseDb.store.payments.push(
            makePaymentRow({
              id: PAY_1,
              payment_date: payload.paymentDate,
              amount_paise: payload.amountPaise,
              payment_method_code: payload.paymentMethodCode,
              reference: payload.reference,
              notes: payload.notes,
              idempotency_key: payload.idempotencyKey,
            })
          );
          throw { status: 504, message: 'Gateway timeout' };
        },
        async getPaymentById() {
          throw { status: 503, message: 'Detail read unavailable' };
        },
      });
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client: baseDb.client }),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_det_reconcile_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });

      const res = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '4000',
        paymentMethodCode: 'cash',
      });
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.reconciled, true);
        assert.equal(res.data.paymentId, PAY_1);
        assert.equal(res.data.detail, null);
      }
      assert.equal(controller.getSnapshot().mutation.lastOutcome, 'reconciled');
      assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
      controller.dispose();
    }

    // Path C: verifyPendingRentPayment matched when detail fetch (and methods fetch) fails
    {
      let keyCounter = 0;
      let failDetailReads = false;
      const baseDb = createFakeDb({
        async recordRentPayment(payload) {
          baseDb.calls.recordPayloads.push(payload);
          throw { status: 504, message: 'Gateway timeout' };
        },
        async getPaymentById(propertyId, paymentId) {
          if (failDetailReads) {
            throw { status: 503, message: 'Detail read unavailable' };
          }
          return {
            data:
              baseDb.store.payments.find(
                (p) => p.property_id === propertyId && p.id === paymentId
              ) ?? null,
            error: null,
          };
        },
      });
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client: baseDb.client }),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_det_verify_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });

      await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });

      // Payment committed asynchronously on server, while detail reads fail
      baseDb.store.payments.push(
        makePaymentRow({
          id: PAY_2,
          payment_date: '2026-10-12',
          amount_paise: 500000,
          payment_method_code: 'upi',
          reference: null,
          notes: null,
          idempotency_key: 'pay_det_verify_1',
        })
      );
      failDetailReads = true;

      const verifyRes = await controller.verifyPendingRentPayment();
      assert.equal(verifyRes.ok, true);
      if (verifyRes.ok) {
        assert.equal(verifyRes.reconciled, true);
        assert.equal(verifyRes.data.paymentId, PAY_2);
        assert.equal(verifyRes.data.detail, null);
      }
      assert.equal(controller.getSnapshot().mutation.lastOutcome, 'reconciled');
      assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
      controller.dispose();
    }

    // Path D: isRetryingUnresolvedAmbiguousSamePayload matched when detail fetch fails
    {
      let keyCounter = 0;
      let failDetailReads = false;
      const baseDb = createFakeDb({
        async recordRentPayment(payload) {
          baseDb.calls.recordPayloads.push(payload);
          throw { status: 504, message: 'Gateway timeout' };
        },
        async getPaymentById(propertyId, paymentId) {
          if (failDetailReads) {
            throw { status: 503, message: 'Detail read unavailable' };
          }
          return {
            data:
              baseDb.store.payments.find(
                (p) => p.property_id === propertyId && p.id === paymentId
              ) ?? null,
            error: null,
          };
        },
      });
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client: baseDb.client }),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_det_same_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });

      const payload = {
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5500',
        paymentMethodCode: 'cash',
      };
      await controller.recordRentPayment(payload);

      baseDb.store.payments.push(
        makePaymentRow({
          id: PAY_3,
          payment_date: '2026-10-12',
          amount_paise: 550000,
          payment_method_code: 'cash',
          reference: null,
          notes: null,
          idempotency_key: 'pay_det_same_1',
        })
      );
      failDetailReads = true;

      const retryRes = await controller.recordRentPayment(payload);
      assert.equal(retryRes.ok, true);
      if (retryRes.ok) {
        assert.equal(retryRes.reconciled, true);
        assert.equal(retryRes.data.paymentId, PAY_3);
        assert.equal(retryRes.data.detail, null);
      }
      assert.equal(controller.getSnapshot().mutation.lastOutcome, 'reconciled');
      assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
      controller.dispose();
    }
  });

  it('15. Matching payment refreshes loaded financial views (ledger, stayPayments, detail, onPaymentsChanged)', async () => {
    let keyCounter = 0;
    let onPaymentsChangedCalls = 0;
    const baseDb = createFakeDb({
      async recordRentPayment(payload) {
        baseDb.calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: baseDb.client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_refresh_match_${++keyCounter}`,
      onPaymentsChanged: async () => {
        onPaymentsChangedCalls += 1;
      },
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadPropertyLedger();
    await controller.loadStayPayments(TENANT_1, STAY_1);
    assert.equal(controller.getSnapshot().ledger.items.length, 0);
    assert.equal(controller.getSnapshot().stayPayments.items.length, 0);

    await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 850000 }],
    });

    // Server commits the pending payment + allocation
    baseDb.store.payments.push(
      makePaymentRow({
        id: PAY_1,
        payment_date: '2026-10-12',
        amount_paise: 850000,
        payment_method_code: 'upi',
        reference: null,
        notes: null,
        idempotency_key: 'pay_refresh_match_1',
      })
    );
    baseDb.store.allocations.push(
      makeAllocationRow({
        id: ALLOC_1,
        payment_id: PAY_1,
        billing_period_id: PER_1,
        amount_paise: 850000,
      })
    );

    const ledgerReadsBefore = baseDb.calls.ledgerLoads.length;
    const stayReadsBefore = baseDb.calls.stayPaymentLoads.length;
    const changedBefore = onPaymentsChangedCalls;

    const verifyRes = await controller.verifyPendingRentPayment();
    assert.equal(verifyRes.ok, true);
    assert.ok(baseDb.calls.ledgerLoads.length > ledgerReadsBefore);
    assert.ok(baseDb.calls.stayPaymentLoads.length > stayReadsBefore);
    assert.ok(onPaymentsChangedCalls > changedBefore);
    assert.equal(controller.getSnapshot().ledger.items.length, 1);
    assert.equal(controller.getSnapshot().stayPayments.items.length, 1);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.calculatedRentOutstandingPaise,
      850000
    );
    controller.dispose();
  });

  it('16. Payload mismatch refreshes loaded views, surfaces conflict metadata, and never reuses consumed key', async () => {
    let keyCounter = 0;
    let onPaymentsChangedCalls = 0;
    const baseDb = createFakeDb({
      async recordRentPayment(payload) {
        baseDb.calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: baseDb.client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_mismatch_${++keyCounter}`,
      onPaymentsChanged: async () => {
        onPaymentsChangedCalls += 1;
      },
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadPropertyLedger();
    await controller.loadStayPayments(TENANT_1, STAY_1);

    await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
    });

    // Server holds a DIFFERENT saved payment with the same idempotency key
    baseDb.store.payments.push(
      makePaymentRow({
        id: PAY_4,
        payment_date: '2026-10-12',
        amount_paise: 920000,
        payment_method_code: 'cash',
        reference: 'DIFF-REF',
        idempotency_key: 'pay_mismatch_1',
      })
    );

    const ledgerReadsBefore = baseDb.calls.ledgerLoads.length;
    const stayReadsBefore = baseDb.calls.stayPaymentLoads.length;
    const changedBefore = onPaymentsChangedCalls;

    const verifyRes = await controller.verifyPendingRentPayment();
    assert.equal(verifyRes.ok, false);
    if (!verifyRes.ok) {
      assert.equal(verifyRes.category, 'idempotency_conflict');
      assert.equal(verifyRes.outcome, 'failed');
    }

    // Views MUST be refreshed and reflect PAY_4
    assert.ok(baseDb.calls.ledgerLoads.length > ledgerReadsBefore);
    assert.ok(baseDb.calls.stayPaymentLoads.length > stayReadsBefore);
    assert.ok(onPaymentsChangedCalls > changedBefore);
    assert.equal(controller.getSnapshot().ledger.items.length, 1);
    assert.equal(controller.getSnapshot().ledger.items[0]?.payment.id, PAY_4);
    assert.equal(controller.getSnapshot().stayPayments.items.length, 1);

    // Consumed key is retired; conflict banner state is populated with identification info
    const snap = controller.getSnapshot().mutation;
    assert.equal(snap.unresolvedAmbiguousPayment, null);
    assert.ok(snap.idempotencyConflict);
    assert.equal(snap.idempotencyConflict.existingPaymentId, PAY_4);
    assert.equal(snap.idempotencyConflict.consumedIdempotencyKey, 'pay_mismatch_1');
    assert.equal(snap.idempotencyConflict.existingPayment?.amountPaise, 920000);
    assert.match(snap.idempotencyConflict.identifiedBy, /pay_mismatch_1/);
    assert.match(snap.idempotencyConflict.identifiedBy, new RegExp(PAY_4));

    // Acknowledging conflict clears conflict state and a subsequent payment mints a NEW key (never reuses pay_mismatch_1)
    controller.dismissIdempotencyConflict();
    assert.equal(controller.getSnapshot().mutation.idempotencyConflict, null);

    baseDb.client.recordRentPayment = async (payload) => {
      baseDb.calls.recordPayloads.push(payload);
      return { data: PAY_2, error: null };
    };
    const nextRes = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-13',
      amountRupeesInput: '3000',
      paymentMethodCode: 'cash',
    });
    assert.equal(nextRes.ok, true);
    assert.equal(baseDb.calls.recordPayloads.at(-1)?.idempotencyKey, 'pay_mismatch_2');
    controller.dispose();
  });

  it('17. Navigating away and reopening the record screen retains recovery access and shows top-level context', async () => {
    let keyCounter = 0;
    const { client, calls } = createFakeDb({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_nav_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-NAV-1',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
    });

    // Simulate RecordPaymentScreen unmount cleanup (clearActionError) on navigating away
    controller.clearActionError();

    const snapAfterNav = controller.getSnapshot().mutation;
    assert.ok(snapAfterNav.unresolvedAmbiguousPayment);
    assert.equal(snapAfterNav.unresolvedAmbiguousPayment.tenantId, TENANT_1);
    assert.equal(snapAfterNav.unresolvedAmbiguousPayment.stayId, STAY_1);
    assert.equal(snapAfterNav.unresolvedAmbiguousPayment.amountPaise, 850000);
    assert.equal(snapAfterNav.unresolvedAmbiguousPayment.idempotencyKey, 'pay_nav_1');

    // Verify record.tsx renders recovery & conflict banners at top-level outside `{selectedStay && isStayReady ?`
    const recordSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/record.tsx'),
      'utf8'
    );
    const recoveryBannerIdx = recordSrc.indexOf('Unconfirmed Payment Pending Verification');
    const conflictBannerIdx = recordSrc.indexOf('Submission Key Conflict Detected');
    const stayReadyGateIdx = recordSrc.indexOf('{selectedStay && isStayReady ?');
    assert.ok(recoveryBannerIdx > 0);
    assert.ok(conflictBannerIdx > 0);
    assert.ok(stayReadyGateIdx > recoveryBannerIdx);
    assert.ok(stayReadyGateIdx > conflictBannerIdx);
    assert.match(recordSrc, /Confirmed Payment ID:/);
    assert.match(recordSrc, /Inspect Existing Payment/);
    assert.match(recordSrc, /Acknowledge & Start Fresh/);
    controller.dispose();
  });

  it('18. No path silently clears an unresolved key and enables a new payment (including unknown/invalid RPC errors)', async () => {
    let keyCounter = 0;
    let mode: 'http500' | 'invalid_uuid' = 'http500';
    const { client, calls } = createFakeDb({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        if (mode === 'http500') {
          return {
            data: null,
            error: { status: 500, message: 'Internal proxy error' },
          };
        }
        return { data: 'not-a-uuid', error: null };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_nokeyloss_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Path 1: HTTP 500 / unknown error from RPC preserves lock
    const r500 = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '3200',
      paymentMethodCode: 'upi',
    });
    assert.equal(r500.ok, false);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_nokeyloss_1'
    );

    // Attempted discard, clearActionError, not_found verify, and edited payload all keep key locked
    controller.clearPendingAmbiguousPayment();
    controller.clearActionError();
    await controller.verifyPendingRentPayment();
    const blockedEdit = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '3300',
      paymentMethodCode: 'upi',
    });
    assert.equal(blockedEdit.ok, false);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_nokeyloss_1'
    );
    assert.equal(keyCounter, 1);

    // Path 2: Fresh controller receiving invalid UUID also preserves key as unresolved
    mode = 'invalid_uuid';
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_baduuid_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const rInvalid = await controller2.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '4100',
      paymentMethodCode: 'cash',
    });
    assert.equal(rInvalid.ok, false);
    if (!rInvalid.ok) assert.equal(rInvalid.outcome, 'ambiguous');
    assert.equal(
      controller2.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_baduuid_2'
    );

    controller.dispose();
    controller2.dispose();
  });
});

const PROP_2 = '22222222-2222-4222-8222-222222222222';
const TENANT_PROP2 = '33333333-3333-4333-8333-333333333399';
const STAY_PROP2 = '44444444-4444-4444-8444-444444444499';

function createPersistentMockDriver(options: {
  maxValueBytes?: number;
  delayMs?: number;
  failReads?: boolean;
  failWrites?: boolean;
  failDeletes?: boolean;
} = {}) {
  const store = new Map<string, string>();
  const config = {
    failReads: Boolean(options.failReads),
    failWrites: Boolean(options.failWrites),
    failDeletes: Boolean(options.failDeletes),
  };

  const driver: SecureStoreDriver = {
    async isAvailableAsync(): Promise<boolean> {
      return true;
    },
    async getItemAsync(key: string): Promise<string | null> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      if (options.delayMs) {
        await new Promise((r) => setTimeout(r, options.delayMs));
      }
      if (config.failReads) {
        throw new Error('Simulated SecureStore read failure');
      }
      return store.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      if (options.delayMs) {
        await new Promise((r) => setTimeout(r, options.delayMs));
      }
      if (config.failWrites) {
        throw new Error('Simulated SecureStore write failure');
      }
      if (
        options.maxValueBytes !== undefined &&
        Buffer.byteLength(value, 'utf8') > options.maxValueBytes
      ) {
        throw new Error('Simulated SecureStore chunk size overflow');
      }
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      if (options.delayMs) {
        await new Promise((r) => setTimeout(r, options.delayMs));
      }
      if (config.failDeletes) {
        throw new Error('Simulated SecureStore delete failure');
      }
      store.delete(key);
    },
  };

  const createAdapter = (): AuthSessionStorageAdapter =>
    createChunkedSecureStorage(driver, { maxChunkBytes: 180 });

  return { driver, store, config, createAdapter };
}

async function flushHydration(): Promise<void> {
  await new Promise((r) => setTimeout(r, 40));
}

describe('Stage 11C-C Final Persistence Hardening', () => {
  it('19. Unresolved payment persists after controller destruction', async () => {
    const mockStore = createPersistentMockDriver();
    const storage1 = mockStore.createAdapter();
    let keyCounter = 0;

    const { client } = createFakeDb({
      async recordRentPayment(payload) {
        void payload;
        throw { status: 504, message: 'Gateway timeout' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: storage1,
      getTodayIst: () => '2026-12-06',
      getNowIso: () => '2026-12-06T12:00:00.000Z',
      generateIdempotencyKey: () => `pay_persist_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const submit = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-PERSIST-1',
      notes: 'Persisted October rent',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 850000 }],
    });
    assert.equal(submit.ok, false);
    if (!submit.ok) assert.equal(submit.outcome, 'ambiguous');

    // Destroy controller (simulating Android process kill)
    controller.dispose();

    const readAfterDestroy = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(readAfterDestroy.status, 'ok');
    if (readAfterDestroy.status === 'ok') {
      assert.equal(readAfterDestroy.record.idempotencyKey, 'pay_persist_1');
      assert.equal(readAfterDestroy.record.propertyId, PROP_1);
      assert.equal(readAfterDestroy.record.tenantId, TENANT_1);
      assert.equal(readAfterDestroy.record.stayId, STAY_1);
      assert.equal(readAfterDestroy.record.paymentDate, '2026-10-12');
      assert.equal(readAfterDestroy.record.amountPaise, 850000);
      assert.equal(readAfterDestroy.record.paymentMethodCode, 'upi');
      assert.equal(readAfterDestroy.record.reference, 'UTR-PERSIST-1');
      assert.equal(readAfterDestroy.record.notes, 'Persisted October rent');
      assert.equal(readAfterDestroy.record.phase, 'ambiguous');
      assert.equal(readAfterDestroy.record.isAmbiguousUnresolved, true);
      assert.equal(readAfterDestroy.record.ambiguousAt, '2026-12-06T12:00:00.000Z');
      assert.deepEqual(readAfterDestroy.record.allocations, [
        { billing_period_id: PER_1, amount_paise: 850000 },
      ]);
    }
  });

  it('20. New controller restores the original key and full payload (including mid-RPC process kill)', async () => {
    const mockStore = createPersistentMockDriver({ delayMs: 2 });
    let keyCounter = 0;
    let markRpcEntered: (() => void) | null = null;
    const rpcEnteredPromise = new Promise<void>((resolve) => {
      markRpcEntered = resolve;
    });

    // Simulate app killed while RPC promise was still in flight (controller never received response)
    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        markRpcEntered?.();
        return new Promise(() => {
          // Intentionally never settles before controller is destroyed
        });
      },
    });

    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      getNowIso: () => '2026-12-06T12:05:00.000Z',
      generateIdempotencyKey: () => `pay_inflight_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    void controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '6500',
      paymentMethodCode: 'upi',
      reference: 'UTR-KILLED-1',
      notes: 'Killed mid-RPC',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
    });
    await rpcEnteredPromise;
    controller1.dispose();

    // Cold-start new controller restores original key + payload from SecureStore
    const { client: client2 } = createFakeDb();
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_new_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    while (controller2.getSnapshot().mutation.isHydratingPendingPayment) {
      await new Promise((r) => setTimeout(r, 5));
    }

    const restored = controller2.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.ok(restored);
    assert.equal(restored.idempotencyKey, 'pay_inflight_1');
    assert.equal(restored.propertyId, PROP_1);
    assert.equal(restored.tenantId, TENANT_1);
    assert.equal(restored.stayId, STAY_1);
    assert.equal(restored.paymentDate, '2026-10-12');
    assert.equal(restored.amountPaise, 650000);
    assert.equal(restored.paymentMethodCode, 'upi');
    assert.equal(restored.reference, 'UTR-KILLED-1');
    assert.equal(restored.notes, 'Killed mid-RPC');
    assert.deepEqual(restored.allocations, [
      { billing_period_id: PER_1, amount_paise: 500000 },
    ]);
    assert.equal(keyCounter, 1);
    controller2.dispose();
  });

  it('21. Edited payload remains blocked after cold-start restoration without minting a new key', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_edit_block_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
      reference: 'UTR-EDIT-BLOCK',
    });
    controller1.dispose();

    const { client: client2, calls: calls2 } = createFakeDb();
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_edit_block_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    // Call immediately without manually waiting for hydration to also verify race protection
    const blocked = await controller2.recordRentPayment(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5200',
        paymentMethodCode: 'upi',
        reference: 'UTR-EDIT-BLOCK',
      },
      { blockEditedPayloadWhenAmbiguous: true }
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.category, 'idempotency_conflict');
    assert.equal(calls2.recordPayloads.length, 0);
    assert.equal(keyCounter, 1);
    assert.equal(
      controller2.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_edit_block_1'
    );
    controller2.dispose();
  });

  it('22. Original payload retry after cold start reuses the exact original key', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1, calls: calls1 } = createFakeDb({
      async recordRentPayment(payload) {
        calls1.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const payload = {
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '4500',
      paymentMethodCode: 'upi',
      reference: 'UTR-COLD-RETRY',
      notes: 'Cold retry test',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 450000 }],
    };

    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_cold_retry_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment(payload);
    controller1.dispose();

    const { client: client2, calls: calls2, store: store2 } = createFakeDb({
      async recordRentPayment(rpcPayload) {
        calls2.recordPayloads.push(rpcPayload);
        store2.payments.push(
          makePaymentRow({
            id: PAY_1,
            payment_date: rpcPayload.paymentDate,
            amount_paise: rpcPayload.amountPaise,
            payment_method_code: rpcPayload.paymentMethodCode,
            reference: rpcPayload.reference,
            notes: rpcPayload.notes,
            idempotency_key: rpcPayload.idempotencyKey,
          })
        );
        return { data: PAY_1, error: null };
      },
    });

    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_cold_retry_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const retry = await controller2.recordRentPayment(payload);
    assert.equal(retry.ok, true);
    if (retry.ok) assert.equal(retry.data.paymentId, PAY_1);
    assert.equal(calls2.recordPayloads.length, 1);
    assert.equal(calls2.recordPayloads[0]?.idempotencyKey, 'pay_cold_retry_1');
    assert.equal(keyCounter, 1);

    const readAfterSuccess = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(readAfterSuccess.status, 'empty');
    controller2.dispose();
  });

  it('23. Network verification failure after restoration preserves persisted storage', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_net_keep_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
      reference: 'UTR-NET-KEEP',
    });
    controller1.dispose();

    const { client: client2 } = createFakeDb({
      async getPaymentByIdempotencyKey() {
        throw { name: 'AbortError', message: 'Network request failed' };
      },
    });
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_net_keep_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verify = await controller2.verifyPendingRentPayment();
    assert.equal(verify.ok, false);
    if (!verify.ok) {
      assert.equal(verify.outcome, 'ambiguous');
      assert.equal(verify.category, 'network');
    }

    const stored = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(stored.status, 'ok');
    if (stored.status === 'ok') {
      assert.equal(stored.record.idempotencyKey, 'pay_net_keep_1');
      assert.equal(stored.record.reference, 'UTR-NET-KEEP');
    }
    controller2.dispose();
  });

  it('24. Verification not_found after restoration preserves persisted storage', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_nf_keep_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '7000',
      paymentMethodCode: 'cash',
      notes: 'Preserve after not_found',
    });
    controller1.dispose();

    const { client: client2 } = createFakeDb();
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_nf_keep_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verify = await controller2.verifyPendingRentPayment();
    assert.equal(verify.ok, false);
    if (!verify.ok) assert.equal(verify.outcome, 'ambiguous');

    const stored = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(stored.status, 'ok');
    if (stored.status === 'ok') {
      assert.equal(stored.record.idempotencyKey, 'pay_nf_keep_1');
      assert.equal(stored.record.notes, 'Preserve after not_found');
    }
    controller2.dispose();
  });

  it('25. Confirmed matching payment after cold start clears storage and unlocks future payments', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_match_clr_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-MATCH-CLR',
    });
    controller1.dispose();

    const { client: client2, calls: calls2 } = createFakeDb(
      {},
      {
        payments: [
          makePaymentRow({
            id: PAY_1,
            payment_date: '2026-10-12',
            amount_paise: 850000,
            payment_method_code: 'upi',
            reference: 'UTR-MATCH-CLR',
            notes: null,
            idempotency_key: 'pay_match_clr_1',
          }),
        ],
      }
    );

    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_match_clr_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verified = await controller2.verifyPendingRentPayment();
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.reconciled, true);
      assert.equal(verified.data.paymentId, PAY_1);
    }
    assert.equal(controller2.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
    assert.equal(calls2.recordPayloads.length, 0);

    const storedAfter = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfter.status, 'empty');

    // A third controller also finds clean storage and can submit a new payment
    const controller3 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_match_clr_${++keyCounter}`,
    });
    controller3.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    assert.equal(controller3.getSnapshot().mutation.unresolvedAmbiguousPayment, null);

    const nextPayment = await controller3.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-15',
      amountRupeesInput: '3000',
      paymentMethodCode: 'cash',
    });
    assert.equal(nextPayment.ok, true);
    controller2.dispose();
    controller3.dispose();
  });

  it('26. Detail-fetch failure after confirmed match preserves recovery correctness and clears storage', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_det_fail_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5500',
      paymentMethodCode: 'upi',
      reference: 'UTR-DET-FAIL',
    });
    controller1.dispose();

    const { client: client2 } = createFakeDb(
      {
        async getPaymentById() {
          throw { status: 503, message: 'Detail endpoint temporarily down' };
        },
      },
      {
        payments: [
          makePaymentRow({
            id: PAY_2,
            payment_date: '2026-10-12',
            amount_paise: 550000,
            payment_method_code: 'upi',
            reference: 'UTR-DET-FAIL',
            notes: null,
            idempotency_key: 'pay_det_fail_1',
          }),
        ],
      }
    );

    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_det_fail_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verify = await controller2.verifyPendingRentPayment();
    assert.equal(verify.ok, true);
    if (verify.ok) {
      assert.equal(verify.reconciled, true);
      assert.equal(verify.data.paymentId, PAY_2);
      assert.equal(verify.data.detail, null);
    }
    assert.equal(controller2.getSnapshot().mutation.lastOutcome, 'reconciled');
    assert.equal(controller2.getSnapshot().mutation.unresolvedAmbiguousPayment, null);

    const storedAfter = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfter.status, 'empty');
    controller2.dispose();
  });

  it('27. Secure storage read, corrupt-payload, write, and delete failures never silently permit a new payment', async () => {
    // 27a. Read failure fails closed
    {
      const mockStore = createPersistentMockDriver({ failReads: true });
      let keyCounter = 0;
      const { client, calls } = createFakeDb();

      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_read_err_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.persistenceError);
      const blocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.recordPayloads.length, 0);
      assert.equal(keyCounter, 0);

      // Recovery works once storage becomes readable again
      mockStore.config.failReads = false;
      const retriedStorage = await controller.retryPendingPaymentStorage();
      assert.equal(retriedStorage.ok, true);
      assert.equal(controller.getSnapshot().mutation.persistenceError, null);
      controller.dispose();
    }

    // 27b. Corrupt / malformed stored data fails closed
    {
      const mockStore = createPersistentMockDriver();
      const adapter = mockStore.createAdapter();
      const storageKey = buildPendingRentPaymentStorageKey(USER_OWNER, PROP_1);
      assert.ok(storageKey);
      await adapter.setItem(storageKey, '{"version":1,"corrupt":true');

      let keyCounter = 0;
      const { client, calls } = createFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_corrupt_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.persistenceError);
      const blocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.recordPayloads.length, 0);
      controller.dispose();
    }

    // 27c. Write failure before RPC fails closed and never invokes RPC
    {
      const mockStore = createPersistentMockDriver();
      let keyCounter = 0;
      const { client, calls } = createFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_write_err_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      mockStore.config.failWrites = true;
      const writeBlocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(writeBlocked.ok, false);
      assert.equal(calls.recordPayloads.length, 0);
      assert.ok(controller.getSnapshot().mutation.persistenceError);

      // Next attempt also stays blocked while storage write error persists, then recovers after retryPendingPaymentStorage
      mockStore.config.failWrites = false;
      const storageRetry = await controller.retryPendingPaymentStorage();
      assert.equal(storageRetry.ok, true);
      assert.equal(controller.getSnapshot().mutation.persistenceError, null);
      controller.dispose();
    }

    // 27d. Delete failure after confirmed match still confirms that payment, blocks future payments, and unlocks once cleanup succeeds
    {
      const mockStore = createPersistentMockDriver();
      let keyCounter = 0;
      const { client, calls } = createFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_del_err_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      mockStore.config.failDeletes = true;
      const confirmed = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(confirmed.ok, true);
      assert.ok(controller.getSnapshot().mutation.persistenceError);

      // Next payment stays blocked until cleanup succeeds
      const blocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-13',
        amountRupeesInput: '4000',
        paymentMethodCode: 'cash',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.recordPayloads.length, 1);

      mockStore.config.failDeletes = false;
      const retried = await controller.retryPendingPaymentStorage();
      assert.equal(retried.ok, true);
      assert.equal(controller.getSnapshot().mutation.persistenceError, null);
      controller.dispose();
    }
  });

  it('28. Property switching does not expose or apply another property pending payment', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client, calls } = createFakeDb(
      {
        async recordRentPayment(payload) {
          calls.recordPayloads.push(payload);
          if (payload.stayId === STAY_1) {
            throw { status: 504, message: 'Gateway timeout on Prop 1' };
          }
          return { data: PAY_2, error: null };
        },
      },
      {
        stays: [
          makeStayRow({ id: STAY_1, property_id: PROP_1, tenant_id: TENANT_1 }),
          makeStayRow({ id: STAY_PROP2, property_id: PROP_2, tenant_id: TENANT_PROP2 }),
        ],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_propswitch_${++keyCounter}`,
    });

    // Trigger unresolved payment on PROP_1
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const p1Timeout = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-PROP1-ONLY',
    });
    assert.equal(p1Timeout.ok, false);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousPayment?.propertyId,
      PROP_1
    );

    // Switch active property to PROP_2 -> PROP_1 lock MUST NOT leak into PROP_2
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    assert.equal(controller.getSnapshot().mutation.propertyId, PROP_2);
    assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);

    // PROP_2 can record payments normally without touching PROP_1's lock
    const p2Success = await controller.recordRentPayment({
      stayId: STAY_PROP2,
      paymentDate: '2026-10-12',
      amountRupeesInput: '9000',
      paymentMethodCode: 'cash',
    });
    assert.equal(p2Success.ok, true);
    assert.equal(calls.recordPayloads.length, 2);
    assert.equal(calls.recordPayloads[1]?.idempotencyKey, 'pay_propswitch_2');

    // Switch back to PROP_1 (or construct fresh controller on PROP_1) -> PROP_1 lock is still preserved
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const p1Restored = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.ok(p1Restored);
    assert.equal(p1Restored.propertyId, PROP_1);
    assert.equal(p1Restored.idempotencyKey, 'pay_propswitch_1');
    assert.equal(p1Restored.reference, 'UTR-PROP1-ONLY');

    // Also verify zero console logging of keys/references/payloads across modified modules
    const auditedFiles = [
      'src/features/payments/pending-payment-storage.ts',
      'src/features/payments/payment-controller.ts',
      'src/features/payments/payment-context-core.tsx',
      'src/features/payments/PaymentContext.tsx',
      'src/app/(app)/payments/record.tsx',
      'src/app/(app)/(tabs)/payments.tsx',
    ];
    for (const rel of auditedFiles) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(/\bconsole\.(log|info|warn|error|debug)\b/.test(code), false, `console.* found in ${rel}`);
    }

    controller.dispose();
  });
});

const PROP_2 = '22222222-2222-4222-8222-222222222222';
const TENANT_PROP2 = '33333333-3333-4333-8333-333333333399';
const STAY_PROP2 = '44444444-4444-4444-8444-444444444499';

function createPersistentMockDriver(options: {
  maxValueBytes?: number;
  delayMs?: number;
  failReads?: boolean;
  failWrites?: boolean;
  failDeletes?: boolean;
} = {}) {
  const store = new Map<string, string>();
  const config = {
    failReads: Boolean(options.failReads),
    failWrites: Boolean(options.failWrites),
    failDeletes: Boolean(options.failDeletes),
  };

  const driver: SecureStoreDriver = {
    async isAvailableAsync(): Promise<boolean> {
      return true;
    },
    async getItemAsync(key: string): Promise<string | null> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      if (options.delayMs) {
        await new Promise((r) => setTimeout(r, options.delayMs));
      }
      if (config.failReads) {
        throw new Error('Simulated SecureStore read failure');
      }
      return store.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      if (options.delayMs) {
        await new Promise((r) => setTimeout(r, options.delayMs));
      }
      if (config.failWrites) {
        throw new Error('Simulated SecureStore write failure');
      }
      if (
        options.maxValueBytes !== undefined &&
        Buffer.byteLength(value, 'utf8') > options.maxValueBytes
      ) {
        throw new Error('Simulated SecureStore chunk size overflow');
      }
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      assert.match(key, /^[\w.-]+$/, `Invalid SecureStore key: ${key}`);
      if (options.delayMs) {
        await new Promise((r) => setTimeout(r, options.delayMs));
      }
      if (config.failDeletes) {
        throw new Error('Simulated SecureStore delete failure');
      }
      store.delete(key);
    },
  };

  const createAdapter = (): AuthSessionStorageAdapter =>
    createChunkedSecureStorage(driver, { maxChunkBytes: 180 });

  return { driver, store, config, createAdapter };
}

async function flushHydration(): Promise<void> {
  await new Promise((r) => setTimeout(r, 40));
}

describe('Stage 11C-C Final Persistence Hardening', () => {
  it('19. Unresolved payment persists after controller destruction', async () => {
    const mockStore = createPersistentMockDriver();
    const storage1 = mockStore.createAdapter();
    let keyCounter = 0;

    const { client } = createFakeDb({
      async recordRentPayment(payload) {
        void payload;
        throw { status: 504, message: 'Gateway timeout' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: storage1,
      getTodayIst: () => '2026-12-06',
      getNowIso: () => '2026-12-06T12:00:00.000Z',
      generateIdempotencyKey: () => `pay_persist_${++keyCounter}`,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const submit = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-PERSIST-1',
      notes: 'Persisted October rent',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 850000 }],
    });
    assert.equal(submit.ok, false);
    if (!submit.ok) assert.equal(submit.outcome, 'ambiguous');

    // Destroy controller (simulating Android process kill)
    controller.dispose();

    const readAfterDestroy = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(readAfterDestroy.status, 'ok');
    if (readAfterDestroy.status === 'ok') {
      assert.equal(readAfterDestroy.record.idempotencyKey, 'pay_persist_1');
      assert.equal(readAfterDestroy.record.propertyId, PROP_1);
      assert.equal(readAfterDestroy.record.tenantId, TENANT_1);
      assert.equal(readAfterDestroy.record.stayId, STAY_1);
      assert.equal(readAfterDestroy.record.paymentDate, '2026-10-12');
      assert.equal(readAfterDestroy.record.amountPaise, 850000);
      assert.equal(readAfterDestroy.record.paymentMethodCode, 'upi');
      assert.equal(readAfterDestroy.record.reference, 'UTR-PERSIST-1');
      assert.equal(readAfterDestroy.record.notes, 'Persisted October rent');
      assert.equal(readAfterDestroy.record.phase, 'ambiguous');
      assert.equal(readAfterDestroy.record.isAmbiguousUnresolved, true);
      assert.equal(readAfterDestroy.record.ambiguousAt, '2026-12-06T12:00:00.000Z');
      assert.deepEqual(readAfterDestroy.record.allocations, [
        { billing_period_id: PER_1, amount_paise: 850000 },
      ]);
    }
  });

  it('20. New controller restores the original key and full payload (including mid-RPC process kill)', async () => {
    const mockStore = createPersistentMockDriver({ delayMs: 2 });
    let keyCounter = 0;
    let markRpcEntered: (() => void) | null = null;
    const rpcEnteredPromise = new Promise<void>((resolve) => {
      markRpcEntered = resolve;
    });

    // Simulate app killed while RPC promise was still in flight (controller never received response)
    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        markRpcEntered?.();
        return new Promise(() => {
          // Intentionally never settles before controller is destroyed
        });
      },
    });

    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      getNowIso: () => '2026-12-06T12:05:00.000Z',
      generateIdempotencyKey: () => `pay_inflight_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    void controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '6500',
      paymentMethodCode: 'upi',
      reference: 'UTR-KILLED-1',
      notes: 'Killed mid-RPC',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
    });
    await rpcEnteredPromise;
    controller1.dispose();

    // Cold-start new controller restores original key + payload from SecureStore
    const { client: client2 } = createFakeDb();
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_new_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    while (controller2.getSnapshot().mutation.isHydratingPendingPayment) {
      await new Promise((r) => setTimeout(r, 5));
    }

    const restored = controller2.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.ok(restored);
    assert.equal(restored.idempotencyKey, 'pay_inflight_1');
    assert.equal(restored.propertyId, PROP_1);
    assert.equal(restored.tenantId, TENANT_1);
    assert.equal(restored.stayId, STAY_1);
    assert.equal(restored.paymentDate, '2026-10-12');
    assert.equal(restored.amountPaise, 650000);
    assert.equal(restored.paymentMethodCode, 'upi');
    assert.equal(restored.reference, 'UTR-KILLED-1');
    assert.equal(restored.notes, 'Killed mid-RPC');
    assert.deepEqual(restored.allocations, [
      { billing_period_id: PER_1, amount_paise: 500000 },
    ]);
    assert.equal(keyCounter, 1);
    controller2.dispose();
  });

  it('21. Edited payload remains blocked after cold-start restoration without minting a new key', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_edit_block_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
      reference: 'UTR-EDIT-BLOCK',
    });
    controller1.dispose();

    const { client: client2, calls: calls2 } = createFakeDb();
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_edit_block_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    // Call immediately without manually waiting for hydration to also verify race protection
    const blocked = await controller2.recordRentPayment(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5200',
        paymentMethodCode: 'upi',
        reference: 'UTR-EDIT-BLOCK',
      },
      { blockEditedPayloadWhenAmbiguous: true }
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.category, 'idempotency_conflict');
    assert.equal(calls2.recordPayloads.length, 0);
    assert.equal(keyCounter, 1);
    assert.equal(
      controller2.getSnapshot().mutation.unresolvedAmbiguousPayment?.idempotencyKey,
      'pay_edit_block_1'
    );
    controller2.dispose();
  });

  it('22. Original payload retry after cold start reuses the exact original key', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1, calls: calls1 } = createFakeDb({
      async recordRentPayment(payload) {
        calls1.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const payload = {
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '4500',
      paymentMethodCode: 'upi',
      reference: 'UTR-COLD-RETRY',
      notes: 'Cold retry test',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 450000 }],
    };

    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_cold_retry_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment(payload);
    controller1.dispose();

    const { client: client2, calls: calls2, store: store2 } = createFakeDb({
      async recordRentPayment(rpcPayload) {
        calls2.recordPayloads.push(rpcPayload);
        store2.payments.push(
          makePaymentRow({
            id: PAY_1,
            payment_date: rpcPayload.paymentDate,
            amount_paise: rpcPayload.amountPaise,
            payment_method_code: rpcPayload.paymentMethodCode,
            reference: rpcPayload.reference,
            notes: rpcPayload.notes,
            idempotency_key: rpcPayload.idempotencyKey,
          })
        );
        return { data: PAY_1, error: null };
      },
    });

    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_cold_retry_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const retry = await controller2.recordRentPayment(payload);
    assert.equal(retry.ok, true);
    if (retry.ok) assert.equal(retry.data.paymentId, PAY_1);
    assert.equal(calls2.recordPayloads.length, 1);
    assert.equal(calls2.recordPayloads[0]?.idempotencyKey, 'pay_cold_retry_1');
    assert.equal(keyCounter, 1);

    const readAfterSuccess = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(readAfterSuccess.status, 'empty');
    controller2.dispose();
  });

  it('23. Network verification failure after restoration preserves persisted storage', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_net_keep_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
      reference: 'UTR-NET-KEEP',
    });
    controller1.dispose();

    const { client: client2 } = createFakeDb({
      async getPaymentByIdempotencyKey() {
        throw { name: 'AbortError', message: 'Network request failed' };
      },
    });
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_net_keep_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verify = await controller2.verifyPendingRentPayment();
    assert.equal(verify.ok, false);
    if (!verify.ok) {
      assert.equal(verify.outcome, 'ambiguous');
      assert.equal(verify.category, 'network');
    }

    const stored = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(stored.status, 'ok');
    if (stored.status === 'ok') {
      assert.equal(stored.record.idempotencyKey, 'pay_net_keep_1');
      assert.equal(stored.record.reference, 'UTR-NET-KEEP');
    }
    controller2.dispose();
  });

  it('24. Verification not_found after restoration preserves persisted storage', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_nf_keep_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '7000',
      paymentMethodCode: 'cash',
      notes: 'Preserve after not_found',
    });
    controller1.dispose();

    const { client: client2 } = createFakeDb();
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_nf_keep_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verify = await controller2.verifyPendingRentPayment();
    assert.equal(verify.ok, false);
    if (!verify.ok) assert.equal(verify.outcome, 'ambiguous');

    const stored = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(stored.status, 'ok');
    if (stored.status === 'ok') {
      assert.equal(stored.record.idempotencyKey, 'pay_nf_keep_1');
      assert.equal(stored.record.notes, 'Preserve after not_found');
    }
    controller2.dispose();
  });

  it('25. Confirmed matching payment after cold start clears storage and unlocks future payments', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_match_clr_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-MATCH-CLR',
    });
    controller1.dispose();

    const { client: client2, calls: calls2 } = createFakeDb(
      {},
      {
        payments: [
          makePaymentRow({
            id: PAY_1,
            payment_date: '2026-10-12',
            amount_paise: 850000,
            payment_method_code: 'upi',
            reference: 'UTR-MATCH-CLR',
            notes: null,
            idempotency_key: 'pay_match_clr_1',
          }),
        ],
      }
    );

    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_match_clr_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verified = await controller2.verifyPendingRentPayment();
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.reconciled, true);
      assert.equal(verified.data.paymentId, PAY_1);
    }
    assert.equal(controller2.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
    assert.equal(calls2.recordPayloads.length, 0);

    const storedAfter = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfter.status, 'empty');

    // A third controller also finds clean storage and can submit a new payment
    const controller3 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_match_clr_${++keyCounter}`,
    });
    controller3.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    assert.equal(controller3.getSnapshot().mutation.unresolvedAmbiguousPayment, null);

    const nextPayment = await controller3.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-15',
      amountRupeesInput: '3000',
      paymentMethodCode: 'cash',
    });
    assert.equal(nextPayment.ok, true);
    controller2.dispose();
    controller3.dispose();
  });

  it('26. Detail-fetch failure after confirmed match preserves recovery correctness and clears storage', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client: client1 } = createFakeDb({
      async recordRentPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });
    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_det_fail_${++keyCounter}`,
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    await controller1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '5500',
      paymentMethodCode: 'upi',
      reference: 'UTR-DET-FAIL',
    });
    controller1.dispose();

    const { client: client2 } = createFakeDb(
      {
        async getPaymentById() {
          throw { status: 503, message: 'Detail endpoint temporarily down' };
        },
      },
      {
        payments: [
          makePaymentRow({
            id: PAY_2,
            payment_date: '2026-10-12',
            amount_paise: 550000,
            payment_method_code: 'upi',
            reference: 'UTR-DET-FAIL',
            notes: null,
            idempotency_key: 'pay_det_fail_1',
          }),
        ],
      }
    );

    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_det_fail_${++keyCounter}`,
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verify = await controller2.verifyPendingRentPayment();
    assert.equal(verify.ok, true);
    if (verify.ok) {
      assert.equal(verify.reconciled, true);
      assert.equal(verify.data.paymentId, PAY_2);
      assert.equal(verify.data.detail, null);
    }
    assert.equal(controller2.getSnapshot().mutation.lastOutcome, 'reconciled');
    assert.equal(controller2.getSnapshot().mutation.unresolvedAmbiguousPayment, null);

    const storedAfter = await readPendingRentPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfter.status, 'empty');
    controller2.dispose();
  });

  it('27. Secure storage read, corrupt-payload, write, and delete failures never silently permit a new payment', async () => {
    // 27a. Read failure fails closed
    {
      const mockStore = createPersistentMockDriver({ failReads: true });
      let keyCounter = 0;
      const { client, calls } = createFakeDb();

      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_read_err_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.persistenceError);
      const blocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.recordPayloads.length, 0);
      assert.equal(keyCounter, 0);

      // Recovery works once storage becomes readable again
      mockStore.config.failReads = false;
      const retriedStorage = await controller.retryPendingPaymentStorage();
      assert.equal(retriedStorage.ok, true);
      assert.equal(controller.getSnapshot().mutation.persistenceError, null);
      controller.dispose();
    }

    // 27b. Corrupt / malformed stored data fails closed
    {
      const mockStore = createPersistentMockDriver();
      const adapter = mockStore.createAdapter();
      const storageKey = buildPendingRentPaymentStorageKey(USER_OWNER, PROP_1);
      assert.ok(storageKey);
      await adapter.setItem(storageKey, '{"version":1,"corrupt":true');

      let keyCounter = 0;
      const { client, calls } = createFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_corrupt_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.persistenceError);
      const blocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.recordPayloads.length, 0);
      controller.dispose();
    }

    // 27c. Write failure before RPC fails closed and never invokes RPC
    {
      const mockStore = createPersistentMockDriver();
      let keyCounter = 0;
      const { client, calls } = createFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_write_err_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      mockStore.config.failWrites = true;
      const writeBlocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(writeBlocked.ok, false);
      assert.equal(calls.recordPayloads.length, 0);
      assert.ok(controller.getSnapshot().mutation.persistenceError);

      // Next attempt also stays blocked while storage write error persists, then recovers after retryPendingPaymentStorage
      mockStore.config.failWrites = false;
      const storageRetry = await controller.retryPendingPaymentStorage();
      assert.equal(storageRetry.ok, true);
      assert.equal(controller.getSnapshot().mutation.persistenceError, null);
      controller.dispose();
    }

    // 27d. Delete failure after confirmed match still confirms that payment, blocks future payments, and unlocks once cleanup succeeds
    {
      const mockStore = createPersistentMockDriver();
      let keyCounter = 0;
      const { client, calls } = createFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
        generateIdempotencyKey: () => `pay_del_err_${++keyCounter}`,
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      mockStore.config.failDeletes = true;
      const confirmed = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-12',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
      });
      assert.equal(confirmed.ok, true);
      assert.ok(controller.getSnapshot().mutation.persistenceError);

      // Next payment stays blocked until cleanup succeeds
      const blocked = await controller.recordRentPayment({
        stayId: STAY_1,
        paymentDate: '2026-10-13',
        amountRupeesInput: '4000',
        paymentMethodCode: 'cash',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.recordPayloads.length, 1);

      mockStore.config.failDeletes = false;
      const retried = await controller.retryPendingPaymentStorage();
      assert.equal(retried.ok, true);
      assert.equal(controller.getSnapshot().mutation.persistenceError, null);
      controller.dispose();
    }
  });

  it('28. Property switching does not expose or apply another property pending payment', async () => {
    const mockStore = createPersistentMockDriver();
    let keyCounter = 0;

    const { client, calls } = createFakeDb(
      {
        async recordRentPayment(payload) {
          calls.recordPayloads.push(payload);
          if (payload.stayId === STAY_1) {
            throw { status: 504, message: 'Gateway timeout on Prop 1' };
          }
          return { data: PAY_2, error: null };
        },
      },
      {
        stays: [
          makeStayRow({ id: STAY_1, property_id: PROP_1, tenant_id: TENANT_1 }),
          makeStayRow({ id: STAY_PROP2, property_id: PROP_2, tenant_id: TENANT_PROP2 }),
        ],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_propswitch_${++keyCounter}`,
    });

    // Trigger unresolved payment on PROP_1
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const p1Timeout = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-PROP1-ONLY',
    });
    assert.equal(p1Timeout.ok, false);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousPayment?.propertyId,
      PROP_1
    );

    // Switch active property to PROP_2 -> PROP_1 lock MUST NOT leak into PROP_2
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    assert.equal(controller.getSnapshot().mutation.propertyId, PROP_2);
    assert.equal(controller.getSnapshot().mutation.unresolvedAmbiguousPayment, null);

    // PROP_2 can record payments normally without touching PROP_1's lock
    const p2Success = await controller.recordRentPayment({
      stayId: STAY_PROP2,
      paymentDate: '2026-10-12',
      amountRupeesInput: '9000',
      paymentMethodCode: 'cash',
    });
    assert.equal(p2Success.ok, true);
    assert.equal(calls.recordPayloads.length, 2);
    assert.equal(calls.recordPayloads[1]?.idempotencyKey, 'pay_propswitch_2');

    // Switch back to PROP_1 (or construct fresh controller on PROP_1) -> PROP_1 lock is still preserved
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const p1Restored = controller.getSnapshot().mutation.unresolvedAmbiguousPayment;
    assert.ok(p1Restored);
    assert.equal(p1Restored.propertyId, PROP_1);
    assert.equal(p1Restored.idempotencyKey, 'pay_propswitch_1');
    assert.equal(p1Restored.reference, 'UTR-PROP1-ONLY');

    // Also verify zero console logging of keys/references/payloads across modified modules
    const auditedFiles = [
      'src/features/payments/pending-payment-storage.ts',
      'src/features/payments/payment-controller.ts',
      'src/features/payments/payment-context-core.tsx',
      'src/features/payments/PaymentContext.tsx',
      'src/app/(app)/payments/record.tsx',
      'src/app/(app)/(tabs)/payments.tsx',
    ];
    for (const rel of auditedFiles) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(/\bconsole\.(log|info|warn|error|debug)\b/.test(code), false, `console.* found in ${rel}`);
    }

    controller.dispose();
  });
});
