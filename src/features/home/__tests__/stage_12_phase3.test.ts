/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  attachPropertyInvalidationSubscriber,
  createPropertyInvalidationBus,
} from '@/features/access/property-invalidation';
import { resolveActivationBillingGuidance } from '@/features/agreements/activation-guidance';
import type { AgreementBundle } from '@/features/agreements/types';
import { resolvePostTransferAgreementGuidance } from '@/features/stays/post-transfer-guidance';
import type { StayRecord } from '@/features/stays/types';
import { APP_ROUTES, buildTenantDetailRoute } from '@/types/navigation';

import { createHomeController } from '../home-controller';
import { computeHomeDashboardData } from '../metrics';
import type {
  HomeDbClientLike,
  HomeRawPropertyDataset,
} from '../types';

const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const BLD_1 = '31111111-1111-4111-8111-111111111111';
const FLR_1 = '32111111-1111-4111-8111-111111111111';
const ROOM_1 = '33111111-1111-4111-8111-111111111111';
const ROOM_INACTIVE = '33222222-2222-4222-8222-222222222222';
const BED_1 = '34111111-1111-4111-8111-111111111111';
const BED_2 = '34222222-2222-4222-8222-222222222222';
const BED_3_UNAVAILABLE = '34333333-3333-4333-8333-333333333333';

const TENANT_1 = '41111111-1111-4111-8111-111111111111';
const TENANT_2 = '42222222-2222-4222-8222-222222222222';
const STAY_1 = '51111111-1111-4111-8111-111111111111';
const STAY_2 = '52222222-2222-4222-8222-222222222222';
const AGR_1 = '61111111-1111-4111-8111-111111111111';
const AGR_2 = '62222222-2222-4222-8222-222222222222';
const PER_OVERDUE = '71111111-1111-4111-8111-111111111111';
const PER_UPCOMING = '72222222-2222-4222-8222-222222222222';
const PER_SUPERSEDED = '73333333-3333-4333-8333-333333333333';
const PAY_CURR = '81111111-1111-4111-8111-111111111111';
const PAY_PREV = '82222222-2222-4222-8222-222222222222';
const PAY_REV = '83333333-3333-4333-8333-333333333333';
const DEP_OPEN = '91111111-1111-4111-8111-111111111111';
const DEP_SETTLED = '92222222-2222-4222-8222-222222222222';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeSampleDataset(propertyId = PROP_1): HomeRawPropertyDataset {
  return {
    propertyId,
    buildings: [
      {
        id: BLD_1,
        propertyId,
        name: 'Block A',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    floors: [
      {
        id: FLR_1,
        propertyId,
        buildingId: BLD_1,
        floorLabel: 'Floor 1',
        sortOrder: 1,
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    rooms: [
      {
        id: ROOM_1,
        propertyId,
        floorId: FLR_1,
        roomLabel: '101',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: ROOM_INACTIVE,
        propertyId,
        floorId: FLR_1,
        roomLabel: '102',
        isActive: false,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    beds: [
      {
        id: BED_1,
        propertyId,
        roomId: ROOM_1,
        bedLabel: '101-A',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: BED_2,
        propertyId,
        roomId: ROOM_1,
        bedLabel: '101-B',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: BED_3_UNAVAILABLE,
        propertyId,
        roomId: ROOM_INACTIVE,
        bedLabel: '102-A',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    activeStays: [
      {
        stayId: STAY_1,
        propertyId,
        tenantId: TENANT_1,
        bedId: BED_1,
        checkInDate: '2026-11-01',
        status: 'active',
        tenantName: 'Aarav Sharma',
        tenantPhoneE164: '+919876543210',
        tenantStatus: 'active',
      },
    ],
    rawActiveStays: [
      {
        id: STAY_1,
        property_id: propertyId,
        tenant_id: TENANT_1,
        bed_id: BED_1,
        previous_stay_id: null,
        check_in_date: '2026-11-01',
        status: 'active',
      },
    ],
    tenants: [
      {
        id: TENANT_1,
        property_id: propertyId,
        full_name: 'Aarav Sharma',
        phone_e164: '+919876543210',
        status: 'active',
      },
      {
        id: TENANT_2,
        property_id: propertyId,
        full_name: 'Old Vacated Resident',
        phone_e164: '+919876543211',
        status: 'active',
      },
    ],
    agreements: [
      {
        id: AGR_1,
        property_id: propertyId,
        tenant_id: TENANT_1,
        stay_id: STAY_1,
        agreement_number: 'AGR-001',
        billing_cycle: 'monthly',
        start_date: '2026-11-01',
        end_date: null,
        status: 'active',
      },
    ],
    billingPeriods: [
      {
        id: PER_OVERDUE,
        property_id: propertyId,
        agreement_id: AGR_1,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        period_start: '2026-11-01',
        period_end_exclusive: '2026-12-01',
        due_date: '2026-11-05',
        calculated_amount_paise: 1000000,
        status: 'calculated',
      },
      {
        id: PER_UPCOMING,
        property_id: propertyId,
        agreement_id: AGR_1,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        period_start: '2026-12-01',
        period_end_exclusive: '2027-01-01',
        due_date: '2026-12-10',
        calculated_amount_paise: 1000000,
        status: 'calculated',
      },
      {
        id: PER_SUPERSEDED,
        property_id: propertyId,
        agreement_id: AGR_1,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        period_start: '2026-11-01',
        period_end_exclusive: '2026-12-01',
        due_date: '2026-11-05',
        calculated_amount_paise: 9999999,
        status: 'superseded',
      },
    ],
    payments: [
      // Current IST month posted payment: 8000 INR total, 6000 allocated, 2000 unallocated advance
      {
        id: PAY_CURR,
        property_id: propertyId,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        payment_date: '2026-12-02',
        amount_paise: 800000,
        status: 'posted',
      },
      // Previous IST month posted payment: 2000 INR allocated
      {
        id: PAY_PREV,
        property_id: propertyId,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        payment_date: '2026-11-30',
        amount_paise: 200000,
        status: 'posted',
      },
      // Reversed payment in current month: must be ignored
      {
        id: PAY_REV,
        property_id: propertyId,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        payment_date: '2026-12-03',
        amount_paise: 500000,
        status: 'reversed',
      },
    ],
    paymentAllocations: [
      // Allocated from current month payment to November overdue period
      {
        id: 'a1111111-1111-4111-8111-111111111111',
        property_id: propertyId,
        payment_id: PAY_CURR,
        billing_period_id: PER_OVERDUE,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        amount_paise: 600000,
        status: 'active',
      },
      // Reversed allocation on current payment: must not reduce advance or count toward collected
      {
        id: 'a2222222-2222-4222-8222-222222222222',
        property_id: propertyId,
        payment_id: PAY_CURR,
        billing_period_id: PER_UPCOMING,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        amount_paise: 200000,
        status: 'reversed',
      },
      // Allocated from previous month payment to November overdue period
      {
        id: 'a3333333-3333-4333-8333-333333333333',
        property_id: propertyId,
        payment_id: PAY_PREV,
        billing_period_id: PER_OVERDUE,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        amount_paise: 200000,
        status: 'active',
      },
      // Reversed allocation from reversed payment
      {
        id: 'a4444444-4444-4444-8444-444444444444',
        property_id: propertyId,
        payment_id: PAY_REV,
        billing_period_id: PER_OVERDUE,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        amount_paise: 500000,
        status: 'reversed',
      },
    ],
    deposits: [
      {
        id: DEP_OPEN,
        property_id: propertyId,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        expected_amount_paise: 1500000,
        status: 'open',
      },
      {
        id: DEP_SETTLED,
        property_id: propertyId,
        stay_id: STAY_2,
        tenant_id: TENANT_2,
        expected_amount_paise: 1000000,
        status: 'settled',
      },
    ],
    depositTransactions: [
      {
        id: 'd1111111-1111-4111-8111-111111111111',
        deposit_id: DEP_OPEN,
        property_id: propertyId,
        transaction_type: 'receipt',
        amount_paise: 1000000,
        status: 'posted',
      },
      {
        id: 'd2222222-2222-4222-8222-222222222222',
        deposit_id: DEP_OPEN,
        property_id: propertyId,
        transaction_type: 'deduction',
        amount_paise: 150000,
        status: 'posted',
      },
      {
        id: 'd3333333-3333-4333-8333-333333333333',
        deposit_id: DEP_OPEN,
        property_id: propertyId,
        transaction_type: 'refund',
        amount_paise: 50000,
        status: 'posted',
      },
      // Reversed deposit txn must be ignored
      {
        id: 'd4444444-4444-4444-8444-444444444444',
        deposit_id: DEP_OPEN,
        property_id: propertyId,
        transaction_type: 'receipt',
        amount_paise: 500000,
        status: 'reversed',
      },
    ],
    isTruncated: false,
  };
}

function createFakeHomeClient(
  datasetsByProperty: Record<string, HomeRawPropertyDataset>,
  overrides?: Partial<HomeDbClientLike>
): HomeDbClientLike {
  const empty = makeSampleDataset(PROP_1);
  empty.buildings = [];
  empty.floors = [];
  empty.rooms = [];
  empty.beds = [];
  empty.activeStays = [];
  empty.rawActiveStays = [];
  empty.tenants = [];
  empty.agreements = [];
  empty.billingPeriods = [];
  empty.payments = [];
  empty.paymentAllocations = [];
  empty.deposits = [];
  empty.depositTransactions = [];

  return {
    async listBuildings(propertyId) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.buildings.map((b) => ({
          id: b.id,
          property_id: b.propertyId,
          name: b.name,
          is_active: b.isActive,
          created_by: b.createdBy,
          created_at: b.createdAt,
          updated_at: b.updatedAt,
        })),
        error: null,
      };
    },
    async listFloors(propertyId) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.floors.map((f) => ({
          id: f.id,
          property_id: f.propertyId,
          building_id: f.buildingId,
          floor_label: f.floorLabel,
          sort_order: f.sortOrder,
          is_active: f.isActive,
          created_by: f.createdBy,
          created_at: f.createdAt,
          updated_at: f.updatedAt,
        })),
        error: null,
      };
    },
    async listRooms(propertyId) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.rooms.map((r) => ({
          id: r.id,
          property_id: r.propertyId,
          floor_id: r.floorId,
          room_label: r.roomLabel,
          is_active: r.isActive,
          created_by: r.createdBy,
          created_at: r.createdAt,
          updated_at: r.updatedAt,
        })),
        error: null,
      };
    },
    async listBeds(propertyId) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.beds.map((b) => ({
          id: b.id,
          property_id: b.propertyId,
          room_id: b.roomId,
          bed_label: b.bedLabel,
          is_active: b.isActive,
          created_by: b.createdBy,
          created_at: b.createdAt,
          updated_at: b.updatedAt,
        })),
        error: null,
      };
    },
    async listActiveStays(propertyId) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return { data: [...ds.rawActiveStays], error: null };
    },
    async listTenants(propertyId) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return { data: [...ds.tenants], error: null };
    },
    async listAgreements(propertyId) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return { data: [...ds.agreements], error: null };
    },
    async listBillingPeriods(propertyId, { limit, offset }) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.billingPeriods.slice(offset, offset + limit),
        error: null,
      };
    },
    async listPayments(propertyId, { limit, offset }) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.payments.slice(offset, offset + limit),
        error: null,
      };
    },
    async listPaymentAllocations(propertyId, { limit, offset }) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.paymentAllocations.slice(offset, offset + limit),
        error: null,
      };
    },
    async listSecurityDeposits(propertyId, { limit, offset }) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.deposits.slice(offset, offset + limit),
        error: null,
      };
    },
    async listDepositTransactions(propertyId, { limit, offset }) {
      const ds = datasetsByProperty[propertyId] ?? empty;
      return {
        data: ds.depositTransactions.slice(offset, offset + limit),
        error: null,
      };
    },
    ...overrides,
  };
}

describe('Stage 12 Phase 3 — Live Home Dashboard & Guided Workflows', () => {
  it('1. computes accurate occupancy, active residents, monthly rent, overdue dues, advances, and deposits in integer paise', () => {
    const ds = makeSampleDataset(PROP_1);
    const result = computeHomeDashboardData({
      dataset: ds,
      todayIst: '2026-12-07',
      canManageFinancials: true,
    });

    assert.equal(result.currentMonthLabel, 'Dec 2026');
    assert.equal(result.currentMonthStartIso, '2026-12-01');
    assert.equal(result.nextMonthStartIso, '2027-01-01');

    // Occupancy: 2 beds in active room 101 (1 occupied, 1 vacant); bed in inactive room 102 is unavailable
    assert.equal(result.metrics.occupiedBedsCount, 1);
    assert.equal(result.metrics.vacantBedsCount, 1);
    assert.equal(result.metrics.occupiableBedsCount, 2);
    assert.equal(result.metrics.unavailableBedsCount, 1);
    assert.equal(result.metrics.occupancyPercent, 50);
    assert.equal(result.metrics.activeResidentsCount, 1);

    // Monthly collection: PAY_CURR (2026-12-02) has 600,000 active allocation; PAY_PREV is Nov; PAY_REV reversed
    assert.equal(result.metrics.monthAllocatedCollectedPaise, 600000);
    assert.equal(result.metrics.monthPostedReceiptsPaise, 800000);
    assert.equal(result.metrics.monthPostedPaymentCount, 1);

    // Pending rent:
    // PER_OVERDUE: 1,000,000 - (600,000 + 200,000) = 200,000 (due 2026-11-05 < 2026-12-07 -> overdue!)
    // PER_UPCOMING: 1,000,000 - 0 = 1,000,000 (due 2026-12-10 >= 2026-12-07 -> upcoming, NOT overdue!)
    // PER_SUPERSEDED excluded
    assert.equal(result.metrics.pendingRentPaise, 1200000);
    assert.equal(result.metrics.pendingPeriodsCount, 2);
    assert.equal(result.metrics.overdueRentPaise, 200000);
    assert.equal(result.metrics.overduePeriodsCount, 1);
    assert.equal(result.metrics.overdueTenantsCount, 1);
    assert.equal(result.metrics.upcomingPendingRentPaise, 1000000);

    // Unallocated advance: PAY_CURR (800,000 - 600,000 = 200,000); PAY_PREV (200,000 - 200,000 = 0)
    assert.equal(result.metrics.unallocatedAdvancesPaise, 200000);
    assert.equal(result.metrics.paymentsWithAdvanceCount, 1);

    // Deposits: DEP_OPEN held = 1,000,000 - 150,000 - 50,000 = 800,000; remaining expected = 1,500,000 - 1,000,000 = 500,000
    assert.equal(result.metrics.openDepositsCount, 1);
    assert.equal(result.metrics.settledDepositsCount, 1);
    assert.equal(result.metrics.openDepositsHeldBalancePaise, 800000);
    assert.equal(result.metrics.openDepositsRemainingToCollectPaise, 500000);
  });

  it('2. does not mark due_date === todayIst as overdue and handles zero-bed empty properties cleanly', () => {
    const ds = makeSampleDataset(PROP_1);
    ds.buildings = [];
    ds.floors = [];
    ds.rooms = [];
    ds.beds = [];
    ds.activeStays = [];
    ds.rawActiveStays = [];
    ds.billingPeriods = [
      {
        id: PER_UPCOMING,
        property_id: PROP_1,
        agreement_id: AGR_1,
        stay_id: STAY_1,
        tenant_id: TENANT_1,
        period_start: '2026-12-01',
        period_end_exclusive: '2027-01-01',
        due_date: '2026-12-07',
        calculated_amount_paise: 500000,
        status: 'calculated',
      },
    ];
    ds.payments = [];
    ds.paymentAllocations = [];
    ds.deposits = [];
    ds.depositTransactions = [];

    const result = computeHomeDashboardData({
      dataset: ds,
      todayIst: '2026-12-07',
      canManageFinancials: true,
    });

    assert.equal(result.metrics.occupiableBedsCount, 0);
    assert.equal(result.metrics.occupancyPercent, 0);
    assert.equal(result.metrics.pendingRentPaise, 500000);
    assert.equal(result.metrics.overdueRentPaise, 0);
    assert.equal(result.metrics.overduePeriodsCount, 0);
  });

  it('3. strictly filters out cross-property records in defense-in-depth computation', () => {
    const ds = makeSampleDataset(PROP_1);
    // Inject foreign property records
    ds.payments.push({
      id: '99999999-9999-4999-8999-999999999999',
      property_id: PROP_2,
      stay_id: STAY_2,
      tenant_id: TENANT_2,
      payment_date: '2026-12-04',
      amount_paise: 777777,
      status: 'posted',
    });
    ds.deposits.push({
      id: '99999999-9999-4999-8999-999999999998',
      property_id: PROP_2,
      stay_id: STAY_2,
      tenant_id: TENANT_2,
      expected_amount_paise: 500000,
      status: 'open',
    });

    const result = computeHomeDashboardData({
      dataset: ds,
      todayIst: '2026-12-07',
      canManageFinancials: true,
    });

    assert.equal(result.metrics.monthPostedReceiptsPaise, 800000);
    assert.equal(result.metrics.openDepositsCount, 1);
  });

  it('4. builds deduplicated operational alerts with real target routes and role-aware copy for wardens vs owners', () => {
    const ds = makeSampleDataset(PROP_1);
    ds.rawActiveStays.push({
      id: STAY_2,
      property_id: PROP_1,
      tenant_id: TENANT_2,
      bed_id: BED_2,
      previous_stay_id: STAY_1,
      check_in_date: '2026-12-05',
      status: 'active',
    });
    ds.agreements.push({
      id: AGR_2,
      property_id: PROP_1,
      tenant_id: TENANT_1,
      stay_id: STAY_1,
      agreement_number: 'AGR-002',
      billing_cycle: 'monthly',
      start_date: '2026-12-01',
      end_date: null,
      status: 'draft',
    });

    const ownerResult = computeHomeDashboardData({
      dataset: ds,
      todayIst: '2026-12-07',
      canManageFinancials: true,
    });
    const wardenResult = computeHomeDashboardData({
      dataset: ds,
      todayIst: '2026-12-07',
      canManageFinancials: false,
    });

    const ids = ownerResult.alerts.map((a) => a.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes('overdue_rent'));
    assert.ok(ids.includes('transferred_stay_no_agreement'));
    assert.ok(ids.includes('draft_agreements_pending'));
    assert.ok(ids.includes('deposit_expected_pending'));
    assert.ok(ids.includes('vacant_beds_available'));

    const transferAlertWarden = wardenResult.alerts.find(
      (a) => a.id === 'transferred_stay_no_agreement'
    );
    assert.ok(transferAlertWarden);
    assert.match(transferAlertWarden.description, /Property owner action required/i);
  });

  it('5. HomeController loads, discards stale cross-property responses on switch, and clears on sign-out', async () => {
    const prop1Gate = createDeferred<void>();
    const ds1 = makeSampleDataset(PROP_1);
    const ds2 = makeSampleDataset(PROP_2);
    ds2.payments = [
      {
        id: '88888888-8888-4888-8888-888888888888',
        property_id: PROP_2,
        stay_id: STAY_2,
        tenant_id: TENANT_2,
        payment_date: '2026-12-05',
        amount_paise: 1200000,
        status: 'posted',
      },
    ];
    ds2.paymentAllocations = [
      {
        id: 'a8888888-8888-4888-8888-888888888888',
        property_id: PROP_2,
        payment_id: '88888888-8888-4888-8888-888888888888',
        billing_period_id: PER_UPCOMING,
        stay_id: STAY_2,
        tenant_id: TENANT_2,
        amount_paise: 1200000,
        status: 'active',
      },
    ];

    const client = createFakeHomeClient(
      { [PROP_1]: ds1, [PROP_2]: ds2 },
      {
        async listPayments(propertyId, opts) {
          if (propertyId === PROP_1) {
            await prop1Gate.promise;
          }
          const ds = propertyId === PROP_1 ? ds1 : ds2;
          return {
            data: ds.payments.slice(opts.offset, opts.offset + opts.limit),
            error: null,
          };
        },
      }
    );

    const controller = createHomeController({
      resolveClient: () => ({ ok: true, client }),
      getTodayIst: () => '2026-12-07',
      getNowIso: () => '2026-12-07T10:00:00Z',
    });

    try {
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });

      const prop1Load = controller.loadDashboard();
      assert.equal(controller.getSnapshot().loadStatus, 'loading');

      // Switch immediately to PROP_2 before PROP_1 completes
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_2,
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });

      assert.equal(controller.getSnapshot().propertyId, PROP_2);
      assert.equal(controller.getSnapshot().loadStatus, 'idle');

      await controller.loadDashboard();
      assert.equal(controller.getSnapshot().loadStatus, 'ready');
      assert.equal(
        controller.getSnapshot().metrics.monthAllocatedCollectedPaise,
        1200000
      );

      // Resolve stale PROP_1 response — must be ignored cleanly
      prop1Gate.resolve();
      await prop1Load;
      assert.equal(controller.getSnapshot().propertyId, PROP_2);
      assert.equal(
        controller.getSnapshot().metrics.monthAllocatedCollectedPaise,
        1200000
      );

      // Sign out clears snapshot immediately
      controller.syncAccess({
        userId: null,
        activePropertyId: null,
        activeRole: null,
        propertyStatus: null,
        isAccessResolving: false,
      });
      assert.equal(controller.getSnapshot().propertyId, null);
      assert.equal(controller.getSnapshot().loadStatus, 'idle');
      assert.equal(
        controller.getSnapshot().metrics.monthAllocatedCollectedPaise,
        0
      );
    } finally {
      controller.dispose();
    }
  });

  it('6. HomeController coalesces concurrent invalidation refreshes and does not crash or loop', async () => {
    const bus = createPropertyInvalidationBus();
    const ds1 = makeSampleDataset(PROP_1);
    const gate = createDeferred<void>();
    let fetchCount = 0;

    const client = createFakeHomeClient(
      { [PROP_1]: ds1 },
      {
        async listBuildings(propertyId) {
          fetchCount += 1;
          if (fetchCount === 2) {
            await gate.promise;
          }
          return {
            data: ds1.buildings
              .filter((b) => b.propertyId === propertyId)
              .map((b) => ({
                id: b.id,
                property_id: b.propertyId,
                name: b.name,
                is_active: b.isActive,
                created_by: b.createdBy,
                created_at: b.createdAt,
                updated_at: b.updatedAt,
              })),
            error: null,
          };
        },
      }
    );

    const controller = createHomeController({
      resolveClient: () => ({ ok: true, client }),
      getTodayIst: () => '2026-12-07',
    });

    const detach = attachPropertyInvalidationSubscriber({
      bus,
      userId: USER_OWNER,
      propertyId: PROP_1,
      targetDomains: ['payments', 'deposits', 'home'],
      onInvalidate: async () => {
        await controller.refreshLoadedViewsAfterExternalChange();
      },
    });

    try {
      controller.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activeRole: 'warden',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await controller.loadDashboard();
      assert.equal(fetchCount, 1);

      bus.publish({
        propertyId: PROP_1,
        userId: USER_OWNER,
        source: 'payments',
        domains: ['payments', 'home'],
        reason: 'confirmed',
      });
      bus.publish({
        propertyId: PROP_1,
        userId: USER_OWNER,
        source: 'deposits',
        domains: ['deposits', 'home'],
        reason: 'reconciled',
      });
      bus.publish({
        propertyId: PROP_1,
        userId: USER_WARDEN,
        source: 'stays',
        domains: ['home'],
        reason: 'confirmed',
      });

      await Promise.resolve();
      gate.resolve();
      await new Promise((resolve) => setTimeout(resolve, 25));

      // Initial load (1) + 1 in-flight refresh + 1 coalesced trailing refresh <= 3; USER_WARDEN event ignored
      assert.ok(fetchCount >= 2 && fetchCount <= 3);
      assert.equal(controller.getSnapshot().loadStatus, 'ready');
    } finally {
      detach();
      controller.dispose();
    }
  });

  it('7. Post-transfer guidance enforces role rules, avoids auto-cloning, and respects existing agreements', () => {
    const newStay: Pick<StayRecord, 'id' | 'tenantId' | 'status'> = {
      id: STAY_2,
      tenantId: TENANT_1,
      status: 'active',
    };

    const checking = resolvePostTransferAgreementGuidance({
      newStay,
      precheck: null,
      canManageRentAgreements: true,
    });
    assert.equal(checking.status, 'checking');
    assert.equal(checking.canShowCreateAgreementCta, false);

    const ownerMissing = resolvePostTransferAgreementGuidance({
      newStay,
      precheck: { status: 'ready', agreements: [], deposit: null },
      canManageRentAgreements: true,
    });
    assert.equal(ownerMissing.status, 'needs_owner_setup');
    assert.equal(ownerMissing.canShowCreateAgreementCta, true);

    const wardenMissing = resolvePostTransferAgreementGuidance({
      newStay,
      precheck: { status: 'ready', agreements: [], deposit: null },
      canManageRentAgreements: false,
    });
    assert.equal(wardenMissing.status, 'owner_required_readonly');
    assert.equal(wardenMissing.canShowCreateAgreementCta, false);

    const alreadyLinked = resolvePostTransferAgreementGuidance({
      newStay,
      precheck: {
        status: 'ready',
        agreements: [
          {
            id: AGR_2,
            status: 'active',
            startDate: '2026-12-07',
            endDate: null,
          },
        ],
        deposit: null,
      },
      canManageRentAgreements: true,
    });
    assert.equal(alreadyLinked.status, 'already_linked');
    assert.equal(alreadyLinked.canShowCreateAgreementCta, false);

    assert.equal(buildTenantDetailRoute(TENANT_1), `/tenants/${TENANT_1}`);
    assert.equal(
      buildTenantDetailRoute(TENANT_1, {
        openAgreementSetupForStayId: STAY_2,
      }),
      `/tenants/${TENANT_1}?openAgreementSetupForStayId=${STAY_2}`
    );
  });

  it('8. Post-activation guidance checks saved billing periods and enforces owner-only generation rules', () => {
    const baseBundle: Pick<AgreementBundle, 'agreement' | 'billingSummary'> = {
      agreement: {
        id: AGR_1,
        propertyId: PROP_1,
        tenantId: TENANT_1,
        stayId: STAY_1,
        agreementNumber: 'AGR-001',
        billingCycle: 'monthly',
        startDate: '2026-12-01',
        endDate: null,
        dueDay: 5,
        status: 'active',
        notes: null,
        createdBy: USER_OWNER,
        updatedBy: USER_OWNER,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      billingSummary: {
        calculatedPeriodCount: 0,
        supersededPeriodCount: 0,
        totalCalculatedPaise: 0,
        totalOccupiedDays: 0,
        coveredStartDate: null,
        coveredEndExclusive: null,
        hasAllocationData: false,
        totalAllocatedPaise: null,
        totalRemainingDuePaise: null,
      },
    };

    const ownerReady = resolveActivationBillingGuidance({
      bundle: baseBundle,
      canManageRentAgreements: true,
    });
    assert.equal(ownerReady.status, 'ready_to_generate');
    assert.equal(ownerReady.shouldPromptGeneration, true);
    assert.equal(ownerReady.canOwnerGenerate, true);

    const wardenReadonly = resolveActivationBillingGuidance({
      bundle: baseBundle,
      canManageRentAgreements: false,
    });
    assert.equal(wardenReadonly.status, 'owner_required_readonly');
    assert.equal(wardenReadonly.shouldPromptGeneration, false);
    assert.equal(wardenReadonly.canOwnerGenerate, false);

    const alreadySaved = resolveActivationBillingGuidance({
      bundle: {
        ...baseBundle,
        billingSummary: {
          ...baseBundle.billingSummary,
          calculatedPeriodCount: 1,
          totalCalculatedPaise: 1000000,
        },
      },
      canManageRentAgreements: true,
    });
    assert.equal(alreadySaved.status, 'periods_already_exist');
    assert.equal(alreadySaved.shouldPromptGeneration, false);
  });

  it('9. Phase 3 static invariants: no audit log queries in home, no unsafe type casts, real routes, HomeProvider mounted', () => {
    const homeDir = path.join(WORKSPACE_ROOT, 'src/features/home');
    const homeFiles = [
      'types.ts',
      'metrics.ts',
      'supabase-client-adapter.ts',
      'repository.ts',
      'home-controller.ts',
      'home-context-core.tsx',
      'HomeContext.tsx',
      'FoundationOverviewCard.tsx',
      'index.ts',
    ];

    for (const file of homeFiles) {
      const content = fs.readFileSync(path.join(homeDir, file), 'utf8');
      assert.equal(content.includes('financial_audit_logs'), false, `${file} must not query financial_audit_logs`);
      assert.equal(content.includes('as any'), false, `${file} must not contain 'as any'`);
      assert.equal(content.includes('as unknown'), false, `${file} must not contain 'as unknown'`);
      assert.equal(content.includes('@ts-ignore'), false, `${file} must not contain '@ts-ignore'`);
      assert.equal(content.includes('@ts-expect-error'), false, `${file} must not contain '@ts-expect-error'`);
      assert.equal(/\bconsole\.(log|warn|error|info|debug)\b/.test(content), false, `${file} must not use console.*`);
      assert.equal(content.includes('app_private'), false);
      assert.equal(content.includes('service_role'), false);
    }

    const layoutContent = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/(app)/_layout.tsx'),
      'utf8'
    );
    assert.ok(layoutContent.includes('<HomeProvider>'));
    assert.ok(layoutContent.includes('</HomeProvider>'));

    const cardContent = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/features/home/FoundationOverviewCard.tsx'),
      'utf8'
    );
    assert.ok(cardContent.includes('usePropertyInvalidation'));
    assert.ok(cardContent.includes('resolveFoundationOverviewMetrics'));

    const homeScreenContent = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/(app)/(tabs)/index.tsx'),
      'utf8'
    );
    assert.ok(homeScreenContent.includes('APP_ROUTES.ROOMS'));
    assert.ok(homeScreenContent.includes('APP_ROUTES.TENANTS'));
    assert.ok(homeScreenContent.includes('APP_ROUTES.PAYMENTS'));
    assert.ok(homeScreenContent.includes('APP_ROUTES.DEPOSITS'));
    assert.ok(homeScreenContent.includes('APP_ROUTES.REPORTS'));
    assert.ok(homeScreenContent.includes('APP_ROUTES.STAFF'));
    assert.ok(homeScreenContent.includes('APP_ROUTES.SETTINGS'));
    assert.ok(homeScreenContent.includes('permissions.canManagePayments'));
    assert.ok(homeScreenContent.includes('permissions.canManageStaff'));
    assert.ok(APP_ROUTES.HOME === '/');
  });
});
