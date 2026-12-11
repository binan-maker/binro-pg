/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createSupabaseClientRegistry } from '@/lib/supabase/client-core';
import {
  SupabaseConfigurationError,
  type AuthSessionStorageAdapter,
  type Json,
  type RpcArgs,
} from '@/lib/supabase/types';

import { resolveOwnershipRpcClientFromInit } from '../client-adapter';
import { classifyAndMapOwnershipError } from '../errors';
import {
  acceptBusinessOwnershipTransferRpc,
  cancelBusinessOwnershipTransferRpc,
  createOperatorManagedBusinessRpc,
  fetchMyBusinessOwnershipTransferRpc,
  fetchMyOperatorStatusRpc,
  fetchMyPendingOwnershipTransfersRpc,
  initiateBusinessOwnershipTransferRpc,
  parseAcceptedOwnershipTransferPayload,
  parseBusinessOwnershipTransferRecoveryPayload,
  parseCancelledOwnershipTransferPayload,
  parseCreatedOperatorManagedBusinessPayload,
  parseInitiatedOwnershipTransferPayload,
  parseOperatorStatusPayload,
  parsePendingOwnershipTransfersPayload,
} from '../repository';
import type {
  ListPendingOwnershipTransfersResponse,
  OwnershipRpcClientLike,
  OwnershipRpcResultLike,
} from '../types';

const IDS = {
  business: '11111111-1111-4111-8111-111111111111',
  property1: '22222222-2222-4222-8222-222222222222',
  property2: '33333333-3333-4333-8333-333333333333',
  operatorUser: '44444444-4444-4444-8444-444444444444',
  newOwnerUser: '55555555-5555-4555-8555-555555555555',
  subscription: '66666666-6666-4666-8666-666666666666',
  transfer: '77777777-7777-4777-8777-777777777777',
  transfer2: '88888888-8888-4888-8888-888888888888',
} as const;

type RecordedRpcCall = {
  fn: string;
  args: unknown;
};

type RpcResponderMap = {
  get_my_operator_status?: () => OwnershipRpcResultLike;
  create_operator_managed_business?: (
    args: RpcArgs<'create_operator_managed_business'>
  ) => OwnershipRpcResultLike;
  initiate_business_ownership_transfer?: (
    args: RpcArgs<'initiate_business_ownership_transfer'>
  ) => OwnershipRpcResultLike;
  cancel_business_ownership_transfer?: (
    args: RpcArgs<'cancel_business_ownership_transfer'>
  ) => OwnershipRpcResultLike;
  get_my_pending_ownership_transfers?: () => OwnershipRpcResultLike<ListPendingOwnershipTransfersResponse>;
  accept_business_ownership_transfer?: (
    args: RpcArgs<'accept_business_ownership_transfer'>
  ) => OwnershipRpcResultLike;
  get_my_business_ownership_transfer?: (
    args: RpcArgs<'get_my_business_ownership_transfer'>
  ) => OwnershipRpcResultLike;
};

function createMockOwnershipRpcClient(responders: RpcResponderMap): {
  client: OwnershipRpcClientLike;
  calls: RecordedRpcCall[];
} {
  const calls: RecordedRpcCall[] = [];

  function rpc(fn: 'get_my_operator_status'): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'create_operator_managed_business',
    args: RpcArgs<'create_operator_managed_business'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'initiate_business_ownership_transfer',
    args: RpcArgs<'initiate_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'cancel_business_ownership_transfer',
    args: RpcArgs<'cancel_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'get_my_pending_ownership_transfers'
  ): PromiseLike<OwnershipRpcResultLike<ListPendingOwnershipTransfersResponse>>;
  function rpc(
    fn: 'accept_business_ownership_transfer',
    args: RpcArgs<'accept_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: 'get_my_business_ownership_transfer',
    args: RpcArgs<'get_my_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  function rpc(
    fn: keyof RpcResponderMap,
    args?:
      | RpcArgs<'create_operator_managed_business'>
      | RpcArgs<'initiate_business_ownership_transfer'>
      | RpcArgs<'cancel_business_ownership_transfer'>
      | RpcArgs<'accept_business_ownership_transfer'>
      | RpcArgs<'get_my_business_ownership_transfer'>
  ): PromiseLike<
    | OwnershipRpcResultLike
    | OwnershipRpcResultLike<ListPendingOwnershipTransfersResponse>
  > {
    calls.push({ fn, args });

    if (fn === 'get_my_operator_status') {
      return Promise.resolve(
        responders.get_my_operator_status?.() ?? {
          data: { is_operator: false },
          error: null,
        }
      );
    }
    if (fn === 'get_my_pending_ownership_transfers') {
      return Promise.resolve(
        responders.get_my_pending_ownership_transfers?.() ?? {
          data: [],
          error: null,
        }
      );
    }
    if (
      fn === 'create_operator_managed_business' &&
      args &&
      'p_business_name' in args &&
      responders.create_operator_managed_business
    ) {
      return Promise.resolve(responders.create_operator_managed_business(args));
    }
    if (
      fn === 'initiate_business_ownership_transfer' &&
      args &&
      'p_target_owner_phone' in args &&
      responders.initiate_business_ownership_transfer
    ) {
      return Promise.resolve(
        responders.initiate_business_ownership_transfer(args)
      );
    }
    if (
      fn === 'cancel_business_ownership_transfer' &&
      args &&
      'p_transfer_id' in args &&
      !('p_owner_full_name' in args) &&
      responders.cancel_business_ownership_transfer
    ) {
      return Promise.resolve(
        responders.cancel_business_ownership_transfer(args)
      );
    }
    if (
      fn === 'accept_business_ownership_transfer' &&
      args &&
      'p_transfer_id' in args &&
      responders.accept_business_ownership_transfer
    ) {
      return Promise.resolve(
        responders.accept_business_ownership_transfer(args)
      );
    }
    if (
      fn === 'get_my_business_ownership_transfer' &&
      args &&
      'p_business_id' in args &&
      responders.get_my_business_ownership_transfer
    ) {
      return Promise.resolve(
        responders.get_my_business_ownership_transfer(args)
      );
    }

    return Promise.resolve({
      data: null,
      error: { message: `Unhandled mock RPC: ${fn}` },
    });
  }

  return { client: { rpc }, calls };
}

function createMemoryStorage(): AuthSessionStorageAdapter {
  const store = new Map<string, string>();
  return {
    isServer: false,
    async getItem(key: string): Promise<string | null> {
      return store.get(key) ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      store.set(key, value);
    },
    async removeItem(key: string): Promise<void> {
      store.delete(key);
    },
  };
}

describe('Stage 16B.1 Ownership Transfer & Operator Repository Foundation', () => {
  it('parses valid operator status for operator and non-operator callers and rejects malformed payloads', () => {
    assert.deepEqual(parseOperatorStatusPayload({ is_operator: true }), {
      isOperator: true,
    });
    assert.deepEqual(parseOperatorStatusPayload({ is_operator: false }), {
      isOperator: false,
    });

    const malformedPayloads: (Json | null)[] = [
      null,
      [],
      {},
      { is_operator: 'true' },
      { is_operator: 1 },
      { operator: true },
    ];
    for (const payload of malformedPayloads) {
      assert.throws(() => parseOperatorStatusPayload(payload));
    }
  });

  it('parses valid operator-managed business creation payloads and rejects malformed responses', () => {
    const parsed = parseCreatedOperatorManagedBusinessPayload({
      business_id: IDS.business,
      business_name: 'Sri Sai PG Ventures',
      legal_name: 'Sri Sai Hospitality Pvt Ltd',
      property_id: IDS.property1,
      property_name: 'Sri Sai Mens Hostel',
      owner_user_id: IDS.operatorUser,
      subscription_id: IDS.subscription,
      subscription_status: 'trial',
      plan_code: 'trial_14d',
      trial_ends_at: '2026-12-24T12:00:00Z',
      created_at: '2026-12-10T12:00:00Z',
    });

    assert.equal(parsed.businessId, IDS.business);
    assert.equal(parsed.legalName, 'Sri Sai Hospitality Pvt Ltd');
    assert.equal(parsed.propertyId, IDS.property1);
    assert.equal(parsed.subscriptionStatus, 'trial');
    assert.equal(parsed.planCode, 'trial_14d');

    assert.throws(() =>
      parseCreatedOperatorManagedBusinessPayload({
        business_id: 'not-a-uuid',
        business_name: 'Sri Sai PG',
        legal_name: null,
        property_id: IDS.property1,
        property_name: 'Hostel',
        owner_user_id: IDS.operatorUser,
        subscription_id: IDS.subscription,
        subscription_status: 'trial',
        plan_code: 'trial_14d',
        trial_ends_at: '2026-12-24T12:00:00Z',
        created_at: '2026-12-10T12:00:00Z',
      })
    );

    assert.throws(() =>
      parseCreatedOperatorManagedBusinessPayload({
        business_id: IDS.business,
        business_name: 'Sri Sai PG',
        legal_name: null,
        property_id: IDS.property1,
        property_name: 'Hostel',
        owner_user_id: IDS.operatorUser,
        subscription_id: IDS.subscription,
        subscription_status: 'active',
        plan_code: 'trial_14d',
        trial_ends_at: '2026-12-24T12:00:00Z',
        created_at: '2026-12-10T12:00:00Z',
      })
    );
  });

  it('parses initiated, cancelled, and accepted ownership transfer payloads strictly', () => {
    const initiated = parseInitiatedOwnershipTransferPayload({
      transfer_id: IDS.transfer,
      business_id: IDS.business,
      business_name: 'Sri Sai PG Ventures',
      from_owner_user_id: IDS.operatorUser,
      target_owner_phone_e164: '+919876543210',
      target_owner_name: 'Ramesh Kumar',
      property_count: 2,
      status: 'pending_acceptance',
      expires_at: '2026-12-24T12:00:00Z',
    });
    assert.equal(initiated.status, 'pending_acceptance');
    assert.equal(initiated.propertyCount, 2);

    assert.throws(() =>
      parseInitiatedOwnershipTransferPayload({
        transfer_id: IDS.transfer,
        business_id: IDS.business,
        business_name: 'Sri Sai PG Ventures',
        from_owner_user_id: IDS.operatorUser,
        target_owner_phone_e164: '9876543210',
        target_owner_name: null,
        property_count: 1,
        status: 'pending_acceptance',
        expires_at: '2026-12-24T12:00:00Z',
      })
    );

    const cancelled = parseCancelledOwnershipTransferPayload({
      transfer_id: IDS.transfer,
      business_id: IDS.business,
      status: 'cancelled',
      cancelled_at: '2026-12-11T09:00:00Z',
    });
    assert.equal(cancelled.status, 'cancelled');

    const accepted = parseAcceptedOwnershipTransferPayload({
      transfer_id: IDS.transfer,
      business_id: IDS.business,
      business_name: 'Sri Sai PG Ventures',
      previous_owner_user_id: IDS.operatorUser,
      owner_user_id: IDS.newOwnerUser,
      property_ids: [IDS.property1, IDS.property2],
      first_property_id: IDS.property1,
      revoked_warden_membership_count: 1,
      status: 'accepted',
      accepted_at: '2026-12-12T10:30:00Z',
    });
    assert.equal(accepted.revokedWardenMembershipCount, 1);
    assert.deepEqual(accepted.propertyIds, [IDS.property1, IDS.property2]);

    assert.throws(() =>
      parseAcceptedOwnershipTransferPayload({
        transfer_id: IDS.transfer,
        business_id: IDS.business,
        business_name: 'Sri Sai PG Ventures',
        previous_owner_user_id: IDS.operatorUser,
        owner_user_id: IDS.newOwnerUser,
        property_ids: [IDS.property1],
        first_property_id: IDS.property2,
        revoked_warden_membership_count: 0,
        status: 'accepted',
        accepted_at: '2026-12-12T10:30:00Z',
      })
    );
  });

  it('parses incoming pending transfers, supports empty lists, filters clock-expired rows, and rejects malformed rows', () => {
    assert.deepEqual(parsePendingOwnershipTransfersPayload([]), []);

    const nowMs = Date.parse('2026-12-15T12:00:00Z');
    const parsed = parsePendingOwnershipTransfersPayload(
      [
        {
          transfer_id: IDS.transfer,
          business_id: IDS.business,
          business_name: 'Sri Sai PG Ventures',
          legal_name: null,
          target_owner_name: 'Ramesh Kumar',
          target_owner_phone_e164: '+919876543210',
          status: 'pending_acceptance',
          property_count: 2,
          property_names: ['Block A', 'Block B'],
          expires_at: '2026-12-20T12:00:00Z',
          created_at: '2026-12-10T12:00:00Z',
        },
        {
          transfer_id: IDS.transfer2,
          business_id: IDS.business,
          business_name: 'Stale Expired PG',
          legal_name: null,
          target_owner_name: null,
          target_owner_phone_e164: '+919876543210',
          status: 'pending_acceptance',
          property_count: 1,
          property_names: ['Old Block'],
          expires_at: '2026-12-15T12:00:00Z',
          created_at: '2026-12-01T12:00:00Z',
        },
      ],
      nowMs
    );

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]?.transferId, IDS.transfer);
    assert.deepEqual(parsed[0]?.propertyNames, ['Block A', 'Block B']);

    assert.throws(() =>
      parsePendingOwnershipTransfersPayload([
        {
          transfer_id: IDS.transfer,
          business_id: IDS.business,
          business_name: 'Sri Sai PG Ventures',
          legal_name: null,
          target_owner_name: null,
          target_owner_phone_e164: '+919876543210',
          status: 'cancelled',
          property_count: 1,
          property_names: ['Block A'],
          expires_at: '2026-12-20T12:00:00Z',
          created_at: '2026-12-10T12:00:00Z',
        },
      ])
    );

    assert.throws(() => parsePendingOwnershipTransfersPayload(null));
    assert.throws(() => parsePendingOwnershipTransfersPayload({ bad: true }));
  });

  it('parses outgoing transfer recovery across empty, actionable pending, clock-expired, cancelled, accepted, and malformed payloads', () => {
    const emptyRecovery = parseBusinessOwnershipTransferRecoveryPayload({
      has_transfer: false,
      business_id: IDS.business,
      business_name: 'Sri Sai PG Ventures',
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
    });
    assert.equal(emptyRecovery.hasTransfer, false);
    assert.equal(emptyRecovery.isActionablePending, false);
    assert.equal(emptyRecovery.canCancel, false);

    const activeNow = Date.parse('2026-12-12T12:00:00Z');
    const pendingRecovery = parseBusinessOwnershipTransferRecoveryPayload(
      {
        has_transfer: true,
        business_id: IDS.business,
        business_name: 'Sri Sai PG Ventures',
        business_status: 'active',
        property_count: 1,
        transfer_id: IDS.transfer,
        status: 'pending_acceptance',
        is_actionable_pending: true,
        is_expired: false,
        can_cancel: true,
        target_owner_phone_e164: '+919876543210',
        target_owner_name: 'Ramesh Kumar',
        reason: null,
        expires_at: '2026-12-24T12:00:00Z',
        accepted_at: null,
        cancelled_at: null,
        created_at: '2026-12-10T12:00:00Z',
        updated_at: '2026-12-10T12:00:00Z',
      },
      activeNow
    );
    assert.equal(pendingRecovery.hasTransfer, true);
    assert.equal(pendingRecovery.status, 'pending_acceptance');
    assert.equal(pendingRecovery.isActionablePending, true);
    assert.equal(pendingRecovery.isExpired, false);
    assert.equal(pendingRecovery.canCancel, true);

    // Clock-expired pending payload must never remain actionable.
    const clockExpiredRecovery = parseBusinessOwnershipTransferRecoveryPayload(
      {
        has_transfer: true,
        business_id: IDS.business,
        business_name: 'Sri Sai PG Ventures',
        business_status: 'active',
        property_count: 1,
        transfer_id: IDS.transfer,
        status: 'pending_acceptance',
        is_actionable_pending: true,
        is_expired: false,
        can_cancel: true,
        target_owner_phone_e164: '+919876543210',
        target_owner_name: 'Ramesh Kumar',
        reason: null,
        expires_at: '2026-12-24T12:00:00Z',
        accepted_at: null,
        cancelled_at: null,
        created_at: '2026-12-10T12:00:00Z',
        updated_at: '2026-12-10T12:00:00Z',
      },
      Date.parse('2026-12-25T00:00:00Z')
    );
    assert.equal(clockExpiredRecovery.hasTransfer, true);
    assert.equal(clockExpiredRecovery.status, 'expired');
    assert.equal(clockExpiredRecovery.isExpired, true);
    assert.equal(clockExpiredRecovery.isActionablePending, false);
    assert.equal(clockExpiredRecovery.canCancel, false);

    const cancelledRecovery = parseBusinessOwnershipTransferRecoveryPayload({
      has_transfer: true,
      business_id: IDS.business,
      business_name: 'Sri Sai PG Ventures',
      business_status: 'active',
      property_count: 1,
      transfer_id: IDS.transfer,
      status: 'cancelled',
      is_actionable_pending: false,
      is_expired: false,
      can_cancel: false,
      target_owner_phone_e164: '+919876543210',
      target_owner_name: 'Ramesh Kumar',
      reason: 'Wrong contact number',
      expires_at: '2026-12-24T12:00:00Z',
      accepted_at: null,
      cancelled_at: '2026-12-11T09:00:00Z',
      created_at: '2026-12-10T12:00:00Z',
      updated_at: '2026-12-11T09:00:00Z',
    });
    assert.equal(cancelledRecovery.status, 'cancelled');
    assert.equal(cancelledRecovery.reason, 'Wrong contact number');

    const acceptedRecovery = parseBusinessOwnershipTransferRecoveryPayload({
      has_transfer: true,
      business_id: IDS.business,
      business_name: 'Sri Sai PG Ventures',
      business_status: 'active',
      property_count: 1,
      transfer_id: IDS.transfer,
      status: 'accepted',
      is_actionable_pending: false,
      is_expired: false,
      can_cancel: false,
      target_owner_phone_e164: '+919876543210',
      target_owner_name: 'Ramesh Kumar',
      reason: null,
      expires_at: '2026-12-24T12:00:00Z',
      accepted_at: '2026-12-12T10:30:00Z',
      cancelled_at: null,
      created_at: '2026-12-10T12:00:00Z',
      updated_at: '2026-12-12T10:30:00Z',
    });
    assert.equal(acceptedRecovery.status, 'accepted');
    assert.equal(acceptedRecovery.acceptedAt, '2026-12-12T10:30:00Z');

    assert.throws(() =>
      parseBusinessOwnershipTransferRecoveryPayload({
        has_transfer: false,
        business_id: IDS.business,
        business_name: 'Sri Sai PG Ventures',
        business_status: 'active',
        property_count: 1,
        transfer_id: IDS.transfer,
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
      })
    );

    assert.throws(() =>
      parseBusinessOwnershipTransferRecoveryPayload({
        has_transfer: true,
        business_id: IDS.business,
        business_name: 'Sri Sai PG Ventures',
        business_status: 'active',
        property_count: 1,
        transfer_id: IDS.transfer,
        status: 'accepted',
        is_actionable_pending: false,
        is_expired: false,
        can_cancel: false,
        target_owner_phone_e164: '+919876543210',
        target_owner_name: null,
        reason: null,
        expires_at: '2026-12-24T12:00:00Z',
        accepted_at: null,
        cancelled_at: null,
        created_at: '2026-12-10T12:00:00Z',
        updated_at: '2026-12-10T12:00:00Z',
      })
    );
  });

  it('invokes all 7 RPCs with exact SQL parameter contracts and propagates RPC errors', async () => {
    const { client, calls } = createMockOwnershipRpcClient({
      get_my_operator_status: () => ({
        data: { is_operator: true },
        error: null,
      }),
      create_operator_managed_business: () => ({
        data: {
          business_id: IDS.business,
          business_name: 'Sri Sai PG Ventures',
          legal_name: null,
          property_id: IDS.property1,
          property_name: 'Sri Sai Hostel',
          owner_user_id: IDS.operatorUser,
          subscription_id: IDS.subscription,
          subscription_status: 'trial',
          plan_code: 'trial_14d',
          trial_ends_at: '2026-12-24T12:00:00Z',
          created_at: '2026-12-10T12:00:00Z',
        },
        error: null,
      }),
      initiate_business_ownership_transfer: () => ({
        data: {
          transfer_id: IDS.transfer,
          business_id: IDS.business,
          business_name: 'Sri Sai PG Ventures',
          from_owner_user_id: IDS.operatorUser,
          target_owner_phone_e164: '+919876543210',
          target_owner_name: 'Ramesh Kumar',
          property_count: 1,
          status: 'pending_acceptance',
          expires_at: '2026-12-24T12:00:00Z',
        },
        error: null,
      }),
      cancel_business_ownership_transfer: () => ({
        data: {
          transfer_id: IDS.transfer,
          business_id: IDS.business,
          status: 'cancelled',
          cancelled_at: '2026-12-11T09:00:00Z',
        },
        error: null,
      }),
      get_my_pending_ownership_transfers: () => ({
        data: [
          {
            transfer_id: IDS.transfer,
            business_id: IDS.business,
            business_name: 'Sri Sai PG Ventures',
            legal_name: null,
            target_owner_name: 'Ramesh Kumar',
            target_owner_phone_e164: '+919876543210',
            status: 'pending_acceptance',
            property_count: 1,
            property_names: ['Sri Sai Hostel'],
            expires_at: '2026-12-24T12:00:00Z',
            created_at: '2026-12-10T12:00:00Z',
          },
        ],
        error: null,
      }),
      accept_business_ownership_transfer: () => ({
        data: {
          transfer_id: IDS.transfer,
          business_id: IDS.business,
          business_name: 'Sri Sai PG Ventures',
          previous_owner_user_id: IDS.operatorUser,
          owner_user_id: IDS.newOwnerUser,
          property_ids: [IDS.property1],
          first_property_id: IDS.property1,
          revoked_warden_membership_count: 0,
          status: 'accepted',
          accepted_at: '2026-12-12T10:00:00Z',
        },
        error: null,
      }),
      get_my_business_ownership_transfer: () => ({
        data: {
          has_transfer: false,
          business_id: IDS.business,
          business_name: 'Sri Sai PG Ventures',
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
      }),
    });

    const op = await fetchMyOperatorStatusRpc(client);
    assert.equal(op.isOperator, true);

    const created = await createOperatorManagedBusinessRpc(client, {
      businessName: 'Sri Sai PG Ventures',
      propertyName: 'Sri Sai Hostel',
      addressLine: '42 Main Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560029',
    });
    assert.equal(created.businessId, IDS.business);

    const initiated = await initiateBusinessOwnershipTransferRpc(client, {
      businessId: IDS.business,
      targetOwnerPhone: '+919876543210',
      targetOwnerName: 'Ramesh Kumar',
    });
    assert.equal(initiated.transferId, IDS.transfer);

    const cancelled = await cancelBusinessOwnershipTransferRpc(client, {
      transferId: IDS.transfer,
      reason: 'Recheck',
    });
    assert.equal(cancelled.status, 'cancelled');

    const pending = await fetchMyPendingOwnershipTransfersRpc(
      client,
      Date.parse('2026-12-12T00:00:00Z')
    );
    assert.equal(pending.length, 1);

    const accepted = await acceptBusinessOwnershipTransferRpc(client, {
      transferId: IDS.transfer,
    });
    assert.equal(accepted.ownerUserId, IDS.newOwnerUser);

    const recovery = await fetchMyBusinessOwnershipTransferRpc(
      client,
      IDS.business
    );
    assert.equal(recovery.hasTransfer, false);

    assert.deepEqual(calls, [
      { fn: 'get_my_operator_status', args: undefined },
      {
        fn: 'create_operator_managed_business',
        args: {
          p_business_name: 'Sri Sai PG Ventures',
          p_property_name: 'Sri Sai Hostel',
          p_address_line: '42 Main Road',
          p_city: 'Bengaluru',
          p_state: 'Karnataka',
          p_postal_code: '560029',
          p_locality: null,
          p_legal_name: null,
          p_operator_full_name: null,
        },
      },
      {
        fn: 'initiate_business_ownership_transfer',
        args: {
          p_business_id: IDS.business,
          p_target_owner_phone: '+919876543210',
          p_target_owner_name: 'Ramesh Kumar',
        },
      },
      {
        fn: 'cancel_business_ownership_transfer',
        args: {
          p_transfer_id: IDS.transfer,
          p_reason: 'Recheck',
        },
      },
      { fn: 'get_my_pending_ownership_transfers', args: undefined },
      {
        fn: 'accept_business_ownership_transfer',
        args: {
          p_transfer_id: IDS.transfer,
          p_owner_full_name: null,
        },
      },
      {
        fn: 'get_my_business_ownership_transfer',
        args: {
          p_business_id: IDS.business,
        },
      },
    ]);

    const { client: failingClient } = createMockOwnershipRpcClient({
      get_my_operator_status: () => ({
        data: null,
        error: { code: '42501', message: 'Authentication required' },
      }),
    });

    await assert.rejects(
      () => fetchMyOperatorStatusRpc(failingClient),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        Reflect.get(err, 'code') === '42501'
    );
  });

  it('classifies Stage 16A / Stage 16A.1 errors cleanly without leaking sensitive identifiers', () => {
    const opAuth = classifyAndMapOwnershipError(
      {
        code: '42501',
        message: 'Active platform_admin operator authorization is required',
      },
      'create_operator_business'
    );
    assert.equal(opAuth.category, 'operator_required');

    const phoneMismatch = classifyAndMapOwnershipError(
      {
        code: '42501',
        message:
          'Verified phone number does not match this ownership transfer',
      },
      'accept_transfer'
    );
    assert.equal(phoneMismatch.category, 'phone_mismatch');

    const expired = classifyAndMapOwnershipError(
      { code: '23514', message: 'Ownership transfer has expired' },
      'accept_transfer'
    );
    assert.equal(expired.category, 'expired');
    assert.equal(expired.isTerminalTransferError, true);

    const selfTransfer = classifyAndMapOwnershipError(
      {
        code: '23514',
        message: 'Target owner phone cannot match the current owner phone',
      },
      'initiate_transfer'
    );
    assert.equal(selfTransfer.category, 'self_transfer');

    const pinInvalid = classifyAndMapOwnershipError(
      {
        code: '23514',
        message: 'postal_code must be a valid 6-digit Indian PIN code',
      },
      'create_operator_business'
    );
    assert.equal(pinInvalid.category, 'validation');

    const netErr = classifyAndMapOwnershipError(
      new Error('Network request failed'),
      'recover_business_transfer'
    );
    assert.equal(netErr.category, 'network');
  });

  it('resolves client adapter cleanly from configured or unconfigured Supabase client init results', () => {
    const missingEnvRegistry = createSupabaseClientRegistry({
      readEnv: () => ({}),
      createStorage: createMemoryStorage,
    });
    const failedResolved = resolveOwnershipRpcClientFromInit(
      missingEnvRegistry.initialize()
    );
    assert.equal(failedResolved.ok, false);
    if (!failedResolved.ok) {
      assert.ok(failedResolved.error instanceof SupabaseConfigurationError);
      const mapped = classifyAndMapOwnershipError(
        failedResolved.error,
        'operator_status'
      );
      assert.equal(mapped.category, 'config');
    }

    const configuredRegistry = createSupabaseClientRegistry({
      readEnv: () => ({
        EXPO_PUBLIC_SUPABASE_URL: 'https://project-ref.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY:
          'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.signature',
      }),
      createStorage: createMemoryStorage,
    });
    const okResolved = resolveOwnershipRpcClientFromInit(
      configuredRegistry.initialize()
    );
    assert.equal(okResolved.ok, true);
    if (okResolved.ok) {
      assert.equal(typeof okResolved.client.rpc, 'function');
    }
  });
});
