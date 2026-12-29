import {
  MAX_CUSTOM_PROFESSION_LENGTH,
  MAX_DUE_DESCRIPTION_LENGTH,
  MAX_EXTRA_DUES_COUNT,
  allocateFirstAvailableBed,
  computeRoomOccupiedBeds,
  createCustomDuration,
  createEmptyTenantForm,
  formatBillingCycleLabel,
  formatTenantPhone,
  getAvailableRoomsForProperty,
  getBillingCyclePreview,
  getRoomAvailableBeds,
  hasExtraDueContent,
  resolveActiveTenantsForRoomId,
  resolveBillingDayForMonth,
  resolveTenantRoomId,
  syncRoomOccupancies,
  validateTenantForm,
  validateTenantStep1,
  validateTenantStep2,
  validateTenantStep3,
} from '../src/lib/tenant-form';
import type {
  AddTenantInput,
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockTenant,
} from '../src/types/home';
import type { MovedOutTenantRecord } from '../src/types/tenants';
import { filterByProperty } from '../src/utils/finance';
import { computeRoomDetailsSnapshot, getActiveTenantsForRoom } from '../src/utils/rooms';
import {
  computeTenantsSummary,
  filterTenantsBySearch,
  matchesTenantSearch,
} from '../src/utils/tenants';

type TestCase = { name: string; run: () => void };
const tests: TestCase[] = [];

function test(name: string, run: () => void) {
  tests.push({ name, run });
}

function assertEqual<T>(actual: T, expected: T, message?: string) {
  if (!Object.is(actual, expected)) {
    throw new Error(
      `${message ?? 'Assertion failed'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertDeepEqual(actual: unknown, expected: unknown, message?: string) {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(
      `${message ?? 'Deep equality failed'}: expected ${expectedJson}, got ${actualJson}`
    );
  }
}

function assertTrue(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

const PROPERTIES: readonly MockProperty[] = [
  { id: 'prop-1', name: 'Sunrise PG' },
  { id: 'prop-2', name: 'Lakeview Hostel' },
];

const ROOMS: readonly MockRoom[] = [
  { id: 'room-101', propertyId: 'prop-1', roomNumber: '101', floor: 'First Floor', totalBeds: 2, occupiedBeds: 0 },
  { id: 'room-102', propertyId: 'prop-1', roomNumber: '102', floor: 'First Floor', totalBeds: 1, occupiedBeds: 0 },
  { id: 'room-201', propertyId: 'prop-2', roomNumber: '201', floor: 'Second Floor', totalBeds: 3, occupiedBeds: 0 },
];

const TODAY = '2026-12-28';

function makeValidForm(overrides?: Partial<AddTenantInput>): AddTenantInput {
  return {
    ...createEmptyTenantForm({ joiningDate: TODAY }),
    fullName: 'Riya Sharma',
    gender: 'Female',
    profession: 'Working Professional',
    phoneCountryCode: '+91',
    phoneNumber: '9876543210',
    email: 'riya@example.com',
    permanentAddress: '12 MG Road',
    pincode: '560001',
    stateCode: '29',
    city: 'Bengaluru',
    isCustomCity: false,
    area: 'Indiranagar',
    propertyId: 'prop-1',
    roomId: 'room-101',
    joiningDate: TODAY,
    lockInPeriod: { value: 3, unit: 'months', label: '3 Months' },
    noticePeriod: { value: 1, unit: 'months', label: '1 Month' },
    agreementPeriod: { value: 11, unit: 'months', label: '11 Months' },
    rentalType: 'Monthly',
    rentAmount: '9500.50',
    securityDeposit: '0',
    rentBillingCycleType: 'day_of_month',
    rentBillingCycleDay: 5,
    extraDues: [],
    ...overrides,
  };
}

test('Step 1 validates required fields, custom profession, phone separation, email, and PIN', () => {
  const empty = validateTenantStep1(createEmptyTenantForm({ joiningDate: TODAY }));
  assertEqual(empty.valid, false);
  if (!empty.valid) {
    assertEqual(empty.firstInvalidField, 'fullName');
    assertTrue(Boolean(empty.errors.gender), 'Expected gender error');
    assertTrue(Boolean(empty.errors.profession), 'Expected profession error');
    assertTrue(Boolean(empty.errors.phoneNumber), 'Expected phone error');
  }

  const customProfMissing = validateTenantStep1(
    makeValidForm({ profession: 'Other', customProfession: '   ' })
  );
  assertEqual(customProfMissing.valid, false);
  if (!customProfMissing.valid) {
    assertEqual(customProfMissing.firstInvalidField, 'customProfession');
  }

  const customProfTooLong = validateTenantStep1(
    makeValidForm({
      profession: 'Other',
      customProfession: 'X'.repeat(MAX_CUSTOM_PROFESSION_LENGTH + 1),
    })
  );
  assertEqual(customProfTooLong.valid, false);

  const badPhone = validateTenantStep1(makeValidForm({ phoneNumber: '98765' }));
  assertEqual(badPhone.valid, false);
  if (!badPhone.valid) {
    assertEqual(badPhone.firstInvalidField, 'phoneNumber');
  }

  assertEqual(formatTenantPhone('+91', '9876543210'), '+91 9876543210');

  const badEmail = validateTenantStep1(makeValidForm({ email: 'not-an-email' }));
  assertEqual(badEmail.valid, false);

  const badPin = validateTenantStep1(makeValidForm({ pincode: '5600' }));
  assertEqual(badPin.valid, false);

  const validMinimal = validateTenantStep1(
    makeValidForm({
      email: '',
      permanentAddress: '',
      pincode: '',
      stateCode: '',
      city: '',
      area: '',
    })
  );
  assertEqual(validMinimal.valid, true);
});

test('Step 2 validates property/room compatibility, full room rejection, joining date, and durations', () => {
  const ctx = {
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [] as MockTenant[],
    today: TODAY,
  };

  assertEqual(validateTenantStep2(makeValidForm(), ctx).valid, true);

  // Room belonging to a different property must fail
  const wrongPropRoom = validateTenantStep2(
    makeValidForm({ propertyId: 'prop-1', roomId: 'room-201' }),
    ctx
  );
  assertEqual(wrongPropRoom.valid, false);
  if (!wrongPropRoom.valid) {
    assertEqual(wrongPropRoom.firstInvalidField, 'roomId');
  }

  // Future joining date must fail
  const futureDate = validateTenantStep2(makeValidForm({ joiningDate: '2026-12-29' }), ctx);
  assertEqual(futureDate.valid, false);
  if (!futureDate.valid) {
    assertEqual(futureDate.firstInvalidField, 'joiningDate');
  }

  // Invalid calendar date must fail
  const invalidDate = validateTenantStep2(makeValidForm({ joiningDate: '2026-02-30' }), ctx);
  assertEqual(invalidDate.valid, false);

  // Full room must be rejected
  const fullTenants: MockTenant[] = [
    { id: 't1', propertyId: 'prop-1', roomId: 'room-102', roomNumber: '102', bedLabel: 'Bed A', name: 'A' },
  ];
  const fullRoomResult = validateTenantStep2(
    makeValidForm({ propertyId: 'prop-1', roomId: 'room-102' }),
    { ...ctx, tenants: fullTenants }
  );
  assertEqual(fullRoomResult.valid, false);
  if (!fullRoomResult.valid) {
    assertEqual(fullRoomResult.firstInvalidField, 'roomId');
  }

  // Custom duration helper allows 0 for lock-in, disallows 0 for notice
  assertEqual(createCustomDuration('0', 'months', true).valid, true);
  assertEqual(createCustomDuration('0', 'days', false).valid, false);
  assertEqual(createCustomDuration('2.5', 'months', false).valid, false);
  const custom4Months = createCustomDuration('4', 'months', false);
  assertEqual(custom4Months.valid, true);
  if (custom4Months.valid) {
    assertEqual(custom4Months.duration.label, '4 Months');
    assertEqual(custom4Months.duration.isCustom, true);
  }
});

test('Step 3 validates exact paise money, deposit=0 allowed, billing cycle 1-31 & Month End preview', () => {
  const valid = validateTenantForm(makeValidForm(), {
    properties: PROPERTIES,
    rooms: ROOMS,
    tenants: [],
    today: TODAY,
  });
  assertEqual(valid.valid, true);
  if (valid.valid) {
    assertEqual(valid.value.rentAmount, 9500.5);
    assertEqual(valid.value.rentAmountPaise, 950050);
    assertEqual(valid.value.securityDeposit, 0);
    assertEqual(valid.value.securityDepositPaise, 0);
    assertEqual(valid.value.rentBillingCycleType, 'day_of_month');
    assertEqual(valid.value.rentBillingCycleDay, 5);
  }

  // Rent = 0 rejected
  const zeroRent = validateTenantStep3(makeValidForm({ rentAmount: '0' }));
  assertEqual(zeroRent.valid, false);
  if (!zeroRent.valid) assertEqual(zeroRent.firstInvalidField, 'rentAmount');

  // Month End cycle validation & short-month resolution
  const monthEndValid = validateTenantStep3(
    makeValidForm({ rentBillingCycleType: 'month_end', rentBillingCycleDay: null })
  );
  assertEqual(monthEndValid.valid, true);
  assertEqual(formatBillingCycleLabel('month_end', null), 'Month End');
  assertEqual(resolveBillingDayForMonth(2026, 1, 'month_end', null), 28); // Feb non-leap
  assertEqual(resolveBillingDayForMonth(2028, 1, 'month_end', null), 29); // Feb leap
  assertEqual(resolveBillingDayForMonth(2026, 3, 'day_of_month', 31), 30); // Apr
  assertEqual(resolveBillingDayForMonth(2026, 1, 'day_of_month', 31), 28); // Feb
  assertTrue(
    getBillingCyclePreview('day_of_month', 31).includes('30th Apr'),
    'Expected 31st preview to explain shorter months'
  );
  assertTrue(
    getBillingCyclePreview('month_end', null, '2026-12-28').includes('31'),
    'Expected Month End preview to include joining month day count'
  );
});

test('extra dues enforce required fields, custom Other name, positive amount, description max 200, and 20-item cap', () => {
  assertEqual(
    hasExtraDueContent({ id: 'd1', category: '', customName: '', amount: '', description: '' }),
    false
  );
  assertEqual(
    hasExtraDueContent({ id: 'd1', category: 'Water', customName: '', amount: '', description: '' }),
    true
  );

  const validDue = validateTenantStep3(
    makeValidForm({
      extraDues: [
        { id: 'd1', category: 'Other', customName: 'Key Card', amount: '250.25', description: 'RFID key' },
      ],
    })
  );
  assertEqual(validDue.valid, true);

  const missingOtherName = validateTenantStep3(
    makeValidForm({
      extraDues: [{ id: 'd1', category: 'Other', customName: '  ', amount: '250', description: '' }],
    })
  );
  assertEqual(missingOtherName.valid, false);

  const zeroDueAmount = validateTenantStep3(
    makeValidForm({
      extraDues: [{ id: 'd1', category: 'Maintenance', customName: '', amount: '0', description: '' }],
    })
  );
  assertEqual(zeroDueAmount.valid, false);

  const longDesc = validateTenantStep3(
    makeValidForm({
      extraDues: [
        {
          id: 'd1',
          category: 'Electricity',
          customName: '',
          amount: '500',
          description: 'D'.repeat(MAX_DUE_DESCRIPTION_LENGTH + 1),
        },
      ],
    })
  );
  assertEqual(longDesc.valid, false);

  const overCap = Array.from({ length: MAX_EXTRA_DUES_COUNT + 1 }, (_, i) => ({
    id: `d-${i}`,
    category: 'Water' as const,
    customName: '',
    amount: '100',
    description: '',
  }));
  const capRes = validateTenantStep3(makeValidForm({ extraDues: overCap }));
  assertEqual(capRes.valid, false);
});

test('stable roomId persists through room rename and handles unambiguous legacy fallback safely', () => {
  const renamedRooms: MockRoom[] = [
    { id: 'room-101', propertyId: 'prop-1', roomNumber: '101-A Deluxe', floor: 'First Floor', totalBeds: 2, occupiedBeds: 1 },
  ];
  const linkedTenant: MockTenant = {
    id: 't-linked',
    propertyId: 'prop-1',
    roomId: 'room-101',
    roomNumber: '101', // stale snapshot before rename
    bedLabel: 'Bed A',
    name: 'Kiran',
  };

  assertEqual(resolveTenantRoomId(linkedTenant, renamedRooms), 'room-101');
  const active = resolveActiveTenantsForRoomId(renamedRooms[0], renamedRooms, [linkedTenant]);
  assertDeepEqual(
    active.map((t) => t.id),
    ['t-linked']
  );

  // Ambiguous duplicate room names without roomId must return null
  const dupRooms: MockRoom[] = [
    { id: 'r-a', propertyId: 'prop-1', roomNumber: '101', floor: '1st', totalBeds: 2, occupiedBeds: 0 },
    { id: 'r-b', propertyId: 'prop-1', roomNumber: '101', floor: '2nd', totalBeds: 2, occupiedBeds: 0 },
  ];
  const legacyTenant: MockTenant = {
    id: 't-legacy',
    propertyId: 'prop-1',
    roomNumber: '101',
    bedLabel: 'Bed A',
    name: 'Legacy',
  };
  assertEqual(resolveTenantRoomId(legacyTenant, dupRooms), null);
  assertEqual(resolveTenantRoomId(legacyTenant, [dupRooms[0]]), 'r-a');
});

test('bed allocation assigns first free bed, skips occupied, prevents double allocation & full room assignment', () => {
  const room = ROOMS[0]; // 2 beds
  const alloc1 = allocateFirstAvailableBed(room, []);
  assertEqual(alloc1.ok, true);
  if (alloc1.ok) assertEqual(alloc1.bedLabel, 'Bed A');

  const t1: MockTenant = {
    id: 't1',
    propertyId: 'prop-1',
    roomId: 'room-101',
    roomNumber: '101',
    bedLabel: 'Bed A',
    name: 'Tenant 1',
  };
  const alloc2 = allocateFirstAvailableBed(room, [t1]);
  assertEqual(alloc2.ok, true);
  if (alloc2.ok) assertEqual(alloc2.bedLabel, 'Bed B');

  const t2: MockTenant = {
    id: 't2',
    propertyId: 'prop-1',
    roomId: 'room-101',
    roomNumber: '101',
    bedLabel: 'Bed B',
    name: 'Tenant 2',
  };
  const alloc3 = allocateFirstAvailableBed(room, [t1, t2]);
  assertEqual(alloc3.ok, false);

  // If Bed A moved out, Bed A must be reallocated first
  const allocGap = allocateFirstAvailableBed(room, [t2]);
  assertEqual(allocGap.ok, true);
  if (allocGap.ok) assertEqual(allocGap.bedLabel, 'Bed A');
});

test('occupancy sync, move-out release, room availability filter, and Room Details snapshot stay unified', () => {
  const tenants: MockTenant[] = [
    {
      id: 't1',
      propertyId: 'prop-1',
      roomId: 'room-101',
      roomNumber: '101',
      bedLabel: 'Bed A',
      name: 'Riya',
      phoneCountryCode: '+91',
      phoneNumber: '9876543210',
    },
    {
      id: 't2',
      propertyId: 'prop-1',
      roomId: 'room-102',
      roomNumber: '102',
      bedLabel: 'Bed A',
      name: 'Aman',
    },
    {
      id: 't3',
      propertyId: 'prop-1',
      roomId: 'room-101',
      roomNumber: '101',
      bedLabel: 'Bed B',
      name: 'Moved Out Tenant',
    },
  ];
  const movedOut: MovedOutTenantRecord[] = [
    { id: 't3', propertyId: 'prop-1', roomId: 'room-101', roomNumber: '101', bedLabel: 'Bed B', name: 'Moved Out Tenant', status: 'moved_out' },
  ];

  const synced = syncRoomOccupancies(ROOMS, tenants, movedOut);
  assertEqual(synced.find((r) => r.id === 'room-101')?.occupiedBeds, 1);
  assertEqual(synced.find((r) => r.id === 'room-102')?.occupiedBeds, 1);
  assertEqual(synced.find((r) => r.id === 'room-201')?.occupiedBeds, 0);

  assertEqual(
    computeRoomOccupiedBeds({ room: ROOMS[0], allRooms: ROOMS, tenants, movedOutTenants: movedOut }),
    1
  );
  assertEqual(
    getRoomAvailableBeds({ room: ROOMS[0], allRooms: ROOMS, tenants, movedOutTenants: movedOut }),
    1
  );
  assertEqual(
    getRoomAvailableBeds({ room: ROOMS[1], allRooms: ROOMS, tenants, movedOutTenants: movedOut }),
    0
  );

  // Available room selector for prop-1 should exclude full room-102
  const selectable = getAvailableRoomsForProperty({
    propertyId: 'prop-1',
    rooms: synced,
    tenants,
    movedOutTenants: movedOut,
  });
  assertDeepEqual(
    selectable.map((item) => item.room.id),
    ['room-101']
  );
  assertEqual(selectable[0].freeBeds, 1);

  // Room Details snapshot formats phone and computes pending dues from financial records
  const dues: MockFinancialRecord[] = [
    {
      id: 'due-1',
      propertyId: 'prop-1',
      tenantId: 't1',
      type: 'due',
      period: 'this_month',
      amount: 500,
      amountPaise: 50000,
      category: 'Electricity',
      description: 'Meter deposit',
    },
  ];
  const snapshot = computeRoomDetailsSnapshot({
    room: synced[0],
    allRooms: synced,
    tenants,
    movedOutTenants: movedOut,
    activeTenantStatuses: [],
    financialRecords: dues,
  });
  assertEqual(snapshot.occupiedBeds, 1);
  assertEqual(snapshot.vacantBeds, 1);
  assertEqual(snapshot.assignedTenants[0].phone, '+91 9876543210');
  assertEqual(snapshot.assignedTenants[0].pendingDueAmount, 500);
  assertEqual(snapshot.rentDueTenantsCount, 1);

  // Moving t1 to room-201 updates both rooms cleanly
  const movedTenants = tenants.map((t) =>
    t.id === 't1'
      ? { ...t, propertyId: 'prop-2', roomId: 'room-201', roomNumber: '201', bedLabel: 'Bed A' }
      : t
  );
  const afterMove = syncRoomOccupancies(synced, movedTenants, movedOut);
  assertEqual(afterMove.find((r) => r.id === 'room-101')?.occupiedBeds, 0);
  assertEqual(afterMove.find((r) => r.id === 'room-201')?.occupiedBeds, 1);

  // Blocking check via getActiveTenantsForRoom
  assertEqual(
    getActiveTenantsForRoom(afterMove.find((r) => r.id === 'room-102')!, movedTenants, movedOut, undefined, afterMove).length,
    1
  );
  assertEqual(
    getActiveTenantsForRoom(afterMove.find((r) => r.id === 'room-101')!, movedTenants, movedOut, undefined, afterMove).length,
    0
  );
});

test('tenant search supports full/partial name, room number, Room <number>, case-insensitivity, whitespace, clear, and property scoping', () => {
  const tenants: MockTenant[] = [
    { id: 't-ahmed', propertyId: 'prop-1', roomId: 'room-101', roomNumber: '101', bedLabel: 'Bed A', name: 'Ahmed Khan' },
    { id: 't-priya', propertyId: 'prop-1', roomId: 'room-102', roomNumber: '102', bedLabel: 'Bed A', name: 'Priya Nair' },
    { id: 't-ahmed-other', propertyId: 'prop-2', roomId: 'room-201', roomNumber: '201', bedLabel: 'Bed A', name: 'Ahmed Patel' },
  ];

  const prop1Scoped = filterByProperty(tenants, 'prop-1');

  // Complete name
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, 'Ahmed Khan').map((t) => t.id),
    ['t-ahmed']
  );

  // Partial name
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, 'ahm').map((t) => t.id),
    ['t-ahmed']
  );
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, 'nair').map((t) => t.id),
    ['t-priya']
  );

  // Room number only
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, '101').map((t) => t.id),
    ['t-ahmed']
  );
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, '10').map((t) => t.id),
    ['t-ahmed', 't-priya']
  );

  // "Room 101" with mixed casing and extra spaces
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, '  rOoM   101  ').map((t) => t.id),
    ['t-ahmed']
  );
  assertEqual(matchesTenantSearch(tenants[0], '  AHMED  '), true);

  // Clear / whitespace restores full scoped list (and does not include prop-2)
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, '').map((t) => t.id),
    ['t-ahmed', 't-priya']
  );
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, '   ').map((t) => t.id),
    ['t-ahmed', 't-priya']
  );

  // Property scoping keeps unrelated property records isolated
  assertDeepEqual(
    filterTenantsBySearch(prop1Scoped, 'Ahmed').map((t) => t.id),
    ['t-ahmed']
  );
  const prop2Scoped = filterByProperty(tenants, 'prop-2');
  assertDeepEqual(
    filterTenantsBySearch(prop2Scoped, 'Ahmed').map((t) => t.id),
    ['t-ahmed-other']
  );
  assertDeepEqual(filterTenantsBySearch(prop2Scoped, 'Room 101'), []);

  // Summary calculation retains pendingDuesAmount even though UI hides ₹0 sublabel
  const summary = computeTenantsSummary(
    {
      properties: [...PROPERTIES],
      rooms: [...ROOMS],
      tenants,
      staff: [],
      financialRecords: [
        {
          id: 'due-1',
          propertyId: 'prop-1',
          tenantId: 't-ahmed',
          type: 'due',
          period: 'this_month',
          amount: 1200,
          category: 'Rent',
          description: 'Pending rent',
        },
      ],
    },
    [{ tenantId: 't-priya', status: 'notice' }],
    'prop-1'
  );
  assertEqual(summary.totalTenantsCount, 2);
  assertEqual(summary.noticeCount, 1);
  assertEqual(summary.pendingDuesTenantsCount, 1);
  assertEqual(summary.pendingDuesAmount, 1200);
});

let passed = 0;
for (const tc of tests) {
  tc.run();
  passed += 1;
}
console.log(`tenants.test.ts: ${passed}/${tests.length} passed`);
