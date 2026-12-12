/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';

import {
  evaluateRouteNavigation,
  resolveRouteAccessGuards,
} from '@/features/access/route-guards';
import { createInviteFlowController } from '@/features/invitations/invite-flow-controller';
import type { InvitationRpcClientLike } from '@/features/invitations/types';

import { createAuthController } from '../auth-controller';
import {
  getOtpDeliveryPresentation,
  resolveOtpDeliveryChannel,
} from '../channel';
import {
  AUTH_CONSENT_CATEGORY,
  AUTH_PRIVACY_VERSION,
  AUTH_TERMS_VERSION,
  LEGAL_DOCUMENT_CONTENT,
  createConsentCoordinator,
  isMissingConsentRpcError,
  type ConsentRpcClientLike,
} from '../consent';
import {
  OTP_CODE_LENGTH,
  applyOtpBoxBackspace,
  applyOtpBoxChange,
  otpSlotsFromCode,
} from '../otp';
import {
  DEFAULT_PHONE_COUNTRY,
  SUPPORTED_PHONE_COUNTRIES,
  getPhoneCountryConfig,
} from '../phone';
import type { SupabaseAuthClientLike } from '../types';

function makeFakeUser(phone = '+919876543210', id = 'user-1'): User {
  return {
    id,
    app_metadata: { provider: 'phone', providers: ['phone'] },
    user_metadata: {},
    aud: 'authenticated',
    created_at: '2026-12-12T00:00:00.000Z',
    phone,
  } as User;
}

function makeFakeSession(
  phone = '+919876543210',
  userId = 'user-1'
): Session {
  return {
    access_token: 'fake-access-token',
    refresh_token: 'fake-refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user: makeFakeUser(phone, userId),
  } as Session;
}

describe('Stage 17 Unified Phone Auth, Consent Resilience, Multi-Screen Flow & Routing', () => {
  it('1. provides extensible country phone configuration defaulting strictly to India (+91)', () => {
    assert.equal(DEFAULT_PHONE_COUNTRY.iso2, 'IN');
    assert.equal(DEFAULT_PHONE_COUNTRY.dialCode, '+91');
    assert.equal(DEFAULT_PHONE_COUNTRY.localDigitCount, 10);
    assert.equal(SUPPORTED_PHONE_COUNTRIES.length, 1);
    assert.equal(getPhoneCountryConfig('in').dialCode, '+91');
    assert.equal(getPhoneCountryConfig('US').iso2, 'IN');
  });

  it('2. handles 6-box OTP digit progression, fast typing rollover, empty-box backspace, and full SMS paste', () => {
    let slots = otpSlotsFromCode('');
    assert.deepEqual(slots, ['', '', '', '', '', '']);

    // Sequential digit typing across boxes 0..5
    for (let i = 0; i < OTP_CODE_LENGTH; i += 1) {
      const res = applyOtpBoxChange(slots, i, String(i + 1));
      slots = res.slots;
      assert.equal(slots[i], String(i + 1));
      assert.equal(
        res.nextFocusIndex,
        i < OTP_CODE_LENGTH - 1 ? i + 1 : OTP_CODE_LENGTH - 1
      );
    }
    assert.equal(slots.join(''), '123456');

    // Fast typing rollover when box 1 already holds '2' and user types '9' quickly
    const rollover = applyOtpBoxChange(['1', '2', '', '', '', ''], 1, '29');
    assert.deepEqual(rollover.slots, ['1', '2', '9', '', '', '']);
    assert.equal(rollover.code, '129');
    assert.equal(rollover.nextFocusIndex, 3);

    // Backspace on filled box clears that slot; backspace on empty box clears previous slot & moves back
    const clearedCurrent = applyOtpBoxBackspace(['1', '2', '3', '', '', ''], 2);
    assert.deepEqual(clearedCurrent.slots, ['1', '2', '', '', '', '']);
    assert.equal(clearedCurrent.nextFocusIndex, 2);

    const movedBack = applyOtpBoxBackspace(clearedCurrent.slots, 2);
    assert.deepEqual(movedBack.slots, ['1', '', '', '', '', '']);
    assert.equal(movedBack.nextFocusIndex, 1);

    // Full SMS snippet pasted into middle box 3 fills all 6 boxes
    const smsPaste = applyOtpBoxChange(
      otpSlotsFromCode(''),
      3,
      'BinRo PG: Your verification code is 749205. Valid for 5 minutes.'
    );
    assert.deepEqual(smsPaste.slots, ['7', '4', '9', '2', '0', '5']);
    assert.equal(smsPaste.code, '749205');
    assert.equal(smsPaste.nextFocusIndex, 5);

    // Non-numeric input rejected cleanly
    const alpha = applyOtpBoxChange(['1', '', '', '', '', ''], 1, 'x');
    assert.deepEqual(alpha.slots, ['1', '', '', '', '', '']);
    assert.equal(alpha.ignoredInvalidChars, true);
  });

  it('3. enforces explicit consent before OTP, calls Supabase consent RPCs cleanly, and handles failures/retries', async () => {
    const rpcCalls: { fn: string; params: Record<string, unknown> | undefined }[] = [];
    let linkAttemptCount = 0;
    let failLinkMode: 'none' | 'network' | 'tampered' = 'none';

    const mockRpcClient: ConsentRpcClientLike = {
      async rpc(fn, params) {
        rpcCalls.push({ fn, params });
        if (fn === 'record_pre_auth_consent') {
          return {
            data: {
              consent_id: 'cns-1111-2222',
              claim_secret: 'binro_cns_secret_abc',
              consent_category: AUTH_CONSENT_CATEGORY,
              terms_version: AUTH_TERMS_VERSION,
              privacy_version: AUTH_PRIVACY_VERSION,
              accepted_at: '2026-12-12T04:00:00.000Z',
              expires_at: '2026-12-12T04:30:00.000Z',
            },
            error: null,
          };
        }
        if (fn === 'link_verified_auth_consent') {
          linkAttemptCount += 1;
          if (failLinkMode === 'network') {
            return {
              data: null,
              error: { message: 'Network request failed' },
            };
          }
          if (failLinkMode === 'tampered') {
            return {
              data: null,
              error: {
                code: '42501',
                message: 'Consent reference could not be verified',
              },
            };
          }
          return {
            data: {
              consent_record_id: 'ucr-9999',
              consent_attempt_id: 'cns-1111-2222',
              auth_user_id: 'user-owner-1',
              consent_category: AUTH_CONSENT_CATEGORY,
              terms_version: AUTH_TERMS_VERSION,
              privacy_version: AUTH_PRIVACY_VERSION,
              pre_auth_accepted_at: '2026-12-12T04:00:00.000Z',
              linked_at: '2026-12-12T04:00:45.000Z',
              idempotent_replay: false,
            },
            error: null,
          };
        }
        return { data: null, error: { message: 'Unexpected RPC' } };
      },
    };

    const coordinator = createConsentCoordinator({
      resolveClient: () => ({ ok: true, client: mockRpcClient }),
    });

    // Rejects unchecked consent locally before touching RPC
    const unchecked = await coordinator.recordPreAuthConsent({
      phoneInput: '9876543210',
      accepted: false,
      platform: 'android',
    });
    assert.equal(unchecked.ok, false);
    assert.equal(rpcCalls.length, 0);

    // Rejects invalid phone locally before touching RPC
    const badPhone = await coordinator.recordPreAuthConsent({
      phoneInput: '5123456789',
      accepted: true,
      platform: 'android',
    });
    assert.equal(badPhone.ok, false);
    assert.equal(rpcCalls.length, 0);

    // Records pre-auth consent cleanly
    const recorded = await coordinator.recordPreAuthConsent({
      phoneInput: '9876543210',
      accepted: true,
      platform: 'android',
    });
    assert.equal(recorded.ok, true);
    if (recorded.ok) {
      assert.equal(recorded.evidence.storageMode, 'server_rpc');
    }
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].fn, 'record_pre_auth_consent');
    assert.deepEqual(rpcCalls[0].params, {
      p_phone: '+919876543210',
      p_consent_accepted: true,
      p_terms_version: AUTH_TERMS_VERSION,
      p_privacy_version: AUTH_PRIVACY_VERSION,
      p_consent_category: AUTH_CONSENT_CATEGORY,
      p_platform: 'android',
    });

    // Transient network error retains pending consent for automatic retry
    failLinkMode = 'network';
    const transientRes = await coordinator.linkPendingConsentForAuthenticatedUser({
      userId: 'user-owner-1',
      verifiedPhone: '+919876543210',
    });
    assert.equal(transientRes.ok, false);
    if (!transientRes.ok) {
      assert.equal(transientRes.isPermanentFailure, false);
    }
    assert.ok(coordinator.getPendingConsent() !== null);

    // Retry succeeds and clears in-memory pending secret
    failLinkMode = 'none';
    const linkedRes = await coordinator.linkPendingConsentForAuthenticatedUser({
      userId: 'user-owner-1',
      verifiedPhone: '+919876543210',
    });
    assert.equal(linkedRes.ok, true);
    assert.equal(linkAttemptCount, 2);
    assert.equal(coordinator.getPendingConsent(), null);

    // Permanent failure (e.g., tampered/expired) clears pending proof cleanly
    await coordinator.recordPreAuthConsent({
      phoneInput: '9876543210',
      accepted: true,
      platform: 'android',
    });
    failLinkMode = 'tampered';
    const permanentRes = await coordinator.linkPendingConsentForAuthenticatedUser({
      userId: 'user-owner-1',
      verifiedPhone: '+919876543210',
    });
    assert.equal(permanentRes.ok, false);
    if (!permanentRes.ok) {
      assert.equal(permanentRes.isPermanentFailure, true);
    }
    assert.equal(coordinator.getPendingConsent(), null);

    // Phone mismatch discards stale pending consent safely without calling link RPC
    failLinkMode = 'none';
    await coordinator.recordPreAuthConsent({
      phoneInput: '9876543210',
      accepted: true,
      platform: 'android',
    });
    const beforeMismatchCount = linkAttemptCount;
    const mismatchRes = await coordinator.linkPendingConsentForAuthenticatedUser({
      userId: 'user-other',
      verifiedPhone: '+919999988888',
    });
    assert.equal(mismatchRes.ok, true);
    if (mismatchRes.ok) {
      assert.equal(mismatchRes.skipped, true);
    }
    assert.equal(linkAttemptCount, beforeMismatchCount);
    assert.equal(coordinator.getPendingConsent(), null);
  });

  it('4. gracefully degrades when Stage 17 consent RPC is not yet deployed without blocking OTP, while still rejecting rate limits and real errors', async () => {
    assert.equal(isMissingConsentRpcError({ code: 'PGRST202', message: 'Not found' }), true);
    assert.equal(isMissingConsentRpcError({ code: '42883', message: 'function does not exist' }), true);
    assert.equal(isMissingConsentRpcError({ status: 404, message: '404 Not Found' }), true);
    assert.equal(
      isMissingConsentRpcError({
        message: 'Could not find the function public.record_pre_auth_consent in the schema cache',
      }),
      true
    );
    assert.equal(isMissingConsentRpcError({ message: 'Network request failed' }), false);

    // Missing RPC on remote project should NOT throw "Unable to record consent right now."
    let linkCalls = 0;
    const missingRpcCoordinator = createConsentCoordinator({
      resolveClient: () => ({
        ok: true,
        client: {
          async rpc(fn) {
            if (fn === 'link_verified_auth_consent') {
              linkCalls += 1;
            }
            return {
              data: null,
              error: {
                code: 'PGRST202',
                message:
                  'Could not find the function public.record_pre_auth_consent(p_phone) in the schema cache',
              },
            };
          },
        },
      }),
    });

    const deferredOutcome = await missingRpcCoordinator.recordPreAuthConsent({
      phoneInput: '9876543210',
      accepted: true,
      platform: 'android',
    });
    assert.equal(deferredOutcome.ok, true);
    if (deferredOutcome.ok) {
      assert.equal(deferredOutcome.evidence.storageMode, 'deferred_rpc_unavailable');
      assert.equal(deferredOutcome.evidence.phoneE164, '+919876543210');
    }

    // Linking skips cleanly when consent was recorded in deferred mode
    const skipLinkOutcome = await missingRpcCoordinator.linkPendingConsentForAuthenticatedUser({
      userId: 'user-1',
      verifiedPhone: '+919876543210',
    });
    assert.equal(skipLinkOutcome.ok, true);
    if (skipLinkOutcome.ok) {
      assert.equal(skipLinkOutcome.skipped, true);
    }
    assert.equal(linkCalls, 0);
    assert.equal(missingRpcCoordinator.getPendingConsent(), null);

    // Rate-limit errors still surface cleanly
    const rateLimitCoordinator = createConsentCoordinator({
      resolveClient: () => ({
        ok: true,
        client: {
          async rpc() {
            return {
              data: null,
              error: {
                code: '42501',
                message:
                  'Too many verification requests. Please wait a few minutes before trying again.',
              },
            };
          },
        },
      }),
    });

    const rateLimitOutcome = await rateLimitCoordinator.recordPreAuthConsent({
      phoneInput: '9876543210',
      accepted: true,
      platform: 'android',
    });
    assert.equal(rateLimitOutcome.ok, false);
    if (!rateLimitOutcome.ok) {
      assert.match(rateLimitOutcome.error, /Too many OTP requests/i);
    }
  });

  it('5. sends OTP via truthful channel (SMS default vs explicit WhatsApp) and exposes accurate delivery copy & autofill hints', async () => {
    assert.equal(resolveOtpDeliveryChannel(undefined), 'sms');
    assert.equal(resolveOtpDeliveryChannel(''), 'sms');
    assert.equal(resolveOtpDeliveryChannel('email'), 'sms');
    assert.equal(resolveOtpDeliveryChannel('whatsapp'), 'whatsapp');
    assert.equal(resolveOtpDeliveryChannel(' WHATSAPP '), 'whatsapp');

    const smsCopy = getOtpDeliveryPresentation('sms');
    assert.match(smsCopy.sentMessagePrefix, /SMS with a verification code/i);
    assert.doesNotMatch(smsCopy.sentMessagePrefix, /WhatsApp/i);
    assert.equal(smsCopy.autoCompleteHint, 'sms-otp');

    const waCopy = getOtpDeliveryPresentation('whatsapp');
    assert.match(waCopy.sentMessagePrefix, /WhatsApp message with an activation code/i);
    assert.equal(waCopy.autoCompleteHint, 'off');

    const recordedChannels: (string | undefined)[] = [];
    const buildFakeAuth = (): SupabaseAuthClientLike => ({
      getSession: async () => ({ data: { session: makeFakeSession() }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signInWithOtp: async (params) => {
        recordedChannels.push(params.options?.channel);
        return { data: { user: null, session: null }, error: null };
      },
      verifyOtp: async () => ({
        data: { user: makeFakeUser(), session: makeFakeSession() },
        error: null,
      }),
      signOut: async () => ({ error: null }),
    });

    const smsController = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: buildFakeAuth() }),
      otpChannel: 'sms',
    });
    smsController.start();
    await smsController.sendPhoneOtp('9876543210');
    smsController.dispose();

    const waController = createAuthController({
      resolveAuthClient: () => ({ ok: true, auth: buildFakeAuth() }),
      otpChannel: 'whatsapp',
    });
    waController.start();
    await waController.sendPhoneOtp('9876543210');
    waController.dispose();

    assert.deepEqual(recordedChannels, ['sms', 'whatsapp']);
  });

  it('6. preserves warden invitation security, invalid-invite rejections, and multi-screen unauthenticated/authenticated routing', async () => {
    let stagedMode: 'valid' | 'expired' | 'mismatch' = 'valid';
    const mockInviteClient: InvitationRpcClientLike = {
      async rpc(_fn, _params) {
        if (stagedMode === 'expired') {
          return {
            data: null,
            error: { message: 'Warden invitation has expired' },
          };
        }
        if (stagedMode === 'mismatch') {
          return {
            data: null,
            error: {
              message:
                'Verified phone number does not match the invited phone number',
            },
          };
        }
        return {
          data: {
            invitation_id: 'inv-1',
            property_id: 'prop-1',
            property_name: 'Sri Sai PG',
            property_member_id: 'pm-1',
            user_id: 'warden-1',
            role: 'warden',
            status: 'active',
            accepted_at: '2026-12-12T04:10:00.000Z',
          },
          error: null,
        };
      },
    };

    const inviteController = createInviteFlowController({
      resolveClient: () => ({ ok: true, client: mockInviteClient }),
      onAccepted: async () => undefined,
    });

    inviteController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'warden-1',
    });

    const staged = inviteController.submitManualInvitationInput(
      'binro-pg://invite/binro_inv_validtoken1234567890'
    );
    assert.equal(staged.ok, true);
    const acceptOk = await inviteController.acceptPendingInvitation();
    assert.equal(acceptOk.ok, true);

    stagedMode = 'expired';
    inviteController.submitManualInvitationInput(
      'binro-pg://invite/binro_inv_expiredtoken12345678'
    );
    const acceptExpired = await inviteController.acceptPendingInvitation();
    assert.equal(acceptExpired.ok, false);

    stagedMode = 'mismatch';
    inviteController.submitManualInvitationInput(
      'binro-pg://invite/binro_inv_mismatchtoken1234567'
    );
    const acceptMismatch = await inviteController.acceptPendingInvitation();
    assert.equal(acceptMismatch.ok, false);
    assert.equal(
      inviteController.getSnapshot().errorCategory,
      'phone_mismatch'
    );
    inviteController.dispose();

    // Unauthenticated users can access /sign-in, /sign-up, /verify-otp, and /invite
    const unauthInput = {
      isAuthLoading: false,
      isAuthenticated: false,
      accessStatus: 'unauthenticated' as const,
      activeRole: null,
      onboardingStatus: 'unauthenticated' as const,
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };
    assert.equal(evaluateRouteNavigation('/sign-in', unauthInput).allowed, true);
    assert.equal(evaluateRouteNavigation('/sign-up', unauthInput).allowed, true);
    assert.equal(evaluateRouteNavigation('/verify-otp', unauthInput).allowed, true);
    assert.equal(evaluateRouteNavigation('/invite', unauthInput).allowed, true);
    assert.equal(evaluateRouteNavigation('/', unauthInput).allowed, false);

    // Newly verified owner redirects out of /verify-otp -> /onboarding
    const newOwnerInput = {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'no_access' as const,
      activeRole: null,
      onboardingStatus: 'incomplete' as const,
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };
    assert.deepEqual(evaluateRouteNavigation('/verify-otp', newOwnerInput), {
      allowed: false,
      redirectTo: '/onboarding',
    });

    // Pending warden invitation token routes authenticated user directly to /invite
    const pendingInviteGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'no_access',
      activeRole: null,
      onboardingStatus: 'incomplete',
      hasPendingToken: true,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(pendingInviteGuards.defaultAuthenticatedDestination, '/invite');
    assert.equal(pendingInviteGuards.canAccessApp, false);

    const _eventCheck: AuthChangeEvent = 'SIGNED_IN';
    const _userCheck: User | null = null;
    const _sessionCheck: Session | null = null;
    assert.equal(_eventCheck, 'SIGNED_IN');
    assert.equal(_userCheck, null);
    assert.equal(_sessionCheck, null);
  });

  it('7. verifies V1 4-screen auth UI (Login, Signup, Shared Verify OTP, Invite), default checked consent, no fake numbers/SMS permissions, and legal docs', () => {
    const repoRoot = path.resolve(process.cwd());
    const signInSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/sign-in.tsx'),
      'utf8'
    );
    const signUpSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/sign-up.tsx'),
      'utf8'
    );
    const verifyOtpSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/verify-otp.tsx'),
      'utf8'
    );
    const inviteSource = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/invite/index.tsx'),
      'utf8'
    );
    const otpComponentSource = fs.readFileSync(
      path.join(repoRoot, 'src/components/auth/OtpCodeInput.tsx'),
      'utf8'
    );
    const appJsonSource = fs.readFileSync(
      path.join(repoRoot, 'app.json'),
      'utf8'
    );

    // Part 1: Owner Login screen
    assert.match(signInSource, /Super App to Manage Your/);
    assert.match(signInSource, /PG & Tenants Easily/);
    assert.match(signInSource, /Login with Phone number/);
    assert.match(signInSource, /Send OTP/);
    assert.match(signInSource, /By continuing you agree to our/);
    assert.match(signInSource, /Terms of Service/);
    assert.match(signInSource, /Privacy Policy/);
    assert.match(signInSource, /Don't have an account\?/);
    assert.match(signInSource, /Sign Up/);
    assert.match(signInSource, /APP_ROUTES\.SIGN_UP/);
    assert.match(signInSource, /APP_ROUTES\.VERIFY_OTP/);
    assert.match(signInSource, /WhatsAppHelpButton/);
    assert.match(signInSource, /LoginHeroIllustration/);
    assert.match(signInSource, /LegalConsentModal/);
    assert.match(signInSource, /IndianPhoneField/);
    assert.match(signInSource, /useResponsiveLayout/);
    assert.match(signInSource, /useState\(true\)/); // consent starts checked by default
    assert.doesNotMatch(signInSource, /wa\.me\/|tel:\+?91/);

    // Part 2: Owner Signup screen
    assert.match(signUpSource, /From Today, Run Your PG/);
    assert.match(signUpSource, /Like a Pro Owner/);
    assert.match(signUpSource, /Owner Name/);
    assert.match(signUpSource, /Mobile Number/);
    assert.match(signUpSource, /Start Managing/);
    assert.match(signUpSource, /Warden\?/);
    assert.match(signUpSource, /Join your PG/);
    assert.match(signUpSource, /APP_ROUTES\.INVITE/);
    assert.match(signUpSource, /APP_ROUTES\.VERIFY_OTP/);
    assert.match(signUpSource, /AuthBackButton/);
    assert.match(signUpSource, /IndianPhoneField/);
    assert.match(signUpSource, /useState\(true\)/); // consent starts checked by default

    // Part 3: Shared Verify OTP screen
    assert.match(verifyOtpSource, /OtpCodeInput/);
    assert.match(verifyOtpSource, /Verify OTP/);
    assert.match(verifyOtpSource, /Didn't receive code\?/);
    assert.match(verifyOtpSource, /Resend/);
    assert.match(verifyOtpSource, /getOtpDeliveryPresentation/);
    assert.match(verifyOtpSource, /AuthBackButton/);
    assert.match(verifyOtpSource, /name="edit"/);
    assert.match(verifyOtpSource, /APP_ROUTES\.SIGN_UP/);
    assert.match(verifyOtpSource, /APP_ROUTES\.INVITE/);
    assert.match(verifyOtpSource, /APP_ROUTES\.SIGN_IN/);

    // Part 4: Warden Invite screen embeds invited phone entry -> shared OTP screen
    assert.match(inviteSource, /IndianPhoneField/);
    assert.match(inviteSource, /Send OTP/);
    assert.match(inviteSource, /APP_ROUTES\.VERIFY_OTP/);

    // 6 separate TextInput boxes in OtpCodeInput + channel-aware OS autofill
    assert.match(otpComponentSource, /slots\.map/);
    assert.match(otpComponentSource, /<TextInput/);
    assert.match(otpComponentSource, /deliveryMeta\.autoCompleteHint/);
    assert.match(otpComponentSource, /deliveryMeta\.textContentTypeHint/);
    assert.match(otpComponentSource, /onKeyPress=/);

    // Zero dangerous SMS read permissions anywhere in Android config or auth UI
    assert.doesNotMatch(appJsonSource, /READ_SMS|RECEIVE_SMS/);
    assert.doesNotMatch(otpComponentSource, /READ_SMS|RECEIVE_SMS/);
    assert.doesNotMatch(verifyOtpSource, /READ_SMS|RECEIVE_SMS/);

    // In-app legal documents exist for both Terms & Privacy links
    assert.ok(LEGAL_DOCUMENT_CONTENT.terms.sections.length >= 3);
    assert.ok(LEGAL_DOCUMENT_CONTENT.privacy.sections.length >= 3);
  });
});
