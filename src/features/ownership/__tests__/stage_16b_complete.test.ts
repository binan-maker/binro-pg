/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import React from 'react';
import { describe, it } from 'node:test';

import { createPropertyInvalidationBus } from '@/features/access/property-invalidation';
import {
  evaluateRouteNavigation,
  resolveRouteAccessGuards,
  type RoutingSnapshotInput,
} from '@/features/access/route-guards';
import { APP_ROUTES } from '@/types/navigation';
import type { Json } from '@/lib/supabase/types';

import {
  fetchCallerProfileFullName,
  fetchOwnedBusinessesWithProperties,
} from '../business-repository';
import {
  createIncomingTransferController,
  type IncomingTransferController,
} from '../incoming-transfer-controller';
import {
  createOutgoingTransferController,
  type OutgoingTransferController,
} from '../outgoing-transfer-controller';
import { OwnershipProviderBase, useOwnership } from '../ownership-context-core';
import type {
  AcceptedOwnershipTransfer,
  OwnershipBusinessAdapter,
  OwnershipRpcClientLike,
  OwnershipRpcResultLike,
} from '../types';
import {
  formatTransferDateTime,
  getOwnershipTransferStatusMeta,
  validateAcceptTransferOwnerName,
  validateCancelTransferReason,
  validateOutgoingTransferInput,
} from '../validation';

const require = createRequire(import.meta.url);
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};

const OWNER_1 = '11111111-1111-4111-8111-111111111111';
const OWNER_2 = '22222222-2222-4222-8222-222222222222';
const BIZ_1 = '33333333-3333-4333-8333-333333333333';
const BIZ_2 = '44444444-4444-4444-8444-444444444444';
const PROP_1 = '55555555-5555-4555-8555-555555555555';
const PROP_2 = '66666666-6666-4666-8666-666666666666';
const PROP_3 = '77777777-7777-4777-8777-777777777777';
const XFER_1 = '88888888-8888-4888-8888-888888888888';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeRoutingInput(
  overrides: Partial<RoutingSnapshotInput> = {}
): RoutingSnapshotInput {
  return {
    isAuthLoading: false,
    isAuthenticated: true,
    accessStatus: 'owner',
    activeRole: 'owner',
    onboardingStatus: 'completed',
    hasOnboardingCompletion: false,
    hasPendingToken: false,
    inactiveMembershipCount: 0,
    archivedPropertyCount: 0,
    incomingTransferStatus: 'ready',
    hasPendingIncomingTransfer: false,
    ...overrides,
  };
}

function createMockBusinessAdapter(config?: {
  businesses?: unknown[];
  links?: unknown[];
  properties?: unknown[];
  profileFullName?: string | null;
  businessesError?: { code?: string; message: string };
}): OwnershipBusinessAdapter {
  return {
    async selectOwnedBusinesses() {
      if (config?.businessesError) {
        return { data: null, error: config.businessesError };
      }
      return { data: config?.businesses ?? [], error: null };
    },
    async selectBusinessPropertyLinks() {
      return { data: config?.links ?? [], error: null };
    },
    async selectOwnedPropertySummaries() {
      return { data: config?.properties ?? [], error: null };
    },
    async selectOwnProfileFullName(userId: string) {
      return {
        data: [
          {
            id: userId,
            full_name: config?.profileFullName ?? null,
          },
        ],
        error: null,
      };
    },
  };
}

describe('Stage 16B Complete Ownership Transfer Integration', () => {
  it('1. Queries businesses and linked properties safely for 1:1, 1:N, and N:M owners without leaking warden-owned businesses', async () => {
    const adapter = createMockBusinessAdapter({
      businesses: [
        {
          id: BIZ_1,
          name: 'Sri Sai PG Group',
          legal_name: 'Sri Sai Hospitality LLP',
          status: 'active',
          owner_user_id: OWNER_1,
          onboarding_status: 'accepted',
          created_at: '2026-10-01T00:00:00Z',
          updated_at: '2026-10-02T00:00:00Z',
        },
        {
          id: BIZ_2,
          name: 'Metro Hostels',
          legal_name: null,
          status: 'active',
          owner_user_id: OWNER_1,
          onboarding_status: 'accepted',
          created_at: '2026-11-01T00:00:00Z',
          updated_at: '2026-11-02T00:00:00Z',
        },
        // Row returned by RLS for a business where caller is only a warden must be excluded!
        {
          id: '99999999-9999-4999-8999-999999999999',
          name: 'Other Owner PG',
          legal_name: null,
          status: 'active',
          owner_user_id: OWNER_2,
          onboarding_status: 'accepted',
          created_at: '2026-11-05T00:00:00Z',
          updated_at: '2026-11-05T00:00:00Z',
        },
      ],
      links: [
        { business_id: BIZ_1, property_id: PROP_1 },
        { business_id: BIZ_1, property_id: PROP_2 },
        { business_id: BIZ_2, property_id: PROP_3 },
      ],
      properties: [
        {
          id: PROP_2,
          owner_user_id: OWNER_1,
          name: 'Koramangala Annex',
          city: 'Bengaluru',
          state: 'Karnataka',
          status: 'archived',
        },
        {
          id: PROP_1,
          owner_user_id: OWNER_1,
          name: 'BTM Main Wing',
          city: 'Bengaluru',
          state: 'Karnataka',
          status: 'active',
        },
        {
          id: PROP_3,
          owner_user_id: OWNER_1,
          name: 'Indiranagar Mens PG',
          city: 'Bengaluru',
          state: 'Karnataka',
          status: 'active',
        },
      ],
      profileFullName: 'Ramesh Kumar',
    });

    const businesses = await fetchOwnedBusinessesWithProperties(adapter, OWNER_1);
    assert.equal(businesses.length, 2);
    assert.equal(businesses[0]?.id, BIZ_1);
    assert.equal(businesses[0]?.properties.length, 2);
    // Active property sorted before archived
    assert.equal(businesses[0]?.properties[0]?.propertyId, PROP_1);
    assert.equal(businesses[0]?.properties[1]?.propertyId, PROP_2);
    assert.equal(businesses[1]?.id, BIZ_2);
    assert.equal(businesses[1]?.properties.length, 1);
    assert.equal(businesses[1]?.properties[0]?.propertyId, PROP_3);

    const profileName = await fetchCallerProfileFullName(adapter, OWNER_1);
    assert.equal(profileName, 'Ramesh Kumar');

    const failAdapter = createMockBusinessAdapter({
      businessesError: { code: '42501', message: 'permission denied' },
    });
    await assert.rejects(() =>
      fetchOwnedBusinessesWithProperties(failAdapter, OWNER_1)
    );
  });

  it('2. Validates Indian phone numbers, optional names, expiry bounds, cancel reasons, and status metadata', () => {
    const valid = validateOutgoingTransferInput({
      businessId: BIZ_1,
      targetOwnerPhone: '98765 43210',
      targetOwnerName: '  Suresh   Reddy  ',
      expiresInDays: undefined,
    });
    assert.equal(valid.isValid, true);
    if (valid.isValid) {
      assert.equal(valid.payload.targetOwnerPhoneE164, '+919876543210');
      assert.equal(valid.payload.targetOwnerName, 'Suresh Reddy');
      assert.equal(valid.payload.expiresInDays, 14);
    }

    const badPhone = validateOutgoingTransferInput({
      businessId: BIZ_1,
      targetOwnerPhone: '+14155552671',
      expiresInDays: 14,
    });
    assert.equal(badPhone.isValid, false);
    if (!badPhone.isValid) {
      assert.ok(badPhone.errors.targetOwnerPhone);
    }

    const badDays = validateOutgoingTransferInput({
      businessId: BIZ_1,
      targetOwnerPhone: '+919876543210',
      expiresInDays: 91,
    });
    assert.equal(badDays.isValid, false);
    if (!badDays.isValid) {
      assert.ok(badDays.errors.expiresInDays);
    }

    const blankAcceptName = validateAcceptTransferOwnerName('   ');
    assert.deepEqual(blankAcceptName, {
      isValid: true,
      ownerFullName: null,
      error: null,
    });

    const controlAcceptName = validateAcceptTransferOwnerName('Bad\u0007Name');
    assert.equal(controlAcceptName.isValid, false);

    const longReason = validateCancelTransferReason('a'.repeat(501));
    assert.equal(longReason.isValid, false);

    assert.equal(
      getOwnershipTransferStatusMeta('pending_acceptance').label,
      'Pending Acceptance'
    );
    assert.equal(getOwnershipTransferStatusMeta('accepted').tone, 'success');
    assert.equal(formatTransferDateTime(null), 'Not available');
  });

  it('3. Discovers incoming transfers prior to onboarding, protects against auth switches, prevents duplicate accept, and refreshes access/invalidation', async () => {
    const fixedNow = Date.parse('2026-12-10T12:00:00.000Z');
    const firstPendingDeferred =
      createDeferred<OwnershipRpcResultLike<Json[]>>();
    let acceptCalls = 0;
    const acceptedEvents: AcceptedOwnershipTransfer[] = [];
    const bus = createPropertyInvalidationBus();
    let invalidatedCount = 0;
    bus.subscribe(() => {
      invalidatedCount += 1;
    });

    let rpcMode: 'success' | 'phone_mismatch' | 'expired' = 'success';

    const rpcClient: OwnershipRpcClientLike = {
      rpc(fn: string, args?: unknown) {
        if (fn === 'get_my_pending_ownership_transfers') {
          return firstPendingDeferred.promise as never;
        }
        if (fn === 'accept_business_ownership_transfer') {
          acceptCalls += 1;
          if (rpcMode === 'phone_mismatch') {
            return Promise.resolve({
              data: null,
              error: {
                code: '42501',
                message:
                  'Verified phone number does not match this ownership transfer',
              },
            }) as never;
          }
          if (rpcMode === 'expired') {
            return Promise.resolve({
              data: null,
              error: {
                code: '23514',
                message: 'Ownership transfer has expired',
              },
            }) as never;
          }
          const typedArgs = args as {
            p_transfer_id: string;
            p_owner_full_name: string | null;
          };
          assert.equal(typedArgs.p_transfer_id, XFER_1);
          assert.equal(typedArgs.p_owner_full_name, null);
          return Promise.resolve({
            data: {
              transfer_id: XFER_1,
              business_id: BIZ_1,
              business_name: 'Sri Sai PG Group',
              previous_owner_user_id: OWNER_1,
              owner_user_id: OWNER_2,
              property_ids: [PROP_1, PROP_2],
              first_property_id: PROP_1,
              revoked_warden_membership_count: 1,
              status: 'accepted',
              accepted_at: '2026-12-10T12:05:00.000Z',
            },
            error: null,
          }) as never;
        }
        throw new Error(`Unexpected RPC call: ${fn}`);
      },
    };

    const controller: IncomingTransferController = createIncomingTransferController(
      {
        resolveRpcClient: () => ({ ok: true, client: rpcClient }),
        resolveBusinessAdapter: () => ({
          ok: true,
          adapter: createMockBusinessAdapter({ profileFullName: null }),
        }),
        now: () => fixedNow,
        onAccepted: async (result) => {
          acceptedEvents.push(result);
          for (const propertyId of result.propertyIds) {
            bus.publish({
              propertyId,
              userId: result.ownerUserId,
              source: 'ownership',
              domains: ['property', 'staff', 'home'],
              reason: 'confirmed',
            });
          }
        },
      }
    );

    // Trigger load for OWNER_2, then test sign-out stale-response protection
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: OWNER_2,
    });
    assert.equal(controller.getSnapshot().status, 'loading');

    // Sign out BEFORE first request resolves -> stale response must be discarded!
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: false,
      userId: null,
    });
    assert.equal(controller.getSnapshot().status, 'unauthenticated');
    assert.equal(controller.getSnapshot().hasPendingTransfer, false);

    firstPendingDeferred.resolve({
      data: [
        {
          transfer_id: XFER_1,
          business_id: BIZ_1,
          business_name: 'Sri Sai PG Group',
          legal_name: null,
          target_owner_name: 'Recipient Owner',
          target_owner_phone_e164: '+919888877777',
          status: 'pending_acceptance',
          property_count: 2,
          property_names: ['BTM Main Wing', 'Koramangala Annex'],
          expires_at: '2026-12-20T12:00:00.000Z',
          created_at: '2026-12-10T10:00:00.000Z',
        },
      ],
      error: null,
    });
    await Promise.resolve();
    assert.equal(controller.getSnapshot().status, 'unauthenticated');

    // Re-sign-in cleanly with live pending transfer
    const freshClient: OwnershipRpcClientLike = {
      ...rpcClient,
      rpc(fn: string, args?: unknown) {
        if (fn === 'get_my_pending_ownership_transfers') {
          return Promise.resolve({
            data: [
              {
                transfer_id: XFER_1,
                business_id: BIZ_1,
                business_name: 'Sri Sai PG Group',
                legal_name: 'Sri Sai LLP',
                target_owner_name: 'Recipient Owner',
                target_owner_phone_e164: '+919888877777',
                status: 'pending_acceptance',
                property_count: 2,
                property_names: ['BTM Main Wing', 'Koramangala Annex'],
                expires_at: '2026-12-20T12:00:00.000Z',
                created_at: '2026-12-10T10:00:00.000Z',
              },
            ],
            error: null,
          }) as never;
        }
        return rpcClient.rpc(fn as never, args as never);
      },
    };

    const liveController = createIncomingTransferController({
      resolveRpcClient: () => ({ ok: true, client: freshClient }),
      resolveBusinessAdapter: () => ({
        ok: true,
        adapter: createMockBusinessAdapter({ profileFullName: null }),
      }),
      now: () => fixedNow,
      onAccepted: async (result) => {
        acceptedEvents.push(result);
        for (const propertyId of result.propertyIds) {
          bus.publish({
            propertyId,
            userId: result.ownerUserId,
            source: 'ownership',
            domains: ['property', 'staff', 'home'],
            reason: 'confirmed',
          });
        }
      },
    });

    liveController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: OWNER_2,
    });
    await liveController.refreshPendingTransfers();

    assert.equal(liveController.getSnapshot().status, 'ready');
    assert.equal(liveController.getSnapshot().hasPendingTransfer, true);
    assert.equal(liveController.getSnapshot().transfers.length, 1);

    // Test non-terminal phone mismatch error keeps pending list intact
    rpcMode = 'phone_mismatch';
    const mismatchOutcome = await liveController.acceptTransfer(XFER_1);
    assert.equal(mismatchOutcome.ok, false);
    if (!mismatchOutcome.ok) {
      assert.equal(mismatchOutcome.category, 'phone_mismatch');
      assert.equal(mismatchOutcome.isTerminalTransferError, false);
    }
    assert.equal(liveController.getSnapshot().transfers.length, 1);

    // Test happy path acceptance + duplicate submit guard
    rpcMode = 'success';
    acceptCalls = 0;
    const [acceptA, acceptB] = await Promise.all([
      liveController.acceptTransfer(XFER_1, null),
      liveController.acceptTransfer(XFER_1, null),
    ]);
    assert.equal(acceptA.ok, true);
    assert.equal(acceptB.ok, false);
    assert.equal(acceptCalls, 1);
    assert.equal(liveController.getSnapshot().acceptStatus, 'accepted');
    assert.equal(liveController.getSnapshot().hasPendingTransfer, false);
    assert.equal(acceptedEvents.length, 1);
    assert.equal(acceptedEvents[0]?.revokedWardenMembershipCount, 1);
    assert.equal(invalidatedCount, 2);

    // Test terminal error removal
    const expiredController = createIncomingTransferController({
      resolveRpcClient: () => ({ ok: true, client: freshClient }),
      now: () => fixedNow,
    });
    expiredController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: OWNER_2,
    });
    await expiredController.refreshPendingTransfers();
    assert.equal(expiredController.getSnapshot().transfers.length, 1);
    rpcMode = 'expired';
    const expOutcome = await expiredController.acceptTransfer(XFER_1);
    assert.equal(expOutcome.ok, false);
    if (!expOutcome.ok) {
      assert.equal(expOutcome.isTerminalTransferError, true);
    }
    assert.equal(expiredController.getSnapshot().transfers.length, 0);

    controller.dispose();
    liveController.dispose();
    expiredController.dispose();
  });

  it('4. Manages outgoing ownership transfer lifecycle: initiate, restart recovery, server-gated cancel, network retry, and ownership loss refresh', async () => {
    const fixedNow = Date.parse('2026-12-10T12:00:00.000Z');
    let serverTransferState:
      | 'none'
      | 'pending_other_initiator'
      | 'pending_self'
      | 'cancelled'
      | 'accepted'
      | 'ownership_lost' = 'none';
    let networkFailOnce = false;
    let ownershipChangedSignals = 0;

    const businessAdapter = createMockBusinessAdapter({
      businesses: [
        {
          id: BIZ_1,
          name: 'Sri Sai PG Group',
          legal_name: null,
          status: 'active',
          owner_user_id: OWNER_1,
          onboarding_status: 'accepted',
          created_at: '2026-10-01T00:00:00Z',
          updated_at: '2026-10-02T00:00:00Z',
        },
        {
          id: BIZ_2,
          name: 'Metro Hostels',
          legal_name: null,
          status: 'active',
          owner_user_id: OWNER_1,
          onboarding_status: 'accepted',
          created_at: '2026-11-01T00:00:00Z',
          updated_at: '2026-11-02T00:00:00Z',
        },
      ],
      links: [
        { business_id: BIZ_1, property_id: PROP_1 },
        { business_id: BIZ_2, property_id: PROP_2 },
      ],
      properties: [
        {
          id: PROP_1,
          owner_user_id: OWNER_1,
          name: 'BTM Main Wing',
          city: 'Bengaluru',
          state: 'Karnataka',
          status: 'active',
        },
        {
          id: PROP_2,
          owner_user_id: OWNER_1,
          name: 'Metro Hostel HSR',
          city: 'Bengaluru',
          state: 'Karnataka',
          status: 'active',
        },
      ],
    });

    const rpcClient: OwnershipRpcClientLike = {
      rpc(fn: string, args?: unknown) {
        if (fn === 'get_my_business_ownership_transfer') {
          const typed = args as { p_business_id: string };
          if (serverTransferState === 'ownership_lost') {
            return Promise.resolve({
              data: null,
              error: {
                code: '42501',
                message:
                  'Only the current business owner may view ownership transfer details',
              },
            }) as never;
          }
          if (serverTransferState === 'none') {
            return Promise.resolve({
              data: {
                has_transfer: false,
                business_id: typed.p_business_id,
                business_name:
                  typed.p_business_id === BIZ_1
                    ? 'Sri Sai PG Group'
                    : 'Metro Hostels',
                business_status: 'active',
                property_count: 1,
                transfer_id: null,
                status: null,
                is_actionable_pending: false,
                is_expired: false,
                can_cancel: false,
                target_owner_phone_e164: null,
                target_owner_name: null,
                reason: null,
                expires_at: null,
                accepted_at: null,
                cancelled_at: null,
                created_at: null,
                updated_at: null,
              },
              error: null,
            }) as never;
          }
          if (
            serverTransferState === 'pending_other_initiator' ||
            serverTransferState === 'pending_self'
          ) {
            return Promise.resolve({
              data: {
                has_transfer: true,
                business_id: typed.p_business_id,
                business_name: 'Sri Sai PG Group',
                business_status: 'active',
                property_count: 1,
                transfer_id: XFER_1,
                status: 'pending_acceptance',
                is_actionable_pending: true,
                is_expired: false,
                can_cancel: serverTransferState === 'pending_self',
                target_owner_phone_e164: '+919876500001',
                target_owner_name: 'Suresh Reddy',
                reason: null,
                expires_at: '2026-12-24T12:00:00.000Z',
                accepted_at: null,
                cancelled_at: null,
                created_at: '2026-12-10T12:00:00.000Z',
                updated_at: '2026-12-10T12:00:00.000Z',
              },
              error: null,
            }) as never;
          }
          if (serverTransferState === 'cancelled') {
            return Promise.resolve({
              data: {
                has_transfer: true,
                business_id: typed.p_business_id,
                business_name: 'Sri Sai PG Group',
                business_status: 'active',
                property_count: 1,
                transfer_id: XFER_1,
                status: 'cancelled',
                is_actionable_pending: false,
                is_expired: false,
                can_cancel: false,
                target_owner_phone_e164: '+919876500001',
                target_owner_name: 'Suresh Reddy',
                reason: 'Entered wrong phone',
                expires_at: '2026-12-24T12:00:00.000Z',
                accepted_at: null,
                cancelled_at: '2026-12-10T12:15:00.000Z',
                created_at: '2026-12-10T12:00:00.000Z',
                updated_at: '2026-12-10T12:15:00.000Z',
              },
              error: null,
            }) as never;
          }
          return Promise.resolve({
            data: {
              has_transfer: true,
              business_id: typed.p_business_id,
              business_name: 'Sri Sai PG Group',
              business_status: 'active',
              property_count: 1,
              transfer_id: XFER_1,
              status: 'accepted',
              is_actionable_pending: false,
              is_expired: false,
              can_cancel: false,
              target_owner_phone_e164: '+919876500001',
              target_owner_name: 'Suresh Reddy',
              reason: null,
              expires_at: '2026-12-24T12:00:00.000Z',
              accepted_at: '2026-12-10T12:20:00.000Z',
              cancelled_at: null,
              created_at: '2026-12-10T12:00:00.000Z',
              updated_at: '2026-12-10T12:20:00.000Z',
            },
            error: null,
          }) as never;
        }

        if (fn === 'initiate_business_ownership_transfer') {
          if (networkFailOnce) {
            networkFailOnce = false;
            return Promise.resolve({
              data: null,
              error: { message: 'Network request failed' },
            }) as never;
          }
          const typed = args as {
            p_business_id: string;
            p_target_owner_phone: string;
            p_target_owner_name: string | null;
            p_expires_in_days?: number | null;
          };
          serverTransferState = 'pending_self';
          return Promise.resolve({
            data: {
              transfer_id: XFER_1,
              business_id: typed.p_business_id,
              business_name: 'Sri Sai PG Group',
              from_owner_user_id: OWNER_1,
              target_owner_phone_e164: typed.p_target_owner_phone,
              target_owner_name: typed.p_target_owner_name,
              property_count: 1,
              status: 'pending_acceptance',
              expires_at: '2026-12-24T12:00:00.000Z',
            },
            error: null,
          }) as never;
        }

        if (fn === 'cancel_business_ownership_transfer') {
          serverTransferState = 'cancelled';
          return Promise.resolve({
            data: {
              transfer_id: XFER_1,
              business_id: BIZ_1,
              status: 'cancelled',
              cancelled_at: '2026-12-10T12:15:00.000Z',
            },
            error: null,
          }) as never;
        }

        throw new Error(`Unexpected RPC: ${fn}`);
      },
    };

    const controller: OutgoingTransferController =
      createOutgoingTransferController({
        resolveRpcClient: () => ({ ok: true, client: rpcClient }),
        resolveBusinessAdapter: () => ({ ok: true, adapter: businessAdapter }),
        onOwnershipChanged: () => {
          ownershipChangedSignals += 1;
        },
        now: () => fixedNow,
      });

    controller.setContext({ userId: OWNER_1 });
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(controller.getSnapshot().loadStatus, 'ready');
    assert.equal(controller.getSnapshot().businesses.length, 2);
    assert.equal(controller.getSnapshot().selectedBusinessId, BIZ_1);
    assert.equal(controller.getSnapshot().recovery?.hasTransfer, false);

    // Network failure on initiate allows clean retry without creating duplicates
    networkFailOnce = true;
    const netFail = await controller.initiateTransfer({
      businessId: BIZ_1,
      targetOwnerPhone: '9876500001',
      targetOwnerName: 'Suresh Reddy',
    });
    assert.equal(netFail.ok, false);
    if (!netFail.ok) {
      assert.equal(netFail.category, 'network');
    }

    // Retry initiation succeeds and recovers pending_self with canCancel = true
    const initOk = await controller.initiateTransfer({
      businessId: BIZ_1,
      targetOwnerPhone: '9876500001',
      targetOwnerName: 'Suresh Reddy',
      expiresInDays: 14,
    });
    assert.equal(initOk.ok, true);
    assert.equal(controller.getSnapshot().recovery?.hasTransfer, true);
    assert.equal(controller.getSnapshot().recovery?.canCancel, true);

    // Server-gated cancel when canCancel = false (e.g. operator-initiated transfer) is blocked safely
    serverTransferState = 'pending_other_initiator';
    await controller.refreshRecovery();
    assert.equal(controller.getSnapshot().recovery?.canCancel, false);
    const blockedCancel = await controller.cancelTransfer(XFER_1, 'Test');
    assert.equal(blockedCancel.ok, false);
    if (!blockedCancel.ok) {
      assert.equal(blockedCancel.category, 'permission');
    }

    // Cancel succeeds when server recovery authorizes cancellation
    serverTransferState = 'pending_self';
    await controller.refreshRecovery();
    assert.equal(controller.getSnapshot().recovery?.canCancel, true);
    const cancelOk = await controller.cancelTransfer(XFER_1, 'Entered wrong phone');
    assert.equal(cancelOk.ok, true);
    assert.equal(controller.getSnapshot().recovery?.status, 'cancelled');
    assert.equal(controller.getSnapshot().recovery?.canCancel, false);

    // Former owner loses access after recipient accepts -> triggers onOwnershipChanged()
    serverTransferState = 'ownership_lost';
    await controller.refreshRecovery();
    assert.equal(controller.getSnapshot().ownershipLost, true);
    assert.equal(ownershipChangedSignals, 1);

    controller.dispose();
  });

  it('5. Enforces Stage 16B.4 route guards, incoming transfer priority over onboarding, warden isolation, and SSR-safe OwnershipProviderBase', () => {
    // 5a. Incoming transfer check finishes before mandatory onboarding redirect
    const resolvingBeforeCheck = resolveRouteAccessGuards(
      makeRoutingInput({
        accessStatus: 'no_access',
        activeRole: null,
        onboardingStatus: 'incomplete',
        incomingTransferStatus: 'loading',
        hasPendingIncomingTransfer: false,
      })
    );
    assert.equal(resolvingBeforeCheck.isResolving, true);
    assert.equal(resolvingBeforeCheck.canAccessOnboarding, false);

    // 5b. Zero-property recipient with pending transfer routes to /ownership-transfer, NOT /onboarding
    const recipientWithPending = resolveRouteAccessGuards(
      makeRoutingInput({
        accessStatus: 'no_access',
        activeRole: null,
        onboardingStatus: 'incomplete',
        incomingTransferStatus: 'ready',
        hasPendingIncomingTransfer: true,
      })
    );
    assert.equal(recipientWithPending.isResolving, false);
    assert.equal(
      recipientWithPending.defaultAuthenticatedDestination,
      APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER
    );
    assert.equal(recipientWithPending.canAccessIncomingTransfer, true);
    // Onboarding remains reachable if they choose "Set up a brand new PG instead"
    assert.equal(recipientWithPending.canAccessOnboarding, true);

    // 5c. Normal new owner without pending transfer retains standard onboarding redirect
    const normalNewOwner = resolveRouteAccessGuards(
      makeRoutingInput({
        accessStatus: 'no_access',
        activeRole: null,
        onboardingStatus: 'incomplete',
        incomingTransferStatus: 'ready',
        hasPendingIncomingTransfer: false,
      })
    );
    assert.equal(
      normalNewOwner.defaultAuthenticatedDestination,
      APP_ROUTES.OWNER_ONBOARDING
    );

    // 5d. Owner vs Warden vs Unauthenticated vs Former Owner on /settings/ownership-transfer
    assert.deepEqual(
      evaluateRouteNavigation(
        '/settings/ownership-transfer',
        makeRoutingInput({ accessStatus: 'owner', activeRole: 'owner' })
      ),
      { allowed: true, redirectTo: null }
    );
    assert.deepEqual(
      evaluateRouteNavigation(
        '/settings/ownership-transfer',
        makeRoutingInput({ accessStatus: 'warden', activeRole: 'warden' })
      ),
      { allowed: false, redirectTo: '/' }
    );
    assert.deepEqual(
      evaluateRouteNavigation(
        '/settings/ownership-transfer',
        makeRoutingInput({
          isAuthenticated: false,
          accessStatus: 'unauthenticated',
          activeRole: null,
        })
      ),
      { allowed: false, redirectTo: '/sign-in' }
    );
    assert.deepEqual(
      evaluateRouteNavigation(
        '/settings/ownership-transfer',
        makeRoutingInput({
          accessStatus: 'no_access',
          activeRole: null,
          onboardingStatus: 'completed',
        })
      ),
      { allowed: false, redirectTo: '/no-access' }
    );

    // 5e. Unauthenticated user blocked from /ownership-transfer
    assert.deepEqual(
      evaluateRouteNavigation(
        '/ownership-transfer',
        makeRoutingInput({
          isAuthenticated: false,
          accessStatus: 'unauthenticated',
          activeRole: null,
        })
      ),
      { allowed: false, redirectTo: '/sign-in' }
    );

    // 5f. Zero phone numbers or transfer IDs in URL constants
    assert.equal(APP_ROUTES.INCOMING_OWNERSHIP_TRANSFER, '/ownership-transfer');
    assert.equal(
      APP_ROUTES.SETTINGS_OWNERSHIP_TRANSFER,
      '/settings/ownership-transfer'
    );

    // 5g. SSR-safe OwnershipProviderBase render
    function Probe() {
      const { status, hasPendingTransfer } = useOwnership();
      return React.createElement(
        'span',
        null,
        `ownership:${status}:${String(hasPendingTransfer)}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        OwnershipProviderBase,
        {
          auth: {
            isLoading: false,
            isAuthenticated: false,
            userId: null,
          },
          resolveRpcClient: () => ({
            ok: false as const,
            error: new Error('not needed'),
            message: 'not needed',
          }),
        },
        React.createElement(Probe)
      )
    );
    assert.match(html, /ownership:loading:false/);
  });

  it('6. Enforces static security and V1 scope invariants across all Stage 16B modules and screens', () => {
    const rootDir = process.cwd();
    const stage16Files = [
      'src/features/ownership/types.ts',
      'src/features/ownership/errors.ts',
      'src/features/ownership/repository.ts',
      'src/features/ownership/business-repository.ts',
      'src/features/ownership/validation.ts',
      'src/features/ownership/incoming-transfer-controller.ts',
      'src/features/ownership/outgoing-transfer-controller.ts',
      'src/features/ownership/ownership-context-core.tsx',
      'src/features/ownership/OwnershipContext.tsx',
      'src/features/ownership/client-adapter.ts',
      'src/features/ownership/client.ts',
      'src/features/ownership/index.ts',
      'src/app/(auth)/ownership-transfer.tsx',
      'src/app/(app)/settings/ownership-transfer.tsx',
    ];

    const forbiddenPatterns = [
      /window\.alert/,
      /window\.open/,
      /console\.(log|info|warn|error)\(/,
      /\bas\s+any\b/,
      /\bas\s+unknown\b/,
      /@ts-(?:ignore|expect-error)/,
      /\bapp_private\b/,
      /\bservice_role\b/,
      /user_metadata/,
    ];

    for (const relPath of stage16Files) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      for (const rule of forbiddenPatterns) {
        assert.equal(
          rule.test(content),
          false,
          `Forbidden pattern ${rule.source} matched in ${relPath}`
        );
      }
    }

    // Confirm outgoing screen enforces ConfirmDialog and Indian phone validation without phone numbers in URLs
    const outgoingScreen = fs.readFileSync(
      path.join(rootDir, 'src/app/(app)/settings/ownership-transfer.tsx'),
      'utf8'
    );
    assert.match(outgoingScreen, /ConfirmDialog/);
    assert.match(outgoingScreen, /Initiate Ownership Transfer/);
    assert.match(outgoingScreen, /Cancel Pending Ownership Transfer/);

    const incomingScreen = fs.readFileSync(
      path.join(rootDir, 'src/app/(auth)/ownership-transfer.tsx'),
      'utf8'
    );
    assert.match(incomingScreen, /ConfirmDialog/);
    assert.match(incomingScreen, /Accept Business Ownership/);
    assert.match(incomingScreen, /Set Up a Brand New PG Instead/);

    const settingsScreen = fs.readFileSync(
      path.join(rootDir, 'src/app/(app)/settings/index.tsx'),
      'utf8'
    );
    assert.match(settingsScreen, /SETTINGS_OWNERSHIP_TRANSFER/);

    const appLayout = fs.readFileSync(
      path.join(rootDir, 'src/app/(app)/_layout.tsx'),
      'utf8'
    );
    assert.match(appLayout, /settings\/ownership-transfer/);
  });
});
