/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { Session, User } from '@supabase/supabase-js';

import { createAccessController } from '@/features/access/access-controller';
import { resolveRouteAccessGuards } from '@/features/access/route-guards';
import type {
  AccessQueryClientLike,
  PropertyAccessRow,
  PropertyMemberAccessRow,
} from '@/features/access/types';
import { createOnboardingController } from '@/features/onboarding/onboarding-controller';
import type { OnboardingRpcClientLike } from '@/features/onboarding/types';
import { createIncomingTransferController } from '@/features/ownership/incoming-transfer-controller';
import { getResponsiveLayoutMetrics } from '@/hooks/responsive-layout-core';
import { createChunkedSecureStorage } from '@/lib/supabase/chunked-storage';

import { createAuthController } from '../auth-controller';
import {
  createCooldownDeadline,
  getRemainingCooldownSeconds,
  isCooldownActive,
} from '../cooldown';
import { mapAuthErrorToUserMessage } from '../errors';
import { sanitizeOtpInput, validateOtpCode } from '../otp';
import {
  formatLocalPhoneDigits,
  normalizeIndianPhoneNumber,
  sanitizeIndianPhoneInput,
} from '../phone';
import type { SupabaseAuthClientLike } from '../types';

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

function makeFakeSession(
  phone = '+919876543210',
  tokenSuffix = '1',
  userId = 'user-1'
): Session {
  return {
    access_token: `fake-access-token-${tokenSuffix}`,
    refresh_token: `fake-refresh-token-${tokenSuffix}`,
    expires_in: 3600,
    token_type: 'bearer',
    user: makeFakeUser(phone, userId),
  } as Session;
}

function makeAccessClient(config: {
  ownedRows?: PropertyAccessRow[];
  memberRows?: PropertyMemberAccessRow[];
  failWith?: { message: string; status: number } | null;
}): AccessQueryClientLike {
  const from: AccessQueryClientLike['from'] = ((table: string) => {
    if (table === 'properties') {
      const chain: ReturnType<AccessQueryClientLike['from']> = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        then: (resolve: (val: unknown) => unknown, reject: (err: unknown) => unknown) => {
          if (config.failWith) {
            return Promise.resolve({ data: null, error: config.failWith }).then(
              resolve,
              reject
            );
          }
          return Promise.resolve({
            data: config.ownedRows ?? [],
            error: null,
          }).then(resolve, reject);
        },
      } as unknown as ReturnType<AccessQueryClientLike['from']>;
      return chain;
    }

    const memberChain: ReturnType<AccessQueryClientLike['from']> = {
      select: () => memberChain,
      eq: () => memberChain,
      order: () => memberChain,
      then: (resolve: (val: unknown) => unknown, reject: (err: unknown) => unknown) => {
        if (config.failWith) {
          return Promise.resolve({ data: null, error: config.failWith }).then(
            resolve,
            reject
          );
        }
        return Promise.resolve({
          data: config.memberRows ?? [],
          error: null,
        }).then(resolve, reject);
      },
    } as unknown as ReturnType<AccessQueryClientLike['from']>;
    return memberChain;
  }) as AccessQueryClientLike['from'];

  return { from };
}

describe('Auth, Responsive UI & Onboarding Repair Verification', () => {
  it('1. validates, formats, and sanitizes Indian mobile numbers and pasted variants cleanly', () => {
    const valid = normalizeIndianPhoneNumber('9876543210');
    assert.equal(valid.isValid, true);
    if (valid.isValid) {
      assert.equal(valid.e164, '+919876543210');
      assert.equal(valid.localNumber, '9876543210');
    }

    assert.equal(formatLocalPhoneDigits('98765'), '98765');
    assert.equal(formatLocalPhoneDigits('9876543210'), '98765 43210');

    // Paste with +91, spaces, hyphens
    const pastedPlus91 = sanitizeIndianPhoneInput('+91 98765-43210');
    assert.equal(pastedPlus91.digits, '9876543210');
    assert.equal(pastedPlus91.displayValue, '98765 43210');
    assert.equal(pastedPlus91.ignoredInvalidChars, false);

    // Paste with leading 0 (11 digits)
    const pastedZero = sanitizeIndianPhoneInput('09876543210');
    assert.equal(pastedZero.digits, '9876543210');

    // Paste with 91 prefix (12 digits)
    const pasted91 = sanitizeIndianPhoneInput('919876543210');
    assert.equal(pasted91.digits, '9876543210');

    // Rejects alphabetic input without allowing letters into stored digits
    const alphaTyping = sanitizeIndianPhoneInput('9876abc54');
    assert.equal(alphaTyping.digits, '987654');
    assert.equal(alphaTyping.ignoredInvalidChars, true);
    assert.ok(alphaTyping.notice);

    // Flags unsupported non-Indian country code
    const foreignCode = sanitizeIndianPhoneInput('+447911123456');
    assert.equal(foreignCode.ignoredInvalidChars, true);
    assert.match(foreignCode.notice ?? '', /\+91/);

    // Invalid Indian starting digit
    const invalidPrefix = normalizeIndianPhoneNumber('5876543210');
    assert.equal(invalidPrefix.isValid, false);
  });

  it('2. sanitizes 6-digit OTP typing/SMS pastes and maps expired/network OTP errors safely', () => {
    const pastedSms = sanitizeOtpInput('BinRo PG: Your OTP is 482910. Valid for 5 mins.');
    assert.equal(pastedSms.code, '482910');
    assert.equal(pastedSms.ignoredInvalidChars, false);

    const alphaOtp = sanitizeOtpInput('12a34b');
    assert.equal(alphaOtp.code, '1234');
    assert.equal(alphaOtp.ignoredInvalidChars, true);

    assert.deepEqual(validateOtpCode('482910'), {
      isValid: true,
      token: '482910',
    });
    assert.equal(validateOtpCode('12345').isValid, false);

    const expiredMsg = mapAuthErrorToUserMessage(
      { message: 'Token has expired or is invalid' },
      'verify_otp'
    );
    assert.match(expiredMsg.toLowerCase(), /expired|incorrect|request a new otp/);

    const networkMsg = mapAuthErrorToUserMessage(
      { message: 'Network request failed' },
      'verify_otp'
    );
    assert.match(networkMsg.toLowerCase(), /connect|internet/);
  });

  it('3. enforces OTP cooldown (including app background elapsed time) and blocks duplicate submissions', async () => {
    let nowMs = 1_000_000;
    const deadline = createCooldownDeadline(nowMs, 60_000);
    assert.equal(isCooldownActive(deadline, nowMs), true);
    assert.equal(getRemainingCooldownSeconds(deadline, nowMs), 60);

    // Simulate app backgrounded for 45 seconds and returning
    nowMs += 45_000;
    assert.equal(getRemainingCooldownSeconds(deadline, nowMs), 15);
    nowMs += 15_000;
    assert.equal(getRemainingCooldownSeconds(deadline, nowMs), 0);
    assert.equal(isCooldownActive(deadline, nowMs), false);

    let sendCalls = 0;
    let verifyCalls = 0;
    let resolvePendingVerify!: () => void;

    const fakeAuth: SupabaseAuthClientLike = {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signInWithOtp: async () => {
        sendCalls += 1;
        return { data: { user: null, session: null }, error: null };
      },
      verifyOtp: async () => {
        verifyCalls += 1;
        await new Promise<void>((res) => {
          resolvePendingVerify = res;
        });
        return {
          data: {
            user: makeFakeUser(),
            session: makeFakeSession(),
          },
          error: null,
        };
      },
      signOut: async () => ({ error: null }),
    };

    const controller = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: fakeAuth }),
      now: () => nowMs,
      cooldownDurationMs: 60_000,
    });
    controller.start();
    await new Promise((r) => setTimeout(r, 10));

    const firstSend = await controller.sendPhoneOtp('9876543210');
    assert.equal(firstSend.ok, true);
    assert.equal(sendCalls, 1);

    // Resend blocked during cooldown
    const blockedResend = await controller.resendPhoneOtp('9876543210');
    assert.equal(blockedResend.ok, false);
    assert.equal(sendCalls, 1);

    // Duplicate concurrent verify blocked
    const firstVerify = controller.verifyPhoneOtp('+919876543210', '123456');
    const duplicateVerify = await controller.verifyPhoneOtp('+919876543210', '123456');
    assert.equal(duplicateVerify.ok, false);
    assert.equal(verifyCalls, 1);

    resolvePendingVerify();
    const firstResult = await firstVerify;
    assert.equal(firstResult.ok, true);
    controller.dispose();
  });

  it('4. persists and restores large chunked sessions safely in SecureStore', async () => {
    const store = new Map<string, string>();
    const adapter = createChunkedSecureStorage(
      {
        isAvailableAsync: async () => true,
        getItemAsync: async (key) => store.get(key) ?? null,
        setItemAsync: async (key, value) => {
          store.set(key, value);
        },
        deleteItemAsync: async (key) => {
          store.delete(key);
        },
      },
      { maxChunkBytes: 512 }
    );

    const largeSession = JSON.stringify({
      access_token: 'jwt-'.repeat(400),
      refresh_token: 'refresh-'.repeat(100),
      user: makeFakeUser(),
    });

    await adapter.setItem('sb-test-auth-token', largeSession);
    assert.ok(store.size > 2);
    const restored = await adapter.getItem('sb-test-auth-token');
    assert.equal(restored, largeSession);

    await adapter.removeItem('sb-test-auth-token');
    assert.equal(await adapter.getItem('sb-test-auth-token'), null);
  });

  it('5. recovers automatically on TOKEN_REFRESHED when Access, Onboarding, and Transfer hit transient errors', async () => {
    let failAccess = true;
    const accessController = createAccessController({
      resolveClient: () => ({
        ok: true,
        client: makeAccessClient({
          failWith: failAccess
            ? { message: 'JWT expired', status: 401 }
            : null,
          ownedRows: [
            {
              id: 'prop-1',
              owner_user_id: 'user-owner-1',
              name: 'Sri Sai PG',
              city: 'Bengaluru',
              state: 'Karnataka',
              status: 'active',
              currency_code: 'INR',
              created_at: '2026-12-01T00:00:00.000Z',
            },
          ],
        }),
      }),
    });

    // Initial stale session fails with auth error
    accessController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-owner-1',
      accessToken: 'stale-token-1',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(accessController.getSnapshot().status, 'error');
    assert.equal(accessController.getSnapshot().errorCategory, 'auth');

    // TOKEN_REFRESHED delivers fresh token -> automatically recovers to 'owner'
    failAccess = false;
    accessController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-owner-1',
      accessToken: 'fresh-token-2',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(accessController.getSnapshot().status, 'owner');
    assert.equal(accessController.getSnapshot().activeProperty?.id, 'prop-1');
    accessController.dispose();

    // Onboarding recovery on token refresh
    let failOnboarding = true;
    const rpcClient: OnboardingRpcClientLike = {
      rpc: async (fn) => {
        if (failOnboarding) {
          return {
            data: null,
            error: { message: 'Network request failed', code: 'FETCH_ERROR' },
          };
        }
        if (fn === 'get_owner_onboarding_status') {
          return {
            data: {
              user_id: 'user-new-1',
              full_name: null,
              phone_e164: '+919876543210',
              onboarding_completed: false,
              owned_property_count: 0,
              active_warden_membership_count: 0,
              first_property_id: null,
              first_property_name: null,
            },
            error: null,
          };
        }
        return {
          data: {
            user_id: 'user-new-1',
            full_name: 'Ramesh Kumar',
            property_id: 'prop-new-1',
            property_name: 'Lakshmi Residency',
            city: 'Bengaluru',
            state: 'Karnataka',
            postal_code: '560029',
            country_code: 'IN',
            currency_code: 'INR',
            onboarding_completed: true,
            idempotent_replay: false,
          },
          error: null,
        };
      },
    };

    const onboardingController = createOnboardingController({
      resolveClient: () => ({ ok: true, client: rpcClient }),
    });
    onboardingController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-new-1',
      accessToken: 'token-a',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(onboardingController.getSnapshot().status, 'network_error');

    failOnboarding = false;
    onboardingController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-new-1',
      accessToken: 'token-b',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(onboardingController.getSnapshot().status, 'incomplete');

    const submitOutcome = await onboardingController.submitOnboarding({
      fullName: 'Ramesh Kumar',
      propertyName: 'Lakshmi Residency',
      addressLine: '42 BTM 2nd Stage',
      locality: 'BTM Layout',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560029',
    });
    assert.equal(submitOutcome.ok, true);
    assert.equal(onboardingController.getSnapshot().status, 'completed');
    onboardingController.dispose();

    // Ownership transfer recovery on token refresh
    let failTransfer = true;
    const transferController = createIncomingTransferController({
      resolveRpcClient: () => ({
        ok: true,
        client: {
          rpc: async () => {
            if (failTransfer) {
              return { data: null, error: { message: 'Network request failed' } };
            }
            return { data: [], error: null };
          },
        },
      }),
    });
    transferController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-new-1',
      accessToken: 'token-a',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(transferController.getSnapshot().status, 'error');

    failTransfer = false;
    transferController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-new-1',
      accessToken: 'token-b',
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(transferController.getSnapshot().status, 'ready');
    transferController.dispose();
  });

  it('6. routes owner, warden (no escalation), first-time onboarding, and revoked/archived users accurately', () => {
    const ownerGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'owner',
      activeRole: 'owner',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(ownerGuards.canAccessApp, true);
    assert.equal(ownerGuards.canAccessOwnerRoutes, true);
    assert.equal(ownerGuards.defaultAuthenticatedDestination, '/');

    const wardenGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'warden',
      activeRole: 'warden',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(wardenGuards.canAccessApp, true);
    assert.equal(wardenGuards.canAccessWardenRoutes, true);
    assert.equal(wardenGuards.canAccessOwnerRoutes, false);

    const newOwnerGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'no_access',
      activeRole: null,
      onboardingStatus: 'incomplete',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
      incomingTransferStatus: 'ready',
      hasPendingIncomingTransfer: false,
    });
    assert.equal(newOwnerGuards.canAccessOnboarding, true);
    assert.equal(newOwnerGuards.defaultAuthenticatedDestination, '/onboarding');
    assert.equal(newOwnerGuards.canAccessApp, false);

    const revokedGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'no_access',
      activeRole: null,
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 1,
      archivedPropertyCount: 0,
    });
    assert.equal(revokedGuards.canAccessApp, false);
    assert.equal(revokedGuards.defaultAuthenticatedDestination, '/no-access');
  });

  it('7. keeps responsive layout metrics and 6-digit OTP box sizing valid across small, normal, large, and tablet Android screens', () => {
    const viewports = [
      { name: 'small phone', width: 320, height: 568, expected: 'small' },
      { name: 'normal phone', width: 360, height: 740, expected: 'normal' },
      { name: 'large phone', width: 412, height: 915, expected: 'large' },
      { name: 'tablet', width: 800, height: 1280, expected: 'tablet' },
      { name: 'landscape compact', width: 640, height: 360, expected: 'tablet' },
    ] as const;

    for (const vp of viewports) {
      const m = getResponsiveLayoutMetrics(vp.width, vp.height);
      assert.equal(m.breakpoint, vp.expected, vp.name);
      assert.ok(m.otpCellHeight >= 48, `${vp.name} OTP touch height >= 48dp`);
      assert.ok(m.horizontalPadding >= 12);
      const cardInnerWidth =
        Math.min(vp.width - m.horizontalPadding * 2, m.authMaxWidth) -
        m.cardPadding * 2;
      const singleOtpCellWidth = (cardInnerWidth - m.otpCellGap * 5) / 6;
      assert.ok(
        singleOtpCellWidth >= 34,
        `${vp.name} single OTP cell width (${singleOtpCellWidth}) must not clip digits`
      );
    }
  });

  it('8. verifies Android keyboard resize configuration and auth component structure', () => {
    const repoRoot = path.resolve(process.cwd());
    const appJson = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'app.json'), 'utf8')
    ) as { expo?: { android?: { softwareKeyboardLayoutMode?: string } } };
    assert.equal(appJson.expo?.android?.softwareKeyboardLayoutMode, 'resize');

    const signInSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/sign-in.tsx'),
      'utf8'
    );
    assert.match(signInSource, /IndianPhoneField/);
    assert.match(signInSource, /LoginHeroIllustration/);
    assert.match(signInSource, /useResponsiveLayout/);

    const signUpSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/sign-up.tsx'),
      'utf8'
    );
    assert.match(signUpSource, /IndianPhoneField/);
    assert.match(signUpSource, /useResponsiveLayout/);

    const verifyOtpSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/verify-otp.tsx'),
      'utf8'
    );
    assert.match(verifyOtpSource, /OtpCodeInput/);
    assert.match(verifyOtpSource, /useResponsiveLayout/);

    const onboardingSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/onboarding.tsx'),
      'utf8'
    );
    assert.match(onboardingSource, /confirmOwnerAccessWithRetry/);
    assert.match(onboardingSource, /postalCodeRef/);
    assert.match(onboardingSource, /router\.replace\(APP_ROUTES\.HOME\)/);

    const screenHeaderSource = fs.readFileSync(
      path.join(repoRoot, 'src/components/layout/ScreenHeader.tsx'),
      'utf8'
    );
    assert.match(screenHeaderSource, /router\.canGoBack\(\)/);
  });
});
