import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  type PropertyInvalidationEvent,
  attachPropertyInvalidationSubscriber,
  createPropertyInvalidationBus,
} from '@/features/access/property-invalidation';

import { createTenantController } from '../tenant-controller';
import type {
  TenantDbClientLike,
  TenantDbRow,
  TenantStayRow,
} from '../types';

const REPO_ROOT = path.resolve(process.cwd());
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROP_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROP_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TENANT_1 = '22222222-2222-4222-8222-222222222222';

function makeTenantRow(overrides: Partial<TenantDbRow> = {}): TenantDbRow {
  return {
    id: TENANT_1,
    property_id: PROP_A,
    full_name: 'Aarav Sharma',
    phone_e164: '+919876543210',
    alternate_phone_e164: null,
    emergency_contact_name: null,
    emergency_contact_phone_e164: null,
    notes: null,
    status: 'active',
    created_by: USER_ID,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function createFakeTenantClient(
  overrides: Partial<TenantDbClientLike> = {}
): TenantDbClientLike {
  const defaultRow = makeTenantRow();
  return {
    async listTenantsPage() {
      return { data: [defaultRow], count: 1, error: null };
    },
    async getTenantById() {
      return { data: defaultRow, error: null };
    },
    async createTenant(payload) {
      return {
        data: makeTenantRow({
          property_id: payload.propertyId,
          full_name: payload.fullName,
          phone_e164: payload.phoneE164,
        }),
        error: null,
      };
    },
    async updateTenant(payload) {
      return {
        data: makeTenantRow({
          id: payload.tenantId,
          property_id: payload.propertyId,
          full_name: payload.fullName ?? defaultRow.full_name,
          phone_e164:
            payload.phoneE164 !== undefined
              ? payload.phoneE164
              : defaultRow.phone_e164,
          status: payload.status ?? defaultRow.status,
        }),
        error: null,
      };
    },
    async listActiveStaysForProperty() {
      return { data: [], error: null };
    },
    async listStaysForTenant() {
      return { data: [], error: null };
    },
    async listBedLocations() {
      return { data: [], error: null };
    },
    ...overrides,
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

describe('Stage 13: Tenant invalidation and cross-property guards', () => {
  it('publishes confirmed invalidation events for createTenant, updateTenant, and setTenantStatus', async () => {
    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    const unsubscribe = bus.subscribe((event) => {
      events.push(event);
    });

    const client = createFakeTenantClient();
    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client }),
      invalidationBus: bus,
    });

    controller.syncAccess({
      userId: USER_ID,
      activePropertyId: PROP_A,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    const created = await controller.createTenant({
      fullName: 'Riya Verma',
      phone: '9876543211',
    });
    assert.equal(created.ok, true);

    const updated = await controller.updateTenant({
      tenantId: TENANT_1,
      fullName: 'Riya Verma Updated',
      phone: '9876543212',
    });
    assert.equal(updated.ok, true);

    const archived = await controller.setTenantStatus(TENANT_1, 'archived');
    assert.equal(archived.ok, true);

    const reactivated = await controller.setTenantStatus(TENANT_1, 'active');
    assert.equal(reactivated.ok, true);

    assert.equal(events.length, 4);
    for (const event of events) {
      assert.equal(event.propertyId, PROP_A);
      assert.equal(event.userId, USER_ID);
      assert.equal(event.source, 'tenants');
      assert.equal(event.reason, 'confirmed');
      assert.deepEqual(event.domains, ['tenants', 'home']);
    }
    assert.equal(events[0]?.mutationKey, 'create_tenant');
    assert.equal(events[1]?.mutationKey, `update_tenant:${TENANT_1}`);
    assert.equal(events[2]?.mutationKey, `status_tenant:${TENANT_1}`);
    assert.equal(events[3]?.mutationKey, `status_tenant:${TENANT_1}`);

    unsubscribe();
    controller.dispose();
  });

  it('does not publish invalidation events on validation, backend, or archive-guard failures', async () => {
    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => {
      events.push(event);
    });

    const activeStay: TenantStayRow = {
      id: '33333333-3333-4333-8333-333333333333',
      property_id: PROP_A,
      tenant_id: TENANT_1,
      bed_id: '44444444-4444-4444-8444-444444444444',
      previous_stay_id: null,
      check_in_date: '2026-12-01',
      check_out_date: null,
      status: 'active',
      notes: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    };

    const client = createFakeTenantClient({
      async createTenant() {
        return {
          data: null,
          error: { message: 'network timeout', code: '08006' },
        };
      },
      async listStaysForTenant() {
        return { data: [activeStay], error: null };
      },
    });

    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client }),
      invalidationBus: bus,
    });

    controller.syncAccess({
      userId: USER_ID,
      activePropertyId: PROP_A,
      activeRole: 'warden',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    const invalidCreate = await controller.createTenant({ fullName: '   ' });
    assert.equal(invalidCreate.ok, false);

    const failedCreate = await controller.createTenant({
      fullName: 'Vikram Nair',
      phone: '9876543213',
    });
    assert.equal(failedCreate.ok, false);

    const blockedArchive = await controller.setTenantStatus(
      TENANT_1,
      'archived'
    );
    assert.equal(blockedArchive.ok, false);
    assert.equal(blockedArchive.category, 'archive_guard');

    assert.equal(events.length, 0);
    controller.dispose();
  });

  it('rejects cross-property tenant status updates and publishes zero invalidation events', async () => {
    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => {
      events.push(event);
    });

    const client = createFakeTenantClient({
      async updateTenant() {
        return {
          data: makeTenantRow({ property_id: PROP_B, status: 'archived' }),
          error: null,
        };
      },
    });

    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client }),
      invalidationBus: bus,
    });

    controller.syncAccess({
      userId: USER_ID,
      activePropertyId: PROP_A,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    const result = await controller.setTenantStatus(TENANT_1, 'archived');
    assert.equal(result.ok, false);
    assert.equal(result.category, 'relationship');
    assert.equal(events.length, 0);
    controller.dispose();
  });

  it('suppresses invalidation when the active property switches mid-flight', async () => {
    const bus = createPropertyInvalidationBus();
    const events: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => {
      events.push(event);
    });

    let resolveCreate: ((row: TenantDbRow) => void) | null = null;
    const client = createFakeTenantClient({
      createTenant(payload) {
        return new Promise((resolve) => {
          resolveCreate = (row) => resolve({ data: row, error: null });
          void payload;
        });
      },
    });

    const controller = createTenantController({
      resolveClient: () => ({ ok: true, client }),
      invalidationBus: bus,
    });

    controller.syncAccess({
      userId: USER_ID,
      activePropertyId: PROP_A,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });
    await flushMicrotasks();

    const pending = controller.createTenant({
      fullName: 'Meera Iyer',
      phone: '9876543214',
    });

    // Switch active property before the in-flight mutation settles.
    controller.syncAccess({
      userId: USER_ID,
      activePropertyId: PROP_B,
      activeRole: 'owner',
      propertyStatus: 'active',
      isAccessResolving: false,
    });

    if (resolveCreate) {
      const finish: (row: TenantDbRow) => void = resolveCreate;
      finish(makeTenantRow({ property_id: PROP_A, full_name: 'Meera Iyer' }));
    }

    const outcome = await pending;
    assert.equal(outcome.ok, false);
    assert.equal(events.length, 0);
    controller.dispose();
  });

  it('ignores self-originated tenant invalidations while still reacting to stay invalidations', async () => {
    const bus = createPropertyInvalidationBus();
    const receivedSources: string[] = [];

    const detach = attachPropertyInvalidationSubscriber({
      bus,
      userId: USER_ID,
      propertyId: PROP_A,
      targetDomains: ['tenants'],
      ignoreSources: ['tenants'],
      onInvalidate: (event) => {
        receivedSources.push(event.source);
      },
    });

    bus.publish({
      propertyId: PROP_A,
      userId: USER_ID,
      source: 'tenants',
      domains: ['tenants', 'home'],
      reason: 'confirmed',
      mutationKey: 'update_tenant:t1',
    });
    await flushMicrotasks();
    assert.deepEqual(receivedSources, []);

    bus.publish({
      propertyId: PROP_A,
      userId: USER_ID,
      source: 'stays',
      domains: ['stays', 'tenants', 'home'],
      reason: 'confirmed',
      mutationKey: 'check_in',
    });
    await flushMicrotasks();
    assert.deepEqual(receivedSources, ['stays']);

    detach();
  });
});

describe('Stage 13: Integration wiring and Android release configuration', () => {
  it('subscribes Home, Reports, and FoundationOverviewCard to both tenants and property domains', () => {
    const paths = [
      'src/features/home/home-context-core.tsx',
      'src/features/reports/reports-context-core.tsx',
      'src/features/home/FoundationOverviewCard.tsx',
    ];
    for (const relPath of paths) {
      const source = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
      assert.match(source, /'tenants'/, `${relPath} should listen to tenants`);
      assert.match(source, /'property'/, `${relPath} should listen to property`);
    }

    const tenantCtx = fs.readFileSync(
      path.join(REPO_ROOT, 'src/features/tenants/tenant-context-core.tsx'),
      'utf8'
    );
    assert.match(tenantCtx, /ignoreSources:\s*\['tenants'\]/);
    assert.match(tenantCtx, /invalidationBus,/);
  });

  it('configures app.json with required Android package, version, versionCode, scheme, and SecureStore plugin', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'app.json'), 'utf8');
    const parsed: {
      expo?: {
        name?: string;
        slug?: string;
        version?: string;
        scheme?: string;
        android?: { package?: string; versionCode?: number };
        plugins?: unknown[];
      };
    } = JSON.parse(raw);

    assert.equal(parsed.expo?.name, 'BinRo PG');
    assert.equal(parsed.expo?.slug, 'binro-pg');
    assert.equal(parsed.expo?.version, '1.0.0');
    assert.equal(parsed.expo?.scheme, 'binro-pg');
    assert.equal(parsed.expo?.android?.package, 'com.binro.pg');
    assert.equal(Number.isInteger(parsed.expo?.android?.versionCode), true);
    assert.ok((parsed.expo?.android?.versionCode ?? 0) >= 1);
    assert.equal(
      (parsed.expo?.plugins ?? []).includes('expo-secure-store'),
      true
    );
  });

  it('provides a valid non-secret eas.json for Android build profiles', () => {
    const raw = fs.readFileSync(path.join(REPO_ROOT, 'eas.json'), 'utf8');
    const parsed: {
      cli?: { version?: string; appVersionSource?: string };
      build?: {
        development?: { developmentClient?: boolean; distribution?: string };
        preview?: { distribution?: string; android?: { buildType?: string } };
        production?: {
          android?: { buildType?: string };
          autoIncrement?: boolean;
        };
      };
    } = JSON.parse(raw);

    assert.equal(parsed.cli?.appVersionSource, 'local');
    assert.equal(parsed.build?.development?.developmentClient, true);
    assert.equal(parsed.build?.preview?.android?.buildType, 'apk');
    assert.equal(parsed.build?.production?.android?.buildType, 'app-bundle');
    assert.equal(parsed.build?.production?.autoIncrement, true);
    assert.doesNotMatch(raw, /service_role|sb_secret_|password|keystore|token/i);
  });

  it('preserves all 15 historical migrations, adds Stage 13 (#16), Stage 13A (#17), Stage 13B (#18), and Stage 13C (#19) migrations, and balances Phase 5 (62), Stage 13 (30), Stage 13A (22), Stage 13B (59), and Stage 13C (74) pgTAP plans', () => {
    const migrations = fs
      .readdirSync(path.join(REPO_ROOT, 'supabase/migrations'))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    assert.equal(migrations.length, 19);
    assert.equal(
      migrations[14],
      '20261208100000_stage_12_phase5_warden_roster_and_lifecycle.sql'
    );
    assert.equal(
      migrations[15],
      '20261208120000_stage_13_property_archival_guard.sql'
    );
    assert.equal(
      migrations[16],
      '20261208140000_stage_13a_activate_rent_agreement_rpc.sql'
    );
    assert.equal(
      migrations[17],
      '20261208160000_stage_13b_agreement_write_path_closure.sql'
    );
    assert.equal(
      migrations[migrations.length - 1],
      '20261208180000_stage_13c_agreement_role_security_boundary.sql'
    );

    const dbTests = fs
      .readdirSync(path.join(REPO_ROOT, 'supabase/tests/database'))
      .filter((name) => name.endsWith('.sql'))
      .sort();
    assert.equal(dbTests.length, 15);

    const phase5Sql = fs.readFileSync(
      path.join(
        REPO_ROOT,
        'supabase/tests/database/11_warden_roster_and_lifecycle.sql'
      ),
      'utf8'
    );
    assert.match(phase5Sql, /SELECT\s+plan\(62\);/);
    assert.match(phase5Sql, /SELECT\s+\*\s+FROM\s+finish\(\);/);
    assert.match(phase5Sql, /ROLLBACK;/);

    const stage13Sql = fs.readFileSync(
      path.join(
        REPO_ROOT,
        'supabase/tests/database/12_property_archival_concurrency.sql'
      ),
      'utf8'
    );
    assert.match(stage13Sql, /SELECT\s+plan\(30\);/);
    assert.match(stage13Sql, /SELECT\s+\*\s+FROM\s+finish\(\);/);
    assert.match(stage13Sql, /ROLLBACK;/);

    const stage13aSql = fs.readFileSync(
      path.join(
        REPO_ROOT,
        'supabase/tests/database/13_agreement_activation_lock_order.sql'
      ),
      'utf8'
    );
    assert.match(stage13aSql, /SELECT\s+plan\(22\);/);
    assert.match(stage13aSql, /SELECT\s+\*\s+FROM\s+finish\(\);/);
    assert.match(stage13aSql, /ROLLBACK;/);

    const stage13bSql = fs.readFileSync(
      path.join(
        REPO_ROOT,
        'supabase/tests/database/14_agreement_write_path_closure.sql'
      ),
      'utf8'
    );
    assert.match(stage13bSql, /SELECT\s+plan\(59\);/);
    assert.match(stage13bSql, /SELECT\s+\*\s+FROM\s+finish\(\);/);
    assert.match(stage13bSql, /ROLLBACK;/);

    const stage13cSql = fs.readFileSync(
      path.join(
        REPO_ROOT,
        'supabase/tests/database/15_agreement_security_boundary.sql'
      ),
      'utf8'
    );
    assert.match(stage13cSql, /SELECT\s+plan\(74\);/);
    assert.match(stage13cSql, /SELECT\s+\*\s+FROM\s+finish\(\);/);
    assert.match(stage13cSql, /ROLLBACK;/);
  });
});
