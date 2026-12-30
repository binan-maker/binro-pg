import type { MockFinancialRecord, MockTenant } from '../src/types/home';
import {
  buildWhatsAppOnboardingReminderUrl,
  buildWhatsAppPaymentReminderUrl,
  computeEstimatedMoveOutDate,
  computeTenantRentbookData,
  extractIndianPhoneInputDigits,
  formatDatePeriodRange,
  formatStayDuration,
  getRentCycleEditStatus,
  getTenantInitials,
  isTenantOnboardingComplete,
  validateEditTenantProfileInput,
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

const baseTenant: MockTenant = {
  id: 'ten-1',
  propertyId: 'prop-1',
  roomId: 'room-1',
  name: 'Aarav Sharma',
  roomNumber: '101',
  bedLabel: 'Bed A',
  phoneCountryCode: '+91',
  phoneNumber: '9876543210',
  phone: '+91 9876543210',
  joiningDate: '2026-11-22',
  rentAmount: 6500,
  securityDeposit: 1000,
  rentBillingCycleType: 'day_of_month',
  rentBillingCycleDay: 1,
  agreementPeriod: { value: 1, unit: 'months', label: '1 Month' },
  createdAt: '2026-11-22T09:00:00.000Z',
};

let passed = 0;
function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

test('computes initials cleanly', () => {
  assertEqual(getTenantInitials('Aarav Sharma'), 'AS', 'two-word initials');
  assertEqual(getTenantInitials('Meera'), 'M', 'single-word initial');
  assertEqual(getTenantInitials('  '), 'T', 'fallback initial');
});

test('computes stay duration and estimated move-out date accurately', () => {
  assertEqual(formatStayDuration('2026-11-22', '2026-12-22'), '1 Month', 'one month');
  assertEqual(formatStayDuration('2026-12-22', '2026-12-22'), 'Joined today', 'same day');
  assertEqual(formatStayDuration('2026-12-12', '2026-12-22'), '10 Days', 'ten days');
  assertEqual(
    computeEstimatedMoveOutDate('2026-12-22', { value: 1, unit: 'months', label: '1 Month' }),
    '2027-01-22',
    'move-out date'
  );
  assertEqual(computeEstimatedMoveOutDate('2026-12-22', null), null, 'null agreement');
});

test('locks rent cycle edits only near configured rent day', () => {
  const locked = getRentCycleEditStatus(
    { rentBillingCycleType: 'day_of_month', rentBillingCycleDay: 1 },
    '2026-12-30'
  );
  assertEqual(locked.locked, true, 'locked near rent day');
  assertEqual(locked.unlockDateLabel, '2 Jan', 'unlock date');

  const unlocked = getRentCycleEditStatus(
    { rentBillingCycleType: 'day_of_month', rentBillingCycleDay: 1 },
    '2026-12-10'
  );
  assertEqual(unlocked.locked, false, 'unlocked mid-month');

  const noCycle = getRentCycleEditStatus({}, '2026-12-30');
  assertEqual(noCycle.locked, false, 'unlocked without billing cycle');
});

test('strictly scopes rentbook totals by tenantId and propertyId', () => {
  const records: MockFinancialRecord[] = [
    {
      id: 'd-1',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'due',
      period: 'this_month',
      amount: 2000,
      category: 'Rent',
      dueFrom: '2026-12-01',
      dueTo: '2026-12-31',
      description: 'Rent',
    },
    {
      id: 'c-1',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'collection',
      period: 'this_month',
      amount: 1000,
      category: 'Security Deposit',
      description: 'Deposit received',
    },
    {
      id: 'd-other-tenant',
      propertyId: 'prop-1',
      tenantId: 'ten-2',
      type: 'due',
      period: 'this_month',
      amount: 9999,
      category: 'Rent',
      description: 'Other tenant',
    },
    {
      id: 'd-other-prop',
      propertyId: 'prop-2',
      tenantId: 'ten-1',
      type: 'due',
      period: 'this_month',
      amount: 5555,
      category: 'Rent',
      description: 'Other prop',
    },
  ];

  const rentbook = computeTenantRentbookData(baseTenant, records);
  assertEqual(rentbook.duesPendingTotal, 2000, 'scoped dues total');
  assertEqual(rentbook.collectionsTotal, 1000, 'scoped collections total');
  assertEqual(rentbook.securityDepositPaid, 1000, 'deposit paid');
  assertEqual(rentbook.securityDepositTotal, 1000, 'deposit total');
  assertEqual(rentbook.refundsTotal, 0, 'refunds total');
  assertEqual(rentbook.dueRecords.length, 1, 'scoped due records count');
});

test('evaluates onboarding completeness and builds WhatsApp reminder URLs', () => {
  assertEqual(isTenantOnboardingComplete(baseTenant), false, 'incomplete without email/address');
  assertEqual(
    isTenantOnboardingComplete({
      ...baseTenant,
      email: 'aarav@example.com',
      permanentAddress: 'Bengaluru',
    }),
    true,
    'complete with email/address'
  );

  const paymentUrl = buildWhatsAppPaymentReminderUrl({
    phone: baseTenant.phone,
    tenantName: baseTenant.name,
    category: 'Rent',
    amountFormatted: '₹2,000',
    dueTo: '2027-01-01',
    propertyName: 'Green PG',
  });
  assert(paymentUrl?.startsWith('https://wa.me/919876543210?text='), 'payment WhatsApp url');

  const onboardingUrl = buildWhatsAppOnboardingReminderUrl({
    phone: undefined,
    tenantName: baseTenant.name,
  });
  assertEqual(onboardingUrl, null, 'missing phone returns null');
  assertEqual(formatDatePeriodRange('2026-12-22', '2027-01-01'), '22 Dec - 01 Jan', 'period range');
});

test('extracts 10-digit Indian phone digits for prefilling edit profile', () => {
  assertEqual(
    extractIndianPhoneInputDigits({ phoneNumber: '9876543210', phone: '+91 9876543210' }),
    '9876543210',
    'uses phoneNumber directly'
  );
  assertEqual(
    extractIndianPhoneInputDigits({ phoneNumber: undefined, phone: '+91 9123456789' }),
    '9123456789',
    'strips +91 prefix from formatted phone'
  );
  assertEqual(
    extractIndianPhoneInputDigits({ phoneNumber: '919123456789', phone: undefined }),
    '9123456789',
    'strips leading 91 on 12-digit phoneNumber'
  );
  assertEqual(
    extractIndianPhoneInputDigits({ phoneNumber: undefined, phone: undefined }),
    '',
    'returns empty string when no phone'
  );
});

test('validates Edit Tenant Profile input thoroughly', () => {
  const missingName = validateEditTenantProfileInput({
    fullName: '   ',
    gender: 'Male',
    profession: 'Student',
    phoneNumber: '9876543210',
    email: 'aarav@example.com',
    permanentAddress: 'MG Road',
    pincode: '560001',
    stateCode: '29',
    stateName: 'Karnataka',
  });
  assertEqual(missingName.valid, false, 'blank full name fails');
  if (!missingName.valid) {
    assertEqual(missingName.firstInvalidField, 'fullName', 'first error is fullName');
  }

  const badFields = validateEditTenantProfileInput({
    fullName: 'Aarav Sharma',
    gender: 'Male',
    profession: 'Engineer',
    phoneNumber: '98765',
    email: 'not-an-email',
    permanentAddress: 'Addr',
    pincode: '5600',
    stateCode: 'INVALID',
    stateName: 'Invalid',
  });
  assertEqual(badFields.valid, false, 'invalid phone/email/pincode/state fail');
  if (!badFields.valid) {
    assert(Boolean(badFields.errors.phoneNumber), 'phone error reported');
    assert(Boolean(badFields.errors.email), 'email error reported');
    assert(Boolean(badFields.errors.pincode), 'pincode error reported');
    assert(Boolean(badFields.errors.stateCode), 'state error reported');
  }

  const validFull = validateEditTenantProfileInput({
    fullName: '  Aarav   Sharma ',
    gender: 'Male',
    profession: 'Student',
    phoneNumber: '9876543210',
    email: ' aarav@example.com ',
    permanentAddress: ' 12 MG Road, Bengaluru ',
    pincode: '560001',
    stateCode: '29',
    stateName: 'Karnataka',
    avatarUri: 'file:///photo.jpg',
    phoneCountryCode: '+91',
  });
  assertEqual(validFull.valid, true, 'valid full payload passes');
  if (validFull.valid) {
    assertEqual(validFull.patch.name, 'Aarav Sharma', 'collapses name whitespace');
    assertEqual(validFull.patch.gender, 'Male', 'preserves gender');
    assertEqual(validFull.patch.profession, 'Student', 'preserves profession');
    assertEqual(validFull.patch.isCustomProfession, false, 'marks preset profession non-custom');
    assertEqual(validFull.patch.phoneNumber, '9876543210', 'preserves 10-digit phone');
    assertEqual(validFull.patch.email, 'aarav@example.com', 'trims email');
    assertEqual(validFull.patch.pincode, '560001', 'preserves pincode');
    assertEqual(validFull.patch.stateCode, '29', 'preserves stateCode');
    assertEqual(validFull.patch.state, 'Karnataka', 'resolves canonical state name');
    assertEqual(validFull.patch.avatarUri, 'file:///photo.jpg', 'preserves avatarUri');
  }

  const validOptionalBlank = validateEditTenantProfileInput({
    fullName: 'Meera Nair',
    gender: '',
    profession: 'Designer',
    phoneNumber: '',
    email: '',
    permanentAddress: '',
    pincode: '',
    stateCode: '',
    stateName: '',
  });
  assertEqual(validOptionalBlank.valid, true, 'optional blank fields allowed');
  if (validOptionalBlank.valid) {
    assertEqual(validOptionalBlank.patch.isCustomProfession, true, 'marks custom profession');
    assertEqual(validOptionalBlank.patch.gender, undefined, 'blank gender becomes undefined');
  }
});

console.log(`tenant-details.test.ts: ${passed}/7 passed`);
