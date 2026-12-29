import {
  MAX_OWNER_NAME_LENGTH,
  MAX_PROPERTY_NAME_LENGTH,
  PROPERTY_TYPE_OPTIONS,
  areRequiredPropertyFieldsValid,
  filterDigits,
  filterOwnerPhoneInput,
  filterPincodeInput,
  formatPropertySubtitle,
  isPropertyFormSubmittable,
  isValidPropertyType,
  validatePropertyForm,
} from '../src/lib/property-form';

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

test('PROPERTY_TYPE_OPTIONS contains strictly PG, Flat, and House', () => {
  assertDeepEqual(PROPERTY_TYPE_OPTIONS, ['PG', 'Flat', 'House']);
});

test('filterDigits strips all non-digit characters', () => {
  assertEqual(filterDigits('+91 98765-43210'), '919876543210');
  assertEqual(filterDigits('abc560xyz001!'), '560001');
  assertEqual(filterDigits('   '), '');
});

test('filterOwnerPhoneInput enforces digits-only and 10-digit cap', () => {
  assertDeepEqual(filterOwnerPhoneInput('9876543210'), {
    digits: '9876543210',
    rejectedNonDigit: false,
    exceededMaxLength: false,
  });
  assertDeepEqual(filterOwnerPhoneInput('98a76-54'), {
    digits: '987654',
    rejectedNonDigit: true,
    exceededMaxLength: false,
  });
  assertDeepEqual(filterOwnerPhoneInput('987654321099'), {
    digits: '9876543210',
    rejectedNonDigit: false,
    exceededMaxLength: true,
  });
});

test('filterPincodeInput enforces digits-only and 6-digit cap', () => {
  assertDeepEqual(filterPincodeInput('560001'), {
    digits: '560001',
    rejectedNonDigit: false,
    exceededMaxLength: false,
  });
  assertDeepEqual(filterPincodeInput('56a00b1'), {
    digits: '56001',
    rejectedNonDigit: true,
    exceededMaxLength: false,
  });
  assertDeepEqual(filterPincodeInput('56000178'), {
    digits: '560001',
    rejectedNonDigit: false,
    exceededMaxLength: true,
  });
});

test('empty required fields fail validation in field order', () => {
  const result = validatePropertyForm({
    name: '   ',
    pincode: '   ',
  });
  assertEqual(result.valid, false);
  if (!result.valid) {
    assertEqual(result.firstInvalidField, 'name');
    assertTrue(Boolean(result.errors.name), 'Expected name error');
    assertTrue(Boolean(result.errors.pincode), 'Expected pincode error');
    assertEqual(result.errors.ownerName, undefined);
    assertEqual(result.errors.ownerPhone, undefined);
    assertEqual(result.errors.type, undefined);
  }
});

test('valid property name trims whitespace and accepts up to 100 chars', () => {
  const maxName = 'A'.repeat(MAX_PROPERTY_NAME_LENGTH);
  const valid = validatePropertyForm({
    name: `  Green View PG  `,
    pincode: '560001',
  });
  assertEqual(valid.valid, true);
  if (valid.valid) {
    assertEqual(valid.value.name, 'Green View PG');
    assertEqual(valid.value.pincode, '560001');
    assertEqual(valid.value.ownerName, undefined);
    assertEqual(valid.value.ownerPhone, undefined);
    assertEqual(valid.value.type, undefined);
  }

  const boundary = validatePropertyForm({
    name: maxName,
    pincode: '560001',
  });
  assertEqual(boundary.valid, true);

  const tooLong = validatePropertyForm({
    name: 'A'.repeat(MAX_PROPERTY_NAME_LENGTH + 1),
    pincode: '560001',
  });
  assertEqual(tooLong.valid, false);
  if (!tooLong.valid) {
    assertEqual(tooLong.firstInvalidField, 'name');
    assertTrue(Boolean(tooLong.errors.name), 'Expected max length error');
  }
});

test('optional owner fields allow empty/whitespace and trim valid values', () => {
  const omitted = validatePropertyForm({
    name: 'Sunrise Stay',
    ownerName: '   ',
    ownerPhone: '',
    type: null,
    pincode: '411001',
  });
  assertEqual(omitted.valid, true);
  if (omitted.valid) {
    assertEqual(omitted.value.ownerName, undefined);
    assertEqual(omitted.value.ownerPhone, undefined);
    assertEqual(omitted.value.type, undefined);
  }

  const provided = validatePropertyForm({
    name: 'Sunrise Stay',
    ownerName: '  Ramesh Kumar  ',
    ownerPhone: '9876543210',
    type: 'PG',
    pincode: '411001',
  });
  assertEqual(provided.valid, true);
  if (provided.valid) {
    assertEqual(provided.value.ownerName, 'Ramesh Kumar');
    assertEqual(provided.value.ownerPhone, '9876543210');
    assertEqual(provided.value.type, 'PG');
  }

  const ownerTooLong = validatePropertyForm({
    name: 'Sunrise Stay',
    ownerName: 'B'.repeat(MAX_OWNER_NAME_LENGTH + 1),
    pincode: '411001',
  });
  assertEqual(ownerTooLong.valid, false);
  if (!ownerTooLong.valid) {
    assertEqual(ownerTooLong.firstInvalidField, 'ownerName');
  }
});

test('owner phone rejects invalid formats and accepts Indian numbers starting 6-9', () => {
  for (const validPhone of ['6123456789', '7123456789', '8123456789', '9876543210']) {
    const res = validatePropertyForm({
      name: 'BinRo Residency',
      ownerPhone: validPhone,
      pincode: '560001',
    });
    assertEqual(res.valid, true, `Expected phone ${validPhone} to be valid`);
  }

  for (const invalidPhone of ['5123456789', '0123456789', '12345', '98765432101', '98765abcde']) {
    const res = validatePropertyForm({
      name: 'BinRo Residency',
      ownerPhone: invalidPhone,
      pincode: '560001',
    });
    assertEqual(res.valid, false, `Expected phone ${invalidPhone} to be invalid`);
    if (!res.valid) {
      assertEqual(res.firstInvalidField, 'ownerPhone');
      assertTrue(Boolean(res.errors.ownerPhone), `Expected ownerPhone error for ${invalidPhone}`);
    }
  }
});

test('pincode rejects invalid values and accepts exactly 6 digits', () => {
  const valid = validatePropertyForm({
    name: 'Maple House',
    pincode: '110001',
  });
  assertEqual(valid.valid, true);

  for (const invalidPin of ['', '12345', '1234567', '56000a', '56 001']) {
    const res = validatePropertyForm({
      name: 'Maple House',
      pincode: invalidPin,
    });
    assertEqual(res.valid, false, `Expected pincode "${invalidPin}" to be invalid`);
    if (!res.valid) {
      assertEqual(res.firstInvalidField, 'pincode');
      assertTrue(Boolean(res.errors.pincode), `Expected pincode error for "${invalidPin}"`);
    }
  }
});

test('property type validation permits only PG, Flat, House, or empty', () => {
  assertTrue(isValidPropertyType('PG'), 'PG should be valid');
  assertTrue(isValidPropertyType('Flat'), 'Flat should be valid');
  assertTrue(isValidPropertyType('House'), 'House should be valid');
  assertEqual(isValidPropertyType('Hostel'), false);
  assertEqual(isValidPropertyType('Villa'), false);
  assertEqual(isValidPropertyType(''), false);

  const invalidType = validatePropertyForm({
    name: 'Oakwood',
    type: 'Hostel',
    pincode: '560001',
  });
  assertEqual(invalidType.valid, false);
  if (!invalidType.valid) {
    assertEqual(invalidType.firstInvalidField, 'type');
    assertTrue(Boolean(invalidType.errors.type), 'Expected property type error');
  }
});

test('form submittability checks required fields and full form validity', () => {
  assertEqual(areRequiredPropertyFieldsValid({ name: '', pincode: '' }), false);
  assertEqual(areRequiredPropertyFieldsValid({ name: 'PG One', pincode: '5600' }), false);
  assertEqual(areRequiredPropertyFieldsValid({ name: 'PG One', pincode: '560001' }), true);

  assertEqual(
    isPropertyFormSubmittable({ name: 'PG One', pincode: '560001' }),
    true
  );
  assertEqual(
    isPropertyFormSubmittable({ name: 'PG One', ownerPhone: '12345', pincode: '560001' }),
    false
  );
  assertEqual(
    isPropertyFormSubmittable({
      name: 'PG One',
      ownerName: 'Owner A',
      ownerPhone: '9876543210',
      type: 'Flat',
      pincode: '560001',
    }),
    true
  );
});

test('formatPropertySubtitle handles new and legacy properties without undefined text', () => {
  assertEqual(
    formatPropertySubtitle({ type: 'PG', area: 'Sample Layout', city: 'Bengaluru' }),
    'PG · Sample Layout, Bengaluru'
  );
  assertEqual(
    formatPropertySubtitle({ type: 'Flat', pincode: '560001' }),
    'Flat · 560001'
  );
  assertEqual(
    formatPropertySubtitle({ pincode: '560001' }),
    '560001'
  );
  assertEqual(
    formatPropertySubtitle({ ownerName: 'Ramesh' }),
    'Ramesh'
  );
  assertEqual(formatPropertySubtitle({}), 'Property');
});

let passed = 0;
for (const tc of tests) {
  tc.run();
  passed += 1;
}
console.log(`property-form.test.ts: ${passed}/${tests.length} passed`);
