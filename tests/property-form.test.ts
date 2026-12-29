import {
  MAX_AREA_LENGTH,
  MAX_CITY_NAME_LENGTH,
  MAX_FULL_ADDRESS_LENGTH,
  MAX_OWNER_NAME_LENGTH,
  MAX_PROPERTY_NAME_LENGTH,
  PROPERTY_FORM_FIELD_ORDER,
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

const VALID_KERALA_PROPERTY = {
  type: 'PG' as const,
  stateCode: '32',
  city: 'Kochi',
  pincode: '682025',
};

test('PROPERTY_TYPE_OPTIONS contains strictly PG, Flat, and House', () => {
  assertDeepEqual(PROPERTY_TYPE_OPTIONS, ['PG', 'Flat', 'House']);
});

test('PROPERTY_FORM_FIELD_ORDER matches exact modal order', () => {
  assertDeepEqual(PROPERTY_FORM_FIELD_ORDER, [
    'name',
    'ownerName',
    'ownerPhone',
    'type',
    'country',
    'state',
    'city',
    'area',
    'pincode',
    'fullAddress',
  ]);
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

test('empty required fields fail validation in field order including Property Type', () => {
  const result = validatePropertyForm({
    name: '   ',
    type: null,
    stateCode: '',
    city: '',
    pincode: '   ',
  });
  assertEqual(result.valid, false);
  if (!result.valid) {
    assertEqual(result.firstInvalidField, 'name');
    assertEqual(result.errors.name, 'Enter a property name.');
    assertEqual(result.errors.type, 'Select a property type.');
    assertEqual(result.errors.state, 'Select a state.');
    assertEqual(result.errors.city, 'Select a city or town.');
    assertEqual(result.errors.pincode, 'Enter a valid 6-digit pincode.');
    assertEqual(result.errors.ownerName, undefined);
    assertEqual(result.errors.ownerPhone, undefined);
    assertEqual(result.errors.country, undefined);
    assertEqual(result.errors.area, undefined);
    assertEqual(result.errors.fullAddress, undefined);
  }
});

test('Property Type is required and rejects missing or invalid values', () => {
  assertTrue(isValidPropertyType('PG'), 'PG should be valid');
  assertTrue(isValidPropertyType('Flat'), 'Flat should be valid');
  assertTrue(isValidPropertyType('House'), 'House should be valid');
  assertEqual(isValidPropertyType('Hostel'), false);
  assertEqual(isValidPropertyType('Villa'), false);
  assertEqual(isValidPropertyType(''), false);

  const missingType = validatePropertyForm({
    name: 'Oakwood',
    type: null,
    stateCode: '32',
    city: 'Kochi',
    pincode: '682025',
  });
  assertEqual(missingType.valid, false);
  if (!missingType.valid) {
    assertEqual(missingType.firstInvalidField, 'type');
    assertEqual(missingType.errors.type, 'Select a property type.');
  }

  const invalidType = validatePropertyForm({
    name: 'Oakwood',
    type: 'Hostel',
    stateCode: '32',
    city: 'Kochi',
    pincode: '682025',
  });
  assertEqual(invalidType.valid, false);
  if (!invalidType.valid) {
    assertEqual(invalidType.firstInvalidField, 'type');
    assertTrue(Boolean(invalidType.errors.type), 'Expected property type error');
  }
});

test('Country is required when explicitly empty and always normalizes to India / IN', () => {
  const emptyCountry = validatePropertyForm({
    name: 'Green View PG',
    country: '',
    countryCode: '',
    ...VALID_KERALA_PROPERTY,
  });
  assertEqual(emptyCountry.valid, false);
  if (!emptyCountry.valid) {
    assertEqual(emptyCountry.firstInvalidField, 'country');
    assertEqual(emptyCountry.errors.country, 'Country is required.');
  }

  const normalized = validatePropertyForm({
    name: '  Green View PG  ',
    country: 'United States',
    countryCode: 'US',
    ...VALID_KERALA_PROPERTY,
    city: '  kochi ',
    area: '  Palarivattom  ',
    fullAddress: '  Near Metro Pillar 540, Palarivattom  ',
  });
  assertEqual(normalized.valid, true);
  if (normalized.valid) {
    assertEqual(normalized.value.name, 'Green View PG');
    assertEqual(normalized.value.type, 'PG');
    assertEqual(normalized.value.country, 'India');
    assertEqual(normalized.value.countryCode, 'IN');
    assertEqual(normalized.value.state, 'Kerala');
    assertEqual(normalized.value.stateCode, '32');
    assertEqual(normalized.value.city, 'Kochi');
    assertEqual(normalized.value.area, 'Palarivattom');
    assertEqual(normalized.value.pincode, '682025');
    assertEqual(normalized.value.fullAddress, 'Near Metro Pillar 540, Palarivattom');
  }
});

test('character limits are strictly enforced across all bounded text fields', () => {
  assertEqual(MAX_PROPERTY_NAME_LENGTH, 100);
  assertEqual(MAX_OWNER_NAME_LENGTH, 100);
  assertEqual(MAX_AREA_LENGTH, 100);
  assertEqual(MAX_CITY_NAME_LENGTH, 80);
  assertEqual(MAX_FULL_ADDRESS_LENGTH, 300);

  assertEqual(
    validatePropertyForm({
      name: 'A'.repeat(MAX_PROPERTY_NAME_LENGTH),
      ...VALID_KERALA_PROPERTY,
    }).valid,
    true
  );
  const nameTooLong = validatePropertyForm({
    name: 'A'.repeat(MAX_PROPERTY_NAME_LENGTH + 1),
    ...VALID_KERALA_PROPERTY,
  });
  assertEqual(nameTooLong.valid, false);
  if (!nameTooLong.valid) {
    assertEqual(nameTooLong.firstInvalidField, 'name');
  }

  const ownerTooLong = validatePropertyForm({
    name: 'Sunrise Stay',
    ownerName: 'B'.repeat(MAX_OWNER_NAME_LENGTH + 1),
    ...VALID_KERALA_PROPERTY,
  });
  assertEqual(ownerTooLong.valid, false);
  if (!ownerTooLong.valid) {
    assertEqual(ownerTooLong.firstInvalidField, 'ownerName');
  }

  const areaTooLong = validatePropertyForm({
    name: 'Harbor View',
    ...VALID_KERALA_PROPERTY,
    area: 'C'.repeat(MAX_AREA_LENGTH + 1),
  });
  assertEqual(areaTooLong.valid, false);
  if (!areaTooLong.valid) {
    assertEqual(areaTooLong.firstInvalidField, 'area');
  }

  const manualCityTooLong = validatePropertyForm({
    name: 'Manual Town PG',
    ...VALID_KERALA_PROPERTY,
    city: 'T'.repeat(MAX_CITY_NAME_LENGTH + 1),
    isCustomCity: true,
  });
  assertEqual(manualCityTooLong.valid, false);
  if (!manualCityTooLong.valid) {
    assertEqual(manualCityTooLong.firstInvalidField, 'city');
  }

  const addressTooLong = validatePropertyForm({
    name: 'Harbor View',
    ...VALID_KERALA_PROPERTY,
    fullAddress: 'X'.repeat(MAX_FULL_ADDRESS_LENGTH + 1),
  });
  assertEqual(addressTooLong.valid, false);
  if (!addressTooLong.valid) {
    assertEqual(addressTooLong.firstInvalidField, 'fullAddress');
  }
});

test('optional owner fields allow empty/whitespace, common punctuation, and trim valid values', () => {
  const omitted = validatePropertyForm({
    name: 'Sunrise Stay',
    ownerName: '   ',
    ownerPhone: '',
    type: 'Flat',
    stateCode: '27',
    city: 'Pune',
    pincode: '411001',
  });
  assertEqual(omitted.valid, true);
  if (omitted.valid) {
    assertEqual(omitted.value.ownerName, undefined);
    assertEqual(omitted.value.ownerPhone, undefined);
    assertEqual(omitted.value.type, 'Flat');
  }

  const provided = validatePropertyForm({
    name: 'Sunrise Stay',
    ownerName: "  O'Connor-Kumar, Ramesh  ",
    ownerPhone: '9876543210',
    type: 'House',
    stateCode: '27',
    city: 'Pune',
    pincode: '411001',
  });
  assertEqual(provided.valid, true);
  if (provided.valid) {
    assertEqual(provided.value.ownerName, "O'Connor-Kumar, Ramesh");
    assertEqual(provided.value.ownerPhone, '9876543210');
    assertEqual(provided.value.type, 'House');
  }
});

test('owner phone rejects invalid formats and accepts Indian numbers starting 6-9', () => {
  for (const validPhone of ['6123456789', '7123456789', '8123456789', '9876543210']) {
    const res = validatePropertyForm({
      name: 'BinRo Residency',
      ownerPhone: validPhone,
      type: 'PG',
      stateCode: '29',
      city: 'Bengaluru',
      pincode: '560001',
    });
    assertEqual(res.valid, true, `Expected phone ${validPhone} to be valid`);
  }

  for (const invalidPhone of ['5123456789', '0123456789', '12345', '98765432101', '98765abcde']) {
    const res = validatePropertyForm({
      name: 'BinRo Residency',
      ownerPhone: invalidPhone,
      type: 'PG',
      stateCode: '29',
      city: 'Bengaluru',
      pincode: '560001',
    });
    assertEqual(res.valid, false, `Expected phone ${invalidPhone} to be invalid`);
    if (!res.valid) {
      assertEqual(res.firstInvalidField, 'ownerPhone');
      assertTrue(Boolean(res.errors.ownerPhone), `Expected ownerPhone error for ${invalidPhone}`);
    }
  }
});

test('state validation rejects missing or unrecognized state codes', () => {
  const missingState = validatePropertyForm({
    name: 'Oak Stay',
    type: 'PG',
    stateCode: '',
    city: 'Kochi',
    pincode: '682025',
  });
  assertEqual(missingState.valid, false);
  if (!missingState.valid) {
    assertEqual(missingState.firstInvalidField, 'state');
    assertEqual(missingState.errors.state, 'Select a state.');
  }

  const fakeState = validatePropertyForm({
    name: 'Oak Stay',
    type: 'PG',
    stateCode: '999',
    city: 'Kochi',
    pincode: '682025',
  });
  assertEqual(fakeState.valid, false);
  if (!fakeState.valid) {
    assertEqual(fakeState.firstInvalidField, 'state');
  }
});

test('city validation enforces state match for dropdown and handles Other manual input', () => {
  const missingCity = validatePropertyForm({
    name: 'No City PG',
    type: 'PG',
    stateCode: '32',
    city: '',
    pincode: '682025',
  });
  assertEqual(missingCity.valid, false);
  if (!missingCity.valid) {
    assertEqual(missingCity.firstInvalidField, 'city');
    assertEqual(missingCity.errors.city, 'Select a city or town.');
  }

  const wrongStateCity = validatePropertyForm({
    name: 'Cross State PG',
    type: 'PG',
    stateCode: '32',
    city: 'Bengaluru',
    isCustomCity: false,
    pincode: '682025',
  });
  assertEqual(wrongStateCity.valid, false);
  if (!wrongStateCity.valid) {
    assertEqual(wrongStateCity.firstInvalidField, 'city');
  }

  const literalOther = validatePropertyForm({
    name: 'Manual Town PG',
    type: 'PG',
    stateCode: '32',
    city: 'Other',
    isCustomCity: true,
    pincode: '682025',
  });
  assertEqual(literalOther.valid, false);
  if (!literalOther.valid) {
    assertEqual(literalOther.firstInvalidField, 'city');
  }

  const emptyManual = validatePropertyForm({
    name: 'Manual Town PG',
    type: 'PG',
    stateCode: '32',
    city: '   ',
    isCustomCity: true,
    pincode: '682025',
  });
  assertEqual(emptyManual.valid, false);
  if (!emptyManual.valid) {
    assertEqual(emptyManual.firstInvalidField, 'city');
    assertEqual(emptyManual.errors.city, 'Enter the city or town name.');
  }

  const punctManual = validatePropertyForm({
    name: 'Manual Town PG',
    type: 'PG',
    stateCode: '32',
    city: '---',
    isCustomCity: true,
    pincode: '682025',
  });
  assertEqual(punctManual.valid, false);

  const validManual = validatePropertyForm({
    name: 'Manual Town PG',
    type: 'PG',
    stateCode: '32',
    city: '  Kakkanad   Township  ',
    isCustomCity: true,
    pincode: '682030',
  });
  assertEqual(validManual.valid, true);
  if (validManual.valid) {
    assertEqual(validManual.value.city, 'Kakkanad Township');
    assertEqual(validManual.value.state, 'Kerala');
    assertEqual(validManual.value.stateCode, '32');
    assertEqual(validManual.value.country, 'India');
    assertEqual(validManual.value.countryCode, 'IN');
  }
});

test('pincode rejects invalid values and accepts exactly 6 digits', () => {
  const valid = validatePropertyForm({
    name: 'Maple House',
    type: 'House',
    stateCode: '7',
    city: 'New Delhi',
    pincode: '110001',
  });
  assertEqual(valid.valid, true);

  for (const invalidPin of ['', '12345', '1234567', '56000a', '56 001']) {
    const res = validatePropertyForm({
      name: 'Maple House',
      type: 'House',
      stateCode: '7',
      city: 'New Delhi',
      pincode: invalidPin,
    });
    assertEqual(res.valid, false, `Expected pincode "${invalidPin}" to be invalid`);
    if (!res.valid) {
      assertEqual(res.firstInvalidField, 'pincode');
      assertEqual(res.errors.pincode, 'Enter a valid 6-digit pincode.');
    }
  }
});

test('form submittability checks all required fields including Property Type and Country', () => {
  assertEqual(
    areRequiredPropertyFieldsValid({ name: '', type: null, stateCode: '', city: '', pincode: '' }),
    false
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: null,
      stateCode: '32',
      city: 'Kochi',
      pincode: '682025',
    }),
    false
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: 'PG',
      country: '',
      stateCode: '32',
      city: 'Kochi',
      pincode: '682025',
    }),
    false
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: 'PG',
      stateCode: '',
      city: 'Kochi',
      pincode: '682025',
    }),
    false
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: 'PG',
      stateCode: '32',
      city: '',
      pincode: '682025',
    }),
    false
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: 'PG',
      stateCode: '32',
      city: 'Kochi',
      pincode: '6820',
    }),
    false
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: 'PG',
      stateCode: '32',
      city: 'Kochi',
      pincode: '682025',
    }),
    true
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: 'PG',
      stateCode: '32',
      city: 'Other',
      isCustomCity: true,
      pincode: '682025',
    }),
    false
  );
  assertEqual(
    areRequiredPropertyFieldsValid({
      name: 'PG One',
      type: 'PG',
      stateCode: '32',
      city: 'Kakkanad',
      isCustomCity: true,
      pincode: '682030',
    }),
    true
  );

  assertEqual(
    isPropertyFormSubmittable({ name: 'PG One', ...VALID_KERALA_PROPERTY }),
    true
  );
  assertEqual(
    isPropertyFormSubmittable({
      name: 'PG One',
      ownerPhone: '12345',
      ...VALID_KERALA_PROPERTY,
    }),
    false
  );
  assertEqual(
    isPropertyFormSubmittable({
      name: 'PG One',
      ownerName: 'Owner A',
      ownerPhone: '9876543210',
      type: 'Flat',
      stateCode: '29',
      city: 'Bengaluru',
      area: 'Indiranagar',
      pincode: '560038',
      fullAddress: '100 Feet Road, Indiranagar',
    }),
    true
  );
});

test('formatPropertySubtitle handles new structured and legacy properties without undefined text', () => {
  assertEqual(
    formatPropertySubtitle({ type: 'PG', area: 'Sample Layout', city: 'Bengaluru' }),
    'PG · Sample Layout, Bengaluru'
  );
  assertEqual(
    formatPropertySubtitle({
      type: 'PG',
      area: 'Palarivattom',
      city: 'Kochi',
      state: 'Kerala',
      pincode: '682025',
    }),
    'PG · Palarivattom, Kochi, Kerala · 682025'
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
