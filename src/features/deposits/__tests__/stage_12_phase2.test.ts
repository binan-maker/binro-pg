/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { resolveAccessPermissions } from '@/features/access/permissions';
import {
  type PropertyInvalidationEvent,
  attachPropertyInvalidationSubscriber,
  createPropertyInvalidationBus,
} from '@/features/access/property-invalidation';
import {
  type RoutingSnapshotInput,
  evaluateRouteNavigation,
} from '@/features/access/route-guards';
import {
  computeDepositBalanceSummary,
  computePropertyDepositSummaryTotals,
} from '../balance';
import { createDepositController } from '../deposit-controller';
import { classifyAndMapDepositError } from '../errors';
import {
  parsePersistedPendingDepositReceipt,
  readPendingDepositReceipt,
  writePendingDepositReceipt,
} from '../pending-receipt-storage';
import {
  createCanonicalDepositReceiptSignature,
  generateDepositReceiptIdempotencyKey,
  validateCreateDepositInput,
  validateRecordDepositDeductionInput,
  validateRecordDepositReceiptInput,
  validateRecordDepositRefundInput,
  validateReverseDepositTransactionInput,
  validateSettleDepositInput,
} from '../validation';
import type {
  DepositDbClientLike,
  DepositPaymentMethodDbRow,
  DepositPostgrestErrorLike,
  DepositStayContextDbRow,
  DepositTenantSummaryDbRow,
  SecurityDepositDbRow,
  SecurityDepositTransactionDbRow,
} from '@/features/deposits/types';
import type { FinancialAuditLogSummaryDbRow, PaymentMethodRecord } from '@/features/payments/types';
import { createStayController } from '@/features/stays/stay-controller';
import type { StayDbClientLike, StayDbRow } from '@/features/stays/types';
import type { AuthSessionStorageAdapter } from '@/lib/supabase/types';
import {
  APP_ROUTES,
  buildCreateDepositRoute,
  buildDepositDetailRoute,
} from '@/types/navigation';

const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_2 = '33333333-3333-4333-8333-333333333332';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const STAY_2 = '44444444-4444-4444-8444-444444444442';
const STAY_CLOSED = '44444444-4444-4444-8444-444444444443';
const BED_1 = 'd1111111-1111-4111-8111-111111111111';
const BED_2 = 'd2222222-2222-4222-8222-222222222222';
const DEP_1 = '99999999-9999-4999-8999-999999999901';
const DEP_2 = '99999999-9999-4999-8999-999999999902';
const TXN_1 = '77777777-7777-4777-8777-777777777701';
const TXN_2 = '77777777-7777-4777-8777-777777777702';

const DEFAULT_METHODS: DepositPaymentMethodDbRow[] = [
  {
    code: 'cash',
    label: 'Cash',
    requires_reference: false,
    is_active: true,
    sort_order: 1,
    created_at: '2026-10-01T00:00:00Z',
  },
  {
    code: 'upi',
    label: 'UPI',
    requires_reference: true,
    is_active: true,
    sort_order: 2,
    created_at: '2026-10-01T00:00:00Z',
  },
  {
    code: 'legacy_cheque',
    label: 'Cheque (Legacy)',
    requires_reference: true,
    is_active: false,
    sort_order: 9,
    created_at: '2026-10-01T00:00:00Z',
  },
];

const METHOD_RECORDS: PaymentMethodRecord[] = DEFAULT_METHODS.map((m) => ({
  code: m.code,
  label: m.label,
  requiresReference: m.requires_reference,
  isActive: m.is_active,
  sortOrder: m.sort_order,
  createdAt: m.created_at,
}));

function createMemoryStorage(): AuthSessionStorageAdapter & {
  map: Map<string, string>;
  failReads: boolean;
  failWrites: boolean;
} {
  const map = new Map<string, string>();
  return {
    map,
    failReads: false,
    failWrites: false,
    async getItem(key: string) {
      if (this.failReads) {
        throw new Error('SecureStore read failure');
      }
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      if (this.failWrites) {
        throw new Error('SecureStore write failure');
      }
      map.set(key, value);
    },
    async removeItem(key: string) {
      map.delete(key);
    },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 10));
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

interface MockDepositDbState {
  deposits: SecurityDepositDbRow[];
  transactions: SecurityDepositTransactionDbRow[];
  stays: DepositStayContextDbRow[];
  tenants: DepositTenantSummaryDbRow[];
  auditLogs: FinancialAuditLogSummaryDbRow[];
  auditLogQueryCount: number;
  rpcCalls: string[];
  nextCreateError?: DepositPostgrestErrorLike | null;
  nextCreateCommitBeforeError?: SecurityDepositDbRow | null;
  nextReceiptError?: DepositPostgrestErrorLike | null;
  nextReceiptCommitBeforeError?: SecurityDepositTransactionDbRow | null;
  nextDeductionError?: DepositPostgrestErrorLike | null;
  nextDeductionCommitBeforeError?: SecurityDepositTransactionDbRow | null;
  nextRefundError?: DepositPostgrestErrorLike | null;
  nextRefundCommitBeforeError?: SecurityDepositTransactionDbRow | null;
  nextReverseError?: DepositPostgrestErrorLike | null;
  nextReverseCommitBeforeError?: { txnId: string; reason: string } | null;
  nextSettleError?: DepositPostgrestErrorLike | null;
  nextSettleCommitBeforeError?: { depositId: string; notes: string | null } | null;
}

function makeMockDepositDb(
  initial?: Partial<MockDepositDbState>
): { db: DepositDbClientLike; state: MockDepositDbState } {
  const state: MockDepositDbState = {
    deposits: initial?.deposits ? [...initial.deposits] : [],
    transactions: initial?.transactions ? [...initial.transactions] : [],
    stays: initial?.stays
      ? [...initial.stays]
      : [
          {
            id: STAY_1,
            property_id: PROP_1,
            tenant_id: TENANT_1,
            bed_id: BED_1,
            previous_stay_id: null,
            check_in_date: '2026-10-01',
            check_out_date: null,
            status: 'active',
          },
          {
            id: STAY_2,
            property_id: PROP_1,
            tenant_id: TENANT_2,
            bed_id: BED_2,
            previous_stay_id: null,
            check_in_date: '2026-10-05',
            check_out_date: null,
            status: 'active',
          },
          {
            id: STAY_CLOSED,
            property_id: PROP_1,
            tenant_id: TENANT_2,
            bed_id: BED_2,
            previous_stay_id: null,
            check_in_date: '2026-08-01',
            check_out_date: '2026-09-30',
            status: 'vacated',
          },
        ],
    tenants: initial?.tenants
      ? [...initial.tenants]
      : [
          {
            id: TENANT_1,
            property_id: PROP_1,
            full_name: 'Aarav Sharma',
            phone_e164: '+919876543210',
            status: 'active',
          },
          {
            id: TENANT_2,
            property_id: PROP_1,
            full_name: 'Diya Nair',
            phone_e164: '+919876543211',
            status: 'active',
          },
        ],
    auditLogs: initial?.auditLogs ? [...initial.auditLogs] : [],
    auditLogQueryCount: 0,
    rpcCalls: [],
  };

  let idCounter = 10;

  const db: DepositDbClientLike = {
    async listPaymentMethods() {
      return { data: [...DEFAULT_METHODS], error: null };
    },

    async listDepositsForProperty(propertyId, options) {
      let rows = state.deposits.filter((d) => d.property_id === propertyId);
      if (options.statusFilter && options.statusFilter !== 'all') {
        rows = rows.filter((d) => d.status === options.statusFilter);
      }
      return {
        data: rows.slice(options.offset, options.offset + options.limit),
        error: null,
      };
    },

    async listAllDepositsForProperty(propertyId) {
      return {
        data: state.deposits.filter((d) => d.property_id === propertyId),
        error: null,
      };
    },

    async getDepositById(propertyId, depositId) {
      return {
        data:
          state.deposits.find(
            (d) => d.property_id === propertyId && d.id === depositId
          ) ?? null,
        error: null,
      };
    },

    async getDepositByStayId(propertyId, stayId) {
      return {
        data:
          state.deposits.find(
            (d) => d.property_id === propertyId && d.stay_id === stayId
          ) ?? null,
        error: null,
      };
    },

    async listDepositTransactionsForDeposit(propertyId, depositId, options) {
      let rows = state.transactions.filter(
        (t) => t.property_id === propertyId && t.deposit_id === depositId
      );
      if (options?.typeFilter && options.typeFilter !== 'all') {
        rows = rows.filter((t) => t.transaction_type === options.typeFilter);
      }
      if (options?.statusFilter && options.statusFilter !== 'all') {
        rows = rows.filter((t) => t.status === options.statusFilter);
      }
      const offset = options?.offset ?? 0;
      const limit = options?.limit ?? rows.length + 1;
      return { data: rows.slice(offset, offset + limit), error: null };
    },

    async listDepositTransactionsForDeposits(propertyId, depositIds) {
      const set = new Set(depositIds);
      return {
        data: state.transactions.filter(
          (t) => t.property_id === propertyId && set.has(t.deposit_id)
        ),
        error: null,
      };
    },

    async getDepositTransactionById(propertyId, transactionId) {
      return {
        data:
          state.transactions.find(
            (t) => t.property_id === propertyId && t.id === transactionId
          ) ?? null,
        error: null,
      };
    },

    async getDepositTransactionByIdempotencyKey(propertyId, idempotencyKey) {
      return {
        data:
          state.transactions.find(
            (t) =>
              t.property_id === propertyId &&
              t.idempotency_key === idempotencyKey
          ) ?? null,
        error: null,
      };
    },

    async listStaysByIds(propertyId, stayIds) {
      const set = new Set(stayIds);
      return {
        data: state.stays.filter(
          (s) => s.property_id === propertyId && set.has(s.id)
        ),
        error: null,
      };
    },

    async listActiveStaysForProperty(propertyId) {
      return {
        data: state.stays.filter(
          (s) => s.property_id === propertyId && s.status === 'active'
        ),
        error: null,
      };
    },

    async listTenantsByIds(propertyId, tenantIds) {
      const set = new Set(tenantIds);
      return {
        data: state.tenants.filter(
          (t) => t.property_id === propertyId && set.has(t.id)
        ),
        error: null,
      };
    },

    async listAuditLogsForDeposit(propertyId, depositId, transactionIds) {
      state.auditLogQueryCount += 1;
      const txnSet = new Set(transactionIds);
      const matching = state.auditLogs.filter(
        (log) =>
          log.property_id === propertyId &&
          (log.security_deposit_id === depositId ||
            (log.security_deposit_transaction_id !== null &&
              txnSet.has(log.security_deposit_transaction_id)))
      );
      return { data: matching, error: null };
    },

    async createSecurityDeposit({ stayId, expectedAmountPaise, notes }) {
      state.rpcCalls.push('create_security_deposit');
      if (state.nextCreateCommitBeforeError) {
        state.deposits.push(state.nextCreateCommitBeforeError);
        state.nextCreateCommitBeforeError = null;
      }
      if (state.nextCreateError) {
        const err = state.nextCreateError;
        state.nextCreateError = null;
        return { data: null, error: err };
      }
      const stay = state.stays.find((s) => s.id === stayId);
      if (!stay || stay.status !== 'active') {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Security deposits can only be created for active stays.',
          },
        };
      }
      if (state.deposits.some((d) => d.stay_id === stayId)) {
        return {
          data: null,
          error: {
            code: '23505',
            message:
              'duplicate key value violates unique constraint "security_deposits_stay_uq"',
          },
        };
      }
      idCounter += 1;
      const newId = `99999999-9999-4999-8999-9999999999${String(idCounter).padStart(2, '0')}`;
      state.deposits.push({
        id: newId,
        property_id: stay.property_id,
        stay_id: stay.id,
        tenant_id: stay.tenant_id,
        expected_amount_paise: expectedAmountPaise,
        status: 'open',
        notes,
        settled_at: null,
        settled_by: null,
        settlement_notes: null,
        created_by: USER_OWNER,
        created_at: '2026-10-10T10:00:00Z',
        updated_at: '2026-10-10T10:00:00Z',
      });
      return { data: newId, error: null };
    },

    async recordSecurityDepositReceipt(params) {
      state.rpcCalls.push('record_security_deposit_receipt');
      if (state.nextReceiptCommitBeforeError) {
        state.transactions.push(state.nextReceiptCommitBeforeError);
        state.nextReceiptCommitBeforeError = null;
      }
      if (state.nextReceiptError) {
        const err = state.nextReceiptError;
        state.nextReceiptError = null;
        return { data: null, error: err };
      }
      const dep = state.deposits.find((d) => d.id === params.depositId);
      if (!dep) {
        return {
          data: null,
          error: { code: 'P0002', message: 'Security deposit not found.' },
        };
      }
      const existing = state.transactions.find(
        (t) =>
          t.property_id === dep.property_id &&
          t.idempotency_key === params.idempotencyKey
      );
      if (existing) {
        const hash = JSON.stringify({
          d: params.depositId,
          dt: params.transactionDate,
          a: params.amountPaise,
          m: params.paymentMethodCode,
          r: params.reference,
          n: params.reason,
        });
        if (existing.idempotency_request_hash === hash) {
          return { data: existing.id, error: null };
        }
        return {
          data: null,
          error: {
            code: '23514',
            message:
              'Idempotency key already used with different request parameters',
          },
        };
      }
      if (dep.status !== 'open') {
        return {
          data: null,
          error: {
            code: '23514',
            message:
              'Cannot modify transactions on a settled security deposit',
          },
        };
      }
      idCounter += 1;
      const newId = `77777777-7777-4777-8777-7777777777${String(idCounter).padStart(2, '0')}`;
      state.transactions.unshift({
        id: newId,
        deposit_id: dep.id,
        property_id: dep.property_id,
        stay_id: dep.stay_id,
        tenant_id: dep.tenant_id,
        transaction_type: 'receipt',
        transaction_date: params.transactionDate,
        amount_paise: params.amountPaise,
        payment_method_code: params.paymentMethodCode,
        reference: params.reference,
        reason: params.reason,
        status: 'posted',
        reversed_at: null,
        reversed_by: null,
        reversal_reason: null,
        idempotency_key: params.idempotencyKey,
        idempotency_request_hash: JSON.stringify({
          d: params.depositId,
          dt: params.transactionDate,
          a: params.amountPaise,
          m: params.paymentMethodCode,
          r: params.reference,
          n: params.reason,
        }),
        recorded_by: USER_OWNER,
        created_at: '2026-10-10T11:00:00Z',
        updated_at: '2026-10-10T11:00:00Z',
      });
      return { data: newId, error: null };
    },

    async recordSecurityDepositDeduction(params) {
      state.rpcCalls.push('record_security_deposit_deduction');
      if (state.nextDeductionCommitBeforeError) {
        state.transactions.push(state.nextDeductionCommitBeforeError);
        state.nextDeductionCommitBeforeError = null;
      }
      if (state.nextDeductionError) {
        const err = state.nextDeductionError;
        state.nextDeductionError = null;
        return { data: null, error: err };
      }
      const dep = state.deposits.find((d) => d.id === params.depositId);
      if (!dep || dep.status !== 'open') {
        return {
          data: null,
          error: {
            code: '23514',
            message:
              'Cannot modify transactions on a settled security deposit',
          },
        };
      }
      idCounter += 1;
      const newId = `77777777-7777-4777-8777-7777777777${String(idCounter).padStart(2, '0')}`;
      state.transactions.unshift({
        id: newId,
        deposit_id: dep.id,
        property_id: dep.property_id,
        stay_id: dep.stay_id,
        tenant_id: dep.tenant_id,
        transaction_type: 'deduction',
        transaction_date: params.transactionDate,
        amount_paise: params.amountPaise,
        payment_method_code: null,
        reference: null,
        reason: params.reason,
        status: 'posted',
        reversed_at: null,
        reversed_by: null,
        reversal_reason: null,
        idempotency_key: null,
        idempotency_request_hash: null,
        recorded_by: USER_OWNER,
        created_at: '2026-10-10T12:00:00Z',
        updated_at: '2026-10-10T12:00:00Z',
      });
      return { data: newId, error: null };
    },

    async recordSecurityDepositRefund(params) {
      state.rpcCalls.push('record_security_deposit_refund');
      if (state.nextRefundCommitBeforeError) {
        state.transactions.push(state.nextRefundCommitBeforeError);
        state.nextRefundCommitBeforeError = null;
      }
      if (state.nextRefundError) {
        const err = state.nextRefundError;
        state.nextRefundError = null;
        return { data: null, error: err };
      }
      const dep = state.deposits.find((d) => d.id === params.depositId);
      if (!dep || dep.status !== 'open') {
        return {
          data: null,
          error: {
            code: '23514',
            message:
              'Cannot modify transactions on a settled security deposit',
          },
        };
      }
      idCounter += 1;
      const newId = `77777777-7777-4777-8777-7777777777${String(idCounter).padStart(2, '0')}`;
      state.transactions.unshift({
        id: newId,
        deposit_id: dep.id,
        property_id: dep.property_id,
        stay_id: dep.stay_id,
        tenant_id: dep.tenant_id,
        transaction_type: 'refund',
        transaction_date: params.transactionDate,
        amount_paise: params.amountPaise,
        payment_method_code: params.paymentMethodCode,
        reference: params.reference,
        reason: params.reason,
        status: 'posted',
        reversed_at: null,
        reversed_by: null,
        reversal_reason: null,
        idempotency_key: null,
        idempotency_request_hash: null,
        recorded_by: USER_OWNER,
        created_at: '2026-10-10T13:00:00Z',
        updated_at: '2026-10-10T13:00:00Z',
      });
      return { data: newId, error: null };
    },

    async reverseSecurityDepositTransaction({ transactionId, reversalReason }) {
      state.rpcCalls.push('reverse_security_deposit_transaction');
      if (state.nextReverseCommitBeforeError) {
        const { txnId, reason } = state.nextReverseCommitBeforeError;
        state.nextReverseCommitBeforeError = null;
        const target = state.transactions.find((t) => t.id === txnId);
        if (target) {
          target.status = 'reversed';
          target.reversal_reason = reason;
          target.reversed_at = '2026-10-10T14:00:00Z';
          target.reversed_by = USER_OWNER;
        }
      }
      if (state.nextReverseError) {
        const err = state.nextReverseError;
        state.nextReverseError = null;
        return { data: null, error: err };
      }
      const txn = state.transactions.find((t) => t.id === transactionId);
      if (!txn) {
        return {
          data: null,
          error: { code: 'P0002', message: 'Transaction not found.' },
        };
      }
      txn.status = 'reversed';
      txn.reversal_reason = reversalReason;
      txn.reversed_at = '2026-10-10T14:00:00Z';
      txn.reversed_by = USER_OWNER;
      return { data: null, error: null };
    },

    async settleSecurityDeposit({ depositId, settlementNotes }) {
      state.rpcCalls.push('settle_security_deposit');
      if (state.nextSettleCommitBeforeError) {
        const { depositId: targetId, notes } = state.nextSettleCommitBeforeError;
        state.nextSettleCommitBeforeError = null;
        const dep = state.deposits.find((d) => d.id === targetId);
        if (dep) {
          dep.status = 'settled';
          dep.settled_at = '2026-10-10T15:00:00Z';
          dep.settled_by = USER_OWNER;
          dep.settlement_notes = notes;
        }
      }
      if (state.nextSettleError) {
        const err = state.nextSettleError;
        state.nextSettleError = null;
        return { data: null, error: err };
      }
      const dep = state.deposits.find((d) => d.id === depositId);
      if (!dep) {
        return {
          data: null,
          error: { code: 'P0002', message: 'Deposit not found.' },
        };
      }
      dep.status = 'settled';
      dep.settled_at = '2026-10-10T15:00:00Z';
      dep.settled_by = USER_OWNER;
      dep.settlement_notes = settlementNotes;
      return { data: null, error: null };
    },
  };

  return { db, state };
}

describe('Stage 12 Phase 2 — Security Deposit Management', () => {
  it('1. computes integer-paise deposit balance summaries accurately including large BigInt values and property totals', () => {
    const baseDeposit = {
      id: DEP_1,
      status: 'open' as const,
      expectedAmountPaise: 1000000, // ₹10,000
    };

    const empty = computeDepositBalanceSummary({
      deposit: baseDeposit,
      transactions: [],
    });
    assert.equal(empty.heldBalancePaise, 0);
    assert.equal(empty.remainingToCollectPaise, 1000000);
    assert.equal(empty.excessOverExpectedPaise, 0);
    assert.equal(empty.canSettle, true);

    const partial = computeDepositBalanceSummary({
      deposit: baseDeposit,
      transactions: [
        {
          depositId: DEP_1,
          transactionType: 'receipt',
          amountPaise: 600000,
          status: 'posted',
        },
        {
          depositId: DEP_1,
          transactionType: 'receipt',
          amountPaise: 500000,
          status: 'reversed',
        },
        {
          depositId: DEP_1,
          transactionType: 'deduction',
          amountPaise: 150000,
          status: 'posted',
        },
        {
          depositId: DEP_1,
          transactionType: 'refund',
          amountPaise: 250000,
          status: 'posted',
        },
      ],
    });
    assert.equal(partial.receiptTotalPaise, 600000);
    assert.equal(partial.deductionTotalPaise, 150000);
    assert.equal(partial.refundTotalPaise, 250000);
    assert.equal(partial.heldBalancePaise, 200000);
    assert.equal(partial.reversedTotalPaise, 500000);
    assert.equal(partial.remainingToCollectPaise, 400000);
    assert.equal(partial.canSettle, false);

    // Null expected amount & zero held balance after full refund + deduction -> canSettle = true
    const settleReady = computeDepositBalanceSummary({
      deposit: { id: DEP_1, status: 'open', expectedAmountPaise: null },
      transactions: [
        {
          depositId: DEP_1,
          transactionType: 'receipt',
          amountPaise: 500000,
          status: 'posted',
        },
        {
          depositId: DEP_1,
          transactionType: 'deduction',
          amountPaise: 100000,
          status: 'posted',
        },
        {
          depositId: DEP_1,
          transactionType: 'refund',
          amountPaise: 400000,
          status: 'posted',
        },
      ],
    });
    assert.equal(settleReady.heldBalancePaise, 0);
    assert.equal(settleReady.remainingToCollectPaise, null);
    assert.equal(settleReady.canSettle, true);

    const settled = computeDepositBalanceSummary({
      deposit: { id: DEP_1, status: 'settled', expectedAmountPaise: 500000 },
      transactions: [],
    });
    assert.equal(settled.canSettle, false);

    // BigInt precision above 2^31
    const bigSummary = computeDepositBalanceSummary({
      deposit: { id: DEP_2, status: 'open', expectedAmountPaise: 5000000000 },
      transactions: [
        {
          depositId: DEP_2,
          transactionType: 'receipt',
          amountPaise: 3000000000,
          status: 'posted',
        },
        {
          depositId: DEP_2,
          transactionType: 'receipt',
          amountPaise: 2500000000,
          status: 'posted',
        },
      ],
    });
    assert.equal(bigSummary.receiptTotalPaise, 5500000000);
    assert.equal(bigSummary.excessOverExpectedPaise, 500000000);
    assert.equal(bigSummary.remainingToCollectPaise, 0);

    const propertyTotals = computePropertyDepositSummaryTotals({
      items: [
        {
          deposit: {
            id: DEP_1,
            propertyId: PROP_1,
            stayId: STAY_1,
            tenantId: TENANT_1,
            expectedAmountPaise: 1000000,
            status: 'open',
            notes: null,
            settledAt: null,
            settledBy: null,
            settlementNotes: null,
            createdBy: USER_OWNER,
            createdAt: '',
            updatedAt: '',
          },
          balance: partial,
        },
        {
          deposit: {
            id: DEP_2,
            propertyId: PROP_1,
            stayId: STAY_2,
            tenantId: TENANT_2,
            expectedAmountPaise: null,
            status: 'settled',
            notes: null,
            settledAt: '2026-10-10T00:00:00Z',
            settledBy: USER_OWNER,
            settlementNotes: 'Done',
            createdBy: USER_OWNER,
            createdAt: '',
            updatedAt: '',
          },
          balance: settled,
        },
      ],
    });
    assert.equal(propertyTotals.openCount, 1);
    assert.equal(propertyTotals.settledCount, 1);
    assert.equal(propertyTotals.totalHeldBalancePaise, 200000);
    assert.equal(propertyTotals.openWithPositiveHeldCount, 1);
    assert.equal(propertyTotals.openWithZeroHeldCount, 0);
  });

  it('2. enforces client validation rules aligned with backend CHECK constraints and maps SQLSTATE errors safely', () => {
    assert.equal(
      validateCreateDepositInput({
        stayId: STAY_1,
        expectedAmountRupeesInput: '',
        notes: '  Standard refundable deposit  ',
      }).ok,
      true
    );
    assert.equal(
      validateCreateDepositInput({
        stayId: STAY_1,
        expectedAmountRupeesInput: '0',
      }).ok,
      true
    );
    assert.equal(
      validateCreateDepositInput({
        stayId: STAY_1,
        expectedAmountRupeesInput: '-10',
      }).ok,
      false
    );

    const receiptWithMissingRef = validateRecordDepositReceiptInput(
      {
        depositId: DEP_1,
        transactionDate: '2026-10-10',
        amountRupeesInput: '5000',
        paymentMethodCode: 'upi',
        reference: '',
      },
      { methods: METHOD_RECORDS, depositStatus: 'open' }
    );
    assert.equal(receiptWithMissingRef.ok, false);

    const receiptInactiveMethod = validateRecordDepositReceiptInput(
      {
        depositId: DEP_1,
        transactionDate: '2026-10-10',
        amountRupeesInput: '5000',
        paymentMethodCode: 'legacy_cheque',
        reference: 'CHQ-1',
      },
      { methods: METHOD_RECORDS, depositStatus: 'open' }
    );
    assert.equal(receiptInactiveMethod.ok, false);

    const deductionNoReason = validateRecordDepositDeductionInput(
      {
        depositId: DEP_1,
        transactionDate: '2026-10-10',
        amountRupeesInput: '500',
        reason: '   ',
      },
      { depositStatus: 'open', heldBalancePaise: 100000 }
    );
    assert.equal(deductionNoReason.ok, false);

    const deductionExceeds = validateRecordDepositDeductionInput(
      {
        depositId: DEP_1,
        transactionDate: '2026-10-10',
        amountRupeesInput: '1500',
        reason: 'Key replacement',
      },
      { depositStatus: 'open', heldBalancePaise: 100000 }
    );
    assert.equal(deductionExceeds.ok, false);

    const refundExceeds = validateRecordDepositRefundInput(
      {
        depositId: DEP_1,
        transactionDate: '2026-10-10',
        amountRupeesInput: '1200',
        paymentMethodCode: 'cash',
      },
      { methods: METHOD_RECORDS, depositStatus: 'open', heldBalancePaise: 100000 }
    );
    assert.equal(refundExceeds.ok, false);

    const reverseReceiptDropsBelowZero = validateReverseDepositTransactionInput(
      { transactionId: TXN_1, reversalReason: 'Wrong entry' },
      {
        depositStatus: 'open',
        transactionStatus: 'posted',
        transactionType: 'receipt',
        transactionAmountPaise: 500000,
        heldBalancePaise: 300000,
      }
    );
    assert.equal(reverseReceiptDropsBelowZero.ok, false);

    const settleNonZero = validateSettleDepositInput(
      { depositId: DEP_1, settlementNotes: 'Close' },
      { depositStatus: 'open', heldBalancePaise: 100 }
    );
    assert.equal(settleNonZero.ok, false);

    assert.equal(
      classifyAndMapDepositError(
        {
          code: '23505',
          message:
            'duplicate key value violates unique constraint "security_deposits_stay_uq"',
        },
        'create_deposit'
      ).category,
      'deposit_exists_for_stay'
    );
    assert.equal(
      classifyAndMapDepositError(
        {
          code: '23514',
          message:
            'Security deposit cannot be settled with non-zero held balance (10000 paise)',
        },
        'settle_deposit'
      ).category,
      'held_balance_non_zero'
    );
    assert.equal(
      classifyAndMapDepositError(
        { code: '42501', message: 'permission denied' },
        'record_receipt'
      ).category,
      'permission'
    );
  });

  it('3. enforces owner vs warden RBAC, route guards, audit-log restriction for wardens, and archived property fail-closed checks', async () => {
    const ownerPerms = resolveAccessPermissions('owner', {
      id: PROP_1,
      name: 'PG One',
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      ownerUserId: USER_OWNER,
      membershipId: null,
      membershipStatus: null,
      createdAt: '2026-10-01T00:00:00Z',
      status: 'active',
      role: 'owner',
    });
    assert.equal(ownerPerms.canViewDeposits, true);
    assert.equal(ownerPerms.canManageDeposits, true);
    assert.equal(ownerPerms.canViewAuditReports, true);

    const wardenPerms = resolveAccessPermissions('warden', {
      id: PROP_1,
      name: 'PG One',
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      ownerUserId: USER_OWNER,
      membershipId: 'm1',
      membershipStatus: 'active',
      createdAt: '2026-10-01T00:00:00Z',
      status: 'active',
      role: 'warden',
    });
    assert.equal(wardenPerms.canViewDeposits, true);
    assert.equal(wardenPerms.canManageDeposits, false);
    assert.equal(wardenPerms.canViewAuditReports, false);

    // Route guards: /deposits and /deposits/[depositId] allow owner & warden; /deposits/create is owner-only
    assert.equal(
      evaluateRouteNavigation(
        '/deposits',
        makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
      ).allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation(
        '/deposits/[depositId]',
        makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
      ).allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation(
        '/deposits/create',
        makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
      ).allowed,
      false
    );
    assert.equal(
      evaluateRouteNavigation('/deposits/create', makeRoutingInput()).allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation(
        '/deposits',
        makeRoutingInput({
          isAuthenticated: false,
          accessStatus: 'unauthenticated',
          activeRole: null,
        })
      ).redirectTo,
      APP_ROUTES.SIGN_IN
    );

    const { db, state } = makeMockDepositDb({
      deposits: [
        {
          id: DEP_1,
          property_id: PROP_1,
          stay_id: STAY_1,
          tenant_id: TENANT_1,
          expected_amount_paise: 1000000,
          status: 'open',
          notes: null,
          settled_at: null,
          settled_by: null,
          settlement_notes: null,
          created_by: USER_OWNER,
          created_at: '2026-10-01T00:00:00Z',
          updated_at: '2026-10-01T00:00:00Z',
        },
      ],
    });

    const controller = createDepositController({
      resolveClient: () => ({ ok: true, client: db }),
      getTodayIst: () => '2026-10-10',
    });

    controller.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await controller.loadDepositDetail(DEP_1);
    const wardenDetail = controller.getSnapshot().detail.bundle;
    assert.ok(wardenDetail);
    assert.equal(wardenDetail.auditLogs.status, 'hidden');
    assert.equal(state.auditLogQueryCount, 0);

    // Every mutation must fail closed for warden without calling RPCs
    const cRes = await controller.createSecurityDeposit({ stayId: STAY_2 });
    const rRes = await controller.recordDepositReceipt({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '1000',
      paymentMethodCode: 'cash',
    });
    const dRes = await controller.recordDepositDeduction({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '100',
      reason: 'Damage',
    });
    const rfRes = await controller.recordDepositRefund({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '100',
      paymentMethodCode: 'cash',
    });
    const rvRes = await controller.reverseDepositTransaction({
      transactionId: TXN_1,
      reversalReason: 'Test',
    });
    const sRes = await controller.settleSecurityDeposit({ depositId: DEP_1 });

    for (const res of [cRes, rRes, dRes, rfRes, rvRes, sRes]) {
      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.category, 'permission');
      }
    }
    assert.equal(state.rpcCalls.length, 0);

    // Owner on archived property must also be blocked from mutating
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });
    const archivedRes = await controller.settleSecurityDeposit({
      depositId: DEP_1,
    });
    assert.equal(archivedRes.ok, false);
    if (!archivedRes.ok) {
      assert.equal(archivedRes.category, 'permission');
    }
    controller.dispose();
  });

  it('4. handles create_security_deposit ambiguity reconciliation and idempotent receipt lock/recovery without duplicates', async () => {
    const storage = createMemoryStorage();
    const { db, state } = makeMockDepositDb();
    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    const unsub = bus.subscribe((ev) => events.push(ev));

    let keySeq = 0;
    const controller = createDepositController({
      resolveClient: () => ({ ok: true, client: db }),
      getTodayIst: () => '2026-10-10',
      pendingReceiptStorage: storage,
      generateIdempotencyKey: () => `dep_key_${++keySeq}`,
      invalidationBus: bus,
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // Ambiguous network error AFTER backend commit -> reconciled cleanly by stay_id
    state.nextCreateCommitBeforeError = {
      id: DEP_1,
      property_id: PROP_1,
      stay_id: STAY_1,
      tenant_id: TENANT_1,
      expected_amount_paise: 1000000,
      status: 'open',
      notes: 'Initial deposit',
      settled_at: null,
      settled_by: null,
      settlement_notes: null,
      created_by: USER_OWNER,
      created_at: '2026-10-10T10:00:00Z',
      updated_at: '2026-10-10T10:00:00Z',
    };
    state.nextCreateError = { message: 'Failed to fetch' };

    const createRes = await controller.createSecurityDeposit({
      stayId: STAY_1,
      expectedAmountRupeesInput: '10000',
      notes: '  Initial deposit ',
    });
    assert.equal(createRes.ok, true);
    if (createRes.ok) {
      assert.equal(createRes.reconciled, true);
      assert.equal(createRes.data.id, DEP_1);
    }
    assert.equal(events.length, 1);
    assert.equal(events[0].source, 'deposits');
    assert.ok(events[0].domains.includes('deposits'));
    assert.ok(events[0].domains.includes('stays'));

    // Ambiguous receipt where RPC failed BEFORE committing -> recovery lock stays persisted
    state.nextReceiptError = { message: 'Network request failed' };
    const failedReceipt = await controller.recordDepositReceipt({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '5000',
      paymentMethodCode: 'upi',
      reference: 'UPI-123',
      reason: 'Move-in advance',
    });
    assert.equal(failedReceipt.ok, false);
    if (!failedReceipt.ok) {
      assert.equal(failedReceipt.outcome, 'ambiguous');
    }
    assert.ok(controller.getSnapshot().mutation.unresolvedAmbiguousReceipt);
    const readStored = await readPendingDepositReceipt(
      storage,
      USER_OWNER,
      PROP_1
    );
    assert.equal(readStored.status, 'ok');
    // Failed ambiguous receipt emits ZERO invalidation events
    assert.equal(events.length, 1);

    // Attempting to submit DIFFERENT receipt payload while pending lock exists is blocked
    const mismatchAttempt = await controller.recordDepositReceipt({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '7000',
      paymentMethodCode: 'cash',
    });
    assert.equal(mismatchAttempt.ok, false);
    if (!mismatchAttempt.ok) {
      assert.equal(mismatchAttempt.category, 'idempotency_conflict');
    }

    // Verify & retry exact receipt reuses same idempotency_key, succeeds, and clears recovery lock
    const verifyRes = await controller.verifyPendingDepositReceipt({
      allowSubmitWithSameKey: true,
    });
    assert.equal(verifyRes.ok, true);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousReceipt,
      null
    );
    const afterVerifyStorage = await readPendingDepositReceipt(
      storage,
      USER_OWNER,
      PROP_1
    );
    assert.equal(afterVerifyStorage.status, 'empty');
    assert.equal(events.length, 2);

    unsub();
    controller.dispose();
  });

  it('5. FAILS CLOSED on ambiguous deductions and refunds (never auto-retries or guesses) and supports full reversal & settlement lifecycle', async () => {
    const { db, state } = makeMockDepositDb({
      deposits: [
        {
          id: DEP_1,
          property_id: PROP_1,
          stay_id: STAY_1,
          tenant_id: TENANT_1,
          expected_amount_paise: 1000000,
          status: 'open',
          notes: null,
          settled_at: null,
          settled_by: null,
          settlement_notes: null,
          created_by: USER_OWNER,
          created_at: '2026-10-01T00:00:00Z',
          updated_at: '2026-10-01T00:00:00Z',
        },
      ],
      transactions: [
        {
          id: TXN_1,
          deposit_id: DEP_1,
          property_id: PROP_1,
          stay_id: STAY_1,
          tenant_id: TENANT_1,
          transaction_type: 'receipt',
          transaction_date: '2026-10-01',
          amount_paise: 1000000,
          payment_method_code: 'upi',
          reference: 'UPI-001',
          reason: null,
          status: 'posted',
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          idempotency_key: 'k1',
          idempotency_request_hash: 'h1',
          recorded_by: USER_OWNER,
          created_at: '2026-10-01T10:00:00Z',
          updated_at: '2026-10-01T10:00:00Z',
        },
      ],
    });

    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    const unsub = bus.subscribe((ev) => events.push(ev));

    const controller = createDepositController({
      resolveClient: () => ({ ok: true, client: db }),
      getTodayIst: () => '2026-10-10',
      invalidationBus: bus,
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await controller.loadDepositDetail(DEP_1);

    // Ambiguous deduction even though it committed on server -> MUST NOT auto-retry or claim success
    state.nextDeductionCommitBeforeError = {
      id: TXN_2,
      deposit_id: DEP_1,
      property_id: PROP_1,
      stay_id: STAY_1,
      tenant_id: TENANT_1,
      transaction_type: 'deduction',
      transaction_date: '2026-10-10',
      amount_paise: 200000,
      payment_method_code: null,
      reference: null,
      reason: 'Painting & cleaning',
      status: 'posted',
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
      idempotency_key: null,
      idempotency_request_hash: null,
      recorded_by: USER_OWNER,
      created_at: '2026-10-10T10:00:00Z',
      updated_at: '2026-10-10T10:00:00Z',
    };
    state.nextDeductionError = { message: 'Network connection lost' };

    const deductAmbig = await controller.recordDepositDeduction({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '2000',
      reason: 'Painting & cleaning',
    });
    assert.equal(deductAmbig.ok, false);
    if (!deductAmbig.ok) {
      assert.equal(deductAmbig.outcome, 'ambiguous');
    }
    assert.equal(
      state.rpcCalls.filter((c) => c === 'record_security_deposit_deduction')
        .length,
      1
    );
    assert.equal(events.length, 0);
    const warningState =
      controller.getSnapshot().mutation.unresolvedAmbiguousNonIdempotentTxn;
    assert.ok(warningState);
    assert.equal(warningState.transactionType, 'deduction');
    // Refreshed read-only view allows user to inspect TXN_2 safely
    assert.equal(
      controller.getSnapshot().detail.bundle?.balance.heldBalancePaise,
      800000
    );

    controller.dismissNonIdempotentAmbiguityWarning();

    // Ambiguous refund -> MUST fail closed and NOT auto-retry
    state.nextRefundError = { message: 'Failed to fetch' };
    const refundAmbig = await controller.recordDepositRefund({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '8000',
      paymentMethodCode: 'cash',
    });
    assert.equal(refundAmbig.ok, false);
    if (!refundAmbig.ok) {
      assert.equal(refundAmbig.outcome, 'ambiguous');
    }
    assert.equal(
      state.rpcCalls.filter((c) => c === 'record_security_deposit_refund')
        .length,
      1
    );
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousNonIdempotentTxn
        ?.transactionType,
      'refund'
    );
    assert.equal(events.length, 0);
    controller.dismissNonIdempotentAmbiguityWarning();

    // Confirmed refund of ₹8,000 brings held balance to ₹0
    const refundOk = await controller.recordDepositRefund({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '8000',
      paymentMethodCode: 'upi',
      reference: 'UPI-REF-8000',
    });
    assert.equal(refundOk.ok, true);
    assert.equal(
      controller.getSnapshot().detail.bundle?.balance.heldBalancePaise,
      0
    );

    // Attempting to reverse receipt TXN_1 while held balance is 0 is blocked client-side
    const badReverse = await controller.reverseDepositTransaction({
      transactionId: TXN_1,
      reversalReason: 'Should not allow negative balance',
    });
    assert.equal(badReverse.ok, false);
    if (!badReverse.ok) {
      assert.equal(badReverse.category, 'validation');
    }

    // Reversing deduction TXN_2 succeeds (with ambiguous recovery check!) -> held balance returns to ₹2,000
    state.nextReverseCommitBeforeError = {
      txnId: TXN_2,
      reason: 'Waived by owner',
    };
    state.nextReverseError = { message: 'timeout' };
    const revDeduction = await controller.reverseDepositTransaction({
      transactionId: TXN_2,
      reversalReason: 'Waived by owner',
    });
    assert.equal(revDeduction.ok, true);
    if (revDeduction.ok) {
      assert.equal(revDeduction.reconciled, true);
    }
    assert.equal(
      controller.getSnapshot().detail.bundle?.balance.heldBalancePaise,
      200000
    );

    // Trying to settle while held balance = ₹2,000 fails
    const settleFail = await controller.settleSecurityDeposit({
      depositId: DEP_1,
      settlementNotes: 'Premature',
    });
    assert.equal(settleFail.ok, false);

    // Refund remaining ₹2,000 -> held balance = ₹0 -> Settle succeeds
    const finalRefund = await controller.recordDepositRefund({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '2000',
      paymentMethodCode: 'cash',
    });
    assert.equal(finalRefund.ok, true);
    assert.equal(
      controller.getSnapshot().detail.bundle?.balance.canSettle,
      true
    );

    state.nextSettleCommitBeforeError = {
      depositId: DEP_1,
      notes: 'Full refund completed on handover',
    };
    state.nextSettleError = { message: 'Failed to fetch' };
    const settleOk = await controller.settleSecurityDeposit({
      depositId: DEP_1,
      settlementNotes: 'Full refund completed on handover',
    });
    assert.equal(settleOk.ok, true);
    if (settleOk.ok) {
      assert.equal(settleOk.reconciled, true);
      assert.equal(settleOk.data.status, 'settled');
    }

    // Settled deposit rejects further mutations client-side
    const afterSettleDeduction = await controller.recordDepositDeduction({
      depositId: DEP_1,
      transactionDate: '2026-10-10',
      amountRupeesInput: '100',
      reason: 'Late fee',
    });
    assert.equal(afterSettleDeduction.ok, false);
    if (!afterSettleDeduction.ok) {
      assert.equal(afterSettleDeduction.category, 'validation');
    }

    unsub();
    controller.dispose();
  });

  it('6. enforces property/epoch stale discard, cross-property storage isolation, and Stage 12 Phase 1 property invalidation integration', async () => {
    const storage = createMemoryStorage();
    await writePendingDepositReceipt(storage, {
      version: 1,
      userId: USER_OWNER,
      propertyId: PROP_2,
      depositId: DEP_2,
      signature: createCanonicalDepositReceiptSignature({
        depositId: DEP_2,
        transactionDate: '2026-10-10',
        amountPaise: 300000,
        paymentMethodCode: 'cash',
        reference: null,
        reason: null,
      }),
      idempotencyKey: 'prop2_key',
      transactionDate: '2026-10-10',
      amountPaise: 300000,
      paymentMethodCode: 'cash',
      reference: null,
      reason: null,
      phase: 'ambiguous',
      isAmbiguousUnresolved: true,
      createdAt: '2026-10-10T00:00:00Z',
      updatedAt: '2026-10-10T00:00:00Z',
      ambiguousAt: '2026-10-10T00:00:01Z',
    });

    const deferredList = createDeferred<{
      data: SecurityDepositDbRow[] | null;
      error: null;
    }>();
    const { db } = makeMockDepositDb();
    const slowDb: DepositDbClientLike = {
      ...db,
      listDepositsForProperty: () => deferredList.promise,
    };

    const bus = createPropertyInvalidationBus();
    const controller = createDepositController({
      resolveClient: () => ({ ok: true, client: slowDb }),
      getTodayIst: () => '2026-10-10',
      pendingReceiptStorage: storage,
      invalidationBus: bus,
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const loadProp1Promise = controller.loadPropertyDeposits();

    // Switch property before PROP_1 query resolves
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    deferredList.resolve({
      data: [
        {
          id: DEP_1,
          property_id: PROP_1,
          stay_id: STAY_1,
          tenant_id: TENANT_1,
          expected_amount_paise: 100000,
          status: 'open',
          notes: null,
          settled_at: null,
          settled_by: null,
          settlement_notes: null,
          created_by: USER_OWNER,
          created_at: '2026-10-01T00:00:00Z',
          updated_at: '2026-10-01T00:00:00Z',
        },
      ],
      error: null,
    });
    await loadProp1Promise;
    await flushMicrotasks();

    // PROP_1 stale response discarded; PROP_2 pending receipt hydrated without leaking to PROP_1
    assert.equal(controller.getSnapshot().propertyId, PROP_2);
    assert.equal(controller.getSnapshot().overview.items.length, 0);
    assert.equal(
      controller.getSnapshot().mutation.unresolvedAmbiguousReceipt?.depositId,
      DEP_2
    );

    // StayController checkout emits 'deposits' domain and triggers DepositController subscriber refresh
    let depositRefreshes = 0;
    const unsubDep = attachPropertyInvalidationSubscriber({
      bus,
      userId: USER_OWNER,
      propertyId: PROP_2,
      targetDomains: ['deposits'],
      ignoreSources: ['deposits'],
      onInvalidate: async () => {
        depositRefreshes += 1;
      },
    });

    const stayRow: StayDbRow = {
      id: STAY_2,
      property_id: PROP_2,
      tenant_id: TENANT_2,
      bed_id: BED_2,
      previous_stay_id: null,
      check_in_date: '2026-10-01',
      check_out_date: null,
      status: 'active',
      notes: null,
      created_by: USER_OWNER,
      closed_by: null,
      created_at: '2026-10-01T00:00:00Z',
      updated_at: '2026-10-01T00:00:00Z',
    };
    const stayDb: StayDbClientLike = {
      async getStayById(_p, id) {
        return { data: id === STAY_2 ? stayRow : null, error: null };
      },
      async listStaysForTenant() {
        return { data: [stayRow], error: null };
      },
      async listActiveStaysForProperty() {
        return { data: [stayRow], error: null };
      },
      async listActiveTenantsForProperty() {
        return { data: [], error: null };
      },
      async getTenantSummary() {
        return { data: null, error: null };
      },
      async insertStay() {
        return { data: null, error: null };
      },
      async transferTenantBed() {
        return { data: null, error: null };
      },
      async vacateStay({ checkOutDate }) {
        stayRow.status = 'vacated';
        stayRow.check_out_date = checkOutDate;
        return { data: { ...stayRow }, error: null };
      },
      async updateActiveStayNotes() {
        return { data: null, error: null };
      },
      async getStayFinancialPrecheck() {
        return {
          agreements: { data: [], error: null },
          deposit: { data: null, error: null },
        };
      },
    };
    const stayCtrl = createStayController({
      resolveClient: () => ({ ok: true, client: stayDb }),
      invalidationBus: bus,
    });
    stayCtrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const vacateRes = await stayCtrl.vacateStay(
      { stayId: STAY_2, checkOutDate: '2026-10-20' },
      {
        id: STAY_2,
        propertyId: PROP_2,
        tenantId: TENANT_2,
        bedId: BED_2,
        previousStayId: null,
        checkInDate: '2026-10-01',
        checkOutDate: null,
        status: 'active',
        notes: null,
        createdBy: USER_OWNER,
        closedBy: null,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      }
    );
    assert.equal(vacateRes.ok, true);
    await flushMicrotasks();
    assert.equal(depositRefreshes, 1);

    // Confirm corrupt pending storage rejects fail-closed cleanly
    const corruptParsed = parsePersistedPendingDepositReceipt(
      '{invalid',
      USER_OWNER,
      PROP_1
    );
    assert.equal(corruptParsed.status, 'corrupt');
    assert.ok(generateDepositReceiptIdempotencyKey().startsWith('deprec_'));
    assert.equal(buildDepositDetailRoute(DEP_1), `/deposits/${DEP_1}`);
    assert.equal(
      buildCreateDepositRoute({ tenantId: TENANT_1, stayId: STAY_1 }),
      `/deposits/create?tenantId=${TENANT_1}&stayId=${STAY_1}`
    );

    unsubDep();
    stayCtrl.dispose();
    controller.dispose();
  });

  it('7. enforces static UI/security/non-settlement invariants across all Stage 12 Phase 2 files', () => {
    const phase2Files = [
      'src/features/deposits/types.ts',
      'src/features/deposits/balance.ts',
      'src/features/deposits/validation.ts',
      'src/features/deposits/errors.ts',
      'src/features/deposits/pending-receipt-storage.ts',
      'src/features/deposits/supabase-client-adapter.ts',
      'src/features/deposits/repository.ts',
      'src/features/deposits/deposit-controller.ts',
      'src/features/deposits/deposit-context-core.tsx',
      'src/features/deposits/DepositContext.tsx',
      'src/features/deposits/components/DepositSummaryCard.tsx',
      'src/features/deposits/components/DepositTransactionRow.tsx',
      'src/features/deposits/components/DepositTransactionModal.tsx',
      'src/features/deposits/components/SettleDepositModal.tsx',
      'src/features/deposits/components/StayDepositSection.tsx',
      'src/features/deposits/index.ts',
      'src/app/(app)/deposits/index.tsx',
      'src/app/(app)/deposits/create.tsx',
      'src/app/(app)/deposits/[depositId].tsx',
    ];

    const forbiddenPatterns = [
      /window\.alert/,
      /window\.open/,
      /console\.(log|info|warn|error)\(/,
      /\bas\s+any\b/,
      /\bas\s+unknown\b/,
      /@ts-(?:ignore|expect-error)/,
      /\bapp_private\b/,
      /\bservice_role\b/,
      /from\(['"`](?:payments|payment_allocations|security_deposits|security_deposit_transactions|rent_billing_periods|financial_audit_logs|rent_agreements)['"`]\)[\s\S]{0,160}\.(insert|update|upsert|delete)\(/,
    ];

    for (const relPath of phase2Files) {
      const content = fs.readFileSync(path.join(WORKSPACE_ROOT, relPath), 'utf8');
      for (const pattern of forbiddenPatterns) {
        assert.equal(
          pattern.test(content),
          false,
          `Forbidden pattern ${pattern.source} matched in ${relPath}`
        );
      }
    }

    const layoutSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/(app)/_layout.tsx'),
      'utf8'
    );
    assert.match(layoutSrc, /DepositProvider/);
    assert.match(layoutSrc, /deposits\/index/);
    assert.match(layoutSrc, /deposits\/\[depositId\]/);
    assert.match(layoutSrc, /deposits\/create/);

    const detailSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/(app)/deposits/[depositId].tsx'),
      'utf8'
    );
    assert.match(detailSrc, /permissions\.canManageDeposits/);
    assert.match(detailSrc, /permissions\.canViewAuditReports/);
    assert.match(detailSrc, /Warden · Read-Only/);

    const checkoutModalSrc = fs.readFileSync(
      path.join(
        WORKSPACE_ROOT,
        'src/features/stays/components/StayCheckoutModal.tsx'
      ),
      'utf8'
    );
    assert.match(checkoutModalSrc, /Important Financial & Stay Consequences/);
    assert.match(checkoutModalSrc, /automatically settle deposits/);
    assert.match(checkoutModalSrc, /Confirm Checkout/);
    assert.equal(/settle_security_deposit|record_security_deposit/.test(checkoutModalSrc), false);

    const tenantScreenSrc = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/(app)/tenants/[tenantId].tsx'),
      'utf8'
    );
    assert.match(tenantScreenSrc, /StayDepositSection/);
    assert.match(tenantScreenSrc, /onInspectDeposit/);
  });
});
