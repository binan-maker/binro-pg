import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  AdminRpcDomainError,
  getTenantDetail,
  listPropertyInventoryBeds,
  listTenants,
} from '@/lib/admin/rpc';
import {
  normalizeOptionalQueryParam,
  parseTenantDirectorySearchParams,
  propertyInventoryQuerySchema,
  tenantFilterSchema,
} from '@/lib/validation/admin-queries';
import type { VerifiedPlatformAdmin } from '@/types/admin';

const BIZ_ID = '11111111-1111-4111-8111-111111111111';
const PROP_ID = '22222222-2222-4222-8222-222222222222';
const TENANT_ID = '33333333-3333-4333-8333-333333333333';
const STAY_ID = '44444444-4444-4444-8444-444444444444';
const BED_ID = '55555555-5555-4555-8555-555555555555';
const ROOM_ID = '66666666-6666-4666-8666-666666666666';
const FLOOR_ID = '77777777-7777-4777-8777-777777777777';
const BUILDING_ID = '88888888-8888-4888-8888-888888888888';
const BATCH_ID = '99999999-9999-4999-8999-999999999999';

const SERVER_ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SPOOFED_ADMIN_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const RAW_AUTH_USER_UUID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const RAW_OWNER_USER_UUID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const RAW_WARDEN_USER_UUID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const VERIFIED_ADMIN: VerifiedPlatformAdmin = {
  id: SERVER_ADMIN_ID,
  authUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  displayName: 'Ananya Verma',
  role: 'platform_admin',
  status: 'active',
};

function withMockSupabaseEnv<T>(
  handler: (
    calls: Array<{ url: string; body: Record<string, unknown> }>,
  ) => Promise<T>,
  responder: (
    url: string,
    body: Record<string, unknown>,
  ) => Response | Promise<Response>,
): Promise<T> {
  const prevEnv = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  const prevFetch = globalThis.fetch;

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:59999';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';

  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const body = JSON.parse(
      typeof init?.body === 'string' ? init.body : '{}',
    ) as Record<string, unknown>;
    calls.push({ url, body });
    return responder(url, body);
  }) as typeof fetch;

  return handler(calls).finally(() => {
    globalThis.fetch = prevFetch;
    if (prevEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevEnv.url;
    if (prevEnv.anon === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevEnv.anon;
    if (prevEnv.service === undefined)
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevEnv.service;
  });
}

test('tenantFilterSchema and propertyInventoryQuerySchema enforce UUIDs, enums, search rules, and pagination bounds', () => {
  const defaults = tenantFilterSchema.parse({});
  assert.deepEqual(defaults, {
    businessId: null,
    propertyId: null,
    status: null,
    occupancy: null,
    search: null,
    page: 1,
    limit: 25,
  });

  for (const status of ['active', 'archived'] as const) {
    for (const occupancy of ['all', 'occupied', 'unassigned'] as const) {
      for (const limit of [25, 50, 100] as const) {
        const parsed = tenantFilterSchema.parse({
          businessId: BIZ_ID,
          propertyId: PROP_ID,
          status,
          occupancy,
          search: '  Room 101  ',
          page: '2',
          limit: String(limit),
        });
        assert.equal(parsed.businessId, BIZ_ID);
        assert.equal(parsed.propertyId, PROP_ID);
        assert.equal(parsed.status, status);
        assert.equal(parsed.occupancy, occupancy);
        assert.equal(parsed.search, 'Room 101');
        assert.equal(parsed.page, 2);
        assert.equal(parsed.limit, limit);
      }
    }
  }

  assert.throws(() => tenantFilterSchema.parse({ businessId: 'not-a-uuid' }));
  assert.throws(() => tenantFilterSchema.parse({ propertyId: 'bad-prop' }));
  assert.throws(() => tenantFilterSchema.parse({ status: 'pending' }));
  assert.throws(() => tenantFilterSchema.parse({ occupancy: 'vacant' }));
  assert.throws(() => tenantFilterSchema.parse({ page: 0 }));
  assert.throws(() => tenantFilterSchema.parse({ page: -1 }));
  assert.throws(() => tenantFilterSchema.parse({ limit: 10 }));
  assert.throws(() => tenantFilterSchema.parse({ limit: 200 }));
  assert.throws(() => tenantFilterSchema.parse({ search: 'x'.repeat(121) }));
  assert.throws(() => tenantFilterSchema.parse({ search: 'bad\u0000term' }));
  assert.throws(() => tenantFilterSchema.parse({ search: 'line\nbreak' }));

  const invDefault = propertyInventoryQuerySchema.parse({
    propertyId: PROP_ID,
  });
  assert.deepEqual(invDefault, {
    propertyId: PROP_ID,
    includeInactive: true,
  });

  const invActiveOnly = propertyInventoryQuerySchema.parse({
    propertyId: PROP_ID,
    includeInactive: false,
  });
  assert.equal(invActiveOnly.includeInactive, false);

  assert.throws(() =>
    propertyInventoryQuerySchema.parse({ propertyId: 'invalid-uuid' }),
  );
  assert.throws(() => tenantFilterSchema.parse({ search: 12345 }));
  assert.throws(() => tenantFilterSchema.parse({ page: '' }));
  assert.throws(() => tenantFilterSchema.parse({ limit: '' }));
  assert.throws(() =>
    propertyInventoryQuerySchema.parse({
      propertyId: PROP_ID,
      includeInactive: 'false',
    }),
  );
});

test('tenantFilterSchema and parseTenantDirectorySearchParams handle empty query strings, null URLSearchParams values, and invalid inputs safely', async () => {
  assert.deepEqual(tenantFilterSchema.parse(tenantFilterSchema.parse({})), {
    businessId: null,
    propertyId: null,
    status: null,
    occupancy: null,
    search: null,
    page: 1,
    limit: 25,
  });

  const emptyUrlParams = new URLSearchParams('');
  const fromNullGetters = tenantFilterSchema.parse({
    search: emptyUrlParams.get('search'),
    businessId: emptyUrlParams.get('businessId'),
    propertyId: emptyUrlParams.get('propertyId'),
    status: emptyUrlParams.get('status'),
    occupancy: emptyUrlParams.get('occupancy'),
    page: emptyUrlParams.get('page'),
    limit: emptyUrlParams.get('limit'),
  });
  assert.deepEqual(fromNullGetters, {
    businessId: null,
    propertyId: null,
    status: null,
    occupancy: null,
    search: null,
    page: 1,
    limit: 25,
  });

  const invWithNullFlag = propertyInventoryQuerySchema.parse({
    propertyId: PROP_ID,
    includeInactive: emptyUrlParams.get('includeInactive'),
  });
  assert.deepEqual(invWithNullFlag, {
    propertyId: PROP_ID,
    includeInactive: true,
  });

  const parsedEmptyQuery = parseTenantDirectorySearchParams(emptyUrlParams);
  assert.deepEqual(parsedEmptyQuery, {
    filters: {
      businessId: null,
      propertyId: null,
      status: null,
      occupancy: null,
      search: null,
      page: 1,
      limit: 25,
    },
    includeInactiveBeds: true,
    invalidBusinessId: false,
    invalidPropertyId: false,
  });

  const parsedBlankQuery = parseTenantDirectorySearchParams({
    search: '   ',
    businessId: '',
    propertyId: null,
    status: undefined,
    occupancy: '',
    page: '',
    limit: null,
    includeInactive: '',
  });
  assert.deepEqual(parsedBlankQuery, parsedEmptyQuery);

  const parsedPopulatedQuery = parseTenantDirectorySearchParams(
    new URLSearchParams(
      `search=+Aarav+&businessId=${BIZ_ID}&propertyId=${PROP_ID}&status=active&occupancy=occupied&page=2&limit=50&includeInactive=false`,
    ),
  );
  assert.deepEqual(parsedPopulatedQuery, {
    filters: {
      businessId: BIZ_ID,
      propertyId: PROP_ID,
      status: 'active',
      occupancy: 'occupied',
      search: 'Aarav',
      page: 2,
      limit: 50,
    },
    includeInactiveBeds: false,
    invalidBusinessId: false,
    invalidPropertyId: false,
  });

  const parsedInvalidIds = parseTenantDirectorySearchParams({
    businessId: 'not-a-uuid',
    propertyId: 'bad-prop-id',
    search: 'Kulkarni',
    page: '0',
    limit: '10',
  });
  assert.deepEqual(parsedInvalidIds, {
    filters: {
      businessId: null,
      propertyId: null,
      status: null,
      occupancy: null,
      search: 'Kulkarni',
      page: 1,
      limit: 25,
    },
    includeInactiveBeds: true,
    invalidBusinessId: true,
    invalidPropertyId: true,
  });

  const parsedInvalidFilterFallback = parseTenantDirectorySearchParams({
    businessId: BIZ_ID,
    status: 'invalid-status',
    search: 'x'.repeat(121),
  });
  assert.deepEqual(parsedInvalidFilterFallback.filters, {
    businessId: null,
    propertyId: null,
    status: null,
    occupancy: null,
    search: null,
    page: 1,
    limit: 25,
  });

  assert.equal(normalizeOptionalQueryParam(null), undefined);
  assert.equal(normalizeOptionalQueryParam(undefined), undefined);
  assert.equal(normalizeOptionalQueryParam('   '), undefined);
  assert.equal(normalizeOptionalQueryParam(['  Aarav  ', 'Ignored']), 'Aarav');

  await withMockSupabaseEnv(
    async (calls) => {
      await listTenants(VERIFIED_ADMIN, parsedEmptyQuery.filters);
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0]!.body, {
        p_admin_id: SERVER_ADMIN_ID,
        p_business_id: null,
        p_property_id: null,
        p_status: null,
        p_occupancy: null,
        p_search: null,
        p_limit: 25,
        p_offset: 0,
      });
    },
    () =>
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
});

test('Stage 15E-B RPC wrappers reject unverified, inactive, and support_admin callers before any RPC call', async () => {
  let fetchCalled = false;
  await withMockSupabaseEnv(
    async () => {
      const inactiveAdmin = {
        ...VERIFIED_ADMIN,
        status: 'suspended',
      } as unknown as VerifiedPlatformAdmin;
      const supportAdmin = {
        ...VERIFIED_ADMIN,
        role: 'support_admin',
      } as unknown as VerifiedPlatformAdmin;
      const missingAdmin = null as unknown as VerifiedPlatformAdmin;

      for (const badAdmin of [inactiveAdmin, supportAdmin, missingAdmin]) {
        await assert.rejects(
          () => listTenants(badAdmin, {}),
          /Unauthorized internal administrator context/,
        );
        await assert.rejects(
          () => getTenantDetail(badAdmin, TENANT_ID),
          /Unauthorized internal administrator context/,
        );
        await assert.rejects(
          () => listPropertyInventoryBeds(badAdmin, { propertyId: PROP_ID }),
          /Unauthorized internal administrator context/,
        );
      }

      assert.equal(fetchCalled, false);
    },
    () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    },
  );
});

test('listTenants, getTenantDetail, and listPropertyInventoryBeds derive p_admin_id on server and send exact RPC parameter names', async () => {
  await withMockSupabaseEnv(
    async (calls) => {
      const tenants = await listTenants(VERIFIED_ADMIN, {
        p_admin_id: SPOOFED_ADMIN_ID,
        adminId: SPOOFED_ADMIN_ID,
        businessId: BIZ_ID,
        propertyId: PROP_ID,
        status: 'active',
        occupancy: 'occupied',
        search: 'Aarav',
        page: 3,
        limit: 50,
      });

      assert.equal(tenants.length, 1);
      assert.equal(tenants[0]!.tenant_id, TENANT_ID);
      assert.equal(tenants[0]!.total_count, 105);
      assert.equal('created_by' in tenants[0]!, false);

      const detail = await getTenantDetail(VERIFIED_ADMIN, TENANT_ID);
      assert.ok(detail);
      assert.equal(detail.tenant.id, TENANT_ID);
      assert.equal(detail.property.name, 'Emerald Residency');

      const beds = await listPropertyInventoryBeds(VERIFIED_ADMIN, {
        propertyId: PROP_ID,
        includeInactive: false,
      });
      assert.equal(beds.length, 1);
      assert.equal(beds[0]!.bed_label, 'B1');

      assert.equal(calls.length, 3);
      for (const call of calls) {
        assert.equal(call.body.p_admin_id, SERVER_ADMIN_ID);
        assert.notEqual(call.body.p_admin_id, SPOOFED_ADMIN_ID);
      }

      assert.ok(calls[0]!.url.endsWith('/admin_list_tenants'));
      assert.deepEqual(calls[0]!.body, {
        p_admin_id: SERVER_ADMIN_ID,
        p_business_id: BIZ_ID,
        p_property_id: PROP_ID,
        p_status: 'active',
        p_occupancy: 'occupied',
        p_search: 'Aarav',
        p_limit: 50,
        p_offset: 100,
      });

      assert.ok(calls[1]!.url.endsWith('/admin_get_tenant_detail'));
      assert.deepEqual(calls[1]!.body, {
        p_admin_id: SERVER_ADMIN_ID,
        p_tenant_id: TENANT_ID,
      });

      assert.ok(calls[2]!.url.endsWith('/admin_list_property_inventory_beds'));
      assert.deepEqual(calls[2]!.body, {
        p_admin_id: SERVER_ADMIN_ID,
        p_property_id: PROP_ID,
        p_include_inactive: false,
      });
    },
    (url) => {
      if (url.endsWith('/admin_list_tenants')) {
        return new Response(
          JSON.stringify([
            {
              tenant_id: TENANT_ID,
              property_id: PROP_ID,
              property_name: 'Emerald Residency',
              property_status: 'active',
              business_id: BIZ_ID,
              business_name: 'Emerald PG',
              business_status: 'active',
              full_name: 'Aarav Kulkarni',
              phone_e164: '+919876543210',
              alternate_phone_e164: null,
              emergency_contact_name: null,
              emergency_contact_phone_e164: null,
              status: 'active',
              has_active_stay: true,
              active_stay_id: STAY_ID,
              check_in_date: '2026-12-01',
              bed_id: BED_ID,
              bed_label: 'B1',
              room_id: ROOM_ID,
              room_label: '101',
              floor_id: FLOOR_ID,
              floor_label: 'Floor 1',
              building_id: BUILDING_ID,
              building_name: 'Main Block',
              created_by: RAW_AUTH_USER_UUID,
              created_by_admin_id: SERVER_ADMIN_ID,
              created_by_admin_name: 'Ananya Verma',
              import_batch_id: BATCH_ID,
              created_at: '2026-12-01T10:00:00Z',
              updated_at: '2026-12-01T10:00:00Z',
              total_count: 105,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/admin_get_tenant_detail')) {
        return new Response(
          JSON.stringify({
            tenant: {
              id: TENANT_ID,
              property_id: PROP_ID,
              full_name: 'Aarav Kulkarni',
              phone_e164: '+919876543210',
              alternate_phone_e164: null,
              emergency_contact_name: 'Meera Kulkarni',
              emergency_contact_phone_e164: '+919811122233',
              notes: 'Quiet room preferred',
              status: 'active',
              created_by: RAW_AUTH_USER_UUID,
              created_by_admin_id: SERVER_ADMIN_ID,
              created_by_admin_name: 'Ananya Verma',
              import_batch_id: BATCH_ID,
              created_at: '2026-12-01T10:00:00Z',
              updated_at: '2026-12-01T10:00:00Z',
            },
            business: {
              id: BIZ_ID,
              name: 'Emerald PG',
              legal_name: 'Emerald Hospitality LLP',
              status: 'active',
              onboarding_status: 'accepted',
            },
            property: {
              id: PROP_ID,
              name: 'Emerald Residency',
              city: 'Bengaluru',
              state: 'Karnataka',
              status: 'active',
              owner_user_id: RAW_OWNER_USER_UUID,
            },
            current_occupancy: {
              stay_id: STAY_ID,
              status: 'active',
              check_in_date: '2026-12-01',
              notes: null,
              bed_id: BED_ID,
              bed_label: 'B1',
              bed_is_active: true,
              room_id: ROOM_ID,
              room_label: '101',
              room_is_active: true,
              floor_id: FLOOR_ID,
              floor_label: 'Floor 1',
              floor_is_active: true,
              building_id: BUILDING_ID,
              building_name: 'Main Block',
              building_is_active: true,
              created_by: RAW_AUTH_USER_UUID,
              created_by_admin_id: SERVER_ADMIN_ID,
              created_by_admin_name: 'Ananya Verma',
              import_batch_id: BATCH_ID,
              created_at: '2026-12-01T10:00:00Z',
            },
            stays: [
              {
                stay_id: STAY_ID,
                status: 'active',
                previous_stay_id: null,
                check_in_date: '2026-12-01',
                check_out_date: null,
                notes: null,
                bed_id: BED_ID,
                bed_label: 'B1',
                room_id: ROOM_ID,
                room_label: '101',
                floor_id: FLOOR_ID,
                floor_label: 'Floor 1',
                building_id: BUILDING_ID,
                building_name: 'Main Block',
                created_by: RAW_AUTH_USER_UUID,
                closed_by: null,
                created_by_admin_id: SERVER_ADMIN_ID,
                created_by_admin_name: 'Ananya Verma',
                import_batch_id: BATCH_ID,
                created_at: '2026-12-01T10:00:00Z',
                updated_at: '2026-12-01T10:00:00Z',
              },
            ],
            rent_agreements: [],
            security_deposits: [],
            audit_logs: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify([
          {
            property_id: PROP_ID,
            property_name: 'Emerald Residency',
            property_status: 'active',
            business_id: BIZ_ID,
            business_name: 'Emerald PG',
            business_status: 'active',
            building_id: BUILDING_ID,
            building_name: 'Main Block',
            building_is_active: true,
            floor_id: FLOOR_ID,
            floor_label: 'Floor 1',
            floor_sort_order: 1,
            floor_is_active: true,
            room_id: ROOM_ID,
            room_label: '101',
            room_is_active: true,
            bed_id: BED_ID,
            bed_label: 'B1',
            bed_is_active: true,
            is_effectively_active: true,
            is_occupied: true,
            active_stay_id: STAY_ID,
            active_tenant_id: TENANT_ID,
            active_tenant_name: 'Aarav Kulkarni',
            active_check_in_date: '2026-12-01',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  );
});

test('getTenantDetail strips rent_agreements, security_deposits, and raw auth user UUIDs before returning DTO', async () => {
  await withMockSupabaseEnv(
    async () => {
      const detail = await getTenantDetail(VERIFIED_ADMIN, TENANT_ID);
      assert.ok(detail);

      const rawRecord = detail as unknown as Record<string, unknown>;
      assert.equal('rent_agreements' in rawRecord, false);
      assert.equal('security_deposits' in rawRecord, false);

      const serialized = JSON.stringify(detail);
      assert.equal(serialized.includes('rent_agreements'), false);
      assert.equal(serialized.includes('security_deposits'), false);
      assert.equal(serialized.includes('AGR-2026-0099'), false);
      assert.equal(serialized.includes('1500000'), false);
      assert.equal(serialized.includes(RAW_AUTH_USER_UUID), false);
      assert.equal(serialized.includes(RAW_OWNER_USER_UUID), false);
      assert.equal(serialized.includes(RAW_WARDEN_USER_UUID), false);
      assert.equal(serialized.includes('"created_by"'), false);
      assert.equal(serialized.includes('"closed_by"'), false);
      assert.equal(serialized.includes('"owner_user_id"'), false);
      assert.equal(serialized.includes('"actor_user_id"'), false);

      assert.equal(detail.stays.length, 2);
      assert.equal(detail.audit_logs.length, 1);
      assert.equal(detail.audit_logs[0]!.action, 'tenant_created_by_admin');
      assert.equal(detail.audit_logs[0]!.new_state?.status, 'active');
    },
    () =>
      new Response(
        JSON.stringify({
          tenant: {
            id: TENANT_ID,
            property_id: PROP_ID,
            full_name: 'Rohan Desai',
            phone_e164: '+919876543210',
            alternate_phone_e164: null,
            emergency_contact_name: null,
            emergency_contact_phone_e164: null,
            notes: null,
            status: 'active',
            created_by: RAW_AUTH_USER_UUID,
            created_by_admin_id: SERVER_ADMIN_ID,
            created_by_admin_name: 'Ananya Verma',
            import_batch_id: BATCH_ID,
            created_at: '2026-12-01T10:00:00Z',
            updated_at: '2026-12-02T10:00:00Z',
          },
          business: null,
          property: {
            id: PROP_ID,
            name: 'Emerald Residency',
            city: 'Pune',
            state: 'Maharashtra',
            status: 'active',
            owner_user_id: RAW_OWNER_USER_UUID,
          },
          current_occupancy: {
            stay_id: STAY_ID,
            status: 'active',
            check_in_date: '2026-12-02',
            notes: null,
            bed_id: BED_ID,
            bed_label: 'B2',
            bed_is_active: true,
            room_id: ROOM_ID,
            room_label: '102',
            room_is_active: true,
            floor_id: FLOOR_ID,
            floor_label: 'Floor 1',
            floor_is_active: true,
            building_id: BUILDING_ID,
            building_name: 'Main Block',
            building_is_active: true,
            created_by: RAW_WARDEN_USER_UUID,
            created_by_admin_id: null,
            created_by_admin_name: null,
            import_batch_id: null,
            created_at: '2026-12-02T10:00:00Z',
          },
          stays: [
            {
              stay_id: STAY_ID,
              status: 'active',
              previous_stay_id: '44444444-4444-4444-8444-444444444440',
              check_in_date: '2026-12-02',
              check_out_date: null,
              notes: 'Transferred upstairs',
              bed_id: BED_ID,
              bed_label: 'B2',
              room_id: ROOM_ID,
              room_label: '102',
              floor_id: FLOOR_ID,
              floor_label: 'Floor 1',
              building_id: BUILDING_ID,
              building_name: 'Main Block',
              created_by: RAW_WARDEN_USER_UUID,
              closed_by: null,
              created_by_admin_id: null,
              created_by_admin_name: null,
              import_batch_id: null,
              created_at: '2026-12-02T10:00:00Z',
              updated_at: '2026-12-02T10:00:00Z',
            },
            {
              stay_id: '44444444-4444-4444-8444-444444444440',
              status: 'transferred',
              previous_stay_id: null,
              check_in_date: '2026-11-01',
              check_out_date: '2026-12-02',
              notes: null,
              bed_id: '55555555-5555-4555-8555-555555555550',
              bed_label: 'B1',
              room_id: ROOM_ID,
              room_label: '101',
              floor_id: FLOOR_ID,
              floor_label: 'Floor 1',
              building_id: BUILDING_ID,
              building_name: 'Main Block',
              created_by: RAW_AUTH_USER_UUID,
              closed_by: RAW_WARDEN_USER_UUID,
              created_by_admin_id: SERVER_ADMIN_ID,
              created_by_admin_name: 'Ananya Verma',
              import_batch_id: BATCH_ID,
              created_at: '2026-11-01T10:00:00Z',
              updated_at: '2026-12-02T10:00:00Z',
            },
          ],
          rent_agreements: [
            {
              id: '12121212-1212-4121-8121-121212121212',
              stay_id: STAY_ID,
              agreement_number: 'AGR-2026-0099',
              billing_cycle: 'monthly',
              start_date: '2026-12-02',
              end_date: null,
              due_day: 5,
              status: 'active',
              latest_rent_amount_paise: 1500000,
              terms_count: 1,
              created_at: '2026-12-02T10:00:00Z',
              updated_at: '2026-12-02T10:00:00Z',
            },
          ],
          security_deposits: [
            {
              id: '34343434-3434-4343-8343-343434343434',
              stay_id: STAY_ID,
              expected_amount_paise: 1500000,
              status: 'held',
              settled_at: null,
              created_at: '2026-12-02T10:00:00Z',
              updated_at: '2026-12-02T10:00:00Z',
            },
          ],
          audit_logs: [
            {
              id: '56565656-5656-4565-8565-565656565656',
              entity_type: 'tenant',
              entity_id: TENANT_ID,
              action: 'tenant_created_by_admin',
              actor_type: 'internal_admin',
              actor_admin_id: SERVER_ADMIN_ID,
              actor_user_id: RAW_AUTH_USER_UUID,
              previous_state: null,
              new_state: { status: 'active', created_by: RAW_AUTH_USER_UUID },
              reason: 'Excel import onboarding',
              metadata: {
                batch_id: BATCH_ID,
                user_id: RAW_WARDEN_USER_UUID,
              },
              created_at: '2026-12-01T10:00:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  );
});

test('error handling distinguishes tenant-not-found, invalid UUID, ineligible inventory property, and unexpected RPC errors', async () => {
  await assert.rejects(() => getTenantDetail(VERIFIED_ADMIN, 'bad-tenant-id'));

  await withMockSupabaseEnv(
    async () => {
      const notFoundResult = await getTenantDetail(VERIFIED_ADMIN, TENANT_ID);
      assert.equal(notFoundResult, null);
    },
    () =>
      new Response(
        JSON.stringify({
          code: '23503',
          message: 'Tenant not found',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
  );

  await withMockSupabaseEnv(
    async () => {
      await assert.rejects(
        () => getTenantDetail(VERIFIED_ADMIN, TENANT_ID),
        (err: unknown) =>
          err instanceof Error &&
          err.message === 'Unable to load tenant detail record.',
      );
    },
    () =>
      new Response(
        JSON.stringify({
          code: '42501',
          message: 'permission denied for schema app_private',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
  );

  await withMockSupabaseEnv(
    async () => {
      await assert.rejects(
        () => listPropertyInventoryBeds(VERIFIED_ADMIN, { propertyId: PROP_ID }),
        (err: unknown) =>
          err instanceof AdminRpcDomainError &&
          err.message ===
            'Property bed inventory is only available for active properties.',
      );
    },
    () =>
      new Response(
        JSON.stringify({
          code: '23514',
          message: 'Target property must be active (current status: archived)',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
  );

  await withMockSupabaseEnv(
    async () => {
      await assert.rejects(
        () => listPropertyInventoryBeds(VERIFIED_ADMIN, { propertyId: PROP_ID }),
        (err: unknown) =>
          err instanceof AdminRpcDomainError &&
          err.message ===
            'Property bed inventory is only available for properties under active or pending-owner businesses.',
      );
    },
    () =>
      new Response(
        JSON.stringify({
          code: '23514',
          message:
            'Target business status (suspended) is not eligible for internal tenant operations',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
  );

  await withMockSupabaseEnv(
    async () => {
      await assert.rejects(
        () => listPropertyInventoryBeds(VERIFIED_ADMIN, { propertyId: PROP_ID }),
        (err: unknown) =>
          err instanceof AdminRpcDomainError &&
          err.message ===
            'The selected property could not be found or is not linked to an eligible business.',
      );
    },
    () =>
      new Response(
        JSON.stringify({
          code: '23503',
          message: 'Target property or linked business not found',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
  );

  await withMockSupabaseEnv(
    async () => {
      await assert.rejects(
        () => listPropertyInventoryBeds(VERIFIED_ADMIN, { propertyId: PROP_ID }),
        (err: unknown) =>
          err instanceof Error &&
          !(err instanceof AdminRpcDomainError) &&
          err.message === 'Unable to load property bed inventory.',
      );
    },
    () =>
      new Response(
        JSON.stringify({
          code: 'XX000',
          message: 'internal postgres failure detail',
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      ),
  );
});

test('Stage 15E-B tenant components and proxy/nav preserve client-server isolation and route protection', () => {
  const srcRoot = path.resolve(
    fileURLToPath(new URL('../src', import.meta.url)),
  );

  const tenantUiFiles = [
    'components/tenants/TenantsDirectoryView.tsx',
    'components/tenants/PropertyInventoryBrowser.tsx',
    'components/tenants/TenantDetailView.tsx',
    'components/tenants/TenantStatusHelpers.tsx',
  ];

  for (const relPath of tenantUiFiles) {
    const content = readFileSync(path.join(srcRoot, relPath), 'utf8');
    assert.equal(content.includes('SUPABASE_SERVICE_ROLE_KEY'), false);
    assert.equal(content.includes('admin-client'), false);
    assert.equal(content.includes('@/lib/admin/'), false);
    assert.equal(content.includes("import 'server-only'"), false);
  }

  const proxySource = readFileSync(path.join(srcRoot, 'proxy.ts'), 'utf8');
  assert.equal(proxySource.includes("'/tenants'"), true);

  const shellSource = readFileSync(
    path.join(srcRoot, 'components/layout/AdminPortalShell.tsx'),
    'utf8',
  );
  assert.equal(shellSource.includes("href: '/tenants'"), true);
});
