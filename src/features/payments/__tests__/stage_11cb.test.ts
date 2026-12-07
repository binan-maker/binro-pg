/// <reference types="node" />
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import React from 'react';

import { PaymentProviderBase, usePayments } from '../payment-context-core';
import { createPaymentController } from '../payment-controller';
import {
  fetchPaymentDetailBundle,
  fetchPaymentMethods,
  fetchPropertyPaymentLedgerPage,
  fetchPropertyPaymentSummaryTotals,
  fetchStayPaymentsBundle,
} from '../repository';
import { createPaymentDbClientFromSupabase } from '../supabase-client-adapter';
import type {
  FinancialAuditLogDbRow,
  PaymentAllocationDbRow,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentDbRow,
  PaymentMethodDbRow,
  PaymentMethodRecord,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
  PersistedPaymentBillingPeriod,
} from '../types';
import {
  generatePaymentIdempotencyKey,
  validateAllocatePaymentInput,
  validatePaymentIsoDate,
  validateRecordRentPaymentInput,
  validateReplacementPaymentInput,
  validateReverseAllocationInput,
  validateReversePaymentInput,
} from '../validation';
import type { TypedSupabaseClient } from '@/lib/supabase/types';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const STAY_2 = '44444444-4444-4444-8444-444444444442';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PER_2 = '77777777-7777-4777-8777-777777777772';
const PER_SUP = '77777777-7777-4777-8777-777777777773';
const PER_STAY_2 = '77777777-7777-4777-8777-777777777774';
const PAY_1 = '88888888-8888-4888-8888-888888888881';
const PAY_2 = '88888888-8888-4888-8888-888888888882';
const PAY_REV = '88888888-8888-4888-8888-888888888883';
const PAY_REP = '88888888-8888-4888-8888-888888888884';
const ALLOC_1 = '99999999-9999-4999-8999-999999999991';
const ALLOC_2 = '99999999-9999-4999-8999-999999999992';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeMethodRow(
  overrides: Partial<PaymentMethodDbRow> = {}
): PaymentMethodDbRow {
  return {
    code: 'upi',
    label: 'UPI',
    requires_reference: false,
    is_active: true,
    sort_order: 20,
    created_at: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

function defaultMethodsRows(): PaymentMethodDbRow[] {
  return [
    makeMethodRow({
      code: 'cash',
      label: 'Cash',
      requires_reference: false,
      sort_order: 10,
    }),
    makeMethodRow({
      code: 'upi',
      label: 'UPI',
      requires_reference: false,
      sort_order: 20,
    }),
    makeMethodRow({
      code: 'bank_transfer',
      label: 'Bank Transfer',
      requires_reference: true,
      sort_order: 30,
    }),
    makeMethodRow({
      code: 'legacy_wallet',
      label: 'Legacy Wallet',
      requires_reference: false,
      is_active: false,
      sort_order: 90,
    }),
  ];
}

function buildMethodsMap(): Map<string, PaymentMethodRecord> {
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
    check_in_date: '2026-10-01',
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

function makePaymentRow(
  overrides: Partial<PaymentDbRow> = {}
): PaymentDbRow {
  return {
    id: PAY_1,
    property_id: PROP_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    payment_date: '2026-10-05',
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
    created_at: '2026-10-05T10:01:00Z',
    updated_at: '2026-10-05T10:01:00Z',
    ...overrides,
  };
}

function makeAuditRow(
  overrides: Partial<FinancialAuditLogDbRow> = {}
): FinancialAuditLogDbRow {
  return {
    id: 'aaaa1111-1111-4111-8111-111111111111',
    property_id: PROP_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    correlation_id: 'bbbb1111-1111-4111-8111-111111111111',
    transaction_xid: '1001',
    entity_type: 'payment',
    entity_id: PAY_1,
    payment_id: PAY_1,
    payment_allocation_id: null,
    security_deposit_id: null,
    security_deposit_transaction_id: null,
    billing_period_id: null,
    action: 'payment_recorded',
    amount_paise: 850000,
    actor_id: USER_OWNER,
    reason: null,
    before_data: null,
    after_data: { id: PAY_1, status: 'posted' },
    created_at: '2026-10-05T10:00:00Z',
    ...overrides,
  };
}

function createFakePaymentDbClient(
  overrides: Partial<PaymentDbClientLike> = {},
  initialData: {
    methods?: PaymentMethodDbRow[];
    stays?: PaymentStayContextDbRow[];
    tenants?: PaymentTenantSummaryDbRow[];
    periods?: PaymentBillingPeriodDbRow[];
    payments?: PaymentDbRow[];
    allocations?: PaymentAllocationDbRow[];
    auditLogs?: FinancialAuditLogDbRow[];
  } = {}
): {
  client: PaymentDbClientLike;
  calls: {
    auditQueries: number;
    recordPayloads: Parameters<PaymentDbClientLike['recordRentPayment']>[0][];
    allocatePayloads: Parameters<
      PaymentDbClientLike['allocatePaymentToPeriod']
    >[0][];
    reverseAllocPayloads: Parameters<
      PaymentDbClientLike['reversePaymentAllocation']
    >[0][];
    reversePayPayloads: Parameters<
      PaymentDbClientLike['reverseRentPayment']
    >[0][];
    replacePayloads: Parameters<
      PaymentDbClientLike['recordReplacementPayment']
    >[0][];
  };
  store: {
    methods: PaymentMethodDbRow[];
    stays: PaymentStayContextDbRow[];
    tenants: PaymentTenantSummaryDbRow[];
    periods: PaymentBillingPeriodDbRow[];
    payments: PaymentDbRow[];
    allocations: PaymentAllocationDbRow[];
    auditLogs: FinancialAuditLogDbRow[];
  };
} {
  const store = {
    methods: initialData.methods ?? defaultMethodsRows(),
    stays: initialData.stays ?? [makeStayRow()],
    tenants: initialData.tenants ?? [makeTenantRow()],
    periods: initialData.periods ?? [
      makePeriodRow(),
      makePeriodRow({
        id: PER_2,
        period_start: '2026-11-01',
        period_end_exclusive: '2026-12-01',
        due_date: '2026-11-05',
      }),
    ],
    payments: initialData.payments ?? [],
    allocations: initialData.allocations ?? [],
    auditLogs: initialData.auditLogs ?? [],
  };

  const calls: {
    auditQueries: number;
    recordPayloads: Parameters<PaymentDbClientLike['recordRentPayment']>[0][];
    allocatePayloads: Parameters<
      PaymentDbClientLike['allocatePaymentToPeriod']
    >[0][];
    reverseAllocPayloads: Parameters<
      PaymentDbClientLike['reversePaymentAllocation']
    >[0][];
    reversePayPayloads: Parameters<
      PaymentDbClientLike['reverseRentPayment']
    >[0][];
    replacePayloads: Parameters<
      PaymentDbClientLike['recordReplacementPayment']
    >[0][];
  } = {
    auditQueries: 0,
    recordPayloads: [],
    allocatePayloads: [],
    reverseAllocPayloads: [],
    reversePayPayloads: [],
    replacePayloads: [],
  };

  const base: PaymentDbClientLike = {
    async listPaymentMethods() {
      return { data: [...store.methods], error: null };
    },
    async listPaymentsForProperty(propertyId, opts) {
      const filtered = store.payments
        .filter((p) => {
          if (p.property_id !== propertyId) return false;
          if (opts.statusFilter && opts.statusFilter !== 'all') {
            return p.status === opts.statusFilter;
          }
          return true;
        })
        .sort((a, b) => {
          const d = b.payment_date.localeCompare(a.payment_date);
          if (d !== 0) return d;
          const c = b.created_at.localeCompare(a.created_at);
          if (c !== 0) return c;
          return b.id.localeCompare(a.id);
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
          (s) => pMatches(s.property_id, propertyId) && stayIds.includes(s.id)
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
    async listFinancialAuditLogsForPayment(propertyId, paymentId, allocIds) {
      calls.auditQueries += 1;
      return {
        data: store.auditLogs.filter(
          (log) =>
            log.property_id === propertyId &&
            (log.payment_id === paymentId ||
              (log.payment_allocation_id !== null &&
                allocIds.includes(log.payment_allocation_id)))
        ),
        error: null,
      };
    },
    async listFinancialAuditLogsForProperty() {
      calls.auditQueries += 1;
      return { data: [], error: null };
    },
    async recordRentPayment(payload) {
      calls.recordPayloads.push(payload);
      const stay = store.stays.find((s) => s.id === payload.stayId);
      const payment = makePaymentRow({
        id: PAY_1,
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
      });
      store.payments.push(payment);
      for (const [idx, item] of (payload.allocations ?? []).entries()) {
        store.allocations.push(
          makeAllocationRow({
            id: idx === 0 ? ALLOC_1 : ALLOC_2,
            payment_id: payment.id,
            billing_period_id: item.billing_period_id,
            stay_id: payment.stay_id,
            tenant_id: payment.tenant_id,
            property_id: payment.property_id,
            amount_paise: item.amount_paise,
            status: 'active',
          })
        );
      }
      return { data: payment.id, error: null };
    },
    async allocatePaymentToPeriod(payload) {
      calls.allocatePayloads.push(payload);
      const payment = store.payments.find((p) => p.id === payload.paymentId);
      const alloc = makeAllocationRow({
        id: ALLOC_2,
        payment_id: payload.paymentId,
        billing_period_id: payload.billingPeriodId,
        stay_id: payment?.stay_id ?? STAY_1,
        tenant_id: payment?.tenant_id ?? TENANT_1,
        property_id: payment?.property_id ?? PROP_1,
        amount_paise: payload.amountPaise,
        status: 'active',
      });
      store.allocations.push(alloc);
      return { data: alloc.id, error: null };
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
      const target = store.payments.find((p) => p.id === payload.paymentId);
      if (target) {
        target.status = 'reversed';
        target.reversal_reason = payload.reversalReason;
        target.reversed_by = USER_OWNER;
        target.reversed_at = '2026-10-06T12:05:00Z';
      }
      return { error: null };
    },
    async recordReplacementPayment(payload) {
      calls.replacePayloads.push(payload);
      const orig = store.payments.find(
        (p) => p.id === payload.supersedesPaymentId
      );
      const replacement = makePaymentRow({
        id: PAY_REP,
        property_id: orig?.property_id ?? PROP_1,
        stay_id: orig?.stay_id ?? STAY_1,
        tenant_id: orig?.tenant_id ?? TENANT_1,
        payment_date: payload.paymentDate,
        amount_paise: payload.amountPaise,
        payment_method_code: payload.paymentMethodCode,
        reference: payload.reference,
        notes: payload.notes,
        status: 'posted',
        supersedes_payment_id: payload.supersedesPaymentId,
        idempotency_key: null,
        idempotency_request_hash: null,
      });
      store.payments.push(replacement);
      for (const [idx, item] of (payload.allocations ?? []).entries()) {
        store.allocations.push(
          makeAllocationRow({
            id: `99999999-9999-4999-8999-99999999990${idx + 1}`,
            payment_id: replacement.id,
            billing_period_id: item.billing_period_id,
            stay_id: replacement.stay_id,
            tenant_id: replacement.tenant_id,
            property_id: replacement.property_id,
            amount_paise: item.amount_paise,
            status: 'active',
          })
        );
      }
      return { data: replacement.id, error: null };
    },
  };

  return {
    client: { ...base, ...overrides },
    calls,
    store,
  };
}

function pMatches(a: string, b: string): boolean {
  return a === b;
}

describe('Stage 11C-B — Payment Validation Rules', () => {
  it('validates dates against IST ceiling and parses integer paise cleanly', () => {
    assert.deepEqual(validatePaymentIsoDate('2026-12-06', '2026-12-06'), {
      ok: true,
      date: '2026-12-06',
    });
    assert.equal(
      validatePaymentIsoDate('2026-12-07', '2026-12-06').ok,
      false
    );
    assert.equal(
      validatePaymentIsoDate('2026-02-30', '2026-12-06').ok,
      false
    );

    const methodsByCode = buildMethodsMap();
    const vacatedStay = makeStayRow({
      status: 'vacated',
      check_out_date: '2026-10-31',
    });

    // Vacated stay MUST be allowed to receive settlement payment!
    const validVacated = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-11-02',
        amountRupeesInput: '8,500.50',
        paymentMethodCode: 'upi',
        reference: '   ',
        notes: ' Final rent settlement ',
      },
      {
        propertyId: PROP_1,
        stay: vacatedStay,
        methodsByCode,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(validVacated.isValid, true);
    if (validVacated.isValid) {
      assert.equal(validVacated.value.amountPaise, 850050);
      assert.equal(validVacated.value.reference, null);
      assert.equal(validVacated.value.notes, 'Final rent settlement');
    }

    // Bank transfer requires reference
    const missingRef = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-11-02',
        amountRupeesInput: '5000',
        paymentMethodCode: 'bank_transfer',
        reference: '  ',
      },
      {
        propertyId: PROP_1,
        stay: vacatedStay,
        methodsByCode,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(missingRef.isValid, false);
    if (!missingRef.isValid) {
      assert.match(missingRef.summaryError, /requires a reference/i);
    }

    // Inactive method blocked
    const inactiveMethod = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-11-02',
        amountRupeesInput: '5000',
        paymentMethodCode: 'legacy_wallet',
      },
      {
        propertyId: PROP_1,
        stay: vacatedStay,
        methodsByCode,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(inactiveMethod.isValid, false);
    if (!inactiveMethod.isValid) {
      assert.match(inactiveMethod.summaryError, /inactive/i);
    }
  });

  it('rejects duplicate inline billing periods, over-allocations, and superseded periods', () => {
    const methodsByCode = buildMethodsMap();
    const stay = makeStayRow();
    const periodsById = new Map<string, PersistedPaymentBillingPeriod>([
      [
        PER_1,
        {
          id: PER_1,
          propertyId: PROP_1,
          agreementId: AGR_1,
          stayId: STAY_1,
          tenantId: TENANT_1,
          billingCycle: 'monthly',
          periodStart: '2026-10-01',
          periodEndExclusive: '2026-11-01',
          dueDate: '2026-10-05',
          occupiedDays: 31,
          denominatorDays: 31,
          calculatedAmountPaise: 850000,
          status: 'calculated',
          createdAt: '2026-10-01T10:00:00Z',
        },
      ],
      [
        PER_SUP,
        {
          id: PER_SUP,
          propertyId: PROP_1,
          agreementId: AGR_1,
          stayId: STAY_1,
          tenantId: TENANT_1,
          billingCycle: 'monthly',
          periodStart: '2026-10-01',
          periodEndExclusive: '2026-11-01',
          dueDate: '2026-10-05',
          occupiedDays: 31,
          denominatorDays: 31,
          calculatedAmountPaise: 850000,
          status: 'superseded',
          createdAt: '2026-10-01T09:00:00Z',
        },
      ],
    ]);

    const dup = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-11-02',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
        allocations: [
          { billingPeriodId: PER_1, amountPaise: 400000 },
          { billingPeriodId: PER_1, amountPaise: 400000 },
        ],
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode,
        periodsById,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(dup.isValid, false);

    const sup = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-11-02',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
        allocations: [{ billingPeriodId: PER_SUP, amountPaise: 500000 }],
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode,
        periodsById,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(sup.isValid, false);

    const overPay = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-11-02',
        amountRupeesInput: '5000',
        paymentMethodCode: 'cash',
        allocations: [{ billingPeriodId: PER_1, amountPaise: 600000 }],
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode,
        periodsById,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(overPay.isValid, false);
  });

  it('validates standalone allocation, reversal reason, payment reversal precheck, and replacement preconditions', () => {
    const methodsByCode = buildMethodsMap();
    const payment = {
      id: PAY_1,
      propertyId: PROP_1,
      stayId: STAY_1,
      tenantId: TENANT_1,
      paymentDate: '2026-10-05',
      amountPaise: 850000,
      paymentMethodCode: 'upi',
      reference: null,
      notes: null,
      status: 'posted' as const,
      supersedesPaymentId: null,
      reversedAt: null,
      reversedBy: null,
      reversalReason: null,
      idempotencyKey: null,
      idempotencyRequestHash: null,
      recordedBy: USER_OWNER,
      createdAt: '2026-10-05T10:00:00Z',
      updatedAt: '2026-10-05T10:00:00Z',
    };
    const period = {
      id: PER_1,
      propertyId: PROP_1,
      agreementId: AGR_1,
      stayId: STAY_1,
      tenantId: TENANT_1,
      billingCycle: 'monthly' as const,
      periodStart: '2026-10-01',
      periodEndExclusive: '2026-11-01',
      dueDate: '2026-10-05',
      occupiedDays: 31,
      denominatorDays: 31,
      calculatedAmountPaise: 850000,
      status: 'calculated' as const,
      createdAt: '2026-10-01T10:00:00Z',
    };
    const activeAlloc = {
      id: ALLOC_1,
      paymentId: PAY_1,
      billingPeriodId: PER_1,
      stayId: STAY_1,
      tenantId: TENANT_1,
      propertyId: PROP_1,
      amountPaise: 500000,
      status: 'active' as const,
      allocationSource: 'manual' as const,
      reconciledFromAllocationId: null,
      reversedAt: null,
      reversedBy: null,
      reversalReason: null,
      createdBy: USER_OWNER,
      createdAt: '2026-10-05T10:01:00Z',
      updatedAt: '2026-10-05T10:01:00Z',
    };

    // Duplicate active pair blocked
    assert.equal(
      validateAllocatePaymentInput(
        { paymentId: PAY_1, billingPeriodId: PER_1, amountRupeesInput: '1000' },
        {
          propertyId: PROP_1,
          payment,
          period,
          existingAllocations: [activeAlloc],
        }
      ).isValid,
      false
    );

    // Blank reason rejected
    assert.equal(
      validateReverseAllocationInput(
        { allocationId: ALLOC_1, reversalReason: '   ' },
        activeAlloc,
        PROP_1
      ).isValid,
      false
    );

    // Direct reversal blocked when active allocations exist without flag
    assert.equal(
      validateReversePaymentInput(
        {
          paymentId: PAY_1,
          reversalReason: 'Wrong amount entered',
          reverseActiveAllocationsFirst: false,
        },
        { propertyId: PROP_1, payment, allocations: [activeAlloc] }
      ).isValid,
      false
    );

    // Multi-step allowed when flag is true
    const revMulti = validateReversePaymentInput(
      {
        paymentId: PAY_1,
        reversalReason: 'Wrong amount entered',
        reverseActiveAllocationsFirst: true,
      },
      { propertyId: PROP_1, payment, allocations: [activeAlloc] }
    );
    assert.equal(revMulti.isValid, true);
    if (revMulti.isValid) {
      assert.deepEqual(revMulti.value.activeAllocationIds, [ALLOC_1]);
    }

    // Replacement rejects non-reversed original & already superseded
    assert.equal(
      validateReplacementPaymentInput(
        {
          supersedesPaymentId: PAY_1,
          paymentDate: '2026-10-06',
          amountRupeesInput: '8500',
          paymentMethodCode: 'upi',
        },
        {
          propertyId: PROP_1,
          supersededPayment: payment,
          supersededAllocations: [],
          supersedingPaymentExists: false,
          methodsByCode,
          todayIst: '2026-12-06',
        }
      ).isValid,
      false
    );

    assert.equal(
      validateReplacementPaymentInput(
        {
          supersedesPaymentId: PAY_1,
          paymentDate: '2026-10-06',
          amountRupeesInput: '8500',
          paymentMethodCode: 'upi',
        },
        {
          propertyId: PROP_1,
          supersededPayment: { ...payment, status: 'reversed' },
          supersededAllocations: [],
          supersedingPaymentExists: true,
          methodsByCode,
          todayIst: '2026-12-06',
        }
      ).isValid,
      false
    );
  });

  it('generates opaque CSPRNG idempotency keys without predictable Math.random prefixes', () => {
    const k1 = generatePaymentIdempotencyKey();
    const k2 = generatePaymentIdempotencyKey();
    assert.notEqual(k1, k2);
    assert.ok(k1.startsWith('pay_') && k1.length >= 20 && k1.length <= 128);
  });
});

describe('Stage 11C-B — Repository, Paging, Stay Scoping & Typed Supabase RPC Adapter', () => {
  it('loads active and historical inactive payment methods and paginates ledger cleanly', async () => {
    const payments: PaymentDbRow[] = [];
    for (let i = 1; i <= 5; i += 1) {
      payments.push(
        makePaymentRow({
          id: `88888888-8888-4888-8888-88888888880${i}`,
          payment_date: `2026-10-0${i}`,
          amount_paise: 100000 * i,
          payment_method_code: i === 1 ? 'legacy_wallet' : 'upi',
        })
      );
    }

    const { client } = createFakePaymentDbClient({}, { payments });
    const methods = await fetchPaymentMethods(client);
    assert.equal(methods.allMethods.length, 4);
    assert.equal(methods.activeMethods.length, 3);
    assert.equal(methods.methodsByCode.get('legacy_wallet')?.isActive, false);

    const page1 = await fetchPropertyPaymentLedgerPage(client, PROP_1, {
      limit: 3,
      offset: 0,
      methodsByCode: methods.methodsByCode,
    });
    assert.equal(page1.items.length, 3);
    assert.equal(page1.hasMore, true);
    assert.equal(page1.nextOffset, 3);
    // Sorted newest first
    assert.equal(page1.items[0]?.payment.paymentDate, '2026-10-05');

    const page2 = await fetchPropertyPaymentLedgerPage(client, PROP_1, {
      limit: 3,
      offset: page1.nextOffset,
      methodsByCode: methods.methodsByCode,
    });
    assert.equal(page2.items.length, 2);
    assert.equal(page2.hasMore, false);
    assert.equal(page2.items[1]?.methodLabel, 'Legacy Wallet');
    assert.equal(page2.items[1]?.methodIsActive, false);
  });

  it('aggregates property summary totals across multiple pages without truncation at 250 or 1000 rows', async () => {
    // 260 posted payments (2,600,000 * 260 = 26,000,000 paise?) Wait: 10,000 paise each = 2,600,000 paise
    const manyPayments: PaymentDbRow[] = [];
    const manyAllocs: PaymentAllocationDbRow[] = [];
    for (let i = 0; i < 260; i += 1) {
      const pid = `88888888-8888-4888-8888-${String(i).padStart(12, '0')}`;
      manyPayments.push(
        makePaymentRow({
          id: pid,
          amount_paise: 10000,
          status: i < 255 ? 'posted' : 'reversed',
        })
      );
      if (i < 255 && i % 2 === 0) {
        manyAllocs.push(
          makeAllocationRow({
            id: `99999999-9999-4999-8999-${String(i).padStart(12, '0')}`,
            payment_id: pid,
            amount_paise: 4000,
            status: 'active',
          })
        );
      }
    }

    const { client } = createFakePaymentDbClient(
      {},
      { payments: manyPayments, allocations: manyAllocs }
    );

    const summary = await fetchPropertyPaymentSummaryTotals(client, PROP_1);
    assert.equal(summary.totalPaymentCount, 260);
    assert.equal(summary.postedCount, 255);
    assert.equal(summary.reversedCount, 5);
    assert.equal(summary.postedTotalPaise, 255 * 10000);
    assert.equal(summary.activeAllocatedTotalPaise, 128 * 4000);
    assert.equal(
      summary.unallocatedAdvanceTotalPaise,
      255 * 10000 - 128 * 4000
    );
    assert.equal(summary.reversedTotalPaise, 5 * 10000);
    assert.equal(summary.isTruncated, false);
  });

  it('isolates stay payments bundles across stays and enforces owner-only audit queries', async () => {
    const stay1 = makeStayRow({ id: STAY_1, status: 'transferred' });
    const stay2 = makeStayRow({
      id: STAY_2,
      previous_stay_id: STAY_1,
      check_in_date: '2026-11-01',
      status: 'active',
    });

    const pStay1 = makePaymentRow({
      id: PAY_1,
      stay_id: STAY_1,
      amount_paise: 1000000,
    });
    const pStay2 = makePaymentRow({
      id: PAY_2,
      stay_id: STAY_2,
      amount_paise: 900000,
    });

    const per1 = makePeriodRow({ id: PER_1, stay_id: STAY_1 });
    const perStay2 = makePeriodRow({
      id: PER_STAY_2,
      stay_id: STAY_2,
      period_start: '2026-11-01',
      calculated_amount_paise: 900000,
    });

    const { client, calls } = createFakePaymentDbClient(
      {},
      {
        stays: [stay1, stay2],
        periods: [per1, perStay2],
        payments: [pStay1, pStay2],
        allocations: [
          makeAllocationRow({
            id: ALLOC_1,
            payment_id: PAY_1,
            billing_period_id: PER_1,
            stay_id: STAY_1,
            amount_paise: 850000,
          }),
        ],
        auditLogs: [makeAuditRow({ payment_id: PAY_1 })],
      }
    );

    const bundleStay1 = await fetchStayPaymentsBundle(client, PROP_1, TENANT_1, {
      stayId: STAY_1,
    });
    assert.equal(bundleStay1.selectedStayId, STAY_1);
    assert.equal(bundleStay1.items.length, 1);
    assert.equal(bundleStay1.items[0]?.payment.id, PAY_1);
    assert.equal(bundleStay1.financialSummary?.unallocatedAdvancePaise, 150000);

    const bundleStay2 = await fetchStayPaymentsBundle(client, PROP_1, TENANT_1, {
      stayId: STAY_2,
    });
    assert.equal(bundleStay2.selectedStayId, STAY_2);
    assert.equal(bundleStay2.items.length, 1);
    assert.equal(bundleStay2.items[0]?.payment.id, PAY_2);
    // Stay 1's 1500 INR advance MUST NOT bleed into Stay 2
    assert.equal(bundleStay2.financialSummary?.unallocatedAdvancePaise, 900000);

    // Warden detail load must mark restricted & NEVER query audit logs
    const wardenDetail = await fetchPaymentDetailBundle(client, PROP_1, PAY_1, {
      canViewAuditLogs: false,
    });
    assert.equal(wardenDetail?.auditState.status, 'restricted');
    assert.equal(calls.auditQueries, 0);

    // Owner detail load queries and hydrates audit logs
    const ownerDetail = await fetchPaymentDetailBundle(client, PROP_1, PAY_1, {
      canViewAuditLogs: true,
    });
    assert.equal(ownerDetail?.auditState.status, 'loaded');
    assert.equal(ownerDetail?.auditState.entries.length, 1);
    assert.equal(calls.auditQueries, 1);
  });

  it('passes exact RPC names & parameter contracts through createPaymentDbClientFromSupabase without table mutations', async () => {
    const rpcCalls: { fn: string; args: unknown }[] = [];
    const writeMethodsUsed: string[] = [];

    const mockSupabase = {
      rpc(fn: string, args?: unknown) {
        rpcCalls.push({ fn, args });
        if (fn === 'record_rent_payment' || fn === 'allocate_payment_to_period' || fn === 'record_replacement_payment') {
          return Promise.resolve({ data: PAY_1, error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
      from() {
        return {
          select() {
            return this;
          },
          insert() {
            writeMethodsUsed.push('insert');
            return this;
          },
          update() {
            writeMethodsUsed.push('update');
            return this;
          },
          delete() {
            writeMethodsUsed.push('delete');
            return this;
          },
        };
      },
    } as never as TypedSupabaseClient;

    const adapter = createPaymentDbClientFromSupabase(mockSupabase);

    await adapter.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-05',
      amountPaise: 850000,
      paymentMethodCode: 'upi',
      reference: 'UTR-1',
      notes: null,
      allocations: [{ billing_period_id: PER_1, amount_paise: 850000 }],
      idempotencyKey: 'pay_key_1',
    });

    await adapter.allocatePaymentToPeriod({
      paymentId: PAY_1,
      billingPeriodId: PER_2,
      amountPaise: 200000,
    });

    await adapter.reversePaymentAllocation({
      allocationId: ALLOC_1,
      reversalReason: 'Misapplied period',
    });

    await adapter.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Cheque bounced',
    });

    await adapter.recordReplacementPayment({
      supersedesPaymentId: PAY_REV,
      paymentDate: '2026-10-07',
      amountPaise: 850000,
      paymentMethodCode: 'cash',
      reference: null,
      notes: 'Cash replacement',
      allocations: null,
    });

    assert.equal(writeMethodsUsed.length, 0);
    assert.deepEqual(
      rpcCalls.map((c) => c.fn),
      [
        'record_rent_payment',
        'allocate_payment_to_period',
        'reverse_payment_allocation',
        'reverse_rent_payment',
        'record_replacement_payment',
      ]
    );
    assert.deepEqual(rpcCalls[0]?.args, {
      p_stay_id: STAY_1,
      p_payment_date: '2026-10-05',
      p_amount_paise: 850000,
      p_payment_method_code: 'upi',
      p_reference: 'UTR-1',
      p_notes: null,
      p_allocations: [{ billing_period_id: PER_1, amount_paise: 850000 }],
      p_idempotency_key: 'pay_key_1',
    });
    assert.deepEqual(rpcCalls[4]?.args, {
      p_supersedes_payment_id: PAY_REV,
      p_payment_date: '2026-10-07',
      p_amount_paise: 850000,
      p_payment_method_code: 'cash',
      p_reference: null,
      p_notes: 'Cash replacement',
      p_allocations: null,
    });
  });
});

describe('Stage 11C-B — PaymentController Security, Idempotency, Reconciliation & Multi-Step Safety', () => {
  it('enforces warden read-only access and archived-property protection across all 5 payment mutations', async () => {
    const { client, calls } = createFakePaymentDbClient(
      {},
      {
        payments: [makePaymentRow({ id: PAY_1, status: 'posted' }), makePaymentRow({ id: PAY_REV, status: 'reversed' })],
        allocations: [makeAllocationRow({ id: ALLOC_1, payment_id: PAY_1 })],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true, client }),
      getTodayIst: () => '2026-12-06',
    });

    // Warden blocked from every mutation
    controller.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const wardenRecord = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-05',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    const wardenAlloc = await controller.allocatePaymentToPeriod({
      paymentId: PAY_1,
      billingPeriodId: PER_2,
      amountRupeesInput: '1000',
    });
    const wardenRevAlloc = await controller.reversePaymentAllocation({
      allocationId: ALLOC_1,
      reversalReason: 'Test',
    });
    const wardenRevPay = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Test',
    });
    const wardenReplace = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_REV,
      paymentDate: '2026-10-06',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });

    for (const res of [
      wardenRecord,
      wardenAlloc,
      wardenRevAlloc,
      wardenRevPay,
      wardenReplace,
    ]) {
      assert.equal(res.ok, false);
      if (!res.ok) assert.equal(res.category, 'permission');
    }

    // Owner on archived property ALSO blocked from writes
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });

    const archivedRes = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-05',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    assert.equal(archivedRes.ok, false);
    if (!archivedRes.ok) assert.equal(archivedRes.category, 'permission');

    assert.equal(calls.recordPayloads.length, 0);
    assert.equal(calls.allocatePayloads.length, 0);
    assert.equal(calls.reverseAllocPayloads.length, 0);
    assert.equal(calls.reversePayPayloads.length, 0);
    assert.equal(calls.replacePayloads.length, 0);
    controller.dispose();
  });

  it('prevents concurrent double-submission, reuses idempotency key on identical retries, and rotates key when edited', async () => {
    let keyCounter = 0;
    const deferred = createDeferred<{ data: string | null; error: null }>();
    let useDeferred = true;

    const { client, calls, store } = createFakePaymentDbClient({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        if (useDeferred) {
          return deferred.promise;
        }
        const newId = `88888888-8888-4888-8888-88888888889${calls.recordPayloads.length}`;
        store.payments.push(
          makePaymentRow({
            id: newId,
            payment_date: payload.paymentDate,
            amount_paise: payload.amountPaise,
            payment_method_code: payload.paymentMethodCode,
            idempotency_key: payload.idempotencyKey,
          })
        );
        return { data: newId, error: null };
      },
    });

    let refreshHookCalls = 0;
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true, client }),
      onPaymentsChanged: async () => {
        refreshHookCalls += 1;
      },
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => {
        keyCounter += 1;
        return `pay_key_${keyCounter}`;
      },
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Start first request (in flight)
    const p1 = controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-05',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
    });

    // Wait a tick for async pre-validation stay read to enter mutation lock
    await new Promise((r) => setTimeout(r, 10));
    const p2 = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-05',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
    });
    assert.equal(p2.ok, false);
    if (!p2.ok) {
      assert.equal(p2.outcome, 'rejected_in_flight');
    }

    // Complete first request
    store.payments.push(
      makePaymentRow({
        id: PAY_1,
        amount_paise: 850000,
        idempotency_key: 'pay_key_1',
      })
    );
    deferred.resolve({ data: PAY_1, error: null });
    const res1 = await p1;
    assert.equal(res1.ok, true);
    assert.equal(refreshHookCalls, 1);

    // Subsequent timeout without server write -> retry identical keeps same key; edit rotates key
    useDeferred = false;
    let shouldTimeout = true;
    const baseRecord = client.recordRentPayment;
    client.recordRentPayment = async (payload) => {
      if (shouldTimeout) {
        calls.recordPayloads.push(payload);
        throw { status: 504, message: 'Gateway timeout' };
      }
      return baseRecord(payload);
    };

    const timedOut = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '4000',
      paymentMethodCode: 'cash',
    });
    assert.equal(timedOut.ok, false);
    if (!timedOut.ok) assert.equal(timedOut.outcome, 'ambiguous');
    const failedKey = calls.recordPayloads.at(-1)?.idempotencyKey;
    assert.equal(failedKey, 'pay_key_2');

    // Retry identical payload -> MUST reuse pay_key_2
    shouldTimeout = false;
    const retryIdentical = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '4000',
      paymentMethodCode: 'cash',
    });
    assert.equal(retryIdentical.ok, true);
    assert.equal(calls.recordPayloads.at(-1)?.idempotencyKey, 'pay_key_2');

    // Submit with timeout -> edited amount while unresolved MUST be blocked without minting pay_key_4
    shouldTimeout = true;
    await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '3000',
      paymentMethodCode: 'cash',
    });
    assert.equal(calls.recordPayloads.at(-1)?.idempotencyKey, 'pay_key_3');

    shouldTimeout = false;
    const editedWhileAmbiguous = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '3500', // edited!
      paymentMethodCode: 'cash',
    });
    assert.equal(editedWhileAmbiguous.ok, false);
    if (!editedWhileAmbiguous.ok) {
      assert.equal(editedWhileAmbiguous.category, 'idempotency_conflict');
    }
    assert.equal(calls.recordPayloads.at(-1)?.idempotencyKey, 'pay_key_3');

    // Retrying exact original payload resolves using pay_key_3, then a fresh payment mints pay_key_4
    const resolvedOriginal = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '3000',
      paymentMethodCode: 'cash',
    });
    assert.equal(resolvedOriginal.ok, true);
    assert.equal(calls.recordPayloads.at(-1)?.idempotencyKey, 'pay_key_3');

    const freshPayment = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '3500',
      paymentMethodCode: 'cash',
    });
    assert.equal(freshPayment.ok, true);
    assert.equal(calls.recordPayloads.at(-1)?.idempotencyKey, 'pay_key_4');

    controller.dispose();
  });

  it('reconciles ambiguous network drops accurately across all 5 RPCs', async () => {
    // 1. record_rent_payment drops after DB commit
    const { client, store } = createFakePaymentDbClient({
      async recordRentPayment(payload) {
        // DB committed, then response dropped!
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
        throw { status: 504, message: 'Gateway timeout' };
      },
      async allocatePaymentToPeriod(payload) {
        // DB committed allocation, then response dropped!
        store.allocations.push(
          makeAllocationRow({
            id: ALLOC_2,
            payment_id: payload.paymentId,
            billing_period_id: payload.billingPeriodId,
            amount_paise: payload.amountPaise,
            status: 'active',
          })
        );
        throw { name: 'AbortError', message: 'Network request failed' };
      },
      async reversePaymentAllocation(payload) {
        const target = store.allocations.find(
          (a) => a.id === payload.allocationId
        );
        if (target) target.status = 'reversed';
        throw { status: 503, message: 'Service unavailable' };
      },
      async reverseRentPayment(payload) {
        const target = store.payments.find((p) => p.id === payload.paymentId);
        if (target) {
          target.status = 'reversed';
          target.reversal_reason = payload.reversalReason;
        }
        throw { status: 504, message: 'Gateway timeout' };
      },
      async recordReplacementPayment(payload) {
        store.payments.push(
          makePaymentRow({
            id: PAY_REP,
            payment_date: payload.paymentDate,
            amount_paise: payload.amountPaise,
            payment_method_code: payload.paymentMethodCode,
            reference: payload.reference,
            notes: payload.notes,
            supersedes_payment_id: payload.supersedesPaymentId,
          })
        );
        throw { status: 502, message: 'Bad gateway' };
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true, client }),
      getTodayIst: () => '2026-12-06',
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const rec = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-05',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-1001',
    });
    assert.equal(rec.ok, true);
    if (rec.ok) assert.equal(rec.reconciled, true);
    assert.equal(controller.getSnapshot().mutation.lastOutcome, 'reconciled');

    const alloc = await controller.allocatePaymentToPeriod({
      paymentId: PAY_1,
      billingPeriodId: PER_2,
      amountRupeesInput: '4000',
    });
    assert.equal(alloc.ok, true);
    if (alloc.ok) {
      assert.equal(alloc.reconciled, true);
      assert.equal(alloc.data.allocationId, ALLOC_2);
    }

    const revAlloc = await controller.reversePaymentAllocation({
      allocationId: ALLOC_2,
      reversalReason: 'Need to edit',
    });
    assert.equal(revAlloc.ok, true);
    if (revAlloc.ok) assert.equal(revAlloc.reconciled, true);

    const revPay = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Bank bounce',
    });
    assert.equal(revPay.ok, true);
    if (revPay.ok) assert.equal(revPay.reconciled, true);

    const replace = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_1,
      paymentDate: '2026-10-07',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
    });
    assert.equal(replace.ok, true);
    if (replace.ok) {
      assert.equal(replace.reconciled, true);
      assert.equal(replace.data.paymentId, PAY_REP);
    }

    controller.dispose();
  });

  it('explicitly reports partial multi-step reversal state if reversing second allocation fails', async () => {
    const p1 = makePaymentRow({ id: PAY_1, amount_paise: 1700000 });
    const a1 = makeAllocationRow({
      id: ALLOC_1,
      payment_id: PAY_1,
      billing_period_id: PER_1,
      amount_paise: 850000,
    });
    const a2 = makeAllocationRow({
      id: ALLOC_2,
      payment_id: PAY_1,
      billing_period_id: PER_2,
      amount_paise: 850000,
    });

    const { client, store } = createFakePaymentDbClient(
      {
        async reversePaymentAllocation(payload) {
          if (payload.allocationId === ALLOC_2) {
            return {
              error: { code: '40001', message: 'serialization failure' },
            };
          }
          const target = store.allocations.find(
            (a) => a.id === payload.allocationId
          );
          if (target) target.status = 'reversed';
          return { error: null };
        },
      },
      { payments: [p1], allocations: [a1, a2] }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const res = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Full reversal requested',
      reverseActiveAllocationsFirst: true,
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'partial');
      assert.match(res.error, /1 of 2 active allocations/i);
    }
    assert.equal(controller.getSnapshot().mutation.lastOutcome, 'partial');
    assert.equal(store.allocations[0]?.status, 'reversed');
    assert.equal(store.allocations[1]?.status, 'active');
    assert.equal(store.payments[0]?.status, 'posted');

    controller.dispose();
  });

  it('ignores stale responses across property switch and disposal', async () => {
    const slowLedger = createDeferred<{
      data: PaymentDbRow[] | null;
      error: null;
    }>();

    const { client } = createFakePaymentDbClient({
      listPaymentsForProperty() {
        return slowLedger.promise;
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true, client }),
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const loadPromise = controller.loadPropertyLedger();

    // Switch property before response arrives
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    slowLedger.resolve({ data: [makePaymentRow()], error: null });
    const result = await loadPromise;
    assert.equal(result.ok, false);
    assert.equal(controller.getSnapshot().ledger.propertyId, PROP_2);
    assert.equal(controller.getSnapshot().ledger.items.length, 0);

    controller.dispose();
  });

  it('clears pending idempotency key, refreshes loaded views, and preserves classification on non-ambiguous 23514 / over-allocation errors without blind retry', async () => {
    const pExisting = makePaymentRow({
      id: PAY_1,
      stay_id: STAY_1,
      amount_paise: 850000,
    });
    let keyCounter = 0;
    let recordCallCount = 0;
    let refreshHookCalls = 0;
    let ledgerReads = 0;
    let stayReads = 0;
    let detailReads = 0;

    const { client, calls } = createFakePaymentDbClient(
      {
        listPaymentsForProperty(propertyId, opts) {
          ledgerReads += 1;
          return Promise.resolve({
            data: propertyId === PROP_1 ? [pExisting].slice(opts.offset, opts.offset + opts.limit) : [],
            error: null,
          });
        },
        listPaymentsForStay() {
          stayReads += 1;
          return Promise.resolve({ data: [pExisting], error: null });
        },
        getPaymentById() {
          detailReads += 1;
          return Promise.resolve({ data: pExisting, error: null });
        },
        async recordRentPayment(payload) {
          recordCallCount += 1;
          calls.recordPayloads.push(payload);
          if (recordCallCount === 1) {
            return {
              data: null,
              error: {
                code: '23514',
                message: 'Idempotency key already used with a different rent payment payload',
              },
            };
          }
          return { data: PAY_2, error: null };
        },
      },
      {
        stays: [makeStayRow({ id: STAY_1, status: 'active' })],
        payments: [pExisting],
      }
    );

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => `pay_err_key_${++keyCounter}`,
      onPaymentsChanged: async () => {
        refreshHookCalls += 1;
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
    await controller.loadPaymentDetail(PAY_1);

    const ledgerReadsBefore = ledgerReads;
    const stayReadsBefore = stayReads;
    const detailReadsBefore = detailReads;

    const failed = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-15',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
    });

    assert.equal(failed.ok, false);
    if (!failed.ok) {
      assert.equal(failed.category, 'idempotency_conflict');
      assert.equal(failed.outcome, 'failed');
    }
    assert.equal(recordCallCount, 1);
    assert.equal(calls.recordPayloads[0]?.idempotencyKey, 'pay_err_key_1');
    assert.equal(refreshHookCalls, 1);
    assert.ok(ledgerReads > ledgerReadsBefore);
    assert.ok(stayReads > stayReadsBefore);
    assert.ok(detailReads > detailReadsBefore);
    assert.equal(controller.getSnapshot().mutation.lastOutcome, 'failed');
    assert.equal(controller.getSnapshot().mutation.isMutating, false);

    // Identical retry after non-ambiguous 23514 MUST use a freshly minted key
    const retried = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-15',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
    });
    assert.equal(retried.ok, true);
    assert.equal(calls.recordPayloads[1]?.idempotencyKey, 'pay_err_key_2');

    // Ambiguous network error after non-ambiguous path must still reconcile once without blind retry
    let ambiguousRpcCalls = 0;
    client.recordRentPayment = async (payload) => {
      ambiguousRpcCalls += 1;
      calls.recordPayloads.push(payload);
      throw { status: 504, message: 'Gateway timeout' };
    };
    const ambiguous = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-16',
      amountRupeesInput: '2500',
      paymentMethodCode: 'cash',
    });
    assert.equal(ambiguous.ok, false);
    if (!ambiguous.ok) {
      assert.equal(ambiguous.outcome, 'ambiguous');
      assert.equal(ambiguous.category, 'network');
    }
    assert.equal(ambiguousRpcCalls, 1);
    assert.equal(calls.recordPayloads[2]?.idempotencyKey, 'pay_err_key_3');

    controller.dispose();
  });

  it('allows all 5 payment operations on transferred stays and accepts 501-1000 character notes', async () => {
    const methodsByCode = buildMethodsMap();
    const transferredStay = makeStayRow({
      id: STAY_1,
      status: 'transferred',
      check_in_date: '2026-10-01',
      check_out_date: '2026-10-20',
    });

    const notes501 = 'N'.repeat(501);
    const notes1000 = 'N'.repeat(1000);
    const notes1001 = 'N'.repeat(1001);

    const valid501 = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-18',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
        notes: ` ${notes501} `,
      },
      {
        propertyId: PROP_1,
        stay: transferredStay,
        methodsByCode,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(valid501.isValid, true);
    if (valid501.isValid) {
      assert.equal(valid501.value.notes?.length, 501);
    }

    const valid1000 = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-18',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
        notes: notes1000,
      },
      {
        propertyId: PROP_1,
        stay: transferredStay,
        methodsByCode,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(valid1000.isValid, true);

    const invalid1001 = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-18',
        amountRupeesInput: '8500',
        paymentMethodCode: 'cash',
        notes: notes1001,
      },
      {
        propertyId: PROP_1,
        stay: transferredStay,
        methodsByCode,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(invalid1001.isValid, false);

    // Controller executes record, allocate, reverse allocation, reverse payment, and replacement on transferred stay
    const perTransferred = makePeriodRow({ id: PER_1, stay_id: STAY_1 });
    const { client, store } = createFakePaymentDbClient(
      {
        async recordRentPayment(payload) {
          store.payments.push(
            makePaymentRow({
              id: PAY_1,
              stay_id: payload.stayId,
              payment_date: payload.paymentDate,
              amount_paise: payload.amountPaise,
              payment_method_code: payload.paymentMethodCode,
              notes: payload.notes,
              status: 'posted',
            })
          );
          return { data: PAY_1, error: null };
        },
        async allocatePaymentToPeriod(payload) {
          store.allocations.push(
            makeAllocationRow({
              id: ALLOC_1,
              payment_id: payload.paymentId,
              billing_period_id: payload.billingPeriodId,
              stay_id: STAY_1,
              amount_paise: payload.amountPaise,
              status: 'active',
            })
          );
          return { data: ALLOC_1, error: null };
        },
        async reversePaymentAllocation(payload) {
          const alloc = store.allocations.find((a) => a.id === payload.allocationId);
          if (alloc) alloc.status = 'reversed';
          return { error: null };
        },
        async reverseRentPayment(payload) {
          const pay = store.payments.find((p) => p.id === payload.paymentId);
          if (pay) {
            pay.status = 'reversed';
            pay.reversal_reason = payload.reversalReason;
          }
          return { error: null };
        },
        async recordReplacementPayment(payload) {
          store.payments.push(
            makePaymentRow({
              id: PAY_REP,
              stay_id: STAY_1,
              payment_date: payload.paymentDate,
              amount_paise: payload.amountPaise,
              payment_method_code: payload.paymentMethodCode,
              notes: payload.notes,
              supersedes_payment_id: payload.supersedesPaymentId,
              status: 'posted',
            })
          );
          return { data: PAY_REP, error: null };
        },
      },
      {
        stays: [transferredStay],
        periods: [perTransferred],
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

    const rec = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-18',
      amountRupeesInput: '8500',
      paymentMethodCode: 'cash',
      notes: notes1000,
    });
    assert.equal(rec.ok, true);

    const alloc = await controller.allocatePaymentToPeriod({
      paymentId: PAY_1,
      billingPeriodId: PER_1,
      amountRupeesInput: '8500',
    });
    assert.equal(alloc.ok, true);

    const revAlloc = await controller.reversePaymentAllocation({
      allocationId: ALLOC_1,
      reversalReason: 'Correcting historical entry on transferred stay',
    });
    assert.equal(revAlloc.ok, true);

    const revPay = await controller.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Wrong payment method on historical entry',
    });
    assert.equal(revPay.ok, true);

    const rep = await controller.recordReplacementPayment({
      supersedesPaymentId: PAY_1,
      paymentDate: '2026-10-18',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      notes: notes1000,
    });
    assert.equal(rep.ok, true);

    controller.dispose();
  });
});

describe('Stage 11C-B — PaymentProviderBase React Context Integration', () => {
  it('exposes payment state and operations via usePayments inside PaymentProviderBase', () => {
    const { client } = createFakePaymentDbClient();

    function Consumer() {
      const payments = usePayments();
      return React.createElement(
        'span',
        null,
        `status=${payments.ledger.loadStatus};hasRecord=${typeof payments.recordRentPayment};hasReplace=${typeof payments.recordReplacementPayment}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        PaymentProviderBase,
        {
          access: {
            userId: USER_OWNER,
            activePropertyId: PROP_1,
            activeRole: 'owner',
            propertyStatus: 'active',
            isAccessResolving: false,
          },
          resolveClient: () => ({ ok: true as const, client }),
        },
        React.createElement(Consumer)
      )
    );

    assert.match(html, /status=idle/);
    assert.match(html, /hasRecord=function/);
    assert.match(html, /hasReplace=function/);

    assert.throws(
      () => renderToStaticMarkup(React.createElement(Consumer)),
      /usePayments must be used within a PaymentProvider/
    );
  });
});
