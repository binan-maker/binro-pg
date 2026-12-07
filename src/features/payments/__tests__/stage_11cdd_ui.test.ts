/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import { resolveAccessPermissions } from '@/features/access/permissions';
import {
  evaluateRouteNavigation,
  type RoutingSnapshotInput,
} from '@/features/access/route-guards';
import type { AuthorizedProperty } from '@/features/access/types';
import type { FinancialAuditEntityType } from '@/lib/supabase/types';
import { APP_ROUTES, buildPaymentDetailRoute } from '@/types/navigation';

import {
  FINANCIAL_AUDIT_CATEGORIES,
  getEntityTypesForAuditCategory,
  sanitizeFinancialAuditLogRow,
} from '../audit-history';
import {
  AUDIT_CATEGORY_FILTER_OPTIONS,
  buildAuditCardDisplayModel,
  canAccessAuditHistoryScreen,
  getAuditCategoryLabel,
  getAuditEventBadgeTone,
  resolveAuditPaymentDetailRoute,
  type SanitizedAuditItemWithOptionalPaymentRef,
} from '../audit-ui-helpers';
import {
  PaymentProviderBase,
  usePayments,
  type PaymentContextValue,
} from '../payment-context-core';
import { createPaymentController } from '../payment-controller';
import type {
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
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const PER_1 = '77777777-7777-4777-8777-777777777771';
const PAY_1 = '88888888-8888-4888-8888-888888888801';
const ALLOC_1 = '99999999-9999-4999-8999-999999999901';
const DEP_1 = 'c1111111-1111-4111-8111-111111111101';
const DEP_TX_1 = 'd1111111-1111-4111-8111-111111111101';

function auditUuid(index: number): string {
  return `a0000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}

function readWorkspaceFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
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
      amount_paise: 850000,
      payment_method_code: 'upi',
      idempotency_key: 'secret-key-should-never-surface',
      recorded_by: USER_OWNER,
    },
    created_at: '2026-10-05T10:30:00Z',
    ...overrides,
  };
}

function createMockDb(seed?: { auditLogs?: FinancialAuditLogSummaryDbRow[] }) {
  const auditLogs = [...(seed?.auditLogs ?? [])];
  const methods: PaymentMethodDbRow[] = [
    {
      code: 'upi',
      label: 'UPI',
      requires_reference: false,
      is_active: true,
      sort_order: 10,
      created_at: '2026-10-01T00:00:00Z',
    },
  ];
  const tenants: PaymentTenantSummaryDbRow[] = [
    {
      id: TENANT_1,
      property_id: PROP_1,
      full_name: 'Aarav Sharma',
      status: 'active',
    },
  ];
  const periods: PaymentBillingPeriodDbRow[] = [
    {
      id: PER_1,
      property_id: PROP_1,
      agreement_id: '66666666-6666-4666-8666-666666666661',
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
    },
  ];

  const auditCalls: {
    propertyId: string;
    limit: number;
    category?: FinancialAuditEventCategory;
    cursor?: { createdAt: string; id: string } | null;
  }[] = [];

  let auditHandler:
    | ((
        defaultImpl: () => {
          data: FinancialAuditLogSummaryDbRow[] | null;
          error: { message: string; code?: string } | null;
        }
      ) => Promise<{
        data: FinancialAuditLogSummaryDbRow[] | null;
        error: { message: string; code?: string } | null;
      }>)
    | null = null;

  const client: PaymentDbClientLike = {
    async listPaymentMethods() {
      return { data: [...methods], error: null };
    },
    async listPaymentsForProperty() {
      return { data: [] as PaymentDbRow[], error: null };
    },
    async listPaymentsForStay() {
      return { data: [] as PaymentDbRow[], error: null };
    },
    async getPaymentById() {
      return { data: null, error: null };
    },
    async getPaymentByIdempotencyKey() {
      return { data: null, error: null };
    },
    async getPaymentBySupersedesPaymentId() {
      return { data: null, error: null };
    },
    async listSupersedingPaymentsForIds() {
      return { data: [] as PaymentDbRow[], error: null };
    },
    async getAllocationById() {
      return { data: null, error: null };
    },
    async listAllocationsForPaymentIds() {
      return { data: [] as PaymentAllocationDbRow[], error: null };
    },
    async listAllocationsForStay() {
      return { data: [] as PaymentAllocationDbRow[], error: null };
    },
    async listBillingPeriodsForIds(propertyId, periodIds) {
      const idSet = new Set(periodIds);
      return {
        data: periods.filter(
          (bp) => bp.property_id === propertyId && idSet.has(bp.id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForStay() {
      return { data: [] as PaymentBillingPeriodDbRow[], error: null };
    },
    async getStayById() {
      return { data: null, error: null };
    },
    async listStaysForTenant() {
      return { data: [] as PaymentStayContextDbRow[], error: null };
    },
    async listStaysForIds() {
      return { data: [] as PaymentStayContextDbRow[], error: null };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      const idSet = new Set(tenantIds);
      return {
        data: tenants.filter(
          (t) => t.property_id === propertyId && idSet.has(t.id)
        ),
        error: null,
      };
    },
    async listFinancialAuditLogsForPayment() {
      return { data: [] as FinancialAuditLogSummaryDbRow[], error: null };
    },
    async listFinancialAuditLogsForProperty(propertyId, options) {
      auditCalls.push({
        propertyId,
        limit: options.limit,
        category: options.category,
        cursor: options.cursor ?? null,
      });

      const defaultImpl = () => {
        const category = options.category ?? 'all';
        const allowed = new Set(getEntityTypesForAuditCategory(category));
        const sorted = auditLogs
          .filter(
            (row) =>
              row.property_id === propertyId && allowed.has(row.entity_type)
          )
          .sort((a, b) => {
            const tDiff = b.created_at.localeCompare(a.created_at);
            return tDiff !== 0 ? tDiff : b.id.localeCompare(a.id);
          });

        const cursor = options.cursor ?? null;
        const afterCursor = cursor
          ? sorted.filter((row) => {
              if (row.created_at < cursor.createdAt) return true;
              if (row.created_at > cursor.createdAt) return false;
              return row.id < cursor.id;
            })
          : sorted;

        return {
          data: afterCursor.slice(0, options.limit),
          error: null,
        };
      };

      if (auditHandler) {
        return auditHandler(defaultImpl);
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
    async reverseRentPayment() {
      return { error: null };
    },
    async recordReplacementPayment() {
      return { data: PAY_1, error: null };
    },
  };

  return {
    client,
    auditLogs,
    auditCalls,
    setAuditHandler(fn: typeof auditHandler) {
      auditHandler = fn;
    },
  };
}

describe('Stage 11C-D-D-C — Financial Audit History UI & Reports Navigation', () => {
  it('1. Reports screen integrates Financial Audit History entry strictly for active owners and keeps wardens out', () => {
    const reportsSrc = readWorkspaceFile('src/app/(app)/reports/index.tsx');

    assert.match(reportsSrc, /APP_ROUTES\.REPORTS_AUDIT/);
    assert.match(reportsSrc, /Financial Audit History/);
    assert.match(reportsSrc, /permissions\.canViewAuditReports/);
    assert.match(reportsSrc, /activeProperty\?\.role === 'owner'/);
    assert.match(reportsSrc, /activeProperty\.status === 'active'/);
    assert.match(reportsSrc, /canOpenAuditHistory \?/);

    const ownerProp: AuthorizedProperty = {
      id: PROP_1,
      name: 'BinRo Residency',
      city: 'Bengaluru',
      state: 'KA',
      status: 'active',
      role: 'owner',
      ownerUserId: USER_OWNER,
      currencyCode: 'INR',
      membershipId: null,
      membershipStatus: null,
      createdAt: '2026-10-01T00:00:00Z',
    };
    const wardenProp: AuthorizedProperty = {
      ...ownerProp,
      role: 'warden',
    };

    const ownerPerms = resolveAccessPermissions('owner', ownerProp);
    assert.equal(ownerPerms.canViewAuditReports, true);

    const wardenPerms = resolveAccessPermissions('warden', wardenProp);
    assert.equal(wardenPerms.canViewAuditReports, false);
  });

  it('2. Warden, archived-property, and unauthenticated users cannot access audit history screen or trigger audit queries', async () => {
    const activeOwnerProp: AuthorizedProperty = {
      id: PROP_1,
      name: 'BinRo Residency',
      city: 'Bengaluru',
      state: 'KA',
      status: 'active',
      role: 'owner',
      ownerUserId: USER_OWNER,
      currencyCode: 'INR',
      membershipId: null,
      membershipStatus: null,
      createdAt: '2026-10-01T00:00:00Z',
    };
    const wardenProp: AuthorizedProperty = {
      ...activeOwnerProp,
      role: 'warden',
    };
    const archivedOwnerProp = {
      ...activeOwnerProp,
      status: 'archived',
    };

    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'owner',
        activeProperty: activeOwnerProp,
        canViewAuditReports: true,
      }),
      true
    );

    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'warden',
        activeProperty: wardenProp,
        canViewAuditReports: false,
      }),
      false
    );

    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'owner',
        activeProperty: archivedOwnerProp,
        canViewAuditReports: false,
      }),
      false
    );

    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: false,
        isAuthenticated: false,
        accessStatus: 'unauthenticated',
        activeProperty: activeOwnerProp,
        canViewAuditReports: true,
      }),
      false
    );

    const db = createMockDb({ auditLogs: [makeAuditRow({ id: auditUuid(1) })] });
    const ctrl = createPaymentController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    ctrl.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const wardenRes = await ctrl.loadPropertyAuditHistory();
    assert.equal(wardenRes.ok, false);
    assert.equal(db.auditCalls.length, 0);
    ctrl.dispose();
  });

  it('3. Route guard evaluation and (app)/_layout.tsx Stack.Protected protect /reports/audit strictly for owners', () => {
    assert.equal(APP_ROUTES.REPORTS_AUDIT, '/reports/audit');

    const ownerEval = evaluateRouteNavigation(
      '/reports/audit',
      makeRoutingInput({ accessStatus: 'owner', activeRole: 'owner' })
    );
    assert.deepEqual(ownerEval, { allowed: true, redirectTo: null });

    const wardenEval = evaluateRouteNavigation(
      '/reports/audit',
      makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
    );
    assert.deepEqual(wardenEval, { allowed: false, redirectTo: APP_ROUTES.HOME });

    const noAccessEval = evaluateRouteNavigation(
      '/reports/audit',
      makeRoutingInput({ accessStatus: 'no_access', activeRole: null })
    );
    assert.equal(noAccessEval.allowed, false);

    const loadingEval = evaluateRouteNavigation(
      '/reports/audit',
      makeRoutingInput({ isAuthLoading: true, accessStatus: 'loading' })
    );
    assert.deepEqual(loadingEval, {
      allowed: false,
      redirectTo: APP_ROUTES.LOADING,
    });

    const unauthEval = evaluateRouteNavigation(
      '/reports/audit',
      makeRoutingInput({ isAuthenticated: false })
    );
    assert.deepEqual(unauthEval, {
      allowed: false,
      redirectTo: APP_ROUTES.SIGN_IN,
    });

    const layoutSrc = readWorkspaceFile('src/app/(app)/_layout.tsx');
    const ownerProtectedMatch = layoutSrc.match(
      /<Stack\.Protected[\s\S]*?guard=\{guards\.canAccessOwnerRoutes\}[\s\S]*?<\/Stack\.Protected>/
    );
    assert.ok(ownerProtectedMatch, 'Owner Stack.Protected block must exist');
    assert.match(
      ownerProtectedMatch[0],
      /<Stack\.Screen name="reports\/audit"\s*\/>/,
      'reports/audit must be registered inside owner-only Stack.Protected'
    );

    const wardenProtectedMatch = layoutSrc.match(
      /<Stack\.Protected[\s\S]*?guard=\{guards\.canAccessWardenRoutes\}[\s\S]*?<\/Stack\.Protected>/
    );
    assert.ok(wardenProtectedMatch, 'Warden Stack.Protected block must exist');
    assert.equal(
      /reports\/audit/.test(wardenProtectedMatch[0]),
      false,
      'reports/audit must not appear in warden Stack.Protected block'
    );
  });

  it('4 & 5. Supports all five category filters and resets pagination cursor and items cleanly on filter changes', async () => {
    assert.deepEqual(
      AUDIT_CATEGORY_FILTER_OPTIONS.map((o) => o.value),
      [...FINANCIAL_AUDIT_CATEGORIES]
    );
    assert.deepEqual(
      AUDIT_CATEGORY_FILTER_OPTIONS.map((o) => o.label),
      ['All Activity', 'Payments', 'Allocations', 'Security Deposits', 'Billing Periods']
    );

    const db = createMockDb({
      auditLogs: [
        makeAuditRow({
          id: auditUuid(1),
          entity_type: 'payment',
          action: 'payment_recorded',
          created_at: '2026-10-01T10:00:00Z',
        }),
        makeAuditRow({
          id: auditUuid(2),
          entity_type: 'payment_allocation',
          action: 'allocation_created',
          created_at: '2026-10-02T10:00:00Z',
        }),
        makeAuditRow({
          id: auditUuid(3),
          entity_type: 'security_deposit',
          action: 'deposit_created',
          created_at: '2026-10-03T10:00:00Z',
        }),
        makeAuditRow({
          id: auditUuid(4),
          entity_type: 'security_deposit_transaction',
          action: 'deposit_receipt_recorded',
          created_at: '2026-10-04T10:00:00Z',
        }),
        makeAuditRow({
          id: auditUuid(5),
          entity_type: 'billing_period',
          action: 'billing_period_calculated',
          created_at: '2026-10-05T10:00:00Z',
        }),
      ],
    });

    const ctrl = createPaymentController({
      resolveClient: () => ({ ok: true, client: db.client }),
      pageSize: 1,
    });
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'deposits' });
    assert.equal(ctrl.getSnapshot().auditHistory.categoryFilter, 'deposits');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, true);
    assert.ok(ctrl.getSnapshot().auditHistory.nextCursor !== null);

    // Switching category resets items/cursor and queries newest page of target filter
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'payments' });
    assert.equal(ctrl.getSnapshot().auditHistory.categoryFilter, 'payments');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].category, 'payments');
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, false);
    assert.equal(ctrl.getSnapshot().auditHistory.nextCursor, null);

    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'allocations' });
    assert.equal(
      ctrl.getSnapshot().auditHistory.items[0].category,
      'allocations'
    );

    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'billing' });
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].category, 'billing');

    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, true);
    ctrl.dispose();
  });

  it('6, 7, 8 & 9. Pull-to-refresh, load-more & end-of-list, concurrent pagination lock, and recoverable error preservation', async () => {
    const db = createMockDb({
      auditLogs: [
        makeAuditRow({
          id: auditUuid(1),
          created_at: '2026-10-01T10:00:00Z',
        }),
        makeAuditRow({
          id: auditUuid(2),
          created_at: '2026-10-02T10:00:00Z',
        }),
        makeAuditRow({
          id: auditUuid(3),
          created_at: '2026-10-03T10:00:00Z',
        }),
      ],
    });

    const ctrl = createPaymentController({
      resolveClient: () => ({ ok: true, client: db.client }),
      pageSize: 2,
    });
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.deepEqual(
      ctrl.getSnapshot().auditHistory.items.map((i) => i.id),
      [auditUuid(3), auditUuid(2)]
    );
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, true);

    // Concurrent load-more calls trigger only 1 DB request
    let releaseGate!: () => void;
    const gate = new Promise<void>((r) => {
      releaseGate = r;
    });
    const beforeCalls = db.auditCalls.length;
    db.setAuditHandler(async (defaultImpl) => {
      await gate;
      return defaultImpl();
    });

    const m1 = ctrl.loadMorePropertyAuditHistory();
    const m2 = ctrl.loadMorePropertyAuditHistory();
    await Promise.resolve();
    releaseGate();
    await Promise.all([m1, m2]);

    assert.equal(db.auditCalls.length - beforeCalls, 1);
    assert.deepEqual(
      ctrl.getSnapshot().auditHistory.items.map((i) => i.id),
      [auditUuid(3), auditUuid(2), auditUuid(1)]
    );
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, false);
    assert.equal(ctrl.getSnapshot().auditHistory.nextCursor, null);

    // Pull-to-refresh fetches from newest page (cursor: null) and prepends new item without duplicates
    db.setAuditHandler(null);
    db.auditLogs.push(
      makeAuditRow({
        id: auditUuid(4),
        created_at: '2026-10-06T10:00:00Z',
      })
    );
    await ctrl.refreshPropertyAuditHistory();
    const refreshedIds = ctrl.getSnapshot().auditHistory.items.map((i) => i.id);
    assert.equal(refreshedIds[0], auditUuid(4));
    assert.equal(new Set(refreshedIds).size, refreshedIds.length);
    assert.equal(db.auditCalls[db.auditCalls.length - 1].cursor, null);

    // Load-more error preserves existing rows
    db.auditLogs.push(
      makeAuditRow({
        id: auditUuid(0),
        created_at: '2026-09-30T10:00:00Z',
      })
    );
    await ctrl.loadPropertyAuditHistory({ categoryFilter: 'all' });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);
    assert.equal(ctrl.getSnapshot().auditHistory.hasMore, true);

    db.setAuditHandler(async () => ({
      data: null,
      error: { message: 'timeout', code: '57014' },
    }));
    const failedMore = await ctrl.loadMorePropertyAuditHistory();
    assert.equal(failedMore.ok, false);
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'ready');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 2);
    assert.equal(ctrl.getSnapshot().auditHistory.loadErrorSource, 'load_more');
    assert.ok(ctrl.getSnapshot().auditHistory.loadError);
    ctrl.dispose();
  });

  it('10. Audit screen implements loading, empty, blocking error, inline recoverable error, and end-of-list UI states', () => {
    const auditScreenSrc = readWorkspaceFile('src/app/(app)/reports/audit.tsx');

    assert.match(auditScreenSrc, /<LoadingState/);
    assert.match(auditScreenSrc, /<ErrorState/);
    assert.match(auditScreenSrc, /<EmptyState/);
    assert.match(auditScreenSrc, /RefreshControl/);
    assert.match(auditScreenSrc, /Retry Load More/);
    assert.match(auditScreenSrc, /Retry Refresh/);
    assert.match(auditScreenSrc, /Load Older Activity/);
    assert.match(auditScreenSrc, /Showing all recorded audit events for this view/);
    assert.match(auditScreenSrc, /Owner Access Required/);
    assert.match(auditScreenSrc, /AUDIT_CATEGORY_FILTER_OPTIONS/);
  });

  it('11 & 12. Renders only sanitized data with zero raw snapshots, internal IDs, or direct DB queries in UI', () => {
    const paymentSanitized = sanitizeFinancialAuditLogRow(
      makeAuditRow({
        id: auditUuid(1),
        entity_type: 'payment',
        action: 'payment_recorded',
        amount_paise: 850000,
        reason: null,
        after_data: {
          amount_paise: 850000,
          payment_method_code: 'upi',
          supersedes_payment_id: PAY_1,
          idempotency_key: 'secret-idem-123',
          recorded_by: USER_OWNER,
        },
      })
    );

    const cardModel = buildAuditCardDisplayModel(paymentSanitized);
    assert.equal(cardModel.title, 'Replacement Payment Recorded');
    assert.equal(cardModel.categoryLabel, 'Payments');
    assert.equal(cardModel.isReplacementPayment, true);
    assert.equal(cardModel.amountLabel, '₹8,500');
    assert.equal(cardModel.actorLabel, 'Owner');
    assert.notEqual(cardModel.timestampIstLabel, '—');

    // Amount omitted when sanitized amountPaise is null or invalid
    const noAmountModel = buildAuditCardDisplayModel({
      ...paymentSanitized,
      amountPaise: null,
    });
    assert.equal(noAmountModel.amountLabel, null);

    // Zero internal secrets or raw UUIDs in visible card model
    const visibleStrings = JSON.stringify({
      title: cardModel.title,
      categoryLabel: cardModel.categoryLabel,
      description: cardModel.description,
      amountLabel: cardModel.amountLabel,
      timestampIstLabel: cardModel.timestampIstLabel,
      actorLabel: cardModel.actorLabel,
      contextFields: cardModel.contextFields,
    });
    assert.ok(!visibleStrings.includes('secret-idem-123'));
    assert.ok(!visibleStrings.includes(USER_OWNER));
    assert.ok(!visibleStrings.includes(PAY_1));
    assert.ok(!visibleStrings.includes(PROP_1));
    assert.ok(!visibleStrings.includes('before_data'));
    assert.ok(!visibleStrings.includes('after_data'));

    assert.equal(getAuditCategoryLabel('deposits'), 'Security Deposits');
    assert.equal(
      getAuditEventBadgeTone({
        category: 'payments',
        action: 'payment_reversed',
        isReplacementPayment: false,
      }),
      'warning'
    );

    const auditScreenSrc = readWorkspaceFile('src/app/(app)/reports/audit.tsx');
    for (const forbidden of [
      'before_data',
      'after_data',
      'beforeData',
      'afterData',
      'transaction_xid',
      'transactionXid',
      'correlation_id',
      'correlationId',
      'actor_id',
      'actorId',
      'idempotency_key',
      'financial_audit_logs',
      'supabase',
    ]) {
      assert.equal(
        auditScreenSrc.includes(forbidden),
        false,
        `audit.tsx must not reference ${forbidden}`
      );
    }
  });

  it('13. Payment-detail navigation activates only for supported entities with explicit payment reference and never invents IDs', () => {
    const baseItem = sanitizeFinancialAuditLogRow(
      makeAuditRow({
        id: auditUuid(42),
        entity_type: 'payment',
        action: 'payment_recorded',
      })
    );

    // Stage 11C-D-D-B SanitizedAuditHistoryItem does not expose paymentId -> must not invent PAY route from item.id!
    assert.equal(resolveAuditPaymentDetailRoute(baseItem), null);

    // Supported entity types with an explicit valid paymentId route cleanly via buildPaymentDetailRoute
    const paymentWithRef: SanitizedAuditItemWithOptionalPaymentRef = {
      ...baseItem,
      entityType: 'payment',
      paymentId: PAY_1,
    };
    assert.equal(
      resolveAuditPaymentDetailRoute(paymentWithRef),
      buildPaymentDetailRoute(PAY_1)
    );

    const allocWithRef: SanitizedAuditItemWithOptionalPaymentRef = {
      ...baseItem,
      category: 'allocations',
      entityType: 'payment_allocation',
      paymentId: PAY_1,
    };
    assert.equal(
      resolveAuditPaymentDetailRoute(allocWithRef),
      buildPaymentDetailRoute(PAY_1)
    );

    // Unsupported entity types must never navigate even if paymentId is present
    for (const unsupported of [
      'security_deposit',
      'security_deposit_transaction',
      'billing_period',
    ] as const) {
      assert.equal(
        resolveAuditPaymentDetailRoute({
          ...baseItem,
          entityType: unsupported,
          paymentId: PAY_1,
        }),
        null
      );
    }

    // Invalid UUIDs must never navigate
    assert.equal(
      resolveAuditPaymentDetailRoute({
        ...baseItem,
        entityType: 'payment',
        paymentId: 'not-a-uuid',
      }),
      null
    );

    // Even when navigable, paymentId UUID must never appear in visible card text
    const modelWithRoute = buildAuditCardDisplayModel(paymentWithRef);
    assert.equal(modelWithRoute.paymentDetailRoute, buildPaymentDetailRoute(PAY_1));
    assert.equal(
      JSON.stringify(modelWithRoute.contextFields).includes(PAY_1),
      false
    );
  });

  it('14. Context and property switch clears stale audit content and exposes audit actions in PaymentProviderBase', async () => {
    const db = createMockDb({
      auditLogs: [
        makeAuditRow({ id: auditUuid(1), property_id: PROP_1 }),
        makeAuditRow({ id: auditUuid(2), property_id: PROP_2 }),
      ],
    });

    const ctrl = createPaymentController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    await ctrl.loadPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 1);
    assert.equal(ctrl.getSnapshot().auditHistory.propertyId, PROP_1);

    // Property switch clears previous property audit items immediately
    ctrl.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'idle');
    assert.equal(ctrl.getSnapshot().auditHistory.propertyId, PROP_2);

    await ctrl.loadPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.items[0].id, auditUuid(2));

    ctrl.clearPropertyAuditHistory();
    assert.equal(ctrl.getSnapshot().auditHistory.loadStatus, 'idle');
    assert.equal(ctrl.getSnapshot().auditHistory.items.length, 0);
    ctrl.dispose();

    // PaymentProviderBase context wiring
    let ctx: PaymentContextValue | null = null;
    function Probe() {
      ctx = usePayments();
      return React.createElement('span', null, ctx.auditHistory.loadStatus);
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
        React.createElement(Probe)
      )
    );
    assert.equal(html, '<span>idle</span>');
    assert.ok(ctx !== null);
  });

  it('15. Existing Reports screen capabilities and structure remain intact', () => {
    const reportsSrc = readWorkspaceFile('src/app/(app)/reports/index.tsx');

    assert.match(reportsSrc, /title="Reports"/);
    assert.match(reportsSrc, /<FoundationBanner/);
    assert.match(reportsSrc, /<EmptyState/);
    assert.match(reportsSrc, /<PlannedCapabilityList/);
    assert.match(reportsSrc, /REPORTS_PLANNED_CAPABILITIES/);
    assert.match(reportsSrc, /\(?item\)? => !item\.ownerOnly/);
    assert.match(reportsSrc, /<StatusBadge/);
  });
});
