/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';

import type { OnboardingResolutionStatus } from '@/features/onboarding';
import { SupabaseConfigurationError } from '@/lib/supabase/types';

import {
  AccessProviderBase,
  useAccess,
  usePermissions,
} from '../access-context-core';
import { createAccessController } from '../access-controller';
import { AccessResolutionError, classifyAndMapAccessError } from '../errors';
import { NO_ACCESS_PERMISSIONS, resolveAccessPermissions } from '../permissions';
import { fetchAuthorizedProperties } from '../repository';
import {
  type AppRouteIdentifier,
  type RoutingSnapshotInput,
  evaluateRouteNavigation,
  resolveRouteAccessGuards,
} from '../route-guards';
import type {
  AccessQueryClientLike,
  AccessQueryResponse,
  AccessStatus,
  PropertyAccessRow,
  PropertyMemberAccessRow,
  PropertyRole,
} from '../types';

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

interface MockAccessDbConfig {
  ownedProperties?: PropertyAccessRow[];
  memberProperties?: PropertyAccessRow[];
  memberships?: PropertyMemberAccessRow[];
  ownedError?: AccessQueryResponse<PropertyAccessRow>['error'];
  membershipsError?: AccessQueryResponse<PropertyMemberAccessRow>['error'];
  memberPropsError?: AccessQueryResponse<PropertyAccessRow>['error'];
  onPropertiesQuery?: (mode: 'eq' | 'in', args: unknown) => void;
  onMembershipsQuery?: (userId: string) => void;
  customOwnedPromise?: () => Promise<AccessQueryResponse<PropertyAccessRow>>;
}

function createMockAccessClient(config: MockAccessDbConfig = {}): {
  client: AccessQueryClientLike;
  counts: { owned: number; memberships: number; memberProps: number };
} {
  const counts = { owned: 0, memberships: 0, memberProps: 0 };

  const client: AccessQueryClientLike = {
    from(table: 'properties' | 'property_members') {
      if (table === 'properties') {
        let mode: 'eq' | 'in' | null = null;
        let eqCol = '';
        let eqVal = '';
        let inVals: readonly string[] = [];

        const chain = {
          select() {
            return chain;
          },
          eq(col: string, val: string) {
            mode = 'eq';
            eqCol = col;
            eqVal = val;
            return chain;
          },
          in(col: string, vals: readonly string[]) {
            mode = 'in';
            eqCol = col;
            inVals = vals;
            return chain;
          },
          order() {
            return chain;
          },
          then<TResult1 = AccessQueryResponse<PropertyAccessRow>, TResult2 = never>(
            onfulfilled?:
              | ((
                  value: AccessQueryResponse<PropertyAccessRow>
                ) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
          ): Promise<TResult1 | TResult2> {
            const exec = async (): Promise<
              AccessQueryResponse<PropertyAccessRow>
            > => {
              if (mode === 'eq') {
                counts.owned += 1;
                config.onPropertiesQuery?.('eq', { eqCol, eqVal });
                if (config.customOwnedPromise) {
                  return config.customOwnedPromise();
                }
                if (config.ownedError) {
                  return { data: null, error: config.ownedError };
                }
                const rows = (config.ownedProperties ?? []).filter((row) =>
                  eqCol === 'owner_user_id' ? row.owner_user_id === eqVal : true
                );
                return { data: rows, error: null };
              }

              counts.memberProps += 1;
              config.onPropertiesQuery?.('in', { eqCol, inVals });
              if (config.memberPropsError) {
                return { data: null, error: config.memberPropsError };
              }
              const allRows = [
                ...(config.ownedProperties ?? []),
                ...(config.memberProperties ?? []),
              ];
              const rows = allRows.filter((row) => inVals.includes(row.id));
              return { data: rows, error: null };
            };

            return exec().then(onfulfilled ?? undefined, onrejected ?? undefined);
          },
        };

        return chain as unknown as ReturnType<
          AccessQueryClientLike['from']
        > & {
          from?: never;
        } as never;
      }

      let userIdFilter = '';
      const memberChain = {
        select() {
          return memberChain;
        },
        eq(col: string, val: string) {
          if (col === 'user_id') {
            userIdFilter = val;
          }
          return memberChain;
        },
        order() {
          return memberChain;
        },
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
        ): Promise<TResult1 | TResult2> {
          const exec = async (): Promise<
            AccessQueryResponse<PropertyMemberAccessRow>
          > => {
            counts.memberships += 1;
            config.onMembershipsQuery?.(userIdFilter);
            if (config.membershipsError) {
              return { data: null, error: config.membershipsError };
            }
            const rows = (config.memberships ?? []).filter((row) =>
              userIdFilter ? row.user_id === userIdFilter : true
            );
            return { data: rows, error: null };
          };

          return exec().then(onfulfilled ?? undefined, onrejected ?? undefined);
        },
      };

      return memberChain as never;
    },
  };

  return { client, counts };
}

function makePropertyRow(
  overrides: Partial<PropertyAccessRow> = {}
): PropertyAccessRow {
  return {
    id: overrides.id ?? 'prop-1',
    owner_user_id: overrides.owner_user_id ?? 'owner-1',
    name: overrides.name ?? 'Sri Sai PG',
    city: overrides.city ?? 'Bengaluru',
    state: overrides.state ?? 'Karnataka',
    status: overrides.status ?? 'active',
    currency_code: overrides.currency_code ?? 'INR',
    created_at: overrides.created_at ?? '2026-01-01T00:00:00.000Z',
  };
}

function makeMembershipRow(
  overrides: Partial<PropertyMemberAccessRow> = {}
): PropertyMemberAccessRow {
  return {
    id: overrides.id ?? 'mem-1',
    property_id: overrides.property_id ?? 'prop-2',
    user_id: overrides.user_id ?? 'warden-1',
    role: overrides.role ?? 'warden',
    status: overrides.status ?? 'active',
    created_at: overrides.created_at ?? '2026-01-02T00:00:00.000Z',
  };
}

describe('Stage 07H Repository & Database-Backed Role Resolution', () => {
  it('rejects empty userId fail-closed', async () => {
    const { client } = createMockAccessClient();
    await assert.rejects(
      () => fetchAuthorizedProperties(client, '   '),
      (err: unknown) =>
        err instanceof AccessResolutionError && err.category === 'auth'
    );
  });

  it('resolves active owner property and excludes archived properties', async () => {
    const { client } = createMockAccessClient({
      ownedProperties: [
        makePropertyRow({
          id: 'prop-archived',
          name: 'Archived Hostel',
          status: 'archived',
          created_at: '2025-12-01T00:00:00.000Z',
        }),
        makePropertyRow({
          id: 'prop-active',
          name: 'Active Residency',
          status: 'active',
          created_at: '2026-01-05T00:00:00.000Z',
        }),
      ],
    });

    const result = await fetchAuthorizedProperties(client, 'owner-1');
    assert.equal(result.archivedPropertyCount, 1);
    assert.equal(result.inactiveMembershipCount, 0);
    assert.equal(result.properties.length, 1);
    assert.equal(result.properties[0]?.id, 'prop-active');
    assert.equal(result.properties[0]?.role, 'owner');
    assert.equal(result.properties[0]?.membershipId, null);
  });

  it('resolves active warden membership while rejecting invited, suspended, revoked, and archived targets', async () => {
    const { client } = createMockAccessClient({
      memberships: [
        makeMembershipRow({
          id: 'mem-invited',
          property_id: 'prop-invited',
          user_id: 'warden-1',
          status: 'invited',
        }),
        makeMembershipRow({
          id: 'mem-suspended',
          property_id: 'prop-suspended',
          user_id: 'warden-1',
          status: 'suspended',
        }),
        makeMembershipRow({
          id: 'mem-revoked',
          property_id: 'prop-revoked',
          user_id: 'warden-1',
          status: 'revoked',
        }),
        makeMembershipRow({
          id: 'mem-archived-prop',
          property_id: 'prop-archived',
          user_id: 'warden-1',
          status: 'active',
        }),
        makeMembershipRow({
          id: 'mem-active',
          property_id: 'prop-active',
          user_id: 'warden-1',
          status: 'active',
        }),
      ],
      memberProperties: [
        makePropertyRow({
          id: 'prop-archived',
          owner_user_id: 'owner-2',
          status: 'archived',
        }),
        makePropertyRow({
          id: 'prop-active',
          owner_user_id: 'owner-2',
          name: 'Lakshmi Nilayam PG',
          status: 'active',
        }),
      ],
    });

    const result = await fetchAuthorizedProperties(client, 'warden-1');
    assert.equal(result.inactiveMembershipCount, 3);
    assert.equal(result.archivedPropertyCount, 1);
    assert.equal(result.properties.length, 1);
    assert.equal(result.properties[0]?.id, 'prop-active');
    assert.equal(result.properties[0]?.role, 'warden');
    assert.equal(result.properties[0]?.membershipId, 'mem-active');
    assert.equal(result.properties[0]?.membershipStatus, 'active');
  });

  it('handles multi-property dual-role user deterministically and gives owner precedence over self-membership', async () => {
    const { client } = createMockAccessClient({
      ownedProperties: [
        makePropertyRow({
          id: 'prop-own-b',
          owner_user_id: 'user-dual',
          name: 'Owned PG Two',
          created_at: '2026-02-01T00:00:00.000Z',
        }),
        makePropertyRow({
          id: 'prop-own-a',
          owner_user_id: 'user-dual',
          name: 'Owned PG One',
          created_at: '2026-01-10T00:00:00.000Z',
        }),
      ],
      memberships: [
        makeMembershipRow({
          id: 'mem-warden-earlier',
          property_id: 'prop-warden-1',
          user_id: 'user-dual',
          status: 'active',
        }),
        // Anomalous self-membership row on owned property must not overwrite owner role
        makeMembershipRow({
          id: 'mem-self',
          property_id: 'prop-own-a',
          user_id: 'user-dual',
          status: 'active',
        }),
      ],
      memberProperties: [
        makePropertyRow({
          id: 'prop-warden-1',
          owner_user_id: 'other-owner',
          name: 'Warden PG',
          created_at: '2025-12-01T00:00:00.000Z',
        }),
      ],
    });

    const result = await fetchAuthorizedProperties(client, 'user-dual');
    assert.deepEqual(
      result.properties.map((p) => `${p.id}:${p.role}`),
      ['prop-own-a:owner', 'prop-own-b:owner', 'prop-warden-1:warden']
    );
  });

  it('throws on PostgREST query error so controller fails closed', async () => {
    const { client } = createMockAccessClient({
      membershipsError: { message: 'JWT expired', code: '42501', status: 401 },
    });

    await assert.rejects(() => fetchAuthorizedProperties(client, 'owner-1'));
  });
});

describe('Stage 07H Permissions Matrix (RLS Alignment)', () => {
  const sampleProp = {
    id: 'prop-1',
    name: 'Test PG',
    role: 'owner' as const,
    status: 'active' as const,
    ownerUserId: 'owner-1',
    city: 'Bengaluru',
    state: 'Karnataka',
    currencyCode: 'INR',
    membershipId: null,
    membershipStatus: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('fails closed with zero permissions on loading, unauthenticated, no_access, error, or null property', () => {
    for (const status of [
      'loading',
      'unauthenticated',
      'no_access',
      'error',
    ] as const) {
      assert.deepEqual(
        resolveAccessPermissions(status, sampleProp),
        NO_ACCESS_PERMISSIONS
      );
    }

    assert.deepEqual(resolveAccessPermissions('owner', null), NO_ACCESS_PERMISSIONS);
    assert.deepEqual(resolveAccessPermissions('warden', null), NO_ACCESS_PERMISSIONS);
  });

  it('grants full operational and administrative permissions to active owner', () => {
    const perms = resolveAccessPermissions('owner', {
      ...sampleProp,
      role: 'owner',
    });

    assert.equal(perms.role, 'owner');
    assert.equal(perms.hasPropertyAccess, true);
    assert.equal(perms.canManageProperty, true);
    assert.equal(perms.canManageStaff, true);
    assert.equal(perms.canManageInvitations, true);
    assert.equal(perms.canViewRooms, true);
    assert.equal(perms.canManageRooms, true);
    assert.equal(perms.canViewTenants, true);
    assert.equal(perms.canManageTenants, true);
    assert.equal(perms.canViewPayments, true);
    assert.equal(perms.canManagePayments, true);
    assert.equal(perms.canManageRentAgreements, true);
    assert.equal(perms.canViewReports, true);
    assert.equal(perms.canViewAuditReports, true);
  });

  it('scopes active warden strictly to RLS operational privileges', () => {
    const perms = resolveAccessPermissions('warden', {
      ...sampleProp,
      role: 'warden',
      membershipId: 'mem-1',
      membershipStatus: 'active',
    });

    assert.equal(perms.role, 'warden');
    assert.equal(perms.hasPropertyAccess, true);
    // Restricted per SQL RLS:
    assert.equal(perms.canManageProperty, false);
    assert.equal(perms.canManageStaff, false);
    assert.equal(perms.canManageInvitations, false);
    assert.equal(perms.canManageRooms, false);
    assert.equal(perms.canManagePayments, false);
    assert.equal(perms.canManageRentAgreements, false);
    assert.equal(perms.canViewAuditReports, false);
    // Permitted per SQL RLS:
    assert.equal(perms.canViewRooms, true);
    assert.equal(perms.canViewTenants, true);
    assert.equal(perms.canManageTenants, true);
    assert.equal(perms.canViewPayments, true);
    assert.equal(perms.canViewReports, true);
  });
});

describe('Stage 07H Access Controller Lifecycle & Multi-Property Switching', () => {
  it('resolves unauthenticated, owner, warden, and unassigned states cleanly', async () => {
    const dbByUser = {
      currentOwned: [] as PropertyAccessRow[],
      currentMemberships: [] as PropertyMemberAccessRow[],
      memberProperties: [
        makePropertyRow({
          id: 'prop-warden',
          owner_user_id: 'owner-other',
          name: 'Warden Hostel',
        }),
      ],
    };

    const controller = createAccessController({
      resolveClient: () => ({
        ok: true,
        client: createMockAccessClient({
          ownedProperties: dbByUser.currentOwned,
          memberships: dbByUser.currentMemberships,
          memberProperties: dbByUser.memberProperties,
        }).client,
      }),
      nowIso: () => '2026-12-05T07:00:00.000Z',
    });

    assert.equal(controller.getSnapshot().status, 'loading');

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: false,
      userId: null,
    });
    assert.equal(controller.getSnapshot().status, 'unauthenticated');
    assert.equal(controller.getSnapshot().properties.length, 0);

    dbByUser.currentOwned.push(
      makePropertyRow({ id: 'prop-own', owner_user_id: 'u-owner', name: 'Own PG' })
    );
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'u-owner',
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-own');

    // Switch account to unassigned user -> immediately clears old owner state!
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'u-unassigned',
    });
    assert.equal(controller.getSnapshot().status, 'loading');
    assert.equal(controller.getSnapshot().activeProperty, null);
    assert.equal(controller.getSnapshot().properties.length, 0);

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(controller.getSnapshot().status, 'no_access');

    // Account assigned as warden and refreshed
    dbByUser.currentMemberships.push(
      makeMembershipRow({
        id: 'mem-9',
        property_id: 'prop-warden',
        user_id: 'u-unassigned',
        status: 'active',
      })
    );
    const refreshed = await controller.refreshAccess({
      forceFresh: true,
      preferredPropertyId: 'prop-warden',
    });
    assert.equal(refreshed.ok, true);
    assert.equal(controller.getSnapshot().status, 'warden');
    assert.equal(controller.getSnapshot().activeProperty?.role, 'warden');

    // Sign out wipes everything
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: false,
      userId: null,
    });
    assert.equal(controller.getSnapshot().status, 'unauthenticated');
    assert.equal(controller.getSnapshot().properties.length, 0);
    assert.equal(controller.getSnapshot().activeProperty, null);

    controller.dispose();
  });

  it('revalidates DB on switchActiveProperty and rejects revoked/unauthorized properties', async () => {
    let wardenStillActive = true;

    const controller = createAccessController({
      resolveClient: () => ({
        ok: true,
        client: createMockAccessClient({
          ownedProperties: [
            makePropertyRow({
              id: 'prop-own',
              owner_user_id: 'u-dual',
              name: 'My Owned PG',
            }),
          ],
          memberships: wardenStillActive
            ? [
                makeMembershipRow({
                  id: 'mem-w',
                  property_id: 'prop-warden',
                  user_id: 'u-dual',
                  status: 'active',
                }),
              ]
            : [
                makeMembershipRow({
                  id: 'mem-w',
                  property_id: 'prop-warden',
                  user_id: 'u-dual',
                  status: 'revoked',
                }),
              ],
          memberProperties: [
            makePropertyRow({
              id: 'prop-warden',
              owner_user_id: 'other-owner',
              name: 'Assigned Warden PG',
            }),
          ],
        }).client,
      }),
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'u-dual',
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().hasMultipleProperties, true);

    // Switch to warden property -> active role becomes 'warden'
    const switchedToWarden = await controller.switchActiveProperty('prop-warden');
    assert.equal(switchedToWarden.ok, true);
    assert.equal(controller.getSnapshot().status, 'warden');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-warden');

    // Switch back to owned property -> active role becomes 'owner'
    const switchedToOwner = await controller.switchActiveProperty('prop-own');
    assert.equal(switchedToOwner.ok, true);
    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-own');

    // Unauthorized property rejected
    const badSwitch = await controller.switchActiveProperty('prop-foreign');
    assert.equal(badSwitch.ok, false);

    // If warden membership is revoked in DB before revalidation completes, switch fails safely
    wardenStillActive = false;
    const revokedSwitch = await controller.switchActiveProperty('prop-warden');
    assert.equal(revokedSwitch.ok, false);
    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-own');

    controller.dispose();
  });

  it('discards stale out-of-order responses across account switches and forced refreshes', async () => {
    const firstUserDeferred =
      createDeferred<AccessQueryResponse<PropertyAccessRow>>();
    let callIdx = 0;

    const controller = createAccessController({
      resolveClient: () => ({
        ok: true,
        client: createMockAccessClient({
          customOwnedPromise: () => {
            callIdx += 1;
            if (callIdx === 1) {
              return firstUserDeferred.promise;
            }
            return Promise.resolve({
              data: [
                makePropertyRow({
                  id: 'prop-user-2',
                  owner_user_id: 'user-2',
                  name: 'Second User PG',
                }),
              ],
              error: null,
            });
          },
        }).client,
      }),
    });

    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-1',
    });

    // Switch to user-2 BEFORE user-1 resolves
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-2',
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(controller.getSnapshot().userId, 'user-2');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-user-2');

    // Now resolve stale user-1 response — must be ignored!
    firstUserDeferred.resolve({
      data: [
        makePropertyRow({
          id: 'prop-user-1',
          owner_user_id: 'user-1',
          name: 'Stale User 1 PG',
        }),
      ],
      error: null,
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(controller.getSnapshot().userId, 'user-2');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-user-2');
    controller.dispose();
  });

  it('fails closed on missing configuration and database errors', async () => {
    const missingConfigController = createAccessController({
      resolveClient: () => ({
        ok: false as const,
        error: new SupabaseConfigurationError('Missing config', []),
        message: 'Missing config',
      }),
    });

    missingConfigController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(missingConfigController.getSnapshot().status, 'error');
    assert.equal(missingConfigController.getSnapshot().errorCategory, 'config');
    assert.equal(missingConfigController.getSnapshot().properties.length, 0);
    missingConfigController.dispose();

    const dbErrController = createAccessController({
      resolveClient: () => ({
        ok: true,
        client: createMockAccessClient({
          ownedError: { message: 'Network request failed', status: 0 },
        }).client,
      }),
    });

    dbErrController.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-1',
    });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(dbErrController.getSnapshot().status, 'error');
    assert.equal(dbErrController.getSnapshot().errorCategory, 'network');
    assert.equal(dbErrController.getSnapshot().properties.length, 0);
    dbErrController.dispose();
  });
});

describe('Stage 07H Error Classification & Context SSR Integration', () => {
  it('classifies access errors cleanly without exposing raw internals', () => {
    assert.equal(
      classifyAndMapAccessError(new SupabaseConfigurationError('env missing', []))
        .category,
      'config'
    );
    assert.equal(
      classifyAndMapAccessError({ status: 401, message: 'Invalid JWT' })
        .category,
      'auth'
    );
    assert.equal(
      classifyAndMapAccessError(new TypeError('Network request failed'))
        .category,
      'network'
    );
    assert.equal(
      classifyAndMapAccessError(new Error('unexpected sql error')).category,
      'unknown'
    );
  });

  it('renders AccessProviderBase and exposes useAccess / usePermissions fail-closed initially', () => {
    function Consumer() {
      const access = useAccess();
      const permissions = usePermissions();
      return React.createElement(
        'span',
        null,
        `${access.status}:${permissions.canManageStaff}`
      );
    }

    const html = renderToStaticMarkup(
      React.createElement(
        AccessProviderBase,
        {
          auth: { isLoading: true, isAuthenticated: false, userId: null },
          resolveClient: () => ({
            ok: false as const,
            error: new Error('not needed'),
            message: 'not needed',
          }),
        },
        React.createElement(Consumer)
      )
    );

    assert.equal(html, '<span>loading:false</span>');
  });
});

describe('Stage 07H Route Guards & Exhaustive Loop-Free Matrix', () => {
  const ALL_ROUTES: AppRouteIdentifier[] = [
    '/',
    '/rooms',
    '/tenants',
    '/payments',
    '/payments/record',
    '/payments/[paymentId]',
    '/payments/replace/[paymentId]',
    '/reports',
    '/reports/audit',
    '/staff',
    '/settings',
    '/rent-preview',
    '/sign-in',
    '/onboarding',
    '/no-access',
    '/invite',
    '/invite/[token]',
    '/loading',
  ];

  const PROTECTED_APP_ROUTES: AppRouteIdentifier[] = [
    '/',
    '/rooms',
    '/tenants',
    '/payments',
    '/payments/record',
    '/payments/[paymentId]',
    '/payments/replace/[paymentId]',
    '/reports',
    '/reports/audit',
    '/staff',
    '/settings',
    '/rent-preview',
  ];

  it('has zero redirect loops across every reachable auth/access/onboarding/invite state', () => {
    const authStates = [
      { isAuthLoading: true, isAuthenticated: false },
      { isAuthLoading: false, isAuthenticated: false },
      { isAuthLoading: false, isAuthenticated: true },
    ];
    const accessStatuses: AccessStatus[] = [
      'loading',
      'unauthenticated',
      'owner',
      'warden',
      'no_access',
      'error',
    ];
    const roles: (PropertyRole | null)[] = [null, 'owner', 'warden'];
    const onboardingStatuses: OnboardingResolutionStatus[] = [
      'unauthenticated',
      'loading',
      'incomplete',
      'completed',
      'network_error',
      'config_error',
    ];
    const bools = [false, true];
    const counts = [0, 1];

    let combinationsChecked = 0;

    for (const auth of authStates) {
      for (const accessStatus of accessStatuses) {
        for (const activeRole of roles) {
          for (const onboardingStatus of onboardingStatuses) {
            for (const hasOnboardingCompletion of bools) {
              for (const hasPendingToken of bools) {
                for (const inactiveMembershipCount of counts) {
                  for (const archivedPropertyCount of counts) {
                    const snapshot: RoutingSnapshotInput = {
                      isAuthLoading: auth.isAuthLoading,
                      isAuthenticated: auth.isAuthenticated,
                      accessStatus,
                      activeRole,
                      onboardingStatus,
                      hasOnboardingCompletion,
                      hasPendingToken,
                      inactiveMembershipCount,
                      archivedPropertyCount,
                    };

                    combinationsChecked += 1;

                    for (const route of ALL_ROUTES) {
                      const decision = evaluateRouteNavigation(route, snapshot);
                      if (!decision.allowed) {
                        assert.ok(
                          decision.redirectTo,
                          `Blocked route ${route} must specify redirectTo`
                        );
                        const targetDecision = evaluateRouteNavigation(
                          decision.redirectTo as AppRouteIdentifier,
                          snapshot
                        );
                        assert.equal(
                          targetDecision.allowed,
                          true,
                          `Redirect loop detected: ${route} -> ${String(decision.redirectTo)} blocked in state ${JSON.stringify(snapshot)}`
                        );
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    assert.ok(combinationsChecked > 1000);
  });

  it('prevents protected screen access while loading, unauthenticated, no_access, or error', () => {
    const gatedStates: RoutingSnapshotInput[] = [
      {
        isAuthLoading: true,
        isAuthenticated: false,
        accessStatus: 'loading',
        activeRole: null,
        onboardingStatus: 'loading',
        hasPendingToken: false,
        inactiveMembershipCount: 0,
        archivedPropertyCount: 0,
      },
      {
        isAuthLoading: false,
        isAuthenticated: false,
        accessStatus: 'unauthenticated',
        activeRole: null,
        onboardingStatus: 'unauthenticated',
        hasPendingToken: false,
        inactiveMembershipCount: 0,
        archivedPropertyCount: 0,
      },
      {
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'no_access',
        activeRole: null,
        onboardingStatus: 'completed',
        hasPendingToken: false,
        inactiveMembershipCount: 1,
        archivedPropertyCount: 0,
      },
      {
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'error',
        activeRole: null,
        onboardingStatus: 'completed',
        hasPendingToken: false,
        inactiveMembershipCount: 0,
        archivedPropertyCount: 0,
      },
    ];

    for (const state of gatedStates) {
      for (const route of PROTECTED_APP_ROUTES) {
        const res = evaluateRouteNavigation(route, state);
        assert.equal(
          res.allowed,
          false,
          `Expected ${route} to be blocked for state ${state.accessStatus}`
        );
      }

      // Invite routes stay open in every state so cold-start deep links never get dropped.
      assert.equal(evaluateRouteNavigation('/invite', state).allowed, true);
      assert.equal(
        evaluateRouteNavigation('/invite/[token]', state).allowed,
        true
      );
    }
  });

  it('blocks warden from /staff and redirects safely to / while keeping warden routes open', () => {
    const wardenState: RoutingSnapshotInput = {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'warden',
      activeRole: 'warden',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };

    const staffCheck = evaluateRouteNavigation('/staff', wardenState);
    assert.equal(staffCheck.allowed, false);
    assert.equal(staffCheck.redirectTo, '/');

    for (const route of ['/', '/rooms', '/tenants', '/payments', '/reports', '/settings', '/rent-preview'] as const) {
      assert.equal(evaluateRouteNavigation(route, wardenState).allowed, true);
    }

    const ownerState: RoutingSnapshotInput = {
      ...wardenState,
      accessStatus: 'owner',
      activeRole: 'owner',
    };
    assert.equal(evaluateRouteNavigation('/staff', ownerState).allowed, true);
  });

  it('redirects authenticated owner/warden away from /sign-in cleanly', () => {
    const guards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'warden',
      activeRole: 'warden',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });

    assert.equal(guards.canAccessSignIn, false);
    assert.equal(guards.signInRedirectTo, '/');
    assert.equal(guards.defaultAuthenticatedDestination, '/');

    const withInviteGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'warden',
      activeRole: 'warden',
      onboardingStatus: 'completed',
      hasPendingToken: true,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(withInviteGuards.signInRedirectTo, '/invite');
  });

  it('Fix A: keeps /onboarding accessible while access refresh is pending or errored after onboarding completion without granting app access early', () => {
    // 1. Onboarding just completed, access refresh still in progress (previous status 'no_access')
    const pendingRefreshGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'no_access',
      activeRole: null,
      onboardingStatus: 'completed',
      hasOnboardingCompletion: true,
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(pendingRefreshGuards.canAccessOnboarding, true);
    assert.equal(pendingRefreshGuards.canAccessApp, false);
    assert.equal(pendingRefreshGuards.canAccessOwnerRoutes, false);
    assert.equal(pendingRefreshGuards.onboardingRedirectTo, '/onboarding');
    assert.equal(
      evaluateRouteNavigation('/onboarding', {
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'no_access',
        activeRole: null,
        onboardingStatus: 'completed',
        hasOnboardingCompletion: true,
        hasPendingToken: false,
        inactiveMembershipCount: 0,
        archivedPropertyCount: 0,
      }).allowed,
      true
    );
    assert.equal(
      evaluateRouteNavigation('/', {
        isAuthLoading: false,
        isAuthenticated: true,
        accessStatus: 'no_access',
        activeRole: null,
        onboardingStatus: 'completed',
        hasOnboardingCompletion: true,
        hasPendingToken: false,
        inactiveMembershipCount: 0,
        archivedPropertyCount: 0,
      }).allowed,
      false
    );

    // 2. Post-onboarding access refresh failed -> remains on /onboarding for retry, app still blocked
    const errorRefreshGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'error',
      activeRole: null,
      onboardingStatus: 'completed',
      hasOnboardingCompletion: true,
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(errorRefreshGuards.canAccessOnboarding, true);
    assert.equal(errorRefreshGuards.canAccessApp, false);
    assert.equal(errorRefreshGuards.canAccessOwnerRoutes, false);
    assert.equal(errorRefreshGuards.defaultAuthenticatedDestination, '/onboarding');

    // 3. Cold-start completed user without local completion marker & no active property still goes to /no-access
    const coldNoAccessGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'no_access',
      activeRole: null,
      onboardingStatus: 'completed',
      hasOnboardingCompletion: false,
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(coldNoAccessGuards.canAccessOnboarding, false);
    assert.equal(coldNoAccessGuards.onboardingRedirectTo, '/no-access');
    assert.equal(coldNoAccessGuards.canAccessApp, false);

    // 4. Access confirmed as owner -> /onboarding closes and routes cleanly to /
    const confirmedOwnerGuards = resolveRouteAccessGuards({
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'owner',
      activeRole: 'owner',
      onboardingStatus: 'completed',
      hasOnboardingCompletion: true,
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    });
    assert.equal(confirmedOwnerGuards.canAccessOnboarding, false);
    assert.equal(confirmedOwnerGuards.onboardingRedirectTo, '/');
    assert.equal(confirmedOwnerGuards.canAccessApp, true);
    assert.equal(confirmedOwnerGuards.canAccessOwnerRoutes, true);
  });

  it('Fix A: transitions cleanly to owner on forced refresh, supports retry after error, and ignores stale refresh responses', async () => {
    const staleRefreshDeferred =
      createDeferred<AccessQueryResponse<PropertyAccessRow>>();
    let mode: 'initial_empty' | 'stale_pending' | 'fail_once' | 'owner_ready' =
      'initial_empty';

    const controller = createAccessController({
      resolveClient: () => ({
        ok: true,
        client: createMockAccessClient({
          customOwnedPromise: () => {
            if (mode === 'initial_empty') {
              return Promise.resolve({ data: [], error: null });
            }
            if (mode === 'stale_pending') {
              return staleRefreshDeferred.promise;
            }
            if (mode === 'fail_once') {
              return Promise.resolve({
                data: null,
                error: { message: 'Network request failed', status: 0 },
              });
            }
            return Promise.resolve({
              data: [
                makePropertyRow({
                  id: 'prop-new-owner',
                  owner_user_id: 'owner-post-onboard',
                  name: 'New Owner Residency',
                }),
              ],
              error: null,
            });
          },
        }).client,
      }),
    });

    // Initial state: authenticated unassigned user (about to submit onboarding)
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'owner-post-onboard',
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(controller.getSnapshot().status, 'no_access');

    // First post-onboarding refresh hits transient network error -> fails closed
    mode = 'fail_once';
    const errRes = await controller.refreshAccess({
      forceFresh: true,
      preferredPropertyId: 'prop-new-owner',
    });
    assert.equal(errRes.ok, false);
    assert.equal(controller.getSnapshot().status, 'error');
    assert.equal(controller.getSnapshot().properties.length, 0);

    // Start slow refresh #1, then trigger newer refresh #2 that succeeds with owner access
    mode = 'stale_pending';
    const staleRefreshPromise = controller.refreshAccess({
      forceFresh: true,
      preferredPropertyId: 'prop-new-owner',
    });

    mode = 'owner_ready';
    const freshRefreshPromise = controller.refreshAccess({
      forceFresh: true,
      preferredPropertyId: 'prop-new-owner',
    });
    const freshRes = await freshRefreshPromise;
    assert.equal(freshRes.ok, true);
    assert.equal(freshRes.status, 'owner');
    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-new-owner');

    // Late stale refresh #1 resolves with empty data/error -> must NOT clobber confirmed owner state
    staleRefreshDeferred.resolve({
      data: null,
      error: { message: 'Network request failed', status: 0 },
    });
    await staleRefreshPromise;

    assert.equal(controller.getSnapshot().status, 'owner');
    assert.equal(controller.getSnapshot().activeProperty?.id, 'prop-new-owner');
    assert.equal(controller.getSnapshot().errorMessage, null);

    controller.dispose();
  });
});

describe('Stage 07H Security & Architecture Invariants', () => {
  const repoRoot = path.resolve(process.cwd());

  function collectFiles(dir: string): string[] {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const out: string[] = [];
    for (const entry of entries) {
      if (entry.name === '__tests__') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...collectFiles(fullPath));
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        out.push(fullPath);
      }
    }
    return out;
  }

  it('never writes directly to property_members, queries app_private, or persists trusted roles locally', () => {
    const sourceFiles = [
      ...collectFiles(path.join(repoRoot, 'src', 'features', 'access')),
      ...collectFiles(path.join(repoRoot, 'src', 'app')),
    ];

    for (const file of sourceFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      assert.equal(
        /\.from\(\s*['"]property_members['"]\s*\)[\s\S]{0,120}\.(insert|update|upsert|delete)\s*\(/m.test(
          codeOnly
        ),
        false,
        `Forbidden property_members mutation found in ${file}`
      );
      assert.equal(
        /app_private/i.test(codeOnly),
        false,
        `Forbidden app_private reference found in ${file}`
      );
      assert.equal(
        /(SecureStore|AsyncStorage|localStorage)[\s\S]{0,100}(role|permissions|activeRole)/i.test(
          codeOnly
        ),
        false,
        `Trusted roles must not be persisted locally in ${file}`
      );
    }
  });

  it('uses Stack.Protected / Tabs.Protected across root, auth, app, and tabs layouts', () => {
    const rootLayout = fs.readFileSync(
      path.join(repoRoot, 'src/app/_layout.tsx'),
      'utf8'
    );
    const authLayout = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/_layout.tsx'),
      'utf8'
    );
    const appLayout = fs.readFileSync(
      path.join(repoRoot, 'src/app/(app)/_layout.tsx'),
      'utf8'
    );
    const tabsLayout = fs.readFileSync(
      path.join(repoRoot, 'src/app/(app)/(tabs)/_layout.tsx'),
      'utf8'
    );

    assert.match(rootLayout, /Stack\.Protected/);
    assert.match(rootLayout, /AccessProvider/);
    assert.match(authLayout, /Stack\.Protected/);
    assert.match(appLayout, /Stack\.Protected/);
    assert.match(appLayout, /canAccessOwnerRoutes/);
    assert.match(tabsLayout, /Tabs\.Protected/);
  });

  it('requires active database membership confirmation in invite screen before opening Home', () => {
    const inviteScreen = fs.readFileSync(
      path.join(repoRoot, 'src/app/(auth)/invite/index.tsx'),
      'utf8'
    );

    assert.match(inviteScreen, /verifiedMembershipProperty/);
    assert.match(inviteScreen, /refreshAccess/);
    assert.match(inviteScreen, /switchActiveProperty/);
  });
});
