/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  type AppRouteIdentifier,
  type RoutingSnapshotInput,
  evaluateRouteNavigation,
} from '@/features/access/route-guards';
import {
  type PropertyInvalidationEvent,
  attachPropertyInvalidationSubscriber,
  createCoalescedPropertyRefresh,
  createPropertyInvalidationBus,
} from '@/features/access/property-invalidation';
import { createAgreementController } from '@/features/agreements/agreement-controller';
import type {
  AgreementDbClientLike,
  AgreementStayContextDbRow,
  AgreementTenantSummaryDbRow,
  RentAgreementDbRow,
  RentAgreementTermDbRow,
  RentBillingPeriodDbRow,
} from '@/features/agreements/types';
import { resolveFoundationOverviewMetrics } from '@/features/home/overview-metrics';
import {
  buildWardenInvitationDeepLink,
  extractInvitationToken,
} from '@/features/invitations/links';
import { createPaymentController } from '@/features/payments/payment-controller';
import type {
  FinancialAuditLogSummaryDbRow,
  PaymentAllocationDbRow,
  PaymentBillingPeriodDbRow,
  PaymentDbClientLike,
  PaymentDbRow,
  PaymentMethodDbRow,
  PaymentStayContextDbRow,
  PaymentTenantSummaryDbRow,
} from '@/features/payments/types';
import { createStayController } from '@/features/stays/stay-controller';
import type {
  StayDbClientLike,
  StayDbRow,
  StayPostgrestErrorLike,
} from '@/features/stays/types';
import { computePropertyStructureSummary } from '@/features/structure/occupancy';
import { createStructureController } from '@/features/structure/structure-controller';
import type {
  BedDbRow,
  BuildingDbRow,
  FloorDbRow,
  RoomDbRow,
  StructureDbClientLike,
} from '@/features/structure/types';
import { createTenantController } from '@/features/tenants/tenant-controller';
import type { TenantDbClientLike, TenantDbRow } from '@/features/tenants/types';
import { APP_ROUTES } from '@/types/navigation';

const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..', '..');

const PROP_1 = '11111111-1111-4111-8111-111111111111';
const PROP_2 = '22222222-2222-4222-8222-222222222222';
const USER_OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BLD_1 = 'b1111111-1111-4111-8111-111111111111';
const FLR_1 = 'f1111111-1111-4111-8111-111111111111';
const ROOM_1 = 'c1111111-1111-4111-8111-111111111111';
const BED_1 = 'd1111111-1111-4111-8111-111111111111';
const BED_2 = 'd2222222-2222-4222-8222-222222222222';
const TENANT_1 = '33333333-3333-4333-8333-333333333331';
const STAY_1 = '44444444-4444-4444-8444-444444444441';
const AGR_1 = '55555555-5555-4555-8555-555555555551';
const TERM_1 = '66666666-6666-4666-8666-666666666661';
const PAY_1 = '88888888-8888-4888-8888-888888888801';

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

interface UnifiedDbState {
  buildings: BuildingDbRow[];
  floors: FloorDbRow[];
  rooms: RoomDbRow[];
  beds: BedDbRow[];
  tenants: TenantDbRow[];
  stays: StayDbRow[];
  agreements: RentAgreementDbRow[];
  terms: RentAgreementTermDbRow[];
  periods: RentBillingPeriodDbRow[];
  payments: PaymentDbRow[];
  allocations: PaymentAllocationDbRow[];
  methods: PaymentMethodDbRow[];
  auditLogs: FinancialAuditLogSummaryDbRow[];
}

function createUnifiedMultiDomainHarness(options?: {
  seed?: Partial<UnifiedDbState>;
  initialUserId?: string | null;
  initialPropertyId?: string | null;
  initialRole?: 'owner' | 'warden' | null;
}) {
  const now = '2026-10-15T10:00:00Z';
  const db: UnifiedDbState = {
    buildings: options?.seed?.buildings ?? [
      {
        id: BLD_1,
        property_id: PROP_1,
        name: 'Main Block',
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      },
    ],
    floors: options?.seed?.floors ?? [
      {
        id: FLR_1,
        property_id: PROP_1,
        building_id: BLD_1,
        floor_label: 'First Floor',
        sort_order: 1,
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      },
    ],
    rooms: options?.seed?.rooms ?? [
      {
        id: ROOM_1,
        property_id: PROP_1,
        floor_id: FLR_1,
        room_label: '101',
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      },
    ],
    beds: options?.seed?.beds ?? [
      {
        id: BED_1,
        property_id: PROP_1,
        room_id: ROOM_1,
        bed_label: '101-A',
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      },
      {
        id: BED_2,
        property_id: PROP_1,
        room_id: ROOM_1,
        bed_label: '101-B',
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      },
    ],
    tenants: options?.seed?.tenants ?? [
      {
        id: TENANT_1,
        property_id: PROP_1,
        full_name: 'Aarav Sharma',
        phone_e164: '+919876543210',
        alternate_phone_e164: null,
        emergency_contact_name: null,
        emergency_contact_phone_e164: null,
        notes: null,
        status: 'active',
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      },
    ],
    stays: options?.seed?.stays ?? [],
    agreements: options?.seed?.agreements ?? [],
    terms: options?.seed?.terms ?? [],
    periods: options?.seed?.periods ?? [],
    payments: options?.seed?.payments ?? [],
    allocations: options?.seed?.allocations ?? [],
    methods: options?.seed?.methods ?? [
      {
        code: 'cash',
        label: 'Cash',
        requires_reference: false,
        is_active: true,
        sort_order: 1,
        created_at: now,
      },
      {
        code: 'upi',
        label: 'UPI',
        requires_reference: false,
        is_active: true,
        sort_order: 2,
        created_at: now,
      },
    ],
    auditLogs: options?.seed?.auditLogs ?? [],
  };

  let idSeq = 100;
  const nextUuid = (prefix: string) => {
    idSeq += 1;
    const suffix = String(idSeq).padStart(12, '0');
    return `${prefix}-0000-4000-8000-${suffix}`;
  };

  const bus = createPropertyInvalidationBus();
  const events: PropertyInvalidationEvent[] = [];
  bus.subscribe((event) => {
    events.push(event);
  });

  const hooks: {
    insertStayOverride?: StayDbClientLike['insertStay'];
    transferStayOverride?: StayDbClientLike['transferTenantBed'];
    vacateStayOverride?: StayDbClientLike['vacateStay'];
    createRoomOverride?: StructureDbClientLike['createRoom'];
    createBedOverride?: StructureDbClientLike['createBeds'];
    recordPaymentOverride?: PaymentDbClientLike['recordRentPayment'];
    createAgreementOverride?: AgreementDbClientLike['createRentAgreement'];
    listStaysOverride?: StayDbClientLike['listStaysForTenant'];
  } = {};

  const stayCalls = {
    insertCalls: 0,
    transferCalls: 0,
    vacateCalls: 0,
  };

  const refreshCounts = {
    structure: 0,
    tenants: 0,
    agreements: 0,
    payments: 0,
    home: 0,
  };

  const structureDb: StructureDbClientLike = {
    async listBuildings(propertyId) {
      return {
        data: db.buildings.filter((b) => b.property_id === propertyId),
        error: null,
      };
    },
    async createBuilding(input) {
      const row: BuildingDbRow = {
        id: nextUuid('b1111111'),
        property_id: input.propertyId,
        name: input.name,
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      };
      db.buildings.push(row);
      return { data: row, error: null };
    },
    async updateBuilding(input) {
      const row = db.buildings.find(
        (b) => b.property_id === input.propertyId && b.id === input.buildingId
      );
      if (!row) return { data: null, error: { code: '42501', message: 'Denied' } };
      if (input.name !== undefined) row.name = input.name;
      if (input.isActive !== undefined) row.is_active = input.isActive;
      return { data: { ...row }, error: null };
    },
    async listFloors(propertyId) {
      return {
        data: db.floors.filter((f) => f.property_id === propertyId),
        error: null,
      };
    },
    async createFloor(input) {
      const row: FloorDbRow = {
        id: nextUuid('f1111111'),
        property_id: input.propertyId,
        building_id: input.buildingId,
        floor_label: input.floorLabel,
        sort_order: input.sortOrder,
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      };
      db.floors.push(row);
      return { data: row, error: null };
    },
    async updateFloor(input) {
      const row = db.floors.find(
        (f) => f.property_id === input.propertyId && f.id === input.floorId
      );
      if (!row) return { data: null, error: { code: '42501', message: 'Denied' } };
      if (input.floorLabel !== undefined) row.floor_label = input.floorLabel;
      if (input.sortOrder !== undefined) row.sort_order = input.sortOrder;
      if (input.isActive !== undefined) row.is_active = input.isActive;
      return { data: { ...row }, error: null };
    },
    async listRooms(propertyId) {
      return {
        data: db.rooms.filter((r) => r.property_id === propertyId),
        error: null,
      };
    },
    async createRoom(input) {
      if (hooks.createRoomOverride) {
        return hooks.createRoomOverride(input);
      }
      const row: RoomDbRow = {
        id: nextUuid('c1111111'),
        property_id: input.propertyId,
        floor_id: input.floorId,
        room_label: input.roomLabel,
        is_active: true,
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      };
      db.rooms.push(row);
      return { data: row, error: null };
    },
    async updateRoom(input) {
      const row = db.rooms.find(
        (r) => r.property_id === input.propertyId && r.id === input.roomId
      );
      if (!row) return { data: null, error: { code: '42501', message: 'Denied' } };
      if (input.roomLabel !== undefined) row.room_label = input.roomLabel;
      if (input.isActive !== undefined) row.is_active = input.isActive;
      return { data: { ...row }, error: null };
    },
    async listBeds(propertyId) {
      return {
        data: db.beds.filter((b) => b.property_id === propertyId),
        error: null,
      };
    },
    async createBeds(input) {
      if (hooks.createBedOverride) {
        return hooks.createBedOverride(input);
      }
      const created: BedDbRow[] = input.bedLabels.map((label) => {
        const row: BedDbRow = {
          id: nextUuid('d1111111'),
          property_id: input.propertyId,
          room_id: input.roomId,
          bed_label: label,
          is_active: true,
          created_by: USER_OWNER,
          created_at: now,
          updated_at: now,
        };
        db.beds.push(row);
        return row;
      });
      return { data: created, error: null };
    },
    async updateBed(input) {
      const row = db.beds.find(
        (b) => b.property_id === input.propertyId && b.id === input.bedId
      );
      if (!row) return { data: null, error: { code: '42501', message: 'Denied' } };
      if (input.bedLabel !== undefined) row.bed_label = input.bedLabel;
      if (input.isActive !== undefined) row.is_active = input.isActive;
      return { data: { ...row }, error: null };
    },
    async listActiveStays(propertyId) {
      return {
        data: db.stays
          .filter((s) => s.property_id === propertyId && s.status === 'active')
          .map((s) => ({
            id: s.id,
            property_id: s.property_id,
            tenant_id: s.tenant_id,
            bed_id: s.bed_id,
            check_in_date: s.check_in_date,
            status: 'active' as const,
          })),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      return {
        data: db.tenants
          .filter((t) => t.property_id === propertyId && tenantIds.includes(t.id))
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
  };

  const tenantDb: TenantDbClientLike = {
    async listTenantsPage(params) {
      const matched = db.tenants.filter((t) => t.property_id === params.propertyId);
      return {
        data: matched.slice(params.offset, params.offset + params.limit),
        count: matched.length,
        error: null,
      };
    },
    async getTenantById(propertyId, tenantId) {
      return {
        data:
          db.tenants.find(
            (t) => t.property_id === propertyId && t.id === tenantId
          ) ?? null,
        error: null,
      };
    },
    async createTenant(payload) {
      const row: TenantDbRow = {
        id: nextUuid('33333333'),
        property_id: payload.propertyId,
        full_name: payload.fullName,
        phone_e164: payload.phoneE164,
        alternate_phone_e164: payload.alternatePhoneE164,
        emergency_contact_name: payload.emergencyContactName,
        emergency_contact_phone_e164: payload.emergencyContactPhoneE164,
        notes: payload.notes,
        status: 'active',
        created_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      };
      db.tenants.push(row);
      return { data: row, error: null };
    },
    async updateTenant(payload) {
      const row = db.tenants.find(
        (t) => t.property_id === payload.propertyId && t.id === payload.tenantId
      );
      if (!row) return { data: null, error: { code: '42501', message: 'Denied' } };
      if (payload.fullName !== undefined) row.full_name = payload.fullName;
      if (payload.status !== undefined) row.status = payload.status;
      return { data: { ...row }, error: null };
    },
    async listActiveStaysForProperty(propertyId) {
      return {
        data: db.stays.filter(
          (s) => s.property_id === propertyId && s.status === 'active'
        ),
        error: null,
      };
    },
    async listStaysForTenant(propertyId, tenantId) {
      return {
        data: db.stays.filter(
          (s) => s.property_id === propertyId && s.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listBedLocations(propertyId, bedIds) {
      return {
        data: db.beds
          .filter((b) => b.property_id === propertyId && bedIds.includes(b.id))
          .map((b) => {
            const room = db.rooms.find((r) => r.id === b.room_id) ?? null;
            const floor = room
              ? db.floors.find((f) => f.id === room.floor_id) ?? null
              : null;
            const building = floor
              ? db.buildings.find((bld) => bld.id === floor.building_id) ?? null
              : null;
            return {
              bed: {
                id: b.id,
                property_id: b.property_id,
                room_id: b.room_id,
                bed_label: b.bed_label,
              },
              room: room
                ? {
                    id: room.id,
                    property_id: room.property_id,
                    floor_id: room.floor_id,
                    room_label: room.room_label,
                  }
                : null,
              floor: floor
                ? {
                    id: floor.id,
                    property_id: floor.property_id,
                    building_id: floor.building_id,
                    floor_label: floor.floor_label,
                  }
                : null,
              building: building
                ? {
                    id: building.id,
                    property_id: building.property_id,
                    name: building.name,
                  }
                : null,
            };
          }),
        error: null,
      };
    },
  };

  const stayDb: StayDbClientLike = {
    async getStayById(propertyId, stayId) {
      return {
        data:
          db.stays.find(
            (s) => s.property_id === propertyId && s.id === stayId
          ) ?? null,
        error: null,
      };
    },
    async listStaysForTenant(propertyId, tenantId) {
      if (hooks.listStaysOverride) {
        return hooks.listStaysOverride(propertyId, tenantId);
      }
      return {
        data: db.stays.filter(
          (s) => s.property_id === propertyId && s.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listActiveStaysForProperty(propertyId) {
      return {
        data: db.stays.filter(
          (s) => s.property_id === propertyId && s.status === 'active'
        ),
        error: null,
      };
    },
    async listActiveTenantsForProperty(propertyId) {
      return {
        data: db.tenants
          .filter((t) => t.property_id === propertyId && t.status === 'active')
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
    async getTenantSummary(propertyId, tenantId) {
      const found = db.tenants.find(
        (t) => t.property_id === propertyId && t.id === tenantId
      );
      return {
        data: found
          ? {
              id: found.id,
              property_id: found.property_id,
              full_name: found.full_name,
              phone_e164: found.phone_e164,
              status: found.status,
            }
          : null,
        error: null,
      };
    },
    async insertStay(payload) {
      stayCalls.insertCalls += 1;
      if (hooks.insertStayOverride) {
        return hooks.insertStayOverride(payload);
      }
      const created: StayDbRow = {
        id: nextUuid('44444444'),
        property_id: payload.propertyId,
        tenant_id: payload.tenantId,
        bed_id: payload.bedId,
        previous_stay_id: null,
        check_in_date: payload.checkInDate,
        check_out_date: null,
        status: 'active',
        notes: payload.notes,
        created_by: payload.createdBy,
        closed_by: null,
        created_at: now,
        updated_at: now,
      };
      db.stays.push(created);
      return { data: created, error: null };
    },
    async transferTenantBed(payload) {
      stayCalls.transferCalls += 1;
      if (hooks.transferStayOverride) {
        return hooks.transferStayOverride(payload);
      }
      const existing = db.stays.find(
        (s) => s.id === payload.stayId && s.status === 'active'
      );
      if (!existing) {
        return { data: null, error: { code: '23514', message: 'Not active' } };
      }
      existing.status = 'transferred';
      existing.check_out_date = payload.transferDate;
      existing.closed_by = USER_OWNER;
      for (const agr of db.agreements) {
        if (agr.stay_id === existing.id && agr.status === 'active') {
          agr.status = 'ended';
          agr.end_date = payload.transferDate;
        }
      }
      const replacement: StayDbRow = {
        id: nextUuid('44444444'),
        property_id: existing.property_id,
        tenant_id: existing.tenant_id,
        bed_id: payload.targetBedId,
        previous_stay_id: existing.id,
        check_in_date: payload.transferDate,
        check_out_date: null,
        status: 'active',
        notes: payload.notes,
        created_by: USER_OWNER,
        closed_by: null,
        created_at: now,
        updated_at: now,
      };
      db.stays.push(replacement);
      return { data: replacement.id, error: null };
    },
    async vacateStay(payload) {
      stayCalls.vacateCalls += 1;
      if (hooks.vacateStayOverride) {
        return hooks.vacateStayOverride(payload);
      }
      const existing = db.stays.find(
        (s) =>
          s.property_id === payload.propertyId &&
          s.id === payload.stayId &&
          s.status === 'active'
      );
      if (!existing) {
        return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
      }
      existing.status = 'vacated';
      existing.check_out_date = payload.checkOutDate;
      existing.closed_by = payload.closedBy;
      for (const agr of db.agreements) {
        if (agr.stay_id === existing.id && agr.status === 'active') {
          agr.status = 'ended';
          agr.end_date = payload.checkOutDate;
        }
      }
      return { data: { ...existing }, error: null };
    },
    async updateActiveStayNotes(payload) {
      const existing = db.stays.find(
        (s) =>
          s.property_id === payload.propertyId &&
          s.id === payload.stayId &&
          s.status === 'active'
      );
      if (!existing) {
        return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
      }
      existing.notes = payload.notes;
      return { data: { ...existing }, error: null };
    },
    async getStayFinancialPrecheck(propertyId, stayId) {
      return {
        agreements: {
          data: db.agreements
            .filter((a) => a.property_id === propertyId && a.stay_id === stayId)
            .map((a) => ({
              id: a.id,
              status: a.status,
              start_date: a.start_date,
              end_date: a.end_date,
            })),
          error: null,
        },
        deposit: { data: null, error: null },
      };
    },
  };

  const toAgreementStay = (s: StayDbRow): AgreementStayContextDbRow => ({
    id: s.id,
    property_id: s.property_id,
    tenant_id: s.tenant_id,
    bed_id: s.bed_id,
    previous_stay_id: s.previous_stay_id,
    check_in_date: s.check_in_date,
    check_out_date: s.check_out_date,
    status: s.status,
  });

  const toAgreementTenant = (t: TenantDbRow): AgreementTenantSummaryDbRow => ({
    id: t.id,
    property_id: t.property_id,
    full_name: t.full_name,
    status: t.status,
  });

  const agreementDb: AgreementDbClientLike = {
    async listAgreementsForTenant(propertyId, tenantId) {
      return {
        data: db.agreements.filter(
          (a) => a.property_id === propertyId && a.tenant_id === tenantId
        ),
        error: null,
      };
    },
    async listAgreementsForStay(propertyId, stayId) {
      return {
        data: db.agreements.filter(
          (a) => a.property_id === propertyId && a.stay_id === stayId
        ),
        error: null,
      };
    },
    async getAgreementById(propertyId, agreementId) {
      return {
        data:
          db.agreements.find(
            (a) => a.property_id === propertyId && a.id === agreementId
          ) ?? null,
        error: null,
      };
    },
    async listAgreementsForProperty(propertyId, { limit, offset }) {
      return {
        data: db.agreements
          .filter((a) => a.property_id === propertyId)
          .slice(offset, offset + limit),
        error: null,
      };
    },
    async listTermsForAgreementIds(propertyId, agreementIds) {
      return {
        data: db.terms.filter(
          (t) =>
            t.property_id === propertyId && agreementIds.includes(t.agreement_id)
        ),
        error: null,
      };
    },
    async listBillingPeriodsForAgreementIds(propertyId, agreementIds) {
      return {
        data: db.periods.filter(
          (p) =>
            p.property_id === propertyId && agreementIds.includes(p.agreement_id)
        ),
        error: null,
      };
    },
    async getStayById(propertyId, stayId) {
      const found = db.stays.find(
        (s) => s.property_id === propertyId && s.id === stayId
      );
      return { data: found ? toAgreementStay(found) : null, error: null };
    },
    async listStaysForIds(propertyId, stayIds) {
      return {
        data: db.stays
          .filter((s) => s.property_id === propertyId && stayIds.includes(s.id))
          .map(toAgreementStay),
        error: null,
      };
    },
    async listActiveStaysForProperty(propertyId) {
      return {
        data: db.stays
          .filter((s) => s.property_id === propertyId && s.status === 'active')
          .map(toAgreementStay),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      return {
        data: db.tenants
          .filter((t) => t.property_id === propertyId && tenantIds.includes(t.id))
          .map(toAgreementTenant),
        error: null,
      };
    },
    async createRentAgreement(payload) {
      if (hooks.createAgreementOverride) {
        return hooks.createAgreementOverride(payload);
      }
      const stay = db.stays.find(
        (s) => s.property_id === payload.propertyId && s.id === payload.stayId
      );
      if (!stay) {
        return { data: null, error: { code: '23503', message: 'Missing stay' } };
      }
      const agreementId = nextUuid('55555555');
      db.agreements.push({
        id: agreementId,
        property_id: payload.propertyId,
        stay_id: payload.stayId,
        tenant_id: stay.tenant_id,
        agreement_number: payload.agreementNumber ?? null,
        billing_cycle: payload.billingCycle,
        start_date: payload.startDate,
        end_date: payload.endDate ?? null,
        due_day: payload.dueDay,
        status: payload.activate ? 'active' : 'draft',
        notes: payload.notes ?? null,
        created_by: USER_OWNER,
        updated_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      });
      db.terms.push({
        id: nextUuid('66666666'),
        property_id: payload.propertyId,
        agreement_id: agreementId,
        effective_from: payload.startDate,
        rent_amount_paise: payload.rentAmountPaise,
        notes: payload.termNotes ?? null,
        created_by: USER_OWNER,
        created_at: now,
      });
      return { data: agreementId, error: null };
    },
    async updateDraftAgreement() {
      return { data: null, error: { code: '42501', message: 'Unused' } };
    },
    async transitionAgreementStatus(propertyId, agreementId, _expected, patch) {
      const agr = db.agreements.find(
        (a) => a.property_id === propertyId && a.id === agreementId
      );
      if (!agr) return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
      agr.status = patch.status;
      if (patch.end_date !== undefined) agr.end_date = patch.end_date;
      return { data: { ...agr }, error: null };
    },
    async insertAgreementTerm() {
      return { data: null, error: { code: '42501', message: 'Unused' } };
    },
    async updateDraftAgreementTerm() {
      return { data: null, error: { code: '42501', message: 'Unused' } };
    },
    async previewAgreementRentSchedule() {
      return { data: [], error: null };
    },
    async generateRentBillingPeriods() {
      return { data: 0, error: null };
    },
  };

  const toPaymentStay = (s: StayDbRow): PaymentStayContextDbRow => ({
    id: s.id,
    property_id: s.property_id,
    tenant_id: s.tenant_id,
    bed_id: s.bed_id,
    previous_stay_id: s.previous_stay_id,
    check_in_date: s.check_in_date,
    check_out_date: s.check_out_date,
    status: s.status,
  });

  const toPaymentTenant = (t: TenantDbRow): PaymentTenantSummaryDbRow => ({
    id: t.id,
    property_id: t.property_id,
    full_name: t.full_name,
    status: t.status,
  });

  const toPaymentPeriod = (p: RentBillingPeriodDbRow): PaymentBillingPeriodDbRow => ({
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
    created_at: p.created_at,
  });

  const paymentDb: PaymentDbClientLike = {
    async listPaymentMethods() {
      return { data: [...db.methods], error: null };
    },
    async listPaymentsForProperty(propertyId, opts) {
      const list = db.payments.filter(
        (p) =>
          p.property_id === propertyId &&
          (!opts.statusFilter ||
            opts.statusFilter === 'all' ||
            p.status === opts.statusFilter)
      );
      return {
        data: list.slice(opts.offset, opts.offset + opts.limit),
        error: null,
      };
    },
    async listPaymentsForStay(propertyId, stayId) {
      return {
        data: db.payments.filter(
          (p) => p.property_id === propertyId && p.stay_id === stayId
        ),
        error: null,
      };
    },
    async getPaymentById(propertyId, paymentId) {
      return {
        data:
          db.payments.find(
            (p) => p.property_id === propertyId && p.id === paymentId
          ) ?? null,
        error: null,
      };
    },
    async getPaymentByIdempotencyKey(propertyId, idempotencyKey) {
      return {
        data:
          db.payments.find(
            (p) =>
              p.property_id === propertyId && p.idempotency_key === idempotencyKey
          ) ?? null,
        error: null,
      };
    },
    async getPaymentBySupersedesPaymentId(propertyId, supersedesPaymentId) {
      return {
        data:
          db.payments.find(
            (p) =>
              p.property_id === propertyId &&
              p.supersedes_payment_id === supersedesPaymentId
          ) ?? null,
        error: null,
      };
    },
    async listSupersedingPaymentsForIds(propertyId, supersededIds) {
      return {
        data: db.payments.filter(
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
          db.allocations.find(
            (a) => a.property_id === propertyId && a.id === allocationId
          ) ?? null,
        error: null,
      };
    },
    async listAllocationsForPaymentIds(propertyId, paymentIds) {
      return {
        data: db.allocations.filter(
          (a) => a.property_id === propertyId && paymentIds.includes(a.payment_id)
        ),
        error: null,
      };
    },
    async listAllocationsForStay(propertyId, stayId) {
      return {
        data: db.allocations.filter(
          (a) => a.property_id === propertyId && a.stay_id === stayId
        ),
        error: null,
      };
    },
    async listBillingPeriodsForIds(propertyId, periodIds) {
      return {
        data: db.periods
          .filter((p) => p.property_id === propertyId && periodIds.includes(p.id))
          .map(toPaymentPeriod),
        error: null,
      };
    },
    async listBillingPeriodsForStay(propertyId, stayId) {
      return {
        data: db.periods
          .filter((p) => p.property_id === propertyId && p.stay_id === stayId)
          .map(toPaymentPeriod),
        error: null,
      };
    },
    async getStayById(propertyId, stayId) {
      const found = db.stays.find(
        (s) => s.property_id === propertyId && s.id === stayId
      );
      return { data: found ? toPaymentStay(found) : null, error: null };
    },
    async listStaysForTenant(propertyId, tenantId) {
      return {
        data: db.stays
          .filter((s) => s.property_id === propertyId && s.tenant_id === tenantId)
          .map(toPaymentStay),
        error: null,
      };
    },
    async listStaysForIds(propertyId, stayIds) {
      return {
        data: db.stays
          .filter((s) => s.property_id === propertyId && stayIds.includes(s.id))
          .map(toPaymentStay),
        error: null,
      };
    },
    async listTenantsByIds(propertyId, tenantIds) {
      return {
        data: db.tenants
          .filter((t) => t.property_id === propertyId && tenantIds.includes(t.id))
          .map(toPaymentTenant),
        error: null,
      };
    },
    async listFinancialAuditLogsForPayment(propertyId, paymentId) {
      return {
        data: db.auditLogs.filter(
          (row) => row.property_id === propertyId && row.payment_id === paymentId
        ),
        error: null,
      };
    },
    async listFinancialAuditLogsForProperty(propertyId) {
      return {
        data: db.auditLogs.filter((row) => row.property_id === propertyId),
        error: null,
      };
    },
    async recordRentPayment(payload) {
      if (hooks.recordPaymentOverride) {
        return hooks.recordPaymentOverride(payload);
      }
      const stay = db.stays.find((s) => s.id === payload.stayId);
      assert.ok(stay);
      const paymentId = nextUuid('88888888');
      db.payments.push({
        id: paymentId,
        property_id: stay.property_id,
        stay_id: payload.stayId,
        tenant_id: stay.tenant_id,
        payment_date: payload.paymentDate,
        amount_paise: payload.amountPaise,
        payment_method_code: payload.paymentMethodCode,
        reference: payload.reference,
        notes: payload.notes,
        status: 'posted',
        reversed_at: null,
        reversed_by: null,
        reversal_reason: null,
        supersedes_payment_id: null,
        idempotency_key: payload.idempotencyKey,
        idempotency_request_hash: null,
        recorded_by: USER_OWNER,
        created_at: now,
        updated_at: now,
      });
      return { data: paymentId, error: null };
    },
    async allocatePaymentToPeriod() {
      return { data: null, error: { code: '42501', message: 'Unused' } };
    },
    async reversePaymentAllocation() {
      return { error: null };
    },
    async reverseRentPayment() {
      return { error: null };
    },
    async recordReplacementPayment() {
      return { data: null, error: { code: '42501', message: 'Unused' } };
    },
  };

  const structureController = createStructureController({
    resolveClient: () => ({ ok: true, client: structureDb }),
    invalidationBus: bus,
  });

  const tenantController = createTenantController({
    resolveClient: () => ({ ok: true, client: tenantDb }),
  });

  const stayController = createStayController({
    resolveClient: () => ({ ok: true, client: stayDb }),
    invalidationBus: bus,
    getTodayIst: () => '2026-10-15',
  });

  const agreementController = createAgreementController({
    resolveClient: () => ({ ok: true, client: agreementDb }),
    invalidationBus: bus,
    getTodayIst: () => '2026-10-15',
  });

  const paymentController = createPaymentController({
    resolveClient: () => ({ ok: true, client: paymentDb }),
    invalidationBus: bus,
    getTodayIst: () => '2026-10-15',
  });

  let activeUserId =
    options?.initialUserId === undefined ? USER_OWNER : options.initialUserId;
  let activePropertyId =
    options?.initialPropertyId === undefined ? PROP_1 : options.initialPropertyId;
  let activeRole: 'owner' | 'warden' | null =
    options?.initialRole === undefined ? 'owner' : options.initialRole;
  let unsubscribers: (() => void)[] = [];

  function attachSubscribers(userId: string | null, propertyId: string | null) {
    for (const unsub of unsubscribers) {
      unsub();
    }
    unsubscribers = [];
    if (!userId || !propertyId) {
      return;
    }

    unsubscribers.push(
      attachPropertyInvalidationSubscriber({
        bus,
        userId,
        propertyId,
        targetDomains: ['structure'],
        ignoreSources: ['structure'],
        onInvalidate: async () => {
          refreshCounts.structure += 1;
          await structureController.refreshStructure();
        },
      }),
      attachPropertyInvalidationSubscriber({
        bus,
        userId,
        propertyId,
        targetDomains: ['tenants'],
        onInvalidate: async () => {
          refreshCounts.tenants += 1;
          const jobs: Promise<void>[] = [tenantController.refreshDirectory()];
          if (tenantController.getSnapshot().detail.tenantId) {
            jobs.push(tenantController.refreshTenantDetail());
          }
          await Promise.all(jobs);
        },
      }),
      attachPropertyInvalidationSubscriber({
        bus,
        userId,
        propertyId,
        targetDomains: ['agreements'],
        ignoreSources: ['agreements'],
        onInvalidate: async () => {
          refreshCounts.agreements += 1;
          await agreementController.refreshLoadedAgreementViews();
        },
      }),
      attachPropertyInvalidationSubscriber({
        bus,
        userId,
        propertyId,
        targetDomains: ['payments'],
        ignoreSources: ['payments'],
        onInvalidate: async () => {
          refreshCounts.payments += 1;
          await paymentController.refreshLoadedFinancialViews();
        },
      }),
      attachPropertyInvalidationSubscriber({
        bus,
        userId,
        propertyId,
        targetDomains: ['home'],
        onInvalidate: async () => {
          refreshCounts.home += 1;
        },
      })
    );
  }

  function syncAll(next: {
    userId?: string | null;
    propertyId?: string | null;
    role?: 'owner' | 'warden' | null;
  }) {
    if (next.userId !== undefined) activeUserId = next.userId;
    if (next.propertyId !== undefined) activePropertyId = next.propertyId;
    if (next.role !== undefined) activeRole = next.role;

    const accessPayload = {
      userId: activeUserId,
      activePropertyId,
      activeRole,
      propertyStatus: 'active' as const,
      isAccessResolving: false,
    };

    structureController.syncAccess(accessPayload);
    tenantController.syncAccess(accessPayload);
    stayController.syncAccess(accessPayload);
    agreementController.syncAccess(accessPayload);
    paymentController.syncAccess(accessPayload);
    attachSubscribers(activeUserId, activePropertyId);
  }

  syncAll({});

  function dispose() {
    for (const unsub of unsubscribers) {
      unsub();
    }
    unsubscribers = [];
    structureController.dispose();
    tenantController.dispose();
    stayController.dispose();
    agreementController.dispose();
    paymentController.dispose();
  }

  return {
    db,
    bus,
    events,
    hooks,
    stayCalls,
    refreshCounts,
    structureController,
    tenantController,
    stayController,
    agreementController,
    paymentController,
    syncAll,
    dispose,
  };
}

describe('Stage 12 Phase 1 — Hygiene, Route Guards & Cross-Provider Invalidation', () => {
  it('1-5. evaluates /payments/replace/[paymentId] as owner-only across all access states', () => {
    const route: AppRouteIdentifier = '/payments/replace/[paymentId]';

    const ownerDecision = evaluateRouteNavigation(route, makeRoutingInput());
    assert.deepEqual(ownerDecision, { allowed: true, redirectTo: null });

    const wardenDecision = evaluateRouteNavigation(
      route,
      makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
    );
    assert.deepEqual(wardenDecision, { allowed: false, redirectTo: '/' });

    const unauthDecision = evaluateRouteNavigation(
      route,
      makeRoutingInput({
        isAuthenticated: false,
        accessStatus: 'unauthenticated',
        activeRole: null,
      })
    );
    assert.deepEqual(unauthDecision, { allowed: false, redirectTo: '/sign-in' });

    const loadingAuthDecision = evaluateRouteNavigation(
      route,
      makeRoutingInput({ isAuthLoading: true })
    );
    assert.deepEqual(loadingAuthDecision, {
      allowed: false,
      redirectTo: '/loading',
    });

    const loadingAccessDecision = evaluateRouteNavigation(
      route,
      makeRoutingInput({ accessStatus: 'loading', activeRole: null })
    );
    assert.deepEqual(loadingAccessDecision, {
      allowed: false,
      redirectTo: '/loading',
    });

    const archivedDecision = evaluateRouteNavigation(
      route,
      makeRoutingInput({
        accessStatus: 'no_access',
        activeRole: null,
        archivedPropertyCount: 1,
      })
    );
    assert.deepEqual(archivedDecision, {
      allowed: false,
      redirectTo: '/no-access',
    });

    const revokedDecision = evaluateRouteNavigation(
      route,
      makeRoutingInput({
        accessStatus: 'no_access',
        activeRole: null,
        inactiveMembershipCount: 1,
      })
    );
    assert.deepEqual(revokedDecision, {
      allowed: false,
      redirectTo: '/no-access',
    });

    const unassignedNewOwnerDecision = evaluateRouteNavigation(
      route,
      makeRoutingInput({
        accessStatus: 'no_access',
        activeRole: null,
        onboardingStatus: 'incomplete',
      })
    );
    assert.deepEqual(unassignedNewOwnerDecision, {
      allowed: false,
      redirectTo: '/onboarding',
    });
  });

  it('6. keeps invitation routes, deep links, and clean workspace paths valid after cleanup', () => {
    assert.equal(APP_ROUTES.INVITE, '/invite');
    assert.equal(
      fs.existsSync(path.join(WORKSPACE_ROOT, 'src/app/(auth)/invite.tsx')),
      false
    );
    assert.equal(
      fs.existsSync(path.join(WORKSPACE_ROOT, 'src/app/%28app%29')),
      false
    );
    assert.equal(
      fs.existsSync(
        path.join(WORKSPACE_ROOT, 'src/features/settings/UiFoundationPreview.tsx')
      ),
      false
    );
    assert.equal(
      fs.existsSync(path.join(WORKSPACE_ROOT, 'src/app/(auth)/invite/index.tsx')),
      true
    );
    assert.equal(
      fs.existsSync(
        path.join(WORKSPACE_ROOT, 'src/app/(auth)/invite/[token].tsx')
      ),
      true
    );

    for (const snapshot of [
      makeRoutingInput({ isAuthenticated: false, accessStatus: 'unauthenticated', activeRole: null }),
      makeRoutingInput({ isAuthLoading: true }),
      makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' }),
      makeRoutingInput({ accessStatus: 'no_access', activeRole: null, inactiveMembershipCount: 1 }),
    ]) {
      assert.deepEqual(evaluateRouteNavigation('/invite', snapshot), {
        allowed: true,
        redirectTo: null,
      });
      assert.deepEqual(evaluateRouteNavigation('/invite/[token]', snapshot), {
        allowed: true,
        redirectTo: null,
      });
    }

    const token = `binro_inv_${'ab12cd34'.repeat(8)}`;
    const link = buildWardenInvitationDeepLink(token);
    assert.equal(link, `binro-pg://invite/${token}`);
    assert.deepEqual(extractInvitationToken(link), { ok: true, token });
    assert.deepEqual(extractInvitationToken(`binro-pg://invite?token=${token}`), {
      ok: true,
      token,
    });
    assert.deepEqual(
      extractInvitationToken(`https://binro.app/invite/${token}`),
      { ok: true, token }
    );
  });

  it('7. stay allocation updates Structure, Tenant, Agreement, Payment, and Home state', async () => {
    const h = createUnifiedMultiDomainHarness();
    try {
      await h.tenantController.loadTenantDetail(TENANT_1);
      await h.agreementController.loadPropertyHub();
      await h.agreementController.loadTenantAgreements(TENANT_1);
      await h.paymentController.loadStayPayments(TENANT_1);
      await h.paymentController.loadPropertyLedger();
      await flushMicrotasks();

      assert.equal(h.structureController.getSnapshot().activeStays.length, 0);
      assert.equal(h.tenantController.getSnapshot().detail.activeStay, null);
      assert.equal(
        h.agreementController.getSnapshot().hub.activeStaysWithoutAgreement.length,
        0
      );
      assert.equal(h.paymentController.getSnapshot().stayPayments.stays.length, 0);

      const allocRes = await h.stayController.allocateTenant(
        {
          tenantId: TENANT_1,
          bedId: BED_1,
          checkInDate: '2026-10-10',
          notes: 'Allocated in Room 101',
        },
        { tenantStatus: 'active', tenantHasActiveStay: false }
      );
      assert.equal(allocRes.ok, true);
      await flushMicrotasks();

      assert.equal(h.structureController.getSnapshot().activeStays.length, 1);
      assert.equal(h.structureController.getSnapshot().activeStays[0]?.bedId, BED_1);

      const tenantSnap = h.tenantController.getSnapshot();
      assert.equal(tenantSnap.detail.activeStay?.bedId, BED_1);
      assert.equal(tenantSnap.items[0]?.activeStay?.bedId, BED_1);

      const hub = h.agreementController.getSnapshot().hub;
      assert.equal(hub.activeStaysWithoutAgreement.length, 1);
      assert.equal(
        hub.activeStaysWithoutAgreement[0]?.stayId,
        allocRes.ok ? allocRes.data.id : ''
      );

      assert.equal(h.paymentController.getSnapshot().stayPayments.stays.length, 1);
      assert.equal(h.bus.getVersion(PROP_1, 'home'), 1);
      assert.equal(h.refreshCounts.structure, 1);
      assert.equal(h.refreshCounts.tenants, 1);
      assert.equal(h.refreshCounts.agreements, 1);
      assert.equal(h.refreshCounts.payments, 1);
      assert.equal(h.refreshCounts.home, 1);
    } finally {
      h.dispose();
    }
  });

  it('8. stay transfer updates old/new stay, Structure occupancy, Tenant history, Agreement attention & Payment views', async () => {
    const initialStay: StayDbRow = {
      id: STAY_1,
      property_id: PROP_1,
      tenant_id: TENANT_1,
      bed_id: BED_1,
      previous_stay_id: null,
      check_in_date: '2026-09-01',
      check_out_date: null,
      status: 'active',
      notes: null,
      created_by: USER_OWNER,
      closed_by: null,
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    };
    const initialAgreement: RentAgreementDbRow = {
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
    };
    const initialTerm: RentAgreementTermDbRow = {
      id: TERM_1,
      property_id: PROP_1,
      agreement_id: AGR_1,
      effective_from: '2026-09-01',
      rent_amount_paise: 850000,
      notes: null,
      created_by: USER_OWNER,
      created_at: '2026-09-01T00:00:00Z',
    };
    const initialPayment: PaymentDbRow = {
      id: PAY_1,
      property_id: PROP_1,
      stay_id: STAY_1,
      tenant_id: TENANT_1,
      payment_date: '2026-09-05',
      amount_paise: 850000,
      payment_method_code: 'upi',
      reference: 'UTR1',
      notes: null,
      status: 'posted',
      reversed_at: null,
      reversed_by: null,
      reversal_reason: null,
      supersedes_payment_id: null,
      idempotency_key: 'idem-1',
      idempotency_request_hash: null,
      recorded_by: USER_OWNER,
      created_at: '2026-09-05T00:00:00Z',
      updated_at: '2026-09-05T00:00:00Z',
    };

    const h = createUnifiedMultiDomainHarness({
      seed: {
        stays: [initialStay],
        agreements: [initialAgreement],
        terms: [initialTerm],
        payments: [initialPayment],
      },
    });

    try {
      await h.tenantController.loadTenantDetail(TENANT_1);
      await h.agreementController.loadPropertyHub();
      await h.agreementController.loadTenantAgreements(TENANT_1);
      await h.paymentController.loadStayPayments(TENANT_1);
      await h.paymentController.loadPropertyLedger();
      await flushMicrotasks();

      const transferRes = await h.stayController.transferTenant(
        {
          stayId: STAY_1,
          targetBedId: BED_2,
          transferDate: '2026-10-15',
          notes: 'Moved to 101-B',
        },
        {
          id: STAY_1,
          propertyId: PROP_1,
          tenantId: TENANT_1,
          bedId: BED_1,
          previousStayId: null,
          checkInDate: '2026-09-01',
          checkOutDate: null,
          status: 'active',
          notes: null,
          createdBy: USER_OWNER,
          closedBy: null,
          createdAt: '2026-09-01T00:00:00Z',
          updatedAt: '2026-09-01T00:00:00Z',
        }
      );
      assert.equal(transferRes.ok, true);
      await flushMicrotasks();

      // Structure: only new bed active stay remains
      const structureSnap = h.structureController.getSnapshot();
      assert.equal(structureSnap.activeStays.length, 1);
      assert.equal(structureSnap.activeStays[0]?.bedId, BED_2);
      assert.equal(
        structureSnap.activeStays[0]?.stayId,
        transferRes.ok ? transferRes.data.id : ''
      );

      // Tenant: active stay moved to BED_2, history shows both stays
      const detail = h.tenantController.getSnapshot().detail;
      assert.equal(detail.activeStay?.bedId, BED_2);
      assert.equal(detail.stays.length, 2);
      assert.equal(
        detail.stays.find((s) => s.id === STAY_1)?.status,
        'transferred'
      );

      // Agreement: old agreement ended, new stay surfaced under activeStaysWithoutAgreement
      const agrSnap = h.agreementController.getSnapshot();
      assert.equal(
        agrSnap.tenantAgreements.bundles[0]?.agreement.status,
        'ended'
      );
      assert.equal(agrSnap.hub.activeStaysWithoutAgreement.length, 1);
      assert.equal(
        agrSnap.hub.activeStaysWithoutAgreement[0]?.previousStayId,
        STAY_1
      );

      // Payment: stayPayments updated with new stay entry + historical posted payment preserved
      const paySnap = h.paymentController.getSnapshot();
      assert.equal(paySnap.stayPayments.stays.length, 2);
      assert.equal(paySnap.ledger.summary.postedTotalPaise, 850000);
      assert.equal(h.bus.getVersion(PROP_1, 'home'), 1);
    } finally {
      h.dispose();
    }
  });

  it('9. stay checkout (vacateStay) updates stay, Structure occupancy, Tenant history, Agreement, Payment & Home', async () => {
    const initialStay: StayDbRow = {
      id: STAY_1,
      property_id: PROP_1,
      tenant_id: TENANT_1,
      bed_id: BED_1,
      previous_stay_id: null,
      check_in_date: '2026-09-01',
      check_out_date: null,
      status: 'active',
      notes: null,
      created_by: USER_OWNER,
      closed_by: null,
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    };
    const h = createUnifiedMultiDomainHarness({ seed: { stays: [initialStay] } });
    try {
      await h.tenantController.loadTenantDetail(TENANT_1);
      await h.agreementController.loadPropertyHub();
      await h.paymentController.loadStayPayments(TENANT_1, STAY_1);
      await flushMicrotasks();

      assert.equal(h.structureController.getSnapshot().activeStays.length, 1);
      assert.equal(
        h.agreementController.getSnapshot().hub.activeStaysWithoutAgreement.length,
        1
      );

      const vacateRes = await h.stayController.vacateStay(
        {
          stayId: STAY_1,
          checkOutDate: '2026-10-15',
          notes: 'Checked out cleanly',
        },
        {
          id: STAY_1,
          propertyId: PROP_1,
          tenantId: TENANT_1,
          bedId: BED_1,
          previousStayId: null,
          checkInDate: '2026-09-01',
          checkOutDate: null,
          status: 'active',
          notes: null,
          createdBy: USER_OWNER,
          closedBy: null,
          createdAt: '2026-09-01T00:00:00Z',
          updatedAt: '2026-09-01T00:00:00Z',
        }
      );
      assert.equal(vacateRes.ok, true);
      await flushMicrotasks();

      assert.equal(h.structureController.getSnapshot().activeStays.length, 0);
      assert.equal(h.tenantController.getSnapshot().detail.activeStay, null);
      assert.equal(
        h.tenantController.getSnapshot().detail.stays[0]?.status,
        'vacated'
      );
      assert.equal(
        h.agreementController.getSnapshot().hub.activeStaysWithoutAgreement.length,
        0
      );
      assert.equal(
        h.paymentController.getSnapshot().stayPayments.stays[0]?.status,
        'vacated'
      );
      assert.equal(h.bus.getVersion(PROP_1, 'home'), 1);
    } finally {
      h.dispose();
    }
  });

  it('10. failed stay and structure mutations never emit success invalidations or trigger dependent refreshes', async () => {
    const h = createUnifiedMultiDomainHarness();
    try {
      await h.agreementController.loadPropertyHub();
      await h.paymentController.loadPropertyLedger();
      await flushMicrotasks();

      h.hooks.insertStayOverride = async () => ({
        data: null,
        error: { code: '23505', message: 'unique_violation' } as StayPostgrestErrorLike,
      });

      const failedAlloc = await h.stayController.allocateTenant(
        { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-15' },
        { tenantStatus: 'active', tenantHasActiveStay: false }
      );
      assert.equal(failedAlloc.ok, false);

      h.hooks.createRoomOverride = async () => ({
        data: null,
        error: { code: '42501', message: 'permission denied' },
      });
      const failedRoom = await h.structureController.createRoom({
        floorId: FLR_1,
        roomLabel: '102',
      });
      assert.equal(failedRoom.ok, false);
      await flushMicrotasks();

      assert.equal(h.events.length, 0);
      assert.equal(
        h.bus.getDomainsVersion(PROP_1, [
          'structure',
          'tenants',
          'stays',
          'agreements',
          'payments',
          'home',
        ]),
        0
      );
      assert.equal(h.refreshCounts.agreements, 0);
      assert.equal(h.refreshCounts.payments, 0);
      assert.equal(h.refreshCounts.home, 0);
    } finally {
      h.dispose();
    }
  });

  it('11. unresolved ambiguous stay mutation preserves no-unsafe-retry and emits no success invalidation', async () => {
    const h = createUnifiedMultiDomainHarness();
    try {
      h.hooks.insertStayOverride = async () => {
        throw new TypeError('Network request failed');
      };
      // Reconciliation check finds nothing
      h.hooks.listStaysOverride = async () => ({ data: [], error: null });

      const res = await h.stayController.allocateTenant(
        { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-15' },
        { tenantStatus: 'active', tenantHasActiveStay: false }
      );

      assert.equal(res.ok, false);
      if (!res.ok) {
        assert.equal(res.outcome, 'ambiguous');
      }
      assert.equal(h.stayCalls.insertCalls, 1);
      assert.equal(h.stayController.getSnapshot().isReconciling, false);
      assert.equal(h.events.length, 0);
      assert.equal(h.refreshCounts.home, 0);
      assert.equal(h.refreshCounts.agreements, 0);
      assert.equal(h.refreshCounts.payments, 0);
    } finally {
      h.dispose();
    }
  });

  it('12. active property switch mid-operation drops stale async responses cleanly', async () => {
    const deferredStays = createDeferred<{ data: StayDbRow[] | null; error: null }>();
    const h = createUnifiedMultiDomainHarness({
      seed: {
        buildings: [
          {
            id: BLD_1,
            property_id: PROP_1,
            name: 'Prop1 Block',
            is_active: true,
            created_by: USER_OWNER,
            created_at: '2026-10-01T00:00:00Z',
            updated_at: '2026-10-01T00:00:00Z',
          },
          {
            id: 'b2222222-2222-4222-8222-222222222222',
            property_id: PROP_2,
            name: 'Prop2 Block',
            is_active: true,
            created_by: USER_OWNER,
            created_at: '2026-10-01T00:00:00Z',
            updated_at: '2026-10-01T00:00:00Z',
          },
        ],
      },
    });
    try {
      h.hooks.listStaysOverride = async (propertyId) => {
        if (propertyId === PROP_1) {
          return deferredStays.promise;
        }
        return { data: [], error: null };
      };

      const pendingSummary = h.stayController.loadTenantSummary(TENANT_1);
      const pendingDetail = h.tenantController.loadTenantDetail(TENANT_1);

      // Switch active property to PROP_2 while PROP_1 requests are in flight
      h.syncAll({ propertyId: PROP_2 });
      await flushMicrotasks();

      // Now publish a late invalidation for PROP_1; PROP_2 subscribers must ignore it
      h.bus.publish({
        propertyId: PROP_1,
        userId: USER_OWNER,
        source: 'stays',
        domains: ['structure', 'tenants', 'stays', 'agreements', 'payments', 'home'],
        reason: 'confirmed',
      });

      deferredStays.resolve({
        data: [
          {
            id: STAY_1,
            property_id: PROP_1,
            tenant_id: TENANT_1,
            bed_id: BED_1,
            previous_stay_id: null,
            check_in_date: '2026-10-10',
            check_out_date: null,
            status: 'active',
            notes: null,
            created_by: USER_OWNER,
            closed_by: null,
            created_at: '2026-10-10T00:00:00Z',
            updated_at: '2026-10-10T00:00:00Z',
          },
        ],
        error: null,
      });

      const summaryRes = await pendingSummary;
      await pendingDetail;
      await flushMicrotasks();

      assert.equal(summaryRes.ok, false);
      assert.equal(h.structureController.getSnapshot().propertyId, PROP_2);
      assert.equal(
        h.structureController.getSnapshot().buildings[0]?.name,
        'Prop2 Block'
      );
      assert.equal(h.tenantController.getSnapshot().propertyId, PROP_2);
      assert.equal(h.tenantController.getSnapshot().detail.tenantId, null);
      assert.equal(h.bus.getVersion(PROP_2, 'home'), 0);
      assert.equal(h.refreshCounts.home, 0);
    } finally {
      h.dispose();
    }
  });

  it('13. reconciled stay, agreement, and payment mutations publish reconciled invalidations once and refresh dependents', async () => {
    const h = createUnifiedMultiDomainHarness();
    try {
      await h.agreementController.loadPropertyHub();
      await h.paymentController.loadPropertyLedger();
      await flushMicrotasks();

      // A. Reconciled stay allocation: DB wrote row before network timed out
      let reconciledStayId = '';
      h.hooks.insertStayOverride = async (payload) => {
        reconciledStayId = '44444444-4444-4444-8444-444444444499';
        h.db.stays.push({
          id: reconciledStayId,
          property_id: payload.propertyId,
          tenant_id: payload.tenantId,
          bed_id: payload.bedId,
          previous_stay_id: null,
          check_in_date: payload.checkInDate,
          check_out_date: null,
          status: 'active',
          notes: payload.notes,
          created_by: payload.createdBy,
          closed_by: null,
          created_at: '2026-10-15T00:00:00Z',
          updated_at: '2026-10-15T00:00:00Z',
        });
        throw new TypeError('Network request failed');
      };

      const stayReconcile = await h.stayController.allocateTenant(
        { tenantId: TENANT_1, bedId: BED_1, checkInDate: '2026-10-15' },
        { tenantStatus: 'active', tenantHasActiveStay: false }
      );
      assert.equal(stayReconcile.ok, true);
      if (stayReconcile.ok) {
        assert.equal(stayReconcile.reconciled, true);
      }
      assert.equal(h.stayController.getSnapshot().lastOutcome, 'reconciled');
      await flushMicrotasks();

      assert.equal(h.events[0]?.source, 'stays');
      assert.equal(h.events[0]?.reason, 'reconciled');
      assert.equal(h.structureController.getSnapshot().activeStays.length, 1);

      // B. Reconciled agreement creation
      h.hooks.createAgreementOverride = async (payload) => {
        const agrId = '55555555-5555-4555-8555-555555555599';
        h.db.agreements.push({
          id: agrId,
          property_id: payload.propertyId,
          stay_id: payload.stayId,
          tenant_id: TENANT_1,
          agreement_number: null,
          billing_cycle: payload.billingCycle,
          start_date: payload.startDate,
          end_date: payload.endDate ?? null,
          due_day: payload.dueDay,
          status: 'active',
          notes: null,
          created_by: USER_OWNER,
          updated_by: USER_OWNER,
          created_at: '2026-10-15T00:00:00Z',
          updated_at: '2026-10-15T00:00:00Z',
        });
        h.db.terms.push({
          id: '66666666-6666-4666-8666-666666666699',
          property_id: payload.propertyId,
          agreement_id: agrId,
          effective_from: payload.startDate,
          rent_amount_paise: payload.rentAmountPaise,
          notes: null,
          created_by: USER_OWNER,
          created_at: '2026-10-15T00:00:00Z',
        });
        throw new TypeError('Network request failed');
      };

      const agrReconcile = await h.agreementController.createAgreement({
        stayId: reconciledStayId,
        billingCycle: 'monthly',
        startDate: '2026-10-15',
        dueDay: '5',
        rentRupeesInput: '8500',
        activate: true,
      });
      assert.equal(agrReconcile.ok, true);
      if (agrReconcile.ok) {
        assert.equal(agrReconcile.reconciled, true);
      }
      assert.equal(
        h.agreementController.getSnapshot().mutation.lastOutcome,
        'reconciled'
      );
      await flushMicrotasks();

      const agrEvent = h.events.find(
        (e) => e.source === 'agreements' && e.reason === 'reconciled'
      );
      assert.ok(agrEvent);

      // C. Reconciled payment creation
      h.hooks.recordPaymentOverride = async (payload) => {
        h.db.payments.push({
          id: '88888888-8888-4888-8888-888888888899',
          property_id: PROP_1,
          stay_id: payload.stayId,
          tenant_id: TENANT_1,
          payment_date: payload.paymentDate,
          amount_paise: payload.amountPaise,
          payment_method_code: payload.paymentMethodCode,
          reference: payload.reference,
          notes: payload.notes,
          status: 'posted',
          reversed_at: null,
          reversed_by: null,
          reversal_reason: null,
          supersedes_payment_id: null,
          idempotency_key: payload.idempotencyKey,
          idempotency_request_hash: null,
          recorded_by: USER_OWNER,
          created_at: '2026-10-15T00:00:00Z',
          updated_at: '2026-10-15T00:00:00Z',
        });
        throw new TypeError('Network request failed');
      };

      const payReconcile = await h.paymentController.recordRentPayment({
        stayId: reconciledStayId,
        paymentDate: '2026-10-15',
        amountRupeesInput: '8500',
        paymentMethodCode: 'upi',
        allocations: [],
      });
      assert.equal(
        payReconcile.ok,
        true,
        payReconcile.ok ? '' : payReconcile.error
      );
      if (payReconcile.ok) {
        assert.equal(payReconcile.reconciled, true);
      }
      assert.equal(
        h.paymentController.getSnapshot().mutation.lastOutcome,
        'reconciled'
      );
      await flushMicrotasks();

      const payEvent = h.events.find(
        (e) => e.source === 'payments' && e.reason === 'reconciled'
      );
      assert.ok(payEvent);
      assert.equal(
        h.paymentController.getSnapshot().ledger.summary.postedTotalPaise,
        850000
      );
    } finally {
      h.dispose();
    }
  });

  it('14. Home overview invalidation and resolved metrics remain scoped to active property with zero cross-property leaks', () => {
    const bus = createPropertyInvalidationBus();
    bus.publish({
      propertyId: PROP_1,
      userId: USER_OWNER,
      source: 'stays',
      domains: ['structure', 'home'],
      reason: 'confirmed',
    });

    assert.equal(bus.getDomainsVersion(PROP_1, ['structure', 'home']), 2);
    assert.equal(bus.getDomainsVersion(PROP_2, ['structure', 'home']), 0);

    const summary = computePropertyStructureSummary({
      buildings: [
        {
          id: BLD_1,
          propertyId: PROP_1,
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
          propertyId: PROP_1,
          buildingId: BLD_1,
          floorLabel: 'F1',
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
          propertyId: PROP_1,
          floorId: FLR_1,
          roomLabel: '101',
          isActive: true,
          createdBy: USER_OWNER,
          createdAt: '2026-10-01T00:00:00Z',
          updatedAt: '2026-10-01T00:00:00Z',
        },
      ],
      beds: [
        {
          id: BED_1,
          propertyId: PROP_1,
          roomId: ROOM_1,
          bedLabel: '101-A',
          isActive: true,
          createdBy: USER_OWNER,
          createdAt: '2026-10-01T00:00:00Z',
          updatedAt: '2026-10-01T00:00:00Z',
        },
        {
          id: BED_2,
          propertyId: PROP_1,
          roomId: ROOM_1,
          bedLabel: '101-B',
          isActive: true,
          createdBy: USER_OWNER,
          createdAt: '2026-10-01T00:00:00Z',
          updatedAt: '2026-10-01T00:00:00Z',
        },
      ],
      activeStays: [
        {
          stayId: STAY_1,
          propertyId: PROP_1,
          tenantId: TENANT_1,
          bedId: BED_1,
          checkInDate: '2026-10-01',
          status: 'active',
          tenantName: 'Aarav Sharma',
          tenantPhoneE164: '+919876543210',
          tenantStatus: 'active',
        },
      ],
      occupancyStatus: 'ready',
    });

    const structureForProp1 = {
      propertyId: PROP_1,
      propertySummary: summary,
    };
    const paymentsForProp1 = {
      ledger: {
        propertyId: PROP_1,
        loadStatus: 'ready' as const,
        isRefreshing: false,
        isLoadingMore: false,
        loadError: null,
        loadErrorSource: null,
        statusFilter: 'all' as const,
        items: [],
        hasMore: false,
        nextOffset: 0,
        summary: {
          postedTotalPaise: 950000,
          activeAllocatedTotalPaise: 950000,
          unallocatedAdvanceTotalPaise: 0,
          reversedTotalPaise: 0,
          postedCount: 1,
          reversedCount: 0,
          totalPaymentCount: 1,
          isTruncated: false,
        },
      },
    };

    const prop1Metrics = resolveFoundationOverviewMetrics({
      activePropertyId: PROP_1,
      structure: structureForProp1,
      payments: paymentsForProp1,
    });
    assert.deepEqual(prop1Metrics, {
      activeRoomsCount: 1,
      activeBedsCount: 2,
      occupiedTenantsCount: 1,
      recordedRentPaise: 950000,
    });

    // Switching active property to PROP_2 while stale PROP_1 structure/payment context is present must yield zero
    const prop2Metrics = resolveFoundationOverviewMetrics({
      activePropertyId: PROP_2,
      structure: structureForProp1,
      payments: paymentsForProp1,
    });
    assert.deepEqual(prop2Metrics, {
      activeRoomsCount: 0,
      activeBedsCount: 0,
      occupiedTenantsCount: 0,
      recordedRentPaise: 0,
    });

    const cardSource = fs.readFileSync(
      path.join(WORKSPACE_ROOT, 'src/features/home/FoundationOverviewCard.tsx'),
      'utf8'
    );
    assert.ok(cardSource.includes('usePropertyInvalidation'));
    assert.ok(cardSource.includes('resolveFoundationOverviewMetrics'));
  });

  it('15. concurrent invalidations coalesce cleanly and Agreement<->Payment never enter refresh loops', async () => {
    const bus = createPropertyInvalidationBus();
    const firstGate = createDeferred<void>();
    let runs = 0;

    const unsub = attachPropertyInvalidationSubscriber({
      bus,
      userId: USER_OWNER,
      propertyId: PROP_1,
      targetDomains: ['payments'],
      ignoreSources: ['payments'],
      onInvalidate: async () => {
        runs += 1;
        if (runs === 1) {
          await firstGate.promise;
        }
      },
    });

    for (let i = 0; i < 5; i += 1) {
      bus.publish({
        propertyId: PROP_1,
        userId: USER_OWNER,
        source: 'stays',
        domains: ['payments', 'home'],
        reason: 'confirmed',
        mutationKey: `burst-${i}`,
      });
    }

    assert.equal(runs, 1);
    firstGate.resolve();
    await flushMicrotasks();
    // Single-flight + at most 1 trailing replay = 2 runs instead of 5
    assert.equal(runs, 2);
    unsub();

    // Verify Agreement <-> Payment cross-provider cycle does NOT loop
    const h = createUnifiedMultiDomainHarness({
      seed: {
        stays: [
          {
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
            created_at: '2026-10-01T00:00:00Z',
            updated_at: '2026-10-01T00:00:00Z',
          },
        ],
      },
    });
    try {
      await h.agreementController.loadPropertyHub();
      await h.paymentController.loadPropertyLedger();
      await flushMicrotasks();

      const agrRes = await h.agreementController.createAgreement({
        stayId: STAY_1,
        billingCycle: 'monthly',
        startDate: '2026-10-01',
        dueDay: '5',
        rentRupeesInput: '9000',
        activate: true,
      });
      assert.equal(agrRes.ok, true);
      await flushMicrotasks();

      assert.equal(h.refreshCounts.payments, 1);
      assert.equal(h.refreshCounts.agreements, 0);
      assert.equal(h.refreshCounts.home, 1);

      const directCoalesced = createCoalescedPropertyRefresh(() => {});
      await directCoalesced.trigger(`${USER_OWNER}:${PROP_1}`);
      directCoalesced.reset();
    } finally {
      h.dispose();
    }
  });

  it('16. structure room and bed mutations update Structure summary/occupancy and emit Home invalidation', async () => {
    const h = createUnifiedMultiDomainHarness();
    try {
      await flushMicrotasks();
      const initialRooms = h.structureController.getSnapshot().rooms.length;
      const initialBeds = h.structureController.getSnapshot().beds.length;

      const roomRes = await h.structureController.createRoom({
        floorId: FLR_1,
        roomLabel: '102',
      });
      assert.equal(roomRes.ok, true);
      await flushMicrotasks();

      assert.equal(
        h.structureController.getSnapshot().rooms.length,
        initialRooms + 1
      );
      assert.equal(h.bus.getVersion(PROP_1, 'home'), 1);

      if (!roomRes.ok) throw new Error('expected room');
      const bedRes = await h.structureController.createBed({
        roomId: roomRes.data.id,
        bedLabel: '102-A',
      });
      assert.equal(bedRes.ok, true);
      await flushMicrotasks();

      assert.equal(
        h.structureController.getSnapshot().beds.length,
        initialBeds + 1
      );
      assert.equal(h.bus.getVersion(PROP_1, 'home'), 2);

      if (!bedRes.ok) throw new Error('expected bed');
      const toggleRes = await h.structureController.setBedActive(
        bedRes.data.id,
        false
      );
      assert.equal(toggleRes.ok, true);
      await flushMicrotasks();

      assert.equal(
        h.structureController
          .getSnapshot()
          .beds.find((b) => b.id === bedRes.data.id)?.isActive,
        false
      );
      assert.equal(h.bus.getVersion(PROP_1, 'home'), 3);
      assert.equal(h.refreshCounts.home, 3);
    } finally {
      h.dispose();
    }
  });
});
