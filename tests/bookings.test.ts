import assert from 'node:assert/strict';

import {
  allocateBedWithBookingHolds,
  buildMoveInHistoryItems,
  computeBookingsSummary,
  countUpcomingCheckIns,
  createBookingRecord,
  createDefaultBookingFilters,
  evaluateBookingAcceptance,
  evaluateBookingCancellation,
  filterAndSortBookings,
  getRoomBedOccupancySnapshot,
  linkBookingToMovedInTenant,
  normalizeWorkspaceBookings,
  validateBookingMoveInTarget,
} from '@/lib/bookings';
import {
  evaluateLegacyWorkspaceMigration,
  sanitizeLoadedWorkspaceSnapshot,
} from '@/lib/workspace-isolation';
import type { HomeDataset, MockFinancialRecord, MockProperty, MockRoom, MockTenant } from '@/types/home';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
  TenancyHistoryEntry,
} from '@/types/tenants';
import {
  computeTenantsSummary,
  createDefaultTenantFilters,
  filterAndSortTenants,
} from '@/utils/tenants';

const OWNER_A = 'owner-uuid-aaa-111';
const OWNER_B = 'owner-uuid-bbb-222';
const TODAY = '2026-12-30';

const propA: MockProperty = {
  id: 'prop-a',
  ownerId: OWNER_A,
  name: 'BinRo Residency',
  country: 'India',
  countryCode: 'IN',
  state: 'Karnataka',
  stateCode: 'KA',
  city: 'Bengaluru',
  pincode: '560001',
};

const room101: MockRoom = {
  id: 'room-101',
  ownerId: OWNER_A,
  propertyId: 'prop-a',
  roomNumber: '101',
  floor: '1st',
  totalBeds: 2,
  occupiedBeds: 1,
  rentPerBed: 8000,
  rentPerBedPaise: 800000,
  hasIndividualMeter: false,
  isAC: true,
  amenities: [],
  photos: [],
  createdAt: '2026-11-01T00:00:00.000Z',
};

const existingTenant: MockTenant = {
  id: 'tenant-1',
  ownerId: OWNER_A,
  propertyId: 'prop-a',
  roomId: 'room-101',
  roomNumber: '101',
  bedLabel: 'Bed 1',
  name: 'Raghav Verma',
  gender: 'Male',
  phone: '+91 9876543210',
  phoneNumber: '9876543210',
  phoneCountryCode: '+91',
  joiningDate: '2026-11-10',
  rentalType: 'Monthly',
  rentAmount: 8000,
  securityDeposit: 16000,
};

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    failed += 1;
  }
}

console.log('Running bookings, move-in history, summary & filter tests...');

test('createBookingRecord creates pending booking with no linked tenant or actualMoveInDate', () => {
  const res = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Arjun Nair',
      phoneNumber: '9123456789',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
      expectedRentAmount: '8000',
      expectedDepositAmount: '16000',
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.booking.status, 'pending');
  assert.equal(res.booking.ownerId, OWNER_A);
  assert.equal(res.booking.linkedTenantId, null);
  assert.equal(res.booking.actualMoveInDate, null);
  assert.equal(res.booking.history.length, 1);
  assert.equal(res.booking.history[0].type, 'created');
});

test('createBookingRecord rejects missing ownerId in non-demo mode', () => {
  const res = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      fullName: 'Arjun Nair',
      phoneNumber: '9123456789',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: null,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(res.ok, false);
});

test('acceptBooking accepts valid booking without creating tenant or setting actualMoveInDate', () => {
  const created = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Arjun Nair',
      phoneNumber: '9123456789',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const accepted = evaluateBookingAcceptance({
    booking: created.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [created.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });

  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.booking.status, 'accepted');
  assert.equal(accepted.booking.linkedTenantId, null);
  assert.equal(accepted.booking.actualMoveInDate, null);
  assert.equal(accepted.booking.history.at(-1)?.type, 'accepted');

  // Cannot accept twice.
  const secondAccept = evaluateBookingAcceptance({
    booking: accepted.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [accepted.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(secondAccept.ok, false);
});

test('acceptBooking blocks double-allocation across two pending bookings for the last free bed', () => {
  const b1 = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Guest One',
      phoneNumber: '9111111111',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  const b2 = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Guest Two',
      phoneNumber: '9222222222',
      expectedMoveInDate: '2027-01-06',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(b1.ok && b2.ok, true);
  if (!b1.ok || !b2.ok) return;

  const acc1 = evaluateBookingAcceptance({
    booking: b1.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [b1.booking, b2.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(acc1.ok, true);
  if (!acc1.ok) return;

  // Accepting second booking for the exact same last free bed MUST fail.
  const acc2 = evaluateBookingAcceptance({
    booking: b2.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [acc1.booking, b2.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(acc2.ok, false);
});

test('cancelBooking preserves history and blocks invalid cancelled -> accepted transition', () => {
  const b = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      fullName: 'Cancel Test',
      phoneNumber: '9333333333',
      expectedMoveInDate: '2027-01-08',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(b.ok, true);
  if (!b.ok) return;

  const cancelled = evaluateBookingCancellation({
    booking: b.booking,
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    reason: 'Guest postponed',
  });
  assert.equal(cancelled.ok, true);
  if (!cancelled.ok) return;
  assert.equal(cancelled.booking.status, 'cancelled');
  assert.equal(cancelled.booking.cancelReason, 'Guest postponed');
  assert.equal(cancelled.booking.history.at(-1)?.type, 'cancelled');

  // Cannot accept a cancelled booking.
  const reAccept = evaluateBookingAcceptance({
    booking: cancelled.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [cancelled.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(reAccept.ok, false);

  // Cannot cancel twice.
  const reCancel = evaluateBookingCancellation({
    booking: cancelled.booking,
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(reCancel.ok, false);
});

test('owner isolation blocks cross-owner booking accept/cancel/link', () => {
  const b = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      fullName: 'Owned Guest',
      phoneNumber: '9444444444',
      expectedMoveInDate: '2027-01-08',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(b.ok, true);
  if (!b.ok) return;

  assert.equal(
    evaluateBookingAcceptance({
      booking: b.booking,
      properties: [propA],
      rooms: [room101],
      activeTenants: [existingTenant],
      movedOutTenants: [],
      bookings: [b.booking],
      currentOwnerId: OWNER_B,
      isDemoMode: false,
    }).ok,
    false
  );
  assert.equal(
    evaluateBookingCancellation({
      booking: b.booking,
      currentOwnerId: OWNER_B,
      isDemoMode: false,
    }).ok,
    false
  );
});

test('linkBookingToMovedInTenant links once, blocks duplicate conversion, and blocks cancel after move-in', () => {
  const created = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'New Move In',
      phoneNumber: '9555555555',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const newTenant: MockTenant = {
    ...existingTenant,
    id: 'tenant-new',
    name: 'New Move In',
    bedLabel: 'Bed 2',
    joiningDate: '2027-01-05',
  };

  // Pending booking cannot be converted to tenant move-in.
  assert.equal(
    linkBookingToMovedInTenant({
      booking: created.booking,
      tenant: newTenant,
      currentOwnerId: OWNER_A,
      isDemoMode: false,
    }).ok,
    false
  );

  const accepted = evaluateBookingAcceptance({
    booking: created.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [created.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;

  const linked = linkBookingToMovedInTenant({
    booking: accepted.booking,
    tenant: newTenant,
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    actualMoveInDate: '2027-01-05',
  });
  assert.equal(linked.ok, true);
  if (!linked.ok) return;
  assert.equal(linked.booking.linkedTenantId, 'tenant-new');
  assert.equal(linked.booking.actualMoveInDate, '2027-01-05');

  // Cannot convert same booking twice.
  assert.equal(
    linkBookingToMovedInTenant({
      booking: linked.booking,
      tenant: { ...newTenant, id: 'tenant-dup' },
      currentOwnerId: OWNER_A,
      isDemoMode: false,
    }).ok,
    false
  );

  // Cannot cancel after move-in.
  assert.equal(
    evaluateBookingCancellation({
      booking: linked.booking,
      currentOwnerId: OWNER_A,
      isDemoMode: false,
    }).ok,
    false
  );
});

test('normalizeWorkspaceBookings & workspace-isolation handle legacy snapshots safely', () => {
  const emptyNorm = normalizeWorkspaceBookings({ bookings: undefined });
  assert.equal(emptyNorm.bookings.length, 0);
  assert.equal(emptyNorm.changed, false);

  const sanitized = sanitizeLoadedWorkspaceSnapshot({
    version: 1,
    updatedAt: TODAY,
    properties: [propA],
    rooms: [room101],
    tenants: [existingTenant],
    activeTenantStatuses: [],
    movedOutTenants: [],
    bookings: 'invalid-non-array',
    financialRecords: [],
    customFloorByProperty: {},
    customAmenitiesByProperty: {},
    selectedPropertyId: 'all',
  });
  assert.ok(sanitized);
  assert.equal(sanitized?.bookings, undefined);

  const evalLegacy = evaluateLegacyWorkspaceMigration({
    authenticatedOwnerId: OWNER_A,
    legacySnapshot: {
      version: 1,
      updatedAt: TODAY,
      ownerId: OWNER_A,
      properties: [propA],
      rooms: [room101],
      tenants: [existingTenant],
      activeTenantStatuses: [],
      movedOutTenants: [],
      bookings: [
        {
          id: 'b-unowned',
          propertyId: 'prop-a',
          roomId: 'room-101',
          roomNumber: '101',
          fullName: 'Unowned Booking',
          phoneCountryCode: '+91',
          phoneNumber: '9000000000',
          phone: '+91 9000000000',
          bookingDate: TODAY,
          expectedMoveInDate: '2027-01-01',
          actualMoveInDate: null,
          status: 'pending',
          linkedTenantId: null,
          createdAt: TODAY,
          updatedAt: TODAY,
          history: [],
        },
      ],
      financialRecords: [],
      customFloorByProperty: {},
      customAmenitiesByProperty: {},
      selectedPropertyId: 'all',
    },
  });
  assert.equal(evalLegacy.eligible, false);
  assert.equal(evalLegacy.unownedCounts.bookings, 1);
});

test('buildMoveInHistoryItems deduplicates linked booking & tenancyHistory and preserves checked-out tenants', () => {
  const archivedTenant: MovedOutTenantRecord = {
    id: 'tenant-arch',
    propertyId: 'prop-a',
    roomId: 'room-101',
    roomNumber: '101',
    bedLabel: 'Bed 1',
    status: 'moved_out',
    name: 'Archived Guest',
    phone: '+91 9666666666',
    joiningDate: '2026-10-01',
    moveOutDate: '2026-12-01',
    rentAmount: 7500,
    securityDeposit: 15000,
  };

  const tenancyHistory: TenancyHistoryEntry[] = [
    {
      id: 'h-1',
      tenantId: 'tenant-arch',
      propertyId: 'prop-a',
      roomId: 'room-101',
      roomNumber: '101',
      bedLabel: 'Bed 1',
      eventType: 'move_in',
      startDate: '2026-10-01',
      endDate: '2026-12-01',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'h-2',
      tenantId: 'tenant-1',
      propertyId: 'prop-a',
      roomId: 'room-101',
      roomNumber: '101',
      bedLabel: 'Bed 1',
      eventType: 'move_in',
      startDate: '2026-11-10',
      endDate: null,
      createdAt: '2026-11-10T00:00:00.000Z',
    },
  ];

  const items = buildMoveInHistoryItems({
    bookings: [
      {
        id: 'b-linked',
        propertyId: 'prop-a',
        roomId: 'room-101',
        roomNumber: '101',
        fullName: 'Archived Guest',
        phoneCountryCode: '+91',
        phoneNumber: '9666666666',
        phone: '+91 9666666666',
        bookingDate: '2026-09-25',
        expectedMoveInDate: '2026-10-01',
        actualMoveInDate: '2026-10-01',
        status: 'accepted',
        linkedTenantId: 'tenant-arch',
        createdAt: '2026-09-25T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
        history: [],
      },
      {
        id: 'b-awaiting',
        propertyId: 'prop-a',
        roomId: 'room-101',
        roomNumber: '101',
        fullName: 'Waiting Move-In',
        phoneCountryCode: '+91',
        phoneNumber: '9777777777',
        phone: '+91 9777777777',
        bookingDate: TODAY,
        expectedMoveInDate: '2027-01-05',
        actualMoveInDate: null,
        status: 'accepted',
        linkedTenantId: null,
        createdAt: `${TODAY}T00:00:00.000Z`,
        updatedAt: `${TODAY}T00:00:00.000Z`,
        history: [],
      },
      {
        id: 'b-cancelled',
        propertyId: 'prop-a',
        roomId: 'room-101',
        roomNumber: '101',
        fullName: 'Cancelled Guest',
        phoneCountryCode: '+91',
        phoneNumber: '9888888888',
        phone: '+91 9888888888',
        bookingDate: TODAY,
        expectedMoveInDate: '2027-01-05',
        actualMoveInDate: null,
        status: 'cancelled',
        linkedTenantId: null,
        createdAt: `${TODAY}T00:00:00.000Z`,
        updatedAt: `${TODAY}T00:00:00.000Z`,
        history: [],
      },
    ],
    tenancyHistory,
    tenants: [existingTenant],
    movedOutTenants: [archivedTenant],
    properties: [propA],
    selectedPropertyId: 'all',
  });

  // 1 deduplicated archived move-in + 1 accepted awaiting move-in + 1 direct tenant-1 move-in = 3
  assert.equal(items.length, 3);
  const arch = items.find((i) => i.tenantId === 'tenant-arch');
  assert.ok(arch);
  assert.equal(arch?.status, 'moved_in');
  assert.equal(arch?.isArchivedTenant, true);
  assert.equal(arch?.source, 'booking');

  const awaiting = items.find((i) => i.bookingId === 'b-awaiting');
  assert.ok(awaiting);
  assert.equal(awaiting?.status, 'accepted');
  assert.equal(awaiting?.actualMoveInDate, null);
});

test('computeTenantsSummary computes all 4 exact metrics accurately', () => {
  const due: MockFinancialRecord = {
    id: 'due-1',
    ownerId: OWNER_A,
    propertyId: 'prop-a',
    tenantId: 'tenant-1',
    type: 'due',
    period: 'this_month',
    amount: 8000,
    category: 'Rent',
    paymentStatus: 'due',
    description: 'Monthly Rent',
    createdAt: '2026-12-01T00:00:00.000Z',
  };
  const dataset: HomeDataset = {
    properties: [propA],
    rooms: [room101],
    tenants: [existingTenant],
    staff: [],
    financialRecords: [due],
  };
  const statuses: ActiveTenantStatusAssignment[] = [
    { tenantId: 'tenant-1', status: 'notice' },
  ];
  const bookings = [
    {
      id: 'b-upcoming',
      propertyId: 'prop-a',
      roomId: 'room-101',
      roomNumber: '101',
      fullName: 'Future Accepted',
      phoneCountryCode: '+91',
      phoneNumber: '9000000001',
      phone: '+91 9000000001',
      bookingDate: TODAY,
      expectedMoveInDate: '2027-01-02',
      actualMoveInDate: null,
      status: 'accepted' as const,
      linkedTenantId: null,
      createdAt: TODAY,
      updatedAt: TODAY,
      history: [],
    },
    {
      id: 'b-moved-in',
      propertyId: 'prop-a',
      roomId: 'room-101',
      roomNumber: '101',
      fullName: 'Already Moved In',
      phoneCountryCode: '+91',
      phoneNumber: '9000000002',
      phone: '+91 9000000002',
      bookingDate: TODAY,
      expectedMoveInDate: '2027-01-05',
      actualMoveInDate: TODAY,
      status: 'accepted' as const,
      linkedTenantId: 'tenant-1',
      createdAt: TODAY,
      updatedAt: TODAY,
      history: [],
    },
    {
      id: 'b-past',
      propertyId: 'prop-a',
      roomId: 'room-101',
      roomNumber: '101',
      fullName: 'Past Accepted',
      phoneCountryCode: '+91',
      phoneNumber: '9000000003',
      phone: '+91 9000000003',
      bookingDate: '2026-12-20',
      expectedMoveInDate: '2026-12-25',
      actualMoveInDate: null,
      status: 'accepted' as const,
      linkedTenantId: null,
      createdAt: '2026-12-20',
      updatedAt: '2026-12-20',
      history: [],
    },
  ];

  const summary = computeTenantsSummary(dataset, statuses, 'prop-a', bookings, TODAY);
  assert.equal(summary.totalTenantsCount, 1);
  assert.equal(summary.noticeCount, 1);
  assert.equal(summary.pendingDuesTenantsCount, 1);
  assert.equal(summary.upcomingCheckInsCount, 1);
  assert.equal(countUpcomingCheckIns(bookings, 'prop-a', TODAY), 1);

  const bSum = computeBookingsSummary(bookings, 'prop-a', TODAY);
  assert.equal(bSum.todayCount, 2);
  assert.equal(bSum.last7DaysCount, 2);
});

test('filterAndSortTenants and filterAndSortBookings compose search with filters', () => {
  const t2: MockTenant = {
    ...existingTenant,
    id: 'tenant-2',
    name: 'Meera Iyer',
    roomNumber: '202',
    gender: 'Female',
    rentalType: 'Weekly',
    rentAmount: 3000,
    moveOutDate: '2027-02-01',
  };

  const tFilters = createDefaultTenantFilters();
  tFilters.genders = ['Female'];
  tFilters.dueStatus = 'no_dues';
  tFilters.moveOut = 'has_scheduled_date';

  const result = filterAndSortTenants({
    items: [
      { tenant: existingTenant, pendingDueAmount: 8000 },
      { tenant: t2, pendingDueAmount: 0 },
    ],
    statusAssignments: [{ tenantId: 'tenant-1', status: 'notice' }],
    financialRecords: [],
    searchQuery: 'meera',
    filters: tFilters,
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].tenant.id, 'tenant-2');

  const bFilters = createDefaultBookingFilters();
  bFilters.status = 'pending';
  const filteredB = filterAndSortBookings({
    bookings: [
      {
        id: 'b1',
        propertyId: 'prop-a',
        roomId: 'room-101',
        roomNumber: '101',
        fullName: 'Raghav Pending',
        phoneCountryCode: '+91',
        phoneNumber: '9111111111',
        phone: '+91 9111111111',
        bookingDate: TODAY,
        expectedMoveInDate: '2027-01-01',
        actualMoveInDate: null,
        status: 'pending',
        linkedTenantId: null,
        createdAt: TODAY,
        updatedAt: TODAY,
        history: [],
      },
      {
        id: 'b2',
        propertyId: 'prop-a',
        roomId: 'room-101',
        roomNumber: '101',
        fullName: 'Raghav Accepted',
        phoneCountryCode: '+91',
        phoneNumber: '9222222222',
        phone: '+91 9222222222',
        bookingDate: TODAY,
        expectedMoveInDate: '2027-01-01',
        actualMoveInDate: null,
        status: 'accepted',
        linkedTenantId: null,
        createdAt: TODAY,
        updatedAt: TODAY,
        history: [],
      },
    ],
    selectedPropertyId: 'all',
    searchQuery: 'raghav',
    filters: bFilters,
    todayISO: TODAY,
  });
  assert.equal(filteredB.length, 1);
  assert.equal(filteredB[0].id, 'b1');
});

test('direct tenant move-in cannot consume an accepted booking reserved bed (including slot equivalence)', () => {
  // 2-bed room: Bed 1 occupied by existingTenant, Bed 2 reserved by accepted booking -> full!
  const created = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Reserved Guest',
      phoneNumber: '9123400001',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const accepted = evaluateBookingAcceptance({
    booking: created.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [created.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;

  const directAllocFull = allocateBedWithBookingHolds({
    room: room101,
    activeTenantsForRoom: [existingTenant],
    bookings: [accepted.booking],
  });
  assert.equal(directAllocFull.ok, false);

  // 3-bed room: Bed A occupied, Bed 2 (slot index 1 = Bed B) reserved -> direct move-in skips Bed B and gets Bed C!
  const room102: MockRoom = { ...room101, id: 'room-102', roomNumber: '102', totalBeds: 3, occupiedBeds: 1 };
  const tenantA: MockTenant = { ...existingTenant, id: 'tenant-a', roomId: 'room-102', roomNumber: '102', bedLabel: 'Bed A' };
  const b3 = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-102',
      bedLabel: 'Bed 2',
      fullName: 'Middle Bed Guest',
      phoneNumber: '9123400002',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room102],
    activeTenants: [tenantA],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(b3.ok, true);
  if (!b3.ok) return;

  const acc3 = evaluateBookingAcceptance({
    booking: b3.booking,
    properties: [propA],
    rooms: [room102],
    activeTenants: [tenantA],
    movedOutTenants: [],
    bookings: [b3.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(acc3.ok, true);
  if (!acc3.ok) return;

  const directAlloc3 = allocateBedWithBookingHolds({
    room: room102,
    activeTenantsForRoom: [tenantA],
    bookings: [acc3.booking],
  });
  assert.equal(directAlloc3.ok, true);
  if (directAlloc3.ok) {
    assert.equal(directAlloc3.bedLabel, 'Bed C');
  }
});

test('room transfer cannot consume another booking reserved bed', () => {
  const destRoom: MockRoom = { ...room101, id: 'room-dest', roomNumber: '103', totalBeds: 1, occupiedBeds: 0 };
  const created = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-dest',
      bedLabel: 'Bed 1',
      fullName: 'Transfer Block Guest',
      phoneNumber: '9123400003',
      expectedMoveInDate: '2027-01-06',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [destRoom],
    activeTenants: [],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const accepted = evaluateBookingAcceptance({
    booking: created.booking,
    properties: [propA],
    rooms: [destRoom],
    activeTenants: [],
    movedOutTenants: [],
    bookings: [created.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;

  // Transfer into destRoom has no excludeBookingId, so the accepted booking blocks allocation.
  const transferAlloc = allocateBedWithBookingHolds({
    room: destRoom,
    activeTenantsForRoom: [],
    bookings: [accepted.booking],
  });
  assert.equal(transferAlloc.ok, false);
});

test('cancelled booking releases its reserved bed for another booking and direct move-in', () => {
  const first = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'First Guest',
      phoneNumber: '9123400004',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;

  const accepted = evaluateBookingAcceptance({
    booking: first.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [first.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;

  const cancelled = evaluateBookingCancellation({
    booking: accepted.booking,
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    reason: 'Cancelled by guest',
  });
  assert.equal(cancelled.ok, true);
  if (!cancelled.ok) return;

  // Direct tenant move-in can now claim the released bed.
  const directAlloc = allocateBedWithBookingHolds({
    room: room101,
    activeTenantsForRoom: [existingTenant],
    bookings: [cancelled.booking],
  });
  assert.equal(directAlloc.ok, true);
  if (directAlloc.ok) {
    assert.equal(directAlloc.bedLabel, 'Bed B');
  }

  // Another booking can also reserve and accept Bed 2.
  const second = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Second Guest',
      phoneNumber: '9123400005',
      expectedMoveInDate: '2027-01-07',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [cancelled.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(second.ok, true);
  if (!second.ok) return;

  const secondAccepted = evaluateBookingAcceptance({
    booking: second.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [cancelled.booking, second.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(secondAccepted.ok, true);
});

test('completed linked booking does not double-count its reservation alongside active tenant', () => {
  const threeBedRoom: MockRoom = { ...room101, id: 'room-104', roomNumber: '104', totalBeds: 3, occupiedBeds: 1 };
  const tenant1: MockTenant = { ...existingTenant, id: 'tenant-r1', roomId: 'room-104', roomNumber: '104', bedLabel: 'Bed A' };

  const created = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-104',
      bedLabel: 'Bed 2',
      fullName: 'Moved In Guest',
      phoneNumber: '9123400006',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [threeBedRoom],
    activeTenants: [tenant1],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const accepted = evaluateBookingAcceptance({
    booking: created.booking,
    properties: [propA],
    rooms: [threeBedRoom],
    activeTenants: [tenant1],
    movedOutTenants: [],
    bookings: [created.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;

  const movedInTenant: MockTenant = {
    ...existingTenant,
    id: 'tenant-r2',
    roomId: 'room-104',
    roomNumber: '104',
    bedLabel: 'Bed 2',
    name: 'Moved In Guest',
    joiningDate: '2027-01-05',
  };
  const linked = linkBookingToMovedInTenant({
    booking: accepted.booking,
    tenant: movedInTenant,
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(linked.ok, true);
  if (!linked.ok) return;

  const snapshot = getRoomBedOccupancySnapshot({
    room: threeBedRoom,
    activeTenants: [tenant1, movedInTenant],
    movedOutTenants: [],
    bookings: [linked.booking],
  });
  assert.equal(snapshot.occupiedByTenants, 2);
  assert.equal(snapshot.heldByBookings, 0);
  assert.equal(snapshot.freeBeds, 1);

  const nextAlloc = allocateBedWithBookingHolds({
    room: threeBedRoom,
    activeTenantsForRoom: [tenant1, movedInTenant],
    bookings: [linked.booking],
  });
  assert.equal(nextAlloc.ok, true);
  if (nextAlloc.ok) {
    assert.equal(nextAlloc.bedLabel, 'Bed C');
  }
});

test('booking move-in rejects mismatched room or property without silently mutating the booking', () => {
  const created = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Strict Match Guest',
      phoneNumber: '9123400007',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const accepted = evaluateBookingAcceptance({
    booking: created.booking,
    properties: [propA],
    rooms: [room101],
    activeTenants: [existingTenant],
    movedOutTenants: [],
    bookings: [created.booking],
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;

  // Mismatched room rejected.
  const wrongRoomCheck = validateBookingMoveInTarget({
    booking: accepted.booking,
    propertyId: 'prop-a',
    roomId: 'room-other',
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(wrongRoomCheck.ok, false);
  if (!wrongRoomCheck.ok) {
    assert.equal(wrongRoomCheck.field, 'roomId');
  }

  const wrongRoomLink = linkBookingToMovedInTenant({
    booking: accepted.booking,
    tenant: { ...existingTenant, id: 'tenant-wr', roomId: 'room-other', roomNumber: '999' },
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(wrongRoomLink.ok, false);
  assert.equal(accepted.booking.roomId, 'room-101');
  assert.equal(accepted.booking.linkedTenantId, null);

  // Mismatched property rejected.
  const wrongPropCheck = validateBookingMoveInTarget({
    booking: accepted.booking,
    propertyId: 'prop-other',
    roomId: 'room-101',
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(wrongPropCheck.ok, false);
  if (!wrongPropCheck.ok) {
    assert.equal(wrongPropCheck.field, 'propertyId');
  }

  const wrongPropLink = linkBookingToMovedInTenant({
    booking: accepted.booking,
    tenant: { ...existingTenant, id: 'tenant-wp', propertyId: 'prop-other' },
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(wrongPropLink.ok, false);
  assert.equal(accepted.booking.propertyId, 'prop-a');
  assert.equal(accepted.booking.linkedTenantId, null);

  // Matching property, room, and excluded self-booking succeeds and keeps booking's room/bed.
  const validTargetCheck = validateBookingMoveInTarget({
    booking: accepted.booking,
    propertyId: 'prop-a',
    roomId: 'room-101',
    currentOwnerId: OWNER_A,
    isDemoMode: false,
  });
  assert.equal(validTargetCheck.ok, true);

  const selfAlloc = allocateBedWithBookingHolds({
    room: room101,
    activeTenantsForRoom: [existingTenant],
    bookings: [accepted.booking],
    excludeBookingId: accepted.booking.id,
    preferredBedLabel: accepted.booking.bedLabel,
  });
  assert.equal(selfAlloc.ok, true);
  if (selfAlloc.ok) {
    assert.equal(selfAlloc.bedLabel, 'Bed 2');
  }
});

test('normal direct move-in succeeds on unreserved bed and cross-owner booking cannot block room', () => {
  const createdOtherOwner = createBookingRecord({
    input: {
      propertyId: 'prop-a',
      roomId: 'room-101',
      bedLabel: 'Bed 2',
      fullName: 'Other Owner Booking',
      phoneNumber: '9123400008',
      expectedMoveInDate: '2027-01-05',
      bookingDate: TODAY,
    },
    properties: [{ ...propA, ownerId: OWNER_B }],
    rooms: [{ ...room101, ownerId: OWNER_B }],
    activeTenants: [],
    movedOutTenants: [],
    bookings: [],
    currentOwnerId: OWNER_B,
    isDemoMode: false,
    todayISO: TODAY,
  });
  assert.equal(createdOtherOwner.ok, true);
  if (!createdOtherOwner.ok) return;

  const acceptedOtherOwner = evaluateBookingAcceptance({
    booking: createdOtherOwner.booking,
    properties: [{ ...propA, ownerId: OWNER_B }],
    rooms: [{ ...room101, ownerId: OWNER_B }],
    activeTenants: [],
    movedOutTenants: [],
    bookings: [createdOtherOwner.booking],
    currentOwnerId: OWNER_B,
    isDemoMode: false,
  });
  assert.equal(acceptedOtherOwner.ok, true);
  if (!acceptedOtherOwner.ok) return;

  // Owner A's room ignores Owner B's booking hold defensively, and normal direct move-in allocates Bed B.
  const ownerAAlloc = allocateBedWithBookingHolds({
    room: room101,
    activeTenantsForRoom: [existingTenant],
    bookings: [acceptedOtherOwner.booking],
  });
  assert.equal(ownerAAlloc.ok, true);
  if (ownerAAlloc.ok) {
    assert.equal(ownerAAlloc.bedLabel, 'Bed B');
  }
});

console.log(`\nResults: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  process.exit(1);
}
