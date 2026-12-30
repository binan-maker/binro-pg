import type { MockFinancialRecord, MockTenant } from '../src/types/home';
import { computeFinanceMetrics } from '../src/utils/finance';
import {
  buildCollectionReceiptText,
  buildRefundReceiptText,
  buildWhatsAppOnboardingReminderUrl,
  buildWhatsAppPaymentReminderUrl,
  computeEstimatedMoveOutDate,
  computeTenantDepositBook,
  computeTenantRentbookData,
  extractIndianPhoneInputDigits,
  formatDatePeriodRange,
  formatInrNumberForInput,
  formatReceiptNumber,
  formatRupeesPlain,
  formatStayDuration,
  getRentCycleEditStatus,
  getTenantInitials,
  isDueOverdue,
  isTenantOnboardingComplete,
  resolveTenantMoveOutDate,
  validateEditRentalDetailsInput,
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

test('resolves explicit, cleared, and estimated move-out dates accurately', () => {
  assertEqual(
    resolveTenantMoveOutDate({
      moveOutDate: '2027-06-15',
      joiningDate: '2026-12-01',
      agreementPeriod: { value: 11, unit: 'months', label: '11 Months' },
    }),
    '2027-06-15',
    'explicit move-out date overrides estimate'
  );
  assertEqual(
    resolveTenantMoveOutDate({
      moveOutDate: null,
      joiningDate: '2026-12-01',
      agreementPeriod: { value: 11, unit: 'months', label: '11 Months' },
    }),
    null,
    'explicitly cleared move-out date stays null'
  );
  assertEqual(
    resolveTenantMoveOutDate({
      moveOutDate: undefined,
      joiningDate: '2026-12-01',
      agreementPeriod: { value: 3, unit: 'months', label: '3 Months' },
    }),
    '2027-03-01',
    'undefined move-out date falls back to estimated'
  );
});

test('formats INR numbers for unfocused input display', () => {
  assertEqual(formatInrNumberForInput('6500'), '6,500', '4-digit formatting');
  assertEqual(formatInrNumberForInput('125000.5'), '1,25,000.50', 'Indian grouping with decimals');
  assertEqual(formatInrNumberForInput('0'), '0', 'zero value');
  assertEqual(formatInrNumberForInput(''), '', 'empty string');
});

test('validates Edit Rental Details input and excludes read-only fields from patch', () => {
  const earlierMoveOut = validateEditRentalDetailsInput({
    joiningDate: '2026-12-10',
    moveOutDate: '2026-12-05',
    lockInPeriod: { value: 3, unit: 'months', label: '3 Months' },
    noticePeriod: { value: 1, unit: 'months', label: '1 Month' },
    rentAmount: '7500',
    securityDeposit: '15000',
    agreementPeriod: { value: 11, unit: 'months', label: '11 Months' },
    rentalType: 'Monthly',
  });
  assertEqual(earlierMoveOut.valid, false, 'move-out before joining fails');
  if (!earlierMoveOut.valid) {
    assertEqual(earlierMoveOut.firstInvalidField, 'moveOutDate', 'first error is moveOutDate');
  }

  const badAmounts = validateEditRentalDetailsInput({
    joiningDate: '2026-12-10',
    moveOutDate: '',
    lockInPeriod: null,
    noticePeriod: null,
    rentAmount: '0',
    securityDeposit: '-500',
    agreementPeriod: null,
    rentalType: '',
  });
  assertEqual(badAmounts.valid, false, 'zero rent and negative deposit fail');
  if (!badAmounts.valid) {
    assert(Boolean(badAmounts.errors.rentAmount), 'rent error reported');
    assert(Boolean(badAmounts.errors.securityDeposit), 'deposit error reported');
  }

  const valid = validateEditRentalDetailsInput({
    joiningDate: '2026-12-10',
    moveOutDate: '2027-11-10',
    lockInPeriod: { value: 0, unit: 'months', label: 'No Lock-in' },
    noticePeriod: { value: 15, unit: 'days', label: '15 Days' },
    rentAmount: '8,500.50',
    securityDeposit: '0',
    agreementPeriod: { value: 11, unit: 'months', label: '11 Months' },
    rentalType: 'Monthly',
  });
  assertEqual(valid.valid, true, 'valid rental payload passes');
  if (valid.valid) {
    assertEqual(valid.patch.moveOutDate, '2027-11-10', 'move-out date saved');
    assertEqual(valid.patch.rentAmount, 8500.5, 'comma-formatted rent parsed');
    assertEqual(valid.patch.securityDeposit, 0, 'zero deposit allowed');
    assertEqual(valid.patch.lockInPeriod?.value, 0, 'no lock-in allowed');
    assertEqual(valid.patch.noticePeriod?.value, 15, 'notice period days preserved');
    assertEqual(valid.patch.agreementPeriod?.value, 11, 'agreement period preserved');
    assertEqual(valid.patch.rentalType, 'Monthly', 'rental type preserved');
    assertEqual('joiningDate' in valid.patch, false, 'joiningDate excluded from patch');
  }

  const clearedMoveOut = validateEditRentalDetailsInput({
    joiningDate: '2026-12-10',
    moveOutDate: '',
    lockInPeriod: { value: 3, unit: 'months', label: '3 Months' },
    noticePeriod: { value: 1, unit: 'months', label: '1 Month' },
    rentAmount: '6500',
    securityDeposit: '10000',
    agreementPeriod: null,
    rentalType: 'Fixed Term',
  });
  assertEqual(clearedMoveOut.valid, true, 'empty move-out date allowed');
  if (clearedMoveOut.valid) {
    assertEqual(clearedMoveOut.patch.moveOutDate, null, 'empty move-out saved as null');
    assertEqual(clearedMoveOut.patch.agreementPeriod, null, 'empty agreement saved as null');
  }
});

test('reconciles Deposit Book balances, running held balance, and newest-first history', () => {
  const records: MockFinancialRecord[] = [
    // Prepended newest first to mimic PropertyContext ordering
    {
      id: 'ref-1',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'deposit_refund',
      period: 'this_month',
      amount: 5,
      amountPaise: 500,
      category: 'Security Deposit',
      recordedAt: '2026-12-30',
      paymentMode: 'Cash',
      recordedBy: 'Binan',
      description: 'Deposit refunded to tenant',
    },
    {
      id: 'adj-1',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'deposit_adjustment',
      period: 'this_month',
      amount: 209,
      amountPaise: 20900,
      category: 'Rent',
      recordedAt: '2026-12-30',
      relatedDueId: 'due-1',
      relatedDueLabel: 'Rent 22 Dec - 01 Jan',
      description: 'Adjusted against Rent',
    },
    {
      id: 'col-1',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'collection',
      period: 'this_month',
      amount: 1000,
      amountPaise: 100000,
      category: 'Security Deposit',
      recordedAt: '2026-12-21',
      paymentMode: 'UPI',
      recordedBy: 'Binan',
      referenceNumber: 'Ggh',
      description: 'Deposit paid',
    },
    {
      id: 'due-1',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'due',
      period: 'this_month',
      amount: 1888,
      amountPaise: 188800,
      originalAmount: 2097,
      paymentStatus: 'partial',
      category: 'Rent',
      dueFrom: '2026-12-22',
      dueTo: '2027-01-01',
      description: 'Rent',
    },
  ];

  const book = computeTenantDepositBook(baseTenant, records);
  assertEqual(book.received, 1000, 'received total');
  assertEqual(book.adjusted, 209, 'adjusted total');
  assertEqual(book.refunded, 5, 'refunded total');
  assertEqual(book.remainingHeld, 786, 'reconciles 1000 - 209 - 5 = 786');
  assertEqual(book.status, 'fully_paid', 'status fully paid');
  assertEqual(book.progressRatio, 1, 'progress ratio 1');
  assertEqual(book.pendingDues.length, 1, 'one pending due');
  assertEqual(book.history.length, 3, 'three history entries');
  // Newest first ordering
  assertEqual(book.history[0].type, 'refund', 'latest is refund');
  assertEqual(book.history[0].heldBalanceAfter, 786, 'held after refund');
  assertEqual(book.history[1].type, 'adjustment', 'middle is adjustment');
  assertEqual(book.history[1].heldBalanceAfter, 791, 'held after adjustment');
  assertEqual(book.history[2].type, 'received', 'oldest is received');
  assertEqual(book.history[2].heldBalanceAfter, 1000, 'held after receipt');

  // Rentbook & Finance Metrics must never double-count adjustments as cash collections
  const rentbook = computeTenantRentbookData(baseTenant, records);
  assertEqual(rentbook.collectionsTotal, 1000, 'collections exclude adjustments and refunds');
  assertEqual(rentbook.depositAdjustedTotal, 209, 'rentbook adjustment total');
  assertEqual(rentbook.refundsTotal, 5, 'rentbook refund total');
  assertEqual(rentbook.depositRemainingHeld, 786, 'rentbook held matches deposit book');
  assertEqual(rentbook.adjustmentRecords.length, 1, 'rentbook adjustmentRecords populated');
  assertEqual(rentbook.refundRecords.length, 1, 'rentbook refundRecords populated');

  const finance = computeFinanceMetrics(records, 'prop-1');
  assertEqual(finance.totalCollection, 1000, 'finance metrics exclude deposit adjustment/refund');
  assertEqual(finance.totalDue, 1888, 'finance metrics reflect reduced due balance');
});

test('handles partially paid and not received deposit statuses and clamps zero balance', () => {
  const tenantWithHigherDeposit: MockTenant = { ...baseTenant, securityDeposit: 5000 };
  const emptyBook = computeTenantDepositBook(tenantWithHigherDeposit, []);
  assertEqual(emptyBook.status, 'not_received', 'not received when empty');
  assertEqual(emptyBook.remainingHeld, 0, 'zero remaining');
  assertEqual(emptyBook.progressRatio, 0, 'zero progress');

  const partialBook = computeTenantDepositBook(tenantWithHigherDeposit, [
    {
      id: 'col-part',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'collection',
      period: 'this_month',
      amount: 2000,
      category: 'Security Deposit',
      recordedAt: '2026-12-20',
      description: 'Partial deposit',
    },
    {
      id: 'ref-over',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'deposit_refund',
      period: 'this_month',
      amount: 2500,
      category: 'Security Deposit',
      recordedAt: '2026-12-25',
      description: 'Over-refund clamp check',
    },
  ]);
  assertEqual(partialBook.status, 'partially_paid', 'partially paid status');
  assertEqual(partialBook.progressRatio, 0.4, 'progress ratio 2000 / 5000');
  assertEqual(partialBook.remainingHeld, 0, 'remaining clamped >= 0');
});

test('retains Deposit Book history across shifted properties without leaking unrelated properties', () => {
  const shiftedTenant: MockTenant = {
    ...baseTenant,
    propertyId: 'prop-2',
    previousPropertyIds: ['prop-1'],
  };
  const records: MockFinancialRecord[] = [
    {
      id: 'col-old-prop',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'collection',
      period: 'this_month',
      amount: 1000,
      category: 'Security Deposit',
      recordedAt: '2026-12-01',
      description: 'Original property deposit',
    },
    {
      id: 'adj-new-prop',
      propertyId: 'prop-2',
      tenantId: 'ten-1',
      type: 'deposit_adjustment',
      period: 'this_month',
      amount: 250,
      category: 'Rent',
      recordedAt: '2026-12-20',
      description: 'Adjusted after shift',
    },
    {
      id: 'col-unrelated-prop',
      propertyId: 'prop-3',
      tenantId: 'ten-1',
      type: 'collection',
      period: 'this_month',
      amount: 9999,
      category: 'Security Deposit',
      recordedAt: '2026-12-10',
      description: 'Unrelated property record',
    },
  ];

  const book = computeTenantDepositBook(shiftedTenant, records);
  assertEqual(book.received, 1000, 'includes deposit from previous property');
  assertEqual(book.adjusted, 250, 'includes adjustment from current property');
  assertEqual(book.remainingHeld, 750, 'reconciles across shift');
  assertEqual(book.history.length, 2, 'excludes unrelated prop-3 record');
});

test('verifies exact ₹2,000 agreed deposit lifecycle: receive ₹1,000 → adjust ₹209 → refund ₹5', () => {
  const tenant2k: MockTenant = {
    ...baseTenant,
    securityDeposit: 2000,
    securityDepositPaise: 200000,
  };

  // Step 1: Receive ₹1,000
  const afterReceive: MockFinancialRecord[] = [
    {
      id: 'col-dep-2k',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'collection',
      period: 'this_month',
      amount: 1000,
      amountPaise: 100000,
      category: 'Security Deposit',
      recordedAt: '2026-12-21',
      paymentMode: 'UPI',
      recordedBy: 'Binan',
      description: 'Deposit received',
    },
    {
      id: 'due-rent-2k',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'due',
      period: 'this_month',
      amount: 2097,
      amountPaise: 209700,
      originalAmount: 2097,
      originalAmountPaise: 209700,
      category: 'Rent',
      dueFrom: '2026-12-22',
      dueTo: '2027-01-01',
      description: 'Rent',
    },
  ];
  const step1Book = computeTenantDepositBook(tenant2k, afterReceive);
  assertEqual(step1Book.configuredTotal, 2000, 'agreed deposit is ₹2,000');
  assertEqual(step1Book.received, 1000, 'step 1 received ₹1,000');
  assertEqual(step1Book.stillDue, 1000, 'step 1 still due ₹1,000');
  assertEqual(step1Book.remainingHeld, 1000, 'step 1 held ₹1,000');
  assertEqual(step1Book.status, 'partially_paid', 'step 1 partially paid');
  assertEqual(step1Book.progressRatio, 0.5, 'step 1 progress 50%');

  // Step 2: Adjust ₹209 against Rent due
  const afterAdjust: MockFinancialRecord[] = [
    {
      id: 'adj-dep-209',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'deposit_adjustment',
      period: 'this_month',
      amount: 209,
      amountPaise: 20900,
      category: 'Rent',
      recordedAt: '2026-12-30',
      relatedDueId: 'due-rent-2k',
      relatedDueLabel: 'Rent 22 Dec - 01 Jan',
      remainingDueAfter: 1888,
      remainingDueAfterPaise: 188800,
      description: 'Adjusted against Rent',
    },
    afterReceive[0],
    {
      ...afterReceive[1],
      amount: 1888,
      amountPaise: 188800,
      paymentStatus: 'partial',
    },
  ];
  const step2Book = computeTenantDepositBook(tenant2k, afterAdjust);
  assertEqual(step2Book.remainingHeld, 791, 'step 2 held ₹791');
  assertEqual(step2Book.adjusted, 209, 'step 2 adjusted ₹209');
  assertEqual(step2Book.stillDue, 1000, 'step 2 still due remains ₹1,000');
  assertEqual(step2Book.pendingDues[0].amount, 1888, 'rent due reduced by ₹209');

  // Step 3: Refund ₹5
  const afterRefund: MockFinancialRecord[] = [
    {
      id: 'ref-dep-5',
      propertyId: 'prop-1',
      tenantId: 'ten-1',
      type: 'deposit_refund',
      period: 'this_month',
      amount: 5,
      amountPaise: 500,
      category: 'Security Deposit',
      recordedAt: '2026-12-30',
      paymentMode: 'Cash',
      recordedBy: 'Binan',
      description: 'Deposit refunded to tenant',
    },
    ...afterAdjust,
  ];
  const step3Book = computeTenantDepositBook(tenant2k, afterRefund);
  assertEqual(step3Book.received, 1000, 'step 3 received still ₹1,000');
  assertEqual(step3Book.stillDue, 1000, 'step 3 still due still ₹1,000');
  assertEqual(step3Book.adjusted, 209, 'step 3 adjusted ₹209');
  assertEqual(step3Book.refunded, 5, 'step 3 refunded ₹5');
  assertEqual(step3Book.remainingHeld, 786, 'step 3 held ₹786');

  const step3Rentbook = computeTenantRentbookData(tenant2k, afterRefund);
  assertEqual(step3Rentbook.collectionsTotal, 1000, 'collectionsTotal stays ₹1,000');
  assertEqual(step3Rentbook.securityDepositStillDue, 1000, 'rentbook stillDue stays ₹1,000');
  assertEqual(step3Rentbook.depositRemainingHeld, 786, 'rentbook held ₹786');
});

test('detects overdue dues accurately', () => {
  assertEqual(isDueOverdue('2026-12-29', '2026-12-30'), true, 'past date is overdue');
  assertEqual(isDueOverdue('2026-12-30', '2026-12-30'), false, 'today is not overdue');
  assertEqual(isDueOverdue('2026-12-31', '2026-12-30'), false, 'future date is not overdue');
  assertEqual(isDueOverdue(undefined, '2026-12-30'), false, 'missing dueTo is not overdue');
  assertEqual(isDueOverdue('invalid', '2026-12-30'), false, 'invalid date is not overdue');
});

test('formats receipt numbers, plain INR amounts, and shareable receipt text', () => {
  assertEqual(
    formatReceiptNumber({ id: 'abc-123', type: 'collection', receiptNumber: 'RCP-999' }),
    'RCP-999',
    'uses explicit receipt number'
  );
  assertEqual(
    formatReceiptNumber({ id: 'ref-abcd1234', type: 'deposit_refund' }),
    'REF-ABCD1234',
    'generates REF prefix fallback'
  );
  assertEqual(
    formatReceiptNumber({ id: 'adj-98765432', type: 'deposit_adjustment' }),
    'ADJ-98765432',
    'generates ADJ prefix fallback'
  );
  assertEqual(formatRupeesPlain(5), '₹5', 'integer rupee plain format');
  assertEqual(formatRupeesPlain(1250.5), '₹1,250.50', 'fractional rupee plain format');

  const refundText = buildRefundReceiptText({
    receiptNumber: 'REF-0001',
    amount: 5,
    refundDate: '2026-12-30',
    tenantName: 'Ahmed Sameer Binan',
    roomNumber: '101',
    propertyName: 'Binan Property',
    paymentMode: 'Cash',
    recordedBy: 'Binan',
  });
  assert(refundText.includes('REF-0001'), 'refund receipt includes number');
  assert(refundText.includes('₹5'), 'refund receipt includes amount');
  assert(refundText.includes('Ahmed Sameer Binan'), 'refund receipt includes tenant');
  assert(refundText.includes('Cash'), 'refund receipt includes mode');

  const collectionText = buildCollectionReceiptText({
    receiptNumber: 'RCP-0002',
    amount: 1000,
    category: 'Security Deposit',
    paidOn: '2026-12-21',
    tenantName: 'Ahmed Sameer Binan',
    roomNumber: '101',
    propertyName: 'Binan Property',
    paymentMode: 'UPI',
    referenceNumber: 'UTR123',
    collectedBy: 'Binan',
    remainingDueAfter: 0,
  });
  assert(collectionText.includes('RCP-0002'), 'collection receipt includes number');
  assert(collectionText.includes('PAID'), 'collection receipt includes PAID status');
  assert(collectionText.includes('₹1,000'), 'collection receipt includes amount');
  assert(collectionText.includes('UTR123'), 'collection receipt includes transaction ID');
});

console.log(`tenant-details.test.ts: ${passed}/16 passed`);
