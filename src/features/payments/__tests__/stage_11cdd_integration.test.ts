/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import {
  evaluateRouteNavigation,
  type RoutingSnapshotInput,
} from '@/features/access/route-guards';
import { resolveAccessPermissions } from '@/features/access/permissions';
import type { AuthorizedProperty } from '@/features/access/types';
import { createAgreementController } from '@/features/agreements/agreement-controller';
import {
  AgreementProviderBase,
  useAgreements,
  type AgreementContextValue,
} from '@/features/agreements/agreement-context-core';
import type {
  AgreementDbClientLike,
  AgreementStayContextDbRow,
  AgreementTenantSummaryDbRow,
  RentAgreementDbRow,
  RentAgreementTermDbRow,
  RentBillingPeriodDbRow,
} from '@/features/agreements/types';
import { createChunkedSecureStorage } from '@/lib/supabase/chunked-storage';
import type {
  AuthSessionStorageAdapter,
  FinancialAuditEntityType,
  SecureStoreDriver,
  TypedSupabaseClient,
} from '@/lib/supabase/types';
import { APP_ROUTES, buildPaymentDetailRoute } from '@/types/navigation';

import {
  getEntityTypesForAuditCategory,
  sanitizeFinancialAuditLogRow,
} from '../audit-history';
import {
  buildAuditCardDisplayModel,
  canAccessAuditHistoryScreen,
  resolveAuditPaymentDetailRoute,
  type SanitizedAuditItemWithOptionalPaymentRef,
} from '../audit-ui-helpers';
import {
  PaymentProviderBase,
  usePayments,
  type PaymentContextValue,
} from '../payment-context-core';
import { createPaymentController } from '../payment-controller';
import { buildPendingRentPaymentStorageKey } from '../pending-payment-storage';
import { buildPendingReplacementPaymentStorageKey } from '../pending-replacement-storage';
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
  PaymentPostgrestErrorLike,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
} from '../types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_OWNER_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_PROP2 = '33333333-3333-4333-8333-333333333332';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const STAY_PROP2 = '44444444-4444-4444-8444-444444444442';
const BED_1 = '55555555-5555-4555-8555-555555555551';
const AGR_1 = '66666666-6666-4666-8666-666666666661';
const TERM_1 = '66666666-6666-4666-8666-666666666671';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PER_2 = '77777777-7777-4777-8777-777777777772';
const PER_3 = '77777777-7777-4777-8777-777777777773';
const PAY_1 = '88888888-8888-4888-8888-888888888801';
const PAY_2 = '88888888-8888-4888-8888-888888888802';
const PAY_PROP2 = '88888888-8888-4888-8888-888888888899';
const ALLOC_1 = '99999999-9999-4999-8999-999999999901';
const ALLOC_2 = '99999999-9999-4999-8999-999999999902';
const DEP_1 = 'c1111111-1111-4111-8111-111111111101';
const DEP_TX_1 = 'd1111111-1111-4111-8111-111111111101';

const SECRET_ACTOR_UUID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const SECRET_IDEMPOTENCY_KEY = 'secret-idempotency-key-11cddd';
const SECRET_IDEMPOTENCY_HASH = 'secret-idempotency-hash-11cddd';
const SECRET_SIGNATURE = 'secret-payload-signature-11cddd';
const SECRET_XID = 'xid-987654321';
const SECRET_CORRELATION = 'corr-123456789';

function auditUuid(index: number): string {
  return `a0000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}

function genUuid(prefix: string, index: number): string {
  return `${prefix}00000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}

function readWorkspaceFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

function createMemorySecureStorage(): {
  driver: SecureStoreDriver;
  storage: AuthSessionStorageAdapter;
  rawMap: Map<string, string>;
} {
  const rawMap = new Map<string, string>();
  const driver: SecureStoreDriver = {
    async isAvailableAsync() {
      return true;
    },
    async getItemAsync(key: string) {
      return rawMap.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      rawMap.set(key, value);
    },
    async deleteItemAsync(key: string) {
      rawMap.delete(key);
    },
  };
  return {
    driver,
    storage: createChunkedSecureStorage(driver),
    rawMap,
  };
}

async function flushHydration(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAuthorizedProperty(
  overrides: Partial<AuthorizedProperty> = {}
): AuthorizedProperty {
  return {
    id: PROP_1,
    name: 'Sunrise Residency',
    city: 'Bengaluru',
    state: 'Karnataka',
    status: 'active',
    role: 'owner',
    ownerUserId: USER_OWNER,
    currencyCode: 'INR',
    membershipId: null,
    membershipStatus: null,
    createdAt: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

function makeRoutingInput(
  overrides: Partial<RoutingSnapshotInput> = {}
): RoutingSnapshotInput {
  return {
    isAuthLoading: false,
    isAuthenticated: true,
    accessStatus: 'owner',
    activeRole: 'owner',
    onboardingStatus: 'completed',
    hasPendingToken: false,
    inactiveMembershipCount: 0,
    archivedPropertyCount: 0,
    ...overrides,
  };
}

function defaultMethods(): PaymentMethodDbRow[] {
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
    id: PAY_1,
    property_id: PROP_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    payment_date: '2026-10-05',
    amount_paise: 850000,
    payment_method_code: 'upi',
    reference: 'UTR-1001',
    notes: 'October rent',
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

function makeAllocationRow(
  overrides: Partial<PaymentAllocationDbRow> = {}
): PaymentAllocationDbRow {
  return {
    id: ALLOC_1,
    property_id: PROP_1,
    stay_id: STAY_1,
    tenant_id: TENANT_1,
    payment_id: PAY_1,
    billing_period_id: PER_1,
    amount_paise: 850000,
    allocation_source: 'manual',
    reconciled_from_allocation_id: null,
    status: 'active',
    reversed_at: null,
    reversed_by: null,
    reversal_reason: null,
    created_by: USER_OWNER,
    created_at: '2026-10-05T10:30:01Z',
    updated_at: '2026-10-05T10:30:01Z',
    ...overrides,
  };
}

function makeAuditRow(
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
    id: auditUuid(1),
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
      transaction_xid: SECRET_XID,
      correlation_id: SECRET_CORRELATION,
    },
    created_at: '2026-10-05T10:30:00Z',
    ...overrides,
  };
}

function sortAuditDesc(
  rows: readonly FinancialAuditLogSummaryDbRow[]
): FinancialAuditLogSummaryDbRow[] {
  return [...rows].sort((a, b) => {
    const tA = Date.parse(a.created_at);
    const tB = Date.parse(b.created_at);
    if (tA !== tB) return tB - tA;
    return b.id.localeCompare(a.id);
  });
}

interface IntegrationMockState {
  methods: PaymentMethodDbRow[];
  stays: PaymentStayContextDbRow[];
  tenants: PaymentTenantSummaryDbRow[];
  periods: PaymentBillingPeriodDbRow[];
  payments: PaymentDbRow[];
  allocations: PaymentAllocationDbRow[];
  auditLogs: FinancialAuditLogSummaryDbRow[];
}

function createIntegrationPaymentDb(seed?: Partial<IntegrationMockState>) {
  const state: IntegrationMockState = {
    methods: [...(seed?.methods ?? defaultMethods())],
    stays: [...(seed?.stays ?? [makeStayRow()])],
    tenants: [...(seed?.tenants ?? [makeTenantRow()])],
    periods: [...(seed?.periods ?? [makePeriodRow()])],
    payments: [...(seed?.payments ?? [])],
    allocations: [...(seed?.allocations ?? [])],
    auditLogs: [...(seed?.auditLogs ?? [])],
  };

  let seq = 100;
  let auditSeq = 500;
  let clockOffset = 0;

  const calls = {
    propertyAuditQueries: [] as {
      propertyId: string;
      category?: FinancialAuditEventCategory;
      cursor?: { createdAt: string; id: string } | null;
      limit: number;
    }[],
    paymentAuditQueries: 0,
    recordPaymentRpcCount: 0,
    replacePaymentRpcCount: 0,
    reverseAllocationCalls: [] as string[],
    reversePaymentCalls: [] as string[],
  };

  let onListPropertyAudit:
    | ((params: {
        propertyId: string;
        limit: number;
        category?: FinancialAuditEventCategory;
        cursor?: { createdAt: string; id: string } | null;
      }) => Promise<
        { data: FinancialAuditLogSummaryDbRow[] | null; error: PaymentPostgrestErrorLike | null } | undefined
      >)
    | null = null;
  let onRecordPaymentRpc:
    | ((payload: {
        stayId: string;
        paymentDate: string;
        amountPaise: number;
        paymentMethodCode: string;
        reference: string | null;
        notes: string | null;
        allocations: { billing_period_id: string; amount_paise: number }[] | null;
        idempotencyKey: string | null;
      }) => Promise<{ data: string | null; error: PaymentPostgrestErrorLike | null } | undefined>)
    | null = null;
  let onReplacePaymentRpc:
    | ((payload: {
        supersedesPaymentId: string;
        paymentDate: string;
        amountPaise: number;
        paymentMethodCode: string;
        reference: string | null;
        notes: string | null;
        allocations: { billing_period_id: string; amount_paise: number }[] | null;
      }) => Promise<{ data: string | null; error: PaymentPostgrestErrorLike | null } | undefined>)
    | null = null;
  let failAllocationIds = new Set<string>();
  let failPaymentAudit = false;

  function nextTimestamp(): string {
    clockOffset += 1;
    const sec = String(clockOffset % 60).padStart(2, '0');
    const min = String(Math.floor(clockOffset / 60) % 60).padStart(2, '0');
    return `2026-10-12T10:${min}:${sec}.000Z`;
  }

  function insertPaymentAndAllocations(params: {
    id: string;
    stayId: string;
    paymentDate: string;
    amountPaise: number;
    paymentMethodCode: string;
    reference: string | null;
    notes: string | null;
    allocations: { billing_period_id: string; amount_paise: number }[] | null;
    idempotencyKey: string | null;
    supersedesPaymentId: string | null;
  }): void {
    const stay = state.stays.find((s) => s.id === params.stayId);
    assert.ok(stay, `Stay ${params.stayId} missing in mock DB`);
    const createdAt = nextTimestamp();
    state.payments.push({
      id: params.id,
      property_id: stay.property_id,
      stay_id: stay.id,
      tenant_id: stay.tenant_id,
      payment_date: params.paymentDate,
      amount_paise: params.amountPaise,
      payment_method_code: params.paymentMethodCode,
      reference: params.reference,
      notes: params.notes,
      status: 'posted',
      supersedes_payment_id: params.supersedesPaymentId,
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
      idempotency_key: params.idempotencyKey,
      idempotency_request_hash: null,
      recorded_by: USER_OWNER,
      created_at: createdAt,
      updated_at: createdAt,
    });

    auditSeq += 1;
    state.auditLogs.push(
      makeAuditRow({
        id: auditUuid(auditSeq),
        property_id: stay.property_id,
        stay_id: stay.id,
        tenant_id: stay.tenant_id,
        entity_type: 'payment',
        entity_id: params.id,
        payment_id: params.id,
        action: 'payment_recorded',
        amount_paise: params.amountPaise,
        after_data: {
          id: params.id,
          amount_paise: params.amountPaise,
          payment_method_code: params.paymentMethodCode,
          supersedes_payment_id: params.supersedesPaymentId,
          idempotency_key: SECRET_IDEMPOTENCY_KEY,
          recorded_by: SECRET_ACTOR_UUID,
        },
        created_at: createdAt,
      })
    );

    if (params.allocations) {
      for (const alloc of params.allocations) {
        seq += 1;
        const allocId = genUuid('999', seq);
        const allocTs = nextTimestamp();
        state.allocations.push({
          id: allocId,
          property_id: stay.property_id,
          stay_id: stay.id,
          tenant_id: stay.tenant_id,
          payment_id: params.id,
          billing_period_id: alloc.billing_period_id,
          amount_paise: alloc.amount_paise,
          allocation_source: 'manual',
          reconciled_from_allocation_id: null,
          status: 'active',
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          created_by: USER_OWNER,
          created_at: allocTs,
          updated_at: allocTs,
        });
        auditSeq += 1;
        state.auditLogs.push(
          makeAuditRow({
            id: auditUuid(auditSeq),
            property_id: stay.property_id,
            stay_id: stay.id,
            tenant_id: stay.tenant_id,
            entity_type: 'payment_allocation',
            entity_id: allocId,
            payment_id: params.id,
            payment_allocation_id: allocId,
            billing_period_id: alloc.billing_period_id,
            action: 'allocation_created',
            amount_paise: alloc.amount_paise,
            after_data: {
              id: allocId,
              payment_id: params.id,
              billing_period_id: alloc.billing_period_id,
              amount_paise: alloc.amount_paise,
              created_by: SECRET_ACTOR_UUID,
            },
            created_at: allocTs,
          })
        );
      }
    }
  }

  const client: PaymentDbClientLike = {
    async listPaymentMethods() {
      return { data: [...state.methods], error: null };
    },
    async listPaymentsForProperty(propertyId, options) {
      const filtered = state.payments
        .filter(
          (p) =>
            p.property_id === propertyId &&
            (!options.statusFilter ||
              options.statusFilter === 'all' ||
              p.status === options.statusFilter)
        )
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      return {
        data: filtered.slice(options.offset, options.offset + options.limit),
        error: null,
      };
    },
    async listPaymentsForStay(propertyId, stayId) {
      return {
        data: state.payments.filter(
          (p) => p.property_id === propertyId && p.stay_id === stayId
        ),
        error: null,
      };
    },
    async getPaymentById(propertyId, paymentId) {
      return {
        data:
          state.payments.find(
            (p) => p.property_id === propertyId && p.id === paymentId
          ) ?? null,
        error: null,
      };
    },
    async getPaymentByIdempotencyKey(propertyId, idempotencyKey) {
      return {
        data:
          state.payments.find(
            (p) =>
              p.property_id === propertyId && p.idempotency_key === idempotencyKey
          ) ?? null,
        error: null,
      };
    },
    async getPaymentBySupersedesPaymentId(propertyId, supersedesPaymentId) {
      return {
        data:
          state.payments.find(
            (p) =>
              p.property_id === propertyId &&
              p.supersedes_payment_id === supersedesPaymentId
          ) ?? null,
        error: null,
      };
    },
    async listSupersedingPaymentsForIds(propertyId, supersededIds) {
      return {
        data: state.payments.filter(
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
          state.allocations.find(
            (a) => a.property_id === propertyId && a.id === allocationId
          ) ?? null,
        error: null,
      };
    },
    async listAllocationsForPaymentIds(propertyId, paymentIds) {
      return {
        data: state.allocations.filter(
          (a) => a.property_id === propertyId && paymentIds.includes(a.payment_id)
        ),
        error: null,
      };
    },
    async listAllocationsForStay(propertyId, stayId) {
      const stayPaymentIds = new Set(
        state.payments
          .filter((p) => p.property_id === propertyId && p.stay_id === stayId)
          .map((p) => p.id)
      );
      return {
        data: state.allocations.filter(
          (a) => a.property_id === propertyId && stayPaymentIds.has(a.payment_id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForIds(propertyId, periodIds) {
      return {
        data: state.periods.filter(
          (p) => p.property_id === propertyId && periodIds.includes(p.id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForStay(propertyId, stayId) {
      return {
        data: state.periods.filter(
          (p) => p.property_id === propertyId && p.stay_id === stayId
        ),
        error: null,
      };
    },
    async getStayById(propertyId, stayId) {
      return {
        data:
          state.stays.find(
            (s) => s.property_id === propertyId && s.id === stayId
          ) ?? null,
        error: null,
      };
    },
    async listStaysForTenant(propertyId, tenantId) {
      return {
        data: state.stays.filter(
          (s) => s.property_id === propertyId && s.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listStaysForIds(propertyId, stayIds) {
      return {
        data: state.stays.filter(
          (s) => s.property_id === propertyId && stayIds.includes(s.id)
        ),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      return {
        data: state.tenants.filter(
          (t) => t.property_id === propertyId && tenantIds.includes(t.id)
        ),
        error: null,
      };
    },
    async listFinancialAuditLogsForPayment(propertyId, paymentId, allocationIds) {
      calls.paymentAuditQueries += 1;
      if (failPaymentAudit) {
        return {
          data: null,
          error: { code: '42501', message: 'permission denied' },
        };
      }
      const rows = state.auditLogs.filter(
        (row) =>
          row.property_id === propertyId &&
          ((row.entity_type === 'payment' && row.entity_id === paymentId) ||
            row.payment_id === paymentId ||
            (row.entity_type === 'payment_allocation' &&
              allocationIds.includes(row.entity_id)))
      );
      return { data: sortAuditDesc(rows), error: null };
    },
    async listFinancialAuditLogsForProperty(propertyId, options) {
      calls.propertyAuditQueries.push({
        propertyId,
        category: options.category,
        cursor: options.cursor ?? null,
        limit: options.limit,
      });

      if (onListPropertyAudit) {
        const custom = await onListPropertyAudit({
          propertyId,
          limit: options.limit,
          category: options.category,
          cursor: options.cursor ?? null,
        });
        if (custom) {
          return custom;
        }
      }

      const entityTypes = getEntityTypesForAuditCategory(
        options.category ?? 'all'
      );
      let rows = state.auditLogs.filter((row) => row.property_id === propertyId);
      if (entityTypes) {
        rows = rows.filter((row) => entityTypes.includes(row.entity_type));
      }
      rows = sortAuditDesc(rows);
      if (options.cursor) {
        const cursorMs = Date.parse(options.cursor.createdAt);
        const cursorId = options.cursor.id;
        rows = rows.filter((row) => {
          const rowMs = Date.parse(row.created_at);
          if (rowMs < cursorMs) return true;
          if (rowMs > cursorMs) return false;
          return row.id < cursorId;
        });
      }
      return { data: rows.slice(0, options.limit), error: null };
    },
    async recordRentPayment(payload) {
      calls.recordPaymentRpcCount += 1;
      if (onRecordPaymentRpc) {
        const custom = await onRecordPaymentRpc(payload);
        if (custom) {
          return custom;
        }
      }
      seq += 1;
      const paymentId = genUuid('888', seq);
      insertPaymentAndAllocations({
        id: paymentId,
        stayId: payload.stayId,
        paymentDate: payload.paymentDate,
        amountPaise: payload.amountPaise,
        paymentMethodCode: payload.paymentMethodCode,
        reference: payload.reference,
        notes: payload.notes,
        allocations: payload.allocations,
        idempotencyKey: payload.idempotencyKey,
        supersedesPaymentId: null,
      });
      return { data: paymentId, error: null };
    },
    async allocatePaymentToPeriod(payload) {
      const payment = state.payments.find((p) => p.id === payload.paymentId);
      assert.ok(payment);
      seq += 1;
      const allocId = genUuid('999', seq);
      const ts = nextTimestamp();
      state.allocations.push({
        id: allocId,
        property_id: payment.property_id,
        stay_id: payment.stay_id,
        tenant_id: payment.tenant_id,
        payment_id: payment.id,
        billing_period_id: payload.billingPeriodId,
        amount_paise: payload.amountPaise,
        allocation_source: 'manual',
        reconciled_from_allocation_id: null,
        status: 'active',
        reversed_at: null,
        reversed_by: null,
        reversal_reason: null,
        created_by: USER_OWNER,
        created_at: ts,
        updated_at: ts,
      });
      auditSeq += 1;
      state.auditLogs.push(
        makeAuditRow({
          id: auditUuid(auditSeq),
          property_id: payment.property_id,
          stay_id: payment.stay_id,
          tenant_id: payment.tenant_id,
          entity_type: 'payment_allocation',
          entity_id: allocId,
          payment_id: payment.id,
          payment_allocation_id: allocId,
          billing_period_id: payload.billingPeriodId,
          action: 'allocation_created',
          amount_paise: payload.amountPaise,
          created_at: ts,
        })
      );
      return { data: allocId, error: null };
    },
    async reversePaymentAllocation(payload) {
      calls.reverseAllocationCalls.push(payload.allocationId);
      if (failAllocationIds.has(payload.allocationId)) {
        return {
          error: {
            message: 'Simulated failure on second allocation reversal.',
            status: 500,
          },
        };
      }
      const alloc = state.allocations.find((a) => a.id === payload.allocationId);
      assert.ok(alloc);
      const payment = state.payments.find((p) => p.id === alloc.payment_id);
      const ts = nextTimestamp();
      alloc.status = 'reversed';
      alloc.reversed_at = ts;
      alloc.reversed_by = USER_OWNER;
      alloc.reversal_reason = payload.reversalReason;
      auditSeq += 1;
      state.auditLogs.push(
        makeAuditRow({
          id: auditUuid(auditSeq),
          property_id: alloc.property_id,
          stay_id: payment?.stay_id ?? STAY_1,
          tenant_id: payment?.tenant_id ?? TENANT_1,
          entity_type: 'payment_allocation',
          entity_id: alloc.id,
          payment_id: alloc.payment_id,
          payment_allocation_id: alloc.id,
          billing_period_id: alloc.billing_period_id,
          action: 'allocation_reversed',
          reason: payload.reversalReason,
          amount_paise: alloc.amount_paise,
          created_at: ts,
        })
      );
      return { error: null };
    },
    async reverseRentPayment(payload) {
      calls.reversePaymentCalls.push(payload.paymentId);
      const payment = state.payments.find((p) => p.id === payload.paymentId);
      assert.ok(payment);
      const ts = nextTimestamp();
      payment.status = 'reversed';
      payment.reversed_at = ts;
      payment.reversed_by = USER_OWNER;
      payment.reversal_reason = payload.reversalReason;
      payment.updated_at = ts;
      auditSeq += 1;
      state.auditLogs.push(
        makeAuditRow({
          id: auditUuid(auditSeq),
          property_id: payment.property_id,
          stay_id: payment.stay_id,
          tenant_id: payment.tenant_id,
          entity_type: 'payment',
          entity_id: payment.id,
          payment_id: payment.id,
          action: 'payment_reversed',
          reason: payload.reversalReason,
          amount_paise: payment.amount_paise,
          created_at: ts,
        })
      );
      return { error: null };
    },
    async recordReplacementPayment(payload) {
      calls.replacePaymentRpcCount += 1;
      if (onReplacePaymentRpc) {
        const custom = await onReplacePaymentRpc(payload);
        if (custom) {
          return custom;
        }
      }
      const superseded = state.payments.find(
        (p) => p.id === payload.supersedesPaymentId
      );
      assert.ok(superseded);
      seq += 1;
      const replacementId = genUuid('888', seq);
      insertPaymentAndAllocations({
        id: replacementId,
        stayId: superseded.stay_id,
        paymentDate: payload.paymentDate,
        amountPaise: payload.amountPaise,
        paymentMethodCode: payload.paymentMethodCode,
        reference: payload.reference,
        notes: payload.notes,
        allocations: payload.allocations,
        idempotencyKey: null,
        supersedesPaymentId: superseded.id,
      });
      return { data: replacementId, error: null };
    },
  };

  return {
    client,
    state,
    calls,
    insertPaymentAndAllocations,
    setOnListPropertyAudit(fn: typeof onListPropertyAudit) {
      onListPropertyAudit = fn;
    },
    setOnRecordPaymentRpc(fn: typeof onRecordPaymentRpc) {
      onRecordPaymentRpc = fn;
    },
    setOnReplacePaymentRpc(fn: typeof onReplacePaymentRpc) {
      onReplacePaymentRpc = fn;
    },
    setFailAllocationIds(ids: string[]) {
      failAllocationIds = new Set(ids);
    },
    setFailPaymentAudit(fail: boolean) {
      failPaymentAudit = fail;
    },
  };
}

function createMockAgreementClient(shared: {
  state: IntegrationMockState;
}): AgreementDbClientLike {
  const stay: AgreementStayContextDbRow = {
    id: STAY_1,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    bed_id: BED_1,
    previous_stay_id: null,
    check_in_date: '2026-09-01',
    check_out_date: null,
    status: 'active',
  };
  const tenant: AgreementTenantSummaryDbRow = {
    id: TENANT_1,
    property_id: PROP_1,
    full_name: 'Aarav Sharma',
    status: 'active',
  };
  const agreements: RentAgreementDbRow[] = [
    {
      id: AGR_1,
      property_id: PROP_1,
      stay_id: STAY_1,
      tenant_id: TENANT_1,
      agreement_number: 'AGR-001',
      billing_cycle: 'monthly',
      start_date: '2026-09-01',
      end_date: null,
      due_day: 5,
      status: 'active',
      notes: null,
      created_by: USER_OWNER,
      updated_by: USER_OWNER,
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    },
  ];
  const terms: RentAgreementTermDbRow[] = [
    {
      id: TERM_1,
      property_id: PROP_1,
      agreement_id: AGR_1,
      effective_from: '2026-09-01',
      rent_amount_paise: 850000,
      notes: null,
      created_by: USER_OWNER,
      created_at: '2026-09-01T00:00:00Z',
    },
  ];

  function mapPeriodRows(
    rows: readonly PaymentBillingPeriodDbRow[]
  ): RentBillingPeriodDbRow[] {
    return rows.map((p) => ({
      id: p.id,
      property_id: p.property_id,
      agreement_id: p.agreement_id,
      stay_id: p.stay_id,
      tenant_id: p.tenant_id,
      billing_cycle: p.billing_cycle,
      period_start: p.period_start,
      period_end_exclusive: p.period_end_exclusive,
      due_date: p.due_date,
      occupied_days: p.occupied_days,
      denominator_days: p.denominator_days,
      calculated_amount_paise: p.calculated_amount_paise,
      status: p.status,
      term_slices: [],
      created_by: USER_OWNER,
      created_at: p.created_at,
    }));
  }

  return {
    async listAgreementsForTenant(propertyId, tenantId) {
      return {
        data: agreements.filter(
          (a) => a.property_id === propertyId && a.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listAgreementsForStay(propertyId, stayId) {
      return {
        data: agreements.filter(
          (a) => a.property_id === propertyId && a.stay_id === stayId
        ),
        error: null,
      };
    },
    async getAgreementById(propertyId, agreementId) {
      return {
        data:
          agreements.find(
            (a) => a.property_id === propertyId && a.id === agreementId
          ) ?? null,
        error: null,
      };
    },
    async listAgreementsForProperty(propertyId) {
      return {
        data: agreements.filter((a) => a.property_id === propertyId),
        error: null,
      };
    },
    async listTermsForAgreementIds(propertyId, agreementIds) {
      return {
        data: terms.filter(
          (t) =>
            t.property_id === propertyId && agreementIds.includes(t.agreement_id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForAgreementIds(propertyId, agreementIds) {
      return {
        data: mapPeriodRows(
          shared.state.periods.filter(
            (p) =>
              p.property_id === propertyId &&
              agreementIds.includes(p.agreement_id)
          )
        ),
        error: null,
      };
    },
    async getStayById(propertyId, stayId) {
      return {
        data: stay.property_id === propertyId && stay.id === stayId ? stay : null,
        error: null,
      };
    },
    async listStaysForIds(propertyId, stayIds) {
      return {
        data:
          stay.property_id === propertyId && stayIds.includes(stay.id)
            ? [stay]
            : [],
        error: null,
      };
    },
    async listActiveStaysForProperty(propertyId) {
      return {
        data: stay.property_id === propertyId ? [stay] : [],
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      return {
        data:
          tenant.property_id === propertyId && tenantIds.includes(tenant.id)
            ? [tenant]
            : [],
        error: null,
      };
    },
    async createRentAgreement() {
      return { data: AGR_1, error: null };
    },
    async updateDraftAgreement() {
      return { data: agreements[0], error: null };
    },
    async transitionAgreementStatus() {
      return { data: agreements[0], error: null };
    },
    async insertAgreementTerm() {
      return { data: terms[0], error: null };
    },
    async updateDraftAgreementTerm() {
      return { data: terms[0], error: null };
    },
    async previewAgreementRentSchedule() {
      return { data: [], error: null };
    },
    async generateRentBillingPeriods(agreementId) {
      assert.equal(agreementId, AGR_1);
      if (!shared.state.periods.some((p) => p.id === PER_3)) {
        shared.state.periods.push(
          makePeriodRow({
            id: PER_3,
            period_start: '2026-11-01',
            period_end_exclusive: '2026-12-01',
            due_date: '2026-11-05',
            created_at: '2026-11-01T00:00:00Z',
          })
        );
        shared.state.auditLogs.push(
          makeAuditRow({
            id: auditUuid(901),
            entity_type: 'billing_period',
            entity_id: PER_3,
            payment_id: null,
            payment_allocation_id: null,
            billing_period_id: PER_3,
            action: 'billing_period_calculated',
            amount_paise: 850000,
            after_data: {
              id: PER_3,
              period_start: '2026-11-01',
              period_end_exclusive: '2026-12-01',
              calculated_amount_paise: 850000,
            },
            created_at: '2026-11-01T00:00:00Z',
          })
        );
      }
      return { data: 1, error: null };
    },
  };
}

function createOwnerCtrl(
  client: PaymentDbClientLike,
  options?: {
    pageSize?: number;
    pendingPaymentStorage?: AuthSessionStorageAdapter;
    onPaymentsChanged?: () => Promise<void>;
    generateIdempotencyKey?: () => string;
  }
) {
  const ctrl = createPaymentController({
    resolveClient: () => ({ ok: true as const, client }),
    pageSize: options?.pageSize ?? 20,
    pendingPaymentStorage: options?.pendingPaymentStorage,
    onPaymentsChanged: options?.onPaymentsChanged,
    generateIdempotencyKey: options?.generateIdempotencyKey,
    getTodayIst: () => '2026-10-15',
    getNowIso: () => '2026-10-15T10:00:00.000Z',
  });
  ctrl.syncAccess({
    userId: USER_OWNER,
    activePropertyId: PROP_1,
    activeRole: 'owner',
    propertyStatus: 'active',
    isAccessResolving: false,
  });
  return ctrl;
}

describe('Stage 11C-D-D-D — Financial Audit History Integration & Final Hardening', () => {
  it('1. Owner-to-audit-screen access: route guard, Reports navigation entry, screen contract, and owner load succeed', async () => {
    const ownerProperty = makeAuthorizedProperty({ role: 'owner', status: 'active' });
    const ownerPermissions = resolveAccessPermissions('owner', ownerProperty);
    assert.equal(ownerPermissions.canViewAuditReports, true);

    assert.equal(APP_ROUTES.REPORTS_AUDIT, '/reports/audit');
    const routingDecision = evaluateRouteNavigation(
      '/reports/audit',
      makeRoutingInput({ accessStatus: 'owner', activeRole: 'owner' })
    );
    assert.deepEqual(routingDecision, { allowed: true, redirectTo: null });
    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'owner',
        activeProperty: ownerProperty,
        canViewAuditReports: ownerPermissions.canViewAuditReports,
      }),
      true
    );

    const reportsSource = readWorkspaceFile('src/app/(app)/reports/index.tsx');
    const auditScreenSource = readWorkspaceFile('src/app/(app)/reports/audit.tsx');
    assert.ok(reportsSource.includes('APP_ROUTES.REPORTS_AUDIT'));
    assert.ok(reportsSource.includes('permissions.canViewAuditReports'));
    assert.ok(auditScreenSource.includes('loadPropertyAuditHistory'));
    assert.ok(auditScreenSource.includes('canAccessAuditHistoryScreen'));

    const db = createIntegrationPaymentDb({
      payments: [makePaymentRow()],
      auditLogs: [
        makeAuditRow({
          id: auditUuid(1),
          entity_type: 'payment',
          entity_id: PAY_1,
          action: 'payment_recorded',
        }),
      ],
    });
    const ctrl = createOwnerCtrl(db.client);
    const res = await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.equal(res.ok, true);
    const items = ctrl.getSnapshot().auditHistory.items;
    assert.equal(items.length, 1);
    const card = buildAuditCardDisplayModel(items[0]);
    assert.equal(card.title, 'Rent Payment Recorded');
    assert.equal(card.actorLabel, 'Owner');
    assert.equal(card.amountLabel, '₹8,500');
    assert.equal(db.calls.propertyAuditQueries.length, 1);
    ctrl.dispose();
  });

  it('2. Warden denial & closed access: route protection, zero property audit queries, zero detail audit queries, and inactive property fail closed', async () => {
    const wardenProperty = makeAuthorizedProperty({
      role: 'warden',
      status: 'active',
    });
    const wardenPermissions = resolveAccessPermissions('warden', wardenProperty);
    assert.equal(wardenPermissions.canViewAuditReports, false);

    const wardenRouting = evaluateRouteNavigation(
      '/reports/audit',
      makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
    );
    assert.deepEqual(wardenRouting, {
      allowed: false,
      redirectTo: APP_ROUTES.HOME,
    });

    const appLayoutSource = readWorkspaceFile('src/app/(app)/_layout.tsx');
    assert.ok(appLayoutSource.includes('<Stack.Screen name="reports/audit"'));
    assert.ok(appLayoutSource.includes('guards.canAccessOwnerRoutes'));

    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'warden',
        activeProperty: wardenProperty,
        canViewAuditReports: wardenPermissions.canViewAuditReports,
      }),
      false
    );

    const db = createIntegrationPaymentDb({
      payments: [makePaymentRow()],
      auditLogs: [makeAuditRow()],
    });
    const ctrl = createPaymentController({
      resolveClient: () => ({ ok: true as const, client: db.client }),
    });
    ctrl.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const loadRes = await ctrl.loadPropertyAuditHistory();
    const refreshRes = await ctrl.refreshPropertyAuditHistory();
    const moreRes = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(loadRes.ok, false);
    assert.equal(refreshRes.ok, false);
    assert.equal(moreRes.ok, false);
    assert.equal(db.calls.propertyAuditQueries.length, 0);

    // Payment detail for warden succeeds while skipping audit query cleanly
    const detailRes = await ctrl.loadPaymentDetail(PAY_1);
    assert.equal(detailRes.ok, true);
    assert.equal(ctrl.getSnapshot().detail.bundle?.auditState.status, 'restricted');
    assert.equal(db.calls.paymentAuditQueries, 0);

    // Inactive / archived property owner also triggers zero audit queries
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });
    const archivedRes = await ctrl.loadPropertyAuditHistory();
    assert.equal(archivedRes.ok, false);
    assert.equal(db.calls.propertyAuditQueries.length, 0);

    // Unauthenticated & resolving session fail closed too
    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: true,
        isAuthenticated: false,
        accessStatus: 'loading',
        activeProperty: null,
        canViewAuditReports: false,
      }),
      false
    );
    ctrl.syncAccess({
      userId: null,
      activePropertyId: null,
      activeRole: null,
      propertyStatus: null,
      isAccessResolving: true,
    });
    const resolvingRes = await ctrl.loadPropertyAuditHistory();
    assert.equal(resolvingRes.ok, false);
    assert.equal(db.calls.propertyAuditQueries.length, 0);
    ctrl.dispose();
  });

  it('3. Context switching & role demotion clear stale auditHistory and detail.bundle.auditState immediately', async () => {
    const db = createIntegrationPaymentDb({
      payments: [
        makePaymentRow({ id: PAY_1, property_id: PROP_1 }),
        makePaymentRow({
          id: PAY_PROP2,
          property_id: PROP_2,
          stay_id: STAY_PROP2,
          tenant_id: TENANT_PROP2,
        }),
      ],
      stays: [
        makeStayRow({ id: STAY_1, property_id: PROP_1, tenant_id: TENANT_1 }),
        makeStayRow({
          id: STAY_PROP2,
          property_id: PROP_2,
          tenant_id: TENANT_PROP2,
        }),
      ],
      tenants: [
        makeTenantRow({ id: TENANT_1, property_id: PROP_1 }),
        makeTenantRow({
          id: TENANT_PROP2,
          property_id: PROP_2,
          full_name: 'Vikram Patel',
        }),
      ],
      auditLogs: [
        makeAuditRow({ id: auditUuid(1), property_id: PROP_1, payment_id: PAY_1 }),
        makeAuditRow({
          id: auditUuid(2),
          property_id: PROP_2,
          stay_id: STAY_PROP2,
          tenant_id: TENANT_PROP2,
          entity_id: PAY_PROP2,
          payment_id: PAY_PROP2,
        }),
      ],
    });

    const ctrl = createOwnerCtrl(db.client);
    await ctrl.loadPropertyAuditHistory();
    await ctrl.loadPaymentDetail(PAY_1);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().detail.bundle?.auditState.status, 'loaded');
    assert.equal(ctrl.getSnapshot().detail.bundle?.auditState.entries.length, 1);

    // Role demotion on the same property clears BOTH auditHistory and detail.bundle.auditState
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'idle');
    assert.equal(ctrl.getSnapshot().auditHistory.propertyId, null);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);
    assert.equal(
      ctrl.getSnapshot().detail.bundle?.auditState.status,
      'restricted'
    );
    assert.equal(ctrl.getSnapshot().detail.bundle?.auditState.entries.length, 0);

    // Re-promote & reload PROP_1, then switch to PROP_2 -> clears PROP_1 state completely
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await ctrl.loadPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].id, auditUuid(1));
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].tenantName, 'Aarav Sharma');

    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    assert.equal(ctrl.getSnapshot().auditHistory.propertyId, PROP_2);
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'idle');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);

    await ctrl.loadPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].id, auditUuid(2));
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].tenantName, 'Vikram Patel');

    // User switch clears everything cleanly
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
  });

  it('4. Late-response protection discards stale property, filter, and load-more responses', async () => {
    const db = createIntegrationPaymentDb({
      auditLogs: [
        makeAuditRow({ id: auditUuid(1), property_id: PROP_1, entity_id: PAY_1 }),
        makeAuditRow({
          id: auditUuid(2),
          property_id: PROP_1,
          entity_type: 'billing_period',
          entity_id: PER_1,
          payment_id: null,
          billing_period_id: PER_1,
          action: 'billing_period_calculated',
        }),
        makeAuditRow({
          id: auditUuid(3),
          property_id: PROP_2,
          stay_id: STAY_PROP2,
          tenant_id: TENANT_PROP2,
          entity_id: PAY_PROP2,
          payment_id: PAY_PROP2,
        }),
      ],
    });

    const staleProp1Deferred = createDeferred<{
      data: FinancialAuditLogSummaryDbRow[] | null;
      error: PaymentPostgrestErrorLike | null;
    }>();

    db.setOnListPropertyAudit(async ({ propertyId }) => {
      if (propertyId === PROP_1) {
        return staleProp1Deferred.promise;
      }
      return undefined;
    });

    const ctrl = createOwnerCtrl(db.client, { pageSize: 1 });
    const pendingProp1 = ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });

    // Switch property while PROP_1 fetch is still in flight
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].id, auditUuid(3));

    // Resolve stale PROP_1 response -> MUST NOT overwrite PROP_2 state
    staleProp1Deferred.resolve({
      data: [makeAuditRow({ id: auditUuid(99), property_id: PROP_1 })],
      error: null,
    });
    const staleResult = await pendingProp1;
    assert.equal(staleResult.ok, false);
    assert.equal(ctrl.getSnapshot().auditHistory.propertyId, PROP_2);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].id, auditUuid(3));

    // Switch back to PROP_1 & test stale category filter race
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const staleAllFilterDeferred = createDeferred<{
      data: FinancialAuditLogSummaryDbRow[] | null;
      error: PaymentPostgrestErrorLike | null;
    }>();
    db.setOnListPropertyAudit(async ({ category }) => {
      if (category === 'all') {
        return staleAllFilterDeferred.promise;
      }
      return undefined;
    });

    const pendingAll = ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    const billingRes = await ctrl.loadPropertyAuditHistory({
      categoryFilter: 'billing',
    });
    assert.equal(billingRes.ok, true);
    assert.equal(ctrl.getSnapshot().auditHistory.categoryFilter, 'billing');
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].entityType, 'billing_period');

    staleAllFilterDeferred.resolve({
      data: [makeAuditRow({ id: auditUuid(1), entity_type: 'payment' })],
      error: null,
    });
    const resolvedStaleAll = await pendingAll;
    assert.equal(resolvedStaleAll.ok, false);
    assert.equal(ctrl.getSnapshot().auditHistory.categoryFilter, 'billing');
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].entityType, 'billing_period');

    // Also test stale loadMore overwritten cleanly by refresh
    db.setOnListPropertyAudit(null);
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    const staleLoadMoreDeferred = createDeferred<{
      data: FinancialAuditLogSummaryDbRow[] | null;
      error: PaymentPostgrestErrorLike | null;
    }>();
    db.setOnListPropertyAudit(async ({ cursor }) => {
      if (cursor) {
        return staleLoadMoreDeferred.promise;
      }
      return undefined;
    });

    const pendingMore = ctrl.loadMorePropertyAuditHistory();
    await ctrl.refreshPropertyAuditHistory();
    staleLoadMoreDeferred.resolve({
      data: [makeAuditRow({ id: auditUuid(88), entity_id: PAY_2 })],
      error: null,
    });
    const staleMoreRes = await pendingMore;
    assert.equal(staleMoreRes.ok, false);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(
      ctrl.getSnapshot().auditHistory.items.some((i) => i.id === auditUuid(88)),
      false
    );
    ctrl.dispose();
  });

  it('5. Refresh and category filter switch reset keyset pagination cleanly without stale cursors', async () => {
    const db = createIntegrationPaymentDb({
      auditLogs: [
        makeAuditRow({
          id: auditUuid(5),
          created_at: '2026-10-10T10:05:00Z',
          entity_type: 'payment',
        }),
        makeAuditRow({
          id: auditUuid(4),
          created_at: '2026-10-10T10:04:00Z',
          entity_type: 'billing_period',
          entity_id: PER_1,
          payment_id: null,
          billing_period_id: PER_1,
          action: 'billing_period_calculated',
        }),
        makeAuditRow({
          id: auditUuid(3),
          created_at: '2026-10-10T10:03:00Z',
          entity_type: 'payment',
        }),
        makeAuditRow({
          id: auditUuid(2),
          created_at: '2026-10-10T10:02:00Z',
          entity_type: 'security_deposit',
          entity_id: DEP_1,
          payment_id: null,
          security_deposit_id: DEP_1,
          action: 'deposit_created',
        }),
        makeAuditRow({
          id: auditUuid(1),
          created_at: '2026-10-10T10:01:00Z',
          entity_type: 'payment',
        }),
      ],
    });

    const ctrl = createOwnerCtrl(db.client, { pageSize: 2 });
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, true);

    await ctrl.loadMorePropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 4);

    // Category filter switch resets cursor & replaces list
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'deposits' });
    assert.equal(ctrl.getSnapshot().auditHistory.categoryFilter, 'deposits');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].id, auditUuid(2));
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, false);

    // Load filtered payments + paginate, refresh preserves loaded window cleanly without duplicates, and switching back to 'all' resets page to pageSize
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'payments' });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);
    await ctrl.loadMorePropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 3);

    await ctrl.refreshPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.categoryFilter, 'payments');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 3);
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, false);
    assert.deepEqual(
      ctrl.getSnapshot().auditHistory.items.map((i) => i.id),
      [auditUuid(5), auditUuid(3), auditUuid(1)]
    );

    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, true);
    ctrl.dispose();
  });

  it('6. Tied-timestamp keyset pagination handles identical timestamps across repository, adapter, and controller cleanly', async () => {
    const tiedTimestamp = '2026-10-10T12:00:00.000Z';
    const rows = [
      makeAuditRow({ id: auditUuid(1), created_at: tiedTimestamp }),
      makeAuditRow({ id: auditUuid(2), created_at: tiedTimestamp }),
      makeAuditRow({ id: auditUuid(3), created_at: tiedTimestamp }),
      makeAuditRow({ id: auditUuid(4), created_at: tiedTimestamp }),
      makeAuditRow({ id: auditUuid(5), created_at: tiedTimestamp }),
    ];
    const db = createIntegrationPaymentDb({ auditLogs: rows });

    const ctrl = createOwnerCtrl(db.client, { pageSize: 2 });
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    await ctrl.loadMorePropertyAuditHistory();
    await ctrl.loadMorePropertyAuditHistory();

    const ids = ctrl.getSnapshot().auditHistory.items.map((i) => i.id);
    assert.deepEqual(ids, [
      auditUuid(5),
      auditUuid(4),
      auditUuid(3),
      auditUuid(2),
      auditUuid(1),
    ]);
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, false);
    assert.equal(new Set(ids).size, 5);
    ctrl.dispose();

    // Verify Supabase adapter generates deterministic (created_at, id) keyset filter
    const recordedOrFilters: string[] = [];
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
            recordedOrFilters.push(expr);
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
    } as unknown as TypedSupabaseClient;

    const adapter = createPaymentDbClientFromSupabase(fakeSupabase);
    await adapter.listFinancialAuditLogsForProperty(PROP_1, {
      limit: 3,
      category: 'all',
      cursor: { createdAt: tiedTimestamp, id: auditUuid(4) },
    });
    assert.equal(recordedOrFilters.length, 1);
    assert.ok(recordedOrFilters[0].includes(`created_at.lt.${tiedTimestamp}`));
    assert.ok(
      recordedOrFilters[0].includes(
        `and(created_at.eq.${tiedTimestamp},id.lt.${auditUuid(4)})`
      )
    );
  });

  it('7. Concurrent load-more protection prevents overlapping pagination requests in controller and UI screen', async () => {
    const db = createIntegrationPaymentDb({
      auditLogs: [
        makeAuditRow({ id: auditUuid(4), created_at: '2026-10-10T10:04:00Z' }),
        makeAuditRow({ id: auditUuid(3), created_at: '2026-10-10T10:03:00Z' }),
        makeAuditRow({ id: auditUuid(2), created_at: '2026-10-10T10:02:00Z' }),
        makeAuditRow({ id: auditUuid(1), created_at: '2026-10-10T10:01:00Z' }),
      ],
    });

    const page2Deferred = createDeferred<{
      data: FinancialAuditLogSummaryDbRow[] | null;
      error: PaymentPostgrestErrorLike | null;
    }>();

    const ctrl = createOwnerCtrl(db.client, { pageSize: 2 });
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });

    db.setOnListPropertyAudit(async ({ cursor }) => {
      if (cursor) {
        return page2Deferred.promise;
      }
      return undefined;
    });

    const queriesBefore = db.calls.propertyAuditQueries.length;
    const p1 = ctrl.loadMorePropertyAuditHistory();
    const p2 = ctrl.loadMorePropertyAuditHistory();

    const r2 = await p2;
    assert.equal(r2.ok, true);

    page2Deferred.resolve({
      data: [
        makeAuditRow({ id: auditUuid(2), created_at: '2026-10-10T10:02:00Z' }),
        makeAuditRow({ id: auditUuid(1), created_at: '2026-10-10T10:01:00Z' }),
      ],
      error: null,
    });
    const r1 = await p1;
    assert.equal(r1.ok, true);
    assert.equal(db.calls.propertyAuditQueries.length, queriesBefore + 1);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 4);

    const auditScreenSource = readWorkspaceFile('src/app/(app)/reports/audit.tsx');
    assert.ok(auditScreenSource.includes('loadMoreGuardRef.current'));
    assert.ok(auditScreenSource.includes('auditHistory.isLoadingMore'));
    assert.ok(auditScreenSource.includes('auditHistory.isRefreshing'));
    ctrl.dispose();
  });

  it('8. Load-more failure preserves loaded items and inline retry recovers page 2 cleanly', async () => {
    const db = createIntegrationPaymentDb({
      auditLogs: [
        makeAuditRow({ id: auditUuid(4), created_at: '2026-10-10T10:04:00Z' }),
        makeAuditRow({ id: auditUuid(3), created_at: '2026-10-10T10:03:00Z' }),
        makeAuditRow({ id: auditUuid(2), created_at: '2026-10-10T10:02:00Z' }),
        makeAuditRow({ id: auditUuid(1), created_at: '2026-10-10T10:01:00Z' }),
      ],
    });
    const ctrl = createOwnerCtrl(db.client, { pageSize: 2 });
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);

    db.setOnListPropertyAudit(async ({ cursor }) => {
      if (cursor) {
        return { data: null, error: { message: 'Temporary timeout', status: 503 } };
      }
      return undefined;
    });

    const failMore = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(failMore.ok, false);
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'ready');
    assert.equal(ctrl.getSnapshot().auditHistory.loadErrorSource, 'load_more');
    assert.ok(ctrl.getSnapshot().auditHistory.loadError !== null);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, true);

    db.setOnListPropertyAudit(null);
    const retryMore = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(retryMore.ok, true);
    assert.equal(ctrl.getSnapshot().auditHistory.loadError, null);
    assert.equal(ctrl.getSnapshot().auditHistory.loadErrorSource, null);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 4);
    ctrl.dispose();
  });

  it('9. Payment recording refreshes ledger, stayPayments, loaded auditHistory, and notifies agreements', async () => {
    const db = createIntegrationPaymentDb();
    let onPaymentsChangedCount = 0;
    const ctrl = createOwnerCtrl(db.client, {
      onPaymentsChanged: async () => {
        onPaymentsChangedCount += 1;
      },
    });

    await ctrl.loadPropertyLedger();
    await ctrl.loadStayPayments(TENANT_1, STAY_1);
    await ctrl.loadPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().ledger.items.length, 0);
    assert.equal(ctrl.getSnapshot().stayPayments.items.length, 0);
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);

    const recordRes = await ctrl.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-NEW',
      notes: 'October rent',
      allocations: [{ billingPeriodId: PER_1, rupeesInput: '8500' }],
    });
    assert.equal(recordRes.ok, true);
    assert.equal(onPaymentsChangedCount, 1);
    assert.equal(ctrl.getSnapshot().ledger.items.length, 1);
    assert.equal(ctrl.getSnapshot().stayPayments.items.length, 1);
    assert.equal(
      ctrl.getSnapshot().auditHistory.items.some((e) => e.action === 'payment_recorded'),
      true
    );
    assert.equal(
      ctrl
        .getSnapshot()
        .auditHistory.items.some((e) => e.action === 'allocation_created'),
      true
    );
    ctrl.dispose();
  });

  it('10. Allocation reversal refreshes payment detail, stayPayments, ledger, auditHistory, and agreements', async () => {
    const db = createIntegrationPaymentDb({
      payments: [makePaymentRow()],
      allocations: [makeAllocationRow()],
      auditLogs: [
        makeAuditRow({ id: auditUuid(1), entity_type: 'payment', entity_id: PAY_1 }),
      ],
    });
    let notifyCount = 0;
    const ctrl = createOwnerCtrl(db.client, {
      onPaymentsChanged: async () => {
        notifyCount += 1;
      },
    });

    await ctrl.loadPropertyLedger();
    await ctrl.loadStayPayments(TENANT_1, STAY_1);
    await ctrl.loadPaymentDetail(PAY_1);
    await ctrl.loadPropertyAuditHistory();

    const revAllocRes = await ctrl.reversePaymentAllocation({
      allocationId: ALLOC_1,
      reversalReason: 'Applied to wrong billing period',
    });
    assert.equal(revAllocRes.ok, true);
    assert.equal(notifyCount, 1);
    assert.equal(
      ctrl.getSnapshot().detail.bundle?.allocations[0].status,
      'reversed'
    );
    assert.equal(
      ctrl
        .getSnapshot()
        .detail.bundle?.auditState.entries.some(
          (e) => e.action === 'allocation_reversed'
        ),
      true
    );
    assert.equal(
      ctrl.getSnapshot().stayPayments.financialSummary?.activeAllocatedToCalculatedPeriodsPaise,
      0
    );
    assert.equal(
      ctrl.getSnapshot().stayPayments.financialSummary?.unallocatedAdvancePaise,
      850000
    );
    assert.equal(
      ctrl.getSnapshot().ledger.items[0].allocationSummary.activeAllocatedPaise,
      0
    );
    assert.equal(
      ctrl
        .getSnapshot()
        .auditHistory.items.some((e) => e.action === 'allocation_reversed'),
      true
    );
    ctrl.dispose();
  });

  it('11. Partial payment reversal recovery refreshes loaded financial views and auditHistory before retry completes', async () => {
    const db = createIntegrationPaymentDb({
      periods: [
        makePeriodRow({ id: PER_1, calculated_amount_paise: 500000 }),
        makePeriodRow({
          id: PER_2,
          period_start: '2026-11-01',
          period_end_exclusive: '2026-12-01',
          due_date: '2026-11-05',
          calculated_amount_paise: 350000,
        }),
      ],
      payments: [makePaymentRow({ id: PAY_1, amount_paise: 850000 })],
      allocations: [
        makeAllocationRow({
          id: ALLOC_1,
          billing_period_id: PER_1,
          amount_paise: 500000,
        }),
        makeAllocationRow({
          id: ALLOC_2,
          billing_period_id: PER_2,
          amount_paise: 350000,
        }),
      ],
      auditLogs: [
        makeAuditRow({ id: auditUuid(1), entity_type: 'payment', entity_id: PAY_1 }),
      ],
    });

    db.setFailAllocationIds([ALLOC_2]);
    const ctrl = createOwnerCtrl(db.client);
    await ctrl.loadPaymentDetail(PAY_1);
    await ctrl.loadStayPayments(TENANT_1, STAY_1);
    await ctrl.loadPropertyAuditHistory();

    const partialRes = await ctrl.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Wrong payment amount',
      reverseActiveAllocationsFirst: true,
    });
    assert.equal(partialRes.ok, false);
    assert.equal(partialRes.outcome, 'partial');
    assert.equal(ctrl.getSnapshot().detail.bundle?.payment.status, 'posted');
    assert.equal(
      ctrl.getSnapshot().detail.bundle?.allocations.find((a) => a.id === ALLOC_1)
        ?.status,
      'reversed'
    );
    assert.equal(
      ctrl
        .getSnapshot()
        .auditHistory.items.some((e) => e.action === 'allocation_reversed'),
      true
    );

    // Retry reversal after transient fault clears
    db.setFailAllocationIds([]);
    const retryRes = await ctrl.reverseRentPayment({
      paymentId: PAY_1,
      reversalReason: 'Wrong payment amount',
      reverseActiveAllocationsFirst: true,
    });
    assert.equal(retryRes.ok, true);
    assert.equal(ctrl.getSnapshot().detail.bundle?.payment.status, 'reversed');
    assert.equal(
      ctrl
        .getSnapshot()
        .auditHistory.items.some((e) => e.action === 'payment_reversed'),
      true
    );
    ctrl.dispose();
  });

  it('12. Replacement payment refreshes auditHistory with Replacement Payment Recorded event, lineage, and views', async () => {
    const db = createIntegrationPaymentDb({
      payments: [
        makePaymentRow({
          id: PAY_1,
          status: 'reversed',
          reversed_at: '2026-10-08T09:00:00Z',
          reversed_by: USER_OWNER,
          reversal_reason: 'Wrong amount',
        }),
      ],
      auditLogs: [
        makeAuditRow({
          id: auditUuid(1),
          entity_type: 'payment',
          entity_id: PAY_1,
          action: 'payment_recorded',
        }),
      ],
    });
    const ctrl = createOwnerCtrl(db.client);
    await ctrl.loadPropertyLedger();
    await ctrl.loadStayPayments(TENANT_1, STAY_1);
    await ctrl.loadPaymentDetail(PAY_1);
    await ctrl.loadPropertyAuditHistory();

    const replaceRes = await ctrl.recordReplacementPayment({
      supersedesPaymentId: PAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-REP-1',
      notes: 'Corrected payment',
      allocations: [{ billingPeriodId: PER_1, rupeesInput: '8500' }],
    });
    assert.equal(replaceRes.ok, true);

    const replacementAudit = ctrl
      .getSnapshot()
      .auditHistory.items.find(
        (e) => e.action === 'payment_recorded' && e.isReplacementPayment
      );
    assert.ok(replacementAudit);
    assert.equal(replacementAudit.title, 'Replacement Payment Recorded');
    const card = buildAuditCardDisplayModel(replacementAudit);
    assert.equal(card.isReplacementPayment, true);
    assert.equal(card.badgeTone, 'info');
    assert.ok(ctrl.getSnapshot().detail.bundle?.supersedingPayment !== null);
    assert.equal(
      ctrl.getSnapshot().ledger.items.some((i) => i.payment.supersedesPaymentId === PAY_1),
      true
    );
    ctrl.dispose();
  });

  it('13. Sanitization consistency across both property auditHistory and payment detail auditState with zero raw secret leakage', async () => {
    const rows: FinancialAuditLogSummaryDbRow[] = [
      makeAuditRow({
        id: auditUuid(1),
        entity_type: 'payment',
        entity_id: PAY_1,
        action: 'payment_recorded',
        after_data: {
          id: PAY_1,
          supersedes_payment_id: PAY_2,
          amount_paise: 850000,
          payment_method_code: 'upi',
          idempotency_key: SECRET_IDEMPOTENCY_KEY,
          idempotency_request_hash: SECRET_IDEMPOTENCY_HASH,
          recorded_by: SECRET_ACTOR_UUID,
          signature: SECRET_SIGNATURE,
          transaction_xid: SECRET_XID,
          correlation_id: SECRET_CORRELATION,
        },
      }),
      makeAuditRow({
        id: auditUuid(2),
        entity_type: 'security_deposit_transaction',
        entity_id: DEP_TX_1,
        payment_id: null,
        security_deposit_transaction_id: DEP_TX_1,
        action: 'deposit_receipt_recorded',
        after_data: {
          transaction_type: 'received',
          amount_paise: 500000,
          recorded_by: SECRET_ACTOR_UUID,
        },
      }),
    ];

    const db = createIntegrationPaymentDb({
      payments: [makePaymentRow({ id: PAY_1 })],
      auditLogs: rows,
    });
    const ctrl = createOwnerCtrl(db.client);
    await ctrl.loadPropertyAuditHistory();
    await ctrl.loadPaymentDetail(PAY_1);

    const propertyJson = JSON.stringify(ctrl.getSnapshot().auditHistory.items);
    const detailJson = JSON.stringify(
      ctrl.getSnapshot().detail.bundle?.auditState.entries
    );

    for (const serialized of [propertyJson, detailJson]) {
      assert.ok(!serialized.includes(SECRET_ACTOR_UUID));
      assert.ok(!serialized.includes(SECRET_IDEMPOTENCY_KEY));
      assert.ok(!serialized.includes(SECRET_IDEMPOTENCY_HASH));
      assert.ok(!serialized.includes(SECRET_SIGNATURE));
      assert.ok(!serialized.includes(SECRET_XID));
      assert.ok(!serialized.includes(SECRET_CORRELATION));
      assert.ok(!serialized.includes('before_data'));
      assert.ok(!serialized.includes('after_data'));
      assert.ok(!serialized.includes('beforeData'));
      assert.ok(!serialized.includes('afterData'));
    }

    const propPayItem = ctrl
      .getSnapshot()
      .auditHistory.items.find((i) => i.id === auditUuid(1));
    const detailPayItem = ctrl
      .getSnapshot()
      .detail.bundle?.auditState.entries.find((e) => e.id === auditUuid(1));
    assert.ok(propPayItem && detailPayItem);
    assert.equal(propPayItem.title, detailPayItem.title);
    assert.equal(propPayItem.actorLabel, detailPayItem.actorLabel);
    assert.equal(propPayItem.timestampIstLabel, detailPayItem.timestampIstLabel);

    const auditScreenSource = readWorkspaceFile('src/app/(app)/reports/audit.tsx');
    const detailScreenSource = readWorkspaceFile(
      'src/app/(app)/payments/[paymentId].tsx'
    );
    for (const src of [auditScreenSource, detailScreenSource]) {
      assert.ok(!src.includes('beforeData'));
      assert.ok(!src.includes('afterData'));
      assert.ok(!src.includes('transactionXid'));
      assert.ok(!src.includes('correlationId'));
      assert.ok(!src.includes('idempotencyKey'));
    }
    ctrl.dispose();
  });

  it('14. Duplicate audit entries are prevented, focus-refresh loop guard is intact, and billing-period recalculation refreshes loaded payment/audit views without circular loops', async () => {
    const db = createIntegrationPaymentDb({
      auditLogs: [
        makeAuditRow({ id: auditUuid(3), created_at: '2026-10-10T10:03:00Z' }),
        makeAuditRow({ id: auditUuid(2), created_at: '2026-10-10T10:02:00Z' }),
        makeAuditRow({ id: auditUuid(1), created_at: '2026-10-10T10:01:00Z' }),
      ],
    });
    const ctrl = createOwnerCtrl(db.client, { pageSize: 2 });
    await ctrl.loadPropertyAuditHistory();

    // Even if backend repeats an overlapping item across page boundary, controller deduplicates cleanly
    db.setOnListPropertyAudit(async ({ cursor }) => {
      if (cursor) {
        return {
          data: [
            makeAuditRow({ id: auditUuid(2), created_at: '2026-10-10T10:02:00Z' }),
            makeAuditRow({ id: auditUuid(1), created_at: '2026-10-10T10:01:00Z' }),
          ],
          error: null,
        };
      }
      return undefined;
    });
    await ctrl.loadMorePropertyAuditHistory();
    db.setOnListPropertyAudit(null);
    const idsAfterMore = ctrl.getSnapshot().auditHistory.items.map((i) => i.id);
    assert.equal(idsAfterMore.length, 3);
    assert.equal(new Set(idsAfterMore).size, 3);

    await ctrl.refreshPropertyAuditHistory();
    const idsAfterRefresh = ctrl.getSnapshot().auditHistory.items.map((i) => i.id);
    assert.equal(idsAfterRefresh.length, 3);
    assert.equal(new Set(idsAfterRefresh).size, 3);

    // Verify audit.tsx focus effect uses blur guard + ref state (no loadStatus/isRefreshing loop deps)
    const auditSource = readWorkspaceFile('src/app/(app)/reports/audit.tsx');
    assert.ok(auditSource.includes('wasBlurredRef'));
    assert.ok(auditSource.includes('auditStateRef'));
    assert.ok(auditSource.includes('[ownerPropertyId, refreshPropertyAuditHistory]'));

    // Cross-context wiring: AgreementContext -> PaymentContext refresh on billing-period calculation
    const paymentCtxFile = readWorkspaceFile('src/features/payments/PaymentContext.tsx');
    assert.ok(paymentCtxFile.includes('agreementsChangeVersion'));
    assert.ok(paymentCtxFile.includes('externalRefreshVersion={agreementsChangeVersion}'));

    const agreementCtxCore = readWorkspaceFile(
      'src/features/agreements/agreement-context-core.tsx'
    );
    assert.ok(agreementCtxCore.includes('setAgreementsChangeVersion'));

    let capturedAgreementCtx: AgreementContextValue | null = null;
    let capturedPaymentCtx: PaymentContextValue | null = null;
    function BridgeConsumer() {
      capturedAgreementCtx = useAgreements();
      capturedPaymentCtx = usePayments();
      return React.createElement(
        'div',
        null,
        `${capturedAgreementCtx.agreementsChangeVersion}:${capturedPaymentCtx.auditHistory.loadStatus}`
      );
    }

    const agreementClient = createMockAgreementClient({ state: db.state });
    const bridgeMarkup = renderToStaticMarkup(
      React.createElement(
        AgreementProviderBase,
        {
          access: {
            userId: USER_OWNER,
            activePropertyId: PROP_1,
            activeRole: 'owner',
            propertyStatus: 'active',
            isAccessResolving: false,
          },
          resolveClient: () => ({ ok: true as const, client: agreementClient }),
        },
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
            externalRefreshVersion: 0,
          },
          React.createElement(BridgeConsumer)
        )
      )
    );
    assert.equal(bridgeMarkup, '<div>0:idle</div>');
    assert.equal(
      typeof (capturedAgreementCtx as unknown as AgreementContextValue).agreementsChangeVersion,
      'number'
    );

    // Execute controller-level Agreement -> Payment refresh flow (generateBillingPeriods triggers onAgreementsChanged -> ctrl.refreshLoadedFinancialViews, without calling onPaymentsChanged back!)
    await ctrl.loadStayPayments(TENANT_1, STAY_1);
    await ctrl.loadPropertyAuditHistory();
    let paymentNotifyCalls = 0;
    const loopSafePaymentCtrl = createOwnerCtrl(db.client, {
      onPaymentsChanged: async () => {
        paymentNotifyCalls += 1;
      },
    });
    await loopSafePaymentCtrl.loadStayPayments(TENANT_1, STAY_1);
    await loopSafePaymentCtrl.loadPropertyAuditHistory();
    const initialPeriods = loopSafePaymentCtrl.getSnapshot().stayPayments.billingPeriods.length;

    const agreementCtrl = createAgreementController({
      resolveClient: () => ({ ok: true as const, client: agreementClient }),
      onAgreementsChanged: async () => {
        await loopSafePaymentCtrl.refreshLoadedFinancialViews();
      },
      getTodayIst: () => '2026-11-02',
    });
    agreementCtrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const genRes = await agreementCtrl.generateBillingPeriods({
      agreementId: AGR_1,
      throughDateExclusive: '2026-12-01',
    });
    assert.equal(genRes.ok, true);
    assert.equal(
      loopSafePaymentCtrl.getSnapshot().stayPayments.billingPeriods.length,
      initialPeriods + 1
    );
    assert.equal(
      loopSafePaymentCtrl
        .getSnapshot()
        .auditHistory.items.some((e) => e.action === 'billing_period_calculated'),
      true
    );
    // Crucial: refreshLoadedFinancialViews did NOT fire onPaymentsChanged back to AgreementProvider (zero loop!)
    assert.equal(paymentNotifyCalls, 0);

    agreementCtrl.dispose();
    loopSafePaymentCtrl.dispose();
    ctrl.dispose();
  });

  it('15. Existing pending-payment recovery regression: process death after commit reconciles, clears SecureStore, and refreshes auditHistory', async () => {
    const { storage, rawMap } = createMemorySecureStorage();
    const db = createIntegrationPaymentDb();
    let rpcCallIndex = 0;
    let deferredCommitPayload: Parameters<PaymentDbClientLike['recordRentPayment']>[0] | null = null;

    db.setOnRecordPaymentRpc(async (payload) => {
      rpcCallIndex += 1;
      // Hold visibility of committed row until simulated process restart so auto-reconcile remains unresolved & persists SecureStore lock
      deferredCommitPayload = payload;
      throw new Error('Network request failed while waiting for RPC response');
    });

    const ctrl1 = createOwnerCtrl(db.client, {
      pendingPaymentStorage: storage,
      generateIdempotencyKey: () => 'idem-key-pending-payment-1',
    });
    await ctrl1.loadPaymentMethods();

    const firstAttempt = await ctrl1.recordRentPayment({
      stayId: STAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      allocations: [{ billingPeriodId: PER_1, rupeesInput: '8500' }],
    });
    assert.equal(firstAttempt.ok, false);
    assert.equal(firstAttempt.outcome, 'ambiguous');
    assert.ok(ctrl1.getSnapshot().mutation.unresolvedAmbiguousPayment !== null);
    const pendingKey = buildPendingRentPaymentStorageKey(USER_OWNER, PROP_1);
    assert.ok(pendingKey);
    assert.ok((await storage.getItem(pendingKey)) !== null);
    assert.ok(rawMap.size > 0);
    ctrl1.dispose();

    // Backend committed before client died; now row is queryable on restart
    assert.ok(deferredCommitPayload !== null);
    const committedPayload: Parameters<PaymentDbClientLike['recordRentPayment']>[0] =
      deferredCommitPayload;
    db.insertPaymentAndAllocations({
      id: PAY_1,
      stayId: committedPayload.stayId,
      paymentDate: committedPayload.paymentDate,
      amountPaise: committedPayload.amountPaise,
      paymentMethodCode: committedPayload.paymentMethodCode,
      reference: committedPayload.reference,
      notes: committedPayload.notes,
      allocations: committedPayload.allocations,
      idempotencyKey: committedPayload.idempotencyKey,
      supersedesPaymentId: null,
    });

    // Restart with fresh controller
    const ctrl2 = createOwnerCtrl(db.client, {
      pendingPaymentStorage: storage,
    });
    await ctrl2.loadStayPayments(TENANT_1, STAY_1);
    await ctrl2.loadPropertyAuditHistory();
    await flushHydration();

    const verifyRes = await ctrl2.verifyPendingRentPayment();
    assert.equal(verifyRes.ok, true);
    if (verifyRes.ok) {
      assert.equal(verifyRes.data.paymentId, PAY_1);
      assert.equal(verifyRes.data.detail?.payment.id, PAY_1);
    }
    assert.equal(rpcCallIndex, 1); // Never re-called record_rent_payment RPC
    assert.equal(ctrl2.getSnapshot().mutation.unresolvedAmbiguousPayment, null);
    assert.equal(await storage.getItem(pendingKey), null);
    assert.equal(rawMap.size, 0);
    assert.equal(
      ctrl2
        .getSnapshot()
        .auditHistory.items.some((e) => e.action === 'payment_recorded'),
      true
    );
    ctrl2.dispose();
  });

  it('16. Existing pending-replacement recovery regression: process death reconciles replacement row, clears storage, and refreshes lineage & auditHistory', async () => {
    const { storage, rawMap } = createMemorySecureStorage();
    const db = createIntegrationPaymentDb({
      payments: [
        makePaymentRow({
          id: PAY_1,
          status: 'reversed',
          reversed_at: '2026-10-08T09:00:00Z',
          reversed_by: USER_OWNER,
          reversal_reason: 'Typo in method',
        }),
      ],
      auditLogs: [
        makeAuditRow({ id: auditUuid(1), entity_type: 'payment', entity_id: PAY_1 }),
      ],
    });

    let deferredReplacePayload: Parameters<PaymentDbClientLike['recordReplacementPayment']>[0] | null = null;
    db.setOnReplacePaymentRpc(async (payload) => {
      deferredReplacePayload = payload;
      throw new Error('Network request failed while waiting for replacement RPC');
    });

    const ctrl1 = createOwnerCtrl(db.client, { pendingPaymentStorage: storage });
    const replaceAttempt = await ctrl1.recordReplacementPayment({
      supersedesPaymentId: PAY_1,
      paymentDate: '2026-10-12',
      amountRupeesInput: '8500',
      paymentMethodCode: 'upi',
      reference: 'UTR-REP-REC',
      notes: 'Recovered replacement',
      allocations: [{ billingPeriodId: PER_1, rupeesInput: '8500' }],
    });
    assert.equal(replaceAttempt.ok, false);
    assert.equal(replaceAttempt.outcome, 'ambiguous');
    const replacementKey = buildPendingReplacementPaymentStorageKey(
      USER_OWNER,
      PROP_1
    );
    assert.ok(replacementKey);
    assert.ok((await storage.getItem(replacementKey)) !== null);
    assert.ok(rawMap.size > 0);
    ctrl1.dispose();

    assert.ok(deferredReplacePayload !== null);
    const committedReplace: Parameters<PaymentDbClientLike['recordReplacementPayment']>[0] =
      deferredReplacePayload;
    db.insertPaymentAndAllocations({
      id: PAY_2,
      stayId: STAY_1,
      paymentDate: committedReplace.paymentDate,
      amountPaise: committedReplace.amountPaise,
      paymentMethodCode: committedReplace.paymentMethodCode,
      reference: committedReplace.reference,
      notes: committedReplace.notes,
      allocations: committedReplace.allocations,
      idempotencyKey: null,
      supersedesPaymentId: committedReplace.supersedesPaymentId,
    });

    const ctrl2 = createOwnerCtrl(db.client, { pendingPaymentStorage: storage });
    await ctrl2.loadPaymentDetail(PAY_1);
    await ctrl2.loadPropertyAuditHistory();
    await flushHydration();

    const verifyRes = await ctrl2.verifyPendingReplacementPayment();
    assert.equal(verifyRes.ok, true);
    if (verifyRes.ok) {
      assert.equal(verifyRes.data.paymentId, PAY_2);
      assert.equal(verifyRes.data.supersededPaymentId, PAY_1);
    }
    assert.equal(db.calls.replacePaymentRpcCount, 1); // Verification only, zero duplicate RPC
    assert.equal(await storage.getItem(replacementKey), null);
    assert.equal(rawMap.size, 0);
    assert.equal(
      ctrl2.getSnapshot().detail.bundle?.supersedingPayment?.id,
      PAY_2
    );
    assert.equal(
      ctrl2
        .getSnapshot()
        .auditHistory.items.some(
          (e) => e.action === 'payment_recorded' && e.isReplacementPayment
        ),
      true
    );
    ctrl2.dispose();
  });

  it('17. Reports & navigation regression: Reports preserves summaries, owner audit navigation works, and detail navigation stays strict and non-inventive', () => {
    const reportsSource = readWorkspaceFile('src/app/(app)/reports/index.tsx');
    assert.ok(reportsSource.includes('REPORTS_PLANNED_CAPABILITIES'));
    assert.ok(reportsSource.includes('APP_ROUTES.REPORTS_AUDIT'));
    assert.ok(reportsSource.includes('permissions.canViewAuditReports'));
    assert.ok(reportsSource.includes('router.push(APP_ROUTES.REPORTS_AUDIT)'));

    const paymentItem = sanitizeFinancialAuditLogRow(
      makeAuditRow({
        entity_type: 'payment',
        entity_id: PAY_1,
        action: 'payment_recorded',
      })
    );
    // Strict boundary: plain sanitized audit item omits internal paymentId unless explicitly provided by safe caller
    assert.equal(resolveAuditPaymentDetailRoute(paymentItem), null);

    const paymentItemWithRef: SanitizedAuditItemWithOptionalPaymentRef = {
      ...paymentItem,
      paymentId: PAY_1,
    };
    assert.equal(
      resolveAuditPaymentDetailRoute(paymentItemWithRef),
      buildPaymentDetailRoute(PAY_1)
    );

    const allocationItemWithRef: SanitizedAuditItemWithOptionalPaymentRef = {
      ...sanitizeFinancialAuditLogRow(
        makeAuditRow({
          entity_type: 'payment_allocation',
          entity_id: ALLOC_1,
          action: 'allocation_created',
        })
      ),
      paymentId: PAY_1,
    };
    assert.equal(
      resolveAuditPaymentDetailRoute(allocationItemWithRef),
      buildPaymentDetailRoute(PAY_1)
    );

    // Unsupported entities return null even if paymentId is injected
    const unsupportedEntities: {
      type: FinancialAuditEntityType;
      action: FinancialAuditAction;
    }[] = [
      { type: 'security_deposit', action: 'deposit_created' },
      {
        type: 'security_deposit_transaction',
        action: 'deposit_receipt_recorded',
      },
      { type: 'billing_period', action: 'billing_period_calculated' },
    ];
    for (const entry of unsupportedEntities) {
      const sanitized = sanitizeFinancialAuditLogRow(
        makeAuditRow({
          entity_type: entry.type,
          action: entry.action,
        })
      );
      const itemWithRef: SanitizedAuditItemWithOptionalPaymentRef = {
        ...sanitized,
        paymentId: PAY_1,
      };
      assert.equal(resolveAuditPaymentDetailRoute(itemWithRef), null);
    }

    // Invalid UUID never produces a route
    const invalidRef: SanitizedAuditItemWithOptionalPaymentRef = {
      ...paymentItem,
      paymentId: 'not-a-valid-uuid',
    };
    assert.equal(resolveAuditPaymentDetailRoute(invalidRef), null);
  });
});
