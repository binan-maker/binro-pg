/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import {
  evaluateRouteNavigation,
  type RoutingSnapshotInput,
} from '@/features/access/route-guards';
import { SupabaseConfigurationError } from '@/lib/supabase/types';
import { buildTenantDetailRoute } from '@/types/navigation';

import { classifyAndMapTenantError } from '../errors';
import { fetchTenantDetail, fetchTenantDirectoryPage } from '../repository';
import { TenantProviderBase, useTenants } from '../tenant-context-core';
import { createTenantController } from '../tenant-controller';
import type {
  CreateTenantDbPayload,
  ListTenantsPageParams,
  StayBedRow,
  StayBuildingRow,
  StayFloorRow,
  StayRoomRow,
  TenantDbClientLike,
  TenantDbRow,
  TenantPostgrestErrorLike,
  TenantQueryListResponse,
  TenantQuerySingleResponse,
  TenantStayRow,
  UpdateTenantDbPayload,
} from '../types';
import {
  extractSearchPhoneDigits,
  formatTenantPhoneDisplay,
  normalizeOptionalTenantPhone,
  sanitizeTenantSearchTerm,
  validateTenantArchivePrecondition,
  validateTenantFormInput,
} from '../validation';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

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

interface MockTenantDbState {
  tenants: TenantDbRow[];
  stays: TenantStayRow[];
  beds: StayBedRow[];
  rooms: StayRoomRow[];
  floors: StayFloorRow[];
  buildings: StayBuildingRow[];
  listTenantsPageOverride?: (
    params: ListTenantsPageParams
  ) => Promise<TenantQueryListResponse<TenantDbRow>>;
  getTenantByIdOverride?: (
    propertyId: string,
    tenantId: string
  ) => Promise<TenantQuerySingleResponse<TenantDbRow>>;
  createTenantOverride?: (
    payload: CreateTenantDbPayload
  ) => Promise<TenantQuerySingleResponse<TenantDbRow>>;
  updateTenantOverride?: (
    payload: UpdateTenantDbPayload
  ) => Promise<TenantQuerySingleResponse<TenantDbRow>>;
  listActiveStaysOverride?: (
    propertyId: string
  ) => Promise<TenantQueryListResponse<TenantStayRow>>;
  listStaysForTenantOverride?: (
    propertyId: string,
    tenantId: string
  ) => Promise<TenantQueryListResponse<TenantStayRow>>;
  staysError?: TenantPostgrestErrorLike;
}

function createMockTenantDb(initial: Partial<MockTenantDbState> = {}) {
  let seq = 100;
  const nextId = (prefix: string) => {
    seq += 1;
    return `${prefix}-${seq}`;
  };
  const now = '2026-12-05T10:00:00.000Z';

  const state: MockTenantDbState = {
    tenants: [...(initial.tenants ?? [])],
    stays: [...(initial.stays ?? [])],
    beds: [...(initial.beds ?? [])],
    rooms: [...(initial.rooms ?? [])],
    floors: [...(initial.floors ?? [])],
    buildings: [...(initial.buildings ?? [])],
    listTenantsPageOverride: initial.listTenantsPageOverride,
    getTenantByIdOverride: initial.getTenantByIdOverride,
    createTenantOverride: initial.createTenantOverride,
    updateTenantOverride: initial.updateTenantOverride,
    listActiveStaysOverride: initial.listActiveStaysOverride,
    listStaysForTenantOverride: initial.listStaysForTenantOverride,
    staysError: initial.staysError,
  };

  const callCounts = {
    listTenantsPage: 0,
    getTenantById: 0,
    createTenant: 0,
    updateTenant: 0,
    listActiveStaysForProperty: 0,
    listStaysForTenant: 0,
    listBedLocations: 0,
  };

  const client: TenantDbClientLike = {
    async listTenantsPage(params) {
      callCounts.listTenantsPage += 1;
      if (state.listTenantsPageOverride) {
        return state.listTenantsPageOverride(params);
      }

      let rows = state.tenants.filter(
        (t) => t.property_id === params.propertyId
      );

      if (params.filter === 'active') {
        rows = rows.filter((t) => t.status === 'active');
      } else if (params.filter === 'archived') {
        rows = rows.filter((t) => t.status === 'archived');
      } else if (params.filter === 'with_active_stay') {
        const activeIds = new Set(params.activeStayTenantIds ?? []);
        rows = rows.filter((t) => activeIds.has(t.id));
      }

      const trimmedQuery = params.searchQuery.trim().toLowerCase();
      if (trimmedQuery) {
        const digits = trimmedQuery.replace(/\D/g, '');
        rows = rows.filter((t) => {
          const nameMatch = t.full_name.toLowerCase().includes(trimmedQuery);
          const phoneMatch =
            (t.phone_e164?.toLowerCase().includes(trimmedQuery) ?? false) ||
            (digits.length >= 3 &&
              (t.phone_e164?.includes(digits) ?? false));
          return nameMatch || phoneMatch;
        });
      }

      rows = [...rows].sort((a, b) => {
        if (a.status !== b.status) {
          return a.status === 'active' ? -1 : 1;
        }
        const nameCmp = a.full_name.localeCompare(b.full_name);
        if (nameCmp !== 0) return nameCmp;
        return a.id.localeCompare(b.id);
      });

      const count = rows.length;
      const paged = rows.slice(params.offset, params.offset + params.limit);
      return { data: paged, count, error: null };
    },

    async getTenantById(propertyId, tenantId) {
      callCounts.getTenantById += 1;
      if (state.getTenantByIdOverride) {
        return state.getTenantByIdOverride(propertyId, tenantId);
      }
      const match =
        state.tenants.find(
          (t) => t.id === tenantId && t.property_id === propertyId
        ) ?? null;
      return { data: match, error: null };
    },

    async createTenant(payload) {
      callCounts.createTenant += 1;
      if (state.createTenantOverride) {
        return state.createTenantOverride(payload);
      }
      const row: TenantDbRow = {
        id: nextId('tenant'),
        property_id: payload.propertyId,
        full_name: payload.fullName,
        phone_e164: payload.phoneE164,
        alternate_phone_e164: payload.alternatePhoneE164,
        emergency_contact_name: payload.emergencyContactName,
        emergency_contact_phone_e164: payload.emergencyContactPhoneE164,
        notes: payload.notes,
        status: 'active',
        created_by: 'user-1',
        created_at: now,
        updated_at: now,
      };
      state.tenants.push(row);
      return { data: row, error: null };
    },

    async updateTenant(payload) {
      callCounts.updateTenant += 1;
      if (state.updateTenantOverride) {
        return state.updateTenantOverride(payload);
      }
      const idx = state.tenants.findIndex(
        (t) => t.id === payload.tenantId && t.property_id === payload.propertyId
      );
      if (idx === -1) {
        return {
          data: null,
          error: { code: 'PGRST116', message: 'Not found' },
        };
      }
      const current = state.tenants[idx];
      if (
        payload.status === 'archived' &&
        state.stays.some(
          (s) =>
            s.property_id === payload.propertyId &&
            s.tenant_id === payload.tenantId &&
            s.status === 'active'
        )
      ) {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Cannot archive a tenant with an active stay',
          },
        };
      }
      const updated: TenantDbRow = {
        ...current,
        full_name:
          payload.fullName !== undefined ? payload.fullName : current.full_name,
        phone_e164:
          payload.phoneE164 !== undefined
            ? payload.phoneE164
            : current.phone_e164,
        alternate_phone_e164:
          payload.alternatePhoneE164 !== undefined
            ? payload.alternatePhoneE164
            : current.alternate_phone_e164,
        emergency_contact_name:
          payload.emergencyContactName !== undefined
            ? payload.emergencyContactName
            : current.emergency_contact_name,
        emergency_contact_phone_e164:
          payload.emergencyContactPhoneE164 !== undefined
            ? payload.emergencyContactPhoneE164
            : current.emergency_contact_phone_e164,
        notes: payload.notes !== undefined ? payload.notes : current.notes,
        status: payload.status !== undefined ? payload.status : current.status,
        updated_at: '2026-12-05T12:00:00.000Z',
      };
      state.tenants[idx] = updated;
      return { data: updated, error: null };
    },

    async listActiveStaysForProperty(propertyId) {
      callCounts.listActiveStaysForProperty += 1;
      if (state.listActiveStaysOverride) {
        return state.listActiveStaysOverride(propertyId);
      }
      if (state.staysError) {
        return { data: null, error: state.staysError };
      }
      return {
        data: state.stays.filter(
          (s) => s.property_id === propertyId && s.status === 'active'
        ),
        error: null,
      };
    },

    async listStaysForTenant(propertyId, tenantId) {
      callCounts.listStaysForTenant += 1;
      if (state.listStaysForTenantOverride) {
        return state.listStaysForTenantOverride(propertyId, tenantId);
      }
      if (state.staysError) {
        return { data: null, error: state.staysError };
      }
      return {
        data: state.stays.filter(
          (s) => s.property_id === propertyId && s.tenant_id === tenantId
        ),
        error: null,
      };
    },

    async listBedLocations(propertyId, bedIds) {
      callCounts.listBedLocations += 1;
      const bedSet = new Set(bedIds);
      const beds = state.beds.filter(
        (b) => b.property_id === propertyId && bedSet.has(b.id)
      );
      const roomById = new Map(
        state.rooms
          .filter((r) => r.property_id === propertyId)
          .map((r) => [r.id, r])
      );
      const floorById = new Map(
        state.floors
          .filter((f) => f.property_id === propertyId)
          .map((f) => [f.id, f])
      );
      const buildingById = new Map(
        state.buildings
          .filter((b) => b.property_id === propertyId)
          .map((b) => [b.id, b])
      );

      return {
        data: beds.map((bed) => {
          const room = roomById.get(bed.room_id) ?? null;
          const floor = room ? floorById.get(room.floor_id) ?? null : null;
          const building = floor
            ? buildingById.get(floor.building_id) ?? null
            : null;
          return { bed, room, floor, building };
        }),
        error: null,
      };
    },
  };

  return { state, client, callCounts };
}

function makeTenantRow(overrides: Partial<TenantDbRow> = {}): TenantDbRow {
  return {
    id: 'tenant-1',
    property_id: 'prop-1',
    full_name: 'Aarav Kulkarni',
    phone_e164: '+919876543210',
    alternate_phone_e164: null,
    emergency_contact_name: 'Meera Kulkarni',
    emergency_contact_phone_e164: '+919811122233',
    notes: 'Software Engineer · Day shift',
    status: 'active',
    created_by: 'user-owner',
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

function makeStayRow(overrides: Partial<TenantStayRow> = {}): TenantStayRow {
  return {
    id: 'stay-1',
    property_id: 'prop-1',
    tenant_id: 'tenant-1',
    bed_id: 'bed-1',
    previous_stay_id: null,
    check_in_date: '2026-12-01',
    check_out_date: null,
    status: 'active',
    notes: null,
    created_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

describe('Stage 09 — Tenant Management', () => {
  it('1 & 2. Loads property-scoped directory with bounded pagination and filters out cross-property leaks', async () => {
    const db = createMockTenantDb({
      buildings: [{ id: 'b1', property_id: 'prop-1', name: 'Main Block' }],
      floors: [
        { id: 'f1', property_id: 'prop-1', building_id: 'b1', floor_label: '1st Floor' },
      ],
      rooms: [
        { id: 'r1', property_id: 'prop-1', floor_id: 'f1', room_label: '101' },
      ],
      beds: [
        { id: 'bed-1', property_id: 'prop-1', room_id: 'r1', bed_label: 'Bed 1' },
      ],
      tenants: [
        makeTenantRow({ id: 't1', full_name: 'Aarav', property_id: 'prop-1' }),
        makeTenantRow({ id: 't2', full_name: 'Bhavesh', property_id: 'prop-1' }),
        makeTenantRow({ id: 't3', full_name: 'Chirag', property_id: 'prop-1' }),
        makeTenantRow({ id: 't-other', full_name: 'Foreign Tenant', property_id: 'prop-2' }),
      ],
      stays: [
        makeStayRow({ id: 's1', property_id: 'prop-1', tenant_id: 't1', bed_id: 'bed-1' }),
        makeStayRow({ id: 's-other', property_id: 'prop-2', tenant_id: 't-other', bed_id: 'bed-99' }),
      ],
    });

    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
      pageSize: 2,
    });

    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    let snap = controller.getSnapshot();
    assert.equal(snap.loadStatus, 'ready');
    assert.equal(snap.items.length, 2);
    assert.equal(snap.totalCount, 3);
    assert.equal(snap.hasMore, true);
    assert.equal(snap.items[0]?.tenant.fullName, 'Aarav');
    assert.equal(snap.items[0]?.activeStay?.location?.roomLabel, '101');
    assert.equal(snap.items[0]?.activeStay?.location?.bedLabel, 'Bed 1');
    assert.ok(snap.items.every((item) => item.tenant.propertyId === 'prop-1'));

    await controller.loadMore();
    snap = controller.getSnapshot();
    assert.equal(snap.items.length, 3);
    assert.equal(snap.hasMore, false);
    assert.ok(snap.items.some((i) => i.tenant.id === 't3'));

    // Defense-in-depth repository check against unfiltered server response
    const leakyRes = await fetchTenantDirectoryPage(
      {
        ...db.client,
        async listTenantsPage() {
          return {
            data: [
              makeTenantRow({ id: 't1', property_id: 'prop-1' }),
              makeTenantRow({ id: 't-leak', property_id: 'prop-999' }),
            ],
            count: 1,
            error: null,
          };
        },
      },
      { propertyId: 'prop-1', searchQuery: '', filter: 'all', offset: 0, limit: 25 }
    );
    assert.equal(leakyRes.items.length, 1);
    assert.equal(leakyRes.items[0]?.tenant.id, 't1');
    controller.dispose();
  });

  it('3. Validates tenant form inputs & phone normalization matching Stage 03 DB triggers', () => {
    // Blank name rejected
    const blankName = validateTenantFormInput({ fullName: '   ' });
    assert.equal(blankName.isValid, false);
    if (!blankName.isValid) {
      assert.ok(blankName.fieldErrors.fullName);
    }

    // Over-length name rejected
    const longName = validateTenantFormInput({ fullName: 'A'.repeat(121) });
    assert.equal(longName.isValid, false);

    // Over-length notes rejected
    const longNotes = validateTenantFormInput({
      fullName: 'Vikram',
      notes: 'N'.repeat(1001),
    });
    assert.equal(longNotes.isValid, false);

    // Phone normalization parity with app_private.normalize_tenant_phone_e164
    assert.deepEqual(normalizeOptionalTenantPhone('  '), { ok: true, e164: null });
    assert.deepEqual(normalizeOptionalTenantPhone('98765 43210'), {
      ok: true,
      e164: '+919876543210',
    });
    assert.deepEqual(normalizeOptionalTenantPhone('098765-43210'), {
      ok: true,
      e164: '+919876543210',
    });
    assert.deepEqual(normalizeOptionalTenantPhone('+44 7911 123456'), {
      ok: true,
      e164: '+447911123456',
    });
    assert.equal(normalizeOptionalTenantPhone('12345').ok, false);
    assert.equal(normalizeOptionalTenantPhone('5123456789').ok, false);
    assert.equal(normalizeOptionalTenantPhone('-9876543210').ok, false);
    assert.equal(normalizeOptionalTenantPhone('+91--9876543210').ok, false);
    assert.equal(normalizeOptionalTenantPhone('+ 919876543210').ok, false);
    assert.equal(normalizeOptionalTenantPhone('(987)abc').ok, false);

    // Blank optional text fields collapse cleanly to null (matching non-empty DB CHECK constraints)
    const valid = validateTenantFormInput({
      fullName: '  Priya Nair  ',
      phone: '9876543210',
      alternatePhone: '   ',
      emergencyContactName: '   ',
      emergencyContactPhone: '',
      notes: '  Veg meals  ',
    });
    assert.equal(valid.isValid, true);
    if (valid.isValid) {
      assert.equal(valid.value.fullName, 'Priya Nair');
      assert.equal(valid.value.phoneE164, '+919876543210');
      assert.equal(valid.value.alternatePhoneE164, null);
      assert.equal(valid.value.emergencyContactName, null);
      assert.equal(valid.value.emergencyContactPhoneE164, null);
      assert.equal(valid.value.notes, 'Veg meals');
    }

    assert.equal(formatTenantPhoneDisplay('+919876543210'), '+91 98765 43210');
    assert.equal(formatTenantPhoneDisplay(null), 'Not provided');
  });

  it('4 & 16. Creates tenant profile cleanly without ever creating a stay or bed allocation', async () => {
    const db = createMockTenantDb();
    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    // Also allow duplicate/shared phone across two tenants (Decision B3)
    const first = await controller.createTenant({
      fullName: 'Karan Verma',
      phone: '9876543210',
      emergencyContactName: 'Anita Verma',
      emergencyContactPhone: '9811122233',
      notes: 'Student at IIT',
    });
    const second = await controller.createTenant({
      fullName: 'Arjun Verma',
      phone: '9876543210',
    });

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(db.state.tenants.length, 2);
    assert.equal(db.state.stays.length, 0);
    assert.equal(db.callCounts.createTenant, 2);
    assert.equal(controller.getSnapshot().items.length, 2);
    assert.ok(controller.getSnapshot().items.every((i) => i.activeStay === null));
    controller.dispose();
  });

  it('5. Prevents duplicate concurrent submissions with mutationInFlight lock', async () => {
    const deferred = createDeferred<TenantQuerySingleResponse<TenantDbRow>>();
    const db = createMockTenantDb({
      createTenantOverride: async () => deferred.promise,
    });
    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    const p1 = controller.createTenant({ fullName: 'Resident One' });
    const p2 = controller.createTenant({ fullName: 'Resident Two' });

    const r2 = await p2;
    assert.equal(r2.ok, false);
    assert.equal(db.callCounts.createTenant, 1);

    deferred.resolve({
      data: makeTenantRow({ id: 't-created', full_name: 'Resident One' }),
      error: null,
    });
    const r1 = await p1;
    assert.equal(r1.ok, true);
    controller.dispose();
  });

  it('6 & 7. Loads tenant detail, handles cross-property not_found, and edits profile preserving immutable columns', async () => {
    const db = createMockTenantDb({
      tenants: [
        makeTenantRow({
          id: 't1',
          property_id: 'prop-1',
          full_name: 'Rohan Sharma',
          created_by: 'creator-uuid',
        }),
        makeTenantRow({
          id: 't-other',
          property_id: 'prop-2',
          full_name: 'Other PG Resident',
        }),
      ],
    });
    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    await controller.loadTenantDetail('t-other');
    assert.equal(controller.getSnapshot().detail.loadStatus, 'not_found');

    await controller.loadTenantDetail('t1');
    let detail = controller.getSnapshot().detail;
    assert.equal(detail.loadStatus, 'ready');
    assert.equal(detail.tenant?.fullName, 'Rohan Sharma');

    const updateRes = await controller.updateTenant({
      tenantId: 't1',
      fullName: 'Rohan K. Sharma',
      phone: '9988776655',
      alternatePhone: null,
      emergencyContactName: 'Rajesh Sharma',
      emergencyContactPhone: '9900112233',
      notes: 'Updated notes',
    });
    assert.equal(updateRes.ok, true);
    if (updateRes.ok) {
      assert.equal(updateRes.data.fullName, 'Rohan K. Sharma');
      assert.equal(updateRes.data.phoneE164, '+919988776655');
      assert.equal(updateRes.data.createdBy, 'creator-uuid');
      assert.equal(updateRes.data.propertyId, 'prop-1');
    }

    detail = controller.getSnapshot().detail;
    assert.equal(detail.tenant?.fullName, 'Rohan K. Sharma');
    controller.dispose();
  });

  it('8, 9 & 10. Allows both Owner and Active Warden to manage tenants, and fails closed for no-access / archived property / RLS error', async () => {
    const db = createMockTenantDb({
      tenants: [makeTenantRow({ id: 't1', property_id: 'prop-1' })],
    });

    // Active Warden succeeds
    const wardenController = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    wardenController.syncAccess({
      userId: 'user-warden',
      activePropertyId: 'prop-1',
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    assert.equal(wardenController.getSnapshot().loadStatus, 'ready');
    const createdByWarden = await wardenController.createTenant({
      fullName: 'Warden Added Resident',
      phone: '9123456789',
    });
    assert.equal(createdByWarden.ok, true);

    const editedByWarden = await wardenController.updateTenant({
      tenantId: 't1',
      fullName: 'Warden Edited Resident',
    });
    assert.equal(editedByWarden.ok, true);
    wardenController.dispose();

    // Archived property or unassigned user fails closed
    const deniedController = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    deniedController.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'archived',
      isAccessResolving: false,
    });
    await flushMicrotasks();
    assert.equal(deniedController.getSnapshot().loadStatus, 'idle');
    assert.equal(deniedController.getSnapshot().items.length, 0);

    const deniedCreate = await deniedController.createTenant({
      fullName: 'Blocked Resident',
    });
    assert.equal(deniedCreate.ok, false);
    if (!deniedCreate.ok) {
      assert.equal(deniedCreate.category, 'permission');
    }
    deniedController.dispose();

    // DB RLS error mapping
    const rlsMapped = classifyAndMapTenantError(
      { code: '42501', message: 'row-level security policy violation' },
      'create_tenant'
    );
    assert.equal(rlsMapped.category, 'permission');
  });

  it('11 & 12. Clears state on property switch and discards stale async responses for directory and detail', async () => {
    const p1Deferred = createDeferred<TenantQueryListResponse<TenantDbRow>>();
    const d1Deferred = createDeferred<TenantQuerySingleResponse<TenantDbRow>>();

    const db = createMockTenantDb({
      tenants: [
        makeTenantRow({ id: 't-p1', property_id: 'prop-1', full_name: 'Prop1 Resident' }),
        makeTenantRow({ id: 't-p2', property_id: 'prop-2', full_name: 'Prop2 Resident' }),
      ],
      listTenantsPageOverride: async (params) => {
        if (params.propertyId === 'prop-1') {
          return p1Deferred.promise;
        }
        return {
          data: [makeTenantRow({ id: 't-p2', property_id: 'prop-2', full_name: 'Prop2 Resident' })],
          count: 1,
          error: null,
        };
      },
      getTenantByIdOverride: async (propertyId, tenantId) => {
        if (tenantId === 't-p1') {
          return d1Deferred.promise;
        }
        return {
          data:
            propertyId === 'prop-2' && tenantId === 't-p2'
              ? makeTenantRow({ id: 't-p2', property_id: 'prop-2', full_name: 'Prop2 Resident' })
              : null,
          error: null,
        };
      },
    });

    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });

    // Start load on prop-1
    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    void controller.loadTenantDetail('t-p1');

    // Switch immediately to prop-2 before prop-1 resolves
    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-2',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await controller.loadTenantDetail('t-p2');

    // Now resolve stale prop-1 responses
    p1Deferred.resolve({
      data: [makeTenantRow({ id: 't-p1', property_id: 'prop-1', full_name: 'Prop1 Resident' })],
      count: 1,
      error: null,
    });
    d1Deferred.resolve({
      data: makeTenantRow({ id: 't-p1', property_id: 'prop-1', full_name: 'Prop1 Resident' }),
      error: null,
    });
    await flushMicrotasks();

    const snap = controller.getSnapshot();
    assert.equal(snap.propertyId, 'prop-2');
    assert.equal(snap.items.length, 1);
    assert.equal(snap.items[0]?.tenant.id, 't-p2');
    assert.equal(snap.detail.tenant?.id, 't-p2');
    controller.dispose();
  });

  it('13 & 14. Supports search, status/stay filters, PostgREST escaping, empty states, and fail-closed filter errors', async () => {
    assert.equal(
      sanitizeTenantSearchTerm('O(Connor), 50%_test\\name'),
      'O Connor 50\\%\\_test\\\\name'
    );
    assert.equal(extractSearchPhoneDigits('98765 43210'), '9876543210');
    assert.equal(extractSearchPhoneDigits('09876543210'), '9876543210');
    assert.equal(extractSearchPhoneDigits('Rohan'), '');

    const db = createMockTenantDb({
      tenants: [
        makeTenantRow({ id: 't1', full_name: 'Neha Singh', phone_e164: '+919876500001', status: 'active' }),
        makeTenantRow({ id: 't2', full_name: 'Vikram Joshi', phone_e164: '+919876500002', status: 'archived' }),
      ],
      stays: [makeStayRow({ id: 's1', property_id: 'prop-1', tenant_id: 't1', status: 'active' })],
    });

    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    await controller.setFilter('archived');
    assert.equal(controller.getSnapshot().items.length, 1);
    assert.equal(controller.getSnapshot().items[0]?.tenant.id, 't2');

    await controller.setFilter('with_active_stay');
    assert.equal(controller.getSnapshot().items.length, 1);
    assert.equal(controller.getSnapshot().items[0]?.tenant.id, 't1');

    await controller.setFilter('all');
    await controller.setSearchQuery('9876500002');
    assert.equal(controller.getSnapshot().items.length, 1);
    assert.equal(controller.getSnapshot().items[0]?.tenant.fullName, 'Vikram Joshi');

    await controller.setSearchQuery('nonexistent-resident');
    assert.equal(controller.getSnapshot().items.length, 0);
    assert.equal(controller.getSnapshot().loadStatus, 'ready');

    await controller.setSearchQuery('');
    assert.equal(controller.getSnapshot().items.length, 2);

    // Fail-closed error when stays fail during with_active_stay filter
    db.state.staysError = { message: 'Network timeout', status: 504 };
    await controller.setFilter('with_active_stay');
    assert.equal(controller.getSnapshot().loadStatus, 'error');
    controller.dispose();
  });

  it('15 & 18. Displays read-only stay history, handles failed stay queries fail-closed, and blocks archiving with active stay', async () => {
    const db = createMockTenantDb({
      buildings: [{ id: 'b1', property_id: 'prop-1', name: 'Block A' }],
      floors: [
        { id: 'f1', property_id: 'prop-1', building_id: 'b1', floor_label: 'Ground Floor' },
      ],
      rooms: [
        { id: 'r1', property_id: 'prop-1', floor_id: 'f1', room_label: 'G-01' },
        { id: 'r2', property_id: 'prop-1', floor_id: 'f1', room_label: 'G-02' },
      ],
      beds: [
        { id: 'bed-1', property_id: 'prop-1', room_id: 'r1', bed_label: 'Bed 1' },
        { id: 'bed-2', property_id: 'prop-1', room_id: 'r2', bed_label: 'Bed 2' },
      ],
      tenants: [
        makeTenantRow({ id: 't-active-stay', full_name: 'Current Resident' }),
        makeTenantRow({ id: 't-no-stay', full_name: 'Past Resident' }),
      ],
      stays: [
        makeStayRow({
          id: 's-old',
          tenant_id: 't-active-stay',
          bed_id: 'bed-1',
          check_in_date: '2026-10-01',
          check_out_date: '2026-11-01',
          status: 'transferred',
        }),
        makeStayRow({
          id: 's-current',
          tenant_id: 't-active-stay',
          bed_id: 'bed-2',
          previous_stay_id: 's-old',
          check_in_date: '2026-11-01',
          check_out_date: null,
          status: 'active',
        }),
        makeStayRow({
          id: 's-vacated',
          tenant_id: 't-no-stay',
          bed_id: 'bed-1',
          check_in_date: '2026-09-01',
          check_out_date: '2026-09-30',
          status: 'vacated',
        }),
      ],
    });

    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client: db.client }),
    });
    controller.syncAccess({
      userId: 'user-owner',
      activePropertyId: 'prop-1',
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    await controller.loadTenantDetail('t-active-stay');
    const detail = controller.getSnapshot().detail;
    assert.equal(detail.stayStatus, 'ready');
    assert.equal(detail.stays.length, 2);
    assert.equal(detail.activeStay?.id, 's-current');
    assert.equal(detail.activeStay?.location?.roomLabel, 'G-02');
    assert.equal(detail.stays[1]?.status, 'transferred');

    // Archiving blocked fail-closed when active stay exists
    const blockedArchive = await controller.setTenantStatus(
      't-active-stay',
      'archived'
    );
    assert.equal(blockedArchive.ok, false);
    if (!blockedArchive.ok) {
      assert.equal(blockedArchive.category, 'archive_guard');
    }

    // Archiving and reactivating tenant without active stay succeeds & preserves historical stays
    const allowedArchive = await controller.setTenantStatus(
      't-no-stay',
      'archived'
    );
    assert.equal(allowedArchive.ok, true);
    if (allowedArchive.ok) {
      assert.equal(allowedArchive.data.status, 'archived');
    }
    const reactivated = await controller.setTenantStatus('t-no-stay', 'active');
    assert.equal(reactivated.ok, true);
    if (reactivated.ok) {
      assert.equal(reactivated.data.status, 'active');
    }
    assert.equal(db.state.stays.some((s) => s.id === 's-vacated'), true);

    // Failed stay query NEVER collapses to stayStatus = 'ready' (blocks archive fail-closed)
    const detailFailRes = await fetchTenantDetail(
      {
        ...db.client,
        async listStaysForTenant() {
          return { data: null, error: { message: 'timeout', status: 504 } };
        },
      },
      'prop-1',
      't-no-stay'
    );
    assert.equal(detailFailRes.found, true);
    if (detailFailRes.found) {
      assert.equal(detailFailRes.stayStatus, 'unavailable');
      assert.equal(
        validateTenantArchivePrecondition({
          stayStatus: detailFailRes.stayStatus,
          activeStay: detailFailRes.activeStay,
        }).ok,
        false
      );
    }

    // DB trigger error mapping check
    const triggerErr = classifyAndMapTenantError(
      { code: '23514', message: 'Cannot archive a tenant with an active stay' },
      'archive_tenant'
    );
    assert.equal(triggerErr.category, 'archive_guard');
    controller.dispose();
  });

  it('17. Enforces Stage 09 boundary: zero financial table queries/writes and zero stay mutations in tenant module & screens', () => {
    const rootDir = process.cwd();
    const filesToInspect = [
      'src/features/tenants/types.ts',
      'src/features/tenants/validation.ts',
      'src/features/tenants/errors.ts',
      'src/features/tenants/supabase-client-adapter.ts',
      'src/features/tenants/repository.ts',
      'src/features/tenants/tenant-controller.ts',
      'src/features/tenants/tenant-context-core.tsx',
      'src/features/tenants/TenantContext.tsx',
      'src/features/tenants/components/TenantFormModal.tsx',
      'src/features/tenants/components/TenantStatusBanners.tsx',
      'src/app/(app)/(tabs)/tenants.tsx',
      'src/app/(app)/tenants/[tenantId].tsx',
    ];

    const forbiddenPatterns = [
      /from\(['"`]rent_agreements['"`]\)/,
      /from\(['"`]rent_agreement_terms['"`]\)/,
      /from\(['"`]rent_billing_periods['"`]\)/,
      /from\(['"`]payments['"`]\)/,
      /from\(['"`]payment_allocations['"`]\)/,
      /from\(['"`]security_deposits['"`]\)/,
      /from\(['"`]security_deposit_transactions['"`]\)/,
      /from\(['"`]financial_audit_logs['"`]\)/,
      /from\(['"`]tenant_stays['"`]\)\s*\.\s*(insert|update|delete)/,
      /from\(['"`]tenants['"`]\)\s*\.\s*delete/,
      /transfer_tenant_bed/,
      /console\.(log|info|warn|error)\(/,
    ];

    for (const relPath of filesToInspect) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      for (const pattern of forbiddenPatterns) {
        assert.equal(
          pattern.test(content),
          false,
          `Forbidden pattern ${pattern.source} matched in ${relPath}`
        );
      }
    }
  });

  it('19. Ensures PII-free errors/routes, SSR-safe TenantProviderBase, and /tenants/[tenantId] route guards', () => {
    const sampleRoute = buildTenantDetailRoute('00000000-0000-4000-8000-000000000123');
    assert.equal(
      sampleRoute,
      '/tenants/00000000-0000-4000-8000-000000000123'
    );

    const mappedCheck = classifyAndMapTenantError(
      {
        code: '23514',
        message: 'tenants_full_name_not_empty_chk failed for Rohan +919876543210',
      },
      'create_tenant'
    );
    assert.equal(mappedCheck.message.includes('Rohan'), false);
    assert.equal(mappedCheck.message.includes('9876543210'), false);

    const configMapped = classifyAndMapTenantError(
      new SupabaseConfigurationError('missing config', []),
      'load_directory'
    );
    assert.equal(configMapped.category, 'config');

    // SSR render test for TenantProviderBase
    function Probe() {
      const { loadStatus, items } = useTenants();
      return React.createElement(
        'span',
        null,
        `status:${loadStatus};count:${items.length}`
      );
    }

    const db = createMockTenantDb();
    const html = renderToStaticMarkup(
      React.createElement(
        TenantProviderBase,
        {
          access: {
            userId: 'user-owner',
            activePropertyId: 'prop-1',
            activeRole: 'owner',
            propertyStatus: 'active',
            isAccessResolving: false,
          },
          resolveClient: () => ({ ok: true as const, client: db.client }),
        },
        React.createElement(Probe)
      )
    );
    assert.ok(html.includes('status:idle;count:0'));

    // Route guard matrix for /tenants/[tenantId]
    const baseInput: RoutingSnapshotInput = {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'owner',
      activeRole: 'owner',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };

    assert.deepEqual(evaluateRouteNavigation('/tenants/[tenantId]', baseInput), {
      allowed: true,
      redirectTo: null,
    });
    assert.deepEqual(
      evaluateRouteNavigation('/tenants/[tenantId]', {
        ...baseInput,
        accessStatus: 'warden',
        activeRole: 'warden',
      }),
      { allowed: true, redirectTo: null }
    );
    assert.equal(
      evaluateRouteNavigation('/tenants/[tenantId]', {
        ...baseInput,
        isAuthenticated: false,
        accessStatus: 'unauthenticated',
        activeRole: null,
      }).allowed,
      false
    );
    assert.equal(
      evaluateRouteNavigation('/tenants/[tenantId]', {
        ...baseInput,
        accessStatus: 'no_access',
        activeRole: null,
      }).allowed,
      false
    );
  });
});
