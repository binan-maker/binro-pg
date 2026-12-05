/// <reference types="node" />
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import React from 'react';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';

import { AuthProviderBase, useAuth } from '../auth-context-core';
import { createAuthController } from '../auth-controller';
import {
  OTP_RESEND_COOLDOWN_MS,
  OTP_RESEND_COOLDOWN_SECONDS,
  createCooldownDeadline,
  getRemainingCooldownSeconds,
  isCooldownActive,
} from '../cooldown';
import { validateOtpCode } from '../otp';
import {
  formatIndianPhoneDisplay,
  maskIndianPhoneNumber,
  normalizeIndianPhoneNumber,
} from '../phone';
import type {
  AuthResultErrorLike,
  SupabaseAuthClientLike,
} from '../types';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

function makeFakeUser(phone = '+919876543210', id = 'user-1'): User {
  return {
    id,
    app_metadata: { provider: 'phone', providers: ['phone'] },
    user_metadata: {},
    aud: 'authenticated',
    created_at: '2026-12-05T00:00:00.000Z',
    phone,
  } as User;
}

function makeFakeSession(phone = '+919876543210', tokenSuffix = '1'): Session {
  return {
    access_token: `fake-access-token-${tokenSuffix}`,
    refresh_token: `fake-refresh-token-${tokenSuffix}`,
    expires_in: 3600,
    token_type: 'bearer',
    user: makeFakeUser(phone),
  } as Session;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface MockAuthSetupOptions {
  initialSession?: Session | null;
  getSessionError?: AuthResultErrorLike | null;
  getSessionImpl?: () => Promise<{
    data: { session: Session | null };
    error: AuthResultErrorLike | null;
  }>;
  signInWithOtpImpl?: SupabaseAuthClientLike['signInWithOtp'];
  verifyOtpImpl?: SupabaseAuthClientLike['verifyOtp'];
  signOutImpl?: SupabaseAuthClientLike['signOut'];
  emitInitialSessionAutomatically?: boolean;
}

function createMockSupabaseAuth(options: MockAuthSetupOptions = {}) {
  const listeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();
  let subscribeCalls = 0;
  let unsubscribeCalls = 0;
  let signInWithOtpCalls = 0;
  let verifyOtpCalls = 0;
  let signOutCalls = 0;
  let lastSignInArgs: unknown = null;
  let lastVerifyArgs: unknown = null;

  function emit(event: AuthChangeEvent, session: Session | null) {
    for (const cb of [...listeners]) {
      cb(event, session);
    }
  }

  const auth: SupabaseAuthClientLike = {
    async getSession() {
      if (options.getSessionImpl) {
        return options.getSessionImpl();
      }
      if (options.getSessionError) {
        return { data: { session: null }, error: options.getSessionError };
      }
      return {
        data: { session: options.initialSession ?? null },
        error: null,
      };
    },
    onAuthStateChange(cb) {
      subscribeCalls += 1;
      listeners.add(cb);

      if (options.emitInitialSessionAutomatically) {
        queueMicrotask(() => {
          if (listeners.has(cb)) {
            cb('INITIAL_SESSION', options.initialSession ?? null);
          }
        });
      }

      return {
        data: {
          subscription: {
            unsubscribe() {
              unsubscribeCalls += 1;
              listeners.delete(cb);
            },
          },
        },
      };
    },
    async signInWithOtp(credentials) {
      signInWithOtpCalls += 1;
      lastSignInArgs = credentials;
      if (options.signInWithOtpImpl) {
        return options.signInWithOtpImpl(credentials);
      }
      return {
        data: { user: null, session: null, messageId: 'msg-1' },
        error: null,
      };
    },
    async verifyOtp(params) {
      verifyOtpCalls += 1;
      lastVerifyArgs = params;
      if (options.verifyOtpImpl) {
        return options.verifyOtpImpl(params);
      }
      const nextSession = makeFakeSession(params.phone);
      emit('SIGNED_IN', nextSession);
      return {
        data: { user: nextSession.user, session: nextSession },
        error: null,
      };
    },
    async signOut() {
      signOutCalls += 1;
      if (options.signOutImpl) {
        return options.signOutImpl();
      }
      emit('SIGNED_OUT', null);
      return { error: null };
    },
  };

  return {
    auth,
    emit,
    stats() {
      return {
        subscribeCalls,
        unsubscribeCalls,
        activeListeners: listeners.size,
        signInWithOtpCalls,
        verifyOtpCalls,
        signOutCalls,
        lastSignInArgs,
        lastVerifyArgs,
      };
    },
  };
}

describe('Stage 07D Indian Phone Validation & Normalization', () => {
  it('accepts valid 10-digit Indian mobile numbers starting with 6, 7, 8, or 9', () => {
    for (const prefix of ['6', '7', '8', '9']) {
      const raw = `${prefix}876543210`;
      const result = normalizeIndianPhoneNumber(raw);
      assert.equal(result.isValid, true);
      if (result.isValid) {
        assert.equal(result.e164, `+91${raw}`);
        assert.equal(result.localNumber, raw);
      }
    }
  });

  it('accepts +91 prefix as well as harmless spaces and hyphens', () => {
    const cases = [
      '+919876543210',
      '98765 43210',
      '98765-43210',
      '+91 98765 43210',
      '  +91-98765-43210  ',
    ];

    for (const input of cases) {
      const result = normalizeIndianPhoneNumber(input);
      assert.equal(result.isValid, true, `Expected valid for "${input}"`);
      if (result.isValid) {
        assert.equal(result.e164, '+919876543210');
        assert.equal(result.masked, '+91 ••••••3210');
      }
    }

    assert.equal(maskIndianPhoneNumber('+919876543210'), '+91 ••••••3210');
    assert.equal(formatIndianPhoneDisplay('+919876543210'), '+91 98765 43210');
  });

  it('rejects invalid prefixes, wrong lengths without truncation, alphabetic chars, and empty inputs', () => {
    const invalidCases: [string, string][] = [
      ['', 'EMPTY_PHONE'],
      ['   ', 'EMPTY_PHONE'],
      ['+', 'EMPTY_PHONE'],
      ['5876543210', 'INVALID_MOBILE_PREFIX'],
      ['0987654321', 'INVALID_MOBILE_PREFIX'],
      ['+914876543210', 'INVALID_MOBILE_PREFIX'],
      ['987654321', 'TOO_FEW_DIGITS'],
      ['+91987654321', 'TOO_FEW_DIGITS'],
      ['98765432101', 'TOO_MANY_DIGITS'],
      ['+9198765432101', 'TOO_MANY_DIGITS'],
      ['09876543210', 'TOO_MANY_DIGITS'],
      ['+19876543210', 'INVALID_COUNTRY_CODE'],
      ['98765abc10', 'INVALID_CHARACTERS'],
      ['(987) 654-3210', 'INVALID_CHARACTERS'],
      ['9876+543210', 'INVALID_CHARACTERS'],
    ];

    for (const [input, expectedCode] of invalidCases) {
      const result = normalizeIndianPhoneNumber(input);
      assert.equal(result.isValid, false, `Expected invalid for "${input}"`);
      if (!result.isValid) {
        assert.equal(result.code, expectedCode, `Unexpected code for "${input}"`);
      }
    }
  });
});

describe('Stage 07D OTP Request, Verification & Resend Cooldown Flow', () => {
  it('requests SMS OTP using normalized E.164 phone and starts 60s timestamp cooldown', async () => {
    let clock = 1_000_000;
    const mock = createMockSupabaseAuth();
    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
      now: () => clock,
    });

    controller.start();

    const result = await controller.sendPhoneOtp('98765 43210');
    assert.equal(result.ok, true);
    assert.equal(result.normalizedPhone, '+919876543210');
    assert.equal(mock.stats().signInWithOtpCalls, 1);
    assert.deepEqual(mock.stats().lastSignInArgs, {
      phone: '+919876543210',
      options: { channel: 'sms' },
    });

    const snap = controller.getSnapshot();
    assert.equal(snap.authError, null);
    assert.equal(snap.resendCooldownEndsAtMs, clock + OTP_RESEND_COOLDOWN_MS);
    assert.equal(
      getRemainingCooldownSeconds(snap.resendCooldownEndsAtMs, clock),
      OTP_RESEND_COOLDOWN_SECONDS
    );

    controller.dispose();
  });

  it('handles failed OTP requests cleanly without starting resend cooldown', async () => {
    const mock = createMockSupabaseAuth({
      async signInWithOtpImpl() {
        return {
          data: null,
          error: { status: 429, code: 'over_sms_send_rate_limit', message: 'internal detail hidden' },
        };
      },
    });
    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
      now: () => 5_000,
    });

    controller.start();
    const result = await controller.sendPhoneOtp('9876543210');
    assert.equal(result.ok, false);
    assert.match(result.error ?? '', /Too many OTP requests/i);
    assert.equal(result.error?.includes('internal detail hidden'), false);
    assert.equal(controller.getSnapshot().resendCooldownEndsAtMs, null);

    controller.dispose();
  });

  it('prevents duplicate concurrent send, verify, and resend submissions', async () => {
    const sendGate = createDeferred<{
      data: { user: null; session: null };
      error: null;
    }>();
    const verifyGate = createDeferred<{
      data: { user: User; session: Session };
      error: null;
    }>();

    const mock = createMockSupabaseAuth({
      async signInWithOtpImpl() {
        return sendGate.promise;
      },
      async verifyOtpImpl() {
        return verifyGate.promise;
      },
    });

    let clock = 10_000;
    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
      now: () => clock,
    });
    controller.start();

    const pSend1 = controller.sendPhoneOtp('9876543210');
    const pSend2 = controller.sendPhoneOtp('9876543210');
    sendGate.resolve({ data: { user: null, session: null }, error: null });
    const [r1, r2] = await Promise.all([pSend1, pSend2]);

    assert.equal(r1.ok, true);
    assert.equal(r2.ok, false);
    assert.equal(mock.stats().signInWithOtpCalls, 1);

    // Advance past 60s cooldown, then test concurrent resend.
    clock += 61_000;
    const pResend1 = controller.resendPhoneOtp('9876543210');
    const pResend2 = controller.resendPhoneOtp('9876543210');
    const [rr1, rr2] = await Promise.all([pResend1, pResend2]);
    assert.equal(rr1.ok, true);
    assert.equal(rr2.ok, false);
    assert.equal(mock.stats().signInWithOtpCalls, 2);

    // Test concurrent verifyOtp.
    const session = makeFakeSession('+919876543210');
    const pVerify1 = controller.verifyPhoneOtp('9876543210', '123456');
    const pVerify2 = controller.verifyPhoneOtp('9876543210', '123456');
    mock.emit('SIGNED_IN', session);
    verifyGate.resolve({ data: { user: session.user, session }, error: null });
    const [vr1, vr2] = await Promise.all([pVerify1, pVerify2]);

    assert.equal(vr1.ok, true);
    assert.equal(vr2.ok, false);
    assert.equal(mock.stats().verifyOtpCalls, 1);

    controller.dispose();
  });

  it('rejects incomplete/invalid OTPs locally and maps invalid/expired server OTP errors safely', async () => {
    assert.equal(validateOtpCode('').isValid, false);
    assert.equal(validateOtpCode('12345').isValid, false);
    assert.equal(validateOtpCode('1234567').isValid, false);
    assert.equal(validateOtpCode('12ab56').isValid, false);
    assert.equal(validateOtpCode('123456').isValid, true);

    let mode: 'invalid' | 'expired' | 'success' = 'invalid';
    const mock = createMockSupabaseAuth({
      async verifyOtpImpl(params) {
        if (mode === 'invalid') {
          return {
            data: { user: null, session: null },
            error: { status: 403, code: 'invalid_credentials', message: 'Token has expired or is invalid' },
          };
        }
        if (mode === 'expired') {
          return {
            data: { user: null, session: null },
            error: { status: 401, code: 'otp_expired', message: 'Token expired' },
          };
        }
        const session = makeFakeSession(params.phone);
        mock.emit('SIGNED_IN', session);
        return { data: { user: session.user, session }, error: null };
      },
    });

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
    });
    controller.start();

    // Local validation blocks call to Supabase.
    const incomplete = await controller.verifyPhoneOtp('9876543210', '123');
    assert.equal(incomplete.ok, false);
    assert.equal(mock.stats().verifyOtpCalls, 0);

    // Invalid OTP
    mode = 'invalid';
    const invalidRes = await controller.verifyPhoneOtp('9876543210', '000000');
    assert.equal(invalidRes.ok, false);
    assert.equal(controller.getSnapshot().isAuthenticated, false);

    // Expired OTP
    mode = 'expired';
    const expiredRes = await controller.verifyPhoneOtp('9876543210', '111111');
    assert.equal(expiredRes.ok, false);
    assert.match(expiredRes.error ?? '', /expired/i);

    // Success OTP
    mode = 'success';
    const okRes = await controller.verifyPhoneOtp('9876543210', '654321');
    assert.equal(okRes.ok, true);
    assert.deepEqual(mock.stats().lastVerifyArgs, {
      phone: '+919876543210',
      token: '654321',
      type: 'sms',
    });
    assert.equal(controller.getSnapshot().isAuthenticated, true);
    assert.equal(controller.getSnapshot().user?.phone, '+919876543210');

    controller.dispose();
  });

  it('enforces timestamp-based resend cooldown across simulated background transitions and handles resend failure', async () => {
    let clock = 1_000_000;
    let shouldFailResend = false;

    const mock = createMockSupabaseAuth({
      async signInWithOtpImpl() {
        if (shouldFailResend) {
          return {
            data: null,
            error: { message: 'Network request failed' },
          };
        }
        return { data: { user: null, session: null }, error: null };
      },
    });

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
      now: () => clock,
    });
    controller.start();

    // Send initial OTP at t=1_000_000 -> deadline at +60_000ms.
    await controller.sendPhoneOtp('9876543210');
    const deadline = createCooldownDeadline(1_000_000);
    assert.equal(isCooldownActive(deadline, 1_025_000), true);
    assert.equal(getRemainingCooldownSeconds(deadline, 1_025_000), 35);

    // App returns from 25s background pause -> still 35s left, resend blocked.
    clock += 25_000;
    const blockedResend = await controller.resendPhoneOtp('9876543210');
    assert.equal(blockedResend.ok, false);
    assert.match(blockedResend.error ?? '', /35 seconds/);
    assert.equal(mock.stats().signInWithOtpCalls, 1);

    // Advance remaining 35s -> resend allowed, simulate network error first.
    clock += 35_000;
    shouldFailResend = true;
    const failedResend = await controller.resendPhoneOtp('9876543210');
    assert.equal(failedResend.ok, false);
    assert.match(failedResend.error ?? '', /internet connection/i);
    assert.equal(mock.stats().signInWithOtpCalls, 2);

    // Retry resend after failure succeeds and resets a fresh 60s cooldown.
    shouldFailResend = false;
    const okResend = await controller.resendPhoneOtp('9876543210');
    assert.equal(okResend.ok, true);
    assert.equal(
      controller.getSnapshot().resendCooldownEndsAtMs,
      clock + OTP_RESEND_COOLDOWN_MS
    );

    controller.dispose();
  });
});

describe('Stage 07D Auth Controller & Provider Session Hydration', () => {
  it('exposes initial loading state before hydration resolves with no existing session', async () => {
    const getSessionGate = createDeferred<{
      data: { session: Session | null };
      error: null;
    }>();

    const mock = createMockSupabaseAuth({
      getSessionImpl: () => getSessionGate.promise,
    });

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
    });

    assert.equal(controller.getSnapshot().isLoading, true);
    controller.start();
    assert.equal(controller.getSnapshot().isLoading, true);

    getSessionGate.resolve({ data: { session: null }, error: null });
    await new Promise((r) => setTimeout(r, 0));

    const snap = controller.getSnapshot();
    assert.equal(snap.isLoading, false);
    assert.equal(snap.isAuthenticated, false);
    assert.equal(snap.session, null);
    assert.equal(snap.user, null);

    controller.dispose();
  });

  it('hydrates existing session and handles SIGNED_IN, TOKEN_REFRESHED, USER_UPDATED, and SIGNED_OUT events', async () => {
    const hydratedSession = makeFakeSession('+919876543210', 'hydrated');
    const mock = createMockSupabaseAuth({
      initialSession: hydratedSession,
      emitInitialSessionAutomatically: true,
    });

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
    });
    controller.start();

    await new Promise((r) => setTimeout(r, 5));
    assert.equal(controller.getSnapshot().isLoading, false);
    assert.equal(controller.getSnapshot().isAuthenticated, true);
    assert.equal(controller.getSnapshot().session?.access_token, 'fake-access-token-hydrated');

    const refreshedSession = makeFakeSession('+919876543210', 'refreshed');
    mock.emit('TOKEN_REFRESHED', refreshedSession);
    assert.equal(controller.getSnapshot().session?.access_token, 'fake-access-token-refreshed');

    const updatedUserSession = {
      ...refreshedSession,
      user: makeFakeUser('+919811111111', 'user-updated'),
    } as Session;
    mock.emit('USER_UPDATED', updatedUserSession);
    assert.equal(controller.getSnapshot().user?.phone, '+919811111111');

    const signOutRes = await controller.signOut();
    assert.equal(signOutRes.ok, true);
    assert.equal(controller.getSnapshot().isAuthenticated, false);
    assert.equal(controller.getSnapshot().session, null);
    assert.equal(controller.getSnapshot().user, null);

    const newLoginSession = makeFakeSession('+919999988888', 'new');
    mock.emit('SIGNED_IN', newLoginSession);
    assert.equal(controller.getSnapshot().isAuthenticated, true);
    assert.equal(controller.getSnapshot().user?.phone, '+919999988888');

    controller.dispose();
  });

  it('prevents stale getSession resolution from overwriting newer auth events and handles init failures without blocking UI', async () => {
    const staleGate = createDeferred<{
      data: { session: Session | null };
      error: null;
    }>();
    const mock = createMockSupabaseAuth({
      getSessionImpl: () => staleGate.promise,
    });

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
    });
    controller.start();

    // Newer SIGNED_IN event arrives while getSession() is still pending.
    const freshSession = makeFakeSession('+919123456789', 'fresh');
    mock.emit('SIGNED_IN', freshSession);
    assert.equal(controller.getSnapshot().isAuthenticated, true);

    // Stale getSession returns null later — must NOT clobber freshSession.
    staleGate.resolve({ data: { session: null }, error: null });
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(controller.getSnapshot().isAuthenticated, true);
    assert.equal(controller.getSnapshot().user?.phone, '+919123456789');
    controller.dispose();

    // Case 2: getSession rejects (e.g., SecureStore failure) -> UI unblocks with authError.
    const failingMock = createMockSupabaseAuth({
      async getSessionImpl() {
        throw new Error('SecureStore read exception');
      },
    });
    const failingController = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: failingMock.auth }),
    });
    failingController.start();
    await new Promise((r) => setTimeout(r, 0));

    assert.equal(failingController.getSnapshot().isLoading, false);
    assert.equal(failingController.getSnapshot().isAuthenticated, false);
    assert.ok(failingController.getSnapshot().authError !== null);
    failingController.dispose();

    // Case 3: Missing Supabase env configuration -> UI unblocks immediately.
    const unconfigured = createAuthController({
      resolveAuthClient: () => ({
        ok: false,
        error: new Error('EXPO_PUBLIC_SUPABASE_URL is missing'),
        message: 'EXPO_PUBLIC_SUPABASE_URL is missing',
      }),
    });
    unconfigured.start();
    assert.equal(unconfigured.getSnapshot().isLoading, false);
    assert.match(unconfigured.getSnapshot().authError ?? '', /not configured/i);
    unconfigured.dispose();
  });

  it('avoids duplicate subscriptions and cleans up listeners on dispose', () => {
    const mock = createMockSupabaseAuth();
    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
    });

    const stop1 = controller.start();
    const stop2 = controller.start();

    assert.equal(mock.stats().subscribeCalls, 1);
    assert.equal(mock.stats().activeListeners, 1);

    stop1();
    stop2();

    assert.equal(mock.stats().unsubscribeCalls, 1);
    assert.equal(mock.stats().activeListeners, 0);

    // Post-dispose events are ignored.
    mock.emit('SIGNED_IN', makeFakeSession('+919876543210'));
    assert.equal(controller.getSnapshot().isAuthenticated, false);
  });

  it('Fix D: cancels in-flight verifyPhoneOtp if signOut happens before resolution or rejection without mutating state', async () => {
    // Case 1: signOut called while verifyOtp is pending, then verifyOtp resolves with a stale session
    const verifyGate1 = createDeferred<{
      data: { user: User | null; session: Session | null };
      error: AuthResultErrorLike | null;
    }>();
    const signOutGate1 = createDeferred<{ error: AuthResultErrorLike | null }>();
    const mock1 = createMockSupabaseAuth({
      verifyOtpImpl: () => verifyGate1.promise,
      signOutImpl: () => signOutGate1.promise,
    });

    const controller1 = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock1.auth }),
    });
    controller1.start();

    const verifyPromise1 = controller1.verifyPhoneOtp('9876543210', '123456');
    const signOutPromise1 = controller1.signOut();

    // Even before client.signOut resolves or emits SIGNED_OUT, epoch was bumped on signOut start
    const staleSession = makeFakeSession('+919876543210', 'stale-after-signout');
    verifyGate1.resolve({
      data: { user: staleSession.user, session: staleSession },
      error: null,
    });
    const verifyRes1 = await verifyPromise1;
    assert.equal(verifyRes1.ok, false);
    assert.match(verifyRes1.error ?? '', /cancelled/i);

    signOutGate1.resolve({ error: null });
    const signOutRes1 = await signOutPromise1;
    assert.equal(signOutRes1.ok, true);
    assert.equal(controller1.getSnapshot().isAuthenticated, false);
    assert.equal(controller1.getSnapshot().session, null);
    assert.equal(controller1.getSnapshot().user, null);
    controller1.dispose();

    // Case 2: SIGNED_OUT event fires while verifyOtp is pending, then verifyOtp fails with an error
    const verifyGate2 = createDeferred<{
      data: { user: User | null; session: Session | null };
      error: AuthResultErrorLike | null;
    }>();
    const mock2 = createMockSupabaseAuth({
      verifyOtpImpl: () => verifyGate2.promise,
    });
    const controller2 = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock2.auth }),
    });
    controller2.start();

    const verifyPromise2 = controller2.verifyPhoneOtp('9876543210', '123456');
    await controller2.signOut();

    verifyGate2.reject(new Error('Network error after signout'));
    const verifyRes2 = await verifyPromise2;
    assert.equal(verifyRes2.ok, false);
    assert.match(verifyRes2.error ?? '', /cancelled/i);
    assert.equal(controller2.getSnapshot().isAuthenticated, false);
    assert.equal(controller2.getSnapshot().authError, null);
    controller2.dispose();

    // Case 3: retry verification after failed OTP attempt works normally (epoch preserved across normal error)
    let failOnce = true;
    const mock3 = createMockSupabaseAuth({
      async verifyOtpImpl(params) {
        if (failOnce) {
          failOnce = false;
          return {
            data: { user: null, session: null },
            error: { status: 403, code: 'invalid_credentials', message: 'Invalid' },
          };
        }
        const s = makeFakeSession(params.phone, 'direct-session');
        return { data: { user: s.user, session: s }, error: null };
      },
    });
    const controller3 = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock3.auth }),
    });
    controller3.start();

    const failedAttempt = await controller3.verifyPhoneOtp('9876543210', '000000');
    assert.equal(failedAttempt.ok, false);
    assert.equal(controller3.getSnapshot().isAuthenticated, false);

    const retrySuccess = await controller3.verifyPhoneOtp('9876543210', '654321');
    assert.equal(retrySuccess.ok, true);
    assert.equal(controller3.getSnapshot().isAuthenticated, true);
    assert.equal(controller3.getSnapshot().authError, null);
    controller3.dispose();
  });

  it('Fix D: ignores late verifyPhoneOtp resolution and rejection after controller.dispose without notifying listeners', async () => {
    const verifyGate = createDeferred<{
      data: { user: User | null; session: Session | null };
      error: AuthResultErrorLike | null;
    }>();
    const mock = createMockSupabaseAuth({
      verifyOtpImpl: () => verifyGate.promise,
    });

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mock.auth }),
    });
    controller.start();

    let notificationsAfterDispose = 0;
    let isDisposed = false;
    controller.subscribe(() => {
      if (isDisposed) {
        notificationsAfterDispose += 1;
      }
    });

    const verifyPromise = controller.verifyPhoneOtp('9876543210', '123456');
    isDisposed = true;
    controller.dispose();

    const session = makeFakeSession('+919876543210', 'post-dispose');
    verifyGate.resolve({
      data: { user: session.user, session },
      error: null,
    });
    const res = await verifyPromise;

    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /cancelled/i);
    assert.equal(controller.getSnapshot().isAuthenticated, false);
    assert.equal(notificationsAfterDispose, 0);

    // Also verify late rejection after dispose does not mutate state or emit
    const rejectGate = createDeferred<{
      data: { user: User | null; session: Session | null };
      error: AuthResultErrorLike | null;
    }>();
    const mockReject = createMockSupabaseAuth({
      verifyOtpImpl: () => rejectGate.promise,
    });
    const controllerReject = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: mockReject.auth }),
    });
    controllerReject.start();

    let rejectNotificationsAfterDispose = 0;
    let rejectDisposed = false;
    controllerReject.subscribe(() => {
      if (rejectDisposed) {
        rejectNotificationsAfterDispose += 1;
      }
    });

    const pReject = controllerReject.verifyPhoneOtp('9876543210', '123456');
    rejectDisposed = true;
    controllerReject.dispose();
    rejectGate.reject(new Error('Late network drop'));
    const rejRes = await pReject;

    assert.equal(rejRes.ok, false);
    assert.match(rejRes.error ?? '', /cancelled/i);
    assert.equal(controllerReject.getSnapshot().authError, null);
    assert.equal(rejectNotificationsAfterDispose, 0);
  });

  it('renders AuthProviderBase cleanly with typed useAuth context', () => {
    const mock = createMockSupabaseAuth();

    function ConsumerProbe() {
      const auth = useAuth();
      return React.createElement(
        'span',
        null,
        `${String(auth.isLoading)}:${String(auth.isAuthenticated)}:${typeof auth.sendPhoneOtp}:${typeof auth.verifyPhoneOtp}:${typeof auth.resendPhoneOtp}:${typeof auth.signOut}:${typeof auth.clearAuthError}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        AuthProviderBase,
        {
          resolveAuthClient: () => ({ ok: true as const, auth: mock.auth }),
        },
        React.createElement(ConsumerProbe)
      )
    );

    assert.equal(
      html,
      '<span>true:false:function:function:function:function:function</span>'
    );
  });
});
