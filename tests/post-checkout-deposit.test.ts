import {
  planDepositAdjustmentForDues,
  planDepositRefund,
  planTenantDeletion,
} from '../src/lib/financial-integrity';
import type { MockFinancialRecord, MockTenant } from '../src/types/home';
import type { MovedOutTenantRecord, TenancyHistoryEntry } from '../src/types/tenants';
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

const formatReceiptNumber = (
  record: Pick<MockFinancialRecord, 'id' | 'type' | 'receiptNumber'>
) => record.receiptNumber ?? `RCP-${record.id.toUpperCase()}`;

const formatPeriodRange = (dueFrom?: string, dueTo?: string) =>
  dueFrom && dueTo ? `${dueFrom} to ${dueTo}` : dueFrom ?? dueTo ?? '';

function makeTenant(overrides: Partial<MockTenant> = {}): MockTenant {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    ownerId: 'owner-1',
    propertyId: 'prop-a',
    roomId: 'room-a1',
    name: 'Riya Kapoor',
    roomNumber: '201',
    bedLabel: 'Bed A',
    phone: '9876543211',
    rentAmount: 9000,
    rentAmountPaise: 900000,
    securityDeposit: 12000,
    securityDepositPaise: 1200000,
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
    tenantId: '22222222-2222-4222-8222-222222222222',
    type: 'collection',
    period: 'this_month',
    amount: 12000,
    amountPaise: 1200000,
    category: 'Security Deposit',
    recordedAt: '2026-01-01',
    createdAt: '2026-01-01T10:00:00.000Z',
    description: 'Security deposit received',
    ...overrides,
  };
}

// 1. Deposit adjustment after checkout preserves receipt, IDs, paise precision, and creates no rent dues.
test('deposit adjustment works for checked-out and archived tenants', () => {
  const activeTenant = makeTenant({ id: 't-arch-adj' });
  const depositReceipt = makeRecord({
    id: 'dep-col-1',
    tenantId: activeTenant.id,
    type: 'collection',
    category: 'Security Deposit',
    amount: 10000,
    amountPaise: 1000000,
  });
  const pendingDue = makeRecord({
    id: 'due-rent-1',
    tenantId: activeTenant.id,
    type: 'due',
    category: 'Rent',
    amount: 4500.55,
    amountPaise: 450055,
    originalAmount: 4500.55,
    originalAmountPaise: 450055,
    paymentStatus: 'due',
    dueFrom: '2026-03-01',
    dueTo: '2026-03-31',
  });
  const history: TenancyHistoryEntry[] = [
    {
      id: 'h-1',
      tenantId: activeTenant.id,
      ownerId: 'owner-1',
      propertyId: 'prop-a',
      roomId: 'room-a1',
      roomNumber: '201',
      bedLabel: 'Bed A',
      eventType: 'move_in',
      startDate: '2026-01-01',
      endDate: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  // Archive tenant via Stage 3 planTenantDeletion.
  const delPlan = planTenantDeletion({
    tenant: activeTenant,
    activeTenants: [activeTenant],
    movedOutTenants: [],
    financialRecords: [depositReceipt, pendingDue],
    tenancyHistory: history,
    checkoutDate: '2026-03-20',
  });
  assertEqual(delPlan.archived, true);
  assertEqual(delPlan.nextTenants.length, 0);

  const adjResult = planDepositAdjustmentForDues({
    tenantId: activeTenant.id,
    allocations: [{ dueId: pendingDue.id, amount: 3000.25 }],
    reason: 'Final utility & rent settlement',
    recordedBy: 'Owner',
    date: '2026-03-25',
    activeTenants: delPlan.nextTenants,
    movedOutTenants: delPlan.nextMovedOutTenants,
    financialRecords: delPlan.nextFinancialRecords,
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createAdjustmentId: () => 'dep-adj-1',
    formatReceiptNumber,
    formatPeriodRange,
  });

  assertEqual(adjResult.ok, true);
  if (adjResult.ok) {
    assertEqual(adjResult.createdRecords.length, 1);
    assertEqual(adjResult.createdRecords[0].tenantId, activeTenant.id);
    assertEqual(adjResult.createdRecords[0].propertyId, 'prop-a');
    assertEqual(adjResult.createdRecords[0].ownerId, 'owner-1');
    assertEqual(adjResult.createdRecords[0].amountPaise, 300025);
    assertEqual(adjResult.remainingHeldPaise, 699975);
    // Original deposit receipt untouched.
    const orig = adjResult.nextFinancialRecords.find((r) => r.id === 'dep-col-1');
    assertOk(Boolean(orig), 'original deposit receipt must remain');
    assertEqual(orig?.amountPaise, 1000000);
    // Pending due reduced accurately.
    const updatedDue = adjResult.nextFinancialRecords.find((r) => r.id === pendingDue.id);
    assertEqual(updatedDue?.amountPaise, 150030);
    assertEqual(updatedDue?.paymentStatus, 'partial');
    // No new rent due created.
    const dueCount = adjResult.nextFinancialRecords.filter((r) => r.type === 'due').length;
    assertEqual(dueCount, 1);
    // Tenant remains archived (not reactivated).
    assertEqual(delPlan.nextTenants.length, 0);
    assertEqual(delPlan.nextMovedOutTenants[0].status, 'moved_out');
  }
});

// 2. Deposit refund after checkout calculates exact remaining refundable balance.
test('deposit refund works for checked-out tenant and preserves identity and history', () => {
  const movedOut = makeMovedOutTenant({ id: 't-ref-arch', previousPropertyIds: ['prop-old'] });
  const depositReceipt = makeRecord({
    id: 'dep-col-old',
    tenantId: movedOut.id,
    propertyId: 'prop-old',
    type: 'collection',
    category: 'Security Deposit',
    amount: 10000,
    amountPaise: 1000000,
  });
  const priorAdj = makeRecord({
    id: 'dep-adj-old',
    tenantId: movedOut.id,
    propertyId: 'prop-old',
    type: 'deposit_adjustment',
    category: 'Rent',
    amount: 2500.5,
    amountPaise: 250050,
  });

  const refundResult = planDepositRefund({
    tenantId: movedOut.id,
    amount: 7499.5,
    refundDate: '2026-03-28',
    paymentMode: 'UPI',
    note: 'Final settlement refund',
    recordedBy: 'Owner',
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [depositReceipt, priorAdj],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-1',
    formatReceiptNumber,
  });

  assertEqual(refundResult.ok, true);
  if (refundResult.ok) {
    assertEqual(refundResult.refundRecord.tenantId, movedOut.id);
    assertEqual(refundResult.refundRecord.propertyId, 'prop-a');
    assertEqual(refundResult.refundRecord.ownerId, 'owner-1');
    assertEqual(refundResult.refundRecord.amountPaise, 749950);
    assertEqual(refundResult.remainingHeldPaise, 0);
    assertEqual(refundResult.remainingHeld, 0);
    // Original receipt and prior adjustment preserved verbatim.
    assertEqual(refundResult.nextFinancialRecords.length, 3);
    // Zero new dues generated.
    assertEqual(refundResult.nextFinancialRecords.filter((r) => r.type === 'due').length, 0);
    // Reconciles cleanly with computeTenantDepositBook.
    const book = computeTenantDepositBook(movedOut, refundResult.nextFinancialRecords);
    assertEqual(book.receivedPaise, 1000000);
    assertEqual(book.adjustedPaise, 250050);
    assertEqual(book.refundedPaise, 749950);
    assertEqual(book.remainingHeldPaise, 0);
  }
});

// 3. Adjustment exceeding available deposit balance is rejected.
test('adjustment exceeding available deposit balance is rejected for archived tenant', () => {
  const movedOut = makeMovedOutTenant({ id: 't-over-adj' });
  const depositReceipt = makeRecord({
    id: 'dep-col-3',
    tenantId: movedOut.id,
    amount: 2000,
    amountPaise: 200000,
  });
  const due = makeRecord({
    id: 'due-3',
    tenantId: movedOut.id,
    type: 'due',
    category: 'Rent',
    amount: 5000,
    amountPaise: 500000,
    paymentStatus: 'due',
  });

  const result = planDepositAdjustmentForDues({
    tenantId: movedOut.id,
    allocations: [{ dueId: due.id, amount: 2000.01 }],
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [depositReceipt, due],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createAdjustmentId: () => 'dep-adj-over',
    formatReceiptNumber,
    formatPeriodRange,
  });
  assertEqual(result.ok, false);
});

// 4. Refund exceeding refundable balance is rejected.
test('refund exceeding remaining refundable balance is rejected', () => {
  const movedOut = makeMovedOutTenant({ id: 't-over-ref' });
  const depositReceipt = makeRecord({
    id: 'dep-col-4',
    tenantId: movedOut.id,
    amount: 5000,
    amountPaise: 500000,
  });
  const priorAdj = makeRecord({
    id: 'dep-adj-4',
    tenantId: movedOut.id,
    type: 'deposit_adjustment',
    category: 'Electricity',
    amount: 1200,
    amountPaise: 120000,
  });

  const result = planDepositRefund({
    tenantId: movedOut.id,
    amount: 3800.01,
    refundDate: '2026-03-28',
    paymentMode: 'Bank',
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [depositReceipt, priorAdj],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-over',
    formatReceiptNumber,
  });
  assertEqual(result.ok, false);
});

// 5. Duplicate refund prevention (full refund replay, over-refund replay, duplicate refund ID).
test('duplicate full refunds and duplicate refund IDs are rejected', () => {
  const movedOut = makeMovedOutTenant({ id: 't-dup-ref' });
  const depositReceipt = makeRecord({
    id: 'dep-col-5',
    tenantId: movedOut.id,
    amount: 4000,
    amountPaise: 400000,
  });

  const first = planDepositRefund({
    tenantId: movedOut.id,
    amount: 4000,
    refundDate: '2026-03-28',
    paymentMode: 'Cash',
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [depositReceipt],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-first',
    formatReceiptNumber,
  });
  assertEqual(first.ok, true);
  if (!first.ok) return;

  // Replay full refund after balance is zero -> blocked.
  const duplicateFull = planDepositRefund({
    tenantId: movedOut.id,
    amount: 4000,
    refundDate: '2026-03-28',
    paymentMode: 'Cash',
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: first.nextFinancialRecords,
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-second',
    formatReceiptNumber,
  });
  assertEqual(duplicateFull.ok, false);

  // Duplicate record ID on partial refund -> blocked.
  const duplicateId = planDepositRefund({
    tenantId: movedOut.id,
    amount: 1000,
    refundDate: '2026-03-28',
    paymentMode: 'Cash',
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [
      depositReceipt,
      makeRecord({
        id: 'dep-ref-collide',
        tenantId: movedOut.id,
        type: 'deposit_refund',
        amount: 500,
        amountPaise: 50000,
      }),
    ],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-collide',
    formatReceiptNumber,
  });
  assertEqual(duplicateId.ok, false);
});

// 6. Historical deposit balance across transferred properties calculates accurately.
test('adjustment targets prior-property due and keeps original propertyId attribution', () => {
  const movedOut = makeMovedOutTenant({
    id: 't-xfer-adj',
    propertyId: 'prop-b',
    previousPropertyIds: ['prop-a'],
  });
  const depositPropA = makeRecord({
    id: 'dep-xa',
    tenantId: movedOut.id,
    propertyId: 'prop-a',
    type: 'collection',
    category: 'Security Deposit',
    amount: 8000,
    amountPaise: 800000,
  });
  const duePropA = makeRecord({
    id: 'due-xa',
    tenantId: movedOut.id,
    propertyId: 'prop-a',
    type: 'due',
    category: 'Maintenance',
    amount: 1500,
    amountPaise: 150000,
    paymentStatus: 'due',
  });

  const adj = planDepositAdjustmentForDues({
    tenantId: movedOut.id,
    allocations: [{ dueId: duePropA.id, amount: 1500 }],
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [depositPropA, duePropA],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createAdjustmentId: () => 'dep-adj-xa',
    formatReceiptNumber,
    formatPeriodRange,
  });
  assertEqual(adj.ok, true);
  if (adj.ok) {
    assertEqual(adj.createdRecords[0].propertyId, 'prop-a');
    assertEqual(adj.remainingHeldPaise, 650000);
    const updatedDue = adj.nextFinancialRecords.find((r) => r.id === duePropA.id);
    assertEqual(updatedDue?.amountPaise, 0);
    assertEqual(updatedDue?.paymentStatus, 'paid');
  }
});

// 7. Cross-owner and unauthenticated mutations are rejected.
test('owner validation rejects cross-owner and missing-auth deposit mutations', () => {
  const movedOutOwner2 = makeMovedOutTenant({ id: 't-o2', ownerId: 'owner-2' });
  const depositO2 = makeRecord({
    id: 'dep-o2',
    ownerId: 'owner-2',
    tenantId: movedOutOwner2.id,
    amount: 5000,
    amountPaise: 500000,
  });
  const dueO2 = makeRecord({
    id: 'due-o2',
    ownerId: 'owner-2',
    tenantId: movedOutOwner2.id,
    type: 'due',
    category: 'Rent',
    amount: 2000,
    amountPaise: 200000,
    paymentStatus: 'due',
  });

  const crossOwnerAdj = planDepositAdjustmentForDues({
    tenantId: movedOutOwner2.id,
    allocations: [{ dueId: dueO2.id, amount: 1000 }],
    activeTenants: [],
    movedOutTenants: [movedOutOwner2],
    financialRecords: [depositO2, dueO2],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createAdjustmentId: () => 'dep-adj-bad',
    formatReceiptNumber,
    formatPeriodRange,
  });
  assertEqual(crossOwnerAdj.ok, false);

  const crossOwnerRefund = planDepositRefund({
    tenantId: movedOutOwner2.id,
    amount: 1000,
    refundDate: '2026-03-28',
    paymentMode: 'UPI',
    activeTenants: [],
    movedOutTenants: [movedOutOwner2],
    financialRecords: [depositO2],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-bad',
    formatReceiptNumber,
  });
  assertEqual(crossOwnerRefund.ok, false);

  const unauthRefund = planDepositRefund({
    tenantId: movedOutOwner2.id,
    amount: 1000,
    refundDate: '2026-03-28',
    paymentMode: 'UPI',
    activeTenants: [],
    movedOutTenants: [movedOutOwner2],
    financialRecords: [depositO2],
    currentOwnerId: undefined,
    isDemoMode: false,
    createRefundId: () => 'dep-ref-unauth',
    formatReceiptNumber,
  });
  assertEqual(unauthRefund.ok, false);
});

// 8. Active tenant deposit operations remain unchanged.
test('active tenant deposit adjustment and refund continue working cleanly', () => {
  const active = makeTenant({ id: 't-active-ok' });
  const deposit = makeRecord({
    id: 'dep-active',
    tenantId: active.id,
    amount: 6000,
    amountPaise: 600000,
  });
  const due = makeRecord({
    id: 'due-active',
    tenantId: active.id,
    type: 'due',
    category: 'Electricity',
    amount: 1000,
    amountPaise: 100000,
    paymentStatus: 'due',
  });

  const adj = planDepositAdjustmentForDues({
    tenantId: active.id,
    allocations: [{ dueId: due.id, amount: 1000 }],
    activeTenants: [active],
    movedOutTenants: [],
    financialRecords: [deposit, due],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createAdjustmentId: () => 'dep-adj-active',
    formatReceiptNumber,
    formatPeriodRange,
  });
  assertEqual(adj.ok, true);
  if (!adj.ok) return;

  const ref = planDepositRefund({
    tenantId: active.id,
    amount: 2000,
    refundDate: '2026-03-28',
    paymentMode: 'UPI',
    activeTenants: [active],
    movedOutTenants: [],
    financialRecords: adj.nextFinancialRecords,
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-active',
    formatReceiptNumber,
  });
  assertEqual(ref.ok, true);
  if (ref.ok) {
    assertEqual(ref.remainingHeldPaise, 300000);
    assertEqual(ref.nextFinancialRecords.length, 4);
  }
});

// 9. Duplicate due IDs in a single adjustment are rejected.
test('duplicate due IDs inside a single adjustment call are rejected', () => {
  const movedOut = makeMovedOutTenant({ id: 't-dup-due' });
  const deposit = makeRecord({
    id: 'dep-dd',
    tenantId: movedOut.id,
    amount: 5000,
    amountPaise: 500000,
  });
  const due = makeRecord({
    id: 'due-dd',
    tenantId: movedOut.id,
    type: 'due',
    category: 'Rent',
    amount: 2000,
    amountPaise: 200000,
    paymentStatus: 'due',
  });

  const res = planDepositAdjustmentForDues({
    tenantId: movedOut.id,
    allocations: [
      { dueId: due.id, amount: 500 },
      { dueId: due.id, amount: 500 },
    ],
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [deposit, due],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createAdjustmentId: () => 'dep-adj-dd',
    formatReceiptNumber,
    formatPeriodRange,
  });
  assertEqual(res.ok, false);
});

// 10. Multiple sequential partial refunds preserve all prior refund records and exact balance.
test('multiple legitimate partial refunds preserve existing refund history and balance', () => {
  const movedOut = makeMovedOutTenant({ id: 't-partial-refs' });
  const deposit = makeRecord({
    id: 'dep-pr',
    tenantId: movedOut.id,
    amount: 3000,
    amountPaise: 300000,
  });

  const r1 = planDepositRefund({
    tenantId: movedOut.id,
    amount: 1000.25,
    refundDate: '2026-03-25',
    paymentMode: 'UPI',
    note: 'Part 1',
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: [deposit],
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-p1',
    formatReceiptNumber,
  });
  assertEqual(r1.ok, true);
  if (!r1.ok) return;

  const r2 = planDepositRefund({
    tenantId: movedOut.id,
    amount: 1999.75,
    refundDate: '2026-03-26',
    paymentMode: 'Bank',
    note: 'Part 2 final',
    activeTenants: [],
    movedOutTenants: [movedOut],
    financialRecords: r1.nextFinancialRecords,
    currentOwnerId: 'owner-1',
    isDemoMode: false,
    createRefundId: () => 'dep-ref-p2',
    formatReceiptNumber,
  });
  assertEqual(r2.ok, true);
  if (!r2.ok) return;

  assertEqual(r2.remainingHeldPaise, 0);
  const refunds = r2.nextFinancialRecords.filter((r) => r.type === 'deposit_refund');
  assertEqual(refunds.length, 2);
  assertOk(
    Boolean(r2.nextFinancialRecords.find((r) => r.id === 'dep-pr')),
    'original deposit receipt must stay intact'
  );
  assertEqual(r2.nextFinancialRecords.filter((r) => r.type === 'due').length, 0);
});

console.log(`post-checkout-deposit.test.ts: ${passed}/${passed} passed`);
