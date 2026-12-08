/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createAccessController } from '@/features/access/access-controller';
import { resolveAccessPermissions } from '@/features/access/permissions';
import {
  createPropertyInvalidationBus,
  type PropertyInvalidationEvent,
} from '@/features/access/property-invalidation';
import { evaluateRouteNavigation } from '@/features/access/route-guards';
import type {
  AccessQueryClientLike,
  AccessQueryResponse,
  PropertyAccessRow,
  PropertyMemberAccessRow,
} from '@/features/access/types';
import {
  SupabaseConfigurationError,
  type PropertyWardenRosterRpcRow,
  type RpcArgs,
} from '@/lib/supabase/types';

import { createOwnerInvitationsController } from '../owner-invitations-controller';
import { createOwnerStaffController } from '../owner-staff-controller';
import { classifyAndMapStaffRosterError } from '../staff-errors';
import {
  clampWardenRosterLimit,
  computeWardenRosterCounts,
  getAllowedWardenLifecycleActions,
  listPropertyWardenRosterRpc,
  normalizeWardenRosterOffset,
  parseWardenLifecycleTransitionPayload,
  parseWardenRosterListPayload,
  resolveWardenDisplayName,
} from '../staff-repository';
import {
  WARDEN_ROSTER_DEFAULT_LIMIT,
  WARDEN_ROSTER_MAX_LIMIT,
  WARDEN_ROSTER_MIN_LIMIT,
  type StaffRosterRpcClientLike,
  type StaffRosterRpcResultLike,
} from '../staff-types';
import type { InvitationRpcClientLike } from '../types';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function makeRosterRow(
  overrides: Partial<PropertyWardenRosterRpcRow> = {}
): PropertyWardenRosterRpcRow {
  return {
    membership_id: 'mem-active-1',
    property_id: 'prop-a',
    user_id: 'user-warden-1',
    role: 'warden',
    status: 'active',
    full_name: 'Aarav Sharma',
    phone_e164: '+919876543210',
    invited_by: 'user-owner-1',
    joined_at: '2026-12-01T08:00:00.000Z',
    updated_at: '2026-12-01T08:00:00.000Z',
    invitation_accepted_at: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

function createMockStaffClient(handlers: {
  list?: (
    args: RpcArgs<'list_property_warden_roster'>
  ) => Promise<StaffRosterRpcResultLike<PropertyWardenRosterRpcRow[]>>;
  suspend?: (
    args: RpcArgs<'suspend_warden_membership'>
  ) => Promise<StaffRosterRpcResultLike>;
  reactivate?: (
    args: RpcArgs<'reactivate_warden_membership'>
  ) => Promise<StaffRosterRpcResultLike>;
  revoke?: (
    args: RpcArgs<'revoke_warden_membership'>
  ) => Promise<StaffRosterRpcResultLike>;
}): StaffRosterRpcClientLike {
  function rpc(
    fn: 'list_property_warden_roster',
    args: RpcArgs<'list_property_warden_roster'>
  ): PromiseLike<StaffRosterRpcResultLike<PropertyWardenRosterRpcRow[]>>;
  function rpc(
    fn: 'suspend_warden_membership',
    args: RpcArgs<'suspend_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  function rpc(
    fn: 'reactivate_warden_membership',
    args: RpcArgs<'reactivate_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  function rpc(
    fn: 'revoke_warden_membership',
    args: RpcArgs<'revoke_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  function rpc(
    fn:
      | 'list_property_warden_roster'
      | 'suspend_warden_membership'
      | 'reactivate_warden_membership'
      | 'revoke_warden_membership',
    args:
      | RpcArgs<'list_property_warden_roster'>
      | RpcArgs<'suspend_warden_membership'>
      | RpcArgs<'reactivate_warden_membership'>
      | RpcArgs<'revoke_warden_membership'>
  ): PromiseLike<
    | StaffRosterRpcResultLike
    | StaffRosterRpcResultLike<PropertyWardenRosterRpcRow[]>
  > {
    if (fn === 'list_property_warden_roster') {
      if (!handlers.list) {
        return Promise.resolve({ data: [], error: null });
      }
      return handlers.list(args as RpcArgs<'list_property_warden_roster'>);
    }
    if (fn === 'suspend_warden_membership') {
      if (!handlers.suspend) {
        throw new Error('Unexpected suspend_warden_membership call');
      }
      return handlers.suspend(args as RpcArgs<'suspend_warden_membership'>);
    }
    if (fn === 'reactivate_warden_membership') {
      if (!handlers.reactivate) {
        throw new Error('Unexpected reactivate_warden_membership call');
      }
      return handlers.reactivate(
        args as RpcArgs<'reactivate_warden_membership'>
      );
    }
    if (!handlers.revoke) {
      throw new Error('Unexpected revoke_warden_membership call');
    }
    return handlers.revoke(args as RpcArgs<'revoke_warden_membership'>);
  }

  return { rpc };
}

describe('Stage 12 Phase 5 — Active Warden Roster & Lifecycle Management', () => {
  it('parses safe roster rows, applies pagination bounds, computes counts, and resolves safe display names', async () => {
    assert.equal(clampWardenRosterLimit(undefined), WARDEN_ROSTER_DEFAULT_LIMIT);
    assert.equal(clampWardenRosterLimit(0), WARDEN_ROSTER_MIN_LIMIT);
    assert.equal(clampWardenRosterLimit(-10), WARDEN_ROSTER_MIN_LIMIT);
    assert.equal(clampWardenRosterLimit(999), WARDEN_ROSTER_MAX_LIMIT);
    assert.equal(clampWardenRosterLimit(25.9), 25);
    assert.equal(normalizeWardenRosterOffset(-5), 0);
    assert.equal(normalizeWardenRosterOffset(40.7), 40);

    assert.equal(resolveWardenDisplayName('  Priya Nair '), 'Priya Nair');
    assert.equal(resolveWardenDisplayName('   '), 'Unnamed Warden');
    assert.equal(resolveWardenDisplayName(null), 'Unnamed Warden');

    const capturedArgs: RpcArgs<'list_property_warden_roster'>[] = [];
    const client = createMockStaffClient({
      list: async (args) => {
        capturedArgs.push(args);
        return {
          data: [
            makeRosterRow({
              membership_id: 'm1',
              status: 'active',
              full_name: 'Aarav Sharma',
              phone_e164: '+919876543210',
            }),
            makeRosterRow({
              membership_id: 'm2',
              user_id: 'u2',
              status: 'suspended',
              full_name: '  ',
              phone_e164: null,
              invitation_accepted_at: null,
            }),
            makeRosterRow({
              membership_id: 'm3',
              user_id: 'u3',
              status: 'invited',
              full_name: null,
            }),
            makeRosterRow({
              membership_id: 'm4',
              user_id: 'u4',
              status: 'revoked',
              full_name: 'Chetan Rao',
            }),
          ],
          error: null,
        };
      },
    });

    const rows = await listPropertyWardenRosterRpc(client, ' prop-a ', {
      limit: 500,
      offset: -3,
    });
    assert.deepEqual(capturedArgs[0], {
      p_property_id: 'prop-a',
      p_limit: 200,
      p_offset: 0,
    });
    assert.equal(rows.length, 4);
    assert.equal(rows[1]?.fullName, null);
    assert.equal(rows[1]?.phoneE164, null);
    assert.deepEqual(computeWardenRosterCounts(rows), {
      total: 4,
      active: 1,
      suspended: 1,
      invited: 1,
      revoked: 1,
    });

    assert.deepEqual(getAllowedWardenLifecycleActions('active'), [
      'suspend',
      'revoke',
    ]);
    assert.deepEqual(getAllowedWardenLifecycleActions('suspended'), [
      'reactivate',
      'revoke',
    ]);
    assert.deepEqual(getAllowedWardenLifecycleActions('invited'), ['revoke']);
    assert.deepEqual(getAllowedWardenLifecycleActions('revoked'), []);

    // Rejects malformed / non-warden rows strictly
    assert.throws(() => parseWardenRosterListPayload('not-an-array'));
    assert.throws(() =>
      parseWardenRosterListPayload([makeRosterRow({ role: 'owner' })])
    );
    assert.throws(() =>
      parseWardenRosterListPayload([makeRosterRow({ status: 'unknown' })])
    );

    const parsedTransition = parseWardenLifecycleTransitionPayload({
      membership_id: 'm1',
      property_id: 'prop-a',
      user_id: 'u1',
      role: 'warden',
      previous_status: 'active',
      status: 'suspended',
      action: 'suspended',
      changed: true,
      updated_at: '2026-12-07T10:00:00.000Z',
      audit_log_id: 'audit-1',
    });
    assert.equal(parsedTransition.changed, true);
    assert.equal(parsedTransition.auditLogId, 'audit-1');
    assert.throws(() => parseWardenLifecycleTransitionPayload(null));
  });

  it('classifies permission, auth, config, terminal-revoked, inactive-property, invalid-transition, and ambiguous network errors safely', () => {
    const cfg = classifyAndMapStaffRosterError(
      new SupabaseConfigurationError('missing env', [])
    );
    assert.equal(cfg.category, 'config');
    assert.equal(cfg.isAmbiguous, false);

    const perm = classifyAndMapStaffRosterError({
      code: '42501',
      message: 'Only the property owner can manage wardens',
    });
    assert.equal(perm.category, 'permission');
    assert.equal(perm.isAmbiguous, false);

    const auth = classifyAndMapStaffRosterError({
      status: 401,
      message: 'JWT expired',
    });
    assert.equal(auth.category, 'auth');

    const inactive = classifyAndMapStaffRosterError({
      code: '23514',
      message: 'Cannot update warden access for an inactive property',
    });
    assert.equal(inactive.category, 'inactive_property');

    const revoked = classifyAndMapStaffRosterError({
      code: '23514',
      message:
        'Revoked warden membership is terminal and cannot be reactivated or modified',
    });
    assert.equal(revoked.category, 'revoked_terminal');

    const invalid = classifyAndMapStaffRosterError({
      code: '23514',
      message: 'Only suspended warden memberships can be reactivated',
    });
    assert.equal(invalid.category, 'invalid_transition');

    const readNet = classifyAndMapStaffRosterError(
      new Error('Network request failed'),
      { isMutation: false }
    );
    assert.equal(readNet.category, 'network');
    assert.equal(readNet.isAmbiguous, false);

    const writeTimeout = classifyAndMapStaffRosterError(
      new Error('Request timed out'),
      { isMutation: true }
    );
    assert.equal(writeTimeout.category, 'network');
    assert.equal(writeTimeout.isAmbiguous, true);

    const write503 = classifyAndMapStaffRosterError(
      { status: 503, message: 'Service Unavailable' },
      { isMutation: true }
    );
    assert.equal(write503.isAmbiguous, true);
  });

  it('clears state immediately on property switch / sign-out and rejects stale out-of-order responses', async () => {
    const propADeferred =
      createDeferred<StaffRosterRpcResultLike<PropertyWardenRosterRpcRow[]>>();
    const propBDeferred =
      createDeferred<StaffRosterRpcResultLike<PropertyWardenRosterRpcRow[]>>();

    const client = createMockStaffClient({
      list: (args) => {
        if (args.p_property_id === 'prop-a') {
          return propADeferred.promise;
        }
        return propBDeferred.promise;
      },
    });

    const controller = createOwnerStaffController({
      resolveClient: () => ({ ok: true, client }),
      invalidationBus: createPropertyInvalidationBus(),
      nowIso: () => '2026-12-07T12:00:00.000Z',
    });

    controller.setContext('prop-a', 'owner-1');
    assert.equal(controller.getSnapshot().loadStatus, 'loading');

    // Switch to Property B before Property A resolves
    controller.setContext('prop-b', 'owner-1');
    assert.equal(controller.getSnapshot().propertyId, 'prop-b');
    assert.deepEqual(controller.getSnapshot().members, []);

    propBDeferred.resolve({
      data: [
        makeRosterRow({
          membership_id: 'mem-b1',
          property_id: 'prop-b',
          full_name: 'Deepak Beta',
        }),
      ],
      error: null,
    });
    await flushMicrotasks();

    assert.equal(controller.getSnapshot().members.length, 1);
    assert.equal(controller.getSnapshot().members[0]?.membershipId, 'mem-b1');

    // Late Property A response MUST be ignored
    propADeferred.resolve({
      data: [
        makeRosterRow({
          membership_id: 'mem-a1',
          property_id: 'prop-a',
          full_name: 'Stale Alpha',
        }),
      ],
      error: null,
    });
    await flushMicrotasks();

    assert.equal(controller.getSnapshot().propertyId, 'prop-b');
    assert.equal(controller.getSnapshot().members.length, 1);
    assert.equal(controller.getSnapshot().members[0]?.membershipId, 'mem-b1');

    // Sign-out wipes cached roster completely
    controller.setContext(null, null);
    const cleared = controller.getSnapshot();
    assert.equal(cleared.propertyId, null);
    assert.equal(cleared.loadStatus, 'idle');
    assert.deepEqual(cleared.members, []);
    assert.equal(cleared.counts.total, 0);

    controller.dispose();
  });

  it('executes suspend, reactivate, and revoke with refresh, publishes staff invalidation only on changed=true, and handles repeated changed=false', async () => {
    const bus = createPropertyInvalidationBus();
    const publishedEvents: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => publishedEvents.push(event));

    let currentStatus: 'active' | 'suspended' | 'revoked' = 'active';
    let listCalls = 0;

    const client = createMockStaffClient({
      list: async () => {
        listCalls += 1;
        return {
          data: [makeRosterRow({ membership_id: 'm1', status: currentStatus })],
          error: null,
        };
      },
      suspend: async () => {
        const changed = currentStatus !== 'suspended';
        const prev = currentStatus;
        currentStatus = 'suspended';
        return {
          data: {
            membership_id: 'm1',
            property_id: 'prop-a',
            user_id: 'user-warden-1',
            role: 'warden',
            previous_status: prev,
            status: 'suspended',
            action: 'suspended',
            changed,
            updated_at: '2026-12-07T12:01:00.000Z',
            audit_log_id: changed ? 'audit-s1' : null,
          },
          error: null,
        };
      },
      reactivate: async () => {
        const changed = currentStatus !== 'active';
        const prev = currentStatus;
        currentStatus = 'active';
        return {
          data: {
            membership_id: 'm1',
            property_id: 'prop-a',
            user_id: 'user-warden-1',
            role: 'warden',
            previous_status: prev,
            status: 'active',
            action: 'reactivated',
            changed,
            updated_at: '2026-12-07T12:02:00.000Z',
            audit_log_id: changed ? 'audit-r1' : null,
          },
          error: null,
        };
      },
      revoke: async () => {
        const changed = currentStatus !== 'revoked';
        const prev = currentStatus;
        currentStatus = 'revoked';
        return {
          data: {
            membership_id: 'm1',
            property_id: 'prop-a',
            user_id: 'user-warden-1',
            role: 'warden',
            previous_status: prev,
            status: 'revoked',
            action: 'revoked',
            changed,
            updated_at: '2026-12-07T12:03:00.000Z',
            audit_log_id: changed ? 'audit-v1' : null,
          },
          error: null,
        };
      },
    });

    const controller = createOwnerStaffController({
      resolveClient: () => ({ ok: true, client }),
      invalidationBus: bus,
    });

    controller.setContext('prop-a', 'owner-1');
    await flushMicrotasks();
    assert.equal(listCalls, 1);
    assert.equal(controller.getSnapshot().members[0]?.status, 'active');

    // Suspend (changed: true) — must NOT double-refresh from self-published event
    const susp1 = await controller.suspendWarden('m1');
    assert.equal(susp1.ok, true);
    assert.equal(controller.getSnapshot().members[0]?.status, 'suspended');
    assert.equal(controller.getSnapshot().feedback?.tone, 'success');
    assert.equal(listCalls, 2);
    assert.equal(publishedEvents.length, 1);
    assert.deepEqual(publishedEvents[0]?.domains, ['staff']);

    // Repeated suspend (changed: false) — deterministic info feedback, NO duplicate invalidation
    const susp2 = await controller.suspendWarden('m1');
    assert.equal(susp2.ok, true);
    if (susp2.ok) {
      assert.equal(susp2.result.changed, false);
    }
    assert.equal(controller.getSnapshot().feedback?.tone, 'info');
    assert.equal(publishedEvents.length, 1);

    // Reactivate (changed: true)
    const react = await controller.reactivateWarden('m1');
    assert.equal(react.ok, true);
    assert.equal(controller.getSnapshot().members[0]?.status, 'active');
    assert.equal(publishedEvents.length, 2);

    // Revoke (changed: true)
    const rev = await controller.revokeWarden('m1');
    assert.equal(rev.ok, true);
    assert.equal(controller.getSnapshot().members[0]?.status, 'revoked');
    assert.equal(publishedEvents.length, 3);

    // External sibling invalidation for same user/property triggers coalesced refresh
    const callsBeforeSibling = listCalls;
    bus.publish({
      propertyId: 'prop-a',
      userId: 'owner-1',
      source: 'staff',
      domains: ['staff'],
      reason: 'confirmed',
    });
    // Different property/user events are ignored
    bus.publish({
      propertyId: 'prop-other',
      userId: 'owner-1',
      source: 'staff',
      domains: ['staff'],
      reason: 'confirmed',
    });
    bus.publish({
      propertyId: 'prop-a',
      userId: 'owner-other',
      source: 'staff',
      domains: ['staff'],
      reason: 'confirmed',
    });
    await flushMicrotasks();
    assert.equal(listCalls, callsBeforeSibling + 1);

    controller.dispose();
  });

  it('prevents duplicate concurrent submissions and handles failed/ambiguous mutations without false success or optimistic flip', async () => {
    const bus = createPropertyInvalidationBus();
    const published: PropertyInvalidationEvent[] = [];
    bus.subscribe((event) => published.push(event));

    const suspendDeferred = createDeferred<StaffRosterRpcResultLike>();
    let suspendCallCount = 0;

    const client = createMockStaffClient({
      list: async () => ({
        data: [makeRosterRow({ membership_id: 'm1', status: 'active' })],
        error: null,
      }),
      suspend: async () => {
        suspendCallCount += 1;
        return suspendDeferred.promise;
      },
      revoke: async () => {
        throw new Error('Network request failed: timeout');
      },
    });

    const controller = createOwnerStaffController({
      resolveClient: () => ({ ok: true, client }),
      invalidationBus: bus,
    });

    controller.setContext('prop-a', 'owner-1');
    await flushMicrotasks();

    // Launch two concurrent suspends — second MUST be blocked immediately
    const firstPromise = controller.suspendWarden('m1');
    const secondOutcome = await controller.suspendWarden('m1');
    assert.equal(secondOutcome.ok, false);
    assert.equal(suspendCallCount, 1);
    assert.equal(controller.getSnapshot().mutatingMembershipId, 'm1');
    assert.equal(controller.getSnapshot().mutatingAction, 'suspend');
    // Status NOT optimistically flipped while in flight
    assert.equal(controller.getSnapshot().members[0]?.status, 'active');

    // Reject first with explicit terminal/permission error
    suspendDeferred.resolve({
      data: null,
      error: {
        code: '23514',
        message: 'Revoked warden membership is terminal and cannot be reactivated',
      },
    });
    const firstOutcome = await firstPromise;
    assert.equal(firstOutcome.ok, false);
    if (!firstOutcome.ok) {
      assert.equal(firstOutcome.category, 'revoked_terminal');
      assert.equal(firstOutcome.isAmbiguous, false);
    }
    assert.equal(controller.getSnapshot().feedback?.tone, 'error');
    assert.equal(controller.getSnapshot().feedback?.isAmbiguous, false);
    assert.equal(controller.getSnapshot().members[0]?.status, 'active');
    assert.equal(published.length, 0);

    // Ambiguous network failure marks isAmbiguous=true and tone='warning', no invalidation published
    const ambiguousOutcome = await controller.revokeWarden('m1');
    assert.equal(ambiguousOutcome.ok, false);
    if (!ambiguousOutcome.ok) {
      assert.equal(ambiguousOutcome.category, 'network');
      assert.equal(ambiguousOutcome.isAmbiguous, true);
    }
    assert.equal(controller.getSnapshot().feedback?.tone, 'warning');
    assert.equal(controller.getSnapshot().feedback?.isAmbiguous, true);
    assert.equal(controller.getSnapshot().members[0]?.status, 'active');
    assert.equal(published.length, 0);

    controller.dispose();
  });

  it('enforces owner-only route & permission protection for /staff and drops suspended/revoked property while keeping other active property', async () => {
    const activeWardenProp = {
      id: 'prop-a',
      name: 'Alpha PG',
      role: 'warden' as const,
      status: 'active' as const,
      ownerUserId: 'owner-1',
      city: 'Bengaluru',
      state: 'Karnataka',
      currencyCode: 'INR',
      membershipId: 'm-a',
      membershipStatus: 'active' as const,
      createdAt: '2026-12-01T00:00:00.000Z',
    };

    const wardenPerms = resolveAccessPermissions('warden', activeWardenProp);
    assert.equal(wardenPerms.canManageStaff, false);
    assert.equal(wardenPerms.canManageInvitations, false);

    const ownerPerms = resolveAccessPermissions('owner', {
      ...activeWardenProp,
      role: 'owner',
      membershipId: null,
      membershipStatus: null,
    });
    assert.equal(ownerPerms.canManageStaff, true);
    assert.equal(ownerPerms.canManageInvitations, true);

    const wardenNav = evaluateRouteNavigation('/staff', {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'warden',
      activeRole: 'warden',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(wardenNav.allowed, false);
    assert.ok(wardenNav.redirectTo !== null);

    const ownerNav = evaluateRouteNavigation('/staff', {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'owner',
      activeRole: 'owner',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(ownerNav.allowed, true);
    assert.equal(ownerNav.redirectTo, null);

    // Multi-property access resolution: suspend Property A -> Property B preserved
    let propAStatus: 'active' | 'suspended' | 'revoked' = 'active';
    const properties: PropertyAccessRow[] = [
      {
        id: 'prop-a',
        owner_user_id: 'owner-1',
        name: 'Alpha PG',
        city: 'Bengaluru',
        state: 'Karnataka',
        status: 'active',
        currency_code: 'INR',
        created_at: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'prop-b',
        owner_user_id: 'owner-2',
        name: 'Beta Hostel',
        city: 'Pune',
        state: 'Maharashtra',
        status: 'active',
        currency_code: 'INR',
        created_at: '2026-12-02T00:00:00.000Z',
      },
    ];

    const accessClient: AccessQueryClientLike = {
      from(table: 'properties' | 'property_members') {
        if (table === 'properties') {
          let mode: 'eq' | 'in' = 'eq';
          let inIds: readonly string[] = [];
          const chain = {
            select: () => chain,
            eq: () => {
              mode = 'eq';
              return chain;
            },
            in: (_col: 'id' | 'owner_user_id', vals: readonly string[]) => {
              mode = 'in';
              inIds = vals;
              return chain;
            },
            order: () => chain,
            then<
              TResult1 = AccessQueryResponse<PropertyAccessRow>,
              TResult2 = never,
            >(
              onfulfilled?:
                | ((
                    value: AccessQueryResponse<PropertyAccessRow>
                  ) => TResult1 | PromiseLike<TResult1>)
                | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
            ) {
              const data =
                mode === 'eq'
                  ? []
                  : properties.filter((p) => inIds.includes(p.id));
              return Promise.resolve({ data, error: null }).then(
                onfulfilled ?? undefined,
                onrejected ?? undefined
              );
            },
          };
          return chain as never;
        }

        const memberChain = {
          select: () => memberChain,
          eq: () => memberChain,
          order: () => memberChain,
          then<
            TResult1 = AccessQueryResponse<PropertyMemberAccessRow>,
            TResult2 = never,
          >(
            onfulfilled?:
              | ((
                  value: AccessQueryResponse<PropertyMemberAccessRow>
                ) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
          ) {
            const rows: PropertyMemberAccessRow[] = [
              {
                id: 'mem-a',
                property_id: 'prop-a',
                user_id: 'warden-1',
                role: 'warden',
                status: propAStatus,
                created_at: '2026-12-01T00:00:00.000Z',
              },
              {
                id: 'mem-b',
                property_id: 'prop-b',
                user_id: 'warden-1',
                role: 'warden',
                status: 'active',
                created_at: '2026-12-02T00:00:00.000Z',
              },
            ];
            return Promise.resolve({ data: rows, error: null }).then(
              onfulfilled ?? undefined,
              onrejected ?? undefined
            );
          },
        };
        return memberChain as never;
      },
    };

    const accessCtrl = createAccessController({
      resolveClient: () => ({ ok: true, client: accessClient }),
    });
    accessCtrl.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'warden-1',
    });
    await accessCtrl.refreshAccess();
    assert.equal(accessCtrl.getSnapshot().properties.length, 2);
    assert.equal(accessCtrl.getSnapshot().activePropertyId, 'prop-a');

    // Suspend on Property A -> automatically falls back to active Property B
    propAStatus = 'suspended';
    await accessCtrl.refreshAccess();
    assert.equal(accessCtrl.getSnapshot().status, 'warden');
    assert.equal(accessCtrl.getSnapshot().properties.length, 1);
    assert.equal(accessCtrl.getSnapshot().activePropertyId, 'prop-b');
    assert.equal(accessCtrl.getSnapshot().inactiveMembershipCount, 1);

    // Revoke on Property A -> Property B still intact
    propAStatus = 'revoked';
    await accessCtrl.refreshAccess();
    assert.equal(accessCtrl.getSnapshot().status, 'warden');
    assert.equal(accessCtrl.getSnapshot().properties.length, 1);
    assert.equal(accessCtrl.getSnapshot().activePropertyId, 'prop-b');

    accessCtrl.dispose();
  });

  it('preserves existing invitation controller workflow without regressions', async () => {
    const inviteClient: InvitationRpcClientLike = {
      rpc: (fn) => {
        if (fn === 'list_property_warden_invitations') {
          return Promise.resolve({ data: [], error: null }) as never;
        }
        return Promise.resolve({ data: null, error: null }) as never;
      },
    };
    const invCtrl = createOwnerInvitationsController({
      resolveClient: () => ({ ok: true, client: inviteClient }),
    });
    invCtrl.setProperty('prop-a', 'Alpha PG');
    await flushMicrotasks();
    assert.equal(invCtrl.getSnapshot().loadStatus, 'ready');
    assert.deepEqual(invCtrl.getSnapshot().invitations, []);
    invCtrl.dispose();
  });

  it('verifies static security invariants across Phase 5 TS, UI, SQL migration, and pgTAP test plan', () => {
    const root = process.cwd();

    const tsFiles = [
      'src/features/invitations/staff-types.ts',
      'src/features/invitations/staff-errors.ts',
      'src/features/invitations/staff-repository.ts',
      'src/features/invitations/staff-client.ts',
      'src/features/invitations/owner-staff-controller.ts',
      'src/app/(app)/staff/index.tsx',
    ];

    for (const rel of tsFiles) {
      const src = fs.readFileSync(path.join(root, rel), 'utf8');
      assert.equal(/\bas\s+any\b/.test(src), false, `as any in ${rel}`);
      assert.equal(/\bas\s+unknown\b/.test(src), false, `as unknown in ${rel}`);
      assert.equal(/@ts-(?:ignore|expect-error)/.test(src), false, `ts-suppress in ${rel}`);
      assert.equal(/\bconsole\./.test(src), false, `console.* in ${rel}`);
      assert.equal(/\bwindow\.(?:alert|open)\b/.test(src), false, `window.alert/open in ${rel}`);
      assert.equal(/\bapp_private\b/.test(src), false, `app_private in ${rel}`);
      assert.equal(/\bservice_role\b/.test(src), false, `service_role in ${rel}`);
      assert.equal(
        /from\(['"]property_members['"]\)/.test(src),
        false,
        `direct property_members query in ${rel}`
      );
    }

    // Confirm staff screen wires Warden Roster, ConfirmDialog copy, and preserves invitation sections
    const staffUi = fs.readFileSync(
      path.join(root, 'src/app/(app)/staff/index.tsx'),
      'utf8'
    );
    assert.ok(staffUi.includes('Warden Roster'));
    assert.ok(staffUi.includes('Suspend Warden Access?'));
    assert.ok(staffUi.includes('Reactivate Warden Access?'));
    assert.ok(staffUi.includes('Revoke Warden Access Permanently?'));
    assert.ok(staffUi.includes('Refresh Roster to Verify'));
    assert.ok(staffUi.includes('Invite a Warden'));
    assert.ok(staffUi.includes('Invitation History'));
    assert.ok(staffUi.includes('Revoke Warden Invitation?'));
    assert.ok(staffUi.includes('useFocusEffect'));

    // SQL migration static security verification
    const migrationSql = fs.readFileSync(
      path.join(
        root,
        'supabase/migrations/20261208100000_stage_12_phase5_warden_roster_and_lifecycle.sql'
      ),
      'utf8'
    );
    for (const fnName of [
      'public.list_property_warden_roster',
      'public.suspend_warden_membership',
      'public.reactivate_warden_membership',
      'public.revoke_warden_membership',
      'app_private.transition_warden_membership_status',
      'app_private.append_property_member_audit_log',
    ]) {
      assert.ok(migrationSql.includes(fnName), `Missing ${fnName} in migration`);
    }
    const migrationSqlCode = migrationSql.replace(/^--.*$/gm, '');
    assert.equal(
      (migrationSqlCode.match(/^SECURITY DEFINER$/gm) ?? []).length,
      6,
      'All 6 privileged functions must be SECURITY DEFINER'
    );
    assert.equal(
      (migrationSqlCode.match(/SET search_path = ''/g) ?? []).length,
      9,
      'All 9 migration functions/triggers must pin SET search_path = empty'
    );
    assert.equal(
      (migrationSqlCode.match(/OWNER TO postgres/g) ?? []).length,
      9,
      'All 9 migration functions/triggers must be OWNER TO postgres'
    );
    assert.ok(
      migrationSql.includes(
        'ALTER TABLE app_private.property_member_audit_logs ENABLE ROW LEVEL SECURITY;'
      )
    );
    assert.ok(
      migrationSql.includes(
        'REVOKE ALL ON TABLE app_private.property_member_audit_logs FROM PUBLIC, anon, authenticated;'
      )
    );
    // Must never project auth.users emails/passwords/metadata inside roster query
    assert.equal(/FROM\s+auth\.users/i.test(migrationSql), false);
    assert.equal(/raw_user_meta_data/i.test(migrationSql), false);
    assert.equal(/encrypted_password/i.test(migrationSql), false);

    // pgTAP plan(N) matches exact assertion count
    const pgtapSql = fs.readFileSync(
      path.join(
        root,
        'supabase/tests/database/11_warden_roster_and_lifecycle.sql'
      ),
      'utf8'
    );
    const planMatch = pgtapSql.match(/SELECT plan\((\d+)\);/);
    assert.ok(planMatch, 'pgTAP file must declare SELECT plan(N)');
    const declaredPlan = Number(planMatch[1]);
    const assertionMatches =
      pgtapSql.match(
        /^SELECT\s+(?:has_table|ok|is|isnt|results_eq|is_empty|throws_ok|lives_ok)\s*\(/gm
      ) ?? [];
    assert.equal(
      assertionMatches.length,
      declaredPlan,
      `pgTAP plan(${declaredPlan}) must equal actual assertion count (${assertionMatches.length})`
    );
  });
});
