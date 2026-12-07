/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import { resolveAccessPermissions } from '@/features/access/permissions';
import {
  evaluateRouteNavigation,
  type RoutingSnapshotInput,
} from '@/features/access/route-guards';
import {
  computePaymentAllocationSummary,
  formatPaiseInr,
  summarizeStayFinancials,
} from '@/features/financial';
import {
  APP_ROUTES,
  buildPaymentDetailRoute,
  buildRecordPaymentRoute,
} from '@/types/navigation';

import { PaymentProviderBase, usePayments } from '../payment-context-core';
import { createPaymentController } from '../payment-controller';
import {
  applyFifoSuggestionInputs,
  buildBedLocationLabelMap,
  buildEligiblePeriodRows,
  computeDraftPaymentAllocationTotals,
  computeFillPeriodInput,
  computeMaxAllocatablePaise,
  filterEligibleAdvanceAllocationPeriods,
  formatBillingPeriodRangeLabel,
  formatStayDescriptor,
  getAllocationStatusBadge,
  getPaymentStatusBadge,
  getStayBadgeConfigForPayment,
  resolveSelectedPaymentMethod,
} from '../recording-helpers';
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
  PersistedPayment,
  PersistedPaymentAllocation,
  PersistedPaymentBillingPeriod,
} from '../types';
import {
  validateAllocatePaymentInput,
  validatePaymentIsoDate,
  validateRecordRentPaymentInput,
} from '../validation';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const STAY_2 = '44444444-4444-4444-8444-444444444442';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const BED_2 = '55555555-5555-4555-8555-555555555552';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const AGR_2 = '66666666-6666-4666-8666-666666666662';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PER_2 = '77777777-7777-4777-8777-777777777772';
const PER_3 = '77777777-7777-4777-8777-777777777773';
const PER_SUP = '77777777-7777-4777-8777-777777777774';
const PER_STAY_2 = '77777777-7777-4777-8777-777777777775';
const PAY_1 = '88888888-8888-4888-8888-888888888881';
const PAY_2 = '88888888-8888-4888-8888-888888888882';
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
      sort_order: 90,
      created_at: '2026-10-01T00:00:00Z',
    },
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

function makePersistedPeriod(
  overrides: Partial<PersistedPaymentBillingPeriod> = {}
): PersistedPaymentBillingPeriod {
  return {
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
    ...overrides,
  };
}

function makePersistedPayment(
  overrides: Partial<PersistedPayment> = {}
): PersistedPayment {
  return {
    id: PAY_1,
    propertyId: PROP_1,
    stayId: STAY_1,
    tenantId: TENANT_1,
    paymentDate: '2026-10-10',
    amountPaise: 1000000,
    paymentMethodCode: 'upi',
    reference: 'UTR-100',
    notes: null,
    status: 'posted',
    supersedesPaymentId: null,
    reversedAt: null,
    reversedBy: null,
    reversalReason: null,
    idempotencyKey: null,
    idempotencyRequestHash: null,
    recordedBy: USER_OWNER,
    createdAt: '2026-10-10T10:00:00Z',
    updatedAt: '2026-10-10T10:00:00Z',
    ...overrides,
  };
}

function makePersistedAllocation(
  overrides: Partial<PersistedPaymentAllocation> = {}
): PersistedPaymentAllocation {
  return {
    id: ALLOC_1,
    paymentId: PAY_1,
    billingPeriodId: PER_1,
    stayId: STAY_1,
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
    createdAt: '2026-10-10T10:01:00Z',
    updatedAt: '2026-10-10T10:01:00Z',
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
    created_at: '2026-10-10T10:00:00Z',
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
    tenants: initialData.tenants ?? [
      {
        id: TENANT_1,
        property_id: PROP_1,
        full_name: 'Aarav Mehta',
        status: 'active',
      },
    ],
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
  } = {
    auditQueries: 0,
    recordPayloads: [],
    allocatePayloads: [],
  };

  let nextAllocSeq = 10;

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
          return b.created_at.localeCompare(a.created_at);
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
    async listFinancialAuditLogsForPayment(propertyId, paymentId) {
      calls.auditQueries += 1;
      return {
        data: store.auditLogs.filter(
          (l) => l.property_id === propertyId && l.payment_id === paymentId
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
      const paymentId = PAY_1;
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
      store.auditLogs.push(
        makeAuditRow({
          payment_id: paymentId,
          entity_id: paymentId,
          stay_id: payload.stayId,
          amount_paise: payload.amountPaise,
        })
      );
      return { data: paymentId, error: null };
    },
    async allocatePaymentToPeriod(payload) {
      calls.allocatePayloads.push(payload);
      const pay = store.payments.find((p) => p.id === payload.paymentId);
      nextAllocSeq += 1;
      const allocId = `99999999-9999-4999-8999-9999999999${String(nextAllocSeq).padStart(2, '0')}`;
      store.allocations.push(
        makeAllocationRow({
          id: allocId,
          payment_id: payload.paymentId,
          billing_period_id: payload.billingPeriodId,
          stay_id: pay?.stay_id ?? STAY_1,
          tenant_id: pay?.tenant_id ?? TENANT_1,
          property_id: pay?.property_id ?? PROP_1,
          amount_paise: payload.amountPaise,
          status: 'active',
        })
      );
      return { data: allocId, error: null };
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

function makeRoutingSnapshot(
  overrides: Partial<RoutingSnapshotInput> = {}
): RoutingSnapshotInput {
  return {
    isAuthLoading: false,
    isAuthenticated: true,
    accessStatus: 'owner',
    activeRole: 'owner',
    onboardingStatus: 'completed',
    hasOnboardingCompletion: false,
    hasPendingToken: false,
    inactiveMembershipCount: 0,
    archivedPropertyCount: 0,
    ...overrides,
  };
}

describe('Stage 11C-C — Payment Recording, Allocation & Advance Payment UI', () => {
  it('1. Payment form validation checks stay, date, amount, method, and notes', () => {
    const methodsByCode = buildMethodsMap();
    const stay = makeStayRow();
    const period = makePersistedPeriod();
    const periodsById = new Map([[period.id, period]]);

    const invalid = validateRecordRentPaymentInput(
      {
        stayId: 'not-a-uuid',
        paymentDate: '',
        amountRupeesInput: '0',
        paymentMethodCode: '',
        reference: '',
        notes: 'x'.repeat(1001),
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode,
        periodsById,
        existingPeriodAllocations: [],
        todayIst: '2026-12-06',
      }
    );

    assert.equal(invalid.isValid, false);
    if (!invalid.isValid) {
      assert.ok(invalid.fieldErrors.stayId);
      assert.ok(invalid.fieldErrors.paymentDate);
      assert.ok(invalid.fieldErrors.amountRupeesInput);
      assert.ok(invalid.fieldErrors.paymentMethodCode);
      assert.ok(invalid.fieldErrors.notes);
    }

    const valid = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-15',
        amountRupeesInput: '8500.50',
        paymentMethodCode: 'upi',
        reference: '  UTR-123  ',
        notes: '  October rent  ',
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode,
        periodsById,
        existingPeriodAllocations: [],
        todayIst: '2026-12-06',
      }
    );
    assert.equal(valid.isValid, true);
    if (valid.isValid) {
      assert.equal(valid.value.amountPaise, 850050);
      assert.equal(valid.value.reference, 'UTR-123');
      assert.equal(valid.value.notes, 'October rent');
    }
  });

  it('2. Payment method requirements: active methods only for new payments and enforces requiresReference', () => {
    const methodsMap = buildMethodsMap();
    const allMethods = [...methodsMap.values()];
    const activeMethods = allMethods.filter((m) => m.isActive);
    const stay = makeStayRow();

    assert.equal(activeMethods.some((m) => m.code === 'legacy_cheque'), false);
    assert.equal(resolveSelectedPaymentMethod(activeMethods, 'upi')?.label, 'UPI');
    assert.equal(resolveSelectedPaymentMethod(activeMethods, 'legacy_cheque'), null);

    // Inactive method blocked
    const inactiveResult = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-15',
        amountRupeesInput: '5000',
        paymentMethodCode: 'legacy_cheque',
        reference: 'CHQ-1',
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode: methodsMap,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(inactiveResult.isValid, false);
    if (!inactiveResult.isValid) {
      assert.ok(inactiveResult.fieldErrors.paymentMethodCode);
    }

    // bank_transfer requires reference
    const missingRef = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-15',
        amountRupeesInput: '5000',
        paymentMethodCode: 'bank_transfer',
        reference: '   ',
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode: methodsMap,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(missingRef.isValid, false);
    if (!missingRef.isValid) {
      assert.ok(missingRef.fieldErrors.reference);
    }

    // upi allows blank reference
    const optionalRef = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-15',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
        reference: '',
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode: methodsMap,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(optionalRef.isValid, true);
  });

  it('3. Payment amount & IST date validation handles exact decimal paise and rejects future/invalid dates', () => {
    const methodsMap = buildMethodsMap();
    const stay = makeStayRow();

    assert.equal(validatePaymentIsoDate('2026-12-06', '2026-12-06').ok, true);
    assert.equal(validatePaymentIsoDate('2026-12-07', '2026-12-06').ok, false);
    assert.equal(validatePaymentIsoDate('2026-02-30', '2026-12-06').ok, false);

    // Classic float precision traps: 19.99 * 100 = 1998.9999999999998 in IEEE754; BigInt/integer parser stays exact
    const exactPaise = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-12-06',
        amountRupeesInput: '19.99',
        paymentMethodCode: 'cash',
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode: methodsMap,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(exactPaise.isValid, true);
    if (exactPaise.isValid) {
      assert.equal(exactPaise.value.amountPaise, 1999);
    }

    const negAmount = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-12-06',
        amountRupeesInput: '-100',
        paymentMethodCode: 'cash',
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode: methodsMap,
        todayIst: '2026-12-06',
      }
    );
    assert.equal(negAmount.isValid, false);
  });

  it('4. Single-period allocation computes fill-max accurately and records via controller', async () => {
    const period1 = makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 850000 });
    const periodSuperseded = makePersistedPeriod({
      id: PER_SUP,
      status: 'superseded',
    });

    const rows = buildEligiblePeriodRows({
      periods: [period1, periodSuperseded],
      existingAllocations: [],
      draftInputsByPeriodId: {},
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    assert.equal(rows.eligiblePeriods.length, 1);
    assert.equal(rows.supersededPeriodCount, 1);
    assert.equal(rows.totalRemainingDuePaise, 850000);

    const fillVal = computeFillPeriodInput({
      paymentAmountPaise: 850000,
      targetPeriodId: PER_1,
      periodRows: rows.eligiblePeriods,
    });
    assert.equal(fillVal, '8500');

    const { client, calls, store } = createFakePaymentDbClient();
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

    const res = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-ONE',
      allocations: [{ billingPeriodId: PER_1, amountPaise: 850000 }],
    });

    assert.equal(res.ok, true);
    assert.equal(calls.recordPayloads.length, 1);
    assert.equal(store.allocations.length, 1);
    assert.equal(store.allocations[0]?.billing_period_id, PER_1);
    assert.equal(store.allocations[0]?.amount_paise, 850000);
    controller.dispose();
  });

  it('5. Multiple-period allocation (FIFO suggestion & manual split) distributes cleanly', async () => {
    const p1 = makePersistedPeriod({
      id: PER_1,
      periodStart: '2026-10-01',
      periodEndExclusive: '2026-11-01',
      calculatedAmountPaise: 850000,
    });
    const p2 = makePersistedPeriod({
      id: PER_2,
      periodStart: '2026-11-01',
      periodEndExclusive: '2026-12-01',
      calculatedAmountPaise: 850000,
    });

    const fifo = applyFifoSuggestionInputs({
      paymentAmountPaise: 1200000, // ₹12,000 across ₹8,500 + ₹8,500 => ₹8,500 + ₹3,500
      stayId: STAY_1,
      propertyId: PROP_1,
      periods: [p2, p1], // Out-of-order input verifies chronological sorting
      existingAllocations: [],
    });

    assert.equal(fifo.inputsByPeriodId[PER_1], '8500');
    assert.equal(fifo.inputsByPeriodId[PER_2], '3500');
    assert.equal(fifo.plan.leftoverAdvancePaise, 0);

    const eligible = buildEligiblePeriodRows({
      periods: [p1, p2],
      existingAllocations: [],
      draftInputsByPeriodId: fifo.inputsByPeriodId,
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    const totals = computeDraftPaymentAllocationTotals({
      paymentAmountInput: '12000',
      periodRows: eligible.eligiblePeriods,
    });
    assert.equal(totals.totalAllocatedPaise, 1200000);
    assert.equal(totals.remainingUnallocatedPaise, 0);
    assert.equal(totals.exceedsPaymentAmount, false);
    assert.equal(totals.allocationRequests.length, 2);

    const { client, store } = createFakePaymentDbClient();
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
      paymentDate: '2026-11-05',
      amountRupeesInput: '12000',
      paymentMethodCode: 'bank_transfer',
      reference: 'NEFT-MULTI-1',
      allocations: totals.allocationRequests,
    });
    assert.equal(rec.ok, true);
    assert.equal(store.allocations.length, 2);
    controller.dispose();
  });

  it('6. Partial payment leaves positive period balance remaining and zero advance', async () => {
    const p1 = makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 850000 });
    const rows = buildEligiblePeriodRows({
      periods: [p1],
      existingAllocations: [],
      draftInputsByPeriodId: { [PER_1]: '5000' },
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    assert.equal(rows.eligiblePeriods[0]?.draftAmountPaise, 500000);
    assert.equal(rows.eligiblePeriods[0]?.remainingAfterDraftPaise, 350000);

    const totals = computeDraftPaymentAllocationTotals({
      paymentAmountInput: '5000',
      periodRows: rows.eligiblePeriods,
    });
    assert.equal(totals.totalAllocatedPaise, 500000);
    assert.equal(totals.remainingUnallocatedPaise, 0);

    const { client } = createFakePaymentDbClient();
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
      paymentDate: '2026-10-08',
      amountRupeesInput: '5000',
      paymentMethodCode: 'cash',
      allocations: totals.allocationRequests,
    });
    assert.equal(rec.ok, true);
    if (rec.ok && rec.data.detail) {
      assert.equal(rec.data.detail.allocationSummary.activeAllocatedPaise, 500000);
      assert.equal(rec.data.detail.allocationSummary.unallocatedPaise, 0);
      assert.equal(
        rec.data.detail.stayFinancialSummary?.calculatedRentOutstandingPaise,
        1200000 // (8500 - 5000) + 8500
      );
    }
    controller.dispose();
  });

  it('7. Fully allocated payment settles full period balance with zero advance remaining', () => {
    const p1 = makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 850000 });
    const existing = [
      makePersistedAllocation({
        id: ALLOC_1,
        paymentId: PAY_1,
        billingPeriodId: PER_1,
        amountPaise: 350000,
      }),
    ];
    const rows = buildEligiblePeriodRows({
      periods: [p1],
      existingAllocations: existing,
      draftInputsByPeriodId: { [PER_1]: '5000' },
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    assert.equal(rows.eligiblePeriods[0]?.alreadyAllocatedPaise, 350000);
    assert.equal(rows.eligiblePeriods[0]?.remainingDuePaise, 500000);
    assert.equal(rows.eligiblePeriods[0]?.remainingAfterDraftPaise, 0);

    const totals = computeDraftPaymentAllocationTotals({
      paymentAmountInput: '5000',
      periodRows: rows.eligiblePeriods,
    });
    assert.equal(totals.totalAllocatedPaise, 500000);
    assert.equal(totals.remainingUnallocatedPaise, 0);
  });

  it('8. Partially & fully unallocated advance payment AND post-record advance allocation enforce one-active-pair constraint', async () => {
    const p1 = makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 850000 });
    const p2 = makePersistedPeriod({
      id: PER_2,
      periodStart: '2026-11-01',
      periodEndExclusive: '2026-12-01',
      due_date: '2026-11-05',
      calculatedAmountPaise: 850000,
    } as Partial<PersistedPaymentBillingPeriod>);

    // Case A: ₹12,000 paid with ₹8,500 allocated => ₹3,500 advance
    const rows = buildEligiblePeriodRows({
      periods: [p1, p2],
      existingAllocations: [],
      draftInputsByPeriodId: { [PER_1]: '8500' },
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    const totals = computeDraftPaymentAllocationTotals({
      paymentAmountInput: '12000',
      periodRows: rows.eligiblePeriods,
    });
    assert.equal(totals.totalAllocatedPaise, 850000);
    assert.equal(totals.remainingUnallocatedPaise, 350000);

    const { client } = createFakePaymentDbClient();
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

    const recorded = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '12000',
      paymentMethodCode: 'upi',
      reference: 'UTR-ADV-1',
      allocations: totals.allocationRequests,
    });
    assert.equal(recorded.ok, true);
    if (recorded.ok && recorded.data.detail) {
      assert.equal(recorded.data.detail.allocationSummary.unallocatedPaise, 350000);
      assert.equal(
        recorded.data.detail.stayFinancialSummary?.unallocatedAdvancePaise,
        350000
      );
    }

    // Navigating to payment detail loads bundle and filters eligible advance allocation periods on the same stay
    await controller.loadPaymentDetail(PAY_1);
    const detailAfterRecord = controller.getSnapshot().detail.bundle;
    assert.ok(detailAfterRecord);
    const filteredAdvance = filterEligibleAdvanceAllocationPeriods({
      payment: detailAfterRecord.payment,
      periods: detailAfterRecord.billingPeriods,
      existingAllocations: detailAfterRecord.allocations,
      stayPeriodSummaries: detailAfterRecord.stayFinancialSummary?.periodSummaries,
    });
    // PER_1 is fully settled AND has active allocation; only PER_2 is eligible
    assert.equal(filteredAdvance.eligiblePeriods.length, 1);
    assert.equal(filteredAdvance.eligiblePeriods[0]?.period.id, PER_2);
    assert.equal(
      computeMaxAllocatablePaise(
        detailAfterRecord.allocationSummary.unallocatedPaise,
        filteredAdvance.eligiblePeriods[0]!.remainingDuePaise
      ),
      350000
    );

    // Allocate the ₹3,500 advance to PER_2
    const allocRes = await controller.allocatePaymentToPeriod({
      paymentId: PAY_1,
      billingPeriodId: PER_2,
      amountRupeesInput: '3500',
    });
    assert.equal(allocRes.ok, true);
    const detailAfterAdvance = controller.getSnapshot().detail.bundle;
    assert.equal(detailAfterAdvance?.allocationSummary.unallocatedPaise, 0);
    assert.equal(detailAfterAdvance?.allocationSummary.activeAllocatedPaise, 1200000);

    // Case B: One-active-pair constraint blocks allocating another rupee from same payment to a partially paid period already linked to same payment
    const partialPayment = makePersistedPayment({ id: PAY_2, amountPaise: 1000000 });
    const partialPeriod = makePersistedPeriod({ id: PER_3, calculatedAmountPaise: 850000 });
    const existingSamePaymentAlloc = makePersistedAllocation({
      id: ALLOC_2,
      paymentId: PAY_2,
      billingPeriodId: PER_3,
      amountPaise: 300000,
    });
    const blockedCheck = filterEligibleAdvanceAllocationPeriods({
      payment: partialPayment,
      periods: [partialPeriod],
      existingAllocations: [existingSamePaymentAlloc],
    });
    assert.equal(blockedCheck.eligiblePeriods.length, 0);
    assert.equal(blockedCheck.blockedByExistingPairPeriods.length, 1);

    // Case C: Cross-payment stayPeriodSummaries accurately reduce remaining due on eligible period
    const otherPaymentPaidSummary = filterEligibleAdvanceAllocationPeriods({
      payment: makePersistedPayment({ id: PAY_2, amountPaise: 1000000 }),
      periods: [partialPeriod],
      existingAllocations: [],
      stayPeriodSummaries: [
        {
          periodId: PER_3,
          calculatedAmountPaise: 850000,
          hasAllocationData: true,
          allocatedPaise: 500000,
          remainingDuePaise: 350000,
        },
      ],
    });
    assert.equal(otherPaymentPaidSummary.eligiblePeriods.length, 1);
    assert.equal(otherPaymentPaidSummary.eligiblePeriods[0]?.alreadyAllocatedPaise, 500000);
    assert.equal(otherPaymentPaidSummary.eligiblePeriods[0]?.remainingDuePaise, 350000);

    controller.dispose();
  });

  it('9. Over-allocation prevention rejects period-excess and payment-excess in helpers, validators, and controller', async () => {
    const p1 = makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 500000 });
    const rowsOverPeriod = buildEligiblePeriodRows({
      periods: [p1],
      existingAllocations: [],
      draftInputsByPeriodId: { [PER_1]: '6000' },
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    assert.ok(rowsOverPeriod.eligiblePeriods[0]?.inputError);

    const rowsOverPayment = buildEligiblePeriodRows({
      periods: [p1],
      existingAllocations: [],
      draftInputsByPeriodId: { [PER_1]: '5000' },
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    const totalsOverPayment = computeDraftPaymentAllocationTotals({
      paymentAmountInput: '4000',
      periodRows: rowsOverPayment.eligiblePeriods,
    });
    assert.equal(totalsOverPayment.exceedsPaymentAmount, true);
    assert.ok(totalsOverPayment.exceedsMessage);

    const methodsMap = buildMethodsMap();
    const stay = makeStayRow();
    const periodsById = new Map([[p1.id, p1]]);

    const valOverPayment = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-10',
        amountRupeesInput: '4000',
        paymentMethodCode: 'cash',
        allocations: [{ billingPeriodId: PER_1, amountPaise: 500000 }],
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode: methodsMap,
        periodsById,
        existingPeriodAllocations: [],
        todayIst: '2026-12-06',
      }
    );
    assert.equal(valOverPayment.isValid, false);

    // Also reject post-record advance over-allocation
    const payment = makePersistedPayment({ id: PAY_1, amountPaise: 500000 });
    const period = makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 850000 });
    const allocVal = validateAllocatePaymentInput(
      {
        paymentId: PAY_1,
        billingPeriodId: PER_1,
        amountRupeesInput: '6000',
      },
      {
        propertyId: PROP_1,
        payment,
        period,
        existingAllocations: [],
      }
    );
    assert.equal(allocVal.isValid, false);
  });

  it('10. Zero and negative allocations are rejected across helpers and validators', () => {
    const p1 = makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 850000 });
    const zeroRow = buildEligiblePeriodRows({
      periods: [p1],
      existingAllocations: [],
      draftInputsByPeriodId: { [PER_1]: '0' },
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    assert.ok(zeroRow.eligiblePeriods[0]?.inputError);

    const negRow = buildEligiblePeriodRows({
      periods: [p1],
      existingAllocations: [],
      draftInputsByPeriodId: { [PER_1]: '-200' },
      stayId: STAY_1,
      propertyId: PROP_1,
    });
    assert.ok(negRow.eligiblePeriods[0]?.inputError);

    const methodsMap = buildMethodsMap();
    const stay = makeStayRow();
    const periodsById = new Map([[p1.id, p1]]);

    const zeroInline = validateRecordRentPaymentInput(
      {
        stayId: STAY_1,
        paymentDate: '2026-10-10',
        amountRupeesInput: '5000',
        paymentMethodCode: 'cash',
        allocations: [{ billingPeriodId: PER_1, amountPaise: 0 }],
      },
      {
        propertyId: PROP_1,
        stay,
        methodsByCode: methodsMap,
        periodsById,
        existingPeriodAllocations: [],
        todayIst: '2026-12-06',
      }
    );
    assert.equal(zeroInline.isValid, false);

    const zeroPostAlloc = validateAllocatePaymentInput(
      {
        paymentId: PAY_1,
        billingPeriodId: PER_1,
        amountRupeesInput: '0',
      },
      {
        propertyId: PROP_1,
        payment: makePersistedPayment({ id: PAY_1 }),
        period: p1,
        existingAllocations: [],
      }
    );
    assert.equal(zeroPostAlloc.isValid, false);
  });

  it('11. Transferred stay behavior isolates balances & advances strictly per stay', async () => {
    const transferredStay = makeStayRow({
      id: STAY_1,
      bed_id: BED_1,
      status: 'transferred',
      check_in_date: '2026-10-01',
      check_out_date: '2026-10-20',
    });
    const newActiveStay = makeStayRow({
      id: STAY_2,
      bed_id: BED_2,
      previous_stay_id: STAY_1,
      status: 'active',
      check_in_date: '2026-10-20',
      check_out_date: null,
    });

    const pStay1 = makePeriodRow({
      id: PER_1,
      stay_id: STAY_1,
      agreement_id: AGR_1,
      calculated_amount_paise: 500000,
    });
    const pStay2 = makePeriodRow({
      id: PER_STAY_2,
      stay_id: STAY_2,
      agreement_id: AGR_2,
      calculated_amount_paise: 900000,
    });

    // Unallocated ₹2,000 advance lives on STAY_1; STAY_2 has zero payments/advances
    const payOnStay1 = makePaymentRow({
      id: PAY_1,
      stay_id: STAY_1,
      amount_paise: 700000,
    });
    const allocOnStay1 = makeAllocationRow({
      id: ALLOC_1,
      payment_id: PAY_1,
      billing_period_id: PER_1,
      stay_id: STAY_1,
      amount_paise: 500000,
    });

    const { client } = createFakePaymentDbClient(
      {},
      {
        stays: [transferredStay, newActiveStay],
        periods: [pStay1, pStay2],
        payments: [payOnStay1],
        allocations: [allocOnStay1],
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

    const s1Res = await controller.loadStayPayments(TENANT_1, STAY_1);
    assert.equal(s1Res.ok, true);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.unallocatedAdvancePaise,
      200000
    );

    const s2Res = await controller.loadStayPayments(TENANT_1, STAY_2);
    assert.equal(s2Res.ok, true);
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.unallocatedAdvancePaise,
      0
    );
    assert.equal(
      controller.getSnapshot().stayPayments.financialSummary?.calculatedRentOutstandingPaise,
      900000
    );

    // Cross-stay advance allocation MUST be rejected (cannot apply STAY_1 payment to STAY_2 period)
    const crossStayAlloc = validateAllocatePaymentInput(
      {
        paymentId: PAY_1,
        billingPeriodId: PER_STAY_2,
        amountRupeesInput: '2000',
      },
      {
        propertyId: PROP_1,
        payment: makePersistedPayment({ id: PAY_1, stayId: STAY_1, amountPaise: 700000 }),
        period: makePersistedPeriod({ id: PER_STAY_2, stayId: STAY_2, calculatedAmountPaise: 900000 }),
        existingAllocations: [],
      }
    );
    assert.equal(crossStayAlloc.isValid, false);

    assert.match(formatStayDescriptor(transferredStay), /Transferred/);
    assert.equal(getStayBadgeConfigForPayment('transferred').label, 'Transferred Stay');
    controller.dispose();
  });

  it('12. Owner permissions allow recording, advance allocation, route access, and audit logs', async () => {
    const perms = resolveAccessPermissions('owner', {
      id: PROP_1,
      name: 'Sunrise PG',
      status: 'active',
      role: 'owner',
      ownerUserId: USER_OWNER,
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      membershipId: null,
      membershipStatus: null,
      createdAt: '2026-10-01T00:00:00Z',
    });
    assert.equal(perms.canViewPayments, true);
    assert.equal(perms.canManagePayments, true);
    assert.equal(perms.canViewAuditReports, true);

    assert.equal(
      evaluateRouteNavigation('/payments/record', makeRoutingSnapshot()).allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation('/payments/[paymentId]', makeRoutingSnapshot()).allowed,
      true
    );

    const { client, calls } = createFakePaymentDbClient();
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
      paymentDate: '2026-10-10',
      amountRupeesInput: '10000',
      paymentMethodCode: 'cash',
    });
    assert.equal(rec.ok, true);
    assert.ok(calls.auditQueries >= 1);
    if (rec.ok) {
      assert.equal(rec.data.detail?.auditState.status, 'loaded');
    }
    controller.dispose();
  });

  it('13. Warden permissions are strictly read-only: routes, mutations, and audit logs blocked', async () => {
    const perms = resolveAccessPermissions('warden', {
      id: PROP_1,
      name: 'Sunrise PG',
      status: 'active',
      role: 'warden',
      ownerUserId: USER_OWNER,
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      membershipId: 'mmmm1111-1111-4111-8111-111111111111',
      membershipStatus: 'active',
      createdAt: '2026-10-01T00:00:00Z',
    });
    assert.equal(perms.canViewPayments, true);
    assert.equal(perms.canManagePayments, false);
    assert.equal(perms.canViewAuditReports, false);

    const wardenSnap = makeRoutingSnapshot({
      accessStatus: 'warden',
      activeRole: 'warden',
    });
    const recordRoute = evaluateRouteNavigation('/payments/record', wardenSnap);
    assert.equal(recordRoute.allowed, false);
    assert.equal(recordRoute.redirectTo, APP_ROUTES.HOME);

    const detailRoute = evaluateRouteNavigation('/payments/[paymentId]', wardenSnap);
    assert.equal(detailRoute.allowed, true);

    const { client, calls } = createFakePaymentDbClient(
      {},
      {
        payments: [makePaymentRow({ id: PAY_1 })],
        allocations: [makeAllocationRow({ id: ALLOC_1 })],
        auditLogs: [makeAuditRow()],
      }
    );
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const detail = await controller.loadPaymentDetail(PAY_1);
    assert.equal(detail.ok, true);
    assert.equal(calls.auditQueries, 0);
    assert.equal(
      controller.getSnapshot().detail.bundle?.auditState.status,
      'restricted'
    );

    const deniedRecord = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '5000',
      paymentMethodCode: 'cash',
    });
    assert.equal(deniedRecord.ok, false);

    const deniedAlloc = await controller.allocatePaymentToPeriod({
      paymentId: PAY_1,
      billingPeriodId: PER_2,
      amountRupeesInput: '1000',
    });
    assert.equal(deniedAlloc.ok, false);
    assert.equal(calls.recordPayloads.length, 0);
    assert.equal(calls.allocatePayloads.length, 0);

    // Static guard check: warden never sees Record CTA or AdvanceAllocationCard
    const paymentsTabSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/(tabs)/payments.tsx'),
      'utf8'
    );
    assert.match(paymentsTabSrc, /permissions\.canManagePayments/);
    const detailScreenSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/[paymentId].tsx'),
      'utf8'
    );
    assert.match(detailScreenSrc, /permissions\.canManagePayments\s*&&\s*bundle\.payment\.status\s*===\s*'posted'/);
    assert.match(detailScreenSrc, /permissions\.canViewAuditReports\s*&&\s*bundle\.auditState\.status\s*===\s*'loaded'/);

    controller.dispose();
  });

  it('14. Archived property permissions fail closed for viewing and mutating payments', async () => {
    const perms = resolveAccessPermissions('no_access', null);
    assert.equal(perms.canViewPayments, false);
    assert.equal(perms.canManagePayments, false);

    const { client, calls } = createFakePaymentDbClient();
    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });

    const recRes = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '5000',
      paymentMethodCode: 'cash',
    });
    assert.equal(recRes.ok, false);

    const allocRes = await controller.allocatePaymentToPeriod({
      paymentId: PAY_1,
      billingPeriodId: PER_1,
      amountRupeesInput: '1000',
    });
    assert.equal(allocRes.ok, false);
    assert.equal(calls.recordPayloads.length, 0);
    assert.equal(calls.allocatePayloads.length, 0);
    controller.dispose();
  });

  it('15. Duplicate submission prevention rejects concurrent in-flight calls and guards UI submit refs', async () => {
    const deferred = createDeferred<{ data: string | null; error: null }>();
    const rpcEntered = createDeferred<void>();
    const { client, calls, store } = createFakePaymentDbClient({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        rpcEntered.resolve();
        store.payments.push(
          makePaymentRow({
            id: PAY_1,
            amount_paise: payload.amountPaise,
            idempotency_key: payload.idempotencyKey,
          })
        );
        return deferred.promise;
      },
    });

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

    const p1 = controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '5000',
      paymentMethodCode: 'cash',
    });
    await rpcEntered.promise;
    const p2 = controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '5000',
      paymentMethodCode: 'cash',
    });

    const r2 = await p2;
    assert.equal(r2.ok, false);
    if (!r2.ok) {
      assert.equal(r2.outcome, 'rejected_in_flight');
    }

    deferred.resolve({ data: PAY_1, error: null });
    const r1 = await p1;
    assert.equal(r1.ok, true);
    assert.equal(calls.recordPayloads.length, 1);

    // Static check: both record screen and advance allocation card guard submit with refs
    const recordSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/record.tsx'),
      'utf8'
    );
    const advanceSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'src/features/payments/components/AdvanceAllocationCard.tsx'
      ),
      'utf8'
    );
    assert.match(recordSrc, /submitGuardRef\.current/);
    assert.match(advanceSrc, /submitGuardRef\.current/);
    controller.dispose();
  });

  it('16. Ambiguous payment submission reconciles via idempotency or surfaces ambiguous outcome without blind retry', async () => {
    let keySeq = 0;
    const { client, calls, store } = createFakePaymentDbClient({
      async recordRentPayment(payload) {
        calls.recordPayloads.push(payload);
        // Simulate server committed before network response dropped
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
        throw new Error('Network request failed');
      },
    });

    const controller = createPaymentController({
      resolveClient: () => ({ ok: true as const, client }),
      getTodayIst: () => '2026-12-06',
      generateIdempotencyKey: () => {
        keySeq += 1;
        return `pay_amb_${keySeq}`;
      },
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Reconciled when committed record exists with matching idempotency key
    const reconciled = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-10',
      amountRupeesInput: '5000',
      paymentMethodCode: 'cash',
    });
    assert.equal(reconciled.ok, true);
    if (reconciled.ok) {
      assert.equal(reconciled.reconciled, true);
      assert.equal(reconciled.data.paymentId, PAY_1);
    }
    assert.equal(calls.recordPayloads.length, 1);

    // Unresolved timeout when server never recorded must return 'ambiguous' without blind second RPC
    client.recordRentPayment = async (payload) => {
      calls.recordPayloads.push(payload);
      throw { status: 504, message: 'Gateway timeout' };
    };
    const unresolved = await controller.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-11',
      amountRupeesInput: '2500',
      paymentMethodCode: 'upi',
    });
    assert.equal(unresolved.ok, false);
    if (!unresolved.ok) {
      assert.equal(unresolved.outcome, 'ambiguous');
    }
    assert.equal(calls.recordPayloads.length, 2);
    controller.dispose();
  });

  it('17. Payment & allocation summaries maintain strict BigInt/integer paise conservation with zero floats', () => {
    const payment = makePersistedPayment({ id: PAY_1, amountPaise: 1000050 });
    const alloc = makePersistedAllocation({
      id: ALLOC_1,
      paymentId: PAY_1,
      billingPeriodId: PER_1,
      amountPaise: 650025,
    });
    const summary = computePaymentAllocationSummary(payment, [alloc]);
    assert.equal(summary.activeAllocatedPaise, 650025);
    assert.equal(summary.unallocatedPaise, 350025);
    assert.equal(
      BigInt(summary.activeAllocatedPaise) + BigInt(summary.unallocatedPaise),
      BigInt(payment.amountPaise)
    );

    const staySummary = summarizeStayFinancials({
      stayId: STAY_1,
      propertyId: PROP_1,
      periods: [
        makePersistedPeriod({ id: PER_1, calculatedAmountPaise: 850000 }),
      ],
      payments: [payment],
      allocations: [alloc],
    });
    assert.equal(staySummary.calculatedRentTotalPaise, 850000);
    assert.equal(staySummary.activeAllocatedToCalculatedPeriodsPaise, 650025);
    assert.equal(staySummary.calculatedRentOutstandingPaise, 199975);
    assert.equal(staySummary.unallocatedAdvancePaise, 350025);
    assert.equal(formatPaiseInr(350025), '₹3,500.25');

    // Pure helper formatting & location map checks
    const map = buildBedLocationLabelMap({
      propertyId: PROP_1,
      buildings: [
        {
          id: 'b1',
          propertyId: PROP_1,
          name: 'Block A',
          isActive: true,
          createdBy: USER_OWNER,
          createdAt: '',
          updatedAt: '',
        },
      ],
      floors: [
        {
          id: 'f1',
          propertyId: PROP_1,
          buildingId: 'b1',
          floorLabel: 'First Floor',
          sortOrder: 1,
          isActive: true,
          createdBy: USER_OWNER,
          createdAt: '',
          updatedAt: '',
        },
      ],
      rooms: [
        {
          id: 'r1',
          propertyId: PROP_1,
          floorId: 'f1',
          roomLabel: '101',
          isActive: true,
          createdBy: USER_OWNER,
          createdAt: '',
          updatedAt: '',
        },
      ],
      beds: [
        {
          id: BED_1,
          propertyId: PROP_1,
          roomId: 'r1',
          bedLabel: 'Bed A',
          isActive: true,
          createdBy: USER_OWNER,
          createdAt: '',
          updatedAt: '',
        },
      ],
    });
    assert.equal(map.get(BED_1), 'Block A · First Floor · Room 101 · Bed A');
    assert.match(formatBillingPeriodRangeLabel('2026-10-01', '2026-11-01'), /Oct/);
    assert.equal(getPaymentStatusBadge('posted').label, 'POSTED');
    assert.equal(getAllocationStatusBadge('active').label, 'ACTIVE');

    // Static check: zero floating point parsing or multiplication in Stage 11C-C UI/helpers
    const filesToCheck = [
      'src/features/payments/recording-helpers.ts',
      'src/features/payments/components/AdvanceAllocationCard.tsx',
      'src/features/payments/components/PaymentAllocationEditor.tsx',
      'src/features/payments/components/PaymentDateField.tsx',
      'src/features/payments/components/PaymentSummaryCard.tsx',
      'src/features/payments/components/StayPaymentsSection.tsx',
      'src/app/(app)/payments/record.tsx',
      'src/app/(app)/payments/[paymentId].tsx',
      'src/app/(app)/(tabs)/payments.tsx',
    ];
    for (const rel of filesToCheck) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(/\bparseFloat\b/.test(code), false, `parseFloat found in ${rel}`);
      assert.equal(/\*\s*100\b/.test(code), false, `float * 100 found in ${rel}`);
    }
  });

  it('18. UI context, navigation builders, Stage 11C-C state coverage & Stage 11C-D boundary invariants', () => {
    assert.equal(
      buildRecordPaymentRoute({ tenantId: TENANT_1, stayId: STAY_1 }),
      `/payments/record?tenantId=${TENANT_1}&stayId=${STAY_1}`
    );
    assert.equal(buildRecordPaymentRoute(), '/payments/record');
    assert.equal(buildPaymentDetailRoute(PAY_1), `/payments/${PAY_1}`);

    const { client } = createFakePaymentDbClient();
    function Probe() {
      const p = usePayments();
      return React.createElement(
        'span',
        null,
        `${p.ledger.loadStatus}:${p.detail.loadStatus}:${typeof p.recordRentPayment}:${typeof p.allocatePaymentToPeriod}`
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
        React.createElement(Probe)
      )
    );
    assert.match(html, /idle:idle:function:function/);

    // Static Stage 11C-D & safety checks across Stage 11C-C UI screens & components
    const uiFiles = [
      'src/app/(app)/payments/record.tsx',
      'src/app/(app)/payments/[paymentId].tsx',
      'src/app/(app)/(tabs)/payments.tsx',
      'src/features/payments/components/AdvanceAllocationCard.tsx',
      'src/features/payments/components/PaymentAllocationEditor.tsx',
      'src/features/payments/components/StayPaymentsSection.tsx',
    ];

    for (const rel of uiFiles) {
      const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(/\bas\s+any\b/.test(code), false, `as any in ${rel}`);
      assert.equal(/\bas\s+unknown\b/.test(code), false, `as unknown in ${rel}`);
      assert.equal(/@ts-(?:ignore|expect-error)/.test(code), false, `ts-ignore in ${rel}`);
      // Ensure unapproved Stage 11C-D actions are NOT invoked in Stage 11C-C UI
      // Note: Stage 11C-D-B intentionally adds owner reversal calls to [paymentId].tsx,
      // while replacement payment actions (Stage 11C-D-C) remain blocked everywhere.
      const forbiddenPattern =
        rel === 'src/app/(app)/payments/[paymentId].tsx'
          ? /\brecordReplacementPayment\b/
          : /\b(reverseRentPayment|reversePaymentAllocation|recordReplacementPayment)\b/;
      assert.equal(
        forbiddenPattern.test(code),
        false,
        `Stage 11C-D action found in ${rel}`
      );
      // Ensure zero direct financial table writes
      assert.equal(
        /from\(['"](?:payments|payment_allocations|rent_billing_periods|financial_audit_logs)['"]\)[\s\S]{0,160}\.(insert|update|upsert|delete)\(/.test(
          code
        ),
        false,
        `Direct table write in ${rel}`
      );
    }

    // Verify loading, empty, error, and success states exist in Stage 11C-C UI
    const recordSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/record.tsx'),
      'utf8'
    );
    assert.match(recordSrc, /<LoadingState/);
    assert.match(recordSrc, /<EmptyState/);
    assert.match(recordSrc, /<ErrorState/);
    assert.match(recordSrc, /Rent Payment Recorded/);

    const detailSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(app)/payments/[paymentId].tsx'),
      'utf8'
    );
    assert.match(detailSrc, /<LoadingState/);
    assert.match(detailSrc, /<EmptyState/);
    assert.match(detailSrc, /<ErrorState/);
  });
});
