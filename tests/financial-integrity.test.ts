import {
  checkFinancialRecordOwnerAccess,
  findTenantAcrossActiveAndMovedOut,
  planCollectionDeletion,
  planTenantDeletion,
  validateSecurityDepositCollectionDelete,
  validateSecurityDepositCollectionEdit,
} from '../src/lib/financial-integrity';
import {
  paiseToRupeesExact,
  rupeesToPaiseExact,
} from '../src/lib/financial-ledger';
import type {
  HomeDataset,
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockTenant,
} from '../src/types/home';
import type { MovedOutTenantRecord, TenancyHistoryEntry } from '../src/types/tenants';
import {
  buildCollectionRecordsList,
  buildFinanceTenantMap,
  buildPendingDueTenants,
  buildRefundRecordsList,
  computeQuickViewSummary,
} from '../src/utils/finance';
import { computeTenantDepositBook } from '../src/utils/tenant-details';

let passed = 0;

function assertEqual<T>(actual: T, expected: T, message?: string) {
  if (!Object.is(actual, expected)) {
    throw new Error(
      `${message ?? 'Assertion failed'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertOk(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    throw new Error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const PROP_A: MockProperty = {
  id: 'prop-a',
  ownerId: 'owner-1',
  name: 'Alpha Residency',
  city: 'Bengaluru',
  fullAddress: 'Street 1',
};

const PROP_B: MockProperty = {
  id: 'prop-b',
  ownerId: 'owner-1',
  name: 'Beta Heights',
  city: 'Bengaluru',
  fullAddress: 'Street 2',
};

const ROOM_A1: MockRoom = {
  id: 'room-a1',
  ownerId: 'owner-1',
  propertyId: 'prop-a',
  roomNumber: '101',
  floor: '1',
  totalBeds: 2,
  occupiedBeds: 1,
  rentPerBed: 8500,
};

function makeTenant(overrides: Partial<MockTenant> = {}): MockTenant {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    ownerId: 'owner-1',
    propertyId: 'prop-a',
    roomId: 'room-a1',
    name: 'Arjun Mehta',
    roomNumber: '101',
    bedLabel: 'Bed A',
    phone: '9876543210',
    rentAmount: 8500,
    rentAmountPaise: 850000,
    securityDeposit: 15000,
    securityDepositPaise: 1500000,
    joiningDate: '2026-01-01',
    ...overrides,
  };
}

function makeMovedOutTenant(
  overrides: Partial<MovedOutTenantRecord> = {}
): MovedOutTenantRecord {
  return {
    ...makeTenant(overrides),
    status: 'moved_out',
  };
}

function makeRecord(overrides: Partial<MockFinancialRecord> = {}): MockFinancialRecord {
  return {
    id: 'rec-1',
    ownerId: 'owner-1',
    propertyId: 'prop-a',
    tenantId: '11111111-1111-4111-8111-111111111111',
    type: 'collection',
    period: 'this_month',
    amount: 8500,
    amountPaise: 850000,
    category: 'Rent',
    recordedAt: '2026-03-05',
    createdAt: '2026-03-05T10:00:00.000Z',
    description: 'Rent payment',
    ...overrides,
  };
}

// 1. Moved-out tenant collections remain visible with real tenant details.
test('buildCollectionRecordsList resolves moved-out tenants by permanent tenantId', () => {
  const movedOut = makeMovedOutTenant({
    id: 't-moved-1',
    name: 'Kiran Nair',
    roomNumber: '204',
  });
  const dataset: HomeDataset = {
    properties: [PROP_A, PROP_B],
    rooms: [ROOM_A1],
    tenants: [],
    movedOutTenants: [movedOut],
    staff: [],
    financialRecords: [
      makeRecord({
        id: 'col-moved-1',
        tenantId: movedOut.id,
        category: 'Rent',
        amount: 9200,
        amountPaise: 920000,
      }),
    ],
  };

  const list = buildCollectionRecordsList(dataset, 'all', undefined, undefined, '2026-03-10');
  assertEqual(list.length, 1);
  assertEqual(list[0].tenantId, movedOut.id);
  assertEqual(list[0].tenantName, 'Kiran Nair');
  assertEqual(list[0].roomNumber, '204');
  assertEqual(list[0].propertyName, 'Alpha Residency');
});

// 2. Moved-out tenant refunds remain visible with real tenant details.
test('buildRefundRecordsList resolves moved-out tenants by permanent tenantId', () => {
  const movedOut = makeMovedOutTenant({
    id: 't-moved-2',
    name: 'Meera Joshi',
    roomNumber: '302',
  });
  const dataset: HomeDataset = {
    properties: [PROP_A],
    rooms: [ROOM_A1],
    tenants: [],
    movedOutTenants: [movedOut],
    staff: [],
    financialRecords: [
      makeRecord({
        id: 'ref-moved-1',
        tenantId: movedOut.id,
        type: 'deposit_refund',
        category: 'Security Deposit',
        amount: 5000,
        amountPaise: 500000,
      }),
    ],
  };

  const list = buildRefundRecordsList(dataset, 'all', undefined, undefined, '2026-03-10');
  assertEqual(list.length, 1);
  assertEqual(list[0].tenantId, movedOut.id);
  assertEqual(list[0].tenantName, 'Meera Joshi');
  assertEqual(list[0].roomNumber, '302');
});

// 3. No duplicates when combining active and moved-out tenants (active wins).
test('buildFinanceTenantMap deduplicates active and moved-out records cleanly', () => {
  const sharedId = 't-dup-check';
  const movedOut = makeMovedOutTenant({
    id: sharedId,
    name: 'Old Snapshot',
    roomNumber: '101',
  });
  const active = makeTenant({
    id: sharedId,
    name: 'Active Tenant',
    roomNumber: '105',
  });
  const dataset: HomeDataset = {
    properties: [PROP_A],
    rooms: [ROOM_A1],
    tenants: [active],
    movedOutTenants: [movedOut],
    staff: [],
    financialRecords: [
      makeRecord({
        id: 'col-shared-1',
        tenantId: sharedId,
        amount: 7000,
        amountPaise: 700000,
      }),
    ],
  };

  const map = buildFinanceTenantMap(dataset);
  assertEqual(map.size, 1);
  assertEqual(map.get(sharedId)?.name, 'Active Tenant');

  const collections = buildCollectionRecordsList(dataset, 'all', undefined, undefined, '2026-03-10');
  assertEqual(collections.length, 1);
  assertEqual(collections[0].tenantName, 'Active Tenant');
  assertEqual(collections[0].roomNumber, '105');
});

// 4. Editing a Security Deposit collection after checkout cannot drop below adjusted + refunded.
test('validateSecurityDepositCollectionEdit blocks invalid reduction after checkout', () => {
  const movedOut = makeMovedOutTenant({ id: 't-dep-1' });
  const depositCol = makeRecord({
    id: 'dep-col-1',
    tenantId: movedOut.id,
    type: 'collection',
    category: 'Security Deposit',
    amount: 10000,
    amountPaise: 1000000,
  });
  const adj = makeRecord({
    id: 'dep-adj-1',
    tenantId: movedOut.id,
    type: 'deposit_adjustment',
    category: 'Rent',
    amount: 4000,
    amountPaise: 400000,
  });
  const refund = makeRecord({
    id: 'dep-ref-1',
    tenantId: movedOut.id,
    type: 'deposit_refund',
    category: 'Security Deposit',
    amount: 3000,
    amountPaise: 300000,
  });
  const records = [depositCol, adj, refund];

  const lookup = findTenantAcrossActiveAndMovedOut(movedOut.id, [], [movedOut]);
  assertEqual(lookup?.source, 'moved_out');

  const blocked = validateSecurityDepositCollectionEdit({
    existing: depositCol,
    nextAmountPaise: 699999,
    tenant: lookup?.tenant ?? null,
    financialRecords: records,
  });
  assertEqual(blocked.ok, false);

  const allowedExact = validateSecurityDepositCollectionEdit({
    existing: depositCol,
    nextAmountPaise: 700000,
    tenant: lookup?.tenant ?? null,
    financialRecords: records,
  });
  assertEqual(allowedExact.ok, true);
});

// 5. Deleting a Security Deposit collection after checkout is blocked if used/refunded.
test('validateSecurityDepositCollectionDelete blocks deletion after checkout when adjusted or refunded', () => {
  const movedOut = makeMovedOutTenant({ id: 't-dep-2' });
  const depositCol = makeRecord({
    id: 'dep-col-2',
    tenantId: movedOut.id,
    type: 'collection',
    category: 'Security Deposit',
    amount: 10000,
    amountPaise: 1000000,
  });
  const refund = makeRecord({
    id: 'dep-ref-2',
    tenantId: movedOut.id,
    type: 'deposit_refund',
    category: 'Security Deposit',
    amount: 100,
    amountPaise: 10000,
  });

  const result = validateSecurityDepositCollectionDelete({
    existing: depositCol,
    tenant: movedOut,
    financialRecords: [depositCol, refund],
  });
  assertEqual(result.ok, false);
});

// 6. Deposit balance guard still works even if tenant record is absent (legacy orphaned record).
test('deposit guard still protects orphaned deposit records with no tenant object', () => {
  const depositCol = makeRecord({
    id: 'dep-orphan-1',
    tenantId: 'legacy-missing-tenant',
    type: 'collection',
    category: 'Security Deposit',
    amount: 5000,
    amountPaise: 500000,
  });
  const adj = makeRecord({
    id: 'dep-orphan-adj',
    tenantId: 'legacy-missing-tenant',
    type: 'deposit_adjustment',
    category: 'Rent',
    amount: 2000,
    amountPaise: 200000,
  });

  const editBlocked = validateSecurityDepositCollectionEdit({
    existing: depositCol,
    nextAmountPaise: 199999,
    tenant: null,
    financialRecords: [depositCol, adj],
  });
  assertEqual(editBlocked.ok, false);

  const deleteBlocked = planCollectionDeletion({
    collection: depositCol,
    financialRecords: [depositCol, adj],
    activeTenants: [],
    movedOutTenants: [],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
  });
  assertEqual(deleteBlocked.ok, false);
});

// 7. Tenant deletion with financial history archives tenant and preserves ALL records.
test('planTenantDeletion archives tenant with financial history and preserves records and history', () => {
  const tenant = makeTenant({ id: 't-del-hist', avatarUri: 'file://avatar.jpg' });
  const due = makeRecord({
    id: 'due-1',
    tenantId: tenant.id,
    type: 'due',
    amount: 8500,
    amountPaise: 850000,
    paymentStatus: 'due',
  });
  const col = makeRecord({
    id: 'col-1',
    tenantId: tenant.id,
    type: 'collection',
    amount: 5000,
    amountPaise: 500000,
    relatedDueId: 'due-1',
  });
  const history: TenancyHistoryEntry[] = [
    {
      id: 'hist-1',
      tenantId: tenant.id,
      ownerId: 'owner-1',
      propertyId: 'prop-a',
      roomId: 'room-a1',
      roomNumber: '101',
      bedLabel: 'Bed A',
      eventType: 'move_in',
      startDate: '2026-01-01',
      endDate: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const plan = planTenantDeletion({
    tenant,
    activeTenants: [tenant],
    movedOutTenants: [],
    financialRecords: [due, col],
    tenancyHistory: history,
    checkoutDate: '2026-03-20',
  });

  assertEqual(plan.archived, true);
  assertEqual(plan.keepAvatar, true);
  assertEqual(plan.nextTenants.length, 0);
  assertEqual(plan.nextMovedOutTenants.length, 1);
  assertEqual(plan.nextMovedOutTenants[0].id, tenant.id);
  assertEqual(plan.nextMovedOutTenants[0].ownerId, 'owner-1');
  assertEqual(plan.nextMovedOutTenants[0].status, 'moved_out');
  assertEqual(plan.nextFinancialRecords.length, 2);
  assertEqual(plan.nextTenancyHistory[0].endDate, '2026-03-20');
});

// 8. Tenant deletion without financial history removes cleanly without archiving.
test('planTenantDeletion removes tenant without financial history cleanly', () => {
  const tenant = makeTenant({ id: 't-del-empty', avatarUri: 'file://temp.jpg' });
  const plan = planTenantDeletion({
    tenant,
    activeTenants: [tenant],
    movedOutTenants: [],
    financialRecords: [],
    tenancyHistory: [],
  });

  assertEqual(plan.archived, false);
  assertEqual(plan.keepAvatar, false);
  assertEqual(plan.nextTenants.length, 0);
  assertEqual(plan.nextMovedOutTenants.length, 0);
});

// 9. Deleting a collection for a nonexistent/deleted tenant NEVER recreates a due.
test('planCollectionDeletion never recreates a due for a nonexistent tenant', () => {
  const orphanedCollection = makeRecord({
    id: 'col-orphan',
    tenantId: 'deleted-tenant-id',
    type: 'collection',
    relatedDueId: 'due-missing-1',
    relatedDueCategory: 'Rent',
    amount: 8500,
    amountPaise: 850000,
    dueFrom: '2026-02-01',
    dueTo: '2026-02-28',
  });

  const plan = planCollectionDeletion({
    collection: orphanedCollection,
    financialRecords: [orphanedCollection],
    activeTenants: [],
    movedOutTenants: [],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    todayISO: '2026-03-10',
  });

  assertEqual(plan.ok, true);
  if (plan.ok) {
    assertEqual(plan.recreatedDue, false);
    assertEqual(plan.restoredExistingDue, false);
    assertEqual(plan.nextFinancialRecords.length, 0);
  }
});

// 10. Deleting a collection for an archived/moved-out tenant restores linked due safely & keeps ownerId.
test('planCollectionDeletion restores linked due for moved-out tenant with original propertyId and ownerId', () => {
  const movedOut = makeMovedOutTenant({ id: 't-arch-1', ownerId: 'owner-1' });
  const linkedDue = makeRecord({
    id: 'due-arch-1',
    tenantId: movedOut.id,
    propertyId: 'prop-a',
    type: 'due',
    amount: 3500,
    amountPaise: 350000,
    originalAmount: 8500,
    originalAmountPaise: 850000,
    paymentStatus: 'partial',
  });
  const col = makeRecord({
    id: 'col-arch-1',
    tenantId: movedOut.id,
    propertyId: 'prop-a',
    type: 'collection',
    relatedDueId: linkedDue.id,
    amount: 5000,
    amountPaise: 500000,
  });

  const plan = planCollectionDeletion({
    collection: col,
    financialRecords: [linkedDue, col],
    activeTenants: [],
    movedOutTenants: [movedOut],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
  });

  assertEqual(plan.ok, true);
  if (plan.ok) {
    assertEqual(plan.restoredExistingDue, true);
    assertEqual(plan.nextFinancialRecords.length, 1);
    assertEqual(plan.nextFinancialRecords[0].amountPaise, 850000);
    assertEqual(plan.nextFinancialRecords[0].paymentStatus, 'due');
    assertEqual(plan.nextFinancialRecords[0].propertyId, 'prop-a');
    assertEqual(plan.nextFinancialRecords[0].ownerId, 'owner-1');
  }
});

// 11. Property transfer preserves original propertyId attribution in Finance helpers.
test('property transfer keeps historical dues attributed to original propertyId', () => {
  const transferredTenant = makeTenant({
    id: 't-transfer-1',
    propertyId: 'prop-b',
    previousPropertyIds: ['prop-a'],
  });
  const oldPropDue = makeRecord({
    id: 'due-prop-a',
    tenantId: transferredTenant.id,
    propertyId: 'prop-a',
    type: 'due',
    period: 'this_month',
    amount: 4000,
    amountPaise: 400000,
    paymentStatus: 'due',
    dueTo: '2026-03-05',
  });
  const depositColPropA = makeRecord({
    id: 'dep-prop-a',
    tenantId: transferredTenant.id,
    propertyId: 'prop-a',
    type: 'collection',
    category: 'Security Deposit',
    amount: 10000,
    amountPaise: 1000000,
  });
  const dataset: HomeDataset = {
    properties: [PROP_A, PROP_B],
    rooms: [ROOM_A1],
    tenants: [transferredTenant],
    staff: [],
    financialRecords: [oldPropDue, depositColPropA],
  };

  const pendingA = buildPendingDueTenants(dataset, 'prop-a', '2026-03-10');
  assertEqual(pendingA.length, 1);
  assertEqual(pendingA[0].propertyId, 'prop-a');
  assertEqual(pendingA[0].propertyName, 'Alpha Residency');

  const quickA = computeQuickViewSummary(dataset, 'prop-a');
  assertEqual(quickA.unpaidTenants.length, 1);
  assertEqual(quickA.unpaidTenants[0].propertyId, 'prop-a');
  assertEqual(quickA.unpaidTenants[0].propertyName, 'Alpha Residency');

  // Deposit book keeps prior-property deposit intact via previousPropertyIds.
  const depositBook = computeTenantDepositBook(transferredTenant, [oldPropDue, depositColPropA]);
  assertEqual(depositBook.receivedPaise, 1000000);
});

// 12. Owner isolation & paise precision checks.
test('owner access guard rejects cross-owner financial mutations and preserves paise precision', () => {
  const ownerBRecord = makeRecord({ ownerId: 'owner-2' });

  const blocked = checkFinancialRecordOwnerAccess({
    record: ownerBRecord,
    currentOwnerId: 'owner-1',
    isDemoMode: false,
  });
  assertEqual(blocked.ok, false);

  const missingAuth = checkFinancialRecordOwnerAccess({
    record: ownerBRecord,
    currentOwnerId: undefined,
    isDemoMode: false,
  });
  assertEqual(missingAuth.ok, false);

  const sameOwner = checkFinancialRecordOwnerAccess({
    record: ownerBRecord,
    currentOwnerId: 'owner-2',
    isDemoMode: false,
  });
  assertEqual(sameOwner.ok, true);

  // Legacy record without ownerId inside isolated owner workspace remains editable.
  const legacyRecord = makeRecord({ ownerId: undefined });
  assertEqual(
    checkFinancialRecordOwnerAccess({
      record: legacyRecord,
      currentOwnerId: 'owner-1',
      isDemoMode: false,
    }).ok,
    true
  );

  // Paise precision check for fractional rupee amounts.
  const trickyAmounts = [19.99, 100.1, 100.2, 8500.55, 1234.56];
  for (const amt of trickyAmounts) {
    const p = rupeesToPaiseExact(amt);
    assertOk(Number.isSafeInteger(p), `paise should be safe integer for ${amt}`);
    assertEqual(paiseToRupeesExact(p), amt, `round-trip mismatch for ${amt}`);
  }
  assertEqual(rupeesToPaiseExact(0.1) + rupeesToPaiseExact(0.2), 30);

  // Collection deletion also rejects cross-owner records before mutating anything.
  const crossOwnerDelete = planCollectionDeletion({
    collection: ownerBRecord,
    financialRecords: [ownerBRecord],
    activeTenants: [],
    movedOutTenants: [],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
  });
  assertEqual(crossOwnerDelete.ok, false);
});

console.log(`financial-integrity.test.ts: ${passed}/${passed} passed`);
