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
import { createStructureController } from '@/features/structure/structure-controller';
import type { StructureDbClientLike } from '@/features/structure/types';
import { createTenantController } from '@/features/tenants/tenant-controller';
import type { TenantDbClientLike, TenantDbRow } from '@/features/tenants/types';
import { SupabaseConfigurationError } from '@/lib/supabase/types';
import {
  buildAllocateStayRoute,
  buildTenantDetailRoute,
  buildTransferStayRoute,
} from '@/types/navigation';

import {
  getTodayIndianIsoDate,
  getYesterdayIndianIsoDate,
  validateStayIsoDate,
} from '../dates';
import { classifyAndMapStayError } from '../errors';
import {
  buildAllocatableTenantOptions,
  buildAvailableBedOptions,
  fetchStayFinancialPrecheck,
  mapStayRecord,
  resolveStayResultForActiveProperty,
} from '../repository';
import { StayProviderBase, useStays } from '../stay-context-core';
import { createStayController } from '../stay-controller';
import type {
  InsertStayDbPayload,
  StayActiveTenantDbRow,
  StayDbClientLike,
  StayDbRow,
  StayQuerySingleResponse,
  StayRentAgreementPrecheckDbRow,
  StaySecurityDepositPrecheckDbRow,
  TransferStayRpcPayload,
  UpdateStayNotesDbPayload,
  VacateStayDbPayload,
} from '../types';
import {
  isValidUuid,
  normalizeRouteUuidParam,
  normalizeStayNotes,
  validateActiveStayNotesInput,
  validateAllocationInput,
  validateCheckoutInput,
  validateTransferInput,
} from '../validation';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_WARDEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const TENANT_2 = '33333333-3333-4333-8333-333333333332';
const TENANT_ARCHIVED = '33333333-3333-4333-8333-333333333333';
const BED_1 = '44444444-4444-4444-8444-444444444441';
const BED_2 = '44444444-4444-4444-8444-444444444442';
const BED_3_INACTIVE = '44444444-4444-4444-8444-444444444443';
const ROOM_1 = '55555555-5555-4555-8555-555555555551';
const FLOOR_1 = '66666666-6666-4666-8666-666666666661';
const BUILDING_1 = '77777777-7777-4777-8777-777777777771';
const STAY_1 = '88888888-8888-4888-8888-888888888881';
const STAY_2 = '88888888-8888-4888-8888-888888888882';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

function makeStayRow(overrides: Partial<StayDbRow> = {}): StayDbRow {
  return {
    id: STAY_1,
    property_id: PROP_1,
    tenant_id: TENANT_1,
    bed_id: BED_1,
    previous_stay_id: null,
    check_in_date: '2026-10-01',
    check_out_date: null,
    status: 'active',
    notes: null,
    created_by: USER_OWNER,
    closed_by: null,
    created_at: '2026-10-01T10:00:00Z',
    updated_at: '2026-10-01T10:00:00Z',
    ...overrides,
  };
}

function makeTenantRow(
  overrides: Partial<StayActiveTenantDbRow> = {}
): StayActiveTenantDbRow {
  return {
    id: TENANT_1,
    property_id: PROP_1,
    full_name: 'Aarav Sharma',
    phone_e164: '+919876543210',
    status: 'active',
    ...overrides,
  };
}

interface MockStayDbState {
  stays: StayDbRow[];
  tenants: StayActiveTenantDbRow[];
  agreements: (StayRentAgreementPrecheckDbRow & {
    property_id: string;
    stay_id: string;
  })[];
  deposits: (StaySecurityDepositPrecheckDbRow & {
    property_id: string;
    stay_id: string;
  })[];
  insertCalls: InsertStayDbPayload[];
  transferCalls: TransferStayRpcPayload[];
  vacateCalls: VacateStayDbPayload[];
  notesCalls: UpdateStayNotesDbPayload[];
  insertOverride?: (
    payload: InsertStayDbPayload
  ) => Promise<StayQuerySingleResponse<StayDbRow>>;
  transferOverride?: (
    payload: TransferStayRpcPayload
  ) => Promise<StayQuerySingleResponse<string>>;
  vacateOverride?: (
    payload: VacateStayDbPayload
  ) => Promise<StayQuerySingleResponse<StayDbRow>>;
  notesOverride?: (
    payload: UpdateStayNotesDbPayload
  ) => Promise<StayQuerySingleResponse<StayDbRow>>;
  precheckError?: boolean;
}

function createMockStayDb(initial?: Partial<MockStayDbState>): {
  state: MockStayDbState;
  client: StayDbClientLike;
} {
  const state: MockStayDbState = {
    stays: initial?.stays ? [...initial.stays] : [],
    tenants: initial?.tenants
      ? [...initial.tenants]
      : [
          makeTenantRow({ id: TENANT_1, full_name: 'Aarav Sharma' }),
          makeTenantRow({
            id: TENANT_2,
            full_name: 'Meera Nair',
            phone_e164: '+919876543211',
          }),
          makeTenantRow({
            id: TENANT_ARCHIVED,
            full_name: 'Old Resident',
            status: 'archived',
          }),
        ],
    agreements: initial?.agreements ? [...initial.agreements] : [],
    deposits: initial?.deposits ? [...initial.deposits] : [],
    insertCalls: [],
    transferCalls: [],
    vacateCalls: [],
    notesCalls: [],
    insertOverride: initial?.insertOverride,
    transferOverride: initial?.transferOverride,
    vacateOverride: initial?.vacateOverride,
    notesOverride: initial?.notesOverride,
    precheckError: initial?.precheckError,
  };

  let staySeq = 10;

  const client: StayDbClientLike = {
    async getStayById(propertyId, stayId) {
      const found =
        state.stays.find((s) => s.property_id === propertyId && s.id === stayId) ??
        null;
      return { data: found, error: null };
    },
    async listStaysForTenant(propertyId, tenantId) {
      const list = state.stays.filter(
        (s) => s.property_id === propertyId && s.tenant_id === tenantId
      );
      return { data: list, error: null };
    },
    async listActiveStaysForProperty(propertyId) {
      const list = state.stays.filter(
        (s) => s.property_id === propertyId && s.status === 'active'
      );
      return { data: list, error: null };
    },
    async listActiveTenantsForProperty(propertyId) {
      const list = state.tenants.filter(
        (t) => t.property_id === propertyId && t.status === 'active'
      );
      return { data: list, error: null };
    },
    async getTenantSummary(propertyId, tenantId) {
      const found =
        state.tenants.find(
          (t) => t.property_id === propertyId && t.id === tenantId
        ) ?? null;
      return { data: found, error: null };
    },
    async insertStay(payload) {
      state.insertCalls.push(payload);
      if (state.insertOverride) {
        return state.insertOverride(payload);
      }
      staySeq += 1;
      const created = makeStayRow({
        id: `99999999-9999-4999-8999-9999999999${staySeq}`,
        property_id: payload.propertyId,
        tenant_id: payload.tenantId,
        bed_id: payload.bedId,
        check_in_date: payload.checkInDate,
        notes: payload.notes,
        created_by: payload.createdBy,
        status: 'active',
        check_out_date: null,
        closed_by: null,
      });
      state.stays.push(created);
      return { data: created, error: null };
    },
    async transferTenantBed(payload) {
      state.transferCalls.push(payload);
      if (state.transferOverride) {
        return state.transferOverride(payload);
      }
      const existing = state.stays.find(
        (s) => s.id === payload.stayId && s.status === 'active'
      );
      if (!existing) {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Stay is not active',
          },
        };
      }
      existing.status = 'transferred';
      existing.check_out_date = payload.transferDate;
      existing.closed_by = USER_WARDEN;
      existing.updated_at = '2026-10-15T12:00:00Z';

      staySeq += 1;
      const replacementId = `99999999-9999-4999-8999-9999999999${staySeq}`;
      const replacement = makeStayRow({
        id: replacementId,
        property_id: existing.property_id,
        tenant_id: existing.tenant_id,
        bed_id: payload.targetBedId,
        previous_stay_id: existing.id,
        check_in_date: payload.transferDate,
        check_out_date: null,
        status: 'active',
        notes: payload.notes,
        created_by: USER_WARDEN,
      });
      state.stays.push(replacement);
      return { data: replacementId, error: null };
    },
    async vacateStay(payload) {
      state.vacateCalls.push(payload);
      if (state.vacateOverride) {
        return state.vacateOverride(payload);
      }
      const existing = state.stays.find(
        (s) =>
          s.property_id === payload.propertyId &&
          s.id === payload.stayId &&
          s.status === 'active'
      );
      if (!existing) {
        return {
          data: null,
          error: { code: 'PGRST116', message: 'No active stay matched' },
        };
      }
      existing.status = 'vacated';
      existing.check_out_date = payload.checkOutDate;
      existing.closed_by = payload.closedBy;
      if (payload.notes !== undefined) {
        existing.notes = payload.notes;
      }
      existing.updated_at = '2026-10-20T12:00:00Z';
      return { data: existing, error: null };
    },
    async updateActiveStayNotes(payload) {
      state.notesCalls.push(payload);
      if (state.notesOverride) {
        return state.notesOverride(payload);
      }
      const existing = state.stays.find(
        (s) =>
          s.property_id === payload.propertyId &&
          s.id === payload.stayId &&
          s.status === 'active'
      );
      if (!existing) {
        return {
          data: null,
          error: { code: 'PGRST116', message: 'No active stay matched' },
        };
      }
      existing.notes = payload.notes;
      existing.updated_at = '2026-10-12T12:00:00Z';
      return { data: existing, error: null };
    },
    async getStayFinancialPrecheck(propertyId, stayId) {
      if (state.precheckError) {
        return {
          agreements: { data: null, error: { message: 'Permission denied', code: '42501' } },
          deposit: { data: null, error: null },
        };
      }
      return {
        agreements: {
          data: state.agreements.filter(
            (a) => a.property_id === propertyId && a.stay_id === stayId
          ),
          error: null,
        },
        deposit: {
          data:
            state.deposits.find(
              (d) => d.property_id === propertyId && d.stay_id === stayId
            ) ?? null,
          error: null,
        },
      };
    },
  };

  return { state, client };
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

describe('Stage 10B — Tenant Allocation, Bed Transfer, Checkout & Active Stay Management', () => {
  it('1. Validates Indian IST dates cleanly across midnight boundaries and rejects future/invalid/pre-checkin dates', () => {
    // 2026-10-10T18:29:59Z -> 2026-10-10 23:59:59 IST
    assert.equal(
      getTodayIndianIsoDate(new Date('2026-10-10T18:29:59Z')),
      '2026-10-10'
    );
    // 2026-10-10T18:30:00Z -> 2026-10-11 00:00:00 IST
    assert.equal(
      getTodayIndianIsoDate(new Date('2026-10-10T18:30:00Z')),
      '2026-10-11'
    );
    assert.equal(
      getYesterdayIndianIsoDate(new Date('2026-10-10T18:30:00Z')),
      '2026-10-10'
    );

    assert.deepEqual(
      validateStayIsoDate({
        rawDate: '2026-10-11',
        fieldLabel: 'Check-in date',
        todayIst: '2026-10-11',
      }),
      { ok: true, date: '2026-10-11' }
    );

    assert.equal(
      validateStayIsoDate({
        rawDate: '2026-10-12',
        fieldLabel: 'Check-in date',
        todayIst: '2026-10-11',
      }).ok,
      false
    );
    assert.equal(
      validateStayIsoDate({
        rawDate: '2026-02-30',
        fieldLabel: 'Check-in date',
        todayIst: '2026-10-11',
      }).ok,
      false
    );
    assert.equal(
      validateStayIsoDate({
        rawDate: '2026-09-30',
        fieldLabel: 'Transfer date',
        todayIst: '2026-10-11',
        minDate: '2026-10-01',
        minDateLabel: 'check-in date (2026-10-01)',
      }).ok,
      false
    );
    assert.equal(
      validateStayIsoDate({
        rawDate: '2026-10-01',
        fieldLabel: 'Transfer date',
        todayIst: '2026-10-11',
        minDate: '2026-10-01',
        minDateLabel: 'check-in date (2026-10-01)',
      }).ok,
      true
    );
  });

  it('2. Normalizes stay notes (trims, collapses whitespace-only to null, enforces 1000 char cap) and UUID params', () => {
    assert.deepEqual(normalizeStayNotes(null), { ok: true, notes: null });
    assert.deepEqual(normalizeStayNotes(undefined), { ok: true, notes: null });
    assert.deepEqual(normalizeStayNotes('   \n\t  '), { ok: true, notes: null });
    assert.deepEqual(normalizeStayNotes('  Corner bed near window  '), {
      ok: true,
      notes: 'Corner bed near window',
    });
    assert.equal(normalizeStayNotes('a'.repeat(1001)).ok, false);

    assert.equal(isValidUuid(TENANT_1), true);
    assert.equal(isValidUuid('not-a-uuid'), false);
    assert.deepEqual(normalizeRouteUuidParam(['  ' + BED_1 + '  ']), {
      provided: true,
      valid: true,
      value: BED_1,
    });
    assert.deepEqual(normalizeRouteUuidParam('bad-param'), {
      provided: true,
      valid: false,
      value: 'bad-param',
    });
    assert.deepEqual(normalizeRouteUuidParam(undefined), {
      provided: false,
      valid: false,
      value: '',
    });

    const allocHref = String(
      buildAllocateStayRoute({ tenantId: TENANT_1, bedId: BED_1 })
    );
    assert.equal(allocHref.includes(TENANT_1), true);
    assert.equal(allocHref.includes(BED_1), true);
    assert.equal(allocHref.includes('Sharma'), false);

    const transferHref = String(buildTransferStayRoute(STAY_1));
    assert.equal(transferHref, `/stays/transfer?stayId=${STAY_1}`);
  });

  it('3. Validates allocation, transfer, checkout, and active-stay notes preconditions', () => {
    const validBed = {
      bedId: BED_2,
      bedLabel: 'Bed 2',
      roomId: ROOM_1,
      roomLabel: '101',
      floorId: FLOOR_1,
      floorLabel: 'First Floor',
      buildingId: BUILDING_1,
      buildingName: 'Block A',
      locationLabel: 'Block A · First Floor · Room 101 · Bed 2',
    };

    const archivedAlloc = validateAllocationInput(
      { tenantId: TENANT_ARCHIVED, bedId: BED_2, checkInDate: '2026-10-10' },
      { todayIst: '2026-10-10', tenantStatus: 'archived', selectedBedOption: validBed, bedChecked: true }
    );
    assert.equal(archivedAlloc.isValid, false);

    const alreadyActiveAlloc = validateAllocationInput(
      { tenantId: TENANT_1, bedId: BED_2, checkInDate: '2026-10-10' },
      {
        todayIst: '2026-10-10',
        tenantStatus: 'active',
        tenantHasActiveStay: true,
        selectedBedOption: validBed,
        bedChecked: true,
      }
    );
    assert.equal(alreadyActiveAlloc.isValid, false);

    const sameBedTransfer = validateTransferInput(
      { stayId: STAY_1, targetBedId: BED_1, transferDate: '2026-10-10' },
      { id: STAY_1, bedId: BED_1, checkInDate: '2026-10-01', status: 'active' },
      { todayIst: '2026-10-10' }
    );
    assert.equal(sameBedTransfer.isValid, false);

    const closedTransfer = validateTransferInput(
      { stayId: STAY_1, targetBedId: BED_2, transferDate: '2026-10-10' },
      { id: STAY_1, bedId: BED_1, checkInDate: '2026-10-01', status: 'vacated' },
      { todayIst: '2026-10-10', selectedBedOption: validBed, bedChecked: true }
    );
    assert.equal(closedTransfer.isValid, false);

    const checkoutWithUnchangedNotes = validateCheckoutInput(
      { stayId: STAY_1, checkOutDate: '2026-10-10', updateNotes: false },
      { id: STAY_1, checkInDate: '2026-10-01', status: 'active' },
      { todayIst: '2026-10-10' }
    );
    assert.equal(checkoutWithUnchangedNotes.isValid, true);
    if (checkoutWithUnchangedNotes.isValid) {
      assert.equal('notes' in checkoutWithUnchangedNotes.value, false);
    }

    const notesClosed = validateActiveStayNotesInput(
      { stayId: STAY_1, notes: 'Updated' },
      { id: STAY_1, status: 'transferred' }
    );
    assert.equal(notesClosed.isValid, false);
  });

  it('4. Builds available beds & allocatable tenants strictly scoped to active property and verified occupancy', () => {
    const emptyWhenUnverified = buildAvailableBedOptions({
      propertyId: PROP_1,
      buildings: [
        { id: BUILDING_1, propertyId: PROP_1, name: 'Block A', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      floors: [
        { id: FLOOR_1, propertyId: PROP_1, buildingId: BUILDING_1, floorLabel: '1st Floor', sortOrder: 1, isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      rooms: [
        { id: ROOM_1, propertyId: PROP_1, floorId: FLOOR_1, roomLabel: '101', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      beds: [
        { id: BED_1, propertyId: PROP_1, roomId: ROOM_1, bedLabel: 'Bed 1', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
        { id: BED_2, propertyId: PROP_1, roomId: ROOM_1, bedLabel: 'Bed 2', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      activeStays: [],
      occupancyStatus: 'unavailable',
    });
    assert.equal(emptyWhenUnverified.length, 0);

    const available = buildAvailableBedOptions({
      propertyId: PROP_1,
      buildings: [
        { id: BUILDING_1, propertyId: PROP_1, name: 'Block A', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
        { id: 'other-b', propertyId: PROP_2, name: 'Other Prop', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      floors: [
        { id: FLOOR_1, propertyId: PROP_1, buildingId: BUILDING_1, floorLabel: '1st Floor', sortOrder: 1, isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      rooms: [
        { id: ROOM_1, propertyId: PROP_1, floorId: FLOOR_1, roomLabel: '101', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      beds: [
        { id: BED_1, propertyId: PROP_1, roomId: ROOM_1, bedLabel: 'Bed 1', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
        { id: BED_2, propertyId: PROP_1, roomId: ROOM_1, bedLabel: 'Bed 2', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
        { id: BED_3_INACTIVE, propertyId: PROP_1, roomId: ROOM_1, bedLabel: 'Bed 3', isActive: false, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      activeStays: [
        {
          stayId: STAY_1,
          propertyId: PROP_1,
          bedId: BED_1,
          tenantId: TENANT_1,
          tenantName: 'Aarav Sharma',
          tenantPhoneE164: '+919876543210',
          checkInDate: '2026-10-01',
          status: 'active',
          tenantStatus: 'active',
        },
      ],
      occupancyStatus: 'ready',
    });

    assert.equal(available.length, 1);
    assert.equal(available[0]?.bedId, BED_2);

    const excludedCurrent = buildAvailableBedOptions({
      propertyId: PROP_1,
      buildings: [
        { id: BUILDING_1, propertyId: PROP_1, name: 'Block A', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      floors: [
        { id: FLOOR_1, propertyId: PROP_1, buildingId: BUILDING_1, floorLabel: '1st Floor', sortOrder: 1, isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      rooms: [
        { id: ROOM_1, propertyId: PROP_1, floorId: FLOOR_1, roomLabel: '101', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      beds: [
        { id: BED_2, propertyId: PROP_1, roomId: ROOM_1, bedLabel: 'Bed 2', isActive: true, createdBy: USER_OWNER, createdAt: '', updatedAt: '' },
      ],
      activeStays: [],
      occupancyStatus: 'ready',
      excludeBedId: BED_2,
    });
    assert.equal(excludedCurrent.length, 0);

    const allocatable = buildAllocatableTenantOptions({
      propertyId: PROP_1,
      activeTenants: [
        makeTenantRow({ id: TENANT_1, full_name: 'Allocated Resident' }),
        makeTenantRow({ id: TENANT_2, full_name: 'Unallocated Resident' }),
        makeTenantRow({ id: TENANT_ARCHIVED, status: 'archived', full_name: 'Archived Resident' }),
      ],
      activeStays: [makeStayRow({ tenant_id: TENANT_1, status: 'active' })],
    });
    assert.deepEqual(
      allocatable.map((t) => t.id),
      [TENANT_2]
    );
  });

  it('5. Executes direct insert allocation, atomic transfer RPC, checkout vacate update, and active-stay notes update with dual Structure + Tenant refresh', async () => {
    const db = createMockStayDb({
      stays: [
        makeStayRow({
          id: STAY_1,
          tenant_id: TENANT_1,
          bed_id: BED_1,
          check_in_date: '2026-10-01',
          notes: 'Initial note',
          status: 'active',
        }),
      ],
    });

    // Wire real StructureController and TenantController alongside StayController
    const structureDb: StructureDbClientLike = {
      async listBuildings() {
        return {
          data: [{ id: BUILDING_1, property_id: PROP_1, name: 'Block A', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' }],
          error: null,
        };
      },
      async listFloors() {
        return {
          data: [{ id: FLOOR_1, property_id: PROP_1, building_id: BUILDING_1, floor_label: 'First Floor', sort_order: 1, is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' }],
          error: null,
        };
      },
      async listRooms() {
        return {
          data: [{ id: ROOM_1, property_id: PROP_1, floor_id: FLOOR_1, room_label: '101', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' }],
          error: null,
        };
      },
      async listBeds() {
        return {
          data: [
            { id: BED_1, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 1', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' },
            { id: BED_2, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 2', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' },
          ],
          error: null,
        };
      },
      async listActiveStays() {
        return {
          data: db.state.stays
            .filter((s) => s.status === 'active')
            .map((s) => ({
              id: s.id,
              property_id: s.property_id,
              bed_id: s.bed_id,
              tenant_id: s.tenant_id,
              check_in_date: s.check_in_date,
              status: 'active' as const,
            })),
          error: null,
        };
      },
      async listTenantsByIds(_pid, ids) {
        return {
          data: db.state.tenants
            .filter((t) => ids.includes(t.id))
            .map((t) => ({
              id: t.id,
              property_id: t.property_id,
              full_name: t.full_name,
              phone_e164: t.phone_e164,
              status: t.status,
            })),
          error: null,
        };
      },
      async createBuilding() { return { data: null, error: null }; },
      async updateBuilding() { return { data: null, error: null }; },
      async createFloor() { return { data: null, error: null }; },
      async updateFloor() { return { data: null, error: null }; },
      async createRoom() { return { data: null, error: null }; },
      async updateRoom() { return { data: null, error: null }; },
      async createBeds() { return { data: null, error: null }; },
      async updateBed() { return { data: null, error: null }; },
    };

    const tenantDb: TenantDbClientLike = {
      async listTenantsPage() {
        return {
          data: db.state.tenants.map(
            (t): TenantDbRow => ({
              id: t.id,
              property_id: t.property_id,
              full_name: t.full_name,
              phone_e164: t.phone_e164,
              alternate_phone_e164: null,
              emergency_contact_name: null,
              emergency_contact_phone_e164: null,
              notes: null,
              status: t.status,
              created_by: USER_OWNER,
              created_at: '2026-10-01T00:00:00Z',
              updated_at: '2026-10-01T00:00:00Z',
            })
          ),
          error: null,
        };
      },
      async getTenantById(pid, tid) {
        const t = db.state.tenants.find((x) => x.property_id === pid && x.id === tid);
        if (!t) return { data: null, error: null };
        return {
          data: {
            id: t.id,
            property_id: t.property_id,
            full_name: t.full_name,
            phone_e164: t.phone_e164,
            alternate_phone_e164: null,
            emergency_contact_name: null,
            emergency_contact_phone_e164: null,
            notes: null,
            status: t.status,
            created_by: USER_OWNER,
            created_at: '2026-10-01T00:00:00Z',
            updated_at: '2026-10-01T00:00:00Z',
          },
          error: null,
        };
      },
      async listActiveStaysForProperty(pid) {
        return {
          data: db.state.stays.filter((s) => s.property_id === pid && s.status === 'active'),
          error: null,
        };
      },
      async listStaysForTenant(pid, tid) {
        return {
          data: db.state.stays.filter((s) => s.property_id === pid && s.tenant_id === tid),
          error: null,
        };
      },
      async listBedLocations(pid, bedIds) {
        const allBeds = [
          { id: BED_1, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 1' },
          { id: BED_2, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 2' },
        ];
        return {
          data: allBeds
            .filter((b) => b.property_id === pid && bedIds.includes(b.id))
            .map((bed) => ({
              bed,
              room: { id: ROOM_1, property_id: PROP_1, floor_id: FLOOR_1, room_label: '101' },
              floor: { id: FLOOR_1, property_id: PROP_1, building_id: BUILDING_1, floor_label: 'First Floor' },
              building: { id: BUILDING_1, property_id: PROP_1, name: 'Block A' },
            })),
          error: null,
        };
      },
      async createTenant() { return { data: null, error: null }; },
      async updateTenant() { return { data: null, error: null }; },
    };

    const structureCtrl = createStructureController({
      resolveClient: () => ({ ok: true, client: structureDb }),
    });
    const tenantCtrl = createTenantController({
      resolveClient: () => ({ ok: true, client: tenantDb }),
    });
    const stayCtrl = createStayController({
      resolveClient: () => ({ ok: true, client: db.client }),
      getTodayIst: () => '2026-10-20',
      onStaysChanged: async () => {
        await Promise.all([
          structureCtrl.refreshStructure(),
          tenantCtrl.refreshDirectory(),
          tenantCtrl.refreshTenantDetail(),
        ]);
      },
    });

    const wardenAccess = {
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden' as const,
      propertyStatus: 'active' as const,
      isAccessResolving: false,
    };
    structureCtrl.syncAccess(wardenAccess);
    tenantCtrl.syncAccess(wardenAccess);
    stayCtrl.syncAccess(wardenAccess);
    await flushMicrotasks();
    await tenantCtrl.loadTenantDetail(TENANT_1);

    // 5a. Update active stay notes (whitespace collapses to null? test normal update & clear)
    const notesRes = await stayCtrl.updateActiveStayNotes(
      { stayId: STAY_1, notes: '  Top bunk allocated  ' },
      { id: STAY_1, status: 'active' }
    );
    assert.equal(notesRes.ok, true);
    assert.equal(db.state.notesCalls[0]?.notes, 'Top bunk allocated');
    assert.equal(tenantCtrl.getSnapshot().detail.activeStay?.notes, 'Top bunk allocated');

    // 5b. Transfer Tenant 1 from Bed 1 -> Bed 2 via atomic RPC (whitespace notes -> null!)
    const bed2Option = {
      bedId: BED_2,
      bedLabel: 'Bed 2',
      roomId: ROOM_1,
      roomLabel: '101',
      floorId: FLOOR_1,
      floorLabel: 'First Floor',
      buildingId: BUILDING_1,
      buildingName: 'Block A',
      locationLabel: 'Block A · First Floor · Room 101 · Bed 2',
    };
    const currentStay = db.state.stays.find((s) => s.id === STAY_1)!;
    const transferRes = await stayCtrl.transferTenant(
      {
        stayId: STAY_1,
        targetBedId: BED_2,
        transferDate: '2026-10-15',
        notes: '   ',
      },
      {
        id: currentStay.id,
        propertyId: currentStay.property_id,
        tenantId: currentStay.tenant_id,
        bedId: currentStay.bed_id,
        previousStayId: currentStay.previous_stay_id,
        checkInDate: currentStay.check_in_date,
        checkOutDate: currentStay.check_out_date,
        status: currentStay.status,
        notes: currentStay.notes,
        createdBy: currentStay.created_by,
        closedBy: currentStay.closed_by,
        createdAt: currentStay.created_at,
        updatedAt: currentStay.updated_at,
      },
      { selectedBedOption: bed2Option, bedChecked: true }
    );
    assert.equal(transferRes.ok, true);
    assert.equal(db.state.transferCalls[0]?.notes, null);
    assert.equal(structureCtrl.getSnapshot().activeStays[0]?.bedId, BED_2);
    assert.equal(tenantCtrl.getSnapshot().detail.activeStay?.bedId, BED_2);

    // 5c. Allocate Tenant 2 to now-vacant Bed 1
    const bed1Option = { ...bed2Option, bedId: BED_1, bedLabel: 'Bed 1' };
    const allocRes = await stayCtrl.allocateTenant(
      {
        tenantId: TENANT_2,
        bedId: BED_1,
        checkInDate: '2026-10-16',
        notes: '   New joiner  ',
      },
      {
        tenantStatus: 'active',
        tenantHasActiveStay: false,
        selectedBedOption: bed1Option,
        bedChecked: true,
      }
    );
    assert.equal(allocRes.ok, true);
    assert.equal(db.state.insertCalls[0]?.createdBy, USER_WARDEN);
    assert.equal(db.state.insertCalls[0]?.notes, 'New joiner');
    assert.equal(structureCtrl.getSnapshot().activeStays.length, 2);

    // 5d. Checkout Tenant 2's stay
    assert.ok(allocRes.ok);
    const vacateRes = await stayCtrl.vacateStay(
      {
        stayId: allocRes.data.id,
        checkOutDate: '2026-10-20',
        updateNotes: false,
      },
      allocRes.data
    );
    assert.equal(vacateRes.ok, true);
    assert.equal(db.state.vacateCalls[0]?.closedBy, USER_WARDEN);
    assert.equal('notes' in (db.state.vacateCalls[0] ?? {}), false);
    assert.equal(structureCtrl.getSnapshot().activeStays.length, 1);

    structureCtrl.dispose();
    tenantCtrl.dispose();
    stayCtrl.dispose();
  });

  it('6. Maps PostgreSQL conflict, check constraint, serialization, permission, relationship, and unknown errors safely without PII', () => {
    const bedDup = classifyAndMapStayError(
      {
        code: '23505',
        message: 'duplicate key violates unique constraint "tenant_stays_one_active_per_bed_uidx"',
      },
      'allocate'
    );
    assert.equal(bedDup.category, 'bed_occupied');

    const tenantDup = classifyAndMapStayError(
      {
        code: '23505',
        message: 'duplicate key violates unique constraint "tenant_stays_one_active_per_tenant_uidx"',
      },
      'allocate'
    );
    assert.equal(tenantDup.category, 'tenant_already_active');

    const agreementErr = classifyAndMapStayError(
      {
        code: '23514',
        message: 'Check-out date cannot precede linked rent agreement start_date',
      },
      'vacate'
    );
    assert.equal(agreementErr.category, 'agreement_conflict');

    const inactiveErr = classifyAndMapStayError(
      { code: '23514', message: 'Target bed is inactive' },
      'transfer'
    );
    assert.equal(inactiveErr.category, 'inactive_target');

    const staleStayErr = classifyAndMapStayError(
      { code: '23514', message: 'Stay is no longer active' },
      'transfer'
    );
    assert.equal(staleStayErr.category, 'stale_stay');

    const serializationErr = classifyAndMapStayError(
      { code: '40001', message: 'could not serialize access due to concurrent update' },
      'transfer'
    );
    assert.equal(serializationErr.category, 'concurrency');

    const permErr = classifyAndMapStayError(
      { code: '42501', message: 'permission denied for Aarav +919876543210' },
      'allocate'
    );
    assert.equal(permErr.category, 'permission');
    assert.equal(permErr.message.includes('9876543210'), false);

    const relErr = classifyAndMapStayError(
      { code: '23503', message: 'foreign key violation' },
      'allocate'
    );
    assert.equal(relErr.category, 'relationship');
  });

  it('7. Prevents duplicate submissions via mutex, cancels stale property-switch mutations, and reconciles ambiguous network errors without blind retries', async () => {
    const deferred = createDeferred<StayQuerySingleResponse<StayDbRow>>();
    let staysChangedCalls = 0;

    const db = createMockStayDb({
      insertOverride: () => deferred.promise,
    });

    const controller = createStayController({
      resolveClient: () => ({ ok: true, client: db.client }),
      getTodayIst: () => '2026-10-15',
      onStaysChanged: async () => {
        staysChangedCalls += 1;
      },
    });
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const bed1Option = {
      bedId: BED_1,
      bedLabel: 'Bed 1',
      roomId: ROOM_1,
      roomLabel: '101',
      floorId: FLOOR_1,
      floorLabel: 'First Floor',
      buildingId: BUILDING_1,
      buildingName: 'Block A',
      locationLabel: 'Block A · First Floor · Room 101 · Bed 1',
    };

    const p1 = controller.allocateTenant(
      { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-10' },
      { tenantStatus: 'active', tenantHasActiveStay: false, selectedBedOption: bed1Option, bedChecked: true }
    );
    const p2 = controller.allocateTenant(
      { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-10' },
      { tenantStatus: 'active', tenantHasActiveStay: false, selectedBedOption: bed1Option, bedChecked: true }
    );

    const r2 = await p2;
    assert.equal(r2.ok, false);
    if (!r2.ok) {
      assert.equal(r2.outcome, 'rejected_in_flight');
    }
    assert.equal(db.state.insertCalls.length, 1);

    // Simulate backend committing despite ambiguous network error on response
    const committedRow = makeStayRow({
      id: STAY_2,
      property_id: PROP_1,
      tenant_id: TENANT_1,
      bed_id: BED_1,
      check_in_date: '2026-10-10',
      status: 'active',
    });
    db.state.stays.push(committedRow);
    deferred.resolve({
      data: null,
      error: { message: 'TypeError: Failed to fetch' },
    });

    const r1 = await p1;
    assert.equal(r1.ok, true);
    if (r1.ok) {
      assert.equal(r1.reconciled, true);
      assert.equal(r1.data.id, STAY_2);
    }
    // Must NEVER blind-retry insertStay
    assert.equal(db.state.insertCalls.length, 1);
    assert.equal(staysChangedCalls, 1);

    // Property switch cancels stale in-flight mutation cleanly
    const deferred2 = createDeferred<StayQuerySingleResponse<StayDbRow>>();
    db.state.insertOverride = () => deferred2.promise;
    const pStale = controller.allocateTenant(
      { tenantId: TENANT_2, bedId: BED_2, checkInDate: '2026-10-10' },
      {
        tenantStatus: 'active',
        tenantHasActiveStay: false,
        selectedBedOption: { ...bed1Option, bedId: BED_2 },
        bedChecked: true,
      }
    );
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    deferred2.resolve({ data: makeStayRow({ property_id: PROP_1 }), error: null });
    const staleRes = await pStale;
    assert.equal(staleRes.ok, false);
    assert.equal(staysChangedCalls, 1);

    controller.dispose();
  });

  it('8. Financial precheck degrades cleanly on unavailable error without blocking stay checkout', async () => {
    const okDb = createMockStayDb({
      agreements: [
        {
          id: 'agr-1',
          property_id: PROP_1,
          stay_id: STAY_1,
          status: 'active',
          start_date: '2026-10-05',
          end_date: null,
        },
      ],
      deposits: [
        {
          id: 'dep-1',
          property_id: PROP_1,
          stay_id: STAY_1,
          status: 'open',
        },
      ],
    });

    const readyPrecheck = await fetchStayFinancialPrecheck(
      okDb.client,
      PROP_1,
      STAY_1
    );
    assert.equal(readyPrecheck.status, 'ready');
    assert.equal(readyPrecheck.agreements.length, 1);
    assert.equal(readyPrecheck.deposit?.status, 'open');

    const failDb = createMockStayDb({ precheckError: true });
    const unavailablePrecheck = await fetchStayFinancialPrecheck(
      failDb.client,
      PROP_1,
      STAY_1
    );
    assert.deepEqual(unavailablePrecheck, {
      status: 'unavailable',
      agreements: [],
      deposit: null,
    });
  });

  it('9. Enforces Stage 10 route guards, SSR-safe StayProviderBase, and mandatory UI/security boundaries', () => {
    const ownerAlloc = evaluateRouteNavigation('/stays/allocate', makeRoutingInput());
    assert.equal(ownerAlloc.allowed, true);
    const wardenAlloc = evaluateRouteNavigation(
      '/stays/allocate',
      makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
    );
    assert.equal(wardenAlloc.allowed, true);
    const wardenTransfer = evaluateRouteNavigation(
      '/stays/transfer',
      makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
    );
    assert.equal(wardenTransfer.allowed, true);

    const noAccessTransfer = evaluateRouteNavigation(
      '/stays/transfer',
      makeRoutingInput({ accessStatus: 'no_access', activeRole: null })
    );
    assert.equal(noAccessTransfer.allowed, false);
    assert.equal(noAccessTransfer.redirectTo, '/no-access');

    function Probe() {
      const { propertyId, isMutating } = useStays();
      return React.createElement(
        'span',
        null,
        `stay-probe:${propertyId ?? 'none'}:${isMutating}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        StayProviderBase,
        {
          access: {
            userId: USER_OWNER,
            activePropertyId: PROP_1,
            activeRole: 'owner',
            propertyStatus: 'active',
            isAccessResolving: false,
          },
          resolveClient: () => ({
            ok: false as const,
            error: new SupabaseConfigurationError('missing', [
              {
                code: 'MISSING_SUPABASE_URL',
                variable: 'EXPO_PUBLIC_SUPABASE_URL',
                message: 'missing',
              },
            ]),
            message: 'missing',
          }),
        },
        React.createElement(Probe)
      )
    );
    assert.match(html, /stay-probe:none:false/);

    // Verify source structure & safety constraints across Stage 10 files
    const rootDir = process.cwd();
    const stage10Files = [
      'src/features/stays/types.ts',
      'src/features/stays/dates.ts',
      'src/features/stays/validation.ts',
      'src/features/stays/errors.ts',
      'src/features/stays/supabase-client-adapter.ts',
      'src/features/stays/repository.ts',
      'src/features/stays/stay-controller.ts',
      'src/features/stays/stay-context-core.tsx',
      'src/features/stays/StayContext.tsx',
      'src/features/stays/components/StayDateField.tsx',
      'src/features/stays/components/StayNotesModal.tsx',
      'src/features/stays/components/StayCheckoutModal.tsx',
      'src/features/stays/index.ts',
      'src/app/(app)/stays/allocate.tsx',
      'src/app/(app)/stays/transfer.tsx',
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

    for (const relPath of stage10Files) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      for (const pattern of forbiddenPatterns) {
        assert.equal(
          pattern.test(content),
          false,
          `Forbidden pattern ${pattern.source} matched in ${relPath}`
        );
      }
    }

    const checkoutModalSource = fs.readFileSync(
      path.join(rootDir, 'src/features/stays/components/StayCheckoutModal.tsx'),
      'utf8'
    );
    assert.match(checkoutModalSource, /Important Financial & Stay Consequences/);
    assert.match(checkoutModalSource, /automatically settle deposits/);
    assert.match(checkoutModalSource, /Confirm Checkout/);

    const roomScreenSource = fs.readFileSync(
      path.join(rootDir, 'src/app/(app)/structure/room/[roomId].tsx'),
      'utf8'
    );
    assert.match(roomScreenSource, /canManageTenants/);
    assert.match(roomScreenSource, /Assign Tenant/);
    assert.match(roomScreenSource, /View Resident/);
    assert.match(roomScreenSource, /Transfer/);

    const appLayoutSource = fs.readFileSync(
      path.join(rootDir, 'src/app/(app)/_layout.tsx'),
      'utf8'
    );
    assert.match(appLayoutSource, /StayProvider/);
    assert.match(appLayoutSource, /stays\/allocate/);
    assert.match(appLayoutSource, /stays\/transfer/);
    assert.equal(
      fs.existsSync(path.join(rootDir, 'src/app/%28app%29')),
      false
    );

    const tenantScreenSource = fs.readFileSync(
      path.join(rootDir, 'src/app/(app)/tenants/[tenantId].tsx'),
      'utf8'
    );
    assert.match(tenantScreenSource, /Allocate Bed/);
    assert.match(tenantScreenSource, /Transfer Bed/);
    assert.match(tenantScreenSource, /Edit Notes/);
    assert.match(tenantScreenSource, /Check Out/);
    assert.match(tenantScreenSource, /StayCheckoutModal/);
    assert.match(tenantScreenSource, /StayNotesModal/);
    assert.equal(
      buildTenantDetailRoute(TENANT_1),
      `/tenants/${TENANT_1}`
    );
  });

  it('10. Verifies owner/warden/no-access permissions, archived-property fail-closed controller, transfer/vacate/notes ambiguous recovery without blind retries, and adapter query contract', async () => {
    // 10a. Permissions matrix & archived property fail-closed checks
    const ownerPerms = resolveAccessPermissions('owner', {
      id: PROP_1,
      name: 'Active PG',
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
    assert.equal(ownerPerms.canManageTenants, true);
    assert.equal(ownerPerms.canManagePayments, true);
    assert.equal(ownerPerms.canManageRooms, true);

    const wardenPerms = resolveAccessPermissions('warden', {
      id: PROP_1,
      name: 'Active PG',
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      ownerUserId: USER_OWNER,
      membershipId: 'mem-1',
      membershipStatus: 'active',
      createdAt: '2026-10-01T00:00:00Z',
      status: 'active',
      role: 'warden',
    });
    assert.equal(wardenPerms.canManageTenants, true);
    assert.equal(wardenPerms.canManagePayments, false);
    assert.equal(wardenPerms.canManageRooms, false);

    const noAccessPerms = resolveAccessPermissions('no_access', null);
    assert.equal(noAccessPerms.canManageTenants, false);

    const db = createMockStayDb({
      stays: [
        makeStayRow({
          id: STAY_1,
          property_id: PROP_1,
          tenant_id: TENANT_1,
          bed_id: BED_1,
          check_in_date: '2026-10-01',
          notes: 'Initial note',
          status: 'active',
        }),
      ],
    });

    const controller = createStayController({
      resolveClient: () => ({ ok: true, client: db.client }),
      getTodayIst: () => '2026-10-20',
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });
    const archivedUpdate = await controller.updateActiveStayNotes(
      { stayId: STAY_1, notes: 'Blocked' },
      { id: STAY_1, status: 'active' }
    );
    assert.equal(archivedUpdate.ok, false);
    assert.equal(db.state.notesCalls.length, 0);

    // Switch back to active warden access
    controller.syncAccess({
      userId: USER_WARDEN,
      activePropertyId: PROP_1,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    // 10b. Ambiguous network error during updateActiveStayNotes when DB DID NOT apply change -> fails ambiguous, no blind retry
    db.state.notesOverride = async () => ({
      data: null,
      error: { message: 'Network request failed' },
    });
    const ambiguousNotes = await controller.updateActiveStayNotes(
      { stayId: STAY_1, notes: 'Unapplied note' },
      { id: STAY_1, status: 'active' }
    );
    assert.equal(ambiguousNotes.ok, false);
    if (!ambiguousNotes.ok) {
      assert.equal(ambiguousNotes.outcome, 'ambiguous');
    }
    assert.equal(db.state.notesCalls.length, 1);

    // 10c. Ambiguous network error during transferTenant when backend DID commit -> reconciles cleanly, no blind retry
    const bed2Option = {
      bedId: BED_2,
      bedLabel: 'Bed 2',
      roomId: ROOM_1,
      roomLabel: '101',
      floorId: FLOOR_1,
      floorLabel: 'First Floor',
      buildingId: BUILDING_1,
      buildingName: 'Block A',
      locationLabel: 'Block A · First Floor · Room 101 · Bed 2',
    };
    const origStay = makeStayRow({
      id: STAY_1,
      property_id: PROP_1,
      tenant_id: TENANT_1,
      bed_id: BED_1,
      check_in_date: '2026-10-01',
      status: 'active',
    });
    const origRecord = {
      id: origStay.id,
      propertyId: origStay.property_id,
      tenantId: origStay.tenant_id,
      bedId: origStay.bed_id,
      previousStayId: origStay.previous_stay_id,
      checkInDate: origStay.check_in_date,
      checkOutDate: origStay.check_out_date,
      status: origStay.status,
      notes: origStay.notes,
      createdBy: origStay.created_by,
      closedBy: origStay.closed_by,
      createdAt: origStay.created_at,
      updatedAt: origStay.updated_at,
    };
    db.state.transferOverride = async (payload) => {
      db.state.stays[0]!.status = 'transferred';
      db.state.stays[0]!.check_out_date = payload.transferDate;
      db.state.stays.push(
        makeStayRow({
          id: STAY_2,
          property_id: PROP_1,
          tenant_id: TENANT_1,
          bed_id: payload.targetBedId,
          previous_stay_id: payload.stayId,
          check_in_date: payload.transferDate,
          status: 'active',
          notes: payload.notes,
        })
      );
      return { data: null, error: { message: 'Failed to fetch' } };
    };
    const reconciledTransfer = await controller.transferTenant(
      {
        stayId: STAY_1,
        targetBedId: BED_2,
        transferDate: '2026-10-15',
        notes: 'Moved room',
      },
      origRecord,
      { selectedBedOption: bed2Option, bedChecked: true }
    );
    assert.equal(reconciledTransfer.ok, true);
    if (reconciledTransfer.ok) {
      assert.equal(reconciledTransfer.reconciled, true);
      assert.equal(reconciledTransfer.data.id, STAY_2);
    }
    assert.equal(db.state.transferCalls.length, 1);

    // 10d. Ambiguous network error during vacateStay when backend DID commit -> reconciles cleanly, no blind retry
    assert.ok(reconciledTransfer.ok);
    db.state.vacateOverride = async (payload) => {
      const target = db.state.stays.find((s) => s.id === payload.stayId)!;
      target.status = 'vacated';
      target.check_out_date = payload.checkOutDate;
      target.closed_by = payload.closedBy;
      return { data: null, error: { status: 504, message: 'Gateway timeout' } };
    };
    const reconciledVacate = await controller.vacateStay(
      {
        stayId: STAY_2,
        checkOutDate: '2026-10-20',
        updateNotes: false,
      },
      reconciledTransfer.data
    );
    assert.equal(reconciledVacate.ok, true);
    if (reconciledVacate.ok) {
      assert.equal(reconciledVacate.reconciled, true);
      assert.equal(reconciledVacate.data.status, 'vacated');
    }
    assert.equal(db.state.vacateCalls.length, 1);

    controller.dispose();

    // 10e. Verify Supabase adapter enforces property scope, status='active' update guards, and exact transfer RPC parameters
    const adapterSource = fs.readFileSync(
      path.join(process.cwd(), 'src/features/stays/supabase-client-adapter.ts'),
      'utf8'
    );
    assert.match(adapterSource, /\.from\('tenant_stays'\)\s*\.insert\(/);
    assert.match(adapterSource, /rpc\('transfer_tenant_bed',\s*\{/);
    assert.match(adapterSource, /p_stay_id:\s*stayId/);
    assert.match(adapterSource, /p_target_bed_id:\s*targetBedId/);
    assert.match(adapterSource, /p_transfer_date:\s*transferDate/);
    assert.match(adapterSource, /p_notes:\s*notes/);
    assert.match(adapterSource, /status:\s*'vacated'/);
    assert.match(adapterSource, /\.eq\('status',\s*'active'\)/);
  });

  it('11. Refreshes both Structure and Tenant contexts on PGRST116 concurrent checkout or active-stay notes update without false success', async () => {
    const vacateMapped = classifyAndMapStayError(
      { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
      'vacate'
    );
    assert.equal(vacateMapped.category, 'stale_stay');
    assert.equal(vacateMapped.isAmbiguousNetwork, false);
    assert.match(vacateMapped.message, /no longer active/i);

    const notesMapped = classifyAndMapStayError(
      { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
      'update_notes'
    );
    assert.equal(notesMapped.category, 'stale_stay');
    assert.equal(notesMapped.isAmbiguousNetwork, false);

    // Must not globally remap PGRST116 on other operations such as load
    const loadMapped = classifyAndMapStayError(
      { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
      'load'
    );
    assert.equal(loadMapped.category, 'not_found');

    const db = createMockStayDb({
      stays: [
        makeStayRow({
          id: STAY_1,
          property_id: PROP_1,
          tenant_id: TENANT_1,
          bed_id: BED_1,
          check_in_date: '2026-10-01',
          notes: 'Initial note',
          status: 'active',
        }),
      ],
    });

    const structureDb: StructureDbClientLike = {
      async listBuildings() {
        return {
          data: [{ id: BUILDING_1, property_id: PROP_1, name: 'Block A', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' }],
          error: null,
        };
      },
      async listFloors() {
        return {
          data: [{ id: FLOOR_1, property_id: PROP_1, building_id: BUILDING_1, floor_label: 'First Floor', sort_order: 1, is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' }],
          error: null,
        };
      },
      async listRooms() {
        return {
          data: [{ id: ROOM_1, property_id: PROP_1, floor_id: FLOOR_1, room_label: '101', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' }],
          error: null,
        };
      },
      async listBeds() {
        return {
          data: [
            { id: BED_1, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 1', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' },
            { id: BED_2, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 2', is_active: true, created_by: USER_OWNER, created_at: '', updated_at: '' },
          ],
          error: null,
        };
      },
      async listActiveStays() {
        return {
          data: db.state.stays
            .filter((s) => s.status === 'active')
            .map((s) => ({
              id: s.id,
              property_id: s.property_id,
              bed_id: s.bed_id,
              tenant_id: s.tenant_id,
              check_in_date: s.check_in_date,
              status: 'active' as const,
            })),
          error: null,
        };
      },
      async listTenantsByIds(_pid, ids) {
        return {
          data: db.state.tenants
            .filter((t) => ids.includes(t.id))
            .map((t) => ({
              id: t.id,
              property_id: t.property_id,
              full_name: t.full_name,
              phone_e164: t.phone_e164,
              status: t.status,
            })),
          error: null,
        };
      },
      async createBuilding() { return { data: null, error: null }; },
      async updateBuilding() { return { data: null, error: null }; },
      async createFloor() { return { data: null, error: null }; },
      async updateFloor() { return { data: null, error: null }; },
      async createRoom() { return { data: null, error: null }; },
      async updateRoom() { return { data: null, error: null }; },
      async createBeds() { return { data: null, error: null }; },
      async updateBed() { return { data: null, error: null }; },
    };

    const tenantDb: TenantDbClientLike = {
      async listTenantsPage() {
        return {
          data: db.state.tenants.map(
            (t): TenantDbRow => ({
              id: t.id,
              property_id: t.property_id,
              full_name: t.full_name,
              phone_e164: t.phone_e164,
              alternate_phone_e164: null,
              emergency_contact_name: null,
              emergency_contact_phone_e164: null,
              notes: null,
              status: t.status,
              created_by: USER_OWNER,
              created_at: '2026-10-01T00:00:00Z',
              updated_at: '2026-10-01T00:00:00Z',
            })
          ),
          error: null,
        };
      },
      async getTenantById(pid, tid) {
        const t = db.state.tenants.find((x) => x.property_id === pid && x.id === tid);
        if (!t) return { data: null, error: null };
        return {
          data: {
            id: t.id,
            property_id: t.property_id,
            full_name: t.full_name,
            phone_e164: t.phone_e164,
            alternate_phone_e164: null,
            emergency_contact_name: null,
            emergency_contact_phone_e164: null,
            notes: null,
            status: t.status,
            created_by: USER_OWNER,
            created_at: '2026-10-01T00:00:00Z',
            updated_at: '2026-10-01T00:00:00Z',
          },
          error: null,
        };
      },
      async listActiveStaysForProperty(pid) {
        return {
          data: db.state.stays.filter((s) => s.property_id === pid && s.status === 'active'),
          error: null,
        };
      },
      async listStaysForTenant(pid, tid) {
        return {
          data: db.state.stays.filter((s) => s.property_id === pid && s.tenant_id === tid),
          error: null,
        };
      },
      async listBedLocations(pid, bedIds) {
        const allBeds = [
          { id: BED_1, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 1' },
          { id: BED_2, property_id: PROP_1, room_id: ROOM_1, bed_label: 'Bed 2' },
        ];
        return {
          data: allBeds
            .filter((b) => b.property_id === pid && bedIds.includes(b.id))
            .map((bed) => ({
              bed,
              room: { id: ROOM_1, property_id: PROP_1, floor_id: FLOOR_1, room_label: '101' },
              floor: { id: FLOOR_1, property_id: PROP_1, building_id: BUILDING_1, floor_label: 'First Floor' },
              building: { id: BUILDING_1, property_id: PROP_1, name: 'Block A' },
            })),
          error: null,
        };
      },
      async createTenant() { return { data: null, error: null }; },
      async updateTenant() { return { data: null, error: null }; },
    };

    const structureCtrl = createStructureController({
      resolveClient: () => ({ ok: true, client: structureDb }),
    });
    const tenantCtrl = createTenantController({
      resolveClient: () => ({ ok: true, client: tenantDb }),
    });
    let refreshCount = 0;
    const stayCtrl = createStayController({
      resolveClient: () => ({ ok: true, client: db.client }),
      getTodayIst: () => '2026-10-20',
      onStaysChanged: async () => {
        refreshCount += 1;
        await Promise.all([
          structureCtrl.refreshStructure(),
          tenantCtrl.refreshDirectory(),
          tenantCtrl.refreshTenantDetail(),
        ]);
      },
    });

    const ownerAccess = {
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner' as const,
      propertyStatus: 'active' as const,
      isAccessResolving: false,
    };
    structureCtrl.syncAccess(ownerAccess);
    tenantCtrl.syncAccess(ownerAccess);
    stayCtrl.syncAccess(ownerAccess);
    await flushMicrotasks();
    await tenantCtrl.loadTenantDetail(TENANT_1);

    assert.equal(structureCtrl.getSnapshot().activeStays.length, 1);
    assert.equal(tenantCtrl.getSnapshot().detail.activeStay?.id, STAY_1);

    // Simulate another session closing STAY_1 before this user submits vacateStay
    const staleStayRecord = mapStayRecord(db.state.stays[0]!);
    db.state.stays[0]!.status = 'vacated';
    db.state.stays[0]!.check_out_date = '2026-10-19';
    db.state.stays[0]!.closed_by = USER_WARDEN;

    const concurrentVacateRes = await stayCtrl.vacateStay(
      {
        stayId: STAY_1,
        checkOutDate: '2026-10-20',
        updateNotes: false,
      },
      staleStayRecord
    );

    assert.equal(concurrentVacateRes.ok, false);
    if (!concurrentVacateRes.ok) {
      assert.equal(concurrentVacateRes.category, 'stale_stay');
      assert.equal(concurrentVacateRes.outcome, 'failed');
      assert.match(concurrentVacateRes.error, /no longer active/i);
    }
    assert.equal(refreshCount, 1);
    assert.equal(structureCtrl.getSnapshot().activeStays.length, 0);
    assert.equal(tenantCtrl.getSnapshot().detail.activeStay, null);
    assert.equal(tenantCtrl.getSnapshot().detail.stays[0]?.status, 'vacated');

    // Simulate another session transferring STAY_2 to BED_2 before active-stay notes update
    db.state.stays = [
      makeStayRow({
        id: STAY_2,
        property_id: PROP_1,
        tenant_id: TENANT_1,
        bed_id: BED_1,
        check_in_date: '2026-10-01',
        status: 'active',
      }),
    ];
    await Promise.all([
      structureCtrl.refreshStructure(),
      tenantCtrl.refreshDirectory(),
      tenantCtrl.refreshTenantDetail(),
    ]);
    assert.equal(structureCtrl.getSnapshot().activeStays[0]?.bedId, BED_1);
    assert.equal(tenantCtrl.getSnapshot().detail.activeStay?.id, STAY_2);

    // Concurrent transfer on server marks STAY_2 transferred and opens STAY_NEW on BED_2
    db.state.stays[0]!.status = 'transferred';
    db.state.stays[0]!.check_out_date = '2026-10-20';
    db.state.stays.push(
      makeStayRow({
        id: '99999999-9999-4999-8999-999999999977',
        property_id: PROP_1,
        tenant_id: TENANT_1,
        bed_id: BED_2,
        previous_stay_id: STAY_2,
        check_in_date: '2026-10-20',
        status: 'active',
      })
    );

    const concurrentNotesRes = await stayCtrl.updateActiveStayNotes(
      { stayId: STAY_2, notes: 'Stale note update' },
      { id: STAY_2, status: 'active' }
    );

    assert.equal(concurrentNotesRes.ok, false);
    if (!concurrentNotesRes.ok) {
      assert.equal(concurrentNotesRes.category, 'stale_stay');
      assert.equal(concurrentNotesRes.outcome, 'failed');
    }
    assert.equal(refreshCount, 2);
    assert.equal(structureCtrl.getSnapshot().activeStays[0]?.bedId, BED_2);
    assert.equal(tenantCtrl.getSnapshot().detail.activeStay?.bedId, BED_2);

    structureCtrl.dispose();
    tenantCtrl.dispose();
    stayCtrl.dispose();
  });

  it('12. Preserves mutation mutex ownership across property switches so an older mutation settling never unlocks a newer mutation', async () => {
    const d1 = createDeferred<StayQuerySingleResponse<StayDbRow>>();
    const d2 = createDeferred<StayQuerySingleResponse<StayDbRow>>();
    const dReject = createDeferred<StayQuerySingleResponse<StayDbRow>>();
    const d4 = createDeferred<StayQuerySingleResponse<StayDbRow>>();
    let callIndex = 0;

    const db = createMockStayDb({
      insertOverride: (payload) => {
        callIndex += 1;
        if (callIndex === 1) return d1.promise;
        if (callIndex === 2) return d2.promise;
        if (callIndex === 3) return dReject.promise;
        if (callIndex === 4) return d4.promise;
        return Promise.resolve({
          data: makeStayRow({
            property_id: payload.propertyId,
            tenant_id: payload.tenantId,
            bed_id: payload.bedId,
          }),
          error: null,
        });
      },
    });

    const controller = createStayController({
      resolveClient: () => ({ ok: true, client: db.client }),
      getTodayIst: () => '2026-10-20',
    });

    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    const bed1Option = {
      bedId: BED_1,
      bedLabel: 'Bed 1',
      roomId: ROOM_1,
      roomLabel: '101',
      floorId: FLOOR_1,
      floorLabel: 'First Floor',
      buildingId: BUILDING_1,
      buildingName: 'Block A',
      locationLabel: 'Block A · First Floor · Room 101 · Bed 1',
    };

    // Start M1 on PROP_1
    const m1 = controller.allocateTenant(
      { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-10' },
      { tenantStatus: 'active', tenantHasActiveStay: false, selectedBedOption: bed1Option, bedChecked: true }
    );
    assert.equal(controller.getSnapshot().isMutating, true);

    // Switch property to PROP_2 and start M2 while M1 is still pending
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_2,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    assert.equal(controller.getSnapshot().isMutating, false);

    const m2 = controller.allocateTenant(
      { tenantId: TENANT_2, bedId: BED_2, checkInDate: '2026-10-10' },
      {
        tenantStatus: 'active',
        tenantHasActiveStay: false,
        selectedBedOption: { ...bed1Option, bedId: BED_2 },
        bedChecked: true,
      }
    );
    assert.equal(controller.getSnapshot().isMutating, true);

    // Settle older M1 now — it must fail as stale AND MUST NOT release M2's lock
    d1.resolve({
      data: makeStayRow({ id: STAY_1, property_id: PROP_1, tenant_id: TENANT_1, bed_id: BED_1 }),
      error: null,
    });
    const m1Res = await m1;
    assert.equal(m1Res.ok, false);
    assert.equal(controller.getSnapshot().isMutating, true);
    assert.equal(controller.getSnapshot().propertyId, PROP_2);

    // A competing M3 on PROP_2 must still be blocked by M2's active lock
    const m3Res = await controller.allocateTenant(
      { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-10' },
      { tenantStatus: 'active', tenantHasActiveStay: false, selectedBedOption: bed1Option, bedChecked: true }
    );
    assert.equal(m3Res.ok, false);
    if (!m3Res.ok) {
      assert.equal(m3Res.outcome, 'rejected_in_flight');
    }
    assert.equal(db.state.insertCalls.length, 2);

    // Settle M2 cleanly and confirm its own lock releases
    d2.resolve({
      data: makeStayRow({ id: STAY_2, property_id: PROP_2, tenant_id: TENANT_2, bed_id: BED_2 }),
      error: null,
    });
    const m2Res = await m2;
    assert.equal(m2Res.ok, true);
    assert.equal(controller.getSnapshot().isMutating, false);

    // Also verify rejected older mutation settling after context switch cannot unlock newer M4
    const mOldReject = controller.allocateTenant(
      { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-10' },
      { tenantStatus: 'active', tenantHasActiveStay: false, selectedBedOption: bed1Option, bedChecked: true }
    );
    controller.syncAccess({
      userId: USER_OWNER,
      activePropertyId: PROP_1,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    const m4 = controller.allocateTenant(
      { tenantId: TENANT_2, bedId: BED_2, checkInDate: '2026-10-10' },
      {
        tenantStatus: 'active',
        tenantHasActiveStay: false,
        selectedBedOption: { ...bed1Option, bedId: BED_2 },
        bedChecked: true,
      }
    );
    dReject.reject(new Error('Aborted stale request'));
    const oldRejectRes = await mOldReject;
    assert.equal(oldRejectRes.ok, false);
    assert.equal(controller.getSnapshot().isMutating, true);

    const blockedAfterReject = await controller.allocateTenant(
      { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-10' },
      { tenantStatus: 'active', tenantHasActiveStay: false, selectedBedOption: bed1Option, bedChecked: true }
    );
    assert.equal(blockedAfterReject.ok, false);
    if (!blockedAfterReject.ok) {
      assert.equal(blockedAfterReject.outcome, 'rejected_in_flight');
    }

    d4.resolve({
      data: makeStayRow({ id: STAY_1, property_id: PROP_1, tenant_id: TENANT_2, bed_id: BED_2 }),
      error: null,
    });
    const m4Res = await m4;
    assert.equal(m4Res.ok, true);
    assert.equal(controller.getSnapshot().isMutating, false);

    controller.dispose();
  });

  it('13. Clears allocation result state when active property changes without wiping unrelated form state', () => {
    const allocResult = {
      stay: mapStayRecord(
        makeStayRow({ id: STAY_1, property_id: PROP_1, tenant_id: TENANT_1, bed_id: BED_1 })
      ),
      tenantName: 'Aarav Sharma',
      reconciled: false,
    };

    assert.equal(
      resolveStayResultForActiveProperty(allocResult, allocResult.stay.propertyId, PROP_1),
      allocResult
    );
    assert.equal(
      resolveStayResultForActiveProperty(allocResult, allocResult.stay.propertyId, PROP_2),
      null
    );
    assert.equal(
      resolveStayResultForActiveProperty(allocResult, allocResult.stay.propertyId, null),
      null
    );

    const allocateSource = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(app)/stays/allocate.tsx'),
      'utf8'
    );
    assert.match(allocateSource, /resolveStayResultForActiveProperty/);
    assert.match(
      allocateSource,
      /return\s*\(\)\s*=>\s*\{\s*setAllocatedResult\(null\);\s*\};\s*\},\s*\[activePropertyId\]/
    );
    assert.match(
      allocateSource,
      /result\.data\.propertyId === activePropertyIdRef\.current/
    );
    assert.match(allocateSource, /visibleAllocatedResult\s*\?/);
  });

  it('14. Clears transfer result state when active property changes without wiping unrelated form state', () => {
    const transferResult = {
      newStay: mapStayRecord(
        makeStayRow({
          id: STAY_2,
          property_id: PROP_1,
          tenant_id: TENANT_1,
          bed_id: BED_2,
          previous_stay_id: STAY_1,
        })
      ),
      previousLocation: 'Block A · First Floor · Room 101 · Bed 1',
      reconciled: false,
    };

    assert.equal(
      resolveStayResultForActiveProperty(
        transferResult,
        transferResult.newStay.propertyId,
        PROP_1
      ),
      transferResult
    );
    assert.equal(
      resolveStayResultForActiveProperty(
        transferResult,
        transferResult.newStay.propertyId,
        PROP_2
      ),
      null
    );
    assert.equal(
      resolveStayResultForActiveProperty(
        transferResult,
        transferResult.newStay.propertyId,
        null
      ),
      null
    );

    const transferSource = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(app)/stays/transfer.tsx'),
      'utf8'
    );
    assert.match(transferSource, /resolveStayResultForActiveProperty/);
    assert.match(
      transferSource,
      /return\s*\(\)\s*=>\s*\{\s*setTransferredResult\(null\);\s*\};\s*\},\s*\[activePropertyId\]/
    );
    assert.match(
      transferSource,
      /result\.data\.propertyId === activePropertyIdRef\.current/
    );
    assert.match(transferSource, /visibleTransferredResult\s*\?/);
  });
});
