import assert from 'node:assert/strict';

import {
  applyTenancyCheckout,
  applyTenancyTransfer,
  createMoveInTenancyEntry,
  generateTenantId,
  generateUuidV4,
  getTenantTenancyHistory,
  isUuidV4,
  normalizeOptionalEmail,
  normalizeWorkspaceTenantFoundation,
  validateTenantPropertyRoomRelationship,
} from '../src/lib/tenant-foundation';
import {
  createEmptyTenantForm,
  validateTenantForm,
  validateTenantStep1,
} from '../src/lib/tenant-form';
import type {
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockTenant,
} from '../src/types/home';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
  TenancyHistoryEntry,
} from '../src/types/tenants';
import { validateEditTenantProfileInput } from '../src/utils/tenant-details';

const PROPERTIES: readonly MockProperty[] = [
  { id: 'prop-1', name: 'Sunrise PG' },
  { id: 'prop-2', name: 'Greenview Residency' },
];

const ROOMS: readonly MockRoom[] = [
  { id: 'room-101', propertyId: 'prop-1', roomNumber: '101', floor: '1', totalBeds: 2, occupiedBeds: 1 },
  { id: 'room-102', propertyId: 'prop-1', roomNumber: '102', floor: '1', totalBeds: 2, occupiedBeds: 0 },
  { id: 'room-201', propertyId: 'prop-2', roomNumber: '201', floor: '2', totalBeds: 2, occupiedBeds: 0 },
];

function makeTenant(overrides: Partial<MockTenant> = {}): MockTenant {
  return {
    id: 'legacy-tenant-001',
    propertyId: 'prop-1',
    roomId: 'room-101',
    roomNumber: '101',
    bedLabel: 'Bed A',
    name: 'Arjun Sharma',
    phoneCountryCode: '+91',
    phoneNumber: '9876543210',
    phone: '+91 9876543210',
    joiningDate: '2026-01-10',
    rentAmount: 8500,
    rentAmountPaise: 850000,
    securityDeposit: 17000,
    securityDepositPaise: 1700000,
    createdAt: '2026-01-10T09:00:00.000Z',
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('UUID v4 generation produces unique RFC4122 v4 IDs and avoids collisions', () => {
  const generated = new Set<string>();
  for (let i = 0; i < 200; i += 1) {
    const id = generateTenantId(generated);
    assert.equal(isUuidV4(id), true, `Expected valid UUID v4, got ${id}`);
    assert.equal(generated.has(id), false, `Duplicate UUID generated: ${id}`);
    generated.add(id);
  }
  const single = generateUuidV4();
  assert.equal(isUuidV4(single), true);
});

test('Normalization preserves valid existing unique legacy tenant IDs unchanged', () => {
  const tenant = makeTenant({ id: 'legacy-tenant-001' });
  const result = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [tenant],
    movedOutTenants: [],
    activeTenantStatuses: [],
    financialRecords: [],
  });

  assert.equal(result.tenants.length, 1);
  assert.equal(result.tenants[0].id, 'legacy-tenant-001');
  assert.equal(result.ambiguousDuplicateTenantIds.length, 0);
  assert.equal(result.issues.length, 0);
  assert.equal(result.tenancyHistory.length, 1);
  assert.equal(result.tenancyHistory[0].eventType, 'move_in');
  assert.equal(result.tenancyHistory[0].tenantId, 'legacy-tenant-001');
  assert.equal(result.tenancyHistory[0].endDate, null);
});

test('Repeated normalization is strictly idempotent with zero duplicate history entries', () => {
  const movedOut: MovedOutTenantRecord = {
    ...makeTenant({ id: 'legacy-out-1', moveOutDate: '2026-03-15' }),
    status: 'moved_out',
  };
  const first = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [makeTenant({ id: 'legacy-active-1' })],
    movedOutTenants: [movedOut],
    activeTenantStatuses: [],
    financialRecords: [],
  });
  assert.equal(first.changed, true);
  assert.equal(first.tenancyHistory.length, 3); // 1 active move_in + 1 moved_out move_in + 1 checkout

  const second = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: first.tenants,
    movedOutTenants: first.movedOutTenants,
    activeTenantStatuses: first.activeTenantStatuses,
    financialRecords: first.financialRecords,
    tenancyHistory: first.tenancyHistory,
  });
  assert.equal(second.changed, false);
  assert.deepEqual(second.tenancyHistory, first.tenancyHistory);
  assert.deepEqual(second.tenants, first.tenants);
  assert.deepEqual(second.movedOutTenants, first.movedOutTenants);
});

test('Duplicate tenant ID with financial references is preserved without destructive reassignment', () => {
  const t1 = makeTenant({ id: 'dup-id', name: 'Tenant One', roomId: 'room-101', roomNumber: '101' });
  const t2 = makeTenant({ id: 'dup-id', name: 'Tenant Two', roomId: 'room-102', roomNumber: '102' });
  const financials: readonly MockFinancialRecord[] = [
    {
      id: 'fin-1',
      propertyId: 'prop-1',
      tenantId: 'dup-id',
      type: 'due',
      period: 'this_month',
      amount: 8500,
      amountPaise: 850000,
      description: 'Rent due',
    },
  ];
  const statuses: readonly ActiveTenantStatusAssignment[] = [
    { tenantId: 'dup-id', status: 'notice' },
  ];

  const result = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [t1, t2],
    movedOutTenants: [],
    activeTenantStatuses: statuses,
    financialRecords: financials,
  });

  assert.equal(result.tenants[0].id, 'dup-id');
  assert.equal(result.tenants[1].id, 'dup-id');
  assert.equal(result.financialRecords, financials);
  assert.equal(result.financialRecords[0].tenantId, 'dup-id');
  assert.deepEqual(result.ambiguousDuplicateTenantIds, ['dup-id']);
  assert.equal(
    result.issues.some((issue) => issue.code === 'duplicate_tenant_id_ambiguous'),
    true
  );
  // Must NOT synthesize ambiguous history for duplicate IDs.
  assert.equal(result.tenancyHistory.length, 0);
});

test('Unreferenced duplicate tenant ID is safely repaired with a new UUID', () => {
  const t1 = makeTenant({ id: 'dup-safe', name: 'Tenant One' });
  const t2 = makeTenant({ id: 'dup-safe', name: 'Tenant Two', roomId: 'room-102', roomNumber: '102' });

  const result = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [t1, t2],
    movedOutTenants: [],
    activeTenantStatuses: [],
    financialRecords: [],
  });

  assert.equal(result.tenants[0].id, 'dup-safe');
  assert.equal(isUuidV4(result.tenants[1].id), true);
  assert.notEqual(result.tenants[1].id, 'dup-safe');
  assert.equal(result.ambiguousDuplicateTenantIds.length, 0);
  assert.equal(
    result.issues.some((issue) => issue.code === 'duplicate_tenant_id_repaired'),
    true
  );
});

test('Owner ID preservation and conservative backfill protection', () => {
  const ownedByA = makeTenant({ id: 't-a', ownerId: 'owner-a' });
  const unowned = makeTenant({ id: 't-u', ownerId: undefined });

  // Default: never silently backfill missing ownerId onto legacy unowned records.
  const defaultRun = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [unowned],
    movedOutTenants: [],
    activeTenantStatuses: [],
    financialRecords: [],
    authenticatedOwnerId: 'owner-b',
  });
  assert.equal(defaultRun.tenants[0].ownerId, undefined);

  // Mixed owner workspace: owner-a preserved, owner-b MUST NOT claim unowned record even with opt-in.
  const conflictRun = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [ownedByA, unowned],
    movedOutTenants: [],
    activeTenantStatuses: [],
    financialRecords: [],
    authenticatedOwnerId: 'owner-b',
    allowMissingOwnerBackfill: true,
  });
  assert.equal(conflictRun.tenants[0].ownerId, 'owner-a');
  assert.equal(conflictRun.tenants[1].ownerId, undefined);
  assert.equal(
    conflictRun.issues.some((issue) => issue.code === 'mixed_owner_records'),
    true
  );

  // Single-owner opt-in backfill: succeeds cleanly.
  const singleOwnerRun = normalizeWorkspaceTenantFoundation({
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [unowned],
    movedOutTenants: [],
    activeTenantStatuses: [],
    financialRecords: [],
    authenticatedOwnerId: 'owner-a',
    allowMissingOwnerBackfill: true,
  });
  assert.equal(singleOwnerRun.tenants[0].ownerId, 'owner-a');
});

test('Property-room relationship validation rejects mismatched room and property', () => {
  const ok = validateTenantPropertyRoomRelationship({
    propertyId: 'prop-1',
    roomId: 'room-101',
    properties: PROPERTIES,
    rooms: ROOMS,
  });
  assert.equal(ok.ok, true);

  const mismatched = validateTenantPropertyRoomRelationship({
    propertyId: 'prop-1',
    roomId: 'room-201',
    properties: PROPERTIES,
    rooms: ROOMS,
  });
  assert.equal(mismatched.ok, false);

  const missingProp = validateTenantPropertyRoomRelationship({
    propertyId: 'prop-missing',
    roomId: 'room-101',
    properties: PROPERTIES,
    rooms: ROOMS,
  });
  assert.equal(missingProp.ok, false);
});

test('Tenancy history tracks move-in, room transfer, property transfer, and checkout with permanent tenantId', () => {
  const tenantId = generateTenantId();
  const tenant = makeTenant({
    id: tenantId,
    ownerId: 'owner-1',
    propertyId: 'prop-1',
    roomId: 'room-101',
    roomNumber: '101',
    bedLabel: 'Bed A',
    joiningDate: '2026-01-01',
  });

  let history: TenancyHistoryEntry[] = [
    createMoveInTenancyEntry({
      tenant,
      startDate: '2026-01-01',
      createdAt: '2026-01-01T10:00:00.000Z',
    }),
  ];

  // Room transfer within same property
  history = applyTenancyTransfer({
    history,
    tenant,
    targetPropertyId: 'prop-1',
    targetRoom: { id: 'room-102', roomNumber: '102' },
    nextBedLabel: 'Bed B',
    transferDate: '2026-02-01',
    timestampISO: '2026-02-01T10:00:00.000Z',
  });
  assert.equal(history.length, 2);
  assert.equal(history[0].endDate, '2026-02-01');
  assert.equal(history[1].eventType, 'room_transfer');
  assert.equal(history[1].tenantId, tenantId);
  assert.equal(history[1].ownerId, 'owner-1');
  assert.equal(history[1].previousPropertyId, 'prop-1');
  assert.equal(history[1].previousRoomId, 'room-101');
  assert.equal(history[1].previousRoomNumber, '101');
  assert.equal(history[1].previousBedLabel, 'Bed A');
  assert.equal(history[1].roomId, 'room-102');
  assert.equal(history[1].endDate, null);

  // Property transfer
  const movedTenant1: MockTenant = {
    ...tenant,
    roomId: 'room-102',
    roomNumber: '102',
    bedLabel: 'Bed B',
  };
  history = applyTenancyTransfer({
    history,
    tenant: movedTenant1,
    targetPropertyId: 'prop-2',
    targetRoom: { id: 'room-201', roomNumber: '201' },
    nextBedLabel: 'Bed A',
    transferDate: '2026-03-01',
    timestampISO: '2026-03-01T10:00:00.000Z',
  });
  assert.equal(history.length, 3);
  assert.equal(history[1].endDate, '2026-03-01');
  assert.equal(history[2].eventType, 'property_transfer');
  assert.equal(history[2].previousPropertyId, 'prop-1');
  assert.equal(history[2].propertyId, 'prop-2');
  assert.equal(history[2].roomId, 'room-201');
  assert.equal(history[2].endDate, null);

  // Checkout
  const movedTenant2: MockTenant = {
    ...movedTenant1,
    propertyId: 'prop-2',
    roomId: 'room-201',
    roomNumber: '201',
    bedLabel: 'Bed A',
  };
  history = applyTenancyCheckout({
    history,
    tenant: movedTenant2,
    checkoutDate: '2026-04-15',
    timestampISO: '2026-04-15T10:00:00.000Z',
  });

  const tenantHistory = getTenantTenancyHistory(history, tenantId);
  assert.equal(tenantHistory.length, 4);
  assert.equal(tenantHistory[2].endDate, '2026-04-15');
  assert.equal(tenantHistory[3].eventType, 'checkout');
  assert.equal(tenantHistory[3].startDate, '2026-04-15');
  assert.equal(tenantHistory[3].endDate, '2026-04-15');
  assert.equal(tenantHistory.every((entry) => entry.tenantId === tenantId), true);
  assert.equal(tenantHistory.every((entry) => entry.ownerId === 'owner-1'), true);
});

test('Optional email handling accepts empty email, trims valid email, and rejects invalid format', () => {
  assert.equal(normalizeOptionalEmail(''), undefined);
  assert.equal(normalizeOptionalEmail('   '), undefined);
  assert.equal(normalizeOptionalEmail('  user@example.com  '), 'user@example.com');

  const baseForm = createEmptyTenantForm({ propertyId: 'prop-1', roomId: 'room-101' });
  baseForm.fullName = 'Priya Nair';
  baseForm.gender = 'Female';
  baseForm.profession = 'Student';
  baseForm.phoneNumber = '9876543210';
  baseForm.rentalType = 'Monthly';
  baseForm.rentAmount = '8000';
  baseForm.securityDeposit = '8000';
  baseForm.rentBillingCycleType = 'day_of_month';
  baseForm.rentBillingCycleDay = 1;
  baseForm.joiningDate = '2026-01-10';

  // Empty email passes add-tenant validation
  const emptyStep1 = validateTenantStep1({ ...baseForm, email: '' });
  assert.equal(emptyStep1.valid, true);

  const emptyFull = validateTenantForm(
    { ...baseForm, email: '   ' },
    { properties: PROPERTIES, rooms: ROOMS, tenants: [], today: '2026-01-15' }
  );
  assert.equal(emptyFull.valid, true);
  if (emptyFull.valid) {
    assert.equal(emptyFull.value.email, undefined);
  }

  // Invalid non-empty email fails add-tenant validation
  const badStep1 = validateTenantStep1({ ...baseForm, email: 'not-an-email' });
  assert.equal(badStep1.valid, false);

  // Edit profile validation keeps email optional and rejects bad format
  const editEmpty = validateEditTenantProfileInput({
    fullName: 'Priya Nair',
    gender: 'Female',
    profession: 'Student',
    phoneNumber: '9876543210',
    email: '',
    permanentAddress: '',
    pincode: '',
    stateCode: '',
    stateName: '',
  });
  assert.equal(editEmpty.valid, true);

  const editInvalid = validateEditTenantProfileInput({
    fullName: 'Priya Nair',
    gender: 'Female',
    profession: 'Student',
    phoneNumber: '9876543210',
    email: 'invalid@',
    permanentAddress: '',
    pincode: '',
    stateCode: '',
    stateName: '',
  });
  assert.equal(editInvalid.valid, false);
});

test('v1 workspace JSON round-trip preserves legacy snapshots without tenancyHistory', () => {
  const legacySnapshotJson = JSON.stringify({
    version: 1,
    updatedAt: '2026-01-10T10:00:00.000Z',
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [makeTenant({ id: 'legacy-v1-id' })],
    activeTenantStatuses: [],
    movedOutTenants: [],
    financialRecords: [
      {
        id: 'fin-v1-1',
        propertyId: 'prop-1',
        tenantId: 'legacy-v1-id',
        type: 'due',
        period: 'this_month',
        amount: 8500,
        amountPaise: 850000,
        description: 'Rent',
      },
    ],
    customFloorByProperty: {},
    customAmenitiesByProperty: {},
    selectedPropertyId: 'all',
  });

  const parsed = JSON.parse(legacySnapshotJson);
  const normalized = normalizeWorkspaceTenantFoundation({
    properties: parsed.properties,
    rooms: parsed.rooms,
    tenants: parsed.tenants,
    movedOutTenants: parsed.movedOutTenants,
    activeTenantStatuses: parsed.activeTenantStatuses,
    financialRecords: parsed.financialRecords,
    tenancyHistory: parsed.tenancyHistory,
  });

  assert.equal(normalized.tenants[0].id, 'legacy-v1-id');
  assert.equal(normalized.financialRecords[0].tenantId, 'legacy-v1-id');
  assert.equal(normalized.tenancyHistory.length, 1);

  // Simulate reload after saving normalized payload.
  const reloaded = JSON.parse(
    JSON.stringify({
      ...parsed,
      tenants: normalized.tenants,
      movedOutTenants: normalized.movedOutTenants,
      tenancyHistory: normalized.tenancyHistory,
      financialRecords: normalized.financialRecords,
    })
  );
  const normalizedAfterReload = normalizeWorkspaceTenantFoundation({
    properties: reloaded.properties,
    rooms: reloaded.rooms,
    tenants: reloaded.tenants,
    movedOutTenants: reloaded.movedOutTenants,
    activeTenantStatuses: reloaded.activeTenantStatuses,
    financialRecords: reloaded.financialRecords,
    tenancyHistory: reloaded.tenancyHistory,
  });
  assert.equal(normalizedAfterReload.changed, false);
  assert.equal(normalizedAfterReload.tenancyHistory.length, 1);
  assert.equal(normalizedAfterReload.tenants[0].id, 'legacy-v1-id');
});

console.log(`\nALL ${passed} TENANT FOUNDATION TESTS PASSED`);
