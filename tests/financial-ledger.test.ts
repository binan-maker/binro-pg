import {
  backfillAndReconcileWorkspaceDues,
  buildMissingInitialRentDueForTenant,
  buildMissingSecurityDepositDueForTenant,
  createInitialObligationsForNewTenant,
  generateRecurringRentDuesForTenant,
  getNextBillingDueDate,
  getRentDueId,
  getSecurityDepositDueId,
} from '../src/lib/financial-ledger';
import type {
  HomeDataset,
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockTenant,
} from '../src/types/home';
import type { MovedOutTenantRecord } from '../src/types/tenants';
import {
  buildPendingDueTenants,
  computeFinanceMetrics,
  computeQuickSummary,
  computeQuickViewSummary,
} from '../src/utils/finance';
import { computeRoomDetailsSnapshot } from '../src/utils/rooms';
import {
  computeTenantDepositBook,
  computeTenantRentbookData,
  getRecordAmountPaise,
  paiseToRupees,
} from '../src/utils/tenant-details';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message} (expected ${String(expected)}, received ${String(actual)})`);
  }
}

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

/**
 * Mirrors `recordPaymentForDue` integer-paise settlement rules so tests verify
 * full end-to-end state across Rentbook, Deposit Book, Finance, Room Details, and Home.
 */
function applyPayment(
  records: readonly MockFinancialRecord[],
  dueId: string,
  paymentRupees: number,
  paymentDate: string
): MockFinancialRecord[] {
  const existing = records.find((r) => r.id === dueId && r.type === 'due');
  if (!existing) throw new Error(`Due not found: ${dueId}`);
  const outstandingPaise = getRecordAmountPaise(existing);
  const paymentPaise = Math.round(paymentRupees * 100);
  if (paymentPaise <= 0 || paymentPaise > outstandingPaise) {
    throw new Error(`Invalid payment ${paymentPaise} against ${outstandingPaise}`);
  }
  const remainingPaise = outstandingPaise - paymentPaise;
  const originalPaise = existing.originalAmountPaise ?? outstandingPaise;
  const updatedDue: MockFinancialRecord = {
    ...existing,
    amount: paiseToRupees(remainingPaise),
    amountPaise: remainingPaise,
    originalAmount: paiseToRupees(originalPaise),
    originalAmountPaise: originalPaise,
    paymentStatus: remainingPaise === 0 ? 'paid' : 'partial',
  };
  const collection: MockFinancialRecord = {
    id: `col-${dueId}-${paymentPaise}`,
    propertyId: existing.propertyId,
    tenantId: existing.tenantId,
    type: 'collection',
    period: 'this_month',
    amount: paiseToRupees(paymentPaise),
    amountPaise: paymentPaise,
    category: existing.category,
    dueFrom: existing.dueFrom,
    dueTo: existing.dueTo,
    recordedAt: paymentDate,
    paymentMode: 'UPI',
    relatedDueId: existing.id,
    relatedDueCategory: existing.category,
    remainingDueAfter: paiseToRupees(remainingPaise),
    remainingDueAfterPaise: remainingPaise,
    description: `${existing.category} payment received`,
  };
  return [collection, ...records.map((r) => (r.id === dueId ? updatedDue : r))];
}

const property: MockProperty = {
  id: 'prop-1',
  name: 'Sunrise PG',
  city: 'Bengaluru',
  address: 'MG Road',
};

const room: MockRoom = {
  id: 'room-101',
  propertyId: 'prop-1',
  roomNumber: '101',
  floor: '1st Floor',
  totalBeds: 2,
  occupiedBeds: 1,
  rentPerBed: 8000,
};

const newTenant: MockTenant = {
  id: 'ten-new',
  propertyId: 'prop-1',
  roomId: 'room-101',
  name: 'Aarav Patel',
  roomNumber: '101',
  bedLabel: 'Bed A',
  joiningDate: '2026-12-30',
  rentalType: 'Monthly',
  rentAmount: 8000,
  rentAmountPaise: 800000,
  securityDeposit: 8000,
  securityDepositPaise: 800000,
  rentBillingCycleType: 'day_of_month',
  rentBillingCycleDay: 1,
};

function makeDataset(
  tenants: readonly MockTenant[],
  records: readonly MockFinancialRecord[]
): HomeDataset {
  return {
    properties: [property],
    rooms: [room],
    tenants,
    staff: [],
    financialRecords: records,
  };
}

test('Scenario A: new tenant with no payment creates separate Rent and Deposit dues with ₹0 collected', () => {
  const obligations = createInitialObligationsForNewTenant(newTenant);
  assertEqual(obligations.length, 2, 'two separate obligations');

  const rentDue = obligations.find((r) => r.category === 'Rent');
  const depositDue = obligations.find((r) => r.category === 'Security Deposit');
  assert(rentDue && depositDue, 'both Rent and Security Deposit dues exist');
  assertEqual(rentDue?.type, 'due', 'rent is a due');
  assertEqual(rentDue?.paymentStatus, 'due', 'rent status is due');
  assertEqual(rentDue?.amountPaise, 800000, 'rent exact paise');
  assertEqual(rentDue?.originalAmountPaise, 800000, 'rent original paise');
  assertEqual(rentDue?.dueFrom, '2026-12-30', 'first rent due date equals joining date');
  assertEqual(rentDue?.dueTo, '2026-12-30', 'first rent dueTo equals joining date');

  assertEqual(depositDue?.type, 'due', 'deposit is a due');
  assertEqual(depositDue?.paymentStatus, 'due', 'deposit status is due');
  assertEqual(depositDue?.amountPaise, 800000, 'deposit exact paise');
  assertEqual(depositDue?.originalAmountPaise, 800000, 'deposit original paise');
  assert(!obligations.some((r) => r.type === 'collection'), 'no collection created');

  const rentbook = computeTenantRentbookData(newTenant, obligations);
  const depositBook = computeTenantDepositBook(newTenant, obligations);
  const finance = computeFinanceMetrics(obligations, 'prop-1');
  const dataset = makeDataset([newTenant], obligations);
  const pendingList = buildPendingDueTenants(dataset, 'prop-1');
  const quickSummary = computeQuickSummary(dataset, 'prop-1');
  const quickView = computeQuickViewSummary(dataset, 'prop-1');
  const roomSnap = computeRoomDetailsSnapshot({
    room,
    allRooms: [room],
    tenants: [newTenant],
    movedOutTenants: [],
    activeTenantStatuses: [],
    financialRecords: obligations,
  });

  assertEqual(rentbook.duesPendingTotal, 16000, 'rentbook pending total');
  assertEqual(rentbook.collectionsTotal, 0, 'rentbook collections total');
  assertEqual(depositBook.stillDue, 8000, 'deposit book still due');
  assertEqual(depositBook.received, 0, 'deposit book received');
  assertEqual(depositBook.status, 'not_received', 'deposit book status');
  assertEqual(finance.totalDue, 16000, 'finance totalDue');
  assertEqual(finance.totalCollection, 0, 'finance totalCollection');
  assertEqual(pendingList.length, 1, 'one pending tenant');
  assertEqual(pendingList[0].totalAmount, 16000, 'pending list amount');
  assertEqual(quickSummary.duesCount, 2, 'quick summary dues count');
  assertEqual(quickSummary.duesAmount, 16000, 'quick summary dues amount');
  assertEqual(quickView.unpaidCount, 1, 'quick view unpaid count');
  assertEqual(quickView.paidCount, 0, 'quick view paid count');
  assertEqual(roomSnap.rentDueTenantsCount, 1, 'room snapshot due tenant count');
  assertEqual(roomSnap.assignedTenants[0].pendingDueAmount, 16000, 'room tenant due amount');
});

test('Scenario B: deposit paid fully leaves rent pending and shows deposit fully received', () => {
  const initial = createInitialObligationsForNewTenant(newTenant);
  const depositDueId = getSecurityDepositDueId(newTenant.id);
  const after = applyPayment(initial, depositDueId, 8000, '2026-12-30');

  const rentbook = computeTenantRentbookData(newTenant, after);
  const depositBook = computeTenantDepositBook(newTenant, after);
  const finance = computeFinanceMetrics(after, 'prop-1');
  const quickView = computeQuickViewSummary(makeDataset([newTenant], after), 'prop-1');

  assertEqual(rentbook.duesPendingTotal, 8000, 'only rent remains pending');
  assertEqual(rentbook.collectionsTotal, 8000, 'collected equals deposit payment');
  assertEqual(depositBook.received, 8000, 'deposit received 8000');
  assertEqual(depositBook.stillDue, 0, 'deposit pending 0');
  assertEqual(depositBook.status, 'fully_paid', 'deposit fully received');
  assertEqual(finance.totalDue, 8000, 'finance totalDue');
  assertEqual(finance.totalCollection, 8000, 'finance totalCollection');
  assertEqual(quickView.unpaidCount, 1, 'still unpaid because rent is pending');
  assertEqual(quickView.paidCount, 0, 'not counted paid while rent pending');
});

test('Scenario C: deposit paid partially tracks ₹4,000 received and ₹4,000 remaining', () => {
  const initial = createInitialObligationsForNewTenant(newTenant);
  const depositDueId = getSecurityDepositDueId(newTenant.id);
  const after = applyPayment(initial, depositDueId, 4000, '2026-12-30');

  const updatedDepositDue = after.find((r) => r.id === depositDueId);
  assertEqual(updatedDepositDue?.paymentStatus, 'partial', 'due marked partial');
  assertEqual(updatedDepositDue?.amountPaise, 400000, 'remaining deposit due paise');
  assertEqual(updatedDepositDue?.originalAmountPaise, 800000, 'original deposit preserved');

  const depositBook = computeTenantDepositBook(newTenant, after);
  const rentbook = computeTenantRentbookData(newTenant, after);
  assertEqual(depositBook.received, 4000, 'deposit received');
  assertEqual(depositBook.stillDue, 4000, 'deposit remaining');
  assertEqual(depositBook.status, 'partially_paid', 'deposit status partially paid');
  assertEqual(rentbook.duesPendingTotal, 12000, 'rent 8000 + remaining deposit 4000');
  assertEqual(rentbook.collectionsTotal, 4000, 'collections 4000');
});

test('Scenario D: paying both rent and deposit clears all dues with ₹16,000 collected', () => {
  const initial = createInitialObligationsForNewTenant(newTenant);
  const afterDeposit = applyPayment(initial, getSecurityDepositDueId(newTenant.id), 8000, '2026-12-30');
  const afterBoth = applyPayment(
    afterDeposit,
    getRentDueId(newTenant.id, '2026-12-30'),
    8000,
    '2026-12-30'
  );

  const rentbook = computeTenantRentbookData(newTenant, afterBoth);
  const depositBook = computeTenantDepositBook(newTenant, afterBoth);
  const finance = computeFinanceMetrics(afterBoth, 'prop-1');
  const dataset = makeDataset([newTenant], afterBoth);
  const pendingList = buildPendingDueTenants(dataset, 'prop-1');
  const quickView = computeQuickViewSummary(dataset, 'prop-1');

  assertEqual(rentbook.duesPendingTotal, 0, 'no pending dues');
  assertEqual(rentbook.dueRecords.length, 0, 'zero unpaid due rows');
  assertEqual(rentbook.collectionsTotal, 16000, 'total collected 16000');
  assertEqual(depositBook.stillDue, 0, 'deposit still due 0');
  assertEqual(depositBook.status, 'fully_paid', 'deposit fully paid');
  assertEqual(finance.totalDue, 0, 'finance totalDue 0');
  assertEqual(finance.totalCollection, 16000, 'finance totalCollection 16000');
  assertEqual(pendingList.length, 0, 'no pending tenants');
  assertEqual(quickView.unpaidCount, 0, 'quick view unpaid 0');
  assertEqual(quickView.paidCount, 1, 'quick view paid 1');
});

test('zero security deposit never creates a deposit due record', () => {
  const zeroDepositTenant: MockTenant = {
    ...newTenant,
    id: 'ten-zero-dep',
    securityDeposit: 0,
    securityDepositPaise: 0,
  };
  const obligations = createInitialObligationsForNewTenant(zeroDepositTenant);
  assertEqual(obligations.length, 1, 'only rent due created');
  assertEqual(obligations[0].category, 'Rent', 'created obligation is Rent');
  assert(
    !obligations.some((r) => r.category === 'Security Deposit'),
    'no deposit due when deposit is 0'
  );
});

test('Scenario E: existing tenant backfill is idempotent and preserves partial/full payments', () => {
  const legacyNoRecordsTenant: MockTenant = {
    ...newTenant,
    id: 'ten-legacy-empty',
    joiningDate: '2026-12-30',
  };
  const legacyPartialDepositTenant: MockTenant = {
    ...newTenant,
    id: 'ten-legacy-partial-dep',
    joiningDate: '2026-12-20',
  };
  const legacyFullDepositTenant: MockTenant = {
    ...newTenant,
    id: 'ten-legacy-full-dep',
    joiningDate: '2026-12-20',
  };
  const movedOutTenant: MockTenant = {
    ...newTenant,
    id: 'ten-moved-out',
  };
  const movedOutRecord: MovedOutTenantRecord = {
    id: 'ten-moved-out',
    propertyId: 'prop-1',
    name: 'Moved Out',
    roomNumber: '101',
    bedLabel: 'Bed B',
    movedOutDate: '2026-12-01',
  };

  const existingRecords: MockFinancialRecord[] = [
    {
      id: 'old-dep-col-partial',
      propertyId: 'prop-1',
      tenantId: 'ten-legacy-partial-dep',
      type: 'collection',
      period: 'this_month',
      amount: 4000,
      amountPaise: 400000,
      category: 'Security Deposit',
      recordedAt: '2026-12-20',
      description: 'Existing partial deposit receipt',
    },
    {
      id: 'old-dep-col-full',
      propertyId: 'prop-1',
      tenantId: 'ten-legacy-full-dep',
      type: 'collection',
      period: 'this_month',
      amount: 8000,
      amountPaise: 800000,
      category: 'Security Deposit',
      recordedAt: '2026-12-20',
      description: 'Existing full deposit receipt',
    },
  ];

  const firstRun = backfillAndReconcileWorkspaceDues({
    tenants: [
      legacyNoRecordsTenant,
      legacyPartialDepositTenant,
      legacyFullDepositTenant,
      movedOutTenant,
    ],
    movedOutTenants: [movedOutRecord],
    financialRecords: existingRecords,
    todayISO: '2026-12-30',
    includeRecurringCurrentCycle: true,
  });

  // Historical payment records untouched
  assert(
    firstRun.financialRecords.some((r) => r.id === 'old-dep-col-partial' && r.amountPaise === 400000),
    'partial deposit receipt preserved'
  );
  assert(
    firstRun.financialRecords.some((r) => r.id === 'old-dep-col-full' && r.amountPaise === 800000),
    'full deposit receipt preserved'
  );

  // Legacy empty tenant gets both Rent + Deposit dues
  assertEqual(
    firstRun.addedRecords.filter((r) => r.tenantId === 'ten-legacy-empty').length,
    2,
    'legacy empty tenant gets Rent and Deposit dues'
  );

  // Partial deposit tenant gets ONLY remaining ₹4,000 deposit due + initial rent due
  const partialDepositBackfill = firstRun.financialRecords.find(
    (r) => r.id === getSecurityDepositDueId('ten-legacy-partial-dep')
  );
  assertEqual(partialDepositBackfill?.amountPaise, 400000, 'backfilled remaining deposit is ₹4,000');
  assertEqual(partialDepositBackfill?.originalAmountPaise, 800000, 'original deposit preserved at ₹8,000');
  assertEqual(partialDepositBackfill?.paymentStatus, 'partial', 'backfilled deposit status is partial');

  // Fully paid deposit tenant gets NO deposit due
  assert(
    !firstRun.financialRecords.some(
      (r) => r.tenantId === 'ten-legacy-full-dep' && r.type === 'due' && r.category === 'Security Deposit'
    ),
    'no deposit due created when deposit already fully received'
  );

  // Moved-out tenant gets NO dues
  assert(
    !firstRun.addedRecords.some((r) => r.tenantId === 'ten-moved-out'),
    'moved out tenant skipped'
  );

  // Running backfill a second time creates zero duplicates
  const secondRun = backfillAndReconcileWorkspaceDues({
    tenants: [
      legacyNoRecordsTenant,
      legacyPartialDepositTenant,
      legacyFullDepositTenant,
      movedOutTenant,
    ],
    movedOutTenants: [movedOutRecord],
    financialRecords: firstRun.financialRecords,
    todayISO: '2026-12-30',
    includeRecurringCurrentCycle: true,
  });
  assertEqual(secondRun.changed, false, 'second backfill run is no-op');
  assertEqual(secondRun.addedRecords.length, 0, 'zero duplicate records');
});

test('recurring rent generation respects billing cycle, avoids future periods, and prevents duplicates', () => {
  const initial = createInitialObligationsForNewTenant(newTenant);

  assertEqual(
    getNextBillingDueDate('2026-12-30', 'day_of_month', 1),
    '2027-01-01',
    'next cycle after Dec 30 for 1st-of-month is Jan 1 2027'
  );

  // Same day (2026-12-30): must NOT create 2027-01-01 prematurely
  const dec30Recurring = generateRecurringRentDuesForTenant({
    tenant: newTenant,
    existingRecords: initial,
    todayISO: '2026-12-30',
  });
  assertEqual(dec30Recurring.length, 0, 'no future rent due before Jan 1');

  // On 2027-01-01: generates Jan 2027 rent due, NOT Feb 2027
  const jan1Recurring = generateRecurringRentDuesForTenant({
    tenant: newTenant,
    existingRecords: initial,
    todayISO: '2027-01-01',
  });
  assertEqual(jan1Recurring.length, 1, 'generates single Jan 2027 rent due');
  assertEqual(jan1Recurring[0].dueFrom, '2027-01-01', 'Jan 1 due date');
  assertEqual(jan1Recurring[0].amountPaise, 800000, 'exact paise');
  assertEqual(jan1Recurring[0].paymentStatus, 'due', 'starts unpaid');

  // Re-running on 2027-01-15: creates zero duplicates for Jan 2027
  const jan15Recurring = generateRecurringRentDuesForTenant({
    tenant: newTenant,
    existingRecords: [...jan1Recurring, ...initial],
    todayISO: '2027-01-15',
  });
  assertEqual(jan15Recurring.length, 0, 'no duplicate Jan 2027 due');

  // Direct helper checks preserve existing manual rent & deposit obligations
  const manualDepositDue: MockFinancialRecord = {
    id: 'manual-dep-1',
    propertyId: 'prop-1',
    tenantId: newTenant.id,
    type: 'due',
    period: 'this_month',
    amount: 5000,
    amountPaise: 500000,
    category: 'Security Deposit',
    description: 'Manual partial deposit due',
  };
  assertEqual(
    buildMissingSecurityDepositDueForTenant({
      tenant: newTenant,
      existingRecords: [manualDepositDue],
    }),
    null,
    'does not duplicate existing manual deposit due'
  );
  assertEqual(
    buildMissingInitialRentDueForTenant({
      tenant: newTenant,
      existingRecords: initial,
    }),
    null,
    'does not duplicate existing initial rent due'
  );
});

test('finance metrics and pending dues keep exact paise precision without rounding drift', () => {
  const records: MockFinancialRecord[] = [
    {
      id: 'd1',
      propertyId: 'prop-1',
      tenantId: 'ten-new',
      type: 'due',
      period: 'this_month',
      amount: 100.1,
      amountPaise: 10010,
      category: 'Electricity',
      description: 'Meter 1',
    },
    {
      id: 'd2',
      propertyId: 'prop-1',
      tenantId: 'ten-new',
      type: 'due',
      period: 'this_month',
      amount: 200.2,
      amountPaise: 20020,
      category: 'Water',
      description: 'Water',
    },
  ];
  const metrics = computeFinanceMetrics(records, 'prop-1');
  const pending = buildPendingDueTenants(makeDataset([newTenant], records), 'prop-1');
  const quick = computeQuickSummary(makeDataset([newTenant], records), 'prop-1');
  assertEqual(metrics.totalDue, 300.3, 'exact paise sum in finance metrics');
  assertEqual(pending[0].totalAmount, 300.3, 'exact paise sum in pending dues');
  assertEqual(quick.duesAmount, 300.3, 'exact paise sum in quick summary');
});

console.log(`\nALL ${passed} FINANCIAL LEDGER TESTS PASSED`);
