/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createPaymentController } from '../payment-controller';
import type {
  PaymentAllocationDbRow,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentDbRow,
  PaymentMethodDbRow,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
} from '../types';
import {
  REVERSAL_REASON_MAX_LENGTH,
  validateReversalReasonText,
  validateReverseAllocationInput,
  validateReversePaymentInput,
} from '../validation';

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_2 = '33333333-3333-4333-8333-333333333332';
const STAY_ACTIVE = '44444444-4444-4444-8444-444444444441';
const STAY_VACATED = '44444444-4444-4444-8444-444444444442';
const STAY_TRANSFERRED = '44444444-4444-4444-8444-444444444443';
const STAY_PROP2 = '44444444-4444-4444-8444-444444444444';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PER_2 = '77777777-7777-4777-8777-777777777772';
const PER_3 = '77777777-7777-4777-8777-777777777773';
const PAY_1 = '88888888-8888-4888-8888-888888888881';
const PAY_2 = '88888888-8888-4888-8888-888888888882';
const ALLOC_1 = '99999999-9999-4999-8999-999999999991';
const ALLOC_2 = '99999999-9999-4999-8999-999999999992';
const ALLOC_3 = '99999999-9999-4999-8999-999999999993';
const ALLOC_CONCURRENT = '99999999-9999-4999-8999-999999999994';

function defaultMethodsRows(): PaymentMethodDbRow[] {
  return [
    {
      code: 'upi',
      label: 'UPI',
      requires_reference: false,
      is_active: true,
      sort_order: 10,
      created_at: '2026-10-01T00:00:00Z',
    },
    {
      code: 'cash',
      label: 'Cash',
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
    id: STAY_ACTIVE,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    bed_id: BED_1,
    previous_stay_id: null,
    check_in_date: '2026-09-01',
    check_out_date: null,
    status: 'active',
    ...overrides,
  };
}

function makeTenantRow(
  overrides: Partial<PaymentTenantSummaryDbRow> = {}
): PaymentTenantSummaryDbRow {
  return {
    id: TENANT_1,
    property_id: PROP_1,
    full_name: 'Aarav Mehta',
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
    stay_id: STAY_ACTIVE,
    tenant_id: TENANT_1,
    billing_cycle: 'monthly',
    period_start: '2026-10-01',
    period_end_exclusive: '2026-11-01',
    due_date: '2026-10-05',
    occupied_days: 31,
    denominator_days: 31,
    calculated_amount_paise: 500000,
    status: 'calculated',
    created_at: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

function makePaymentRow(overrides: Partial<PaymentDbRow> = {}): PaymentDbRow {
  return {
    id: PAY_1,
    property_id: PROP_1,
    stay_id: STAY_ACTIVE,
    tenant_id: TENANT_1,
    payment_date: '2026-10-05',
    amount_paise: 1500000,
    payment_method_code: 'upi',
    reference: 'UTR-REV-1',
    notes: null,
    status: 'posted',
    supersedes_payment_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_reason: null,
    idempotency_key: null,
    idempotency_request_hash: null,
    recorded_by: USER_OWNER,
    created_at: '2026-10-05T10:00:00Z',
    updated_at: '2026-10-05T10:00:00Z',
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
    stay_id: STAY_ACTIVE,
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
    created_at: '2026-10-05T10:01:00Z',
    updated_at: '2026-10-05T10:01:00Z',
    ...overrides,
  };
}

function createReversalFakeClient(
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
    tenants: initialData.tenants ?? [makeTenantRow()],
    periods: initialData.periods ?? [
      makePeriodRow({ id: PER_1, period_start: '2026-10-01', period_end_exclusive: '2026-11-01' }),
      makePeriodRow({ id: PER_2, period_start: '2026-11-01', period_end_exclusive: '2026-12-01' }),
      makePeriodRow({ id: PER_3, period_start: '2026-12-01', period_end_exclusive: '2027-01-01' }),
    ],
    payments: initialData.payments ?? [makePaymentRow()],
    allocations: initialData.allocations ?? [],
  };

  const calls: {
    reverseAllocPayloads: Parameters<
      PaymentDbClientLike['reversePaymentAllocation']
    >[0][];
    reversePayPayloads: Parameters<
      PaymentDbClientLike['reverseRentPayment']
    >[0][];
  } = {
    reverseAllocPayloads: [],
    reversePayPayloads: [],
  };

  const base: PaymentDbClientLike = {
    async listPaymentMethods() {
      return { data: [...store.methods], error: null };
    },
    async listPaymentsForProperty(propertyId, opts) {
      const filtered = store.payments.filter((p) => {
        if (p.property_id !== propertyId) return false;
        if (opts.statusFilter && opts.statusFilter !== 'all') {
          return p.status === opts.statusFilter;
        }
        return true;
      });
      return {
        data: filtered.slice(opts.offset, opts.offset + opts.limit),
        error: null,
      };
    },
    async listPaymentsForStay(propertyId, stayId) {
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
    async listFinancialAuditLogsForProperty() {
      return { data: [], error: null };
    },
    async recordRentPayment() {
      return { data: PAY_1, error: null };
    },
    async allocatePaymentToPeriod() {
      return { data: ALLOC_1, error: null };
    },
    async reversePaymentAllocation(payload) {
      calls.reverseAllocPayloads.push(payload);
      const target = store.allocations.find(
        (a) => a.id === payload.allocationId
      );
      if (target) {
        target.status = 'reversed';
        target.reversal_reason = payload.reversalReason;
        target.reversed_by = USER_OWNER;
        target.reversed_at = '2026-10-06T12:00:00Z';
      }
      return { error: null };
    },
    async reverseRentPayment(payload) {
      calls.reversePayPayloads.push(payload);
      const hasActive = store.allocations.some(
        (a) => a.payment_id === payload.paymentId && a.status === 'active'
      );
      if (hasActive) {
        return {
          error: {
            code: '23514',
            message: 'active_allocations_exist',
          },
        };
      }
      const target = store.payments.find((p) => p.id === payload.paymentId);
      if (target) {
        target.status = 'reversed';
        target.reversal_reason = payload.reversalReason;
        target.reversed_by = USER_OWNER;
        target.reversed_at = '2026-10-06T12:05:00Z';
      }
      return { error: null };
    },
    async recordReplacementPayment() {
      return { data: PAY_2, error: null };
    },
    ...overrides,
  };

  return { client: base, calls, store };
}

function createOwnerController(
  client: PaymentDbClientLike,
  onPaymentsChanged?: () => Promise<void>
) {
  const controller = createPaymentController({
    resolveClient: () => ({ ok: true, client }),
    onPaymentsChanged,
  });
  controller.syncAccess({
    userId: USER_OWNER,
    activePropertyId: PROP_1,
    activeRole: 'owner',
    propertyStatus: 'active',
    isAccessResolving: false,
  });
  return controller;
}

describe('Stage 11C-D-B — Payment Reversal Controller Hardening & Owner UI', () => {
  it('1. reverses single manual or reconciliation allocation while keeping parent payment posted and restoring advance & period due', async () => {
    const { client, calls } = createReversalFakeClient(
      {},
      {
        allocations: [
          makeAllocationRow({
            id: ALLOC_1,
            billing_period_id: PER_1,
            amount_paise: 500000,
            allocation_source: 'manual',
          }),
          makeAllocationRow({
            id: ALLOC_2,
            billing_period_id: PER_2,
            amount_paise: 400000,
            allocation_source: 'reconciliation',
          }),
        ],
      }
    );

    let changedCount = 0;
    const controller = createOwnerController(client, async () => {
      changedCount += 1;
    });

    await controller.loadPropertyLedger();
    await controller.loadStayPayments(TENANT_1, STAY_ACTIVE);
    await controller.loadPaymentDetail(PAY_1);

    const revManual = await controller.reversePaymentAllocation({
      allocationId: ALLOC_1,
      reversalReason: '  Wrong billing month  ',
    });
    assert.equal(revManual.ok, true);
    assert.equal(calls.reverseAllocPayloads[0]?.reversalReason, 'Wrong billing month');

    const revReconciled = await controller.reversePaymentAllocation({
      allocationId: ALLOC_2,
      reversalReason: 'Reconciliation adjustment',
    });
    assert.equal(revReconciled.ok, true);
    if (revReconciled.ok) {
      assert.equal(revReconciled.data.detail?.payment.status, 'posted');
      assert.equal(
        revReconciled.data.detail?.allocationSummary.activeAllocatedPaise,
        0
      );
      assert.equal(
        revReconciled.data.detail?.allocationSummary.unallocatedPaise,
        1500000
      );
    }

    const snap = controller.getSnapshot();
    assert.equal(snap.detail.bundle?.payment.status, 'posted');
    assert.equal(snap.detail.bundle?.allocationSummary.unallocatedPaise, 1500000);
    assert.equal(snap.stayPayments.financialSummary?.calculatedRentOutstandingPaise, 1500000);
    assert.equal(snap.ledger.summary.unallocatedAdvanceTotalPaise, 1500000);
    assert.equal(changedCount, 2);
  });

  it('2. reverses payment with zero active allocations (pure advance) directly', async () => {
    const { client, calls } = createReversalFakeClient(
      {},
      {
        allocations: [],
      }
    );

    const controller = createOwnerController(client);
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Bounced cheque advance',
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.reversedAllocationCount, 0);
      assert.equal(res.data.detail?.payment.status, 'reversed');
    }
    assert.equal(calls.reverseAllocPayloads.length, 0);
    assert.equal(calls.reversePayPayloads.length, 1);
  });

  it('3. enforces reverseActiveAllocationsFirst for 1 active allocation and reverses sequentially when enabled', async () => {
    const { client, calls } = createReversalFakeClient(
      {},
      {
        allocations: [makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 })],
      }
    );

    const controller = createOwnerController(client);

    const rejected = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Duplicate entry',
      reverseActiveAllocationsFirst: false,
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) {
      assert.equal(rejected.category, 'validation');
    }
    assert.equal(calls.reverseAllocPayloads.length, 0);

    const accepted = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Duplicate entry',
      reverseActiveAllocationsFirst: true,
    });
    assert.equal(accepted.ok, true);
    if (accepted.ok) {
      assert.equal(accepted.data.reversedAllocationCount, 1);
      assert.equal(accepted.data.detail?.payment.status, 'reversed');
    }
    assert.equal(calls.reverseAllocPayloads.length, 1);
    assert.equal(calls.reversePayPayloads.length, 1);
  });

  it('4. reverses multi-allocation payment with 3 active allocations (manual + reconciliation)', async () => {
    const { client, calls, store } = createReversalFakeClient(
      {},
      {
        allocations: [
          makeAllocationRow({
            id: ALLOC_1,
            billing_period_id: PER_1,
            allocation_source: 'manual',
          }),
          makeAllocationRow({
            id: ALLOC_2,
            billing_period_id: PER_2,
            allocation_source: 'reconciliation',
          }),
          makeAllocationRow({
            id: ALLOC_3,
            billing_period_id: PER_3,
            allocation_source: 'manual',
          }),
        ],
      }
    );

    let changedCount = 0;
    const controller = createOwnerController(client, async () => {
      changedCount += 1;
    });
    await controller.loadPropertyLedger();
    await controller.loadStayPayments(TENANT_1, STAY_ACTIVE);
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Cancelled full transfer',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.reversedAllocationCount, 3);
      assert.equal(res.data.detail?.payment.status, 'reversed');
    }
    assert.equal(calls.reverseAllocPayloads.length, 3);
    assert.equal(calls.reversePayPayloads.length, 1);
    assert.ok(store.allocations.every((a) => a.status === 'reversed'));
    assert.equal(changedCount, 1);
  });

  it('5. returns partial outcome when allocation #2 fails and refreshes ledger, stayPayments, detail, and onPaymentsChanged', async () => {
    let allocCalls = 0;
    const { client, store } = createReversalFakeClient(
      {
        async reversePaymentAllocation(payload) {
          allocCalls += 1;
          if (allocCalls === 2) {
            return {
              error: {
                code: '40001',
                message: 'could not serialize access due to concurrent update',
              },
            };
          }
          const target = store.allocations.find(
            (a) => a.id === payload.allocationId
          );
          if (target) {
            target.status = 'reversed';
            target.reversal_reason = payload.reversalReason;
          }
          return { error: null };
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
          makeAllocationRow({ id: ALLOC_3, billing_period_id: PER_3 }),
        ],
      }
    );

    let changedCount = 0;
    const controller = createOwnerController(client, async () => {
      changedCount += 1;
    });
    await controller.loadPropertyLedger();
    await controller.loadStayPayments(TENANT_1, STAY_ACTIVE);
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Retry test #2',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /Reversed 1 of 3 active allocation/i);
      assert.ok(res.error.includes(PAY_1));
    }

    const snap = controller.getSnapshot();
    assert.equal(snap.mutation.lastOutcome, 'partial');
    assert.equal(snap.detail.bundle?.payment.status, 'posted');
    assert.equal(snap.detail.bundle?.allocationSummary.activeAllocationCount, 2);
    assert.equal(snap.ledger.items[0]?.payment.status, 'posted');
    assert.equal(snap.stayPayments.items[0]?.allocationSummary.activeAllocationCount, 2);
    assert.equal(changedCount, 1);
  });

  it('6. returns partial outcome preserving 2 reversed allocations when allocation #3 fails', async () => {
    let allocCalls = 0;
    const { client, store } = createReversalFakeClient(
      {
        async reversePaymentAllocation(payload) {
          allocCalls += 1;
          if (allocCalls === 3) {
            return {
              error: {
                code: '42501',
                message: 'permission denied during third allocation',
              },
            };
          }
          const target = store.allocations.find(
            (a) => a.id === payload.allocationId
          );
          if (target) {
            target.status = 'reversed';
            target.reversal_reason = payload.reversalReason;
          }
          return { error: null };
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
          makeAllocationRow({ id: ALLOC_3, billing_period_id: PER_3 }),
        ],
      }
    );

    const controller = createOwnerController(client);
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Failure at #3',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /Reversed 2 of 3 active allocation/i);
    }
    const snap = controller.getSnapshot();
    assert.equal(snap.detail.bundle?.payment.status, 'posted');
    assert.equal(snap.detail.bundle?.allocationSummary.activeAllocationCount, 1);
  });

  it('7. returns partial (never failed) and refreshes all views when reverseRentPayment RPC returns a non-ambiguous error after allocations were reversed', async () => {
    const { client } = createReversalFakeClient(
      {
        async reverseRentPayment() {
          return {
            error: {
              code: '40001',
              message: 'could not serialize access due to concurrent update',
            },
          };
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
        ],
      }
    );

    let changedCount = 0;
    const controller = createOwnerController(client, async () => {
      changedCount += 1;
    });
    await controller.loadPropertyLedger();
    await controller.loadStayPayments(TENANT_1, STAY_ACTIVE);
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Final RPC serialization conflict',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /Reversed 2 of 2 active allocation/i);
      assert.match(res.error, /still posted/i);
    }

    const snap = controller.getSnapshot();
    assert.equal(snap.mutation.lastOutcome, 'partial');
    assert.equal(snap.detail.bundle?.payment.status, 'posted');
    assert.equal(snap.detail.bundle?.allocationSummary.activeAllocationCount, 0);
    assert.equal(changedCount, 1);
  });

  it('8. reconciles ambiguous network drop on final reverseRentPayment RPC to success when DB committed payment reversal', async () => {
    const { client, store } = createReversalFakeClient(
      {
        async reverseRentPayment(payload) {
          const target = store.payments.find((p) => p.id === payload.paymentId);
          if (target) {
            target.status = 'reversed';
            target.reversal_reason = payload.reversalReason;
            target.reversed_by = USER_OWNER;
            target.reversed_at = '2026-10-06T12:05:00Z';
          }
          throw new Error('Network request failed');
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
        ],
      }
    );

    const controller = createOwnerController(client);
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Dropped connection after commit',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.reconciled, true);
      assert.equal(res.data.paymentId, PAY_1);
      assert.equal(res.data.reversedAllocationCount, 2);
      assert.equal(res.data.detail?.payment.status, 'reversed');
    }
    assert.equal(controller.getSnapshot().mutation.lastOutcome, 'reconciled');
  });

  it('9. keeps partial outcome when ambiguous network drop on final reverseRentPayment reconciles to still-posted payment', async () => {
    const { client } = createReversalFakeClient(
      {
        async reverseRentPayment() {
          throw new Error('Failed to fetch');
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
        ],
      }
    );

    let changedCount = 0;
    const controller = createOwnerController(client, async () => {
      changedCount += 1;
    });
    await controller.loadPropertyLedger();
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Dropped before commit',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /Reversed 2 of 2 active allocation/i);
      assert.match(res.error, /still posted/i);
    }
    assert.equal(controller.getSnapshot().mutation.lastOutcome, 'partial');
    assert.equal(controller.getSnapshot().detail.bundle?.payment.status, 'posted');
    assert.equal(changedCount, 1);
  });

  it('10. preserves partial state when ambiguous failure reconciliation read itself fails after allocations reversed', async () => {
    const { client } = createReversalFakeClient(
      {
        async reverseRentPayment() {
          throw new Error('Network timeout');
        },
        async getPaymentById(propertyId, paymentId) {
          // Allow initial load/prepare, then fail verification read after allocations
          if (calledFinalReconcile) {
            return {
              data: null,
              error: { message: 'Network request failed during reconcile' },
            };
          }
          return defaultGetPayment(propertyId, paymentId);
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
        ],
      }
    );

    let calledFinalReconcile = false;
    const origReversePay = client.reverseRentPayment.bind(client);
    client.reverseRentPayment = async (payload) => {
      calledFinalReconcile = true;
      return origReversePay(payload);
    };

    const seed = makePaymentRow();
    function defaultGetPayment(propertyId: string, paymentId: string) {
      if (propertyId === seed.property_id && paymentId === seed.id) {
        return Promise.resolve({ data: seed, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    }

    const controller = createOwnerController(client);
    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Verify read failure fallback',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /Reversed 1 of 1 active allocation/i);
    }
    assert.equal(controller.getSnapshot().mutation.lastOutcome, 'partial');
  });

  it('11. completes remaining reversal on retry without blindly re-reversing already-reversed allocations', async () => {
    let failSecondOnce = true;
    const { client, calls, store } = createReversalFakeClient(
      {
        async reversePaymentAllocation(payload) {
          calls.reverseAllocPayloads.push(payload);
          if (failSecondOnce && payload.allocationId === ALLOC_2) {
            failSecondOnce = false;
            return { error: { code: '40001', message: 'transient serialization error' } };
          }
          const target = store.allocations.find(
            (a) => a.id === payload.allocationId
          );
          if (target) {
            target.status = 'reversed';
            target.reversal_reason = payload.reversalReason;
          }
          return { error: null };
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
          makeAllocationRow({ id: ALLOC_3, billing_period_id: PER_3 }),
        ],
      }
    );

    const controller = createOwnerController(client);
    await controller.loadPaymentDetail(PAY_1);

    const firstAttempt = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Recover remaining reversal',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(firstAttempt.ok, false);
    if (!firstAttempt.ok) {
      assert.equal(firstAttempt.outcome, 'partial');
    }

    calls.reverseAllocPayloads.length = 0;

    const retryAttempt = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Recover remaining reversal',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(retryAttempt.ok, true);
    if (retryAttempt.ok) {
      assert.equal(retryAttempt.data.reversedAllocationCount, 2);
      assert.equal(retryAttempt.data.detail?.payment.status, 'reversed');
    }
    assert.deepEqual(
      calls.reverseAllocPayloads.map((p) => p.allocationId),
      [ALLOC_2, ALLOC_3]
    );
  });

  it('12. detects concurrent server allocation created mid-reversal and never falsely reports complete reversal', async () => {
    const { client, store } = createReversalFakeClient(
      {
        async reversePaymentAllocation(payload) {
          const target = store.allocations.find(
            (a) => a.id === payload.allocationId
          );
          if (target) {
            target.status = 'reversed';
            target.reversal_reason = payload.reversalReason;
          }
          // Concurrent session inserts a new active allocation before reverseRentPayment runs
          if (payload.allocationId === ALLOC_2) {
            store.allocations.push(
              makeAllocationRow({
                id: ALLOC_CONCURRENT,
                billing_period_id: PER_3,
                amount_paise: 300000,
                status: 'active',
              })
            );
          }
          return { error: null };
        },
        async reverseRentPayment(payload) {
          // Ambiguous network error while server actually rejected due to ALLOC_CONCURRENT
          const hasActive = store.allocations.some(
            (a) => a.payment_id === payload.paymentId && a.status === 'active'
          );
          if (hasActive) {
            throw new Error('Network request failed');
          }
          return { error: null };
        },
      },
      {
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
        ],
      }
    );

    const controller = createOwnerController(client);
    await controller.loadPaymentDetail(PAY_1);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Concurrent alloc safety check',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /1 active allocation/i);
    }

    const snap = controller.getSnapshot();
    assert.equal(snap.detail.bundle?.payment.status, 'posted');
    assert.equal(snap.detail.bundle?.allocationSummary.activeAllocationCount, 1);
    assert.equal(
      snap.detail.bundle?.allocations.some(
        (a) => a.id === ALLOC_CONCURRENT && a.status === 'active'
      ),
      true
    );
  });

  it('13. denies warden access to allocation/payment reversal in controller and gates all reversal UI behind permissions.canManagePayments', async () => {
    const { client, calls } = createReversalFakeClient(
      {},
      {
        allocations: [makeAllocationRow({ id: ALLOC_1 })],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true, client }),
    });
    controller.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const wardenAllocRes = await controller.reversePaymentAllocation({
      allocationId: ALLOC_1,
      reversalReason: 'Should be blocked',
    });
    assert.equal(wardenAllocRes.ok, false);
    if (!wardenAllocRes.ok) {
      assert.equal(wardenAllocRes.category, 'permission');
      assert.equal(wardenAllocRes.outcome, 'failed');
    }

    const wardenPayRes = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Should be blocked',
      reverseActiveAllocationsFirst: true,
    });
    assert.equal(wardenPayRes.ok, false);
    if (!wardenPayRes.ok) {
      assert.equal(wardenPayRes.category, 'permission');
      assert.equal(wardenPayRes.outcome, 'failed');
    }

    assert.equal(calls.reverseAllocPayloads.length, 0);
    assert.equal(calls.reversePayPayloads.length, 0);

    // UI gate verification: ensure [paymentId].tsx strictly gates ReversalReasonDialog,
    // Reverse Payment, Reverse Allocation, and partial recovery behind permissions.canManagePayments
    const detailCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/[paymentId].tsx'),
      'utf8'
    );
    assert.match(
      detailCode,
      /permissions\.canManagePayments\s*&&\s*bundle\.payment\.status === 'posted'[\s\S]{0,900}label="Reverse Payment"/
    );
    assert.match(
      detailCode,
      /permissions\.canManagePayments\s*&&\s*alloc\.status === 'active'[\s\S]{0,300}label="Reverse Allocation"/
    );
    assert.match(
      detailCode,
      /permissions\.canManagePayments\s*&&\s*bundle\s*\?\s*\([\s\S]{0,60}<ReversalReasonDialog/
    );
    assert.match(
      detailCode,
      /permissions\.canManagePayments\s*&&\s*partialReversal/
    );
    assert.match(detailCode, /Partial Reversal Recovery Needed/);
    assert.match(detailCode, /Complete Remaining Reversal/);
    assert.match(detailCode, /Already-reversed allocations will not be reversed again/);
    // Ensure Stage 11C-D-C and 11C-D-D are NOT prematurely added
    assert.equal(/\brecordReplacementPayment\b/.test(detailCode), false);
    assert.equal(/\bas\s+any\b/.test(detailCode), false);
    assert.equal(/\bas\s+unknown\b/.test(detailCode), false);

    const dialogCode = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/features/payments/components/ReversalReasonDialog.tsx'
      ),
      'utf8'
    );
    assert.match(dialogCode, /validateReversalReasonText/);
    assert.match(dialogCode, /REVERSAL_REASON_MAX_LENGTH/);
    assert.equal(/\bas\s+any\b/.test(dialogCode), false);
    assert.equal(/\bas\s+unknown\b/.test(dialogCode), false);
  });

  it('14. allows owner allocation and payment reversal on vacated and transferred stays', async () => {
    const vacatedStay = makeStayRow({
      id: STAY_VACATED,
      status: 'vacated',
      check_out_date: '2026-10-15',
    });
    const transferredStay = makeStayRow({
      id: STAY_TRANSFERRED,
      tenant_id: TENANT_2,
      status: 'transferred',
      check_out_date: '2026-10-10',
    });

    const { client } = createReversalFakeClient(
      {},
      {
        stays: [vacatedStay, transferredStay],
        tenants: [
          makeTenantRow({ id: TENANT_1 }),
          makeTenantRow({ id: TENANT_2, full_name: 'Neha Rao' }),
        ],
        periods: [
          makePeriodRow({ id: PER_1, stay_id: STAY_VACATED, tenant_id: TENANT_1 }),
          makePeriodRow({ id: PER_2, stay_id: STAY_TRANSFERRED, tenant_id: TENANT_2 }),
        ],
        payments: [
          makePaymentRow({ id: PAY_1, stay_id: STAY_VACATED, tenant_id: TENANT_1 }),
          makePaymentRow({ id: PAY_2, stay_id: STAY_TRANSFERRED, tenant_id: TENANT_2 }),
        ],
        allocations: [
          makeAllocationRow({
            id: ALLOC_1,
            payment_id: PAY_1,
            billing_period_id: PER_1,
            stay_id: STAY_VACATED,
            tenant_id: TENANT_1,
          }),
          makeAllocationRow({
            id: ALLOC_2,
            payment_id: PAY_2,
            billing_period_id: PER_2,
            stay_id: STAY_TRANSFERRED,
            tenant_id: TENANT_2,
          }),
        ],
      }
    );

    const controller = createOwnerController(client);

    const revVacated = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Post-move-out reconciliation correction',
      reverseActiveAllocationsFirst: true,
    });
    assert.equal(revVacated.ok, true);
    if (revVacated.ok) {
      assert.equal(revVacated.data.detail?.payment.status, 'reversed');
    }

    const revTransferredAlloc = await controller.reversePaymentAllocation({
      allocationId: ALLOC_2,
      reversalReason: 'Wrong period on pre-transfer payment',
    });
    assert.equal(revTransferredAlloc.ok, true);

    const revTransferredPay = await controller.reverseRentPayment({
      paymentId: PAY_2,
      reversalReason: 'Reverse transferred stay payment',
    });
    assert.equal(revTransferredPay.ok, true);
    if (revTransferredPay.ok) {
      assert.equal(revTransferredPay.data.detail?.payment.status, 'reversed');
    }
  });

  it('15. rejects empty, whitespace-only, and over-500-character reversal reasons and trims accepted reasons cleanly', async () => {
    const emptyCheck = validateReversalReasonText('   \n\t  ');
    assert.equal(emptyCheck.ok, false);

    const overMaxCheck = validateReversalReasonText(
      'x'.repeat(REVERSAL_REASON_MAX_LENGTH + 1)
    );
    assert.equal(overMaxCheck.ok, false);

    const allocInvalid = validateReverseAllocationInput(
      { allocationId: ALLOC_1, reversalReason: '   ' },
      {
        id: ALLOC_1,
        paymentId: PAY_1,
        billingPeriodId: PER_1,
        stayId: STAY_ACTIVE,
        tenantId: TENANT_1,
        propertyId: PROP_1,
        amountPaise: 500000,
        status: 'active',
        allocationSource: 'manual',
        reconciledFromAllocationId: null,
        reversedAt: null,
        reversedBy: null,
        reversalReason: null,
        createdBy: USER_OWNER,
        createdAt: '2026-10-05T10:01:00Z',
        updatedAt: '2026-10-05T10:01:00Z',
      },
      PROP_1
    );
    assert.equal(allocInvalid.isValid, false);

    const payInvalid = validateReversePaymentInput(
      {
        paymentId: PAY_1,
        reversalReason: 'a'.repeat(REVERSAL_REASON_MAX_LENGTH + 1),
        reverseActiveAllocationsFirst: true,
      },
      {
        propertyId: PROP_1,
        payment: {
          id: PAY_1,
          propertyId: PROP_1,
          stayId: STAY_ACTIVE,
          tenantId: TENANT_1,
          paymentDate: '2026-10-05',
          amountPaise: 1500000,
          paymentMethodCode: 'upi',
          reference: null,
          notes: null,
          status: 'posted',
          supersedesPaymentId: null,
          reversedAt: null,
          reversedBy: null,
          reversalReason: null,
          idempotencyKey: null,
          idempotencyRequestHash: null,
          recordedBy: USER_OWNER,
          createdAt: '2026-10-05T10:00:00Z',
          updatedAt: '2026-10-05T10:00:00Z',
        },
        allocations: [],
      }
    );
    assert.equal(payInvalid.isValid, false);

    const { client, calls } = createReversalFakeClient(
      {},
      { allocations: [makeAllocationRow({ id: ALLOC_1 })] }
    );
    const controller = createOwnerController(client);

    const blankRes = await controller.reversePaymentAllocation({
      allocationId: ALLOC_1,
      reversalReason: '   ',
    });
    assert.equal(blankRes.ok, false);
    if (!blankRes.ok) {
      assert.equal(blankRes.category, 'validation');
    }

    const tooLongRes = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'r'.repeat(REVERSAL_REASON_MAX_LENGTH + 1),
      reverseActiveAllocationsFirst: true,
    });
    assert.equal(tooLongRes.ok, false);
    if (!tooLongRes.ok) {
      assert.equal(tooLongRes.category, 'validation');
    }

    assert.equal(calls.reverseAllocPayloads.length, 0);
    assert.equal(calls.reversePayPayloads.length, 0);

    const validRes = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: '  Exact 500 trim check  ',
      reverseActiveAllocationsFirst: true,
    });
    assert.equal(validRes.ok, true);
    assert.equal(
      calls.reverseAllocPayloads[0]?.reversalReason,
      'Exact 500 trim check'
    );
    assert.equal(
      calls.reversePayPayloads[0]?.reversalReason,
      'Exact 500 trim check'
    );
  });

  it('16. preserves partial outcome across property switch mid-reversal without polluting the newly selected property state', async () => {
    let switchedDuringAlloc1 = false;
    const { client, calls, store } = createReversalFakeClient(
      {
        async reversePaymentAllocation(payload) {
          calls.reverseAllocPayloads.push(payload);
          const target = store.allocations.find(
            (a) => a.id === payload.allocationId
          );
          if (target) {
            target.status = 'reversed';
            target.reversal_reason = payload.reversalReason;
          }
          if (!switchedDuringAlloc1 && payload.allocationId === ALLOC_1) {
            switchedDuringAlloc1 = true;
            // Property switches to PROP_2 while allocation #1 RPC returns
            controller.syncAccess({
              userId: USER_OWNER,
              activePropertyId: PROP_2,
              activeRole: 'owner',
              propertyStatus: 'active',
              isAccessResolving: false,
            });
          }
          return { error: null };
        },
      },
      {
        stays: [
          makeStayRow({ id: STAY_ACTIVE, property_id: PROP_1 }),
          makeStayRow({
            id: STAY_PROP2,
            property_id: PROP_2,
            tenant_id: TENANT_2,
          }),
        ],
        allocations: [
          makeAllocationRow({ id: ALLOC_1, billing_period_id: PER_1 }),
          makeAllocationRow({ id: ALLOC_2, billing_period_id: PER_2 }),
        ],
      }
    );

    const controller = createOwnerController(client);

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Property switch mid-reversal',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /Reversed 1 of 2 active allocation/i);
    }

    // Must stop immediately after property switch; ALLOC_2 and reverseRentPayment RPC must never fire
    assert.deepEqual(
      calls.reverseAllocPayloads.map((p) => p.allocationId),
      [ALLOC_1]
    );
    assert.equal(calls.reversePayPayloads.length, 0);

    // Newly selected PROP_2 controller state must remain completely clean (no leaked actionError or old property ledger)
    const prop2Snap = controller.getSnapshot();
    assert.equal(prop2Snap.mutation.propertyId, PROP_2);
    assert.equal(prop2Snap.mutation.actionError, null);
    assert.equal(prop2Snap.mutation.lastOutcome, null);
    assert.equal(prop2Snap.mutation.isMutating, false);
    assert.equal(prop2Snap.detail.paymentId, null);
  });
});
