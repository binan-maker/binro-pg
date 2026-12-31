import assert from 'node:assert/strict';

import {
  DEMO_SCOPE_KEY,
  LEGACY_LIVE_SCOPE_KEY,
  STORAGE_VERSION,
  canWriteSnapshotToScope,
  createWorkspaceWriteGuard,
  evaluateLegacyWorkspaceMigration,
  extractOwnerIdFromScopeKey,
  getWorkspaceStorageFileName,
  isOwnerScopeKey,
  loadOrMigrateOwnerWorkspace,
  resolveOwnerScopeKey,
  resolveWorkspaceScopeKey,
  sanitizeLoadedWorkspaceSnapshot,
  type PersistedWorkspaceSnapshot,
  type WorkspaceSnapshotPayload,
} from '../src/lib/workspace-isolation';
import {
  generateTenantId,
  normalizeWorkspaceTenantFoundation,
} from '../src/lib/tenant-foundation';
import type { MockFinancialRecord, MockProperty, MockRoom, MockTenant } from '../src/types/home';
import type { TenancyHistoryEntry } from '../src/types/tenants';

const OWNER_A = '550e8400-e29b-41d4-a716-446655440001';
const OWNER_B = '550e8400-e29b-41d4-a716-446655440002';

function createMemoryStorage() {
  const files = new Map<string, string>();
  return {
    files,
    loadSnapshot(scopeKey: string): PersistedWorkspaceSnapshot | null {
      const fileName = getWorkspaceStorageFileName(scopeKey);
      const raw = files.get(fileName);
      if (!raw) return null;
      return sanitizeLoadedWorkspaceSnapshot(JSON.parse(raw), scopeKey);
    },
    saveSnapshot(scopeKey: string, snapshot: WorkspaceSnapshotPayload): boolean {
      if (!canWriteSnapshotToScope(scopeKey, snapshot)) {
        return false;
      }
      const expectedOwnerId = extractOwnerIdFromScopeKey(scopeKey);
      const fileName = getWorkspaceStorageFileName(scopeKey);
      const payload: PersistedWorkspaceSnapshot = {
        version: STORAGE_VERSION,
        updatedAt: '2026-12-30T12:00:00.000Z',
        ...snapshot,
        ...(expectedOwnerId ? { ownerId: expectedOwnerId } : {}),
      };
      files.set(fileName, JSON.stringify(payload));
      return true;
    },
  };
}

function makePayload(
  ownerId: string | undefined,
  label: string,
  options?: {
    withTenancyHistory?: boolean;
    omitChildOwnerIds?: boolean;
  }
): WorkspaceSnapshotPayload {
  const propId = `prop-${label}`;
  const roomId = `room-${label}`;
  const tenantId = `tenant-${label}`;
  const childOwner = options?.omitChildOwnerIds ? undefined : ownerId;

  const property: MockProperty = {
    id: propId,
    ...(childOwner ? { ownerId: childOwner } : {}),
    name: `Property ${label}`,
  };
  const room: MockRoom = {
    id: roomId,
    ...(childOwner ? { ownerId: childOwner } : {}),
    propertyId: propId,
    roomNumber: '101',
    floor: '1',
    totalBeds: 2,
    occupiedBeds: 1,
  };
  const tenant: MockTenant = {
    id: tenantId,
    ...(childOwner ? { ownerId: childOwner } : {}),
    propertyId: propId,
    roomId,
    roomNumber: '101',
    bedLabel: 'Bed A',
    name: `Tenant ${label}`,
    joiningDate: '2026-01-10',
    rentAmount: 9000,
    rentAmountPaise: 900000,
  };
  const financial: MockFinancialRecord = {
    id: `fin-${label}`,
    ...(childOwner ? { ownerId: childOwner } : {}),
    propertyId: propId,
    tenantId,
    type: 'due',
    period: 'this_month',
    amount: 9000,
    amountPaise: 900000,
    description: `Rent ${label}`,
  };
  const history: TenancyHistoryEntry[] = options?.withTenancyHistory
    ? [
        {
          id: `hist-${label}`,
          tenantId,
          ...(childOwner ? { ownerId: childOwner } : {}),
          propertyId: propId,
          roomId,
          roomNumber: '101',
          bedLabel: 'Bed A',
          eventType: 'move_in',
          startDate: '2026-01-10',
          endDate: null,
          createdAt: '2026-01-10T09:00:00.000Z',
        },
      ]
    : [];

  return {
    ...(ownerId ? { ownerId } : {}),
    properties: [property],
    rooms: [room],
    tenants: [tenant],
    staff: [],
    staffInvitations: [],
    staffMemberships: [],
    activeTenantStatuses: [],
    movedOutTenants: [],
    tenancyHistory: history,
    financialRecords: [financial],
    customFloorByProperty: {},
    customAmenitiesByProperty: {},
    selectedPropertyId: propId,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('Rejects emails, phone numbers, and invalid identifiers as owner scope keys', () => {
  assert.equal(resolveOwnerScopeKey('user@example.com'), null);
  assert.equal(resolveOwnerScopeKey('+919876543210'), null);
  assert.equal(resolveOwnerScopeKey('Owner Name'), null);
  assert.equal(resolveOwnerScopeKey('../evil'), null);
  assert.equal(resolveOwnerScopeKey(''), null);
  assert.equal(resolveOwnerScopeKey('   '), null);
  assert.equal(resolveOwnerScopeKey(null), null);

  const scopeA = resolveOwnerScopeKey(OWNER_A);
  const scopeB = resolveOwnerScopeKey(OWNER_B);
  assert.equal(scopeA, `owner-${OWNER_A}`);
  assert.equal(scopeB, `owner-${OWNER_B}`);
  assert.notEqual(scopeA, scopeB);
  assert.equal(isOwnerScopeKey(scopeA), true);
  assert.equal(isOwnerScopeKey(DEMO_SCOPE_KEY), false);
  assert.equal(isOwnerScopeKey(LEGACY_LIVE_SCOPE_KEY), false);
  assert.equal(extractOwnerIdFromScopeKey(scopeA), OWNER_A);

  assert.equal(
    getWorkspaceStorageFileName(scopeA as string),
    `binro-workspace-owner-${OWNER_A}-v1.json`
  );
  assert.equal(
    getWorkspaceStorageFileName(scopeB as string),
    `binro-workspace-owner-${OWNER_B}-v1.json`
  );
  // Long distinct IDs (>48 chars) must NOT collide due to truncation.
  const longA = resolveOwnerScopeKey(`${'a'.repeat(50)}-1`) as string;
  const longB = resolveOwnerScopeKey(`${'a'.repeat(50)}-2`) as string;
  assert.notEqual(
    getWorkspaceStorageFileName(longA),
    getWorkspaceStorageFileName(longB)
  );
});

test('Auth loading and signed-out states never resolve to shared live workspace', () => {
  assert.equal(
    resolveWorkspaceScopeKey({
      demoMode: false,
      authenticatedUserId: OWNER_A,
      isAuthInitialized: false,
    }),
    null
  );
  assert.equal(
    resolveWorkspaceScopeKey({
      demoMode: false,
      authenticatedUserId: null,
      isAuthInitialized: true,
    }),
    null
  );
  assert.equal(
    resolveWorkspaceScopeKey({
      demoMode: true,
      authenticatedUserId: OWNER_A,
      isAuthInitialized: true,
    }),
    DEMO_SCOPE_KEY
  );
  assert.equal(
    resolveWorkspaceScopeKey({
      demoMode: false,
      authenticatedUserId: OWNER_A,
      isAuthInitialized: true,
    }),
    `owner-${OWNER_A}`
  );
});

test('Full account-switch lifecycle keeps Owner A, Owner B, and Demo strictly isolated', () => {
  const storage = createMemoryStorage();
  const guard = createWorkspaceWriteGuard();

  // A signs in and creates property/room/tenant/finance/history
  const scopeA = resolveWorkspaceScopeKey({ demoMode: false, authenticatedUserId: OWNER_A, isAuthInitialized: true }) as string;
  const tokenA = guard.activate(scopeA, OWNER_A);
  const payloadA = makePayload(OWNER_A, 'A', { withTenancyHistory: true });
  assert.equal(guard.canCommit(tokenA, payloadA), true);
  assert.equal(storage.saveSnapshot(scopeA, payloadA), true);

  // A signs out -> guard deactivated, no live scope active
  guard.deactivate(tokenA);
  assert.equal(guard.getCurrentToken().scopeKey, null);
  assert.equal(guard.canCommit(tokenA, payloadA), false);

  // B signs in -> sees empty workspace, writes B's own data
  const scopeB = resolveWorkspaceScopeKey({ demoMode: false, authenticatedUserId: OWNER_B, isAuthInitialized: true }) as string;
  assert.equal(storage.loadSnapshot(scopeB), null);
  const tokenB = guard.activate(scopeB, OWNER_B);
  const payloadB = makePayload(OWNER_B, 'B', { withTenancyHistory: true });
  assert.equal(guard.canCommit(tokenB, payloadB), true);
  assert.equal(storage.saveSnapshot(scopeB, payloadB), true);

  // Demo mode remains completely independent
  const demoScope = resolveWorkspaceScopeKey({ demoMode: true, authenticatedUserId: OWNER_B, isAuthInitialized: true }) as string;
  assert.equal(storage.loadSnapshot(demoScope), null);
  assert.equal(storage.saveSnapshot(demoScope, makePayload(undefined, 'DEMO')), true);

  // B signs out, A signs back in -> restores A's exact data and tenancy history
  guard.deactivate(tokenB);
  const loadedA = loadOrMigrateOwnerWorkspace({
    authenticatedOwnerId: OWNER_A,
    loadSnapshot: storage.loadSnapshot,
    saveSnapshot: storage.saveSnapshot,
  });
  assert.equal(loadedA.migrationStatus, 'already_has_owner_workspace');
  assert.equal(loadedA.snapshot?.properties[0].name, 'Property A');
  assert.equal(loadedA.snapshot?.tenants[0].id, 'tenant-A');
  assert.equal(loadedA.snapshot?.financialRecords[0].id, 'fin-A');
  assert.equal(loadedA.snapshot?.tenancyHistory?.length, 1);

  const loadedB = loadOrMigrateOwnerWorkspace({
    authenticatedOwnerId: OWNER_B,
    loadSnapshot: storage.loadSnapshot,
    saveSnapshot: storage.saveSnapshot,
  });
  assert.equal(loadedB.snapshot?.properties[0].name, 'Property B');
  assert.equal(loadedB.snapshot?.tenants[0].id, 'tenant-B');

  const loadedDemo = storage.loadSnapshot(DEMO_SCOPE_KEY);
  assert.equal(loadedDemo?.properties[0].name, 'Property DEMO');
});

test('Legacy shared workspace without ownerId requires manual resolution and is never auto-claimed', () => {
  const storage = createMemoryStorage();
  storage.saveSnapshot(LEGACY_LIVE_SCOPE_KEY, makePayload(undefined, 'LEGACY', { omitChildOwnerIds: true }));

  const attemptA = loadOrMigrateOwnerWorkspace({
    authenticatedOwnerId: OWNER_A,
    loadSnapshot: storage.loadSnapshot,
    saveSnapshot: storage.saveSnapshot,
  });
  assert.equal(attemptA.snapshot, null);
  assert.equal(attemptA.didMigrate, false);
  assert.equal(attemptA.migrationStatus, 'requires_manual_resolution');
  assert.equal(attemptA.migrationIssues.length > 0, true);

  // Legacy file must remain preserved untouched.
  const preservedLegacy = storage.loadSnapshot(LEGACY_LIVE_SCOPE_KEY);
  assert.equal(preservedLegacy?.tenants[0].id, 'tenant-LEGACY');
  assert.equal(storage.loadSnapshot(`owner-${OWNER_A}`), null);
});

test('Legacy shared workspace with mixed owners or another owner is never migrated', () => {
  const mixedPayload = makePayload(OWNER_A, 'MIXED', { withTenancyHistory: true });
  const mixedSnapshot: PersistedWorkspaceSnapshot = {
    version: STORAGE_VERSION,
    updatedAt: '2026-12-30T10:00:00.000Z',
    ...mixedPayload,
    tenants: [
      ...mixedPayload.tenants,
      {
        ...mixedPayload.tenants[0],
        id: 'tenant-other',
        ownerId: OWNER_B,
      },
    ],
  };

  const mixedEval = evaluateLegacyWorkspaceMigration({
    legacySnapshot: mixedSnapshot,
    authenticatedOwnerId: OWNER_A,
  });
  assert.equal(mixedEval.eligible, false);
  assert.equal(mixedEval.status, 'ambiguous_mixed_owners');

  const otherEval = evaluateLegacyWorkspaceMigration({
    legacySnapshot: {
      version: STORAGE_VERSION,
      updatedAt: '2026-12-30T10:00:00.000Z',
      ...makePayload(OWNER_B, 'ONLY_B', { withTenancyHistory: true }),
    },
    authenticatedOwnerId: OWNER_A,
  });
  assert.equal(otherEval.eligible, false);
  assert.equal(otherEval.status, 'belongs_to_other_owner');
});

test('Legacy workspace with consistent matching ownerId migrates safely, idempotently, and keeps original', () => {
  const storage = createMemoryStorage();
  const tenantUuid = generateTenantId();
  const legacyPayload = makePayload(OWNER_A, 'OWNED_A', { withTenancyHistory: true });
  legacyPayload.tenants = [{ ...legacyPayload.tenants[0], id: tenantUuid }];
  legacyPayload.financialRecords = [{ ...legacyPayload.financialRecords[0], tenantId: tenantUuid }];
  legacyPayload.tenancyHistory = [
    { ...(legacyPayload.tenancyHistory as TenancyHistoryEntry[])[0], tenantId: tenantUuid },
  ];
  storage.saveSnapshot(LEGACY_LIVE_SCOPE_KEY, legacyPayload);

  // First load by Owner A migrates safely
  const migratedA = loadOrMigrateOwnerWorkspace({
    authenticatedOwnerId: OWNER_A,
    loadSnapshot: storage.loadSnapshot,
    saveSnapshot: storage.saveSnapshot,
    nowISO: '2026-12-30T15:00:00.000Z',
  });
  assert.equal(migratedA.didMigrate, true);
  assert.equal(migratedA.migrationStatus, 'migrated');
  assert.equal(migratedA.snapshot?.tenants[0].id, tenantUuid);
  assert.equal(migratedA.snapshot?.financialRecords[0].tenantId, tenantUuid);
  assert.equal(migratedA.snapshot?.tenancyHistory?.[0].tenantId, tenantUuid);
  assert.equal(migratedA.snapshot?.legacyMigration?.migratedFromScope, 'live');

  // Original legacy file is preserved
  assert.equal(storage.loadSnapshot(LEGACY_LIVE_SCOPE_KEY)?.tenants[0].id, tenantUuid);

  // Owner B signing in does NOT receive Owner A's legacy workspace
  const attemptB = loadOrMigrateOwnerWorkspace({
    authenticatedOwnerId: OWNER_B,
    loadSnapshot: storage.loadSnapshot,
    saveSnapshot: storage.saveSnapshot,
  });
  assert.equal(attemptB.snapshot, null);
  assert.equal(attemptB.didMigrate, false);
  assert.equal(attemptB.migrationStatus, 'belongs_to_other_owner');

  // Second load by Owner A is idempotent and does not re-migrate
  const reloadA = loadOrMigrateOwnerWorkspace({
    authenticatedOwnerId: OWNER_A,
    loadSnapshot: storage.loadSnapshot,
    saveSnapshot: storage.saveSnapshot,
  });
  assert.equal(reloadA.didMigrate, false);
  assert.equal(reloadA.migrationStatus, 'already_has_owner_workspace');

  // Tenant foundation normalization preserves migrated IDs, history, and financial references
  const normalized = normalizeWorkspaceTenantFoundation({
    properties: reloadA.snapshot?.properties ?? [],
    rooms: reloadA.snapshot?.rooms ?? [],
    tenants: reloadA.snapshot?.tenants ?? [],
    movedOutTenants: reloadA.snapshot?.movedOutTenants ?? [],
    activeTenantStatuses: reloadA.snapshot?.activeTenantStatuses ?? [],
    financialRecords: reloadA.snapshot?.financialRecords ?? [],
    tenancyHistory: reloadA.snapshot?.tenancyHistory,
    authenticatedOwnerId: OWNER_A,
  });
  assert.equal(normalized.changed, false);
  assert.equal(normalized.tenants[0].id, tenantUuid);
  assert.equal(normalized.financialRecords[0].tenantId, tenantUuid);
  assert.equal(normalized.tenancyHistory[0].tenantId, tenantUuid);
});

test('Rapid account switching rejects stale writes and mismatched owner payloads', () => {
  const storage = createMemoryStorage();
  const guard = createWorkspaceWriteGuard();

  const scopeA = `owner-${OWNER_A}`;
  const scopeB = `owner-${OWNER_B}`;
  const tokenA = guard.activate(scopeA, OWNER_A);
  const stalePayloadA = makePayload(OWNER_A, 'STALE_A');

  // Rapid switch directly from A -> B before A's deferred write commits
  const tokenB = guard.activate(scopeB, OWNER_B);
  const payloadB = makePayload(OWNER_B, 'FRESH_B');

  assert.equal(guard.canCommit(tokenA, stalePayloadA), false);
  assert.equal(guard.canCommit(tokenB, payloadB), true);
  assert.equal(storage.saveSnapshot(scopeB, payloadB), true);

  // Even calling deactivate with stale tokenA must NOT deactivate active tokenB
  guard.deactivate(tokenA);
  assert.equal(guard.canCommit(tokenB, payloadB), true);

  // Storage layer itself rejects mismatched ownerId payload
  assert.equal(storage.saveSnapshot(scopeB, stalePayloadA), false);
  assert.equal(storage.loadSnapshot(scopeB)?.properties[0].name, 'Property FRESH_B');

  // Storage loader rejects a tampered snapshot with wrong ownerId
  storage.files.set(
    getWorkspaceStorageFileName(scopeB),
    JSON.stringify({
      version: STORAGE_VERSION,
      updatedAt: '2026-12-30T15:00:00.000Z',
      ...stalePayloadA,
    })
  );
  assert.equal(storage.loadSnapshot(scopeB), null);
});

console.log(`\nALL ${passed} WORKSPACE ISOLATION TESTS PASSED`);
