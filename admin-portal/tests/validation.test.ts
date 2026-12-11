import assert from 'node:assert/strict';
import test from 'node:test';

import {
  businessFilterSchema,
  normalizeOptionalQueryParam,
  paginationSchema,
  pendingRegistrationFilterSchema,
  searchTextSchema,
  subscriptionFilterSchema,
  subscriptionPaymentFilterSchema,
  uuidSchema,
} from '@/lib/validation/admin-queries';
import {
  addPropertyToBusinessSchema,
  cancelPendingOwnerSchema,
  createBusinessWithOwnerSchema,
  indianOwnerPhoneSchema,
  indianPinCodeSchema,
  markOnboardingSentSchema,
  normalizeIndianPhoneStrict,
  updateBusinessStatusSchema,
} from '@/lib/validation/business-actions';

const VALID_UUID = '11111111-1111-4111-8111-111111111111';

test('searchTextSchema trims, converts blank/null/undefined to null, and rejects control characters or oversize queries', () => {
  assert.equal(searchTextSchema.parse('   BinRo Residency   '), 'BinRo Residency');
  assert.equal(searchTextSchema.parse('   '), null);
  assert.equal(searchTextSchema.parse(undefined), null);
  assert.equal(searchTextSchema.parse(null), null);

  assert.throws(() => searchTextSchema.parse(123));
  assert.throws(() => searchTextSchema.parse('a'.repeat(121)), /120 characters/);
  assert.throws(() => searchTextSchema.parse('test\u0000drop'), /disallowed/);
  assert.throws(() => searchTextSchema.parse('line1\nline2'), /disallowed/);
});

test('uuidSchema accepts valid UUIDs and rejects malformed or injected values', () => {
  assert.equal(uuidSchema.parse(VALID_UUID), VALID_UUID);
  assert.throws(() => uuidSchema.parse('not-a-uuid'));
  assert.throws(() => uuidSchema.parse(`${VALID_UUID}; DROP TABLE businesses;`));
  assert.throws(() => uuidSchema.parse(''));
});

test('paginationSchema enforces defaults and bounds (1..200 limit, 0..100000 offset)', () => {
  assert.deepEqual(paginationSchema.parse({}), { limit: 50, offset: 0 });
  assert.deepEqual(paginationSchema.parse({ limit: null, offset: null }), {
    limit: 50,
    offset: 0,
  });
  assert.deepEqual(paginationSchema.parse({ limit: '25', offset: '100' }), {
    limit: 25,
    offset: 100,
  });

  assert.throws(() => paginationSchema.parse({ limit: 0 }));
  assert.throws(() => paginationSchema.parse({ limit: 201 }));
  assert.throws(() => paginationSchema.parse({ offset: -1 }));
  assert.throws(() => paginationSchema.parse({ offset: 100001 }));
  assert.throws(() => paginationSchema.parse({ limit: 12.5 }));
});

test('directory filter schemas accept only supported statuses and allow re-parsing defaults with null fields', () => {
  for (const status of ['pending_owner', 'active', 'suspended', 'archived']) {
    const parsed = businessFilterSchema.parse({ status, limit: 25, offset: 0 });
    assert.equal(parsed.status, status);
  }
  assert.deepEqual(
    businessFilterSchema.parse(businessFilterSchema.parse({})),
    { search: null, status: null, limit: 50, offset: 0 },
  );
  assert.throws(() => businessFilterSchema.parse({ status: 'deleted' }));

  for (const status of [
    'pending_verification',
    'onboarding_sent',
    'verified',
    'accepted',
    'rejected',
    'cancelled',
  ]) {
    const parsed = pendingRegistrationFilterSchema.parse({ status });
    assert.equal(parsed.status, status);
  }
  assert.deepEqual(
    pendingRegistrationFilterSchema.parse(
      pendingRegistrationFilterSchema.parse({}),
    ),
    { search: null, status: null, limit: 50, offset: 0 },
  );
  assert.throws(() => pendingRegistrationFilterSchema.parse({ status: 'claimed' }));

  const emptyParams = new URLSearchParams('');
  assert.deepEqual(
    subscriptionFilterSchema.parse({
      businessId: normalizeOptionalQueryParam(emptyParams.get('businessId')),
      status: normalizeOptionalQueryParam(emptyParams.get('status')),
      limit: emptyParams.get('limit'),
      offset: emptyParams.get('offset'),
    }),
    { businessId: null, status: null, limit: 50, offset: 0 },
  );
  assert.deepEqual(
    subscriptionPaymentFilterSchema.parse({
      verificationStatus: normalizeOptionalQueryParam(
        emptyParams.get('verificationStatus'),
      ),
      businessId: normalizeOptionalQueryParam(emptyParams.get('businessId')),
      subscriptionId: normalizeOptionalQueryParam(
        emptyParams.get('subscriptionId'),
      ),
      limit: emptyParams.get('limit'),
      offset: emptyParams.get('offset'),
    }),
    {
      verificationStatus: null,
      businessId: null,
      subscriptionId: null,
      limit: 50,
      offset: 0,
    },
  );
});

test('normalizeIndianPhoneStrict and indianOwnerPhoneSchema normalize valid numbers and reject truncation or non-Indian numbers', () => {
  assert.equal(normalizeIndianPhoneStrict('9876543210'), '+919876543210');
  assert.equal(normalizeIndianPhoneStrict('+91 98765-43210'), '+919876543210');
  assert.equal(normalizeIndianPhoneStrict('91 61234 56789'), '+916123456789');

  assert.equal(normalizeIndianPhoneStrict('5876543210'), null);
  assert.equal(normalizeIndianPhoneStrict('987654321'), null);
  assert.equal(normalizeIndianPhoneStrict('987654321012'), null);
  assert.equal(normalizeIndianPhoneStrict('+14155552671'), null);
  assert.equal(normalizeIndianPhoneStrict('98765abcde'), null);
  assert.equal(normalizeIndianPhoneStrict('9876543210\u0000'), null);

  assert.equal(indianOwnerPhoneSchema.parse(' 98765 43210 '), '+919876543210');
  assert.throws(() => indianOwnerPhoneSchema.parse('98765432101'));
  assert.throws(() => indianOwnerPhoneSchema.parse('1234567890'));
});

test('indianPinCodeSchema validates strict 6-digit Indian PIN codes', () => {
  assert.equal(indianPinCodeSchema.parse(' 560001 '), '560001');
  assert.throws(() => indianPinCodeSchema.parse('060001'));
  assert.throws(() => indianPinCodeSchema.parse('56001'));
  assert.throws(() => indianPinCodeSchema.parse('56000A'));
});

test('createBusinessWithOwnerSchema enforces authorization checkbox, required fields, and normalizes fields', () => {
  const validPayload = {
    businessName: '  Shanti PG Holdings  ',
    legalName: '   ',
    propertyName: 'Shanti Residency',
    addressLine: '42 MG Road',
    locality: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560038',
    pendingOwnerPhone: '98765 43210',
    pendingOwnerName: 'Ramesh Rao',
    notes: 'Referred by field team',
    authorizedContactEntry: true,
  };

  const parsed = createBusinessWithOwnerSchema.parse(validPayload);
  assert.equal(parsed.businessName, 'Shanti PG Holdings');
  assert.equal(parsed.legalName, null);
  assert.equal(parsed.pendingOwnerPhone, '+919876543210');
  assert.equal(parsed.authorizedContactEntry, true);

  assert.throws(
    () =>
      createBusinessWithOwnerSchema.parse({
        ...validPayload,
        authorizedContactEntry: false,
      }),
    /authorized/,
  );

  assert.throws(
    () =>
      createBusinessWithOwnerSchema.parse({
        ...validPayload,
        businessName: '   ',
      }),
    /Business name is required/,
  );
});

test('cancellation, onboarding channel, add-property, and destructive status update schemas enforce safety constraints', () => {
  assert.deepEqual(
    markOnboardingSentSchema.parse({
      registrationId: VALID_UUID,
      channel: 'whatsapp_link',
    }),
    { registrationId: VALID_UUID, channel: 'whatsapp_link' },
  );
  assert.throws(() =>
    markOnboardingSentSchema.parse({
      registrationId: VALID_UUID,
      channel: 'telegram',
    }),
  );

  assert.throws(
    () =>
      cancelPendingOwnerSchema.parse({
        registrationId: VALID_UUID,
        reason: 'Owner withdrew',
        confirmed: false,
      }),
    /confirmation is required/i,
  );
  assert.equal(
    cancelPendingOwnerSchema.parse({
      registrationId: VALID_UUID,
      reason: '  Duplicate submission  ',
      confirmed: true,
    }).reason,
    'Duplicate submission',
  );

  assert.throws(
    () =>
      updateBusinessStatusSchema.parse({
        businessId: VALID_UUID,
        newStatus: 'suspended',
        reason: 'no',
        confirmed: true,
      }),
    /at least 3 characters/,
  );
  assert.throws(
    () =>
      updateBusinessStatusSchema.parse({
        businessId: VALID_UUID,
        newStatus: 'archived',
        reason: '',
        confirmed: true,
      }),
    /at least 3 characters/,
  );
  assert.throws(
    () =>
      updateBusinessStatusSchema.parse({
        businessId: VALID_UUID,
        newStatus: 'active',
        reason: null,
        confirmed: false,
      }),
    /confirmation is required/i,
  );

  const activeParsed = updateBusinessStatusSchema.parse({
    businessId: VALID_UUID,
    newStatus: 'active',
    reason: null,
    confirmed: true,
  });
  assert.equal(activeParsed.newStatus, 'active');

  const propParsed = addPropertyToBusinessSchema.parse({
    businessId: VALID_UUID,
    propertyName: 'North Block',
    addressLine: '12 Park Street',
    locality: '',
    city: 'Pune',
    state: 'Maharashtra',
    postalCode: '411001',
  });
  assert.equal(propParsed.locality, null);
});
