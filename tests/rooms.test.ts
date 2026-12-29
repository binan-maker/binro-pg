import {
  BED_OPTIONS,
  BUILT_IN_AMENITIES,
  BUILT_IN_FLOORS,
  MAX_BEDS,
  MAX_CUSTOM_AMENITIES_PER_PROPERTY,
  MAX_CUSTOM_AMENITY_LENGTH,
  MAX_CUSTOM_FLOOR,
  MAX_ROOM_NAME_LENGTH,
  MAX_ROOM_PHOTOS,
  MIN_BEDS,
  MIN_CUSTOM_FLOOR,
  ROOM_FORM_FIELD_ORDER,
  buildRoomShareMessage,
  canAddRoomPhoto,
  deduplicateAmenities,
  deduplicatePhotoUris,
  evaluateCustomFloorAssignment,
  filterRentInput,
  formatBedsLabel,
  formatInrAmount,
  formatRoomAmenitiesSummary,
  formatTenantBlockingDeleteMessage,
  getVacantBeds,
  isDuplicateRoomName,
  isValidBedCount,
  parseRentPerBedToPaise,
  validateCustomAmenityInput,
  validateCustomFloorInput,
  validateRoomForm,
} from '../src/lib/room-form';
import type { MockFinancialRecord, MockProperty, MockRoom, MockTenant } from '../src/types/home';
import type { ActiveTenantStatusAssignment, MovedOutTenantRecord } from '../src/types/tenants';
import {
  buildFilteredRooms,
  computeRoomDetailsSnapshot,
  computeRoomsSummary,
  getActiveTenantsForRoom,
} from '../src/utils/rooms';

type TestCase = {
  name: string;
  run: () => void;
};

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
  if (!condition) {
    throw new Error(message);
  }
}

const PROPERTIES: readonly MockProperty[] = [
  { id: 'prop-a', name: 'Sunrise Residency' },
  { id: 'prop-b', name: 'Green Stay PG' },
];

const BASE_ROOM_INPUT = {
  propertyId: 'prop-a',
  roomNumber: '101',
  totalBeds: 3,
  floor: 'First Floor',
  rentPerBed: '8500',
  hasIndividualMeter: true,
  isAC: false,
  amenities: ['WiFi', 'Wardrobe'],
  photos: ['file:///room-1.jpg'],
};

test('constants match exact specifications for beds, floors, amenities, and limits', () => {
  assertEqual(MAX_ROOM_NAME_LENGTH, 60);
  assertEqual(MIN_BEDS, 1);
  assertEqual(MAX_BEDS, 10);
  assertDeepEqual(BED_OPTIONS, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  assertEqual(BUILT_IN_FLOORS.length, 16);
  assertEqual(BUILT_IN_FLOORS[0], 'Ground Floor');
  assertEqual(BUILT_IN_FLOORS[15], 'Fifteenth Floor');
  assertEqual(MIN_CUSTOM_FLOOR, 0);
  assertEqual(MAX_CUSTOM_FLOOR, 200);

  assertEqual(BUILT_IN_AMENITIES.length, 19);
  assertEqual(BUILT_IN_AMENITIES[0], 'WiFi');
  assertEqual(BUILT_IN_AMENITIES[18], 'Common Kitchen');
  assertEqual(MAX_CUSTOM_AMENITY_LENGTH, 40);
  assertEqual(MAX_CUSTOM_AMENITIES_PER_PROPERTY, 100);
  assertEqual(MAX_ROOM_PHOTOS, 10);

  assertDeepEqual(ROOM_FORM_FIELD_ORDER, [
    'propertyId',
    'roomNumber',
    'totalBeds',
    'floor',
    'rentPerBed',
    'photos',
  ]);
});

test('valid room creation trims text, normalizes rent in paise, and preserves flags/arrays', () => {
  const result = validateRoomForm(
    {
      ...BASE_ROOM_INPUT,
      roomNumber: '  101   Deluxe  ',
      rentPerBed: '8500.50',
      amenities: ['WiFi', 'wifi', '  AC  ', 'Wardrobe'],
      photos: ['file:///a.jpg', 'file:///a.jpg', 'file:///b.jpg'],
    },
    {
      existingRooms: [],
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
    }
  );

  assertEqual(result.valid, true);
  if (result.valid) {
    assertEqual(result.value.propertyId, 'prop-a');
    assertEqual(result.value.roomNumber, '101 Deluxe');
    assertEqual(result.value.totalBeds, 3);
    assertEqual(result.value.floor, 'First Floor');
    assertEqual(result.value.rentPerBed, 8500.5);
    assertEqual(result.value.rentPerBedPaise, 850050);
    assertEqual(result.value.hasIndividualMeter, true);
    assertEqual(result.value.isAC, false);
    assertDeepEqual(result.value.amenities, ['WiFi', 'AC', 'Wardrobe']);
    assertDeepEqual(result.value.photos, ['file:///a.jpg', 'file:///b.jpg']);
  }
});

test('required field validation reports firstInvalidField in form order', () => {
  const missingAll = validateRoomForm(
    {
      propertyId: '',
      roomNumber: '   ',
      totalBeds: null,
      floor: '',
      rentPerBed: '',
      hasIndividualMeter: false,
      isAC: false,
      amenities: [],
      photos: [],
    },
    {
      existingRooms: [],
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
    }
  );
  assertEqual(missingAll.valid, false);
  if (!missingAll.valid) {
    assertEqual(missingAll.firstInvalidField, 'propertyId');
    assertTrue(Boolean(missingAll.errors.propertyId), 'Expected propertyId error');
    assertTrue(Boolean(missingAll.errors.roomNumber), 'Expected roomNumber error');
    assertTrue(Boolean(missingAll.errors.totalBeds), 'Expected totalBeds error');
    assertTrue(Boolean(missingAll.errors.floor), 'Expected floor error');
    assertTrue(Boolean(missingAll.errors.rentPerBed), 'Expected rentPerBed error');
  }

  const missingRent = validateRoomForm(
    { ...BASE_ROOM_INPUT, rentPerBed: '   ' },
    {
      existingRooms: [],
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
    }
  );
  assertEqual(missingRent.valid, false);
  if (!missingRent.valid) {
    assertEqual(missingRent.firstInvalidField, 'rentPerBed');
  }
});

test('room name enforces 60-character limit and case-insensitive uniqueness per property', () => {
  const existing: readonly MockRoom[] = [
    {
      id: 'room-1',
      propertyId: 'prop-a',
      roomNumber: 'Sunrise Suite',
      floor: 'Ground Floor',
      totalBeds: 2,
      occupiedBeds: 0,
    },
  ];

  assertEqual(isDuplicateRoomName('  sunrise suite  ', 'prop-a', existing), true);
  assertEqual(isDuplicateRoomName('Sunrise Suite', 'prop-b', existing), false);

  const dupSameProp = validateRoomForm(
    { ...BASE_ROOM_INPUT, propertyId: 'prop-a', roomNumber: 'SUNRISE SUITE' },
    {
      existingRooms: existing,
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
    }
  );
  assertEqual(dupSameProp.valid, false);
  if (!dupSameProp.valid) {
    assertEqual(dupSameProp.firstInvalidField, 'roomNumber');
  }

  const sameNameOtherProp = validateRoomForm(
    { ...BASE_ROOM_INPUT, propertyId: 'prop-b', roomNumber: 'Sunrise Suite' },
    {
      existingRooms: existing,
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
    }
  );
  assertEqual(sameNameOtherProp.valid, true);

  const tooLong = validateRoomForm(
    { ...BASE_ROOM_INPUT, roomNumber: 'R'.repeat(MAX_ROOM_NAME_LENGTH + 1) },
    {
      existingRooms: [],
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
    }
  );
  assertEqual(tooLong.valid, false);
  if (!tooLong.valid) {
    assertEqual(tooLong.firstInvalidField, 'roomNumber');
  }
});

test('bed count strictly accepts integers 1..10 and formats singular/plural labels', () => {
  for (let i = 1; i <= 10; i += 1) {
    assertEqual(isValidBedCount(i), true, `Expected ${i} beds valid`);
  }
  assertEqual(formatBedsLabel(1), '1 bed');
  assertEqual(formatBedsLabel(4), '4 beds');

  for (const invalid of [0, -1, 11, 2.5, Number.NaN, null, undefined, '2']) {
    assertEqual(isValidBedCount(invalid), false, `Expected ${String(invalid)} beds invalid`);
  }
});

test('custom floor validates whole numbers 0..200 and enforces one custom floor per property', () => {
  assertEqual(validateCustomFloorInput('0').valid, true);
  assertEqual(validateCustomFloorInput('200').valid, true);
  assertEqual(validateCustomFloorInput('42').valid, true);
  const f42 = validateCustomFloorInput('42');
  if (f42.valid) {
    assertEqual(f42.label, 'Floor 42');
  }

  for (const invalid of ['', '   ', '-1', '201', '12.5', '12a', 'Ground']) {
    assertEqual(validateCustomFloorInput(invalid).valid, false, `Expected "${invalid}" invalid`);
  }

  const firstAssign = evaluateCustomFloorAssignment(null, '25');
  assertEqual(firstAssign.ok, true);
  if (firstAssign.ok) {
    assertEqual(firstAssign.value, 'Floor 25');
  }

  // Re-selecting the exact same configured custom floor is allowed
  const reuseSame = evaluateCustomFloorAssignment('Floor 25', '25');
  assertEqual(reuseSame.ok, true);

  // Attempting to overwrite with a different custom floor must be blocked
  const overwrite = evaluateCustomFloorAssignment('Floor 25', '30');
  assertEqual(overwrite.ok, false);

  // Room validation accepts property's configured custom floor and rejects unconfigured ones
  const validWithCustom = validateRoomForm(
    { ...BASE_ROOM_INPUT, floor: 'Floor 25' },
    {
      existingRooms: [],
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: 'Floor 25',
    }
  );
  assertEqual(validWithCustom.valid, true);

  const invalidUnconfigured = validateRoomForm(
    { ...BASE_ROOM_INPUT, floor: 'Floor 99' },
    {
      existingRooms: [],
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: 'Floor 25',
    }
  );
  assertEqual(invalidUnconfigured.valid, false);
  if (!invalidUnconfigured.valid) {
    assertEqual(invalidUnconfigured.firstInvalidField, 'floor');
  }
});

test('rent per bed avoids floating-point drift and rejects invalid/negative input', () => {
  assertEqual(filterRentInput('8,500.567abc'), '8500.56');
  assertEqual(filterRentInput('-123..45'), '123.45');

  const zero = parseRentPerBedToPaise('0');
  assertEqual(zero.valid, true);
  if (zero.valid) {
    assertEqual(zero.paise, 0);
    assertEqual(zero.rupees, 0);
  }

  const precise = parseRentPerBedToPaise('19.99');
  assertEqual(precise.valid, true);
  if (precise.valid) {
    assertEqual(precise.paise, 1999);
    assertEqual(precise.rupees, 19.99);
  }

  const tenth = parseRentPerBedToPaise('0.1');
  assertEqual(tenth.valid, true);
  if (tenth.valid) {
    assertEqual(tenth.paise, 10);
    assertEqual(tenth.rupees, 0.1);
  }

  const singleDecimal = parseRentPerBedToPaise('7250.5');
  assertEqual(singleDecimal.valid, true);
  if (singleDecimal.valid) {
    assertEqual(singleDecimal.paise, 725050);
    assertEqual(singleDecimal.rupees, 7250.5);
  }

  for (const invalid of ['', '-500', -1, 'abc', '100.123', '12.3.4', Number.NaN, Number.POSITIVE_INFINITY]) {
    assertEqual(parseRentPerBedToPaise(invalid).valid, false, `Expected rent "${String(invalid)}" invalid`);
  }

  assertEqual(formatInrAmount(8500), '₹8,500');
  assertEqual(formatInrAmount(8500.5), '₹8,500.50');
});

test('amenities deduplicate, summarize cleanly, and enforce custom limits and duplicates', () => {
  assertDeepEqual(deduplicateAmenities(['WiFi', 'wifi', ' AC ', '']), ['WiFi', 'AC']);
  assertEqual(formatRoomAmenitiesSummary([]), '');
  assertEqual(formatRoomAmenitiesSummary(['WiFi']), 'WiFi');
  assertEqual(formatRoomAmenitiesSummary(['WiFi', 'AC']), 'WiFi, AC');
  assertEqual(formatRoomAmenitiesSummary(['WiFi', 'AC', 'TV', 'Fan']), 'WiFi, AC +2 more');

  assertEqual(validateCustomAmenityInput('   ', []).valid, false);
  assertEqual(validateCustomAmenityInput('A'.repeat(MAX_CUSTOM_AMENITY_LENGTH + 1), []).valid, false);
  assertEqual(validateCustomAmenityInput('wifi', []).valid, false);
  assertEqual(validateCustomAmenityInput('balcony', ['Balcony']).valid, false);

  const validCustom = validateCustomAmenityInput('  Private   Balcony  ', ['Study Lamp']);
  assertEqual(validCustom.valid, true);
  if (validCustom.valid) {
    assertEqual(validCustom.value, 'Private Balcony');
  }

  const fullCustomList = Array.from(
    { length: MAX_CUSTOM_AMENITIES_PER_PROPERTY },
    (_, i) => `Custom ${i + 1}`
  );
  const atLimit = validateCustomAmenityInput('Rooftop Access', fullCustomList);
  assertEqual(atLimit.valid, false);
  if (!atLimit.valid) {
    assertTrue(atLimit.error.includes('100'), 'Expected 100-item limit message');
  }
});

test('photo helper enforces 10-photo cap and prevents duplicate URIs', () => {
  const tenPhotos = Array.from({ length: MAX_ROOM_PHOTOS }, (_, i) => `file:///photo-${i}.jpg`);
  assertEqual(canAddRoomPhoto(tenPhotos, 'file:///photo-10.jpg').ok, false);
  const overLimit = validateRoomForm(
    {
      ...BASE_ROOM_INPUT,
      photos: [...tenPhotos, 'file:///photo-10.jpg'],
    },
    {
      existingRooms: [],
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
    }
  );
  assertEqual(overLimit.valid, false);
  if (!overLimit.valid) {
    assertEqual(overLimit.firstInvalidField, 'photos');
  }

  const dup = canAddRoomPhoto(['file:///a.jpg'], 'file:///a.jpg');
  assertEqual(dup.ok, false);
  if (!dup.ok) {
    assertEqual(dup.reason, 'duplicate');
  }

  assertDeepEqual(deduplicatePhotoUris(['file:///a.jpg', 'file:///a.jpg', '  ', 'file:///b.jpg']), [
    'file:///a.jpg',
    'file:///b.jpg',
  ]);
});

test('newly added rooms associate with property, start with 0 occupied beds, and update summaries', () => {
  const createdRooms: readonly MockRoom[] = [
    {
      id: 'room-1',
      propertyId: 'prop-a',
      roomNumber: '101',
      floor: 'First Floor',
      totalBeds: 3,
      occupiedBeds: 0,
      rentPerBed: 8500,
      rentPerBedPaise: 850000,
      hasIndividualMeter: true,
      isAC: true,
      amenities: ['WiFi', 'AC'],
      photos: ['file:///101.jpg'],
      createdAt: '2026-12-28T00:00:00.000Z',
    },
    {
      id: 'room-2',
      propertyId: 'prop-b',
      roomNumber: '201',
      floor: 'Second Floor',
      totalBeds: 2,
      occupiedBeds: 0,
      rentPerBed: 6000,
      rentPerBedPaise: 600000,
      hasIndividualMeter: false,
      isAC: false,
      amenities: [],
      photos: [],
      createdAt: '2026-12-28T00:01:00.000Z',
    },
  ];

  const allSummary = computeRoomsSummary(createdRooms, 'all');
  assertDeepEqual(allSummary, {
    totalRoomsCount: 2,
    vacantRoomsCount: 2,
    fullRoomsCount: 0,
  });

  const propASummary = computeRoomsSummary(createdRooms, 'prop-a');
  assertDeepEqual(propASummary, {
    totalRoomsCount: 1,
    vacantRoomsCount: 1,
    fullRoomsCount: 0,
  });

  const propAList = buildFilteredRooms(createdRooms, PROPERTIES, 'prop-a', 'all');
  assertEqual(propAList.length, 1);
  assertEqual(propAList[0].propertyName, 'Sunrise Residency');
  assertEqual(propAList[0].occupiedBeds, 0);
  assertEqual(propAList[0].status, 'vacant');
  assertEqual(propAList[0].rentPerBed, 8500);
  assertEqual(propAList[0].isAC, true);
  assertEqual(propAList[0].hasIndividualMeter, true);
});

test('All Rooms, Vacant, Occupied (including full) filtering and search work accurately', () => {
  const dataset: readonly MockRoom[] = [
    { id: 'r1', propertyId: 'prop-a', roomNumber: '101', floor: 'First Floor', totalBeds: 2, occupiedBeds: 0 },
    { id: 'r2', propertyId: 'prop-a', roomNumber: '102', floor: 'First Floor', totalBeds: 3, occupiedBeds: 1 },
    { id: 'r3', propertyId: 'prop-a', roomNumber: '103', floor: 'First Floor', totalBeds: 2, occupiedBeds: 2 },
    { id: 'r4', propertyId: 'prop-b', roomNumber: '201', floor: 'Second Floor', totalBeds: 2, occupiedBeds: 0 },
  ];

  assertDeepEqual(
    buildFilteredRooms(dataset, PROPERTIES, 'prop-a', 'all').map((r) => r.id),
    ['r1', 'r2', 'r3']
  );
  assertDeepEqual(
    buildFilteredRooms(dataset, PROPERTIES, 'prop-a', 'vacant').map((r) => r.id),
    ['r1']
  );
  assertDeepEqual(
    buildFilteredRooms(dataset, PROPERTIES, 'prop-a', 'occupied').map((r) => r.id),
    ['r2', 'r3']
  );
  assertDeepEqual(
    buildFilteredRooms(dataset, PROPERTIES, 'all', 'all', '102').map((r) => r.id),
    ['r2']
  );
  assertDeepEqual(
    computeRoomsSummary(dataset, 'prop-a'),
    { totalRoomsCount: 3, vacantRoomsCount: 1, fullRoomsCount: 1 }
  );
  assertDeepEqual(
    computeRoomsSummary(dataset, 'all'),
    { totalRoomsCount: 4, vacantRoomsCount: 2, fullRoomsCount: 1 }
  );
});

test('vacant bed calculation clamps negative counts to zero', () => {
  assertEqual(getVacantBeds({ totalBeds: 4, occupiedBeds: 0 }), 4);
  assertEqual(getVacantBeds({ totalBeds: 4, occupiedBeds: 1 }), 3);
  assertEqual(getVacantBeds({ totalBeds: 4, occupiedBeds: 4 }), 0);
  assertEqual(getVacantBeds({ totalBeds: 2, occupiedBeds: 5 }), 0);
});

test('room update allows keeping own name, blocks duplicate sibling names, and protects occupied beds', () => {
  const existing: readonly MockRoom[] = [
    { id: 'room-1', propertyId: 'prop-a', roomNumber: '101', floor: 'Ground Floor', totalBeds: 3, occupiedBeds: 2 },
    { id: 'room-2', propertyId: 'prop-a', roomNumber: '102', floor: 'First Floor', totalBeds: 2, occupiedBeds: 0 },
  ];

  // Keeping its own room number is valid
  const keepOwnName = validateRoomForm(
    { ...BASE_ROOM_INPUT, propertyId: 'prop-a', roomNumber: '101', totalBeds: 3 },
    {
      existingRooms: existing,
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
      excludeRoomId: 'room-1',
      existingOccupiedBeds: 2,
    }
  );
  assertEqual(keepOwnName.valid, true);

  // Renaming to sibling room name in the same property is rejected
  const clashSibling = validateRoomForm(
    { ...BASE_ROOM_INPUT, propertyId: 'prop-a', roomNumber: '102', totalBeds: 3 },
    {
      existingRooms: existing,
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
      excludeRoomId: 'room-1',
      existingOccupiedBeds: 2,
    }
  );
  assertEqual(clashSibling.valid, false);
  if (!clashSibling.valid) {
    assertEqual(clashSibling.firstInvalidField, 'roomNumber');
  }

  // Reducing totalBeds below occupiedBeds is rejected
  const shrinkBeds = validateRoomForm(
    { ...BASE_ROOM_INPUT, propertyId: 'prop-a', roomNumber: '101', totalBeds: 1 },
    {
      existingRooms: existing,
      validPropertyIds: PROPERTIES.map((p) => p.id),
      configuredCustomFloor: null,
      excludeRoomId: 'room-1',
      existingOccupiedBeds: 2,
    }
  );
  assertEqual(shrinkBeds.valid, false);
  if (!shrinkBeds.valid) {
    assertEqual(shrinkBeds.firstInvalidField, 'totalBeds');
  }
});

test('room share message uses dynamic room and property values', () => {
  const msg = buildRoomShareMessage({
    roomNumber: '101',
    propertyName: 'Sunrise Residency',
    totalBeds: 3,
    occupiedBeds: 1,
    rentPerBed: 8000,
    floor: 'Floor 0',
  });
  assertEqual(
    msg,
    'Room 101 at Sunrise Residency\n\n2 of 3 beds vacant\n₹8,000 per bed\nFloor 0'
  );

  const singleBedNoRent = buildRoomShareMessage({
    roomNumber: 'A1',
    propertyName: 'Green Stay',
    totalBeds: 1,
    occupiedBeds: 0,
    floor: 'Ground Floor',
  });
  assertEqual(
    singleBedNoRent,
    'Room A1 at Green Stay\n\n1 of 1 bed vacant\nGround Floor'
  );
});

test('tenant-protected deletion messaging and active room tenant snapshot match real records accurately', () => {
  assertEqual(
    formatTenantBlockingDeleteMessage('101', 1),
    'Room 101 still has 1 tenant assigned. Move them out before deleting this room.'
  );
  assertEqual(
    formatTenantBlockingDeleteMessage('202', 3),
    'Room 202 still has 3 tenants assigned. Move them out before deleting this room.'
  );

  const room: MockRoom = {
    id: 'r-101',
    propertyId: 'prop-a',
    roomNumber: '101',
    floor: 'First Floor',
    totalBeds: 3,
    occupiedBeds: 2,
  };
  const tenants: readonly MockTenant[] = [
    { id: 't1', propertyId: 'prop-a', name: 'Asha', roomNumber: '101', bedLabel: 'Bed A' },
    { id: 't2', propertyId: 'prop-a', name: 'Ravi', roomNumber: ' 101 ', bedLabel: 'Bed B' },
    { id: 't3', propertyId: 'prop-a', name: 'Old Tenant', roomNumber: '101', bedLabel: 'Bed C' },
    { id: 't4', propertyId: 'prop-b', name: 'Other Prop Tenant', roomNumber: '101', bedLabel: 'Bed A' },
  ];
  const movedOut: readonly MovedOutTenantRecord[] = [
    { id: 't3', propertyId: 'prop-a', name: 'Old Tenant', roomNumber: '101', bedLabel: 'Bed C', status: 'moved_out' },
  ];
  const statuses: readonly ActiveTenantStatusAssignment[] = [
    { tenantId: 't2', status: 'notice' },
  ];
  const financials: readonly MockFinancialRecord[] = [
    {
      id: 'f1',
      propertyId: 'prop-a',
      tenantId: 't1',
      type: 'due',
      period: 'this_month',
      amount: 1775,
      description: 'Rent balance',
    },
    {
      id: 'f2',
      propertyId: 'prop-a',
      tenantId: 't1',
      type: 'collection',
      period: 'this_month',
      amount: 5000,
      description: 'Paid rent',
    },
  ];

  const active = getActiveTenantsForRoom(room, tenants, movedOut);
  assertDeepEqual(
    active.map((t) => t.id),
    ['t1', 't2']
  );

  const snapshot = computeRoomDetailsSnapshot({
    room,
    tenants,
    movedOutTenants: movedOut,
    activeTenantStatuses: statuses,
    financialRecords: financials,
  });
  assertEqual(snapshot.status, 'occupied');
  assertEqual(snapshot.vacantBeds, 1);
  assertEqual(snapshot.assignedTenants.length, 2);
  assertEqual(snapshot.rentDueTenantsCount, 1);
  assertEqual(snapshot.underNoticeCount, 1);
  assertEqual(snapshot.assignedTenants[0].pendingDueAmount, 1775);
  assertEqual(snapshot.assignedTenants[0].statusLabel, 'Active');
  assertEqual(snapshot.assignedTenants[1].statusLabel, 'Under Notice');
});

let passed = 0;
for (const tc of tests) {
  tc.run();
  passed += 1;
}
console.log(`rooms.test.ts: ${passed}/${tests.length} passed`);
