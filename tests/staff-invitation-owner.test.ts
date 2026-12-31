import assert from 'node:assert/strict';

import {
  DEMO_OWNER_ID,
  buildInvitationAndStaffRecords,
} from '../src/lib/staff-service';
import { getDefaultPermissionsForRole } from '../src/lib/staff';
import {
  DEMO_SCOPE_KEY,
  STORAGE_VERSION,
  canWriteSnapshotToScope,
  extractOwnerIdFromScopeKey,
  getWorkspaceStorageFileName,
  resolveOwnerScopeKey,
  sanitizeLoadedWorkspaceSnapshot,
  type PersistedWorkspaceSnapshot,
  type WorkspaceSnapshotPayload,
} from '../src/lib/workspace-isolation';
import type { CreateStaffInvitationInput } from '../src/types/home';

const OWNER_A = '550e8400-e29b-41d4-a716-446655440011';
const OWNER_B = '550e8400-e29b-41d4-a716-446655440022';

function makeInput(ownerId: string, overrides: Partial<CreateStaffInvitationInput> = {}): CreateStaffInvitationInput {
  return {
    ownerId,
    ownerName: 'Owner Name',
    name: 'Kiran Manager',
    email: 'kiran@example.com',
    phone: '9876543210',
    whatsappSameAsPhone: true,
    monthlySalary: 15000,
    staffType: 'admin',
    roleId: 'admin_manager',
    role: 'Manager',
    propertyIds: ['prop-1'],
    allPropertiesAccess: false,
    permissions: getDefaultPermissionsForRole('admin_manager', 'admin'),
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('Rejects missing, whitespace, and local-owner placeholder ownerId', () => {
  for (const badOwnerId of ['', '   ', 'local-owner', ' local-owner ']) {
    const res = buildInvitationAndStaffRecords({
      input: makeInput(badOwnerId),
      existingInvitations: [],
      existingStaff: [],
      allPropertyIds: ['prop-1'],
      invitationId: 'inv-1',
      staffMemberId: 'staff-1',
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, 'owner_auth_required');
    }
  }
});

test('Rejects ownerId mismatch against expected workspace ownerId', () => {
  const res = buildInvitationAndStaffRecords({
    input: makeInput(OWNER_B),
    existingInvitations: [],
    existingStaff: [],
    allPropertyIds: ['prop-1'],
    invitationId: 'inv-2',
    staffMemberId: 'staff-2',
    expectedOwnerId: OWNER_A,
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.code, 'owner_mismatch');
  }

  // Demo owner ID must also be rejected when workspace expects an authenticated owner.
  const demoIntoAuth = buildInvitationAndStaffRecords({
    input: makeInput(DEMO_OWNER_ID),
    existingInvitations: [],
    existingStaff: [],
    allPropertyIds: ['prop-1'],
    invitationId: 'inv-3',
    staffMemberId: 'staff-3',
    expectedOwnerId: OWNER_A,
  });
  assert.equal(demoIntoAuth.ok, false);
  if (!demoIntoAuth.ok) {
    assert.equal(demoIntoAuth.code, 'owner_mismatch');
  }
});

test('Demo mode allows explicit DEMO_OWNER_ID isolated from authenticated owner workspaces', () => {
  const res = buildInvitationAndStaffRecords({
    input: makeInput(DEMO_OWNER_ID),
    existingInvitations: [],
    existingStaff: [],
    allPropertyIds: ['prop-demo-1'],
    invitationId: 'inv-demo',
    staffMemberId: 'staff-demo',
    expectedOwnerId: DEMO_OWNER_ID,
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.invitation.ownerId, DEMO_OWNER_ID);
    assert.equal(res.data.staffMember.ownerId, DEMO_OWNER_ID);
    assert.notEqual(res.data.invitation.ownerId, 'local-owner');
  }

  // Demo payload is written to demo scope, not any owner scope.
  assert.equal(getWorkspaceStorageFileName(DEMO_SCOPE_KEY), 'binro-workspace-demo-v1.json');
  assert.equal(
    canWriteSnapshotToScope(resolveOwnerScopeKey(OWNER_A), { ownerId: DEMO_OWNER_ID }),
    false
  );
});

test('Authenticated owner invitation stores exact ownerId in isolated owner workspace', () => {
  const res = buildInvitationAndStaffRecords({
    input: makeInput(OWNER_A),
    existingInvitations: [],
    existingStaff: [],
    allPropertyIds: ['prop-a-1'],
    invitationId: 'inv-a-1',
    staffMemberId: 'staff-a-1',
    expectedOwnerId: OWNER_A,
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.data.invitation.ownerId, OWNER_A);
  assert.equal(res.data.staffMember.ownerId, OWNER_A);

  const scopeA = resolveOwnerScopeKey(OWNER_A) as string;
  const scopeB = resolveOwnerScopeKey(OWNER_B) as string;
  const files = new Map<string, string>();

  const payloadA: WorkspaceSnapshotPayload = {
    ownerId: OWNER_A,
    properties: [{ id: 'prop-a-1', ownerId: OWNER_A, name: 'PG A' }],
    rooms: [],
    tenants: [],
    staff: [res.data.staffMember],
    staffInvitations: [res.data.invitation],
    staffMemberships: [],
    activeTenantStatuses: [],
    movedOutTenants: [],
    tenancyHistory: [],
    financialRecords: [],
    customFloorByProperty: {},
    customAmenitiesByProperty: {},
    selectedPropertyId: 'prop-a-1',
  };

  assert.equal(canWriteSnapshotToScope(scopeA, payloadA), true);
  assert.equal(canWriteSnapshotToScope(scopeB, payloadA), false);

  const persisted: PersistedWorkspaceSnapshot = {
    version: STORAGE_VERSION,
    updatedAt: '2026-12-30T15:00:00.000Z',
    ...payloadA,
    ownerId: extractOwnerIdFromScopeKey(scopeA) as string,
  };
  files.set(getWorkspaceStorageFileName(scopeA), JSON.stringify(persisted));

  const loadedA = sanitizeLoadedWorkspaceSnapshot(
    JSON.parse(files.get(getWorkspaceStorageFileName(scopeA)) as string),
    scopeA
  );
  assert.equal(loadedA?.staffInvitations?.length, 1);
  assert.equal(loadedA?.staffInvitations?.[0].ownerId, OWNER_A);
  assert.equal(loadedA?.staff?.[0].ownerId, OWNER_A);

  const loadedB = files.get(getWorkspaceStorageFileName(scopeB));
  assert.equal(loadedB, undefined);
});

console.log(`\nALL ${passed} STAFF INVITATION OWNER TESTS PASSED`);
