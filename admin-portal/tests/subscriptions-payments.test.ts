import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createSubscription,
  getSubscriptionDetailById,
  recordSubscriptionPayment,
  rejectOrReverseSubscriptionPayment,
  updateSubscriptionStatus,
  verifySubscriptionPayment,
} from '@/lib/admin/rpc';
import {
  executeCreateSubscription,
  executeRecordSubscriptionPayment,
  executeRejectOrReversePayment,
  executeUpdateSubscriptionStatus,
  executeVerifySubscriptionPayment,
} from '@/lib/admin/subscription-mutations';
import { formatINRFromPaise } from '@/lib/format';
import {
  subscriptionFilterSchema,
  subscriptionPaymentFilterSchema,
} from '@/lib/validation/admin-queries';
import {
  createSubscriptionSchema,
  isValidIsoDateString,
  isoDateSchema,
  optionalIsoDateSchema,
  parseRupeesToPaise,
  recordSubscriptionPaymentSchema,
  rejectOrReversePaymentSchema,
  updateSubscriptionStatusSchema,
  verifySubscriptionPaymentSchema,
} from '@/lib/validation/subscription-actions';
import type { VerifiedPlatformAdmin } from '@/types/admin';

const BIZ_ID = '11111111-1111-4111-8111-111111111111';
const SUB_ID = '22222222-2222-4222-8222-222222222222';
const PAY_ID = '33333333-3333-4333-8333-333333333333';
const SERVER_ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SPOOFED_ADMIN_ID = '99999999-9999-4999-8999-999999999999';

const VERIFIED_ADMIN: VerifiedPlatformAdmin = {
  id: SERVER_ADMIN_ID,
  authUserId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  displayName: 'Priya Sharma',
  role: 'platform_admin',
  status: 'active',
};

test('subscriptionFilterSchema and subscriptionPaymentFilterSchema enforce valid statuses, UUIDs, and bounds', () => {
  for (const status of [
    'pending',
    'trial',
    'active',
    'expired',
    'suspended',
    'cancelled',
  ]) {
    const parsed = subscriptionFilterSchema.parse({
      businessId: BIZ_ID,
      status,
      limit: 25,
      offset: 0,
    });
    assert.equal(parsed.businessId, BIZ_ID);
    assert.equal(parsed.status, status);
  }
  assert.throws(() => subscriptionFilterSchema.parse({ status: 'paused' }));
  assert.throws(() => subscriptionFilterSchema.parse({ businessId: 'bad-id' }));

  for (const verificationStatus of [
    'recorded',
    'pending_verification',
    'verified',
    'rejected',
    'reversed',
    'refunded',
  ]) {
    const parsed = subscriptionPaymentFilterSchema.parse({
      verificationStatus,
      businessId: BIZ_ID,
      subscriptionId: SUB_ID,
      limit: 100,
      offset: 50,
    });
    assert.equal(parsed.verificationStatus, verificationStatus);
  }
  assert.throws(() =>
    subscriptionPaymentFilterSchema.parse({ verificationStatus: 'settled' }),
  );
  assert.throws(() =>
    subscriptionPaymentFilterSchema.parse({ subscriptionId: 'not-uuid' }),
  );
});

test('formatINRFromPaise formats integer and fractional Indian currency values accurately', () => {
  assert.equal(formatINRFromPaise(0), '₹0');
  assert.equal(formatINRFromPaise(99900), '₹999');
  assert.equal(formatINRFromPaise(999900), '₹9,999');
  assert.equal(formatINRFromPaise(12345600), '₹1,23,456');
  assert.equal(formatINRFromPaise(99950), '₹999.50');
});

test('ISO calendar date validation rejects impossible calendar dates and malformed strings', () => {
  assert.equal(isValidIsoDateString('2026-12-10'), true);
  assert.equal(isValidIsoDateString('2024-02-29'), true);
  assert.equal(isValidIsoDateString('2025-02-29'), false);
  assert.equal(isValidIsoDateString('2026-04-31'), false);
  assert.equal(isValidIsoDateString('10-12-2026'), false);

  assert.equal(isoDateSchema.parse(' 2026-12-10 '), '2026-12-10');
  assert.throws(() => isoDateSchema.parse('2026-02-30'));
  assert.equal(optionalIsoDateSchema.parse('  '), null);
  assert.throws(() => optionalIsoDateSchema.parse('2026-13-01'));
});

test('createSubscriptionSchema validates date ranges, complimentary trials, and direct active grants', () => {
  const trial = createSubscriptionSchema.parse({
    businessId: BIZ_ID,
    planCode: 'trial_14d',
    status: 'trial',
    startDate: '2026-12-10',
    endDate: '2026-12-24',
    trialDays: '14',
    isComplimentaryTrial: true,
    notes: 'Approved onboarding trial',
    confirmed: true,
  });
  assert.equal(trial.trialDays, 14);
  assert.equal(trial.isComplimentaryTrial, true);

  assert.throws(
    () =>
      createSubscriptionSchema.parse({
        businessId: BIZ_ID,
        planCode: 'starter_monthly',
        status: 'active',
        startDate: '2026-12-20',
        endDate: '2026-12-10',
        isComplimentaryTrial: false,
        notes: 'Valid audit note',
        confirmed: true,
      }),
    /End date cannot be earlier than start date/,
  );

  assert.throws(
    () =>
      createSubscriptionSchema.parse({
        businessId: BIZ_ID,
        planCode: 'trial_14d',
        status: 'trial',
        isComplimentaryTrial: false,
        notes: 'Approved trial',
        confirmed: true,
      }),
    /complimentary trial/i,
  );

  assert.throws(
    () =>
      createSubscriptionSchema.parse({
        businessId: BIZ_ID,
        planCode: 'trial_14d',
        status: 'trial',
        trialDays: 400,
        isComplimentaryTrial: true,
        notes: 'Approved trial',
        confirmed: true,
      }),
    /between 1 and 365/,
  );

  assert.throws(
    () =>
      createSubscriptionSchema.parse({
        businessId: BIZ_ID,
        planCode: 'starter_monthly',
        status: 'active',
        isComplimentaryTrial: true,
        notes: 'Direct grant',
        confirmed: true,
      }),
    /cannot be flagged as complimentary trials/,
  );
});

test('payment amount, reference handling, verification, rejection, and reversal schemas enforce strict rules', () => {
  assert.equal(parseRupeesToPaise('999'), 99900);
  assert.equal(parseRupeesToPaise('1,499.50'), 149950);
  assert.equal(parseRupeesToPaise('0'), null);
  assert.equal(parseRupeesToPaise('-50'), null);
  assert.equal(parseRupeesToPaise('99.999'), null);
  assert.equal(parseRupeesToPaise('1e4'), null);

  const payment = recordSubscriptionPaymentSchema.parse({
    subscriptionId: SUB_ID,
    amountPaise: '999.00',
    paymentDate: '2026-12-10',
    paymentMethod: 'upi',
    transactionReference: '  ',
    provider: '',
    providerPaymentRef: '',
    verificationStatus: 'pending_verification',
    notes: 'Owner sent screenshot on WhatsApp',
  });
  assert.equal(payment.amountPaise, 99900);
  assert.equal(payment.transactionReference, null);

  assert.throws(() =>
    recordSubscriptionPaymentSchema.parse({
      subscriptionId: SUB_ID,
      amountPaise: '999',
      paymentDate: '2026-12-10',
      paymentMethod: 'upi',
      verificationStatus: 'verified',
    }),
  );

  assert.throws(
    () =>
      recordSubscriptionPaymentSchema.parse({
        subscriptionId: SUB_ID,
        amountPaise: '999',
        paymentDate: '2026-12-10',
        paymentMethod: 'razorpay',
        providerPaymentRef: 'pay_12345',
        verificationStatus: 'pending_verification',
      }),
    /Specify the payment provider/,
  );

  assert.throws(
    () =>
      verifySubscriptionPaymentSchema.parse({
        paymentId: PAY_ID,
        activateSubscription: true,
        confirmed: false,
      }),
    /independently verified/,
  );

  assert.throws(
    () =>
      rejectOrReversePaymentSchema.parse({
        paymentId: PAY_ID,
        newStatus: 'rejected',
        reason: 'no',
        confirmed: true,
      }),
    /at least 3 characters/,
  );

  assert.throws(
    () =>
      rejectOrReversePaymentSchema.parse({
        paymentId: PAY_ID,
        newStatus: 'reversed',
        reason: 'Bank reversal returned',
        confirmed: false,
      }),
    /confirmation is required/i,
  );

  const reversed = rejectOrReversePaymentSchema.parse({
    paymentId: PAY_ID,
    newStatus: 'reversed',
    reason: 'Chargeback received from bank',
    confirmed: true,
  });
  assert.equal(reversed.newStatus, 'reversed');

  assert.throws(
    () =>
      updateSubscriptionStatusSchema.parse({
        subscriptionId: SUB_ID,
        newStatus: 'suspended',
        reason: 'ok',
        confirmed: true,
      }),
    /at least 3 characters/,
  );
});

test('unauthorized callers are rejected across all Stage 15D mutation executors before RPC calls run', async () => {
  let called = false;
  const failIfCalled = async () => {
    called = true;
    throw new Error('Must not execute RPC when unauthorized');
  };

  const unauth = async () => ({
    ok: false as const,
    status: 401 as const,
    error: 'Authentication required.',
  });
  const forbidden = async () => ({
    ok: false as const,
    status: 403 as const,
    error: 'Active platform administrator authorization is required.',
  });

  for (const authorize of [unauth, forbidden]) {
    const r1 = await executeCreateSubscription(
      {
        businessId: BIZ_ID,
        planCode: 'trial_14d',
        status: 'trial',
        isComplimentaryTrial: true,
        notes: 'Trial grant',
        confirmed: true,
      },
      { authorize, createSubscription: failIfCalled },
    );
    assert.equal(r1.ok, false);

    const r2 = await executeUpdateSubscriptionStatus(
      {
        subscriptionId: SUB_ID,
        newStatus: 'suspended',
        reason: 'Non-payment hold',
        confirmed: true,
      },
      { authorize, updateSubscriptionStatus: failIfCalled },
    );
    assert.equal(r2.ok, false);

    const r3 = await executeRecordSubscriptionPayment(
      {
        subscriptionId: SUB_ID,
        amountPaise: '999',
        paymentDate: '2026-12-10',
        paymentMethod: 'upi',
        verificationStatus: 'pending_verification',
      },
      { authorize, recordPayment: failIfCalled },
    );
    assert.equal(r3.ok, false);

    const r4 = await executeVerifySubscriptionPayment(
      {
        paymentId: PAY_ID,
        activateSubscription: true,
        confirmed: true,
      },
      { authorize, verifyPayment: failIfCalled },
    );
    assert.equal(r4.ok, false);

    const r5 = await executeRejectOrReversePayment(
      {
        paymentId: PAY_ID,
        newStatus: 'reversed',
        reason: 'Bank chargeback',
        confirmed: true,
      },
      { authorize, rejectOrReversePayment: failIfCalled },
    );
    assert.equal(r5.ok, false);
  }

  assert.equal(called, false);
});

test('Stage 15D mutation executors and RPC wrappers derive p_admin_id strictly on server', async () => {
  const capturedExecAdminIds: string[] = [];
  const resExec = await executeVerifySubscriptionPayment(
    {
      p_admin_id: SPOOFED_ADMIN_ID,
      adminId: SPOOFED_ADMIN_ID,
      paymentId: PAY_ID,
      activateSubscription: true,
      confirmed: true,
    },
    {
      authorize: async () => ({ ok: true, admin: VERIFIED_ADMIN }),
      verifyPayment: async (admin) => {
        capturedExecAdminIds.push(admin.id);
        return {
          payment_id: PAY_ID,
          verification_status: 'verified',
          verified_at: '2026-12-10T10:00:00Z',
          subscription_id: SUB_ID,
          subscription_status: 'active',
          subscription_end_date: '2027-01-09',
        };
      },
    },
  );
  assert.equal(resExec.ok, true);
  assert.deepEqual(capturedExecAdminIds, [SERVER_ADMIN_ID]);

  const prevEnv = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  const prevFetch = globalThis.fetch;

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:59999';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-secret';

  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const body = JSON.parse(
      typeof init?.body === 'string' ? init.body : '{}',
    ) as Record<string, unknown>;
    calls.push({ url, body });

    if (url.endsWith('/admin_list_subscriptions')) {
      return new Response(
        JSON.stringify([
          {
            id: SUB_ID,
            business_id: BIZ_ID,
            business_name: 'Lotus PG',
            business_status: 'active',
            property_id: null,
            property_name: null,
            plan_id: '44444444-4444-4444-8444-444444444444',
            plan_code: 'starter_monthly',
            plan_name: 'Starter Monthly (INR)',
            price_paise: 99900,
            status: 'pending',
            effective_status: 'pending',
            is_effectively_expired: false,
            start_date: null,
            end_date: null,
            trial_starts_at: null,
            trial_ends_at: null,
            is_complimentary_trial: false,
            notes: null,
            created_by_admin_id: SERVER_ADMIN_ID,
            updated_by_admin_id: SERVER_ADMIN_ID,
            created_at: '2026-12-10T09:00:00Z',
            updated_at: '2026-12-10T09:00:00Z',
            total_count: 1,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response(
      JSON.stringify({
        subscription_id: SUB_ID,
        business_id: BIZ_ID,
        plan_code: 'trial_14d',
        status: 'trial',
        start_date: '2026-12-10',
        end_date: '2026-12-24',
        trial_ends_at: '2026-12-24T00:00:00Z',
        previous_status: 'pending',
        new_status: 'reversed',
        payment_id: PAY_ID,
        amount_paise: 99900,
        verification_status: 'pending_verification',
        verified_at: '2026-12-10T10:00:00Z',
        subscription_status: 'active',
        subscription_end_date: '2027-01-09',
        reason: 'Bank chargeback',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    await createSubscription(VERIFIED_ADMIN, {
      businessId: BIZ_ID,
      planCode: 'trial_14d',
      status: 'trial',
      startDate: null,
      endDate: null,
      trialDays: 14,
      isComplimentaryTrial: true,
      notes: 'Onboarding trial',
      confirmed: true,
    });

    await updateSubscriptionStatus(VERIFIED_ADMIN, {
      subscriptionId: SUB_ID,
      newStatus: 'suspended',
      endDate: null,
      reason: 'Compliance review',
      confirmed: true,
    });

    await recordSubscriptionPayment(VERIFIED_ADMIN, {
      subscriptionId: SUB_ID,
      amountPaise: 99900,
      paymentDate: '2026-12-10',
      paymentMethod: 'upi',
      transactionReference: null,
      provider: null,
      providerPaymentRef: null,
      verificationStatus: 'pending_verification',
      notes: null,
    });

    await verifySubscriptionPayment(VERIFIED_ADMIN, {
      paymentId: PAY_ID,
      activateSubscription: true,
      extendFromDate: null,
      notes: 'Verified in bank statement',
      confirmed: true,
    });

    await rejectOrReverseSubscriptionPayment(VERIFIED_ADMIN, {
      paymentId: PAY_ID,
      newStatus: 'reversed',
      reason: 'Bank chargeback',
      confirmed: true,
    });

    const detail = await getSubscriptionDetailById(VERIFIED_ADMIN, SUB_ID, BIZ_ID);
    assert.equal(detail?.id, SUB_ID);

    assert.equal(calls.length, 6);
    for (const call of calls) {
      assert.equal(call.body.p_admin_id, SERVER_ADMIN_ID);
    }
    assert.ok(calls[0]!.url.endsWith('/admin_create_subscription'));
    assert.ok(calls[1]!.url.endsWith('/admin_update_subscription_status'));
    assert.ok(calls[2]!.url.endsWith('/admin_record_subscription_payment'));
    assert.ok(calls[3]!.url.endsWith('/admin_verify_subscription_payment'));
    assert.ok(
      calls[4]!.url.endsWith('/admin_reject_or_reverse_subscription_payment'),
    );
    assert.ok(calls[5]!.url.endsWith('/admin_list_subscriptions'));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevEnv.url;
    if (prevEnv.anon === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevEnv.anon;
    if (prevEnv.service === undefined)
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevEnv.service;
  }
});
