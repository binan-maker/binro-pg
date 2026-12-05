/// <reference types="node" />
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import React from 'react';

import { SupabaseConfigurationError } from '@/lib/supabase/types';

import { classifyAndMapOnboardingError } from '../errors';
import { OnboardingProviderBase, useOnboarding } from '../onboarding-context-core';
import { createOnboardingController } from '../onboarding-controller';
import {
  parseCompleteOwnerOnboardingPayload,
  parseOwnerOnboardingStatusPayload,
} from '../repository';
import type {
  OnboardingRpcClientLike,
  OnboardingRpcResultLike,
  OwnerOnboardingFormInput,
} from '../types';
import {
  INDIAN_PIN_CODE_REGEX,
  createOnboardingPayloadSignature,
  validateOwnerOnboardingForm,
} from '../validation';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeValidForm(
  overrides: Partial<OwnerOnboardingFormInput> = {}
): OwnerOnboardingFormInput {
  return {
    fullName: 'Ramesh Kumar',
    propertyName: 'Sri Sai Residency PG',
    addressLine: '42, 7th Cross, 16th Main Road',
    locality: 'BTM Layout 2nd Stage',
    city: 'Bengaluru',
    state: 'Karnataka',
    postalCode: '560029',
    ...overrides,
  };
}

interface MockRpcOptions {
  statusImpl?: () => Promise<OnboardingRpcResultLike>;
  completeImpl?: (args: {
    p_full_name: string;
    p_property_name: string;
    p_address_line: string;
    p_locality?: string | null;
    p_city: string;
    p_state: string;
    p_postal_code: string;
    p_idempotency_key?: string | null;
  }) => Promise<OnboardingRpcResultLike>;
}

function createMockOnboardingRpc(options: MockRpcOptions = {}) {
  let statusCalls = 0;
  let completeCalls = 0;
  const completeArgsHistory: {
    p_full_name: string;
    p_property_name: string;
    p_address_line: string;
    p_locality?: string | null;
    p_city: string;
    p_state: string;
    p_postal_code: string;
    p_idempotency_key?: string | null;
  }[] = [];

  const client: OnboardingRpcClientLike = {
    rpc(
      fn: 'get_owner_onboarding_status' | 'complete_owner_onboarding',
      args?: {
        p_full_name: string;
        p_property_name: string;
        p_address_line: string;
        p_locality?: string | null;
        p_city: string;
        p_state: string;
        p_postal_code: string;
        p_idempotency_key?: string | null;
      }
    ) {
      if (fn === 'get_owner_onboarding_status') {
        statusCalls += 1;
        if (options.statusImpl) {
          return options.statusImpl();
        }
        return Promise.resolve({
          data: {
            user_id: 'owner-1',
            full_name: null,
            phone_e164: '+919876543210',
            onboarding_completed: false,
            owned_property_count: 0,
            active_warden_membership_count: 0,
            first_property_id: null,
            first_property_name: null,
          },
          error: null,
        });
      }

      completeCalls += 1;
      if (!args) {
        throw new Error('Missing RPC args');
      }
      completeArgsHistory.push(args);
      if (options.completeImpl) {
        return options.completeImpl(args);
      }

      return Promise.resolve({
        data: {
          user_id: 'owner-1',
          full_name: args.p_full_name,
          property_id: 'prop-1',
          property_name: args.p_property_name,
          city: args.p_city,
          state: args.p_state,
          postal_code: args.p_postal_code,
          country_code: 'IN',
          currency_code: 'INR',
          onboarding_completed: true,
          idempotent_replay: false,
        },
        error: null,
      });
    },
  };

  return {
    client,
    stats() {
      return {
        statusCalls,
        completeCalls,
        completeArgsHistory,
      };
    },
  };
}

describe('Stage 07E Form Validation & Normalization', () => {
  it('validates and trims valid owner + Indian property fields including optional locality', () => {
    const res = validateOwnerOnboardingForm(
      makeValidForm({
        fullName: '  Ramesh   Kumar  ',
        propertyName: '  Sri Sai   Residency PG ',
        addressLine: ' 42,  7th Cross  ',
        locality: '   ',
        city: ' Bengaluru ',
        state: ' Karnataka ',
        postalCode: ' 560029 ',
      })
    );

    assert.equal(res.isValid, true);
    if (res.isValid) {
      assert.deepEqual(res.payload, {
        fullName: 'Ramesh Kumar',
        propertyName: 'Sri Sai Residency PG',
        addressLine: '42, 7th Cross',
        locality: null,
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560029',
      });
    }
  });

  it('rejects empty required fields and invalid Indian PIN codes cleanly', () => {
    assert.equal(INDIAN_PIN_CODE_REGEX.test('560029'), true);
    assert.equal(INDIAN_PIN_CODE_REGEX.test('012345'), false);
    assert.equal(INDIAN_PIN_CODE_REGEX.test('56002'), false);
    assert.equal(INDIAN_PIN_CODE_REGEX.test('56002A'), false);

    const invalid = validateOwnerOnboardingForm({
      fullName: ' ',
      propertyName: 'A',
      addressLine: '12',
      locality: 'Koramangala',
      city: '',
      state: 'K',
      postalCode: '056002',
    });

    assert.equal(invalid.isValid, false);
    if (!invalid.isValid) {
      assert.ok(invalid.errors.fullName);
      assert.ok(invalid.errors.propertyName);
      assert.ok(invalid.errors.addressLine);
      assert.equal(invalid.errors.locality, undefined);
      assert.ok(invalid.errors.city);
      assert.ok(invalid.errors.state);
      assert.ok(invalid.errors.postalCode);
    }
  });

  it('produces distinct payload signatures when any field changes', () => {
    const a = validateOwnerOnboardingForm(makeValidForm());
    const b = validateOwnerOnboardingForm(makeValidForm({ postalCode: '560034' }));
    assert.equal(a.isValid && b.isValid, true);
    if (a.isValid && b.isValid) {
      assert.notEqual(
        createOnboardingPayloadSignature(a.payload),
        createOnboardingPayloadSignature(b.payload)
      );
    }
  });
});

describe('Stage 07E Error Classification & Payload Parsers', () => {
  it('distinguishes network, config, auth, validation, and already_completed errors without leaking secrets', () => {
    const net = classifyAndMapOnboardingError(
      new Error('Network request failed: internal-host.local'),
      'status'
    );
    assert.equal(net.category, 'network');
    assert.equal(net.message.includes('internal-host.local'), false);

    const cfg = classifyAndMapOnboardingError(
      new SupabaseConfigurationError('missing EXPO_PUBLIC_SUPABASE_URL', []),
      'status'
    );
    assert.equal(cfg.category, 'config');

    const missingFn = classifyAndMapOnboardingError(
      { code: 'PGRST202', message: 'Could not find the function public.get_owner_onboarding_status' },
      'status'
    );
    assert.equal(missingFn.category, 'config');

    const unauth = classifyAndMapOnboardingError(
      { code: '42501', message: 'Authentication required' },
      'submit'
    );
    assert.equal(unauth.category, 'auth');

    const alreadyDone = classifyAndMapOnboardingError(
      { code: '23514', message: 'Owner onboarding already completed for this account' },
      'submit'
    );
    assert.equal(alreadyDone.category, 'already_completed');

    const badPin = classifyAndMapOnboardingError(
      { code: '23514', message: 'Valid 6-digit Indian PIN code is required' },
      'submit'
    );
    assert.equal(badPin.category, 'validation');
    assert.match(badPin.message, /PIN code/i);
  });

  it('validates RPC response shapes and rejects mismatched user IDs', () => {
    const parsedStatus = parseOwnerOnboardingStatusPayload(
      {
        user_id: 'owner-1',
        full_name: 'Ramesh Kumar',
        phone_e164: '+919876543210',
        onboarding_completed: true,
        owned_property_count: 1,
        active_warden_membership_count: 0,
        first_property_id: 'prop-1',
        first_property_name: 'Sri Sai PG',
      },
      'owner-1'
    );
    assert.equal(parsedStatus.onboardingCompleted, true);
    assert.equal(parsedStatus.firstPropertyName, 'Sri Sai PG');

    assert.throws(() =>
      parseOwnerOnboardingStatusPayload(
        {
          user_id: 'other-user',
          onboarding_completed: false,
          owned_property_count: 0,
          active_warden_membership_count: 0,
        },
        'owner-1'
      )
    );

    const parsedDone = parseCompleteOwnerOnboardingPayload(
      {
        user_id: 'owner-1',
        full_name: 'Ramesh Kumar',
        property_id: 'prop-1',
        property_name: 'Sri Sai PG',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560029',
        country_code: 'IN',
        currency_code: 'INR',
        onboarding_completed: true,
        idempotent_replay: false,
      },
      'owner-1'
    );
    assert.equal(parsedDone.currencyCode, 'INR');
    assert.equal(parsedDone.countryCode, 'IN');

    assert.throws(() =>
      parseCompleteOwnerOnboardingPayload(
        {
          user_id: 'other-user',
          onboarding_completed: true,
        },
        'owner-1'
      )
    );
  });
});

describe('Stage 07E Onboarding Controller State Machine & Safety Guards', () => {
  it('resolves new owner as incomplete, existing owner as completed, and never marks failures as incomplete', async () => {
    let mode: 'incomplete' | 'completed' | 'network_fail' | 'config_fail' =
      'network_fail';

    const mock = createMockOnboardingRpc({
      async statusImpl() {
        if (mode === 'network_fail') {
          return { data: null, error: { message: 'Failed to fetch' } };
        }
        if (mode === 'config_fail') {
          return {
            data: null,
            error: { code: 'PGRST202', message: 'Could not find the function' },
          };
        }
        return {
          data: {
            user_id: 'owner-1',
            full_name: mode === 'completed' ? 'Ramesh Kumar' : null,
            phone_e164: '+919876543210',
            onboarding_completed: mode === 'completed',
            owned_property_count: mode === 'completed' ? 1 : 0,
            active_warden_membership_count: 0,
            first_property_id: mode === 'completed' ? 'prop-1' : null,
            first_property_name: mode === 'completed' ? 'Sri Sai PG' : null,
          },
          error: null,
        };
      },
    });

    const controller = createOnboardingController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    assert.equal(controller.getSnapshot().status, 'unauthenticated');

    controller.syncAuthState({
      isLoading: true,
      isAuthenticated: false,
      userId: null,
    });
    assert.equal(controller.getSnapshot().status, 'loading');

    // Network failure must transition to network_error, never incomplete
    mode = 'network_fail';
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(controller.getSnapshot().status, 'network_error');

    const blockedSubmit = await controller.submitOnboarding(makeValidForm());
    assert.equal(blockedSubmit.ok, false);
    assert.equal(mock.stats().completeCalls, 0);

    // Config failure must transition to config_error, never incomplete
    mode = 'config_fail';
    await controller.refreshStatus();
    assert.equal(controller.getSnapshot().status, 'config_error');

    // Refresh succeeds as incomplete new owner
    mode = 'incomplete';
    await controller.refreshStatus();
    assert.equal(controller.getSnapshot().status, 'incomplete');

    // Existing owner resolves straight to completed
    mode = 'completed';
    await controller.refreshStatus();
    assert.equal(controller.getSnapshot().status, 'completed');
    assert.equal(controller.getSnapshot().data?.firstPropertyName, 'Sri Sai PG');

    controller.dispose();
  });

  it('prevents duplicate concurrent submissions, reuses idempotency key across identical retries, and mints new key on edits', async () => {
    const submitGate = createDeferred<OnboardingRpcResultLike>();
    let failFirstWithNetwork = false;
    let keyCounter = 0;

    const mock = createMockOnboardingRpc({
      async completeImpl(args) {
        if (failFirstWithNetwork) {
          failFirstWithNetwork = false;
          return {
            data: null,
            error: { message: 'Network request failed' },
          };
        }
        if (args.p_property_name === 'Concurrent PG') {
          return submitGate.promise;
        }
        return {
          data: {
            user_id: 'owner-1',
            full_name: args.p_full_name,
            property_id: 'prop-99',
            property_name: args.p_property_name,
            city: args.p_city,
            state: args.p_state,
            postal_code: args.p_postal_code,
            country_code: 'IN',
            currency_code: 'INR',
            onboarding_completed: true,
            idempotent_replay: false,
          },
          error: null,
        };
      },
    });

    const controller = createOnboardingController({
      resolveClient: () => ({ ok: true, client: mock.client }),
      generateIdempotencyKey: () => `idem-${++keyCounter}`,
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(controller.getSnapshot().status, 'incomplete');

    // Attempt 1 fails transiently -> generates idem-1
    failFirstWithNetwork = true;
    const failedAttempt = await controller.submitOnboarding(makeValidForm());
    assert.equal(failedAttempt.ok, false);
    assert.equal(failedAttempt.errorCategory, 'network');
    assert.equal(controller.getSnapshot().status, 'incomplete');

    // Retry identical payload -> MUST reuse idem-1
    const retryFailed = await controller.submitOnboarding(makeValidForm());
    assert.equal(retryFailed.ok, true);
    assert.equal(mock.stats().completeArgsHistory[0]?.p_idempotency_key, 'idem-1');
    assert.equal(mock.stats().completeArgsHistory[1]?.p_idempotency_key, 'idem-1');
    assert.equal(controller.getSnapshot().status, 'completed');

    // Verify duplicate submission prevention + key regeneration on edited form for a fresh user
    const mock2 = createMockOnboardingRpc({
      async statusImpl() {
        return {
          data: {
            user_id: 'owner-2',
            full_name: null,
            phone_e164: '+919876543211',
            onboarding_completed: false,
            owned_property_count: 0,
            active_warden_membership_count: 0,
            first_property_id: null,
            first_property_name: null,
          },
          error: null,
        };
      },
      async completeImpl(args) {
        if (failFirstWithNetwork) {
          failFirstWithNetwork = false;
          return { data: null, error: { message: 'Timed out' } };
        }
        return submitGate.promise;
      },
    });

    const controller2 = createOnboardingController({
      resolveClient: () => ({ ok: true, client: mock2.client }),
      generateIdempotencyKey: () => `idem2-${++keyCounter}`,
    });
    controller2.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-2',
    });
    await new Promise((r) => setTimeout(r, 0));

    // Attempt A fails with idem2-2
    failFirstWithNetwork = true;
    await controller2.submitOnboarding(makeValidForm());
    // User edits property name before retry -> MUST generate new key idem2-3
    const p1 = controller2.submitOnboarding(
      makeValidForm({ propertyName: 'Concurrent PG' })
    );
    const p2 = controller2.submitOnboarding(
      makeValidForm({ propertyName: 'Concurrent PG' })
    );

    submitGate.resolve({
      data: {
        user_id: 'owner-2',
        full_name: 'Ramesh Kumar',
        property_id: 'prop-2',
        property_name: 'Concurrent PG',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560029',
        country_code: 'IN',
        currency_code: 'INR',
        onboarding_completed: true,
        idempotent_replay: false,
      },
      error: null,
    });

    const [res1, res2] = await Promise.all([p1, p2]);
    assert.equal(res1.ok, true);
    assert.equal(res2.ok, false);
    assert.equal(mock2.stats().completeCalls, 2);
    assert.notEqual(
      mock2.stats().completeArgsHistory[0]?.p_idempotency_key,
      mock2.stats().completeArgsHistory[1]?.p_idempotency_key
    );

    controller.dispose();
    controller2.dispose();
  });

  it('discards stale async status responses across sign-out and account switch', async () => {
    const userAStatusGate = createDeferred<OnboardingRpcResultLike>();
    let currentTargetUser = 'user-a';

    const mock = createMockOnboardingRpc({
      statusImpl() {
        if (currentTargetUser === 'user-a') {
          return userAStatusGate.promise;
        }
        return Promise.resolve({
          data: {
            user_id: 'user-b',
            full_name: 'Priya Sharma',
            phone_e164: '+919900112233',
            onboarding_completed: true,
            owned_property_count: 1,
            active_warden_membership_count: 0,
            first_property_id: 'prop-b',
            first_property_name: 'Priya Ladies PG',
          },
          error: null,
        });
      },
    });

    const controller = createOnboardingController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    // User A starts status check, then signs out before it resolves
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-a',
    });
    assert.equal(controller.getSnapshot().status, 'loading');

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: false,
      userId: null,
    });
    assert.equal(controller.getSnapshot().status, 'unauthenticated');

    // User B signs in while User A's request is still in-flight
    currentTargetUser = 'user-b';
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-b',
    });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(controller.getSnapshot().status, 'completed');
    assert.equal(controller.getSnapshot().checkedUserId, 'user-b');
    assert.equal(controller.getSnapshot().data?.fullName, 'Priya Sharma');

    // Stale User A response resolves late -> must NOT overwrite User B
    userAStatusGate.resolve({
      data: {
        user_id: 'user-a',
        full_name: null,
        phone_e164: '+919000000000',
        onboarding_completed: false,
        owned_property_count: 0,
        active_warden_membership_count: 0,
        first_property_id: null,
        first_property_name: null,
      },
      error: null,
    });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(controller.getSnapshot().status, 'completed');
    assert.equal(controller.getSnapshot().checkedUserId, 'user-b');
    assert.equal(controller.getSnapshot().data?.firstPropertyName, 'Priya Ladies PG');

    controller.dispose();
  });

  it('refreshes status to completed when server reports onboarding already completed', async () => {
    let statusCalls = 0;
    const mock = createMockOnboardingRpc({
      async statusImpl() {
        statusCalls += 1;
        return {
          data: {
            user_id: 'owner-1',
            full_name: statusCalls > 1 ? 'Ramesh Kumar' : null,
            phone_e164: '+919876543210',
            onboarding_completed: statusCalls > 1,
            owned_property_count: statusCalls > 1 ? 1 : 0,
            active_warden_membership_count: 0,
            first_property_id: statusCalls > 1 ? 'prop-1' : null,
            first_property_name: statusCalls > 1 ? 'Existing PG' : null,
          },
          error: null,
        };
      },
      async completeImpl() {
        return {
          data: null,
          error: {
            code: '23514',
            message: 'Owner onboarding already completed for this account',
          },
        };
      },
    });

    const controller = createOnboardingController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(controller.getSnapshot().status, 'incomplete');

    const res = await controller.submitOnboarding(makeValidForm());
    assert.equal(res.ok, false);
    assert.equal(res.errorCategory, 'already_completed');
    assert.equal(controller.getSnapshot().status, 'completed');
    assert.equal(controller.getSnapshot().data?.firstPropertyName, 'Existing PG');

    controller.dispose();
  });

  it('Fix A: rejects repeated submitOnboarding attempts after completion without firing extra RPCs and preserves completionResult', async () => {
    const mock = createMockOnboardingRpc();
    const controller = createOnboardingController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(controller.getSnapshot().status, 'incomplete');

    const first = await controller.submitOnboarding(makeValidForm());
    assert.equal(first.ok, true);
    assert.equal(mock.stats().completeCalls, 1);
    assert.equal(controller.getSnapshot().status, 'completed');
    const savedCompletion = controller.getSnapshot().completionResult;
    assert.ok(savedCompletion);

    // Repeated submit call after completion must reject cleanly without calling complete_owner_onboarding again
    const second = await controller.submitOnboarding(makeValidForm());
    assert.equal(second.ok, false);
    assert.equal(second.errorCategory, 'already_completed');
    assert.equal(mock.stats().completeCalls, 1);
    assert.equal(controller.getSnapshot().status, 'completed');
    assert.deepEqual(controller.getSnapshot().completionResult, savedCompletion);

    controller.dispose();
  });
});

describe('Stage 07E OnboardingProviderBase & useOnboarding Hook', () => {
  it('renders OnboardingProviderBase cleanly for loading and unauthenticated states', () => {
    const mock = createMockOnboardingRpc();

    function Probe() {
      const onboarding = useOnboarding();
      return React.createElement(
        'span',
        null,
        `${onboarding.status}:${String(onboarding.isSubmitting)}:${typeof onboarding.refreshStatus}:${typeof onboarding.submitOnboarding}:${typeof onboarding.clearError}`
      );
    }

    const unauthHtml = renderToStaticMarkup(
      React.createElement(
        OnboardingProviderBase,
        {
          auth: { isLoading: false, isAuthenticated: false, userId: null },
          resolveClient: () => ({ ok: true as const, client: mock.client }),
        },
        React.createElement(Probe)
      )
    );
    assert.equal(
      unauthHtml,
      '<span>unauthenticated:false:function:function:function</span>'
    );

    const loadingHtml = renderToStaticMarkup(
      React.createElement(
        OnboardingProviderBase,
        {
          auth: { isLoading: true, isAuthenticated: false, userId: null },
          resolveClient: () => ({ ok: true as const, client: mock.client }),
        },
        React.createElement(Probe)
      )
    );
    assert.equal(
      loadingHtml,
      '<span>loading:false:function:function:function</span>'
    );
  });
});
