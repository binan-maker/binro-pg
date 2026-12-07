/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import type {
  FinancialAuditEntityType,
  Json,
  TypedSupabaseClient,
} from '@/lib/supabase/types';
import { formatIndianDateTimeIst } from '@/utils/format';

import {
  FINANCIAL_AUDIT_ACTIONS,
  FINANCIAL_AUDIT_ENTITY_TYPES,
  getEntityTypesForAuditCategory,
  sanitizeFinancialAuditLogRow,
  sanitizeFinancialAuditLogRows,
  validateAuditCursor,
} from '../audit-history';
import {
  PaymentProviderBase,
  usePayments,
  type PaymentContextValue,
} from '../payment-context-core';
import { createPaymentController } from '../payment-controller';
import {
  fetchPaymentDetailBundle,
  fetchPropertyAuditHistoryPage,
} from '../repository';
import { createPaymentDbClientFromSupabase } from '../supabase-client-adapter';
import type {
  FinancialAuditAction,
  FinancialAuditEventCategory,
  FinancialAuditLogSummaryDbRow,
  PaymentAllocationDbRow,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentDbRow,
  PaymentMethodDbRow,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
} from '../types';

const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_OWNER_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_2 = '33333333-3333-4333-8333-333333333332';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const STAY_2 = '44444444-4444-4444-8444-444444444442';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PER_2 = '77777777-7777-4777-8777-777777777772';
const PAY_1 = '88888888-8888-4888-8888-888888888801';
const PAY_2 = '88888888-8888-4888-8888-888888888802';
const ALLOC_1 = '99999999-9999-4999-8999-999999999901';
const DEP_1 = 'c1111111-1111-4111-8111-111111111101';
const DEP_TX_1 = 'd1111111-1111-4111-8111-111111111101';

const SECRET_IDEMPOTENCY_KEY = 'secret-idempotency-key-999';
const SECRET_IDEMPOTENCY_HASH = 'secret-idempotency-hash-abc';
const SECRET_ACTOR_UUID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const SECRET_SUPERSEDES_UUID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const SECRET_SIGNATURE = 'sig-should-never-leak-v1';

function auditRowUuid(index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `a0000000-0000-4000-8000-${hex}`;
}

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
    full_name: 'Aarav Sharma',
    status: 'active',
    ...overrides,
  };
}

function makeBillingPeriodRow(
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
    reference: 'UTR-123456',
    notes: 'October rent payment',
    status: 'posted',
    supersedes_payment_id: null,
    reversed_at: null,
    reversed_by: null,
    reversal_reason: null,
    idempotency_key: null,
    idempotency_request_hash: null,
    recorded_by: USER_OWNER,
    created_at: '2026-10-05T10:30:00Z',
    updated_at: '2026-10-05T10:30:00Z',
    ...overrides,
  };
}

function makeAuditSummaryRow(
  overrides: Partial<FinancialAuditLogSummaryDbRow> = {}
): FinancialAuditLogSummaryDbRow {
  const entityType: FinancialAuditEntityType =
    overrides.entity_type ?? 'payment';
  const entityId =
    overrides.entity_id ??
    (entityType === 'payment'
      ? PAY_1
      : entityType === 'payment_allocation'
        ? ALLOC_1
        : entityType === 'security_deposit'
          ? DEP_1
          : entityType === 'security_deposit_transaction'
            ? DEP_TX_1
            : PER_1);

  return {
    id: auditRowUuid(1),
    property_id: PROP_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    entity_type: entityType,
    entity_id: entityId,
    payment_id: entityType === 'payment' ? entityId : null,
    payment_allocation_id:
      entityType === 'payment_allocation' ? entityId : null,
    security_deposit_id: entityType === 'security_deposit' ? entityId : null,
    security_deposit_transaction_id:
      entityType === 'security_deposit_transaction' ? entityId : null,
    billing_period_id:
      entityType === 'billing_period'
        ? entityId
        : entityType === 'payment_allocation'
          ? PER_1
          : null,
    action: 'payment_recorded',
    reason: null,
    amount_paise: 850000,
    before_data: null,
    after_data: {
      id: entityId,
      property_id: PROP_1,
      stay_id: STAY_1,
      tenant_id: TENANT_1,
      amount_paise: 850000,
      payment_method_code: 'upi',
      idempotency_key: SECRET_IDEMPOTENCY_KEY,
      idempotency_request_hash: SECRET_IDEMPOTENCY_HASH,
      recorded_by: SECRET_ACTOR_UUID,
      signature: SECRET_SIGNATURE,
    },
    created_at: '2026-10-05T10:30:00Z',
    ...overrides,
  };
}

function sortAuditRowsDesc(
  rows: readonly FinancialAuditLogSummaryDbRow[]
): FinancialAuditLogSummaryDbRow[] {
  return [...rows].sort((a, b) => {
    const tA = Date.parse(a.created_at);
    const tB = Date.parse(b.created_at);
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
      return tB - tA;
    }
    const timeDiff = b.created_at.localeCompare(a.created_at);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

function createAuditMockDb(seed?: {
  methods?: PaymentMethodDbRow[];
  tenants?: PaymentTenantSummaryDbRow[];
  stays?: PaymentStayContextDbRow[];
  periods?: PaymentBillingPeriodDbRow[];
  payments?: PaymentDbRow[];
  allocations?: PaymentAllocationDbRow[];
  auditLogs?: FinancialAuditLogSummaryDbRow[];
}) {
  const methods = [...(seed?.methods ?? defaultMethodsRows())];
  const tenants = [...(seed?.tenants ?? [makeTenantRow()])];
  const stays = [...(seed?.stays ?? [makeStayRow()])];
  const periods = [...(seed?.periods ?? [makeBillingPeriodRow()])];
  const payments = [...(seed?.payments ?? [])];
  const allocations = [...(seed?.allocations ?? [])];
  const auditLogs = [...(seed?.auditLogs ?? [])];

  const calls = {
    propertyAuditQueries: [] as {
      propertyId: string;
      limit: number;
      category?: FinancialAuditEventCategory;
      cursor?: { createdAt: string; id: string } | null;
    }[],
    paymentAuditQueries: 0,
    methodsQueries: 0,
    tenantQueries: 0,
    periodQueries: 0,
  };

  let propertyAuditHandler:
    | ((
        propertyId: string,
        options: {
          limit: number;
          category?: FinancialAuditEventCategory;
          cursor?: { createdAt: string; id: string } | null;
        },
        defaultImpl: () => {
          data: FinancialAuditLogSummaryDbRow[] | null;
          error: { message: string; code?: string } | null;
        }
      ) => Promise<{
        data: FinancialAuditLogSummaryDbRow[] | null;
        error: { message: string; code?: string } | null;
      }>)
    | null = null;

  let paymentAuditHandler:
    | (() => Promise<{
        data: FinancialAuditLogSummaryDbRow[] | null;
        error: { message: string; code?: string } | null;
      }>)
    | null = null;

  let methodsHandler:
    | (() => Promise<{
        data: PaymentMethodDbRow[] | null;
        error: { message: string; code?: string } | null;
      }>)
    | null = null;
  let tenantsHandler:
    | (() => Promise<{
        data: PaymentTenantSummaryDbRow[] | null;
        error: { message: string; code?: string } | null;
      }>)
    | null = null;
  let periodsHandler:
    | (() => Promise<{
        data: PaymentBillingPeriodDbRow[] | null;
        error: { message: string; code?: string } | null;
      }>)
    | null = null;

  const client: PaymentDbClientLike = {
    async listPaymentMethods() {
      calls.methodsQueries += 1;
      if (methodsHandler) {
        return methodsHandler();
      }
      return { data: [...methods], error: null };
    },
    async listPaymentsForProperty(propertyId, options) {
      const filtered = payments.filter(
        (p) =>
          p.property_id === propertyId &&
          (!options.statusFilter ||
            options.statusFilter === 'all' ||
            p.status === options.statusFilter)
      );
      return {
        data: filtered.slice(options.offset, options.offset + options.limit),
        error: null,
      };
    },
    async listPaymentsForStay(propertyId, stayId) {
      return {
        data: payments.filter(
          (p) => p.property_id === propertyId && p.stay_id === stayId
        ),
        error: null,
      };
    },
    async getPaymentById(propertyId, paymentId) {
      const found =
        payments.find(
          (p) => p.property_id === propertyId && p.id === paymentId
        ) ?? null;
      return { data: found, error: null };
    },
    async getPaymentByIdempotencyKey(propertyId, idempotencyKey) {
      const found =
        payments.find(
          (p) =>
            p.property_id === propertyId && p.idempotency_key === idempotencyKey
        ) ?? null;
      return { data: found, error: null };
    },
    async getPaymentBySupersedesPaymentId(propertyId, supersedesPaymentId) {
      const found =
        payments.find(
          (p) =>
            p.property_id === propertyId &&
            p.supersedes_payment_id === supersedesPaymentId
        ) ?? null;
      return { data: found, error: null };
    },
    async listSupersedingPaymentsForIds(propertyId, supersededPaymentIds) {
      const idSet = new Set(supersededPaymentIds);
      return {
        data: payments.filter(
          (p) =>
            p.property_id === propertyId &&
            p.supersedes_payment_id !== null &&
            idSet.has(p.supersedes_payment_id)
        ),
        error: null,
      };
    },
    async getAllocationById(propertyId, allocationId) {
      const found =
        allocations.find(
          (a) => a.property_id === propertyId && a.id === allocationId
        ) ?? null;
      return { data: found, error: null };
    },
    async listAllocationsForPaymentIds(propertyId, paymentIds) {
      const idSet = new Set(paymentIds);
      return {
        data: allocations.filter(
          (a) => a.property_id === propertyId && idSet.has(a.payment_id)
        ),
        error: null,
      };
    },
    async listAllocationsForStay(propertyId, stayId) {
      return {
        data: allocations.filter(
          (a) => a.property_id === propertyId && a.stay_id === stayId
        ),
        error: null,
      };
    },
    async listBillingPeriodsForIds(propertyId, periodIds) {
      calls.periodQueries += 1;
      if (periodsHandler) {
        return periodsHandler();
      }
      const idSet = new Set(periodIds);
      return {
        data: periods.filter(
          (bp) => bp.property_id === propertyId && idSet.has(bp.id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForStay(propertyId, stayId) {
      return {
        data: periods.filter(
          (bp) => bp.property_id === propertyId && bp.stay_id === stayId
        ),
        error: null,
      };
    },
    async getStayById(propertyId, stayId) {
      const found =
        stays.find((s) => s.property_id === propertyId && s.id === stayId) ??
        null;
      return { data: found, error: null };
    },
    async listStaysForTenant(propertyId, tenantId) {
      return {
        data: stays.filter(
          (s) => s.property_id === propertyId && s.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listStaysForIds(propertyId, stayIds) {
      const idSet = new Set(stayIds);
      return {
        data: stays.filter(
          (s) => s.property_id === propertyId && idSet.has(s.id)
        ),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      calls.tenantQueries += 1;
      if (tenantsHandler) {
        return tenantsHandler();
      }
      const idSet = new Set(tenantIds);
      return {
        data: tenants.filter(
          (t) => t.property_id === propertyId && idSet.has(t.id)
        ),
        error: null,
      };
    },
    async listFinancialAuditLogsForPayment(propertyId, paymentId, allocationIds) {
      calls.paymentAuditQueries += 1;
      if (paymentAuditHandler) {
        return paymentAuditHandler();
      }
      const allocSet = new Set(allocationIds);
      const matching = auditLogs.filter(
        (row) =>
          row.property_id === propertyId &&
          (row.payment_id === paymentId ||
            (row.payment_allocation_id !== null &&
              allocSet.has(row.payment_allocation_id)))
      );
      return { data: sortAuditRowsDesc(matching), error: null };
    },
    async listFinancialAuditLogsForProperty(propertyId, options) {
      calls.propertyAuditQueries.push({
        propertyId,
        limit: options.limit,
        category: options.category,
        cursor: options.cursor ?? null,
      });

      const defaultImpl = () => {
        const category = options.category ?? 'all';
        const allowedTypes = new Set(getEntityTypesForAuditCategory(category));
        const cursor = options.cursor ?? null;

        let filtered = auditLogs.filter(
          (row) =>
            row.property_id === propertyId && allowedTypes.has(row.entity_type)
        );
        filtered = sortAuditRowsDesc(filtered);

        if (cursor) {
          const cursorMs = Date.parse(cursor.createdAt);
          filtered = filtered.filter((row) => {
            const rowMs = Date.parse(row.created_at);
            if (Number.isFinite(rowMs) && Number.isFinite(cursorMs)) {
              if (rowMs < cursorMs) {
                return true;
              }
              if (rowMs > cursorMs) {
                return false;
              }
              return row.id < cursor.id;
            }
            if (row.created_at < cursor.createdAt) {
              return true;
            }
            if (row.created_at > cursor.createdAt) {
              return false;
            }
            return row.id < cursor.id;
          });
        }

        return {
          data: filtered.slice(0, options.limit),
          error: null,
        };
      };

      if (propertyAuditHandler) {
        return propertyAuditHandler(propertyId, options, defaultImpl);
      }
      return defaultImpl();
    },
    async recordRentPayment() {
      return { data: PAY_1, error: null };
    },
    async allocatePaymentToPeriod() {
      return { data: ALLOC_1, error: null };
    },
    async reversePaymentAllocation() {
      return { error: null };
    },
    async reverseRentPayment(payload) {
      const target = payments.find((p) => p.id === payload.paymentId);
      if (target) {
        target.status = 'reversed';
        target.reversal_reason = payload.reversalReason;
        target.reversed_at = '2026-10-08T09:00:00Z';
      }
      return { error: null };
    },
    async recordReplacementPayment() {
      return { data: PAY_2, error: null };
    },
  };

  return {
    client,
    auditLogs,
    payments,
    calls,
    setPropertyAuditHandler(fn: typeof propertyAuditHandler) {
      propertyAuditHandler = fn;
    },
    setPaymentAuditHandler(fn: typeof paymentAuditHandler) {
      paymentAuditHandler = fn;
    },
    setMethodsHandler(fn: typeof methodsHandler) {
      methodsHandler = fn;
    },
    setTenantsHandler(fn: typeof tenantsHandler) {
      tenantsHandler = fn;
    },
    setPeriodsHandler(fn: typeof periodsHandler) {
      periodsHandler = fn;
    },
  };
}

function createOwnerController(
  client: PaymentDbClientLike,
  options?: {
    propertyId?: string | null;
    userId?: string | null;
    role?: 'owner' | 'warden' | null;
    propertyStatus?: 'active' | 'archived' | null;
    pageSize?: number;
  }
) {
  const controller = createPaymentController({
    resolveClient: () => ({ ok: true, client }),
    pageSize: options?.pageSize ?? 25,
  });
  controller.syncAccess({
    userId: options?.userId === undefined ? USER_OWNER : options.userId,
    activePropertyId:
      options?.propertyId === undefined ? PROP_1 : options.propertyId,
    activeRole: options?.role === undefined ? 'owner' : options.role,
    propertyStatus:
      options?.propertyStatus === undefined
        ? 'active'
        : options.propertyStatus,
    isAccessResolving: false,
  });
  return controller;
}

describe('Stage 11C-D-D-B — Financial Audit Data Layer & Sanitization', () => {
  it('1. Owner loads property-wide audit history across multiple residents, stays, and all entity types', async () => {
    const db = createAuditMockDb({
      tenants: [
        makeTenantRow({ id: TENANT_1, full_name: 'Aarav Sharma' }),
        makeTenantRow({ id: TENANT_2, full_name: 'Priya Nair' }),
      ],
      periods: [
        makeBillingPeriodRow({
          id: PER_1,
          period_start: '2026-10-01',
          period_end_exclusive: '2026-11-01',
        }),
        makeBillingPeriodRow({
          id: PER_2,
          tenant_id: TENANT_2,
          stay_id: STAY_2,
          period_start: '2026-11-01',
          period_end_exclusive: '2026-12-01',
        }),
      ],
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          entity_type: 'payment',
          entity_id: PAY_1,
          payment_id: PAY_1,
          tenant_id: TENANT_1,
          stay_id: STAY_1,
          action: 'payment_recorded',
          amount_paise: 850000,
          created_at: '2026-10-05T10:30:00Z',
          after_data: {
            amount_paise: 850000,
            payment_method_code: 'upi',
            supersedes_payment_id: null,
          },
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(2),
          entity_type: 'payment_allocation',
          entity_id: ALLOC_1,
          payment_allocation_id: ALLOC_1,
          billing_period_id: PER_1,
          tenant_id: TENANT_1,
          stay_id: STAY_1,
          action: 'allocation_created',
          amount_paise: 850000,
          created_at: '2026-10-05T10:31:00Z',
          after_data: {
            amount_paise: 850000,
            billing_period_id: PER_1,
          },
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(3),
          entity_type: 'security_deposit',
          entity_id: DEP_1,
          security_deposit_id: DEP_1,
          tenant_id: TENANT_2,
          stay_id: STAY_2,
          action: 'deposit_created',
          amount_paise: 1500000,
          created_at: '2026-10-06T09:00:00Z',
          after_data: {
            expected_amount_paise: 1500000,
            notes: 'Move-in deposit',
          },
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(4),
          entity_type: 'security_deposit_transaction',
          entity_id: DEP_TX_1,
          security_deposit_transaction_id: DEP_TX_1,
          tenant_id: TENANT_2,
          stay_id: STAY_2,
          action: 'deposit_receipt_recorded',
          amount_paise: 1500000,
          created_at: '2026-10-06T09:15:00Z',
          after_data: {
            amount_paise: 1500000,
            transaction_type: 'receipt',
            payment_method_code: 'bank_transfer',
          },
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(5),
          entity_type: 'billing_period',
          entity_id: PER_2,
          billing_period_id: PER_2,
          tenant_id: TENANT_2,
          stay_id: STAY_2,
          action: 'billing_period_calculated',
          amount_paise: 900000,
          created_at: '2026-10-07T04:00:00Z',
          after_data: {
            calculated_amount_paise: 900000,
            period_start: '2026-11-01',
            period_end_exclusive: '2026-12-01',
          },
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(99),
          property_id: PROP_2,
          entity_type: 'payment',
          action: 'payment_recorded',
          amount_paise: 999900,
          created_at: '2026-10-08T10:00:00Z',
        }),
      ],
    });

    const controller = createOwnerController(db.client);
    const res = await controller.loadPropertyAuditHistory();
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.data.loadStatus, 'ready');
    assert.equal(res.data.items.length, 5);
    assert.deepEqual(
      res.data.items.map((item) => item.action),
      [
        'billing_period_calculated',
        'deposit_receipt_recorded',
        'deposit_created',
        'allocation_created',
        'payment_recorded',
      ]
    );
    assert.equal(res.data.items[0].tenantName, 'Priya Nair');
    assert.equal(res.data.items[1].methodLabel, 'Bank Transfer');
    assert.equal(res.data.items[3].periodRangeLabel, '01 Oct 2026 → 01 Nov 2026');
    assert.equal(res.data.items[4].tenantName, 'Aarav Sharma');
    assert.equal(res.data.items[4].methodLabel, 'UPI');
    assert.equal(res.data.hasMore, false);
    assert.equal(res.data.nextCursor, null);
    controller.dispose();
  });

  it('2. Warden receives deterministic permission denial with zero financial_audit_logs queries and role demotion clears state', async () => {
    const db = createAuditMockDb({
      auditLogs: [makeAuditSummaryRow({ id: auditRowUuid(1) })],
    });

    const wardenCtrl = createOwnerController(db.client, {
      userId: USER_WARDEN,
      role: 'warden',
    });

    const r1 = await wardenCtrl.loadPropertyAuditHistory();
    const r2 = await wardenCtrl.refreshPropertyAuditHistory();
    const r3 = await wardenCtrl.loadMorePropertyAuditHistory();

    assert.equal(r1.ok, false);
    assert.equal(r2.ok, false);
    assert.equal(r3.ok, false);
    if (!r1.ok) assert.equal(r1.category, 'permission');
    if (!r2.ok) assert.equal(r2.category, 'permission');
    if (!r3.ok) assert.equal(r3.category, 'permission');
    assert.equal(db.calls.propertyAuditQueries.length, 0);
    wardenCtrl.dispose();

    // Now test owner -> warden demotion clears loaded audit items
    const demoteCtrl = createOwnerController(db.client, { role: 'owner' });
    const loaded = await demoteCtrl.loadPropertyAuditHistory();
    assert.equal(loaded.ok, true);
    assert.equal(demoteCtrl.getSnapshot().auditHistory.items.length, 1);

    demoteCtrl.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const afterDemote = demoteCtrl.getSnapshot().auditHistory;
    assert.equal(afterDemote.loadStatus, 'idle');
    assert.equal(afterDemote.items.length, 0);
    assert.equal(afterDemote.propertyId, null);
    assert.equal(afterDemote.nextCursor, null);
    demoteCtrl.dispose();
  });

  it('3. Inactive/archived property receives deterministic permission denial with zero audit queries', async () => {
    const db = createAuditMockDb({
      auditLogs: [makeAuditSummaryRow({ id: auditRowUuid(1) })],
    });

    const ctrl = createOwnerController(db.client, {
      role: 'owner',
      propertyStatus: 'archived',
    });

    const r1 = await ctrl.loadPropertyAuditHistory();
    const r2 = await ctrl.refreshPropertyAuditHistory();
    assert.equal(r1.ok, false);
    assert.equal(r2.ok, false);
    if (!r1.ok) {
      assert.equal(r1.category, 'permission');
      assert.match(r1.error, /active properties/i);
    }
    assert.equal(db.calls.propertyAuditQueries.length, 0);

    // Owner active -> archived transition clears loaded audit history
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const okRes = await ctrl.loadPropertyAuditHistory();
    assert.equal(okRes.ok, true);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);

    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'idle');
    ctrl.dispose();
  });

  it('4. Category filtering maps cleanly to entity types and resets items/cursor across filter changes', async () => {
    assert.deepEqual(getEntityTypesForAuditCategory('all'), [
      'payment',
      'payment_allocation',
      'security_deposit',
      'security_deposit_transaction',
      'billing_period',
    ]);
    assert.deepEqual(getEntityTypesForAuditCategory('payments'), ['payment']);
    assert.deepEqual(getEntityTypesForAuditCategory('allocations'), [
      'payment_allocation',
    ]);
    assert.deepEqual(getEntityTypesForAuditCategory('deposits'), [
      'security_deposit',
      'security_deposit_transaction',
    ]);
    assert.deepEqual(getEntityTypesForAuditCategory('billing'), [
      'billing_period',
    ]);

    const db = createAuditMockDb({
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          entity_type: 'payment',
          action: 'payment_recorded',
          created_at: '2026-10-01T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(2),
          entity_type: 'payment_allocation',
          action: 'allocation_created',
          created_at: '2026-10-02T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(3),
          entity_type: 'security_deposit',
          action: 'deposit_created',
          created_at: '2026-10-03T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(4),
          entity_type: 'security_deposit_transaction',
          action: 'deposit_refund_recorded',
          created_at: '2026-10-04T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(5),
          entity_type: 'billing_period',
          action: 'billing_period_calculated',
          created_at: '2026-10-05T10:00:00Z',
        }),
      ],
    });

    const ctrl = createOwnerController(db.client, { pageSize: 1 });
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'deposits' });
    let snap = ctrl.getSnapshot().auditHistory;
    assert.equal(snap.categoryFilter, 'deposits');
    assert.equal(snap.items.length, 1);
    assert.equal(snap.hasMore, true);
    assert.ok(snap.nextCursor !== null);
    assert.equal(snap.items[0].category, 'deposits');

    // Switching filter to billing must clear cursor and load only billing events
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'billing' });
    snap = ctrl.getSnapshot().auditHistory;
    assert.equal(snap.categoryFilter, 'billing');
    assert.equal(snap.items.length, 1);
    assert.equal(snap.hasMore, false);
    assert.equal(snap.nextCursor, null);
    assert.equal(snap.items[0].entityType, 'billing_period');
    ctrl.dispose();
  });

  it('5. Replacement payment recorded and reversed events are distinguished via after_data.supersedes_payment_id', () => {
    const replacementRecorded = sanitizeFinancialAuditLogRow(
      makeAuditSummaryRow({
        entity_type: 'payment',
        action: 'payment_recorded',
        amount_paise: 900000,
        after_data: {
          amount_paise: 900000,
          payment_method_code: 'bank_transfer',
          supersedes_payment_id: SECRET_SUPERSEDES_UUID,
        },
      })
    );
    assert.equal(replacementRecorded.isReplacementPayment, true);
    assert.equal(replacementRecorded.title, 'Replacement Payment Recorded');
    assert.match(replacementRecorded.description, /replacement rent payment/i);

    const replacementReversed = sanitizeFinancialAuditLogRow(
      makeAuditSummaryRow({
        entity_type: 'payment',
        action: 'payment_reversed',
        amount_paise: 900000,
        reason: 'Wrong amount entered',
        after_data: {
          amount_paise: 900000,
          payment_method_code: 'upi',
          supersedes_payment_id: SECRET_SUPERSEDES_UUID,
        },
      })
    );
    assert.equal(replacementReversed.isReplacementPayment, true);
    assert.equal(replacementReversed.title, 'Replacement Payment Reversed');
    assert.equal(replacementReversed.reasonSummary, 'Wrong amount entered');

    const regularPayment = sanitizeFinancialAuditLogRow(
      makeAuditSummaryRow({
        entity_type: 'payment',
        action: 'payment_recorded',
        amount_paise: 850000,
        after_data: {
          amount_paise: 850000,
          payment_method_code: 'cash',
          supersedes_payment_id: null,
        },
      })
    );
    assert.equal(regularPayment.isReplacementPayment, false);
    assert.equal(regularPayment.title, 'Rent Payment Recorded');
  });

  it('6. All 14 existing audit actions render non-empty human-readable title, description, IST label, and Owner actor', () => {
    const actionToEntity: Record<FinancialAuditAction, FinancialAuditEntityType> = {
      payment_recorded: 'payment',
      payment_reversed: 'payment',
      allocation_created: 'payment_allocation',
      allocation_reconciled: 'payment_allocation',
      allocation_reversed: 'payment_allocation',
      allocation_reconciliation_reversed: 'payment_allocation',
      deposit_created: 'security_deposit',
      deposit_settled: 'security_deposit',
      deposit_receipt_recorded: 'security_deposit_transaction',
      deposit_deduction_recorded: 'security_deposit_transaction',
      deposit_refund_recorded: 'security_deposit_transaction',
      deposit_transaction_reversed: 'security_deposit_transaction',
      billing_period_calculated: 'billing_period',
      billing_period_superseded: 'billing_period',
    };

    assert.equal(FINANCIAL_AUDIT_ACTIONS.length, 14);
    assert.equal(FINANCIAL_AUDIT_ENTITY_TYPES.length, 5);

    const seenTitles = new Set<string>();
    for (const action of FINANCIAL_AUDIT_ACTIONS) {
      const entityType = actionToEntity[action];
      const item = sanitizeFinancialAuditLogRow(
        makeAuditSummaryRow({
          entity_type: entityType,
          action,
          amount_paise: 500000,
          after_data: {
            amount_paise: 500000,
            expected_amount_paise: 500000,
            calculated_amount_paise: 500000,
            payment_method_code: 'upi',
            period_start: '2026-10-01',
            period_end_exclusive: '2026-11-01',
            transaction_type:
              action === 'deposit_transaction_reversed' ? 'refund' : 'receipt',
          },
        })
      );

      assert.ok(item.title.trim().length > 0, `Missing title for ${action}`);
      assert.ok(
        item.description.trim().length > 0,
        `Missing description for ${action}`
      );
      assert.notEqual(item.timestampIstLabel, '—');
      assert.equal(item.actorLabel, 'Owner');
      assert.ok(!seenTitles.has(item.title), `Duplicate title for ${action}`);
      seenTitles.add(item.title);
    }
  });

  it('7. formatIndianDateTimeIst formats UTC and offset timestamps in Asia/Kolkata IST and rejects invalid inputs', () => {
    const utcFormatted = formatIndianDateTimeIst('2026-10-05T10:30:00Z');
    // 10:30 UTC == 16:00 (04:00 PM) IST
    assert.match(utcFormatted, /05 Oct 2026/);
    assert.match(utcFormatted, /4:00\s*pm/i);
    assert.match(utcFormatted, /IST$/);

    const midnightRollover = formatIndianDateTimeIst('2026-10-05T20:15:00Z');
    // 20:15 UTC == 01:45 AM IST on 06 Oct 2026
    assert.match(midnightRollover, /06 Oct 2026/);
    assert.match(midnightRollover, /1:45\s*am/i);

    assert.equal(formatIndianDateTimeIst(''), '—');
    assert.equal(formatIndianDateTimeIst(null), '—');
    assert.equal(formatIndianDateTimeIst(undefined), '—');
    assert.equal(formatIndianDateTimeIst('not-a-timestamp'), '—');
  });

  it('8. Keyset pagination advances cleanly across multiple pages including tied created_at timestamps', async () => {
    const tiedTs = '2026-10-05T12:00:00Z';
    const logs = [
      makeAuditSummaryRow({
        id: auditRowUuid(5),
        created_at: '2026-10-06T09:00:00Z',
        action: 'payment_recorded',
      }),
      makeAuditSummaryRow({
        id: auditRowUuid(4),
        created_at: tiedTs,
        action: 'allocation_created',
        entity_type: 'payment_allocation',
      }),
      makeAuditSummaryRow({
        id: auditRowUuid(3),
        created_at: tiedTs,
        action: 'deposit_created',
        entity_type: 'security_deposit',
      }),
      makeAuditSummaryRow({
        id: auditRowUuid(2),
        created_at: tiedTs,
        action: 'deposit_receipt_recorded',
        entity_type: 'security_deposit_transaction',
      }),
      makeAuditSummaryRow({
        id: auditRowUuid(1),
        created_at: '2026-10-04T08:00:00Z',
        action: 'billing_period_calculated',
        entity_type: 'billing_period',
      }),
    ];

    const db = createAuditMockDb({ auditLogs: logs });
    const ctrl = createOwnerController(db.client, { pageSize: 2 });

    const p1 = await ctrl.loadPropertyAuditHistory();
    assert.equal(p1.ok, true);
    if (!p1.ok) return;
    assert.deepEqual(
      p1.data.items.map((i) => i.id),
      [auditRowUuid(5), auditRowUuid(4)]
    );
    assert.equal(p1.data.hasMore, true);
    assert.deepEqual(p1.data.nextCursor, {
      createdAt: tiedTs,
      id: auditRowUuid(4),
    });

    const p2 = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(p2.ok, true);
    if (!p2.ok) return;
    assert.deepEqual(
      p2.data.items.map((i) => i.id),
      [auditRowUuid(5), auditRowUuid(4), auditRowUuid(3), auditRowUuid(2)]
    );
    assert.equal(p2.data.hasMore, true);

    const p3 = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(p3.ok, true);
    if (!p3.ok) return;
    assert.deepEqual(
      p3.data.items.map((i) => i.id),
      [
        auditRowUuid(5),
        auditRowUuid(4),
        auditRowUuid(3),
        auditRowUuid(2),
        auditRowUuid(1),
      ]
    );
    assert.equal(p3.data.hasMore, false);
    assert.equal(p3.data.nextCursor, null);
    ctrl.dispose();
  });

  it('9. Concurrent newer audit insertions between page 1 and page 2 do not skip or duplicate rows', async () => {
    const db = createAuditMockDb({
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(4),
          created_at: '2026-10-05T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(3),
          created_at: '2026-10-04T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(2),
          created_at: '2026-10-03T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          created_at: '2026-10-02T10:00:00Z',
        }),
      ],
    });

    const ctrl = createOwnerController(db.client, { pageSize: 2 });
    const p1 = await ctrl.loadPropertyAuditHistory();
    assert.equal(p1.ok, true);
    assert.deepEqual(
      ctrl.getSnapshot().auditHistory.items.map((i) => i.id),
      [auditRowUuid(4), auditRowUuid(3)]
    );

    // Insert 2 brand-new events newer than Page 1 before Page 2 is fetched
    db.auditLogs.push(
      makeAuditSummaryRow({
        id: auditRowUuid(10),
        created_at: '2026-10-06T12:00:00Z',
      }),
      makeAuditSummaryRow({
        id: auditRowUuid(11),
        created_at: '2026-10-07T12:00:00Z',
      })
    );

    const p2 = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(p2.ok, true);
    assert.deepEqual(
      ctrl.getSnapshot().auditHistory.items.map((i) => i.id),
      [auditRowUuid(4), auditRowUuid(3), auditRowUuid(2), auditRowUuid(1)]
    );
    ctrl.dispose();
  });

  it('10. loadMorePropertyAuditHistory failure preserves already-loaded items and sets loadErrorSource = load_more', async () => {
    const db = createAuditMockDb({
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(3),
          created_at: '2026-10-05T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(2),
          created_at: '2026-10-04T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          created_at: '2026-10-03T10:00:00Z',
        }),
      ],
    });

    const ctrl = createOwnerController(db.client, { pageSize: 2 });
    await ctrl.loadPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);
    const savedCursor = ctrl.getSnapshot().auditHistory.nextCursor;

    db.setPropertyAuditHandler(async () => ({
      data: null,
      error: { message: 'network timeout', code: '57014' },
    }));

    const failedMore = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(failedMore.ok, false);

    const snap = ctrl.getSnapshot().auditHistory;
    assert.equal(snap.loadStatus, 'ready');
    assert.equal(snap.isLoadingMore, false);
    assert.equal(snap.loadErrorSource, 'load_more');
    assert.ok(snap.loadError && snap.loadError.length > 0);
    assert.deepEqual(
      snap.items.map((i) => i.id),
      [auditRowUuid(3), auditRowUuid(2)]
    );
    assert.deepEqual(snap.nextCursor, savedCursor);
    ctrl.dispose();
  });

  it('11. Duplicate concurrent loadMorePropertyAuditHistory calls trigger only one DB query', async () => {
    const db = createAuditMockDb({
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(4),
          created_at: '2026-10-05T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(3),
          created_at: '2026-10-04T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(2),
          created_at: '2026-10-03T10:00:00Z',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          created_at: '2026-10-02T10:00:00Z',
        }),
      ],
    });

    const ctrl = createOwnerController(db.client, { pageSize: 2 });
    await ctrl.loadPropertyAuditHistory();
    const callsBefore = db.calls.propertyAuditQueries.length;

    let releaseSecondPage!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSecondPage = resolve;
    });
    db.setPropertyAuditHandler(async (_propId, _opts, defaultImpl) => {
      await gate;
      return defaultImpl();
    });

    const pA = ctrl.loadMorePropertyAuditHistory();
    const pB = ctrl.loadMorePropertyAuditHistory();
    await Promise.resolve();
    releaseSecondPage();
    await Promise.all([pA, pB]);

    assert.equal(db.calls.propertyAuditQueries.length - callsBefore, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 4);
    ctrl.dispose();
  });

  it('12. Invalid or forged keyset cursors are rejected before PostgREST .or() interpolation', async () => {
    const orCalls: string[] = [];
    const fakeSupabase = {
      from() {
        const builder = {
          select() {
            return builder;
          },
          eq() {
            return builder;
          },
          in() {
            return builder;
          },
          or(expr: string) {
            orCalls.push(expr);
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return Promise.resolve({ data: [], error: null });
          },
        };
        return builder;
      },
      rpc() {
        return Promise.resolve({ data: null, error: null });
      },
    } as unknown as TypedSupabaseClient;

    const adapter = createPaymentDbClientFromSupabase(fakeSupabase);
    const badCursors: { createdAt: string; id: string }[] = [
      {
        createdAt: '2026-10-01T00:00:00Z),or(property_id.neq.0',
        id: auditRowUuid(1),
      },
      {
        createdAt: '2026-10-01 00:00:00Z',
        id: auditRowUuid(1),
      },
      {
        createdAt: '2026-02-30T00:00:00Z',
        id: auditRowUuid(1),
      },
      {
        createdAt: '2026-10-01T00:00:00Z',
        id: 'not-a-uuid,property_id.eq.all',
      },
    ];

    for (const bad of badCursors) {
      assert.equal(validateAuditCursor(bad).ok, false);
      const res = await adapter.listFinancialAuditLogsForProperty(PROP_1, {
        limit: 26,
        category: 'all',
        cursor: bad,
      });
      assert.equal(res.data, null);
      assert.ok(res.error !== null);
      await assert.rejects(() =>
        fetchPropertyAuditHistoryPage(adapter, PROP_1, {
          limit: 25,
          cursor: bad,
        })
      );
    }

    assert.equal(orCalls.length, 0);
  });

  it('13. Supabase adapter excludes transaction_xid/correlation_id/actor_id, filters property_id, and uses keyset limit without offset', async () => {
    const recordedSelects: {
      table: string;
      columns: string;
      eqs: [string, unknown][];
      ins: [string, unknown[]][];
      ors: string[];
      orders: [string, boolean][];
      limit: number | null;
      rangeCalled: boolean;
    }[] = [];

    const fakeSupabase = {
      from(table: string) {
        const entry = {
          table,
          columns: '',
          eqs: [] as [string, unknown][],
          ins: [] as [string, unknown[]][],
          ors: [] as string[],
          orders: [] as [string, boolean][],
          limit: null as number | null,
          rangeCalled: false,
        };
        const builder = {
          select(cols: string) {
            entry.columns = cols;
            recordedSelects.push(entry);
            return builder;
          },
          eq(col: string, val: unknown) {
            entry.eqs.push([col, val]);
            return builder;
          },
          in(col: string, vals: unknown[]) {
            entry.ins.push([col, vals]);
            return builder;
          },
          or(expr: string) {
            entry.ors.push(expr);
            return builder;
          },
          order(col: string, opts?: { ascending?: boolean }) {
            entry.orders.push([col, Boolean(opts?.ascending)]);
            return builder;
          },
          range() {
            entry.rangeCalled = true;
            return builder;
          },
          limit(n: number) {
            entry.limit = n;
            return Promise.resolve({ data: [], error: null });
          },
        };
        return builder;
      },
      rpc() {
        return Promise.resolve({ data: null, error: null });
      },
    } as unknown as TypedSupabaseClient;

    const adapter = createPaymentDbClientFromSupabase(fakeSupabase);
    await adapter.listFinancialAuditLogsForProperty(PROP_1, {
      limit: 26,
      category: 'payments',
      cursor: {
        createdAt: '2026-10-05T10:30:00Z',
        id: auditRowUuid(9),
      },
    });
    await adapter.listFinancialAuditLogsForPayment(PROP_1, PAY_1, [ALLOC_1]);

    assert.equal(recordedSelects.length, 3);
    for (const q of recordedSelects) {
      assert.equal(q.table, 'financial_audit_logs');
      assert.equal(q.rangeCalled, false);
      assert.ok(!q.columns.includes('transaction_xid'));
      assert.ok(!q.columns.includes('correlation_id'));
      assert.ok(!q.columns.includes('actor_id'));
      assert.ok(
        q.eqs.some(([col, val]) => col === 'property_id' && val === PROP_1)
      );
      assert.deepEqual(q.orders, [
        ['created_at', false],
        ['id', false],
      ]);
    }

    const propQuery = recordedSelects[0];
    assert.equal(propQuery.limit, 26);
    assert.deepEqual(propQuery.ins, [['entity_type', ['payment']]]);
    assert.equal(
      propQuery.ors[0],
      `created_at.lt.2026-10-05T10:30:00Z,and(created_at.eq.2026-10-05T10:30:00Z,id.lt.${auditRowUuid(9)})`
    );
  });

  it('14. Sanitized items exclude internal xid, correlation, actor UUIDs, idempotency secrets, signatures, and raw snapshots', async () => {
    const db = createAuditMockDb({
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          entity_type: 'payment',
          action: 'payment_recorded',
          before_data: {
            correlation_id: 'corr-secret-1',
            transaction_xid: 'xid-secret-1',
            actor_id: SECRET_ACTOR_UUID,
          },
          after_data: {
            amount_paise: 850000,
            payment_method_code: 'upi',
            idempotency_key: SECRET_IDEMPOTENCY_KEY,
            idempotency_request_hash: SECRET_IDEMPOTENCY_HASH,
            recorded_by: SECRET_ACTOR_UUID,
            reversed_by: SECRET_ACTOR_UUID,
            created_by: SECRET_ACTOR_UUID,
            settled_by: SECRET_ACTOR_UUID,
            supersedes_payment_id: SECRET_SUPERSEDES_UUID,
            signature: SECRET_SIGNATURE,
            property_id: PROP_1,
            stay_id: STAY_1,
            tenant_id: TENANT_1,
            payment_id: PAY_1,
          },
        }),
      ],
    });

    const page = await fetchPropertyAuditHistoryPage(db.client, PROP_1, {
      limit: 25,
    });
    assert.equal(page.items.length, 1);

    const item = page.items[0];
    const serialized = JSON.stringify(item);

    const forbiddenPatterns = [
      'transactionXid',
      'correlationId',
      'actorId',
      'transaction_xid',
      'correlation_id',
      'actor_id',
      'idempotency_key',
      'idempotency_request_hash',
      'recorded_by',
      'reversed_by',
      'created_by',
      'settled_by',
      'beforeData',
      'afterData',
      'before_data',
      'after_data',
      SECRET_IDEMPOTENCY_KEY,
      SECRET_IDEMPOTENCY_HASH,
      SECRET_ACTOR_UUID,
      SECRET_SIGNATURE,
      PROP_1,
      STAY_1,
      TENANT_1,
      PAY_1,
      SECRET_SUPERSEDES_UUID,
    ];

    for (const token of forbiddenPatterns) {
      assert.ok(
        !serialized.includes(token),
        `Sanitized audit item unexpectedly exposed "${token}"`
      );
    }

    assert.equal(item.id, auditRowUuid(1));
    assert.equal(item.actorLabel, 'Owner');
    assert.equal(item.isReplacementPayment, true);
  });

  it('15. Malformed, null, array, or partial before_data/after_data snapshots degrade safely', () => {
    const weirdPayloads: (Json | null)[] = [
      null,
      [],
      ['unexpected', 123],
      'raw-string-snapshot',
      42,
      true,
      {
        amount_paise: 'not-a-number',
        payment_method_code: 999,
        supersedes_payment_id: 'not-a-uuid',
        reversal_reason: '   \u0000\u0007   ',
        period_start: 'invalid-date',
        period_end_exclusive: '2026-02-31',
      },
    ];

    for (const payload of weirdPayloads) {
      const sanitized = sanitizeFinancialAuditLogRows([
        makeAuditSummaryRow({
          entity_type: 'billing_period',
          action: 'billing_period_calculated',
          amount_paise: null,
          reason: null,
          billing_period_id: null,
          before_data: payload,
          after_data: payload,
        }),
      ]);

      assert.equal(sanitized.length, 1);
      assert.equal(sanitized[0].amountPaise, null);
      assert.equal(sanitized[0].reasonSummary, null);
      assert.equal(sanitized[0].periodRangeLabel, null);
      assert.equal(sanitized[0].isReplacementPayment, false);
      assert.ok(sanitized[0].title.length > 0);
      assert.ok(sanitized[0].description.length > 0);
    }
  });

  it('16. Enrichment failures (payment_methods, tenants, billing_periods) do not fail audit history load', async () => {
    const db = createAuditMockDb({
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          entity_type: 'payment_allocation',
          entity_id: ALLOC_1,
          billing_period_id: PER_1,
          action: 'allocation_created',
          amount_paise: 500000,
          after_data: {
            amount_paise: 500000,
            billing_period_id: PER_1,
          },
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(2),
          entity_type: 'payment',
          entity_id: PAY_1,
          action: 'payment_recorded',
          amount_paise: 500000,
          after_data: {
            amount_paise: 500000,
            payment_method_code: 'bank_transfer',
          },
        }),
      ],
    });

    db.setMethodsHandler(async () => {
      throw new Error('methods table temporary failure');
    });
    db.setTenantsHandler(async () => ({
      data: null,
      error: { message: 'tenants temporary failure' },
    }));
    db.setPeriodsHandler(async () => {
      throw new Error('periods temporary failure');
    });

    const ctrl = createOwnerController(db.client);
    const res = await ctrl.loadPropertyAuditHistory();
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.data.loadStatus, 'ready');
    assert.equal(res.data.items.length, 2);
    assert.equal(res.data.items[0].tenantName, 'Resident');
    assert.equal(res.data.items[0].methodLabel, 'Bank Transfer');
    assert.equal(res.data.items[1].tenantName, 'Resident');
    assert.equal(res.data.items[1].periodRangeLabel, null);
    ctrl.dispose();
  });

  it('17. Property/user switching, stale async discard, and PaymentProviderBase context wiring', async () => {
    const db = createAuditMockDb({
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          property_id: PROP_1,
          action: 'payment_recorded',
        }),
        makeAuditSummaryRow({
          id: auditRowUuid(2),
          property_id: PROP_2,
          action: 'deposit_created',
          entity_type: 'security_deposit',
        }),
      ],
    });

    const ctrl = createOwnerController(db.client, { propertyId: PROP_1 });
    let releaseProp1Load!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseProp1Load = resolve;
    });
    db.setPropertyAuditHandler(async (_propId, _opts, defaultImpl) => {
      await gate;
      return defaultImpl();
    });

    const staleLoad = ctrl.loadPropertyAuditHistory();
    await Promise.resolve();

    // Switch active property mid-flight
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'idle');

    // Clear handler and load PROP_2
    db.setPropertyAuditHandler(null);
    const prop2Res = await ctrl.loadPropertyAuditHistory();
    assert.equal(prop2Res.ok, true);
    assert.equal(
      ctrl.getSnapshot().auditHistory.items[0].id,
      auditRowUuid(2)
    );

    // Late PROP_1 response resolves and must be ignored
    releaseProp1Load();
    const staleResult = await staleLoad;
    assert.equal(staleResult.ok, false);
    assert.equal(ctrl.getSnapshot().auditHistory.propertyId, PROP_2);
    assert.equal(
      ctrl.getSnapshot().auditHistory.items[0].id,
      auditRowUuid(2)
    );

    // User switch clears audit state
    ctrl.syncAccess({
      userId: USER_OWNER_2,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'idle');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);
    ctrl.dispose();

    // React Context wiring check
    let capturedContext: PaymentContextValue | null = null;
    function Consumer() {
      capturedContext = usePayments();
      return React.createElement('div', null, capturedContext.auditHistory.loadStatus);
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
          resolveClient: () => ({ ok: true as const, client: db.client }),
        },
        React.createElement(Consumer)
      )
    );

    assert.equal(html, '<div>idle</div>');
    assert.ok(capturedContext !== null);
    assert.equal(
      typeof (capturedContext as PaymentContextValue).loadPropertyAuditHistory,
      'function'
    );
    assert.equal(
      typeof (capturedContext as PaymentContextValue).refreshPropertyAuditHistory,
      'function'
    );
    assert.equal(
      typeof (capturedContext as PaymentContextValue).loadMorePropertyAuditHistory,
      'function'
    );
    assert.equal(
      typeof (capturedContext as PaymentContextValue).clearPropertyAuditHistory,
      'function'
    );
  });

  it('18. Payment-detail audit logs are sanitized cleanly, screen avoids raw audit fields, and refreshLoadedViewsSafe is conditional', async () => {
    const db = createAuditMockDb({
      payments: [makePaymentRow({ id: PAY_1 }), makePaymentRow({ id: PAY_2 })],
      auditLogs: [
        makeAuditSummaryRow({
          id: auditRowUuid(1),
          entity_type: 'payment',
          entity_id: PAY_1,
          payment_id: PAY_1,
          action: 'payment_recorded',
          after_data: {
            amount_paise: 850000,
            payment_method_code: 'upi',
            idempotency_key: SECRET_IDEMPOTENCY_KEY,
            recorded_by: SECRET_ACTOR_UUID,
          },
        }),
      ],
    });

    const ownerBundle = await fetchPaymentDetailBundle(db.client, PROP_1, PAY_1, {
      canViewAuditLogs: true,
    });
    assert.ok(ownerBundle !== null);
    assert.equal(ownerBundle.auditState.status, 'loaded');
    assert.equal(ownerBundle.auditState.entries.length, 1);
    assert.equal(ownerBundle.auditState.entries[0].title, 'Rent Payment Recorded');
    assert.equal(ownerBundle.auditState.entries[0].actorLabel, 'Owner');

    const bundleSerialized = JSON.stringify(ownerBundle.auditState.entries);
    assert.ok(!bundleSerialized.includes(SECRET_IDEMPOTENCY_KEY));
    assert.ok(!bundleSerialized.includes(SECRET_ACTOR_UUID));
    assert.ok(!bundleSerialized.includes('beforeData'));
    assert.ok(!bundleSerialized.includes('afterData'));

    // Warden detail bundle skips audit query completely
    const queriesBeforeWarden = db.calls.paymentAuditQueries;
    const wardenBundle = await fetchPaymentDetailBundle(db.client, PROP_1, PAY_1, {
      canViewAuditLogs: false,
    });
    assert.ok(wardenBundle !== null);
    assert.equal(wardenBundle.auditState.status, 'restricted');
    assert.equal(db.calls.paymentAuditQueries, queriesBeforeWarden);

    // Static check on payment detail screen
    const detailScreenPath = path.join(
      process.cwd(),
      'src/app/(app)/payments/[paymentId].tsx'
    );
    const detailScreenSource = fs.readFileSync(detailScreenPath, 'utf8');
    assert.ok(detailScreenSource.includes('entry.title'));
    assert.ok(detailScreenSource.includes('entry.timestampIstLabel'));
    assert.ok(!detailScreenSource.includes('entry.transactionXid'));
    assert.ok(!detailScreenSource.includes('entry.correlationId'));
    assert.ok(!detailScreenSource.includes('entry.beforeData'));
    assert.ok(!detailScreenSource.includes('entry.afterData'));

    // refreshLoadedViewsSafe skips audit queries while idle, and refreshes when loaded
    const ctrl = createOwnerController(db.client);
    const rev1 = await ctrl.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Duplicate entry',
    });
    assert.equal(rev1.ok, true);
    assert.equal(db.calls.propertyAuditQueries.length, 0);

    await ctrl.loadPropertyAuditHistory();
    const countAfterLoad = db.calls.propertyAuditQueries.length;
    const rev2 = await ctrl.reverseRentPayment({
      paymentId: PAY_2,
      reversalReason: 'Corrected entry',
    });
    assert.equal(rev2.ok, true);
    assert.equal(db.calls.propertyAuditQueries.length, countAfterLoad + 1);
    ctrl.dispose();
  });
});
