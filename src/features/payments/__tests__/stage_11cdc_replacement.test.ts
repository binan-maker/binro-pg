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

import { createPaymentController } from '../payment-controller';
import {
  buildPendingReplacementPaymentStorageKey,
  parsePersistedPendingReplacementPayment,
  readPendingReplacementPayment,
} from '../pending-replacement-storage';
import {
  fetchPaymentDetailBundle,
  MAX_LINEAGE_HOPS,
  mapPaymentRecord,
  resolvePaymentLineageChain,
} from '../repository';
import type {
  PaymentAllocationDbRow,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentDbRow,
  PaymentMethodDbRow,
  PaymentMethodRecord,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
} from '../types';
import { createCanonicalReplacementPayloadSignature } from '../validation';

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_OWNER_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_PROP2 = '33333333-3333-4333-8333-333333333332';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const STAY_PROP2 = '44444444-4444-4444-8444-444444444444';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PER_2 = '77777777-7777-4777-8777-777777777772';
const PER_3 = '77777777-7777-4777-8777-777777777773';
const PAY_A = '88888888-8888-4888-8888-888888888801';
const PAY_B = '88888888-8888-4888-8888-888888888802';
const PAY_C = '88888888-8888-4888-8888-888888888803';
const PAY_D = '88888888-8888-4888-8888-888888888804';
const PAY_PROP2 = '88888888-8888-4888-8888-888888888899';
const ALLOC_1 = '99999999-9999-4999-8999-999999999991';
const ALLOC_2 = '99999999-9999-4999-8999-999999999992';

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
    {
      code: 'bank_transfer',
      label: 'Bank Transfer',
      requires_reference: true,
      is_active: true,
      sort_order: 30,
      created_at: '2026-10-01T00:00:00Z',
    },
    {
      code: 'legacy_cheque',
      label: 'Legacy Cheque',
      requires_reference: true,
      is_active: false,
      sort_order: 40,
      created_at: '2026-10-01T00:00:00Z',
    },
  ];
}

function defaultMethodsMap(): Map<string, PaymentMethodRecord> {
  const map = new Map<string, PaymentMethodRecord>();
  for (const row of defaultMethodsRows()) {
    map.set(row.code, {
      code: row.code,
      label: row.label,
      requiresReference: row.requires_reference,
      isActive: row.is_active,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
    });
  }
  return map;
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
    check_in_date: '2026-09-01',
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
    created_at: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

function makePaymentRow(overrides: Partial<PaymentDbRow> = {}): PaymentDbRow {
  return {
    id: PAY_A,
    property_id: PROP_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    payment_date: '2026-10-05',
    amount_paise: 850000,
    payment_method_code: 'upi',
    reference: 'UTR-ORIG-1',
    notes: 'Original payment',
    status: 'reversed',
    supersedes_payment_id: null,
    reversed_at: '2026-10-06T12:00:00Z',
    reversed_by: USER_OWNER,
    reversal_reason: 'Incorrect amount entered',
    idempotency_key: null,
    idempotency_request_hash: null,
    recorded_by: USER_OWNER,
    created_at: '2026-10-05T10:00:00Z',
    updated_at: '2026-10-06T12:00:00Z',
    ...overrides,
  };
}

function makeAllocationRow(
  overrides: Partial<PaymentAllocationDbRow> = {}
): PaymentAllocationDbRow {
  return {
    id: ALLOC_1,
    payment_id: PAY_A,
    billing_period_id: PER_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    property_id: PROP_1,
    amount_paise: 500000,
    status: 'reversed',
    allocation_source: 'manual',
    reconciled_from_allocation_id: null,
    reversed_at: '2026-10-06T11:59:00Z',
    reversed_by: USER_OWNER,
    reversal_reason: 'Reversed prior to replacement',
    created_by: USER_OWNER,
    created_at: '2026-10-05T10:01:00Z',
    updated_at: '2026-10-06T11:59:00Z',
    ...overrides,
  };
}

function createPersistentMockDriver(initialConfig?: {
  failReads?: boolean;
  failWrites?: boolean;
  failDeletes?: boolean;
}) {
  const backingMap = new Map<string, string>();
  const config = {
    failReads: Boolean(initialConfig?.failReads),
    failWrites: Boolean(initialConfig?.failWrites),
    failDeletes: Boolean(initialConfig?.failDeletes),
  };

  const driver: SecureStoreDriver = {
    async isAvailableAsync() {
      return true;
    },
    async getItemAsync(key) {
      if (config.failReads) {
        throw new Error('SecureStore read failure');
      }
      return backingMap.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      if (config.failWrites) {
        throw new Error('SecureStore write failure');
      }
      backingMap.set(key, value);
    },
    async deleteItemAsync(key) {
      if (config.failDeletes) {
        throw new Error('SecureStore delete failure');
      }
      backingMap.delete(key);
    },
  };

  return {
    backingMap,
    config,
    createAdapter(): AuthSessionStorageAdapter {
      return createChunkedSecureStorage(driver);
    },
  };
}

async function flushHydration(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function createReplacementFakeDb(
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
        id: TENANT_PROP2,
        property_id: PROP_2,
        full_name: 'Riya Kapoor',
        status: 'active',
      },
    ],
    periods: initialData.periods ?? [
      makePeriodRow({
        id: PER_1,
        period_start: '2026-10-01',
        period_end_exclusive: '2026-11-01',
        due_date: '2026-10-05',
        calculated_amount_paise: 850000,
      }),
      makePeriodRow({
        id: PER_2,
        period_start: '2026-11-01',
        period_end_exclusive: '2026-12-01',
        due_date: '2026-11-05',
        calculated_amount_paise: 850000,
      }),
      makePeriodRow({
        id: PER_3,
        period_start: '2026-12-01',
        period_end_exclusive: '2027-01-01',
        due_date: '2026-12-05',
        calculated_amount_paise: 850000,
        status: 'superseded',
      }),
    ],
    payments: initialData.payments ?? [makePaymentRow()],
    allocations: initialData.allocations ?? [],
  };

  const calls = {
    replacePayloads: [] as Parameters<
      PaymentDbClientLike['recordReplacementPayment']
    >[0][],
    supersedesLookups: [] as string[],
    reversePayPayloads: [] as Parameters<
      PaymentDbClientLike['reverseRentPayment']
    >[0][],
  };

  let nextPaySeq = 20;
  let nextAllocSeq = 30;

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
      calls.supersedesLookups.push(supersedesPaymentId);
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
      return { data: PAY_B, error: null };
    },
    async allocatePaymentToPeriod() {
      return { data: ALLOC_2, error: null };
    },
    async reversePaymentAllocation(payload) {
      const target = store.allocations.find((a) => a.id === payload.allocationId);
      if (target) {
        target.status = 'reversed';
        target.reversal_reason = payload.reversalReason;
        target.reversed_at = '2026-10-08T10:00:00Z';
      }
      return { error: null };
    },
    async reverseRentPayment(payload) {
      calls.reversePayPayloads.push(payload);
      const target = store.payments.find((p) => p.id === payload.paymentId);
      if (target) {
        target.status = 'reversed';
        target.reversal_reason = payload.reversalReason;
        target.reversed_at = '2026-10-08T10:00:00Z';
      }
      return { error: null };
    },
    async recordReplacementPayment(payload) {
      calls.replacePayloads.push(payload);
      const parent = store.payments.find(
        (p) => p.id === payload.supersedesPaymentId
      );
      if (!parent) {
        return {
          data: null,
          error: { code: '23503', message: 'Parent payment missing' },
        };
      }
      if (parent.status !== 'reversed') {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Parent payment must be reversed before replacement.',
          },
        };
      }
      const existingDup = store.payments.find(
        (p) => p.supersedes_payment_id === payload.supersedesPaymentId
      );
      if (existingDup) {
        return {
          data: null,
          error: {
            code: '23505',
            message:
              'duplicate key value violates unique constraint "payments_supersedes_uidx"',
          },
        };
      }

      nextPaySeq += 1;
      const newId = `88888888-8888-4888-8888-8888888888${String(nextPaySeq).padStart(2, '0')}`;
      store.payments.push(
        makePaymentRow({
          id: newId,
          property_id: parent.property_id,
          stay_id: parent.stay_id,
          tenant_id: parent.tenant_id,
          payment_date: payload.paymentDate,
          amount_paise: payload.amountPaise,
          payment_method_code: payload.paymentMethodCode,
          reference: payload.reference,
          notes: payload.notes,
          status: 'posted',
          supersedes_payment_id: payload.supersedesPaymentId,
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_at: '2026-10-07T10:00:00Z',
          updated_at: '2026-10-07T10:00:00Z',
        })
      );

      if (payload.allocations) {
        for (const item of payload.allocations) {
          nextAllocSeq += 1;
          store.allocations.push(
            makeAllocationRow({
              id: `99999999-9999-4999-8999-9999999999${String(nextAllocSeq).padStart(2, '0')}`,
              payment_id: newId,
              billing_period_id: item.billing_period_id,
              stay_id: parent.stay_id,
              tenant_id: parent.tenant_id,
              property_id: parent.property_id,
              amount_paise: item.amount_paise,
              status: 'active',
              reversed_at: null,
              reversed_by: null,
              reversal_reason: null,
            })
          );
        }
      }

      return { data: newId, error: null };
    },
  };

  return {
    client: { ...base, ...overrides },
    calls,
    store,
  };
}

describe('Stage 11C-D-C: Payment Replacement UI, Recovery & Lineage', () => {
  it('1. Replaces a reversed payment without allocations (unallocated advance)', async () => {
    const mockStore = createPersistentMockDriver();
    const { client, calls } = createReplacementFakeDb();
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const res = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-07',
      amountRupeesInput: '9000',
      paymentMethodCode: 'cash',
      notes: '  Paid cash advance  ',
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.supersededPaymentId, PAY_A);
      assert.ok(res.data.detail);
      assert.equal(res.data.detail?.payment.amountPaise, 900000);
      assert.equal(res.data.detail?.payment.supersedesPaymentId, PAY_A);
      assert.equal(
        res.data.detail?.allocationSummary.unallocatedPaise,
        900000
      );
      assert.equal(res.data.detail?.lineageChain.length, 2);
      assert.equal(res.data.detail?.lineageChain[0]?.payment.id, PAY_A);
      assert.equal(
        res.data.detail?.lineageChain[1]?.payment.id,
        res.data.paymentId
      );
    }

    assert.equal(calls.replacePayloads.length, 1);
    assert.equal(calls.replacePayloads[0]?.allocations, null);
    assert.equal(calls.replacePayloads[0]?.notes, 'Paid cash advance');

    const storedAfter = await readPendingReplacementPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfter.status, 'empty');
    controller.dispose();
  });

  it('2. Replaces a reversed payment with altered amount, date, method, reference, notes, and period allocations', async () => {
    const mockStore = createPersistentMockDriver();
    const { client, calls } = createReplacementFakeDb();
    let changedCount = 0;

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
      onPaymentsChanged: async () => {
        changedCount += 1;
      },
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    await controller.loadPropertyLedger();
    await controller.loadStayPayments(TENANT_1, STAY_1);
    await controller.loadPaymentDetail(PAY_A);

    const res = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '17000',
      paymentMethodCode: 'bank_transfer',
      reference: 'NEFT-998877',
      notes: 'Corrected split across 2 months',
      allocations: [
        { billingPeriodId: PER_1, amountPaise: 850000 },
        { billingPeriodId: PER_2, amountPaise: 500000 },
      ],
    });

    assert.equal(res.ok, true);
    assert.equal(calls.replacePayloads.length, 1);
    assert.deepEqual(calls.replacePayloads[0]?.allocations, [
      { billing_period_id: PER_1, amount_paise: 850000 },
      { billing_period_id: PER_2, amount_paise: 500000 },
    ]);

    const snap = controller.getSnapshot();
    assert.equal(snap.ledger.items.length, 2);
    assert.equal(
      snap.stayPayments.financialSummary?.calculatedRentOutstandingPaise,
      350000
    );
    assert.equal(
      snap.stayPayments.financialSummary?.unallocatedAdvancePaise,
      350000
    );
    assert.equal(snap.detail.bundle?.supersedingPayment?.id, res.ok ? res.data.paymentId : '');
    assert.equal(changedCount, 1);

    controller.dispose();
  });

  it('3. Multi-hop replacement chain (A -> B reversed -> C) computes complete ordered lineage from A, B, and C', async () => {
    const payA = makePaymentRow({
      id: PAY_A,
      payment_date: '2026-10-01',
      amount_paise: 850000,
      status: 'reversed',
      supersedes_payment_id: null,
    });
    const payB = makePaymentRow({
      id: PAY_B,
      payment_date: '2026-10-05',
      amount_paise: 900000,
      status: 'reversed',
      supersedes_payment_id: PAY_A,
      reversal_reason: 'Method needed correction',
    });
    const { client } = createReplacementFakeDb({}, { payments: [payA, payB] });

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
    await flushHydration();

    const repC = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_B,
      paymentDate: '2026-10-09',
      amountRupeesInput: '9500',
      paymentMethodCode: 'bank_transfer',
      reference: 'NEFT-HOP-3',
    });
    assert.equal(repC.ok, true);
    const idC = repC.ok ? repC.data.paymentId : '';

    // Inspecting from A -> middle B -> latest C
    const detailA = await controller.loadPaymentDetail(PAY_A);
    assert.equal(detailA.ok, true);
    if (detailA.ok && detailA.data) {
      assert.equal(detailA.data.lineageStatus, 'complete');
      assert.deepEqual(
        detailA.data.lineageChain.map((n) => [
          n.payment.id,
          n.stepIndex,
          n.relationshipToCurrent,
        ]),
        [
          [PAY_A, 0, 'current'],
          [PAY_B, 1, 'descendant'],
          [idC, 2, 'descendant'],
        ]
      );
    }

    // Inspecting from middle B
    const detailB = await controller.loadPaymentDetail(PAY_B);
    assert.equal(detailB.ok, true);
    if (detailB.ok && detailB.data) {
      assert.equal(detailB.data.supersededPayment?.id, PAY_A);
      assert.equal(detailB.data.supersedingPayment?.id, idC);
      assert.deepEqual(
        detailB.data.lineageChain.map((n) => [
          n.payment.id,
          n.relationshipToCurrent,
        ]),
        [
          [PAY_A, 'ancestor'],
          [PAY_B, 'current'],
          [idC, 'descendant'],
        ]
      );
    }

    // Inspecting from latest C
    const detailC = await controller.loadPaymentDetail(idC);
    assert.equal(detailC.ok, true);
    if (detailC.ok && detailC.data) {
      assert.deepEqual(
        detailC.data.lineageChain.map((n) => [
          n.payment.id,
          n.relationshipToCurrent,
        ]),
        [
          [PAY_A, 'ancestor'],
          [PAY_B, 'ancestor'],
          [idC, 'current'],
        ]
      );
    }

    controller.dispose();
  });

  it('4. Rejects ineligible parents (posted, active allocations, already superseded, or invalid fields) before RPC', async () => {
    // 4a. Posted parent rejected
    {
      const { client, calls } = createReplacementFakeDb(
        {},
        { payments: [makePaymentRow({ id: PAY_A, status: 'posted' })] }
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
      await flushHydration();

      const res = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(res.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      controller.dispose();
    }

    // 4b. Parent with active allocations rejected
    {
      const { client, calls } = createReplacementFakeDb(
        {},
        {
          payments: [makePaymentRow({ id: PAY_A, status: 'reversed' })],
          allocations: [
            makeAllocationRow({ id: ALLOC_1, payment_id: PAY_A, status: 'active' }),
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
      await flushHydration();

      const res = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(res.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      controller.dispose();
    }

    // 4c. Already superseded parent rejected
    {
      const { client, calls } = createReplacementFakeDb(
        {},
        {
          payments: [
            makePaymentRow({ id: PAY_A, status: 'reversed' }),
            makePaymentRow({
              id: PAY_B,
              status: 'posted',
              supersedes_payment_id: PAY_A,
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
      await flushHydration();

      const res = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(res.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      controller.dispose();
    }

    // 4d. Inactive method / superseded period / over-allocation / future date rejected
    {
      const { client, calls } = createReplacementFakeDb();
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
      await flushHydration();

      const futureRes = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-12-07',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(futureRes.ok, false);

      const inactiveRes = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'legacy_cheque',
        reference: 'CHQ-1',
      });
      assert.equal(inactiveRes.ok, false);

      const supersededPeriodRes = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
        allocations: [{ billingPeriodId: PER_3, amountPaise: 500000 }],
      });
      assert.equal(supersededPeriodRes.ok, false);

      const overAllocRes = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '5000',
        paymentMethodCode: 'cash',
        allocations: [{ billingPeriodId: PER_1, amountPaise: 600000 }],
      });
      assert.equal(overAllocRes.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      controller.dispose();
    }
  });

  it('5. Mid-RPC app termination persists in_flight lock -> cold-start hydrates as unresolvedAmbiguousReplacement and blocks other edits/parents', async () => {
    const mockStore = createPersistentMockDriver();
    const { client: client1 } = createReplacementFakeDb({
      async recordReplacementPayment() {
        // Simulate process killed / promise abandoned right after pre-RPC write
        return new Promise(() => undefined);
      },
    });

    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    void controller1.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '9500',
      paymentMethodCode: 'upi',
      reference: 'UTR-MIDKILL',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
    });
    await new Promise((resolve) => setTimeout(resolve, 25));

    const persistedBeforeRestart = await readPendingReplacementPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(persistedBeforeRestart.status, 'ok');
    if (persistedBeforeRestart.status === 'ok') {
      assert.equal(persistedBeforeRestart.record.phase, 'in_flight');
      assert.equal(persistedBeforeRestart.record.supersedesPaymentId, PAY_A);
    }
    controller1.dispose();

    // Cold start on new controller with second reversed parent PAY_D
    const payD = makePaymentRow({
      id: PAY_D,
      amount_paise: 700000,
      status: 'reversed',
    });
    const { client: client2, calls: calls2 } = createReplacementFakeDb(
      {},
      { payments: [makePaymentRow({ id: PAY_A }), payD] }
    );
    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const unresolved =
      controller2.getSnapshot().mutation.unresolvedAmbiguousReplacement;
    assert.ok(unresolved);
    assert.equal(unresolved.supersedesPaymentId, PAY_A);
    assert.equal(unresolved.amountPaise, 950000);
    assert.equal(unresolved.reference, 'UTR-MIDKILL');

    // Different parent blocked
    const diffParent = await controller2.recordReplacementPayment({
      supersedesPaymentId: PAY_D,
      paymentDate: '2026-10-08',
      amountRupeesInput: '7000',
      paymentMethodCode: 'cash',
    });
    assert.equal(diffParent.ok, false);
    assert.equal(diffParent.category, 'idempotency_conflict');

    // Edited amount on same parent blocked
    const editedSameParent = await controller2.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '9600',
      paymentMethodCode: 'upi',
      reference: 'UTR-MIDKILL',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
    });
    assert.equal(editedSameParent.ok, false);
    assert.equal(editedSameParent.category, 'idempotency_conflict');
    assert.equal(calls2.replacePayloads.length, 0);

    controller2.dispose();
  });

  it('6. Network drop (504) keeps ambiguous lock persisted even when lookup returns not_found, and verifyPendingReplacementPayment does NOT call RPC', async () => {
    const mockStore = createPersistentMockDriver();
    const { client, calls } = createReplacementFakeDb({
      async recordReplacementPayment() {
        throw { status: 504, message: 'Gateway timeout' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const attempt = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-TIMEOUT-1',
    });
    assert.equal(attempt.ok, false);
    assert.equal(attempt.outcome, 'ambiguous');
    assert.equal(calls.replacePayloads.length, 0);
    assert.ok(controller.getSnapshot().mutation.unresolvedAmbiguousReplacement);

    // clearPendingAmbiguousReplacement must be a strict no-op when unresolved!
    controller.clearPendingAmbiguousReplacement();
    assert.ok(controller.getSnapshot().mutation.unresolvedAmbiguousReplacement);

    // Verify status when still not found -> keeps lock, NEVER invokes RPC
    const verifyNotFound = await controller.verifyPendingReplacementPayment();
    assert.equal(verifyNotFound.ok, false);
    assert.equal(verifyNotFound.outcome, 'ambiguous');
    assert.equal(calls.replacePayloads.length, 0);
    assert.ok(calls.supersedesLookups.length >= 2);
    assert.ok(controller.getSnapshot().mutation.unresolvedAmbiguousReplacement);

    const persisted = await readPendingReplacementPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(persisted.status, 'ok');
    if (persisted.status === 'ok') {
      assert.equal(persisted.record.phase, 'ambiguous');
    }

    controller.dispose();
  });

  it('7. verifyPendingReplacementPayment confirms late server commit, matches payload + allocations, clears lock, and unlocks future actions', async () => {
    const mockStore = createPersistentMockDriver();
    const { client: client1 } = createReplacementFakeDb({
      async recordReplacementPayment() {
        throw { status: 504, message: 'Timed out after DB commit' };
      },
    });

    const controller1 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client1 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });
    controller1.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const timeoutRes = await controller1.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-LATE-COMMIT',
      notes: 'Late commit replacement',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
    });
    assert.equal(timeoutRes.ok, false);
    assert.equal(timeoutRes.outcome, 'ambiguous');
    controller1.dispose();

    // Simulate server actually committed PAY_B
    const committedB = makePaymentRow({
      id: PAY_B,
      payment_date: '2026-10-08',
      amount_paise: 850000,
      payment_method_code: 'upi',
      reference: 'UTR-LATE-COMMIT',
      notes: 'Late commit replacement',
      status: 'posted',
      supersedes_payment_id: PAY_A,
    });
    const allocB = makeAllocationRow({
      id: ALLOC_2,
      payment_id: PAY_B,
      billing_period_id: PER_1,
      amount_paise: 500000,
      status: 'active',
    });
    const { client: client2, calls: calls2 } = createReplacementFakeDb(
      {},
      {
        payments: [makePaymentRow({ id: PAY_A }), committedB],
        allocations: [makeAllocationRow({ id: ALLOC_1 }), allocB],
      }
    );

    const controller2 = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: client2 }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });
    controller2.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const verified = await controller2.verifyPendingReplacementPayment();
    assert.equal(verified.ok, true);
    if (verified.ok) {
      assert.equal(verified.reconciled, true);
      assert.equal(verified.data.paymentId, PAY_B);
      assert.equal(verified.data.supersededPaymentId, PAY_A);
      assert.equal(verified.data.detail?.payment.id, PAY_B);
    }
    assert.equal(calls2.replacePayloads.length, 0);
    assert.equal(
      controller2.getSnapshot().mutation.unresolvedAmbiguousReplacement,
      null
    );
    assert.equal(controller2.getSnapshot().mutation.lastOutcome, 'reconciled');

    const storedAfter = await readPendingReplacementPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfter.status, 'empty');
    controller2.dispose();
  });

  it('8. Retry with exact original details reconciles if committed or invokes RPC cleanly if not yet committed', async () => {
    // 8a. Pre-RPC reconciliation matches committed payment without re-calling RPC
    {
      const mockStore = createPersistentMockDriver();
      const { client: client1 } = createReplacementFakeDb({
        async recordReplacementPayment() {
          throw { status: 504, message: 'Timeout' };
        },
      });
      const c1 = createPaymentController({
        resolveClient: () => ({ ok: true as const, client: client1 }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
      });
      c1.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();
      await c1.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      c1.dispose();

      const committedB = makePaymentRow({
        id: PAY_B,
        payment_date: '2026-10-08',
        amount_paise: 850000,
        payment_method_code: 'cash',
        reference: null,
        notes: null,
        status: 'posted',
        supersedes_payment_id: PAY_A,
      });
      const { client: client2, calls: calls2 } = createReplacementFakeDb(
        {},
        { payments: [makePaymentRow({ id: PAY_A }), committedB] }
      );
      const c2 = createPaymentController({
        resolveClient: () => ({ ok: true as const, client: client2 }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
      });
      c2.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      const retryRes = await c2.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(retryRes.ok, true);
      if (retryRes.ok) {
        assert.equal(retryRes.reconciled, true);
        assert.equal(retryRes.data.paymentId, PAY_B);
      }
      assert.equal(calls2.replacePayloads.length, 0);
      c2.dispose();
    }

    // 8b. Server had NOT committed -> exact-detail retry calls RPC cleanly and clears lock
    {
      const mockStore = createPersistentMockDriver();
      let failOnce = true;
      const { client, calls } = createReplacementFakeDb({
        async recordReplacementPayment(payload) {
          if (failOnce) {
            failOnce = false;
            throw { status: 504, message: 'Timeout' };
          }
          return (
            await createReplacementFakeDb().client.recordReplacementPayment(
              payload
            )
          );
        },
      });
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      const first = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(first.ok, false);
      assert.equal(first.outcome, 'ambiguous');

      const second = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(second.ok, true);
      assert.equal(
        controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
        null
      );
      void calls;
      controller.dispose();
    }
  });

  it('9. Unique constraint (23505) conflict when another replacement already exists populates replacementConflict with existingPayment and clears lock', async () => {
    const mockStore = createPersistentMockDriver();
    const existingOther = makePaymentRow({
      id: PAY_C,
      payment_date: '2026-10-09',
      amount_paise: 1200000,
      payment_method_code: 'bank_transfer',
      reference: 'NEFT-OTHER',
      notes: 'Recorded on another device',
      status: 'posted',
      supersedes_payment_id: PAY_A,
    });

    let lookupCount = 0;
    const { client } = createReplacementFakeDb(
      {
        async recordReplacementPayment() {
          return {
            data: null,
            error: {
              code: '23505',
              message:
                'duplicate key value violates unique constraint "payments_supersedes_uidx"',
            },
          };
        },
        async getPaymentBySupersedesPaymentId(propertyId, supId) {
          lookupCount += 1;
          // Pre-check sees null (race), post-23505 reconciliation sees the conflicting commit
          if (lookupCount > 1 && propertyId === PROP_1 && supId === PAY_A) {
            return { data: existingOther, error: null };
          }
          return { data: null, error: null };
        },
      },
      { payments: [makePaymentRow({ id: PAY_A })] }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const conflictRes = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });

    assert.equal(conflictRes.ok, false);
    assert.equal(conflictRes.category, 'already_superseded');

    const conflict = controller.getSnapshot().mutation.replacementConflict;
    assert.ok(conflict);
    assert.equal(conflict.existingPaymentId, PAY_C);
    assert.equal(conflict.existingPayment?.amountPaise, 1200000);
    assert.equal(conflict.existingPayment?.reference, 'NEFT-OTHER');
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
      null
    );

    const storedAfter = await readPendingReplacementPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfter.status, 'empty');

    controller.dismissReplacementConflict();
    assert.equal(controller.getSnapshot().mutation.replacementConflict, null);
    controller.dispose();
  });

  it('10. Pre-commit terminal RPC rejection clears pending replacement lock cleanly', async () => {
    const mockStore = createPersistentMockDriver();
    const { client } = createReplacementFakeDb({
      async recordReplacementPayment() {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Selected payment method is inactive',
          },
        };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const res = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    assert.equal(res.ok, false);
    assert.equal(res.outcome, 'failed');
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
      null
    );

    const stored = await readPendingReplacementPayment(
      mockStore.createAdapter(),
      USER_OWNER,
      PROP_1
    );
    assert.equal(stored.status, 'empty');
    controller.dispose();
  });

  it('11. Storage read, corrupt-JSON/signature-mismatch, write, and delete failures fail closed until retryPendingReplacementStorage succeeds', async () => {
    // 11a. Read failure fails closed
    {
      const mockStore = createPersistentMockDriver({ failReads: true });
      const { client, calls } = createReplacementFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.replacementPersistenceError);
      const blocked = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.replacePayloads.length, 0);

      mockStore.config.failReads = false;
      const retry = await controller.retryPendingReplacementStorage();
      assert.equal(retry.ok, true);
      assert.equal(
        controller.getSnapshot().mutation.replacementPersistenceError,
        null
      );
      controller.dispose();
    }

    // 11b. Corrupt payload / signature mismatch fails closed
    {
      const mockStore = createPersistentMockDriver();
      const adapter = mockStore.createAdapter();
      const key = buildPendingReplacementPaymentStorageKey(USER_OWNER, PROP_1);
      assert.ok(key);
      await adapter.setItem(
        key,
        JSON.stringify({
          version: 1,
          userId: USER_OWNER,
          propertyId: PROP_1,
          supersedesPaymentId: PAY_A,
          tenantId: TENANT_1,
          stayId: STAY_1,
          phase: 'ambiguous',
          signature: 'tampered_signature',
          paymentDate: '2026-10-08',
          amountPaise: 850000,
          paymentMethodCode: 'cash',
          reference: null,
          notes: null,
          allocations: null,
          createdAt: '2026-10-08T10:00:00Z',
          updatedAt: '2026-10-08T10:00:00Z',
          ambiguousAt: '2026-10-08T10:00:00Z',
        })
      );

      const { client, calls } = createReplacementFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: adapter,
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.replacementPersistenceError);
      const blocked = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      controller.dispose();
    }

    // 11c. Write error before RPC blocks RPC
    {
      const mockStore = createPersistentMockDriver();
      const { client, calls } = createReplacementFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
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
      const blocked = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(blocked.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      assert.ok(controller.getSnapshot().mutation.replacementPersistenceError);
      controller.dispose();
    }

    // 11d. Delete failure after confirmation still confirms replacement, blocks next replacement until cleanup succeeds
    {
      const mockStore = createPersistentMockDriver();
      const payD = makePaymentRow({ id: PAY_D, status: 'reversed' });
      const { client, calls } = createReplacementFakeDb(
        {},
        { payments: [makePaymentRow({ id: PAY_A }), payD] }
      );
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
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
      const okRes = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(okRes.ok, true);
      assert.ok(controller.getSnapshot().mutation.replacementPersistenceError);

      const nextBlocked = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_D,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(nextBlocked.ok, false);
      assert.equal(calls.replacePayloads.length, 1);

      mockStore.config.failDeletes = false;
      const cleaned = await controller.retryPendingReplacementStorage();
      assert.equal(cleaned.ok, true);
      assert.equal(
        controller.getSnapshot().mutation.replacementPersistenceError,
        null
      );
      controller.dispose();
    }
  });

  it('12. Access control, archived property, single-flight concurrency, and (userId, propertyId) context isolation', async () => {
    const mockStore = createPersistentMockDriver();
    const { client, calls } = createReplacementFakeDb(
      {
        async recordReplacementPayment(payload) {
          calls.replacePayloads.push(payload);
          if (payload.supersedesPaymentId === PAY_A) {
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          return { data: PAY_B, error: null };
        },
      },
      {
        stays: [
          makeStayRow({ id: STAY_1, property_id: PROP_1, tenant_id: TENANT_1 }),
          makeStayRow({
            id: STAY_PROP2,
            property_id: PROP_2,
            tenant_id: TENANT_PROP2,
          }),
        ],
        payments: [
          makePaymentRow({ id: PAY_A, property_id: PROP_1 }),
          makePaymentRow({
            id: PAY_PROP2,
            property_id: PROP_2,
            stay_id: STAY_PROP2,
            tenant_id: TENANT_PROP2,
          }),
        ],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: mockStore.createAdapter(),
      getTodayIst: () => '2026-12-06',
    });

    // Warden denied
    controller.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    const wardenRes = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    assert.equal(wardenRes.ok, false);
    assert.equal(wardenRes.category, 'permission');

    // Archived property denied
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });
    await flushHydration();
    const archivedRes = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    assert.equal(archivedRes.ok, false);
    assert.equal(archivedRes.category, 'permission');

    // Active owner: concurrent replacement on same parent rejected in-flight
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const p1 = controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    const p2 = controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, false);
    if (!r2.ok) {
      assert.equal(r2.outcome, 'rejected_in_flight');
    }

    // Property isolation: lock in PROP_1 must NOT leak into PROP_2 or USER_OWNER_2
    const signature = createCanonicalReplacementPayloadSignature({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountPaise: 850000,
      paymentMethodCode: 'cash',
      reference: null,
      notes: null,
      allocations: null,
    });
    const lockKey = buildPendingReplacementPaymentStorageKey(USER_OWNER, PROP_1);
    assert.ok(lockKey);
    await mockStore.createAdapter().setItem(
      lockKey,
      JSON.stringify({
        version: 1,
        userId: USER_OWNER,
        propertyId: PROP_1,
        supersedesPaymentId: PAY_A,
        tenantId: TENANT_1,
        stayId: STAY_1,
        phase: 'ambiguous',
        signature,
        paymentDate: '2026-10-08',
        amountPaise: 850000,
        paymentMethodCode: 'cash',
        reference: null,
        notes: null,
        allocations: null,
        createdAt: '2026-10-08T10:00:00Z',
        updatedAt: '2026-10-08T10:00:00Z',
        ambiguousAt: '2026-10-08T10:00:00Z',
      })
    );

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
      null
    );

    const prop2Res = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_PROP2,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    assert.equal(prop2Res.ok, true);

    controller.syncAccess({
      userId: USER_OWNER_2,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
      null
    );

    controller.dispose();
  });

  it('13. Lineage resolver handles cycles safely and degrades gracefully to partial on hop read error', async () => {
    // 13a. Cycle guard (A <-> B) terminates cleanly without duplicate nodes
    {
      const cyclicA = makePaymentRow({
        id: PAY_A,
        status: 'reversed',
        supersedes_payment_id: PAY_B,
      });
      const cyclicB = makePaymentRow({
        id: PAY_B,
        status: 'posted',
        supersedes_payment_id: PAY_A,
      });
      const { client } = createReplacementFakeDb(
        {},
        { payments: [cyclicA, cyclicB] }
      );
      const lineage = await resolvePaymentLineageChain({
        client,
        propertyId: PROP_1,
        currentPayment: mapPaymentRecord(cyclicB),
        immediateSuperseded: mapPaymentRecord(cyclicA),
        immediateSuperseding: null,
      });
      assert.equal(lineage.lineageChain.length, 2);
      assert.equal(lineage.lineageStatus, 'partial');
    }

    // 13b. Partial hop read failure still returns payment detail bundle cleanly
    {
      const payA = makePaymentRow({ id: PAY_A, status: 'reversed' });
      const payB = makePaymentRow({
        id: PAY_B,
        status: 'reversed',
        supersedes_payment_id: PAY_A,
      });
      const { client } = createReplacementFakeDb(
        {
          async listPaymentsForStay() {
            // Force lineage resolver to walk descendant hops via getPaymentBySupersedesPaymentId
            return { data: [], error: null };
          },
          async getPaymentBySupersedesPaymentId(propertyId, supId) {
            if (propertyId === PROP_1 && supId === PAY_B) {
              return {
                data: null,
                error: { status: 503, message: 'Descendant lookup failed' },
              };
            }
            return {
              data:
                [payA, payB].find(
                  (p) =>
                    p.property_id === propertyId &&
                    p.supersedes_payment_id === supId
                ) ?? null,
              error: null,
            };
          },
        },
        { payments: [payA, payB] }
      );

      const bundle = await fetchPaymentDetailBundle(client, PROP_1, PAY_A, {
        canViewAuditLogs: true,
        methodsByCode: defaultMethodsMap(),
      });
      assert.ok(bundle);
      assert.equal(bundle.payment.id, PAY_A);
      assert.equal(bundle.supersedingPayment?.id, PAY_B);
      assert.equal(bundle.lineageStatus, 'partial');
      assert.ok(bundle.lineageError);
      assert.equal(bundle.lineageChain.length, 2);
    }
  });

  it('14. Static safety & boundary checks across replacement files', () => {
    const filesToAudit = [
      'src/features/payments/pending-replacement-storage.ts',
      'src/features/payments/payment-controller.ts',
      'src/features/payments/payment-context-core.tsx',
      'src/features/payments/repository.ts',
      'src/features/payments/validation.ts',
      'src/app/(app)/payments/replace/[paymentId].tsx',
      'src/app/(app)/payments/[paymentId].tsx',
      'src/app/(app)/(tabs)/payments.tsx',
    ];

    for (const rel of filesToAudit) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(
        /\bconsole\.(log|info|warn|error|debug)\b/.test(code),
        false,
        `console.* must not exist in ${rel}`
      );
      assert.equal(
        /\bas\s+any\b|\bas\s+unknown\b|@ts-ignore|@ts-expect-error/.test(code),
        false,
        `Unsafe TypeScript cast/ignore must not exist in ${rel}`
      );
    }

    const uiFiles = [
      'src/app/(app)/payments/replace/[paymentId].tsx',
      'src/app/(app)/payments/[paymentId].tsx',
      'src/app/(app)/(tabs)/payments.tsx',
    ];
    for (const rel of uiFiles) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(
        /\bparseFloat\b/.test(code),
        false,
        `parseFloat must not exist in ${rel}`
      );
      assert.equal(
        /\*\s*100\b/.test(code),
        false,
        `* 100 money math must not exist in ${rel}`
      );
      assert.equal(
        /\bidempotencyRequestHash\b|\btransactionXid\b|\bcorrelationId\b/.test(
          code
        ),
        false,
        `Internal audit/hash identifiers must not be rendered in ${rel}`
      );
    }

    // [paymentId].tsx & (tabs)/payments.tsx must NEVER import/call recordReplacementPayment
    for (const rel of [
      'src/app/(app)/payments/[paymentId].tsx',
      'src/app/(app)/(tabs)/payments.tsx',
    ]) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(
        /\brecordReplacementPayment\b/.test(code),
        false,
        `${rel} must delegate replacement submission to replace/[paymentId].tsx`
      );
    }

    // Route registration in owner-only Stack.Protected block
    const layoutCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/_layout.tsx'),
      'utf8'
    );
    const ownerSectionMatch = /guard=\{guards\.canAccessOwnerRoutes\}[\s\S]*?<\/Stack\.Protected>/.exec(
      layoutCode
    );
    assert.ok(ownerSectionMatch, 'Owner Stack.Protected block must exist');
    assert.ok(
      ownerSectionMatch[0].includes('name="payments/replace/[paymentId]"'),
      'payments/replace/[paymentId] must be inside owner-only Stack.Protected'
    );

    // Replace UI must not expose internal signature or raw idempotency keys
    const replaceUiCode = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/replace/[paymentId].tsx'),
      'utf8'
    );
    assert.equal(
      /unresolvedPending\.signature|unresolvedPending\.idempotencyKey/.test(
        replaceUiCode
      ),
      false,
      'Replace UI must not render internal recovery signatures or idempotency keys'
    );
    assert.ok(
      replaceUiCode.includes('recordReplacementPayment'),
      'Replace UI must call recordReplacementPayment'
    );
  });

  it('15. Reconciliation read failures (payment or allocation lookup) preserve pending SecureStore lock, block new/edited submissions, never call RPC during verification, and recover once reads succeed', async () => {
    const mockStore = createPersistentMockDriver();
    const adapter = mockStore.createAdapter();

    // Step 1: Pre-check succeeds, then RPC fails with 504 timeout AND post-RPC reconciliation lookup fails -> remains ambiguous
    let failParentLookup = false;
    let failAllocLookup = false;
    let serverCommittedB: PaymentDbRow | null = null;
    let serverCommittedAlloc: PaymentAllocationDbRow | null = null;

    const { client, calls } = createReplacementFakeDb({
      async recordReplacementPayment(payload) {
        calls.replacePayloads.push(payload);
        failParentLookup = true;
        throw { status: 504, message: 'Network timeout after server commit' };
      },
      async getPaymentBySupersedesPaymentId(propertyId, supId) {
        calls.supersedesLookups.push(supId);
        if (failParentLookup) {
          return {
            data: null,
            error: { status: 503, message: 'Upstream lookup unavailable' },
          };
        }
        if (
          serverCommittedB &&
          serverCommittedB.property_id === propertyId &&
          serverCommittedB.supersedes_payment_id === supId
        ) {
          return { data: serverCommittedB, error: null };
        }
        return { data: null, error: null };
      },
      async listAllocationsForPaymentIds(propertyId, paymentIds) {
        if (
          failAllocLookup &&
          paymentIds.some((id) => id === serverCommittedB?.id)
        ) {
          throw new Error('Allocation read failed');
        }
        const allocs: PaymentAllocationDbRow[] = [];
        if (
          serverCommittedAlloc &&
          serverCommittedAlloc.property_id === propertyId &&
          paymentIds.includes(serverCommittedAlloc.payment_id)
        ) {
          allocs.push(serverCommittedAlloc);
        }
        return { data: allocs, error: null };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      pendingPaymentStorage: adapter,
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushHydration();

    const attempt = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-RECON-FAIL',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
    });
    assert.equal(attempt.ok, false);
    assert.equal(attempt.outcome, 'ambiguous');
    assert.equal(calls.replacePayloads.length, 1);

    // Server committed PAY_B + allocation during the timed-out request
    serverCommittedB = makePaymentRow({
      id: PAY_B,
      payment_date: '2026-10-08',
      amount_paise: 850000,
      payment_method_code: 'upi',
      reference: 'UTR-RECON-FAIL',
      notes: null,
      status: 'posted',
      supersedes_payment_id: PAY_A,
    });
    serverCommittedAlloc = makeAllocationRow({
      id: ALLOC_2,
      payment_id: PAY_B,
      billing_period_id: PER_1,
      amount_paise: 500000,
      status: 'active',
    });

    // Step 2: verifyPendingReplacementPayment fails due to getPaymentBySupersedesPaymentId error -> preserves lock, no RPC
    const verifyFailPayment = await controller.verifyPendingReplacementPayment();
    assert.equal(verifyFailPayment.ok, false);
    assert.equal(verifyFailPayment.outcome, 'ambiguous');
    assert.equal(calls.replacePayloads.length, 1);
    assert.ok(controller.getSnapshot().mutation.unresolvedAmbiguousReplacement);

    const storedAfterPayFail = await readPendingReplacementPayment(
      adapter,
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfterPayFail.status, 'ok');
    if (storedAfterPayFail.status === 'ok') {
      assert.equal(storedAfterPayFail.record.phase, 'ambiguous');
    }

    // Step 3: getPaymentBySupersedesPaymentId recovers, but allocation reconciliation read fails -> preserves lock, no RPC
    failParentLookup = false;
    failAllocLookup = true;

    const verifyFailAlloc = await controller.verifyPendingReplacementPayment();
    assert.equal(verifyFailAlloc.ok, false);
    assert.equal(verifyFailAlloc.outcome, 'ambiguous');
    assert.equal(calls.replacePayloads.length, 1);
    assert.ok(controller.getSnapshot().mutation.unresolvedAmbiguousReplacement);

    const storedAfterAllocFail = await readPendingReplacementPayment(
      adapter,
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfterAllocFail.status, 'ok');
    if (storedAfterAllocFail.status === 'ok') {
      assert.equal(storedAfterAllocFail.record.phase, 'ambiguous');
    }

    // Step 4: Controller continues to block different parent & edited payload while unresolved
    const blockedEdited = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_A,
      paymentDate: '2026-10-08',
      amountRupeesInput: '9500',
      paymentMethodCode: 'upi',
      reference: 'UTR-EDITED',
    });
    assert.equal(blockedEdited.ok, false);
    assert.equal(blockedEdited.category, 'idempotency_conflict');

    const blockedOtherParent = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_D,
      paymentDate: '2026-10-08',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    assert.equal(blockedOtherParent.ok, false);
    assert.equal(blockedOtherParent.category, 'idempotency_conflict');
    assert.equal(calls.replacePayloads.length, 1);

    // Step 5: Once allocation read succeeds, verifyPendingReplacementPayment recovers cleanly without calling RPC
    failAllocLookup = false;
    const recovered = await controller.verifyPendingReplacementPayment();
    assert.equal(recovered.ok, true);
    if (recovered.ok) {
      assert.equal(recovered.reconciled, true);
      assert.equal(recovered.data.paymentId, PAY_B);
    }
    assert.equal(calls.replacePayloads.length, 1);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
      null
    );

    const storedAfterRecovery = await readPendingReplacementPayment(
      adapter,
      USER_OWNER,
      PROP_1
    );
    assert.equal(storedAfterRecovery.status, 'empty');
    controller.dispose();
  });

  it('16. Pending replacement storage rejects malformed non-JSON and mismatched/forged userId or propertyId records without discarding or overwriting unresolved state', async () => {
    const key = buildPendingReplacementPaymentStorageKey(USER_OWNER, PROP_1);
    assert.ok(key);

    // 16a. Malformed non-JSON SecureStore content fails closed and is preserved in storage
    {
      const mockStore = createPersistentMockDriver();
      const adapter = mockStore.createAdapter();
      const rawMalformed = '{not-valid-json';
      await adapter.setItem(key, rawMalformed);

      const directParsed = parsePersistedPendingReplacementPayment(
        rawMalformed,
        USER_OWNER,
        PROP_1
      );
      assert.equal(directParsed.status, 'corrupt');

      const directRead = await readPendingReplacementPayment(
        adapter,
        USER_OWNER,
        PROP_1
      );
      assert.equal(directRead.status, 'corrupt');

      const { client, calls } = createReplacementFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: adapter,
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.replacementPersistenceError);
      assert.equal(
        controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
        null
      );

      const blockedSubmit = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(blockedSubmit.ok, false);

      const blockedVerify = await controller.verifyPendingReplacementPayment();
      assert.equal(blockedVerify.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      assert.equal(await adapter.getItem(key), rawMalformed);
      controller.dispose();
    }

    // 16b. Stored record with mismatched/forged userId fails closed and is preserved in storage
    {
      const mockStore = createPersistentMockDriver();
      const adapter = mockStore.createAdapter();
      const validSig = createCanonicalReplacementPayloadSignature({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountPaise: 850000,
        paymentMethodCode: 'cash',
        reference: null,
        notes: null,
        allocations: null,
      });
      const forgedUserPayload = JSON.stringify({
        version: 1,
        userId: USER_OWNER_2,
        propertyId: PROP_1,
        supersedesPaymentId: PAY_A,
        tenantId: TENANT_1,
        stayId: STAY_1,
        signature: validSig,
        paymentDate: '2026-10-08',
        amountPaise: 850000,
        paymentMethodCode: 'cash',
        reference: null,
        notes: null,
        allocations: null,
        phase: 'ambiguous',
        isAmbiguousUnresolved: true,
        createdAt: '2026-10-08T10:00:00Z',
        updatedAt: '2026-10-08T10:00:00Z',
        ambiguousAt: '2026-10-08T10:00:00Z',
      });
      await adapter.setItem(key, forgedUserPayload);

      const directRead = await readPendingReplacementPayment(
        adapter,
        USER_OWNER,
        PROP_1
      );
      assert.equal(directRead.status, 'corrupt');

      const { client, calls } = createReplacementFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: adapter,
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.replacementPersistenceError);
      const blockedSubmit = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(blockedSubmit.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      assert.equal(await adapter.getItem(key), forgedUserPayload);
      controller.dispose();
    }

    // 16c. Stored record with mismatched/forged propertyId fails closed and is preserved in storage
    {
      const mockStore = createPersistentMockDriver();
      const adapter = mockStore.createAdapter();
      const validSig = createCanonicalReplacementPayloadSignature({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountPaise: 850000,
        paymentMethodCode: 'cash',
        reference: null,
        notes: null,
        allocations: null,
      });
      const forgedPropertyPayload = JSON.stringify({
        version: 1,
        userId: USER_OWNER,
        propertyId: PROP_2,
        supersedesPaymentId: PAY_A,
        tenantId: TENANT_1,
        stayId: STAY_1,
        signature: validSig,
        paymentDate: '2026-10-08',
        amountPaise: 850000,
        paymentMethodCode: 'cash',
        reference: null,
        notes: null,
        allocations: null,
        phase: 'ambiguous',
        isAmbiguousUnresolved: true,
        createdAt: '2026-10-08T10:00:00Z',
        updatedAt: '2026-10-08T10:00:00Z',
        ambiguousAt: '2026-10-08T10:00:00Z',
      });
      await adapter.setItem(key, forgedPropertyPayload);

      const directRead = await readPendingReplacementPayment(
        adapter,
        USER_OWNER,
        PROP_1
      );
      assert.equal(directRead.status, 'corrupt');

      const { client, calls } = createReplacementFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: adapter,
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.replacementPersistenceError);
      const blockedSubmit = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(blockedSubmit.ok, false);
      assert.equal(calls.replacePayloads.length, 0);
      assert.equal(await adapter.getItem(key), forgedPropertyPayload);
      controller.dispose();
    }
  });

  it('17. Replacement preserves exact propertyId/stayId/tenantId/supersedesPaymentId/supersededPaymentId linkage, and verifyPendingReplacementPayment surfaces conflicting replacement without RPC', async () => {
    // 17a. Explicit linkage assertions on created replacement
    {
      const mockStore = createPersistentMockDriver();
      const { client } = createReplacementFakeDb();
      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: mockStore.createAdapter(),
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      const res = await controller.recordReplacementPayment({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
      });
      assert.equal(res.ok, true);
      if (res.ok) {
        assert.equal(res.data.supersededPaymentId, PAY_A);
        assert.equal(res.data.detail?.payment.propertyId, PROP_1);
        assert.equal(res.data.detail?.payment.stayId, STAY_1);
        assert.equal(res.data.detail?.payment.tenantId, TENANT_1);
        assert.equal(res.data.detail?.payment.supersedesPaymentId, PAY_A);
        assert.equal(res.data.detail?.supersededPayment?.id, PAY_A);
      }
      controller.dispose();
    }

    // 17b. Direct test: verifyPendingReplacementPayment detects conflicting committed replacement without invoking RPC
    {
      const mockStore = createPersistentMockDriver();
      const adapter = mockStore.createAdapter();
      const key = buildPendingReplacementPaymentStorageKey(USER_OWNER, PROP_1);
      assert.ok(key);

      const pendingSig = createCanonicalReplacementPayloadSignature({
        supersedesPaymentId: PAY_A,
        paymentDate: '2026-10-08',
        amountPaise: 850000,
        paymentMethodCode: 'cash',
        reference: null,
        notes: null,
        allocations: null,
      });
      await adapter.setItem(
        key,
        JSON.stringify({
          version: 1,
          userId: USER_OWNER,
          propertyId: PROP_1,
          supersedesPaymentId: PAY_A,
          tenantId: TENANT_1,
          stayId: STAY_1,
          signature: pendingSig,
          paymentDate: '2026-10-08',
          amountPaise: 850000,
          paymentMethodCode: 'cash',
          reference: null,
          notes: null,
          allocations: null,
          phase: 'in_flight',
          isAmbiguousUnresolved: false,
          createdAt: '2026-10-08T10:00:00Z',
          updatedAt: '2026-10-08T10:00:00Z',
          ambiguousAt: null,
        })
      );

      const conflictingReplacement = makePaymentRow({
        id: PAY_C,
        property_id: PROP_1,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        payment_date: '2026-10-09',
        amount_paise: 1200000,
        payment_method_code: 'bank_transfer',
        reference: 'NEFT-VERIFY-CONFLICT',
        notes: 'Committed from another session',
        status: 'posted',
        supersedes_payment_id: PAY_A,
      });

      const { client, calls } = createReplacementFakeDb(
        {},
        { payments: [makePaymentRow({ id: PAY_A }), conflictingReplacement] }
      );

      const controller = createPaymentController({
        resolveClient: () => ({ ok: true as const, client }),
        pendingPaymentStorage: adapter,
        getTodayIst: () => '2026-12-06',
      });
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await flushHydration();

      assert.ok(controller.getSnapshot().mutation.unresolvedAmbiguousReplacement);

      const verifyConflict = await controller.verifyPendingReplacementPayment();
      assert.equal(verifyConflict.ok, false);
      assert.equal(verifyConflict.category, 'already_superseded');
      assert.equal(verifyConflict.outcome, 'failed');
      assert.equal(calls.replacePayloads.length, 0);

      const conflict = controller.getSnapshot().mutation.replacementConflict;
      assert.ok(conflict);
      assert.equal(conflict.propertyId, PROP_1);
      assert.equal(conflict.stayId, STAY_1);
      assert.equal(conflict.supersedesPaymentId, PAY_A);
      assert.equal(conflict.existingPaymentId, PAY_C);
      assert.equal(conflict.existingPayment?.amountPaise, 1200000);
      assert.equal(
        conflict.existingPayment?.reference,
        'NEFT-VERIFY-CONFLICT'
      );
      assert.equal(
        controller.getSnapshot().mutation.unresolvedAmbiguousReplacement,
        null
      );

      const storedAfter = await readPendingReplacementPayment(
        adapter,
        USER_OWNER,
        PROP_1
      );
      assert.equal(storedAfter.status, 'empty');
      controller.dispose();
    }
  });

  it('18. fetchPaymentDetailBundle preserves payment detail and resolved descendants when initial parent lookup fails, while genuine payment/allocation errors remain fatal', async () => {
    const payA = makePaymentRow({
      id: PAY_A,
      payment_date: '2026-10-01',
      status: 'reversed',
      supersedes_payment_id: null,
    });
    const payB = makePaymentRow({
      id: PAY_B,
      payment_date: '2026-10-05',
      status: 'reversed',
      supersedes_payment_id: PAY_A,
      reversal_reason: 'Corrected ref',
    });
    const payC = makePaymentRow({
      id: PAY_C,
      payment_date: '2026-10-09',
      status: 'posted',
      supersedes_payment_id: PAY_B,
    });
    const allocB = makeAllocationRow({
      id: ALLOC_2,
      payment_id: PAY_B,
      billing_period_id: PER_1,
      amount_paise: 500000,
      status: 'active',
    });

    // 18a. Initial parent lookup returns PostgREST error -> preserves PAY_B detail + PAY_C descendant
    {
      const { client } = createReplacementFakeDb(
        {
          async getPaymentById(propertyId, paymentId) {
            if (propertyId === PROP_1 && paymentId === PAY_A) {
              return {
                data: null,
                error: { status: 503, message: 'Parent DB read timeout' },
              };
            }
            return {
              data:
                [payA, payB, payC].find(
                  (p) => p.property_id === propertyId && p.id === paymentId
                ) ?? null,
              error: null,
            };
          },
        },
        { payments: [payA, payB, payC], allocations: [allocB] }
      );

      const bundle = await fetchPaymentDetailBundle(client, PROP_1, PAY_B, {
        canViewAuditLogs: true,
        methodsByCode: defaultMethodsMap(),
      });

      assert.ok(bundle);
      assert.equal(bundle.payment.id, PAY_B);
      assert.equal(bundle.allocations.length, 1);
      assert.equal(bundle.supersededPayment, null);
      assert.equal(bundle.supersedingPayment?.id, PAY_C);
      assert.equal(bundle.lineageStatus, 'partial');
      assert.ok(bundle.lineageError);
      assert.equal(bundle.lineageError.includes('503'), false);
      assert.equal(bundle.lineageError.includes('Parent DB read timeout'), false);
      assert.deepEqual(
        bundle.lineageChain.map((n) => [
          n.payment.id,
          n.stepIndex,
          n.relationshipToCurrent,
        ]),
        [
          [PAY_B, 0, 'current'],
          [PAY_C, 1, 'descendant'],
        ]
      );
    }

    // 18b. Initial parent lookup rejects -> still preserves PAY_B detail + PAY_C descendant
    {
      const { client } = createReplacementFakeDb(
        {
          async getPaymentById(propertyId, paymentId) {
            if (propertyId === PROP_1 && paymentId === PAY_A) {
              throw new Error('Socket hang up');
            }
            return {
              data:
                [payA, payB, payC].find(
                  (p) => p.property_id === propertyId && p.id === paymentId
                ) ?? null,
              error: null,
            };
          },
        },
        { payments: [payA, payB, payC], allocations: [allocB] }
      );

      const bundle = await fetchPaymentDetailBundle(client, PROP_1, PAY_B, {
        canViewAuditLogs: true,
        methodsByCode: defaultMethodsMap(),
      });
      assert.ok(bundle);
      assert.equal(bundle.payment.id, PAY_B);
      assert.equal(bundle.lineageStatus, 'partial');
      assert.deepEqual(
        bundle.lineageChain.map((n) => n.payment.id),
        [PAY_B, PAY_C]
      );
    }

    // 18c. Genuine allocation/target-payment errors remain fatal
    {
      const { client } = createReplacementFakeDb(
        {
          async listAllocationsForPaymentIds() {
            return {
              data: null,
              error: { status: 500, message: 'Allocation query failed' },
            };
          },
        },
        { payments: [payA, payB, payC], allocations: [allocB] }
      );

      await assert.rejects(() =>
        fetchPaymentDetailBundle(client, PROP_1, PAY_B, {
          canViewAuditLogs: true,
          methodsByCode: defaultMethodsMap(),
        })
      );
    }
  });

  it('19. fetchPaymentDetailBundle preserves payment detail and resolved ancestors when initial child lookup fails', async () => {
    const payA = makePaymentRow({
      id: PAY_A,
      payment_date: '2026-10-01',
      status: 'reversed',
      supersedes_payment_id: null,
    });
    const payB = makePaymentRow({
      id: PAY_B,
      payment_date: '2026-10-05',
      status: 'reversed',
      supersedes_payment_id: PAY_A,
      reversal_reason: 'Corrected ref',
    });
    const payC = makePaymentRow({
      id: PAY_C,
      payment_date: '2026-10-09',
      status: 'posted',
      supersedes_payment_id: PAY_B,
    });
    const allocB = makeAllocationRow({
      id: ALLOC_2,
      payment_id: PAY_B,
      billing_period_id: PER_1,
      amount_paise: 500000,
      status: 'active',
    });

    // 19a. Initial child lookup returns error -> preserves PAY_B detail + PAY_A ancestor
    {
      const { client } = createReplacementFakeDb(
        {
          async getPaymentBySupersedesPaymentId(propertyId, supId) {
            if (propertyId === PROP_1 && supId === PAY_B) {
              return {
                data: null,
                error: { status: 503, message: 'Child DB read failed' },
              };
            }
            return {
              data:
                [payA, payB, payC].find(
                  (p) =>
                    p.property_id === propertyId &&
                    p.supersedes_payment_id === supId
                ) ?? null,
              error: null,
            };
          },
        },
        { payments: [payA, payB, payC], allocations: [allocB] }
      );

      const bundle = await fetchPaymentDetailBundle(client, PROP_1, PAY_B, {
        canViewAuditLogs: true,
        methodsByCode: defaultMethodsMap(),
      });

      assert.ok(bundle);
      assert.equal(bundle.payment.id, PAY_B);
      assert.equal(bundle.allocations.length, 1);
      assert.equal(bundle.supersededPayment?.id, PAY_A);
      assert.equal(bundle.supersedingPayment, null);
      assert.equal(bundle.lineageStatus, 'partial');
      assert.ok(bundle.lineageError);
      assert.equal(bundle.lineageError.includes('503'), false);
      assert.equal(bundle.lineageError.includes('Child DB read failed'), false);
      assert.deepEqual(
        bundle.lineageChain.map((n) => [
          n.payment.id,
          n.stepIndex,
          n.relationshipToCurrent,
        ]),
        [
          [PAY_A, 0, 'ancestor'],
          [PAY_B, 1, 'current'],
        ]
      );
    }

    // 19b. Initial child lookup rejects -> still preserves PAY_B detail + PAY_A ancestor
    {
      const { client } = createReplacementFakeDb(
        {
          async getPaymentBySupersedesPaymentId(propertyId, supId) {
            if (propertyId === PROP_1 && supId === PAY_B) {
              throw new Error('Network reset');
            }
            return {
              data:
                [payA, payB, payC].find(
                  (p) =>
                    p.property_id === propertyId &&
                    p.supersedes_payment_id === supId
                ) ?? null,
              error: null,
            };
          },
        },
        { payments: [payA, payB, payC], allocations: [allocB] }
      );

      const bundle = await fetchPaymentDetailBundle(client, PROP_1, PAY_B, {
        canViewAuditLogs: true,
        methodsByCode: defaultMethodsMap(),
      });
      assert.ok(bundle);
      assert.equal(bundle.payment.id, PAY_B);
      assert.equal(bundle.supersededPayment?.id, PAY_A);
      assert.equal(bundle.supersedingPayment, null);
      assert.equal(bundle.lineageStatus, 'partial');
      assert.deepEqual(
        bundle.lineageChain.map((n) => n.payment.id),
        [PAY_A, PAY_B]
      );
    }
  });

  it('20. Lineage resolver enforces MAX_LINEAGE_HOPS = 25 limit backward and forward without infinite looping and marks lineage partial', async () => {
    assert.equal(MAX_LINEAGE_HOPS, 25);

    const chainRows: PaymentDbRow[] = [];
    for (let i = 0; i < 30; i += 1) {
      const id = `88888888-8888-4888-8888-${String(i + 1).padStart(12, '0')}`;
      const prevId =
        i > 0
          ? `88888888-8888-4888-8888-${String(i).padStart(12, '0')}`
          : null;
      chainRows.push(
        makePaymentRow({
          id,
          status: i < 29 ? 'reversed' : 'posted',
          supersedes_payment_id: prevId,
          payment_date: '2026-10-01',
        })
      );
    }

    // 20a. Backward traversal stops cleanly at 25 ancestors + current (26 total nodes)
    {
      let parentReads = 0;
      const { client } = createReplacementFakeDb(
        {
          async getPaymentById(propertyId, paymentId) {
            parentReads += 1;
            return {
              data:
                chainRows.find(
                  (r) => r.property_id === propertyId && r.id === paymentId
                ) ?? null,
              error: null,
            };
          },
        },
        { payments: chainRows }
      );

      const lineage = await resolvePaymentLineageChain({
        client,
        propertyId: PROP_1,
        currentPayment: mapPaymentRecord(chainRows[29]),
        immediateSuperseded: mapPaymentRecord(chainRows[28]),
        immediateSuperseding: null,
      });

      assert.equal(lineage.lineageStatus, 'partial');
      assert.ok(lineage.lineageError?.includes('maximum display depth'));
      assert.equal(lineage.lineageChain.length, MAX_LINEAGE_HOPS + 1);
      assert.equal(lineage.lineageChain[0]?.payment.id, chainRows[4].id);
      assert.equal(
        lineage.lineageChain[MAX_LINEAGE_HOPS]?.payment.id,
        chainRows[29].id
      );
      assert.equal(lineage.lineageChain[MAX_LINEAGE_HOPS]?.isCurrent, true);
      assert.equal(parentReads, MAX_LINEAGE_HOPS - 1);
    }

    // 20b. Forward traversal stops cleanly at current + 25 descendants (26 total nodes)
    {
      let childReads = 0;
      const { client } = createReplacementFakeDb(
        {
          async getPaymentBySupersedesPaymentId(propertyId, supId) {
            childReads += 1;
            return {
              data:
                chainRows.find(
                  (r) =>
                    r.property_id === propertyId &&
                    r.supersedes_payment_id === supId
                ) ?? null,
              error: null,
            };
          },
        },
        { payments: chainRows }
      );

      const lineage = await resolvePaymentLineageChain({
        client,
        propertyId: PROP_1,
        currentPayment: mapPaymentRecord(chainRows[0]),
        immediateSuperseded: null,
        immediateSuperseding: mapPaymentRecord(chainRows[1]),
      });

      assert.equal(lineage.lineageStatus, 'partial');
      assert.ok(lineage.lineageError?.includes('maximum display depth'));
      assert.equal(lineage.lineageChain.length, MAX_LINEAGE_HOPS + 1);
      assert.equal(lineage.lineageChain[0]?.payment.id, chainRows[0].id);
      assert.equal(lineage.lineageChain[0]?.isCurrent, true);
      assert.equal(
        lineage.lineageChain[MAX_LINEAGE_HOPS]?.payment.id,
        chainRows[25].id
      );
      assert.equal(childReads, MAX_LINEAGE_HOPS - 1);
    }
  });
});

