/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import { SupabaseConfigurationError } from '@/lib/supabase/types';

import { classifyAndMapInvitationError } from '../errors';
import {
  WardenInviteProviderBase,
  useWardenInvite,
} from '../invite-flow-context-core';
import { createInviteFlowController } from '../invite-flow-controller';
import {
  buildWardenInvitationDeepLink,
  extractInvitationToken,
} from '../links';
import { createOwnerInvitationsController } from '../owner-invitations-controller';
import {
  parseAcceptedWardenInvitationPayload,
  parseCreatedWardenInvitationPayload,
  parseRevokedWardenInvitationPayload,
  parseWardenInvitationListPayload,
  resolveInvitationDisplayStatus,
} from '../repository';
import {
  buildWardenInvitationShareable,
  shareWardenInvitationMessage,
} from '../share';
import type {
  InvitationRpcClientLike,
  InvitationRpcResultLike,
} from '../types';
import {
  resolveOwnerInvitationAccess,
  validateCreateInvitationInput,
  validateInvitationExpiryHours,
} from '../validation';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const SAMPLE_RAW_TOKEN = `binro_inv_${'a1b2c3d4'.repeat(8)}`;
const SAMPLE_PROPERTY_ID = '11111111-1111-4111-8111-111111111111';
const SAMPLE_INVITE_ID = '22222222-2222-4222-8222-222222222222';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface MockInvitationRpcOptions {
  createImpl?: (args: {
    p_property_id: string;
    p_invited_phone: string;
    p_expires_in_hours?: number;
  }) => Promise<InvitationRpcResultLike>;
  listImpl?: (args: { p_property_id: string }) => Promise<InvitationRpcResultLike>;
  revokeImpl?: (args: { p_invitation_id: string }) => Promise<InvitationRpcResultLike>;
  acceptImpl?: (args: { p_token: string }) => Promise<InvitationRpcResultLike>;
}

function createMockInvitationRpc(options: MockInvitationRpcOptions = {}) {
  let createCalls = 0;
  let listCalls = 0;
  let revokeCalls = 0;
  let acceptCalls = 0;
  const createArgsHistory: unknown[] = [];
  const acceptArgsHistory: unknown[] = [];

  const client: InvitationRpcClientLike = {
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn === 'create_warden_invitation') {
        createCalls += 1;
        createArgsHistory.push(args);
        if (options.createImpl) {
          return options.createImpl(
            args as {
              p_property_id: string;
              p_invited_phone: string;
              p_expires_in_hours?: number;
            }
          );
        }
        return Promise.resolve({
          data: {
            invitation_id: SAMPLE_INVITE_ID,
            property_id: String(args.p_property_id),
            invited_phone_e164: String(args.p_invited_phone),
            status: 'pending',
            token: SAMPLE_RAW_TOKEN,
            created_at: '2026-12-05T06:00:00.000Z',
            expires_at: '2026-12-12T06:00:00.000Z',
          },
          error: null,
        });
      }

      if (fn === 'list_property_warden_invitations') {
        listCalls += 1;
        if (options.listImpl) {
          return options.listImpl(args as { p_property_id: string });
        }
        return Promise.resolve({
          data: [],
          error: null,
        });
      }

      if (fn === 'revoke_warden_invitation') {
        revokeCalls += 1;
        if (options.revokeImpl) {
          return options.revokeImpl(args as { p_invitation_id: string });
        }
        return Promise.resolve({
          data: {
            invitation_id: String(args.p_invitation_id),
            property_id: SAMPLE_PROPERTY_ID,
            invited_phone_e164: '+919876543210',
            status: 'revoked',
            revoked_at: '2026-12-05T07:00:00.000Z',
            revoked_by: 'owner-1',
          },
          error: null,
        });
      }

      if (fn === 'accept_warden_invitation') {
        acceptCalls += 1;
        acceptArgsHistory.push(args);
        if (options.acceptImpl) {
          return options.acceptImpl(args as { p_token: string });
        }
        return Promise.resolve({
          data: {
            invitation_id: SAMPLE_INVITE_ID,
            property_id: SAMPLE_PROPERTY_ID,
            property_name: 'Sri Sai Residency PG',
            property_member_id: '33333333-3333-4333-8333-333333333333',
            user_id: 'warden-1',
            role: 'warden',
            status: 'active',
            accepted_at: '2026-12-05T08:00:00.000Z',
          },
          error: null,
        });
      }

      throw new Error(`Unexpected RPC call: ${fn}`);
    },
  };

  return {
    client,
    stats() {
      return {
        createCalls,
        listCalls,
        revokeCalls,
        acceptCalls,
        createArgsHistory,
        acceptArgsHistory,
      };
    },
  };
}

describe('Stage 07G Deep Link Parsing, Validation & Access Guards', () => {
  it('builds and parses valid binro-pg://invite/<token>, query, https, and manual tokens without leaking secrets', () => {
    const built = buildWardenInvitationDeepLink(SAMPLE_RAW_TOKEN);
    assert.equal(built, `binro-pg://invite/${SAMPLE_RAW_TOKEN}`);

    const validInputs = [
      built,
      `binro-pg://invite/${SAMPLE_RAW_TOKEN}/`,
      `binro-pg://invite?token=${encodeURIComponent(SAMPLE_RAW_TOKEN)}`,
      `https://binro.example/invite/${SAMPLE_RAW_TOKEN}`,
      `/invite/${SAMPLE_RAW_TOKEN}`,
      `  ${SAMPLE_RAW_TOKEN}  `,
    ];

    for (const candidate of validInputs) {
      const parsed = extractInvitationToken(candidate);
      assert.equal(parsed.ok, true, `Expected valid for ${candidate}`);
      if (parsed.ok) {
        assert.equal(parsed.token, SAMPLE_RAW_TOKEN);
      }
    }

    const secretishBad = `binro-pg://other/${SAMPLE_RAW_TOKEN}`;
    const invalidInputs = [
      '',
      '   ',
      'binro-pg://invite/',
      secretishBad,
      'ftp://invite/abc',
      'binro-pg://invite/has\nnewline',
      'a'.repeat(257),
    ];

    for (const candidate of invalidInputs) {
      const parsed = extractInvitationToken(candidate);
      assert.equal(parsed.ok, false);
      if (!parsed.ok) {
        assert.equal(parsed.error.includes(SAMPLE_RAW_TOKEN), false);
      }
    }
  });

  it('validates expiry strictly within Stage 07F limits (1 to 720 hours) and blocks owner self-invite', () => {
    assert.equal(validateInvitationExpiryHours(1).isValid, true);
    assert.equal(validateInvitationExpiryHours(168).isValid, true);
    assert.equal(validateInvitationExpiryHours(720).isValid, true);
    assert.equal(validateInvitationExpiryHours('48').isValid, true);

    for (const invalid of [0, -1, 721, 24.5, Number.NaN, '', 'abc', '721']) {
      assert.equal(
        validateInvitationExpiryHours(invalid).isValid,
        false,
        `Expected invalid expiry for ${String(invalid)}`
      );
    }

    const selfInvite = validateCreateInvitationInput(
      '98765 43210',
      168,
      '+919876543210'
    );
    assert.equal(selfInvite.isValid, false);
    if (!selfInvite.isValid) {
      assert.match(selfInvite.phoneError ?? '', /own owner mobile/i);
    }

    const validInvite = validateCreateInvitationInput(
      '98765 43211',
      72,
      '+919876543210'
    );
    assert.equal(validInvite.isValid, true);
    if (validInvite.isValid) {
      assert.equal(validInvite.invitedPhoneE164, '+919876543211');
      assert.equal(validInvite.expiresInHours, 72);
    }
  });

  it('authorizes owner invitation management strictly for verified owners and blocks wardens', () => {
    const ownerCheck = resolveOwnerInvitationAccess({
      ownedPropertyCount: 1,
      activeWardenMembershipCount: 0,
      firstPropertyId: SAMPLE_PROPERTY_ID,
      firstPropertyName: 'Sri Sai Residency PG',
    });
    assert.deepEqual(ownerCheck, {
      allowed: true,
      propertyId: SAMPLE_PROPERTY_ID,
      propertyName: 'Sri Sai Residency PG',
    });

    const wardenCheck = resolveOwnerInvitationAccess({
      ownedPropertyCount: 0,
      activeWardenMembershipCount: 1,
      firstPropertyId: null,
      firstPropertyName: null,
    });
    assert.deepEqual(wardenCheck, {
      allowed: false,
      reason: 'warden_only',
    });

    const unonboardedCheck = resolveOwnerInvitationAccess({
      ownedPropertyCount: 0,
      activeWardenMembershipCount: 0,
      firstPropertyId: null,
      firstPropertyName: null,
    });
    assert.deepEqual(unonboardedCheck, {
      allowed: false,
      reason: 'onboarding_required',
    });
  });
});

describe('Stage 07G RPC Parsers & Error Classification', () => {
  it('maps Pending, Accepted, Revoked, and Expired statuses accurately including pending+is_expired', () => {
    const nowMs = Date.parse('2026-12-10T00:00:00.000Z');
    const list = parseWardenInvitationListPayload(
      [
        {
          id: 'inv-pending',
          property_id: SAMPLE_PROPERTY_ID,
          invited_phone_e164: '+919876543210',
          status: 'pending',
          is_expired: false,
          created_by: 'owner-1',
          created_at: '2026-12-05T00:00:00.000Z',
          expires_at: '2026-12-15T00:00:00.000Z',
          accepted_at: null,
          accepted_by: null,
          revoked_at: null,
          revoked_by: null,
        },
        {
          id: 'inv-expired-flag',
          property_id: SAMPLE_PROPERTY_ID,
          invited_phone_e164: '+919876543211',
          status: 'pending',
          is_expired: true,
          created_by: 'owner-1',
          created_at: '2026-12-01T00:00:00.000Z',
          expires_at: '2026-12-02T00:00:00.000Z',
          accepted_at: null,
          accepted_by: null,
          revoked_at: null,
          revoked_by: null,
        },
        {
          id: 'inv-expired-status',
          property_id: SAMPLE_PROPERTY_ID,
          invited_phone_e164: '+919876543212',
          status: 'expired',
          is_expired: true,
          created_by: 'owner-1',
          created_at: '2026-12-01T00:00:00.000Z',
          expires_at: '2026-12-02T00:00:00.000Z',
          accepted_at: null,
          accepted_by: null,
          revoked_at: null,
          revoked_by: null,
        },
        {
          id: 'inv-accepted',
          property_id: SAMPLE_PROPERTY_ID,
          invited_phone_e164: '+919876543213',
          status: 'accepted',
          is_expired: false,
          created_by: 'owner-1',
          created_at: '2026-12-01T00:00:00.000Z',
          expires_at: '2026-12-02T00:00:00.000Z',
          accepted_at: '2026-12-01T10:00:00.000Z',
          accepted_by: 'warden-1',
          revoked_at: null,
          revoked_by: null,
        },
        {
          id: 'inv-revoked',
          property_id: SAMPLE_PROPERTY_ID,
          invited_phone_e164: '+919876543214',
          status: 'revoked',
          is_expired: false,
          created_by: 'owner-1',
          created_at: '2026-12-01T00:00:00.000Z',
          expires_at: '2026-12-02T00:00:00.000Z',
          accepted_at: null,
          accepted_by: null,
          revoked_at: '2026-12-01T08:00:00.000Z',
          revoked_by: 'owner-1',
        },
      ],
      nowMs
    );

    assert.deepEqual(
      list.map((item) => item.status),
      ['pending', 'expired', 'expired', 'accepted', 'revoked']
    );

    // Terminal accepted/revoked states remain intact even if clock is past expires_at
    assert.equal(
      resolveInvitationDisplayStatus({
        rawStatus: 'accepted',
        isExpiredFlag: true,
        expiresAt: '2026-12-01T00:00:00.000Z',
        nowMs,
      }),
      'accepted'
    );
  });

  it('parses create, revoke, and accept payloads strictly and classifies all Stage 07F SQLSTATE errors', () => {
    const created = parseCreatedWardenInvitationPayload({
      invitation_id: SAMPLE_INVITE_ID,
      property_id: SAMPLE_PROPERTY_ID,
      invited_phone_e164: '+919876543210',
      status: 'pending',
      token: SAMPLE_RAW_TOKEN,
      created_at: '2026-12-05T06:00:00.000Z',
      expires_at: '2026-12-12T06:00:00.000Z',
    });
    assert.equal(created.invitationId, SAMPLE_INVITE_ID);

    const revoked = parseRevokedWardenInvitationPayload({
      invitation_id: SAMPLE_INVITE_ID,
      property_id: SAMPLE_PROPERTY_ID,
      invited_phone_e164: '+919876543210',
      status: 'revoked',
      revoked_at: '2026-12-05T07:00:00.000Z',
      revoked_by: 'owner-1',
    });
    assert.equal(revoked.status, 'revoked');

    const accepted = parseAcceptedWardenInvitationPayload({
      invitation_id: SAMPLE_INVITE_ID,
      property_id: SAMPLE_PROPERTY_ID,
      property_name: 'Sri Sai Residency PG',
      property_member_id: '33333333-3333-4333-8333-333333333333',
      user_id: 'warden-1',
      role: 'warden',
      status: 'active',
      accepted_at: '2026-12-05T08:00:00.000Z',
    });
    assert.equal(accepted.propertyName, 'Sri Sai Residency PG');
    assert.equal(accepted.role, 'warden');

    assert.equal(
      classifyAndMapInvitationError(
        new SupabaseConfigurationError('missing env', []),
        'accept'
      ).category,
      'config'
    );
    assert.equal(
      classifyAndMapInvitationError(
        {
          code: '42501',
          message: 'Verified phone number does not match the invited phone number',
        },
        'accept'
      ).category,
      'phone_mismatch'
    );
    assert.equal(
      classifyAndMapInvitationError(
        { code: '23514', message: 'Warden invitation has expired' },
        'accept'
      ).category,
      'expired'
    );
    assert.equal(
      classifyAndMapInvitationError(
        { code: '23514', message: 'Warden invitation has been revoked' },
        'accept'
      ).category,
      'revoked'
    );
    assert.equal(
      classifyAndMapInvitationError(
        { code: '23514', message: 'Warden invitation has already been accepted' },
        'accept'
      ).category,
      'already_accepted'
    );
    assert.equal(
      classifyAndMapInvitationError(
        { code: '23514', message: 'Invalid or unrecognized warden invitation token' },
        'accept'
      ).category,
      'invalid_token'
    );
    assert.equal(
      classifyAndMapInvitationError(
        {
          code: '23514',
          message: 'Property owner cannot accept a warden invitation for their own property',
        },
        'accept'
      ).category,
      'owner_self_accept'
    );
    assert.equal(
      classifyAndMapInvitationError(
        {
          code: '23514',
          message: 'User already has an existing membership for this property',
        },
        'accept'
      ).category,
      'existing_membership'
    );
    assert.equal(
      classifyAndMapInvitationError(
        {
          code: '23514',
          message:
            'Cannot accept warden invitation for an inactive or archived property',
        },
        'accept'
      ).category,
      'inactive_property'
    );
    assert.equal(
      classifyAndMapInvitationError(
        {
          code: '42501',
          message: 'Only the property owner may view warden invitations',
        },
        'list'
      ).category,
      'permission'
    );
  });
});

describe('Stage 07G Owner Invitation Management & Share Controller', () => {
  it('creates an invitation, prevents duplicate concurrent creation, builds share payload, and revokes cleanly', async () => {
    const createGate = createDeferred<InvitationRpcResultLike>();
    let revokedDone = false;

    const mock = createMockInvitationRpc({
      createImpl: () => createGate.promise,
      listImpl: async () => ({
        data: [
          {
            id: SAMPLE_INVITE_ID,
            property_id: SAMPLE_PROPERTY_ID,
            invited_phone_e164: '+919876543211',
            status: revokedDone ? 'revoked' : 'pending',
            is_expired: false,
            created_by: 'owner-1',
            created_at: '2026-12-05T06:00:00.000Z',
            expires_at: '2026-12-12T06:00:00.000Z',
            accepted_at: null,
            accepted_by: null,
            revoked_at: revokedDone ? '2026-12-05T07:00:00.000Z' : null,
            revoked_by: revokedDone ? 'owner-1' : null,
          },
        ],
        error: null,
      }),
      revokeImpl: async () => {
        revokedDone = true;
        return {
          data: {
            invitation_id: SAMPLE_INVITE_ID,
            property_id: SAMPLE_PROPERTY_ID,
            invited_phone_e164: '+919876543211',
            status: 'revoked',
            revoked_at: '2026-12-05T07:00:00.000Z',
            revoked_by: 'owner-1',
          },
          error: null,
        };
      },
    });

    const controller = createOwnerInvitationsController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    controller.setProperty(SAMPLE_PROPERTY_ID, 'Sri Sai Residency PG');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(controller.getSnapshot().loadStatus, 'ready');

    // Concurrent create clicks must send only 1 RPC call.
    const p1 = controller.createInvitation({
      invitedPhone: '98765 43211',
      expiresInHours: 168,
      ownerPhoneE164: '+919876543210',
    });
    const p2 = controller.createInvitation({
      invitedPhone: '98765 43211',
      expiresInHours: 168,
      ownerPhoneE164: '+919876543210',
    });

    createGate.resolve({
      data: {
        invitation_id: SAMPLE_INVITE_ID,
        property_id: SAMPLE_PROPERTY_ID,
        invited_phone_e164: '+919876543211',
        status: 'pending',
        token: SAMPLE_RAW_TOKEN,
        created_at: '2026-12-05T06:00:00.000Z',
        expires_at: '2026-12-12T06:00:00.000Z',
      },
      error: null,
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, false);
    assert.equal(mock.stats().createCalls, 1);
    assert.deepEqual(mock.stats().createArgsHistory[0], {
      p_property_id: SAMPLE_PROPERTY_ID,
      p_invited_phone: '+919876543211',
      p_expires_in_hours: 168,
    });

    const snapAfterCreate = controller.getSnapshot();
    assert.ok(snapAfterCreate.recentShareable);
    assert.equal(
      snapAfterCreate.recentShareable?.deepLink,
      `binro-pg://invite/${SAMPLE_RAW_TOKEN}`
    );
    assert.match(
      snapAfterCreate.recentShareable?.shareMessage ?? '',
      /Sri Sai Residency PG/
    );

    // Share adapter: shared, dismissed, and unavailable handled cleanly
    const sharedOutcome = await shareWardenInvitationMessage(
      snapAfterCreate.recentShareable!,
      {
        async share() {
          return { action: 'sharedAction' };
        },
      }
    );
    assert.equal(sharedOutcome.status, 'shared');

    const dismissedOutcome = await shareWardenInvitationMessage(
      snapAfterCreate.recentShareable!,
      {
        async share() {
          return { action: 'dismissedAction' };
        },
      }
    );
    assert.equal(dismissedOutcome.status, 'dismissed');

    const unavailableOutcome = await shareWardenInvitationMessage(
      snapAfterCreate.recentShareable!,
      {
        async share() {
          throw new Error('share sheet unavailable');
        },
      }
    );
    assert.equal(unavailableOutcome.status, 'unavailable');

    // Revoke pending invitation updates list and clears one-time shareable
    const revokeRes = await controller.revokeInvitation(SAMPLE_INVITE_ID);
    assert.equal(revokeRes.ok, true);
    assert.equal(controller.getSnapshot().recentShareable, null);
    assert.equal(controller.getSnapshot().invitations[0]?.status, 'revoked');

    controller.dispose();
  });

  it('builds share message without leaking token outside share message', () => {
    const shareable = buildWardenInvitationShareable({
      created: {
        invitationId: SAMPLE_INVITE_ID,
        propertyId: SAMPLE_PROPERTY_ID,
        invitedPhoneE164: '+919876543211',
        status: 'pending',
        token: SAMPLE_RAW_TOKEN,
        createdAt: '2026-12-05T06:00:00.000Z',
        expiresAt: '2026-12-12T06:00:00.000Z',
      },
      propertyName: 'Lakshmi Boys PG',
    });

    assert.equal(shareable.deepLink, `binro-pg://invite/${SAMPLE_RAW_TOKEN}`);
    assert.match(shareable.shareMessage, /Lakshmi Boys PG/);
    assert.match(shareable.shareMessage, /\+91 98765 43211/);
    assert.equal(shareable.shareMessage.includes(shareable.deepLink), true);
  });
});

describe('Stage 07G Warden Acceptance Flow, Concurrency & Token Security', () => {
  it('holds token in memory across unauthenticated OTP sign-in, prevents double-accept, and clears token on completion', async () => {
    const acceptGate = createDeferred<InvitationRpcResultLike>();
    let onAcceptedCalls = 0;

    const mock = createMockInvitationRpc({
      acceptImpl: () => acceptGate.promise,
    });

    const controller = createInviteFlowController({
      resolveClient: () => ({ ok: true, client: mock.client }),
      onAccepted: () => {
        onAcceptedCalls += 1;
      },
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: false,
      userId: null,
    });

    const staged = controller.stageTokenFromDeepLink(
      `binro-pg://invite/${SAMPLE_RAW_TOKEN}`
    );
    assert.equal(staged.ok, true);
    assert.equal(controller.getSnapshot().hasPendingToken, true);
    assert.equal(controller.getSnapshot().acceptanceStatus, 'staged');

    // Snapshot never exposes the raw token string
    assert.equal(
      JSON.stringify(controller.getSnapshot()).includes(SAMPLE_RAW_TOKEN),
      false
    );

    // Unauthenticated attempt does NOT call RPC and keeps token in memory
    const unauthAttempt = await controller.acceptPendingInvitation();
    assert.equal(unauthAttempt.ok, false);
    assert.equal(unauthAttempt.category, 'auth');
    assert.equal(mock.stats().acceptCalls, 0);
    assert.equal(controller.getSnapshot().hasPendingToken, true);

    // User finishes OTP sign-in
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'warden-1',
    });

    // Duplicate concurrent accept calls trigger only 1 RPC
    const a1 = controller.acceptPendingInvitation();
    const a2 = controller.acceptPendingInvitation();

    acceptGate.resolve({
      data: {
        invitation_id: SAMPLE_INVITE_ID,
        property_id: SAMPLE_PROPERTY_ID,
        property_name: 'Sri Sai Residency PG',
        property_member_id: '33333333-3333-4333-8333-333333333333',
        user_id: 'warden-1',
        role: 'warden',
        status: 'active',
        accepted_at: '2026-12-05T08:00:00.000Z',
      },
      error: null,
    });

    const [res1, res2] = await Promise.all([a1, a2]);
    assert.equal(res1.ok, true);
    assert.equal(res2.ok, false);
    assert.equal(mock.stats().acceptCalls, 1);
    assert.equal(onAcceptedCalls, 1);
    assert.deepEqual(mock.stats().acceptArgsHistory[0], {
      p_token: SAMPLE_RAW_TOKEN,
    });

    // Token cleared from memory upon success
    assert.equal(controller.getSnapshot().hasPendingToken, false);
    assert.equal(controller.getSnapshot().acceptanceStatus, 'accepted');
    assert.equal(
      controller.getSnapshot().acceptedResult?.propertyName,
      'Sri Sai Residency PG'
    );

    controller.dispose();
  });

  it('retains token across phone_mismatch account switch and clears token on terminal errors or cancel', async () => {
    type AcceptMockMode =
      | 'mismatch'
      | 'success'
      | 'expired'
      | 'revoked'
      | 'already_accepted'
      | 'invalid'
      | 'owner_self'
      | 'existing_member';
    let mode: AcceptMockMode = 'mismatch';

    const mock = createMockInvitationRpc({
      async acceptImpl() {
        switch (mode) {
          case 'mismatch':
            return {
              data: null,
              error: {
                code: '42501',
                message: 'Verified phone number does not match the invited phone number',
              },
            };
          case 'expired':
            return {
              data: null,
              error: { code: '23514', message: 'Warden invitation has expired' },
            };
          case 'revoked':
            return {
              data: null,
              error: { code: '23514', message: 'Warden invitation has been revoked' },
            };
          case 'already_accepted':
            return {
              data: null,
              error: {
                code: '23514',
                message: 'Warden invitation has already been accepted',
              },
            };
          case 'invalid':
            return {
              data: null,
              error: {
                code: '23514',
                message: 'Invalid or unrecognized warden invitation token',
              },
            };
          case 'owner_self':
            return {
              data: null,
              error: {
                code: '23514',
                message:
                  'Property owner cannot accept a warden invitation for their own property',
              },
            };
          case 'existing_member':
            return {
              data: null,
              error: {
                code: '23514',
                message: 'User already has an existing membership for this property',
              },
            };
          default:
            return {
              data: {
                invitation_id: SAMPLE_INVITE_ID,
                property_id: SAMPLE_PROPERTY_ID,
                property_name: 'Sri Sai Residency PG',
                property_member_id: '33333333-3333-4333-8333-333333333333',
                user_id: 'warden-2',
                role: 'warden',
                status: 'active',
                accepted_at: '2026-12-05T08:00:00.000Z',
              },
              error: null,
            };
        }
      },
    });

    const controller = createInviteFlowController({
      resolveClient: () => ({ ok: true, client: mock.client }),
    });

    // Phone mismatch keeps token in memory for account switch
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'wrong-user',
    });
    controller.stageTokenFromDeepLink(SAMPLE_RAW_TOKEN);
    const mismatchRes = await controller.acceptPendingInvitation();
    assert.equal(mismatchRes.ok, false);
    assert.equal(mismatchRes.category, 'phone_mismatch');
    assert.equal(controller.getSnapshot().hasPendingToken, true);

    // Switch account to invited user -> error clears to staged and succeeds
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: false,
      userId: null,
    });
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'warden-2',
    });
    assert.equal(controller.getSnapshot().acceptanceStatus, 'staged');
    mode = 'success';
    const switchSuccess = await controller.acceptPendingInvitation();
    assert.equal(switchSuccess.ok, true);
    assert.equal(controller.getSnapshot().hasPendingToken, false);

    // Every terminal failure clears token immediately
    const terminalCases: [AcceptMockMode, string][] = [
      ['expired', 'expired'],
      ['revoked', 'revoked'],
      ['already_accepted', 'already_accepted'],
      ['invalid', 'invalid_token'],
      ['owner_self', 'owner_self_accept'],
      ['existing_member', 'existing_membership'],
    ];

    for (const [nextMode, expectedCategory] of terminalCases) {
      mode = nextMode;
      controller.stageTokenFromDeepLink(SAMPLE_RAW_TOKEN);
      assert.equal(controller.getSnapshot().hasPendingToken, true);
      const outcome = await controller.acceptPendingInvitation();
      assert.equal(outcome.ok, false);
      assert.equal(outcome.category, expectedCategory);
      assert.equal(
        controller.getSnapshot().hasPendingToken,
        false,
        `Token must be cleared after terminal error: ${nextMode}`
      );
    }

    // Explicit cancel clears staged token immediately
    controller.stageTokenFromDeepLink(SAMPLE_RAW_TOKEN);
    assert.equal(controller.getSnapshot().hasPendingToken, true);
    controller.cancelInviteFlow();
    assert.equal(controller.getSnapshot().hasPendingToken, false);
    assert.equal(controller.getSnapshot().acceptanceStatus, 'idle');

    controller.dispose();
  });

  it('never logs raw tokens, never writes property_members directly, and renders WardenInviteProviderBase cleanly', async () => {
    const loggedLines: string[] = [];
    const origLog = console.log;
    const origInfo = console.info;
    const origWarn = console.warn;
    const origError = console.error;
    const capture = (...args: unknown[]) => {
      loggedLines.push(args.map((a) => String(a)).join(' '));
    };
    console.log = capture;
    console.info = capture;
    console.warn = capture;
    console.error = capture;

    try {
      const mock = createMockInvitationRpc();
      const flowController = createInviteFlowController({
        resolveClient: () => ({ ok: true, client: mock.client }),
      });
      flowController.syncAuthState({
        isLoading: false,
        isAuthenticated: true,
        userId: 'warden-1',
      });
      flowController.stageTokenFromDeepLink(`binro-pg://invite/${SAMPLE_RAW_TOKEN}`);
      await flowController.acceptPendingInvitation();
      flowController.dispose();

      const ownerController = createOwnerInvitationsController({
        resolveClient: () => ({ ok: true, client: mock.client }),
      });
      ownerController.setProperty(SAMPLE_PROPERTY_ID, 'Sri Sai PG');
      await ownerController.createInvitation({
        invitedPhone: '9876543211',
        expiresInHours: 24,
      });
      ownerController.dispose();
    } finally {
      console.log = origLog;
      console.info = origInfo;
      console.warn = origWarn;
      console.error = origError;
    }

    assert.equal(
      loggedLines.some((line) => line.includes(SAMPLE_RAW_TOKEN)),
      false
    );

    // Static check: no direct property_members writes or SecureStore/AsyncStorage token persistence in Stage 07G files
    const stage07gFiles = [
      'src/features/invitations/links.ts',
      'src/features/invitations/errors.ts',
      'src/features/invitations/repository.ts',
      'src/features/invitations/share.ts',
      'src/features/invitations/owner-invitations-controller.ts',
      'src/features/invitations/invite-flow-controller.ts',
      'src/features/invitations/invite-flow-context-core.tsx',
      'src/features/invitations/InviteFlowContext.tsx',
      'src/app/(app)/staff/index.tsx',
      'src/app/(auth)/invite/index.tsx',
      'src/app/(auth)/invite/[token].tsx',
    ];
    for (const relPath of stage07gFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
      assert.equal(
        content.includes("from('property_members')") ||
          content.includes('from("property_members")'),
        false,
        `Forbidden direct property_members access in ${relPath}`
      );
      assert.equal(
        content.includes('SecureStore') || content.includes('AsyncStorage'),
        false,
        `Forbidden persistent token storage import in ${relPath}`
      );
    }

    // SSR render check for WardenInviteProviderBase
    const mock = createMockInvitationRpc();
    function Probe() {
      const invite = useWardenInvite();
      return React.createElement(
        'span',
        null,
        `${String(invite.hasPendingToken)}:${invite.acceptanceStatus}:${typeof invite.stageTokenFromDeepLink}:${typeof invite.acceptPendingInvitation}:${typeof invite.cancelInviteFlow}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        WardenInviteProviderBase,
        {
          auth: { isLoading: false, isAuthenticated: false, userId: null },
          resolveClient: () => ({ ok: true as const, client: mock.client }),
        },
        React.createElement(Probe)
      )
    );
    assert.equal(html, '<span>false:idle:function:function:function</span>');
  });
});
