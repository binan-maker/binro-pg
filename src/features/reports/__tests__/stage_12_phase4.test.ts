/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { resolveAccessPermissions } from '@/features/access/permissions';
import {
  attachPropertyInvalidationSubscriber,
  createPropertyInvalidationBus,
} from '@/features/access/property-invalidation';
import {
  type RoutingSnapshotInput,
  evaluateRouteNavigation,
} from '@/features/access/route-guards';
import { computeDepositBalanceSummary } from '@/features/deposits/balance';
import {
  computeHomeDepositMetrics,
  computeHomeOccupancyAndResidents,
  computeHomeRentAndPaymentMetrics,
} from '@/features/home/metrics';
import { canAccessAuditHistoryScreen } from '@/features/payments/audit-ui-helpers';
import { APP_ROUTES } from '@/types/navigation';

import {
  buildActiveTenantRegisterCsv,
  buildMonthlyCollectionCsv,
  buildOccupancyCsv,
  buildPendingRentCsv,
  buildSecurityDepositRegisterCsv,
  escapeCsvCell,
  formatCsvInrDecimal,
  sanitizeCsvCellForFormulaInjection,
  serializeCsvRows,
} from '../csv';
import {
  buildActiveTenantRegisterReport,
  buildMonthlyRentCollectionReport,
  buildOccupancyReport,
  buildPendingRentReport,
  buildSecurityDepositRegisterReport,
  listSelectableReportMonths,
  validateReportDateRange,
} from '../engine';
import { createReportsController } from '../reports-controller';
import {
  REPORTS_MAX_RECORDS_PER_ENTITY,
  REPORTS_PAGE_SIZE,
  fetchReportsPropertyDataset,
} from '../repository';
import { shareOrDownloadReportCsvWithRuntime } from '../share-core';
import type {
  ReportsDbClientLike,
  ReportsRawPropertyDataset,
} from '../types';

const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const BLD_1 = '31111111-1111-4111-8111-111111111111';
const BLD_2 = '31222222-2222-4222-8222-222222222222';
const FLR_1 = '32111111-1111-4111-8111-111111111111';
const FLR_2 = '32222222-2222-4222-8222-222222222222';
const FLR_INACTIVE_BLD2 = '32333333-3333-4333-8333-333333333333';
const ROOM_101 = '33111111-1111-4111-8111-111111111111';
const ROOM_201 = '33222222-2222-4222-8222-222222222222';
const ROOM_INACTIVE_PARENT = '33333333-3333-4333-8333-333333333333';

const BED_101A = '34111111-1111-4111-8111-111111111111';
const BED_101B = '34222222-2222-4222-8222-222222222222';
const BED_101C_INACTIVE = '34333333-3333-4333-8333-333333333333';
const BED_201A = '34444444-4444-4444-8444-444444444444';
const BED_301A_UNAVAILABLE = '34555555-5555-4555-8555-555555555555';

const TENANT_1 = '41111111-1111-4111-8111-111111111111';
const TENANT_2 = '42222222-2222-4222-8222-222222222222';
const TENANT_3 = '43333333-3333-4333-8333-333333333333';
const TENANT_4_HIST = '44444444-4444-4444-8444-444444444444';

const STAY_1_ACTIVE = '51111111-1111-4111-8111-111111111111';
const STAY_2_ACTIVE = '52222222-2222-4222-8222-222222222222';
const STAY_3_TRANSFERRED = '53333333-3333-4333-8333-333333333333';
const STAY_4_VACATED = '54444444-4444-4444-8444-444444444444';

const AGR_1_ACTIVE = '61111111-1111-4111-8111-111111111111';
const AGR_2_DRAFT = '62222222-2222-4222-8222-222222222222';
const AGR_3_ENDED = '63333333-3333-4333-8333-333333333333';

const PER_OVERDUE = '71111111-1111-4111-8111-111111111111';
const PER_DUE_TODAY = '72222222-2222-4222-8222-222222222222';
const PER_UPCOMING = '73333333-3333-4333-8333-333333333333';
const PER_PAID_FULL = '74444444-4444-4444-8444-444444444444';
const PER_SUPERSEDED = '75555555-5555-4555-8555-555555555555';

const PAY_DEC_PARTIAL_AND_ADV = '81111111-1111-4111-8111-111111111111';
const PAY_DEC_FULL = '82222222-2222-4222-8222-222222222222';
const PAY_DEC_REVERSED = '83333333-3333-4333-8333-333333333333';
const PAY_NOV_POSTED = '84444444-4444-4444-8444-444444444444';

const ALLOC_1_ACTIVE_DEC = '8a111111-1111-4111-8111-111111111111';
const ALLOC_2_REVERSED_DEC = '8a222222-2222-4222-8222-222222222222';
const ALLOC_3_ACTIVE_DEC_FULL = '8a333333-3333-4333-8333-333333333333';
const ALLOC_4_OF_REV_PAY = '8a444444-4444-4444-8444-444444444444';
const ALLOC_5_NOV = '8a555555-5555-4555-8555-555555555555';

const DEP_1_OPEN = '91111111-1111-4111-8111-111111111111';
const DEP_2_SETTLED = '92222222-2222-4222-8222-222222222222';

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeSampleDataset(propertyId = PROP_1): ReportsRawPropertyDataset {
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
      {
        id: BLD_2,
        propertyId,
        name: 'Block B',
        isActive: false,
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
      {
        id: FLR_2,
        propertyId,
        buildingId: BLD_1,
        floorLabel: 'Floor 2',
        sortOrder: 2,
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: FLR_INACTIVE_BLD2,
        propertyId,
        buildingId: BLD_2,
        floorLabel: 'Ground',
        sortOrder: 0,
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    rooms: [
      {
        id: ROOM_101,
        propertyId,
        floorId: FLR_1,
        roomLabel: '101',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: ROOM_201,
        propertyId,
        floorId: FLR_2,
        roomLabel: '201',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: ROOM_INACTIVE_PARENT,
        propertyId,
        floorId: FLR_INACTIVE_BLD2,
        roomLabel: '001',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    beds: [
      {
        id: BED_101A,
        propertyId,
        roomId: ROOM_101,
        bedLabel: '101-A',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: BED_101B,
        propertyId,
        roomId: ROOM_101,
        bedLabel: '101-B',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: BED_101C_INACTIVE,
        propertyId,
        roomId: ROOM_101,
        bedLabel: '101-C',
        isActive: false,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: BED_201A,
        propertyId,
        roomId: ROOM_201,
        bedLabel: '201-A',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
      {
        id: BED_301A_UNAVAILABLE,
        propertyId,
        roomId: ROOM_INACTIVE_PARENT,
        bedLabel: '001-A',
        isActive: true,
        createdBy: USER_OWNER,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ],
    activeStays: [
      {
        stayId: STAY_1_ACTIVE,
        propertyId,
        tenantId: TENANT_1,
        bedId: BED_101A,
        checkInDate: '2026-10-15',
        status: 'active',
        tenantName: 'Aarav Sharma',
        tenantPhoneE164: '+919876543210',
        tenantStatus: 'active',
      },
      {
        stayId: STAY_2_ACTIVE,
        propertyId,
        tenantId: TENANT_2,
        bedId: BED_201A,
        checkInDate: '2026-11-10',
        status: 'active',
        tenantName: 'Priya Nair',
        tenantPhoneE164: '+919811122233',
        tenantStatus: 'active',
      },
    ],
    stays: [
      {
        id: STAY_1_ACTIVE,
        property_id: propertyId,
        tenant_id: TENANT_1,
        bed_id: BED_101A,
        previous_stay_id: null,
        check_in_date: '2026-10-15',
        check_out_date: null,
        status: 'active',
      },
      {
        id: STAY_2_ACTIVE,
        property_id: propertyId,
        tenant_id: TENANT_2,
        bed_id: BED_201A,
        previous_stay_id: STAY_3_TRANSFERRED,
        check_in_date: '2026-11-10',
        check_out_date: null,
        status: 'active',
      },
      {
        id: STAY_3_TRANSFERRED,
        property_id: propertyId,
        tenant_id: TENANT_2,
        bed_id: BED_101B,
        previous_stay_id: null,
        check_in_date: '2026-10-01',
        check_out_date: '2026-11-10',
        status: 'transferred',
      },
      {
        id: STAY_4_VACATED,
        property_id: propertyId,
        tenant_id: TENANT_4_HIST,
        bed_id: BED_101B,
        previous_stay_id: null,
        check_in_date: '2026-09-01',
        check_out_date: '2026-09-25',
        status: 'vacated',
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
        full_name: 'Priya Nair',
        phone_e164: '+919811122233',
        status: 'active',
      },
      {
        id: TENANT_3,
        property_id: propertyId,
        full_name: 'Rohan Verma',
        phone_e164: '+919900011122',
        status: 'active',
      },
      {
        id: TENANT_4_HIST,
        property_id: propertyId,
        full_name: 'Vikram Former',
        phone_e164: '+919800099988',
        status: 'archived',
      },
    ],
    agreements: [
      {
        id: AGR_1_ACTIVE,
        property_id: propertyId,
        tenant_id: TENANT_1,
        stay_id: STAY_1_ACTIVE,
        agreement_number: 'AGR-001',
        billing_cycle: 'monthly',
        start_date: '2026-10-15',
        end_date: null,
        status: 'active',
      },
      {
        id: AGR_2_DRAFT,
        property_id: propertyId,
        tenant_id: TENANT_2,
        stay_id: STAY_2_ACTIVE,
        agreement_number: 'AGR-002',
        billing_cycle: 'monthly',
        start_date: '2026-11-10',
        end_date: null,
        status: 'draft',
      },
      {
        id: AGR_3_ENDED,
        property_id: propertyId,
        tenant_id: TENANT_2,
        stay_id: STAY_3_TRANSFERRED,
        agreement_number: 'AGR-000',
        billing_cycle: 'monthly',
        start_date: '2026-10-01',
        end_date: '2026-11-10',
        status: 'ended',
      },
    ],
    billingPeriods: [
      {
        id: PER_OVERDUE,
        property_id: propertyId,
        agreement_id: AGR_1_ACTIVE,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        billing_cycle: 'monthly',
        period_start: '2026-12-01',
        period_end_exclusive: '2027-01-01',
        due_date: '2026-12-05', // strictly < todayIst ('2026-12-07') -> overdue
        calculated_amount_paise: 850000, // INR 8,500
        status: 'calculated',
      },
      {
        id: PER_DUE_TODAY,
        property_id: propertyId,
        agreement_id: AGR_2_DRAFT,
        stay_id: STAY_2_ACTIVE,
        tenant_id: TENANT_2,
        billing_cycle: 'monthly',
        period_start: '2026-12-01',
        period_end_exclusive: '2027-01-01',
        due_date: '2026-12-07', // === todayIst -> NOT overdue
        calculated_amount_paise: 700000, // INR 7,000
        status: 'calculated',
      },
      {
        id: PER_UPCOMING,
        property_id: propertyId,
        agreement_id: AGR_2_DRAFT,
        stay_id: STAY_2_ACTIVE,
        tenant_id: TENANT_2,
        billing_cycle: 'monthly',
        period_start: '2027-01-01',
        period_end_exclusive: '2027-02-01',
        due_date: '2027-01-05', // future -> NOT overdue
        calculated_amount_paise: 700000,
        status: 'calculated',
      },
      {
        id: PER_PAID_FULL,
        property_id: propertyId,
        agreement_id: AGR_1_ACTIVE,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        billing_cycle: 'monthly',
        period_start: '2026-11-01',
        period_end_exclusive: '2026-12-01',
        due_date: '2026-11-05',
        calculated_amount_paise: 850000,
        status: 'calculated',
      },
      {
        id: PER_SUPERSEDED,
        property_id: propertyId,
        agreement_id: AGR_3_ENDED,
        stay_id: STAY_3_TRANSFERRED,
        tenant_id: TENANT_2,
        billing_cycle: 'monthly',
        period_start: '2026-11-01',
        period_end_exclusive: '2026-12-01',
        due_date: '2026-11-05',
        calculated_amount_paise: 999900,
        status: 'superseded',
      },
    ],
    paymentMethods: [
      { code: 'upi', label: 'UPI', is_active: true, sort_order: 1 },
      { code: 'cash', label: 'Cash', is_active: true, sort_order: 2 },
    ],
    payments: [
      {
        id: PAY_DEC_PARTIAL_AND_ADV,
        property_id: propertyId,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        payment_date: '2026-12-04',
        amount_paise: 500000, // 3,000 allocated to PER_OVERDUE + 2,000 unallocated advance
        payment_method_code: 'upi',
        reference: 'UPI-DEC-101',
        status: 'posted',
        created_at: '2026-12-04T10:00:00Z',
      },
      {
        id: PAY_DEC_FULL,
        property_id: propertyId,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        payment_date: '2026-12-02',
        amount_paise: 850000, // 8,500 allocated to PER_PAID_FULL
        payment_method_code: 'cash',
        reference: null,
        status: 'posted',
        created_at: '2026-12-02T09:00:00Z',
      },
      {
        id: PAY_DEC_REVERSED,
        property_id: propertyId,
        stay_id: STAY_2_ACTIVE,
        tenant_id: TENANT_2,
        payment_date: '2026-12-03',
        amount_paise: 700000, // reversed payment -> excluded everywhere
        payment_method_code: 'upi',
        reference: 'UPI-REV-999',
        status: 'reversed',
        created_at: '2026-12-03T11:00:00Z',
      },
      {
        id: PAY_NOV_POSTED,
        property_id: propertyId,
        stay_id: STAY_2_ACTIVE,
        tenant_id: TENANT_2,
        payment_date: '2026-11-15',
        amount_paise: 200000, // posted in Nov, allocated 2,000 to PER_DUE_TODAY
        payment_method_code: 'upi',
        reference: 'UPI-NOV-55',
        status: 'posted',
        created_at: '2026-11-15T12:00:00Z',
      },
    ],
    paymentAllocations: [
      {
        id: ALLOC_1_ACTIVE_DEC,
        property_id: propertyId,
        payment_id: PAY_DEC_PARTIAL_AND_ADV,
        billing_period_id: PER_OVERDUE,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        amount_paise: 300000, // active partial allocation -> PER_OVERDUE remaining = 850,000 - 300,000 = 550,000
        status: 'active',
        allocation_source: 'manual',
        created_at: '2026-12-04T10:05:00Z',
      },
      {
        id: ALLOC_2_REVERSED_DEC,
        property_id: propertyId,
        payment_id: PAY_DEC_PARTIAL_AND_ADV,
        billing_period_id: PER_OVERDUE,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        amount_paise: 200000, // reversed allocation -> excluded from collected & remaining due
        status: 'reversed',
        allocation_source: 'manual',
        created_at: '2026-12-04T10:06:00Z',
      },
      {
        id: ALLOC_3_ACTIVE_DEC_FULL,
        property_id: propertyId,
        payment_id: PAY_DEC_FULL,
        billing_period_id: PER_PAID_FULL,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        amount_paise: 850000,
        status: 'active',
        allocation_source: 'reconciliation',
        created_at: '2026-12-02T09:05:00Z',
      },
      {
        id: ALLOC_4_OF_REV_PAY,
        property_id: propertyId,
        payment_id: PAY_DEC_REVERSED,
        billing_period_id: PER_DUE_TODAY,
        stay_id: STAY_2_ACTIVE,
        tenant_id: TENANT_2,
        amount_paise: 400000, // belongs to reversed payment -> even if row wasn't flipped, monthly payment filter excludes reversed payment
        status: 'reversed',
        allocation_source: 'manual',
        created_at: '2026-12-03T11:05:00Z',
      },
      {
        id: ALLOC_5_NOV,
        property_id: propertyId,
        payment_id: PAY_NOV_POSTED,
        billing_period_id: PER_DUE_TODAY,
        stay_id: STAY_2_ACTIVE,
        tenant_id: TENANT_2,
        amount_paise: 200000, // active allocation from Nov payment -> PER_DUE_TODAY remaining = 700,000 - 200,000 = 500,000
        status: 'active',
        allocation_source: 'manual',
        created_at: '2026-11-15T12:05:00Z',
      },
    ],
    deposits: [
      {
        id: DEP_1_OPEN,
        property_id: propertyId,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        expected_amount_paise: 1500000,
        status: 'open',
        settled_at: null,
        created_at: '2026-10-15T10:00:00Z',
      },
      {
        id: DEP_2_SETTLED,
        property_id: propertyId,
        stay_id: STAY_4_VACATED,
        tenant_id: TENANT_4_HIST,
        expected_amount_paise: 1000000,
        status: 'settled',
        settled_at: '2026-09-28T10:00:00Z',
        created_at: '2026-09-01T10:00:00Z',
      },
    ],
    depositTransactions: [
      {
        id: '9a111111-1111-4111-8111-111111111111',
        deposit_id: DEP_1_OPEN,
        property_id: propertyId,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        transaction_type: 'receipt',
        transaction_date: '2026-10-15',
        amount_paise: 1000000,
        payment_method_code: 'upi',
        reference: 'DEP-UPI-1',
        status: 'posted',
        created_at: '2026-10-15T10:15:00Z',
      },
      {
        id: '9a222222-2222-4222-8222-222222222222',
        deposit_id: DEP_1_OPEN,
        property_id: propertyId,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        transaction_type: 'receipt',
        transaction_date: '2026-10-16',
        amount_paise: 500000,
        payment_method_code: 'cash',
        reference: null,
        status: 'reversed', // reversed -> excluded
        created_at: '2026-10-16T10:15:00Z',
      },
      {
        id: '9a333333-3333-4333-8333-333333333333',
        deposit_id: DEP_1_OPEN,
        property_id: propertyId,
        stay_id: STAY_1_ACTIVE,
        tenant_id: TENANT_1,
        transaction_type: 'deduction',
        transaction_date: '2026-12-01',
        amount_paise: 150000,
        payment_method_code: null,
        reference: 'Key damage',
        status: 'posted',
        created_at: '2026-12-01T10:15:00Z',
      },
      {
        id: '9a444444-4444-4444-8444-444444444444',
        deposit_id: DEP_2_SETTLED,
        property_id: propertyId,
        stay_id: STAY_4_VACATED,
        tenant_id: TENANT_4_HIST,
        transaction_type: 'receipt',
        transaction_date: '2026-09-01',
        amount_paise: 1000000,
        payment_method_code: 'upi',
        reference: 'DEP-901',
        status: 'posted',
        created_at: '2026-09-01T10:15:00Z',
      },
      {
        id: '9a555555-5555-4555-8555-555555555555',
        deposit_id: DEP_2_SETTLED,
        property_id: propertyId,
        stay_id: STAY_4_VACATED,
        tenant_id: TENANT_4_HIST,
        transaction_type: 'deduction',
        transaction_date: '2026-09-25',
        amount_paise: 100000,
        payment_method_code: null,
        reference: 'Cleaning',
        status: 'posted',
        created_at: '2026-09-25T10:15:00Z',
      },
      {
        id: '9a666666-6666-4666-8666-666666666666',
        deposit_id: DEP_2_SETTLED,
        property_id: propertyId,
        stay_id: STAY_4_VACATED,
        tenant_id: TENANT_4_HIST,
        transaction_type: 'refund',
        transaction_date: '2026-09-28',
        amount_paise: 900000,
        payment_method_code: 'upi',
        reference: 'REF-928',
        status: 'posted',
        created_at: '2026-09-28T10:15:00Z',
      },
    ],
    isTruncated: false,
    truncatedEntities: [],
  };
}

function makeMockReportsClient(
  dataset: ReportsRawPropertyDataset,
  overrides: Partial<ReportsDbClientLike> = {}
): ReportsDbClientLike {
  const { propertyId } = dataset;
  return {
    listBuildings: async () => ({
      data: dataset.buildings.map((b) => ({
        id: b.id,
        property_id: b.propertyId,
        name: b.name,
        is_active: b.isActive,
        created_by: b.createdBy,
        created_at: b.createdAt,
        updated_at: b.updatedAt,
      })),
      error: null,
    }),
    listFloors: async () => ({
      data: dataset.floors.map((f) => ({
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
    }),
    listRooms: async () => ({
      data: dataset.rooms.map((r) => ({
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
    }),
    listBeds: async () => ({
      data: dataset.beds.map((b) => ({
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
    }),
    listPaymentMethods: async () => ({
      data: dataset.paymentMethods,
      error: null,
    }),
    listStays: async (_propId, { limit, offset }) => ({
      data: dataset.stays
        .filter((s) => s.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    listTenants: async (_propId, { limit, offset }) => ({
      data: dataset.tenants
        .filter((t) => t.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    listAgreements: async (_propId, { limit, offset }) => ({
      data: dataset.agreements
        .filter((a) => a.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    listBillingPeriods: async (_propId, { limit, offset }) => ({
      data: dataset.billingPeriods
        .filter((p) => p.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    listPayments: async (_propId, { limit, offset }) => ({
      data: dataset.payments
        .filter((p) => p.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    listPaymentAllocations: async (_propId, { limit, offset }) => ({
      data: dataset.paymentAllocations
        .filter((a) => a.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    listSecurityDeposits: async (_propId, { limit, offset }) => ({
      data: dataset.deposits
        .filter((d) => d.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    listDepositTransactions: async (_propId, { limit, offset }) => ({
      data: dataset.depositTransactions
        .filter((t) => t.property_id === propertyId)
        .slice(offset, offset + limit),
      error: null,
    }),
    ...overrides,
  };
}

describe('Stage 12 Phase 4 — Operational Reports & Data Export', () => {
  it('1–8. Monthly Rent Collection Register filters months/ranges, handles partial & reversed items, excludes advances, and matches Home dashboard', () => {
    const dataset = makeSampleDataset(PROP_1);
    const todayIst = '2026-12-07';

    const decOutcome = buildMonthlyRentCollectionReport({
      dataset,
      filter: { monthKey: '2026-12' },
    });
    assert.equal(decOutcome.ok, true);
    if (!decOutcome.ok) return;

    const dec = decOutcome.report;
    // Active Dec allocations: ALLOC_1 (300,000) + ALLOC_3 (850,000) = 1,150,000
    assert.equal(dec.totalAllocatedRentPaise, 1150000);
    // Posted Dec receipts: PAY_DEC_PARTIAL_AND_ADV (500,000) + PAY_DEC_FULL (850,000) = 1,350,000
    assert.equal(dec.totalPostedReceiptsInScopePaise, 1350000);
    // Unallocated advance on PAY_DEC_PARTIAL_AND_ADV: 500,000 - 300,000 = 200,000
    assert.equal(dec.unallocatedAdvancesInScopePaise, 200000);
    assert.equal(dec.allocationCount, 2);
    assert.equal(dec.paymentCount, 2);
    assert.equal(dec.tenantCount, 1);

    // Partial vs full flags & excluded reversed items
    const allocIds = dec.rows.map((r) => r.allocationId);
    assert.equal(allocIds.includes(ALLOC_1_ACTIVE_DEC), true);
    assert.equal(allocIds.includes(ALLOC_3_ACTIVE_DEC_FULL), true);
    assert.equal(allocIds.includes(ALLOC_2_REVERSED_DEC), false);
    assert.equal(allocIds.includes(ALLOC_4_OF_REV_PAY), false);
    assert.equal(allocIds.includes(ALLOC_5_NOV), false);

    const partialRow = dec.rows.find((r) => r.allocationId === ALLOC_1_ACTIVE_DEC);
    assert.ok(partialRow);
    assert.equal(partialRow.isPartialPaymentAllocation, true);
    assert.equal(partialRow.allocatedAmountPaise, 300000);
    assert.equal(partialRow.paymentTotalPaise, 500000);

    // Exact total agreement with Home dashboard computeHomeRentAndPaymentMetrics
    const homeRent = computeHomeRentAndPaymentMetrics({
      propertyId: PROP_1,
      todayIst,
      billingPeriods: dataset.billingPeriods,
      payments: dataset.payments,
      paymentAllocations: dataset.paymentAllocations,
    });
    assert.equal(
      dec.totalAllocatedRentPaise,
      homeRent.monthAllocatedCollectedPaise
    );
    assert.equal(
      dec.totalPostedReceiptsInScopePaise,
      homeRent.monthPostedReceiptsPaise
    );
    assert.equal(dec.paymentCount, homeRent.monthPostedPaymentCount);

    // Date-range subset within December
    const decSubRange = buildMonthlyRentCollectionReport({
      dataset,
      filter: {
        monthKey: '2026-12',
        startDate: '2026-12-03',
        endDate: '2026-12-07',
      },
    });
    assert.equal(decSubRange.ok, true);
    if (decSubRange.ok) {
      assert.equal(decSubRange.report.rows.length, 1);
      assert.equal(decSubRange.report.totalAllocatedRentPaise, 300000);
      assert.equal(decSubRange.report.totalPostedReceiptsInScopePaise, 500000);
      assert.equal(decSubRange.report.unallocatedAdvancesInScopePaise, 200000);
    }

    // Empty month handling
    const emptyOct = buildMonthlyRentCollectionReport({
      dataset,
      filter: { monthKey: '2026-10' },
    });
    assert.equal(emptyOct.ok, true);
    if (emptyOct.ok) {
      assert.equal(emptyOct.report.rows.length, 0);
      assert.equal(emptyOct.report.totalAllocatedRentPaise, 0);
      assert.equal(emptyOct.report.totalPostedReceiptsInScopePaise, 0);
    }

    // Invalid date range & selectable months
    const invalidRange = buildMonthlyRentCollectionReport({
      dataset,
      filter: {
        monthKey: '2026-12',
        startDate: '2026-12-10',
        endDate: '2026-12-05',
      },
    });
    assert.equal(invalidRange.ok, false);
    const months = listSelectableReportMonths(todayIst, dataset);
    assert.ok(months.some((m) => m.monthKey === '2026-12'));
    assert.ok(months.some((m) => m.monthKey === '2026-11'));
  });

  it('9–16. Pending Rent & Overdue Dues handles balances, partial payments, IST boundary, date filters, and matches Home dashboard', () => {
    const dataset = makeSampleDataset(PROP_1);
    const todayIst = '2026-12-07';

    const allOutcome = buildPendingRentReport({
      dataset,
      filter: { status: 'all' },
      todayIst,
    });
    assert.equal(allOutcome.ok, true);
    if (!allOutcome.ok) return;

    const report = allOutcome.report;
    // PER_OVERDUE remaining: 850,000 - 300,000 = 550,000 (overdue, due 2026-12-05 < 2026-12-07)
    // PER_DUE_TODAY remaining: 700,000 - 200,000 = 500,000 (NOT overdue because due_date === todayIst)
    // PER_UPCOMING remaining: 700,000 (NOT overdue)
    // PER_PAID_FULL: 0 remaining (excluded)
    // PER_SUPERSEDED: superseded (excluded)
    assert.equal(report.pendingPeriodsCount, 3);
    assert.equal(report.overduePeriodsCount, 1);
    assert.equal(report.upcomingPeriodsCount, 2);
    assert.equal(report.totalOverduePaise, 550000);
    assert.equal(report.totalUpcomingPaise, 1200000);
    assert.equal(report.totalPendingPaise, 1750000);
    assert.equal(report.tenantCount, 2);

    const periodIds = report.rows.map((r) => r.billingPeriodId);
    assert.equal(new Set(periodIds).size, periodIds.length); // no duplicate rows
    assert.equal(periodIds.includes(PER_PAID_FULL), false);
    assert.equal(periodIds.includes(PER_SUPERSEDED), false);

    const dueTodayRow = report.rows.find(
      (r) => r.billingPeriodId === PER_DUE_TODAY
    );
    assert.ok(dueTodayRow);
    assert.equal(dueTodayRow.isOverdue, false); // exact IST boundary: due_date === todayIst is NOT overdue
    assert.equal(dueTodayRow.isPartiallyPaid, true);
    assert.equal(dueTodayRow.remainingBalancePaise, 500000);

    const overdueRow = report.rows.find((r) => r.billingPeriodId === PER_OVERDUE);
    assert.ok(overdueRow);
    assert.equal(overdueRow.isOverdue, true);
    assert.equal(overdueRow.overdueDays, 2);
    assert.equal(overdueRow.remainingBalancePaise, 550000);

    // Exact agreement with Home dashboard pending/overdue metrics
    const homeRent = computeHomeRentAndPaymentMetrics({
      propertyId: PROP_1,
      todayIst,
      billingPeriods: dataset.billingPeriods,
      payments: dataset.payments,
      paymentAllocations: dataset.paymentAllocations,
    });
    assert.equal(report.totalPendingPaise, homeRent.pendingRentPaise);
    assert.equal(report.totalOverduePaise, homeRent.overdueRentPaise);
    assert.equal(report.pendingPeriodsCount, homeRent.pendingPeriodsCount);
    assert.equal(report.overduePeriodsCount, homeRent.overduePeriodsCount);
    assert.equal(report.totalUpcomingPaise, homeRent.upcomingPendingRentPaise);

    // Overdue-only filter excludes due-today and future periods
    const overdueOnly = buildPendingRentReport({
      dataset,
      filter: { status: 'overdue' },
      todayIst,
    });
    assert.equal(overdueOnly.ok, true);
    if (overdueOnly.ok) {
      assert.deepEqual(
        overdueOnly.report.rows.map((r) => r.billingPeriodId),
        [PER_OVERDUE]
      );
      assert.equal(overdueOnly.report.totalPendingPaise, 550000);
    }

    // Due date range filtering & invalid date range validation
    const decDueRange = buildPendingRentReport({
      dataset,
      filter: { dueStartDate: '2026-12-01', dueEndDate: '2026-12-31' },
      todayIst,
    });
    assert.equal(decDueRange.ok, true);
    if (decDueRange.ok) {
      assert.deepEqual(
        decDueRange.report.rows.map((r) => r.billingPeriodId),
        [PER_OVERDUE, PER_DUE_TODAY]
      );
      assert.equal(decDueRange.report.totalPendingPaise, 1050000);
    }

    const badRange = validateReportDateRange('2026-12-10', '2026-12-01');
    assert.equal(badRange.ok, false);
    const badCalendarDate = validateReportDateRange('2026-02-30', '2026-03-01');
    assert.equal(badCalendarDate.ok, false);
  });

  it('17–23. Occupancy & Vacant-Bed Report counts valid/occupied/vacant/unavailable/inactive beds, excludes historical/transferred stays, and matches Home', () => {
    const dataset = makeSampleDataset(PROP_1);

    const occupancy = buildOccupancyReport({
      dataset,
      filter: {},
    });

    // ROOM_101: BED_101A (occupied), BED_101B (vacant), BED_101C_INACTIVE (inactive)
    // ROOM_201: BED_201A (occupied)
    // ROOM_INACTIVE_PARENT (in inactive BLD_2): BED_301A_UNAVAILABLE (unavailable)
    assert.equal(occupancy.totals.validBedsCount, 3);
    assert.equal(occupancy.totals.occupiedBedsCount, 2);
    assert.equal(occupancy.totals.vacantBedsCount, 1);
    assert.equal(occupancy.totals.unavailableBedsCount, 1);
    assert.equal(occupancy.totals.inactiveBedsCount, 1);
    assert.equal(occupancy.totals.occupancyPercent, 67);

    // Exact agreement with Home dashboard occupancy
    const homeOcc = computeHomeOccupancyAndResidents({
      ...dataset,
      tenants: dataset.tenants.map((t) => ({
        ...t,
        phone_e164: t.phone_e164 ?? '',
      })),
      rawActiveStays: dataset.stays.filter((s) => s.status === 'active'),
    });
    assert.equal(occupancy.totals.validBedsCount, homeOcc.occupiableBedsCount);
    assert.equal(occupancy.totals.occupiedBedsCount, homeOcc.occupiedBedsCount);
    assert.equal(occupancy.totals.vacantBedsCount, homeOcc.vacantBedsCount);
    assert.equal(
      occupancy.totals.unavailableBedsCount,
      homeOcc.unavailableBedsCount
    );
    assert.equal(occupancy.totals.occupancyPercent, homeOcc.occupancyPercent);

    // BED_101B must remain vacant even though STAY_3_TRANSFERRED and STAY_4_VACATED previously used it
    const room101 = occupancy.roomRows.find((r) => r.roomId === ROOM_101);
    assert.ok(room101);
    const bed101b = room101.beds.find((b) => b.bedId === BED_101B);
    assert.equal(bed101b?.availabilityState, 'available');
    assert.equal(bed101b?.occupantName, null);

    // Room availability filters + building/floor filters
    const vacantOnly = buildOccupancyReport({
      dataset,
      filter: { buildingId: BLD_1, roomFilter: 'has_vacant' },
    });
    assert.deepEqual(
      vacantOnly.roomRows.map((r) => r.roomId),
      [ROOM_101]
    );

    const floor2Only = buildOccupancyReport({
      dataset,
      filter: { buildingId: BLD_1, floorId: FLR_2 },
    });
    assert.deepEqual(
      floor2Only.roomRows.map((r) => r.roomId),
      [ROOM_201]
    );
    assert.equal(floor2Only.totals.occupiedBedsCount, 1);
    assert.equal(floor2Only.totals.vacantBedsCount, 0);

    const unavailableRooms = buildOccupancyReport({
      dataset,
      filter: { roomFilter: 'has_unavailable' },
    });
    assert.deepEqual(
      unavailableRooms.roomRows.map((r) => r.roomId),
      [ROOM_101, ROOM_INACTIVE_PARENT]
    );
  });

  it('24–27. Active Tenant / Stay Register lists active stays only, resolves relationships, supports filters, and enforces phone restrictions', () => {
    const dataset = makeSampleDataset(PROP_1);

    const registerVisiblePhone = buildActiveTenantRegisterReport({
      dataset,
      filter: {},
      canViewPhone: true,
    });
    assert.equal(registerVisiblePhone.activeStaysCount, 2);
    assert.equal(registerVisiblePhone.withActiveAgreementCount, 1);
    assert.equal(registerVisiblePhone.withDraftAgreementCount, 1);
    assert.equal(registerVisiblePhone.withoutAgreementCount, 0);

    const stayIds = registerVisiblePhone.rows.map((r) => r.stayId);
    assert.equal(stayIds.includes(STAY_1_ACTIVE), true);
    assert.equal(stayIds.includes(STAY_2_ACTIVE), true);
    assert.equal(stayIds.includes(STAY_3_TRANSFERRED), false);
    assert.equal(stayIds.includes(STAY_4_VACATED), false);

    const aaravRow = registerVisiblePhone.rows.find(
      (r) => r.stayId === STAY_1_ACTIVE
    );
    assert.ok(aaravRow);
    assert.equal(aaravRow.buildingName, 'Block A');
    assert.equal(aaravRow.floorLabel, 'Floor 1');
    assert.equal(aaravRow.roomLabel, '101');
    assert.equal(aaravRow.bedLabel, '101-A');
    assert.equal(aaravRow.agreementStatus, 'active');
    assert.equal(aaravRow.tenantPhoneE164, '+919876543210');

    // Sensitive-field restriction: when canViewPhone is false, phone is omitted from view models & search
    const registerHiddenPhone = buildActiveTenantRegisterReport({
      dataset,
      filter: { tenantQuery: '9876543210' },
      canViewPhone: false,
    });
    assert.equal(registerHiddenPhone.rows.length, 0);

    const registerAllHiddenPhone = buildActiveTenantRegisterReport({
      dataset,
      filter: {},
      canViewPhone: false,
    });
    assert.equal(registerAllHiddenPhone.rows[0]?.tenantPhoneE164, null);

    // Search & agreement status filters
    const draftOnly = buildActiveTenantRegisterReport({
      dataset,
      filter: { agreementStatus: 'draft', buildingId: BLD_1, floorId: FLR_2 },
      canViewPhone: true,
    });
    assert.deepEqual(
      draftOnly.rows.map((r) => r.stayId),
      [STAY_2_ACTIVE]
    );
  });

  it('28–31. Security Deposit Register matches computeDepositBalanceSummary, excludes reversed txns, and filters open vs settled', () => {
    const dataset = makeSampleDataset(PROP_1);

    const allOutcome = buildSecurityDepositRegisterReport({
      dataset,
      filter: { status: 'all' },
    });
    assert.equal(allOutcome.ok, true);
    if (!allOutcome.ok) return;

    const rep = allOutcome.report;
    assert.equal(rep.totalDepositsCount, 2);
    assert.equal(rep.openCount, 1);
    assert.equal(rep.settledCount, 1);

    const openRow = rep.rows.find((r) => r.depositId === DEP_1_OPEN);
    assert.ok(openRow);
    const expectedOpenSummary = computeDepositBalanceSummary({
      deposit: {
        id: DEP_1_OPEN,
        status: 'open',
        expectedAmountPaise: 1500000,
      },
      transactions: dataset.depositTransactions
        .filter((t) => t.deposit_id === DEP_1_OPEN)
        .map((t) => ({
          depositId: t.deposit_id,
          transactionType: t.transaction_type,
          amountPaise: t.amount_paise,
          status: t.status,
        })),
    });
    assert.deepEqual(openRow.balanceSummary, expectedOpenSummary);
    assert.equal(openRow.receiptTotalPaise, 1000000); // reversed 500,000 excluded
    assert.equal(openRow.deductionTotalPaise, 150000);
    assert.equal(openRow.heldBalancePaise, 850000);
    assert.equal(openRow.remainingToCollectPaise, 500000);
    assert.equal(openRow.reversedTransactionCount, 1);

    const settledRow = rep.rows.find((r) => r.depositId === DEP_2_SETTLED);
    assert.ok(settledRow);
    assert.equal(settledRow.heldBalancePaise, 0);
    assert.equal(settledRow.refundTotalPaise, 900000);
    assert.equal(settledRow.deductionTotalPaise, 100000);

    // Agreement with Home deposit metrics for open deposits
    const homeDeps = computeHomeDepositMetrics({
      propertyId: PROP_1,
      deposits: dataset.deposits,
      depositTransactions: dataset.depositTransactions,
    });
    assert.equal(rep.openCount, homeDeps.openDepositsCount);
    assert.equal(rep.settledCount, homeDeps.settledDepositsCount);

    const openFilter = buildSecurityDepositRegisterReport({
      dataset,
      filter: { status: 'open' },
    });
    assert.equal(openFilter.ok, true);
    if (openFilter.ok) {
      assert.deepEqual(
        openFilter.report.rows.map((r) => r.depositId),
        [DEP_1_OPEN]
      );
      assert.equal(
        openFilter.report.totalHeldBalancePaise,
        homeDeps.openDepositsHeldBalancePaise
      );
      assert.equal(
        openFilter.report.totalRemainingToCollectPaise,
        homeDeps.openDepositsRemainingToCollectPaise
      );
    }
  });

  it('32–39. CSV escaping, formula injection defense, phone privacy, filtered exports, truncation & auth blocking, and share outcomes', async () => {
    // 32–33. RFC-4180 escaping, UTF-8, & Decimal INR formatting
    assert.equal(formatCsvInrDecimal(850050), '8500.50');
    assert.equal(formatCsvInrDecimal(0), '0.00');
    assert.equal(escapeCsvCell('Room 101, Block A'), '"Room 101, Block A"');
    assert.equal(escapeCsvCell('Said "Paid"'), '"Said ""Paid"""');
    assert.equal(escapeCsvCell('Line1\nLine2'), '"Line1\nLine2"');

    // 34. Formula-injection protection
    assert.equal(sanitizeCsvCellForFormulaInjection('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(sanitizeCsvCellForFormulaInjection('+12345'), "'+12345");
    assert.equal(sanitizeCsvCellForFormulaInjection('-100'), "'-100");
    assert.equal(sanitizeCsvCellForFormulaInjection('@CMD'), "'@CMD");
    assert.equal(sanitizeCsvCellForFormulaInjection('\t=1+1'), "'\t=1+1");
    assert.equal(sanitizeCsvCellForFormulaInjection('\r+1'), "'\r+1");
    assert.equal(sanitizeCsvCellForFormulaInjection('  =HYPERLINK()'), "'  =HYPERLINK()");
    assert.equal(sanitizeCsvCellForFormulaInjection('Aarav Sharma'), 'Aarav Sharma');

    // CSV serialization strips raw formula characters via escapeCsvCell
    const formulaDataset = makeSampleDataset(PROP_1);
    formulaDataset.tenants[0] = {
      ...formulaDataset.tenants[0],
      full_name: '=CMD("calc")',
    };
    const filteredMonthly = buildMonthlyRentCollectionReport({
      dataset: formulaDataset,
      filter: { monthKey: '2026-12', startDate: '2026-12-04', endDate: '2026-12-04' },
    });
    assert.equal(filteredMonthly.ok, true);
    if (!filteredMonthly.ok) return;

    const ownerCtx = {
      hasPropertyAccess: true,
      role: 'owner' as const,
      propertyName: 'Sri Sai PG',
      generatedDateIst: '2026-12-07',
      isTruncated: false,
    };

    const csvFiltered = buildMonthlyCollectionCsv({
      ctx: ownerCtx,
      report: filteredMonthly.report,
    });
    assert.equal(csvFiltered.ok, true);
    if (!csvFiltered.ok) return;
    assert.equal(csvFiltered.rowCount, 1);
    assert.ok(csvFiltered.csvContent.includes("'=CMD(\"\"calc\"\")"));
    // Filtered export totals reflect ONLY the filtered 3,000.00 allocation, NOT 11,500.00
    assert.ok(csvFiltered.csvContent.includes('3000.00'));
    assert.equal(csvFiltered.csvContent.includes('11500.00'), false);

    // Warden active-tenant CSV must NEVER expose Primary Phone even if includePhoneForOwner=true
    const regReport = buildActiveTenantRegisterReport({
      dataset: makeSampleDataset(PROP_1),
      filter: {},
      canViewPhone: true,
    });
    const wardenCsv = buildActiveTenantRegisterCsv({
      ctx: { ...ownerCtx, role: 'warden' },
      report: regReport,
      includePhoneForOwner: true,
    });
    assert.equal(wardenCsv.ok, true);
    if (wardenCsv.ok) {
      assert.equal(wardenCsv.csvContent.includes('Primary Phone'), false);
      assert.equal(wardenCsv.csvContent.includes('+919876543210'), false);
    }

    const ownerDefaultCsv = buildActiveTenantRegisterCsv({
      ctx: ownerCtx,
      report: regReport,
      includePhoneForOwner: false,
    });
    assert.equal(ownerDefaultCsv.ok, true);
    if (ownerDefaultCsv.ok) {
      assert.equal(ownerDefaultCsv.csvContent.includes('Primary Phone'), false);
    }

    const ownerOptInCsv = buildActiveTenantRegisterCsv({
      ctx: ownerCtx,
      report: regReport,
      includePhoneForOwner: true,
    });
    assert.equal(ownerOptInCsv.ok, true);
    if (ownerOptInCsv.ok) {
      assert.equal(ownerOptInCsv.csvContent.includes('Primary Phone'), true);
      assert.equal(ownerOptInCsv.csvContent.includes("'+919876543210"), true); // leading + sanitized!
    }

    // Also build Pending, Occupancy, & Deposit CSVs
    const pendingRes = buildPendingRentReport({
      dataset: makeSampleDataset(PROP_1),
      filter: {},
      todayIst: '2026-12-07',
    });
    assert.equal(pendingRes.ok, true);
    if (pendingRes.ok) {
      const pCsv = buildPendingRentCsv({ ctx: ownerCtx, report: pendingRes.report });
      assert.equal(pCsv.ok, true);
      if (pCsv.ok) assert.ok(pCsv.csvContent.includes('17500.00'));
    }

    const occRes = buildOccupancyReport({ dataset: makeSampleDataset(PROP_1), filter: {} });
    const oCsv = buildOccupancyCsv({ ctx: ownerCtx, report: occRes });
    assert.equal(oCsv.ok, true);

    const depRes = buildSecurityDepositRegisterReport({
      dataset: makeSampleDataset(PROP_1),
      filter: {},
    });
    assert.equal(depRes.ok, true);
    if (depRes.ok) {
      const dCsv = buildSecurityDepositRegisterCsv({ ctx: ownerCtx, report: depRes.report });
      assert.equal(dCsv.ok, true);
    }

    // 36. Truncation warning & export blocking
    const truncatedCsv = buildMonthlyCollectionCsv({
      ctx: { ...ownerCtx, isTruncated: true, truncatedEntities: ['Payments'] },
      report: filteredMonthly.report,
    });
    assert.equal(truncatedCsv.ok, false);
    if (!truncatedCsv.ok) {
      assert.equal(truncatedCsv.reason, 'truncated');
      assert.ok(truncatedCsv.message.includes('Payments'));
    }

    // 37. Authorization blocking
    const unauthorizedCsv = buildMonthlyCollectionCsv({
      ctx: { ...ownerCtx, hasPropertyAccess: false, role: null },
      report: filteredMonthly.report,
    });
    assert.equal(unauthorizedCsv.ok, false);
    if (!unauthorizedCsv.ok) {
      assert.equal(unauthorizedCsv.reason, 'unauthorized');
    }

    // Truncation detection in fetchReportsPropertyDataset at REPORTS_MAX_RECORDS_PER_ENTITY
    const baseClient = makeMockReportsClient(makeSampleDataset(PROP_1));
    const truncatedRepoClient = makeMockReportsClient(makeSampleDataset(PROP_1), {
      listPayments: async (_propId, { limit, offset }) => ({
        data: Array.from({ length: Math.min(limit, REPORTS_PAGE_SIZE) }, (_, idx) => ({
          id: `8f000000-0000-4000-8000-${String(offset + idx).padStart(12, '0')}`,
          property_id: PROP_1,
          stay_id: STAY_1_ACTIVE,
          tenant_id: TENANT_1,
          payment_date: '2026-12-01',
          amount_paise: 100000,
          payment_method_code: 'upi',
          reference: null,
          status: 'posted' as const,
          created_at: '2026-12-01T00:00:00Z',
        })),
        error: null,
      }),
    });
    const repoNormal = await fetchReportsPropertyDataset(baseClient, PROP_1);
    assert.equal(repoNormal.isTruncated, false);
    const repoTruncated = await fetchReportsPropertyDataset(
      truncatedRepoClient,
      PROP_1
    );
    assert.equal(repoTruncated.isTruncated, true);
    assert.equal(
      repoTruncated.payments.length,
      REPORTS_MAX_RECORDS_PER_ENTITY
    );
    assert.deepEqual(repoTruncated.truncatedEntities, ['Payments']);

    // 38–39. Share outcomes: blocked, dismissed, shared, failed, web download, unavailable
    const blockedShare = await shareOrDownloadReportCsvWithRuntime({
      outcome: truncatedCsv,
      platformOs: 'android',
    });
    assert.equal(blockedShare.ok, false);
    if (!blockedShare.ok) assert.equal(blockedShare.status, 'blocked');

    const dismissedShare = await shareOrDownloadReportCsvWithRuntime({
      outcome: csvFiltered,
      platformOs: 'android',
      shareAdapter: {
        sharedAction: 'sharedAction',
        dismissedAction: 'dismissedAction',
        share: async () => ({ action: 'dismissedAction' }),
      },
    });
    assert.equal(dismissedShare.ok, false);
    if (!dismissedShare.ok) assert.equal(dismissedShare.status, 'dismissed');

    const successShare = await shareOrDownloadReportCsvWithRuntime({
      outcome: csvFiltered,
      platformOs: 'android',
      shareAdapter: {
        sharedAction: 'sharedAction',
        dismissedAction: 'dismissedAction',
        share: async () => ({ action: 'sharedAction' }),
      },
    });
    assert.equal(successShare.ok, true);
    if (successShare.ok) assert.equal(successShare.method, 'native_share');

    const failedShare = await shareOrDownloadReportCsvWithRuntime({
      outcome: csvFiltered,
      platformOs: 'android',
      shareAdapter: {
        sharedAction: 'sharedAction',
        dismissedAction: 'dismissedAction',
        share: async () => {
          throw new Error('Share sheet error');
        },
      },
    });
    assert.equal(failedShare.ok, false);
    if (!failedShare.ok) assert.equal(failedShare.status, 'failed');

    const webShare = await shareOrDownloadReportCsvWithRuntime({
      outcome: csvFiltered,
      platformOs: 'web',
      webDownloadFn: () => true,
    });
    assert.equal(webShare.ok, true);
    if (webShare.ok) assert.equal(webShare.method, 'web_download');

    const serializeCheck = serializeCsvRows([['A', '=1'], ['B', '2']]);
    assert.equal(serializeCheck, "A,'=1\r\nB,2");
  });

  it('40–46. Permissions, route guards, stale property discard, and property-scoped invalidation refresh', async () => {
    const ownerSnapshot: RoutingSnapshotInput = {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'owner',
      activeRole: 'owner',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };
    const wardenSnapshot: RoutingSnapshotInput = {
      ...ownerSnapshot,
      accessStatus: 'warden',
      activeRole: 'warden',
    };
    const noAccessSnapshot: RoutingSnapshotInput = {
      ...ownerSnapshot,
      accessStatus: 'no_access',
      activeRole: null,
    };

    const operationalRoutes = [
      '/reports',
      '/reports/monthly-collection',
      '/reports/pending-rent',
      '/reports/occupancy',
      '/reports/active-tenants',
      '/reports/security-deposits',
    ] as const;

    for (const route of operationalRoutes) {
      assert.equal(evaluateRouteNavigation(route, ownerSnapshot).allowed, true);
      assert.equal(evaluateRouteNavigation(route, wardenSnapshot).allowed, true);
      assert.equal(
        evaluateRouteNavigation(route, noAccessSnapshot).allowed,
        false
      );
    }

    // Audit route remains owner-only
    assert.equal(
      evaluateRouteNavigation('/reports/audit', ownerSnapshot).allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation('/reports/audit', wardenSnapshot).allowed,
      false
    );
    assert.equal(
      evaluateRouteNavigation('/reports/audit', wardenSnapshot).redirectTo,
      APP_ROUTES.HOME
    );

    const ownerPerms = resolveAccessPermissions('owner', {
      id: PROP_1,
      name: 'Sri Sai PG',
      role: 'owner',
      status: 'active',
      ownerUserId: USER_OWNER,
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      membershipId: null,
      membershipStatus: 'active',
      createdAt: '2026-10-01T00:00:00Z',
    });
    const wardenPerms = resolveAccessPermissions('warden', {
      id: PROP_1,
      name: 'Sri Sai PG',
      role: 'warden',
      status: 'active',
      ownerUserId: USER_OWNER,
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      membershipId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      membershipStatus: 'active',
      createdAt: '2026-10-01T00:00:00Z',
    });
    assert.equal(ownerPerms.canViewReports, true);
    assert.equal(ownerPerms.canViewAuditReports, true);
    assert.equal(wardenPerms.canViewReports, true);
    assert.equal(wardenPerms.canViewAuditReports, false);
    assert.equal(
      canAccessAuditHistoryScreen({
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'warden',
        activeProperty: {
          role: 'warden',
          status: 'active',
        },
        canViewAuditReports: wardenPerms.canViewAuditReports,
      }),
      false
    );

    // 45. Stale property response discard in ReportsController
    const prop1Gate = createDeferred<void>();
    const client = makeMockReportsClient(makeSampleDataset(PROP_1), {
      listBuildings: async (propId) => {
        if (propId === PROP_1) {
          await prop1Gate.promise;
        }
        return {
          data: [
            {
              id: BLD_1,
              property_id: propId,
              name: propId === PROP_1 ? 'Prop 1 Block' : 'Prop 2 Block',
              is_active: true,
              created_by: USER_OWNER,
              created_at: '2026-10-01T00:00:00Z',
              updated_at: '2026-10-01T00:00:00Z',
            },
          ],
          error: null,
        };
      },
    });

    const controller = createReportsController({
      resolveClient: () => ({ ok: true, client }),
      getTodayIst: () => '2026-12-07',
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activePropertyName: 'PG One',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const prop1Load = controller.loadReports();

    // Switch immediately to PROP_2 while PROP_1 fetch is pending
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activePropertyName: 'PG Two',
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const prop2Load = controller.loadReports();
    await prop2Load;
    assert.equal(controller.getSnapshot().propertyId, PROP_2);

    // Release delayed PROP_1 response -> must NOT overwrite PROP_2 snapshot
    prop1Gate.resolve();
    await prop1Load;
    assert.equal(controller.getSnapshot().propertyId, PROP_2);
    assert.equal(controller.getSnapshot().role, 'warden');

    // 46. PropertyInvalidationBus refreshes ReportsController & ignores other user/property
    const bus = createPropertyInvalidationBus();
    let fetchCount = 0;
    const invClient = makeMockReportsClient(makeSampleDataset(PROP_1), {
      listBuildings: async (propId) => {
        fetchCount += 1;
        return {
          data: [
            {
              id: BLD_1,
              property_id: propId,
              name: 'Block A',
              is_active: true,
              created_by: USER_OWNER,
              created_at: '2026-10-01T00:00:00Z',
              updated_at: '2026-10-01T00:00:00Z',
            },
          ],
          error: null,
        };
      },
    });
    const invController = createReportsController({
      resolveClient: () => ({ ok: true, client: invClient }),
      getTodayIst: () => '2026-12-07',
    });
    const detach = attachPropertyInvalidationSubscriber({
      bus,
      userId: USER_OWNER,
      propertyId: PROP_1,
      targetDomains: [
        'structure',
        'tenants',
        'stays',
        'agreements',
        'payments',
        'deposits',
        'home',
      ],
      onInvalidate: async () => {
        await invController.refreshLoadedViewsAfterExternalChange();
      },
    });

    try {
      invController.syncAccess({
        userId: USER_OWNER,
        activePropertyId: PROP_1,
        activePropertyName: 'PG One',
        activeRole: 'owner',
        propertyStatus: 'active',
        isAccessResolving: false,
      });
      await invController.loadReports();
      assert.equal(fetchCount, 1);

      bus.publish({
        propertyId: PROP_1,
        userId: USER_OWNER,
        source: 'payments',
        domains: ['payments', 'home'],
        reason: 'confirmed',
      });
      bus.publish({
        propertyId: PROP_2,
        userId: USER_OWNER,
        source: 'deposits',
        domains: ['deposits'],
        reason: 'confirmed',
      });
      bus.publish({
        propertyId: PROP_1,
        userId: USER_WARDEN,
        source: 'stays',
        domains: ['stays'],
        reason: 'confirmed',
      });

      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.equal(fetchCount, 2);
      assert.equal(invController.getSnapshot().loadStatus, 'ready');
    } finally {
      detach();
      invController.dispose();
      controller.dispose();
    }
  });

  it('47. Phase 4 static invariants: zero audit queries in operational reports, no unsafe casts, routes & ReportsProvider wired cleanly', () => {
    const reportsFeatureFiles = [
      'src/features/reports/types.ts',
      'src/features/reports/supabase-client-adapter.ts',
      'src/features/reports/repository.ts',
      'src/features/reports/engine.ts',
      'src/features/reports/csv.ts',
      'src/features/reports/share-core.ts',
      'src/features/reports/share.ts',
      'src/features/reports/reports-controller.ts',
      'src/features/reports/reports-context-core.tsx',
      'src/features/reports/ReportsContext.tsx',
      'src/features/reports/index.ts',
      'src/features/reports/components/ReportCommon.tsx',
    ];
    const operationalReportScreens = [
      'src/app/(app)/reports/index.tsx',
      'src/app/(app)/reports/monthly-collection.tsx',
      'src/app/(app)/reports/pending-rent.tsx',
      'src/app/(app)/reports/occupancy.tsx',
      'src/app/(app)/reports/active-tenants.tsx',
      'src/app/(app)/reports/security-deposits.tsx',
    ];

    for (const relPath of [...reportsFeatureFiles, ...operationalReportScreens]) {
      const content = fs.readFileSync(path.join(WORKSPACE_ROOT, relPath), 'utf8');
      assert.equal(
        content.includes('financial_audit_logs'),
        false,
        `${relPath} must not reference financial_audit_logs`
      );
      assert.equal(
        content.includes('as any'),
        false,
        `${relPath} must not contain 'as any'`
      );
      assert.equal(
        content.includes('as unknown'),
        false,
        `${relPath} must not contain 'as unknown'`
      );
      assert.equal(
        content.includes('@ts-ignore'),
        false,
        `${relPath} must not contain '@ts-ignore'`
      );
      assert.equal(
        content.includes('@ts-expect-error'),
        false,
        `${relPath} must not contain '@ts-expect-error'`
      );
      assert.equal(
        /\bconsole\.(log|warn|error|info|debug)\b/.test(content),
        false,
        `${relPath} must not use console.*`
      );
      assert.equal(content.includes('app_private'), false);
      assert.equal(content.includes('service_role'), false);
      assert.equal(content.includes('window.alert'), false);
      assert.equal(content.includes('window.open'), false);
      assert.equal(
        /\.(insert|update|upsert)\s*\(/.test(content),
        false,
        `${relPath} must remain read-only (no insert/update/upsert)`
      );
      assert.equal(
        /\.delete\s*\(\s*\)/.test(content),
        false,
        `${relPath} must remain read-only (no Supabase delete())`
      );
    }

    const layoutContent = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/app/(app)/_layout.tsx'),
      'utf8'
    );
    assert.ok(layoutContent.includes('<ReportsProvider>'));
    assert.ok(layoutContent.includes('</ReportsProvider>'));
    assert.ok(layoutContent.includes('reports/monthly-collection'));
    assert.ok(layoutContent.includes('reports/pending-rent'));
    assert.ok(layoutContent.includes('reports/occupancy'));
    assert.ok(layoutContent.includes('reports/active-tenants'));
    assert.ok(layoutContent.includes('reports/security-deposits'));
    assert.ok(layoutContent.includes('reports/audit'));

    assert.equal(APP_ROUTES.REPORTS_MONTHLY_COLLECTION, '/reports/monthly-collection');
    assert.equal(APP_ROUTES.REPORTS_PENDING_RENT, '/reports/pending-rent');
    assert.equal(APP_ROUTES.REPORTS_OCCUPANCY, '/reports/occupancy');
    assert.equal(APP_ROUTES.REPORTS_ACTIVE_TENANTS, '/reports/active-tenants');
    assert.equal(APP_ROUTES.REPORTS_SECURITY_DEPOSITS, '/reports/security-deposits');
  });
});
