/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
    type RoutingSnapshotInput,
    evaluateRouteNavigation,
    resolveRouteAccessGuards,
} from '../route-guards';

function collectIndexRoutes(dir: string, base = ''): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const out: string[] = [];

  for (const entry of entries) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectIndexRoutes(fullPath, rel));
    } else if (/^index\.(ts|tsx)$/.test(entry.name)) {
      out.push(rel);
    }
  }

  return out.sort();
}

describe('Initial Launch & Root Route Exclusivity', () => {
  const repoRoot = path.resolve(process.cwd());

  it('keeps (app)/(tabs)/index.tsx as the sole / route protected behind Stack.Protected', () => {
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/index.tsx')), false);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/explore.tsx')), false);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/%28app%29')), false);

    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/app/(app)/(tabs)/index.tsx')),
      true
    );
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/loading.tsx')), true);
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/app/(auth)/sign-in.tsx')),
      true
    );

    const indexFiles = collectIndexRoutes(path.join(repoRoot, 'src/app'));
    const rootResolvingIndexes = indexFiles.filter((rel) => {
      const strippedSegments = rel
        .split('/')
        .slice(0, -1)
        .filter((seg) => !(seg.startsWith('(') && seg.endsWith(')')));
      return strippedSegments.length === 0;
    });

    assert.deepEqual(rootResolvingIndexes, ['(app)/(tabs)/index.tsx']);

    const rootLayout = fs.readFileSync(
      path.join(repoRoot, 'src/app/_layout.tsx'),
      'utf8'
    );
    assert.doesNotMatch(rootLayout, /<Stack\.Screen[^>]*name=["']index["']/);
    assert.match(
      rootLayout,
      /<Stack\.Protected[\s\S]*guard=\{guards\.canAccessLoading\}[\s\S]*<Stack\.Screen name="loading"\s*\/>/
    );
    assert.match(
      rootLayout,
      /<Stack\.Protected[\s\S]*guard=\{guards\.canAccessApp\}[\s\S]*<Stack\.Screen name="\(app\)"\s*\/>/
    );

    const routerTypesPath = path.join(repoRoot, '.expo/types/router.d.ts');
    if (fs.existsSync(routerTypesPath)) {
      const routerTypes = fs.readFileSync(routerTypesPath, 'utf8');
      assert.match(routerTypes, /\$\{'\/\(app\)'\}\$\{'\/\(tabs\)'\}`\s*\|\s*`\//);
      assert.doesNotMatch(routerTypes, /\/explore/);
    }
  });

  it('evaluates cold launch across all 8 auth, role, onboarding, invite, transfer, and no-access states without redirect loops', () => {
    // 1. Session resolving -> / redirects to /loading; /loading allowed
    const resolving: RoutingSnapshotInput = {
      isAuthLoading: true,
      isAuthenticated: false,
      accessStatus: 'loading',
      activeRole: null,
      onboardingStatus: 'loading',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };
    assert.deepEqual(evaluateRouteNavigation('/', resolving), {
      allowed: false,
      redirectTo: '/loading',
    });
    assert.deepEqual(evaluateRouteNavigation('/loading', resolving), {
      allowed: true,
      redirectTo: null,
    });

    // 2. Unauthenticated -> / and /loading redirect to /sign-in; /sign-in allowed
    const unauthenticated: RoutingSnapshotInput = {
      isAuthLoading: false,
      isAuthenticated: false,
      accessStatus: 'unauthenticated',
      activeRole: null,
      onboardingStatus: 'unauthenticated',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
    };
    assert.deepEqual(evaluateRouteNavigation('/', unauthenticated), {
      allowed: false,
      redirectTo: '/sign-in',
    });
    assert.deepEqual(evaluateRouteNavigation('/loading', unauthenticated), {
      allowed: false,
      redirectTo: '/sign-in',
    });
    assert.deepEqual(evaluateRouteNavigation('/sign-in', unauthenticated), {
      allowed: true,
      redirectTo: null,
    });

    // 3. Authenticated owner -> / allowed; /loading & /sign-in redirect to /; owner routes allowed
    const owner: RoutingSnapshotInput = {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'owner',
      activeRole: 'owner',
      onboardingStatus: 'completed',
      hasPendingToken: false,
      inactiveMembershipCount: 0,
      archivedPropertyCount: 0,
      incomingTransferStatus: 'ready',
      hasPendingIncomingTransfer: false,
    };
    assert.deepEqual(evaluateRouteNavigation('/', owner), {
      allowed: true,
      redirectTo: null,
    });
    assert.deepEqual(evaluateRouteNavigation('/loading', owner), {
      allowed: false,
      redirectTo: '/',
    });
    assert.deepEqual(evaluateRouteNavigation('/sign-in', owner), {
      allowed: false,
      redirectTo: '/',
    });
    assert.deepEqual(evaluateRouteNavigation('/staff', owner), {
      allowed: true,
      redirectTo: null,
    });
    assert.deepEqual(
      evaluateRouteNavigation('/settings/ownership-transfer', owner),
      { allowed: true, redirectTo: null }
    );
    assert.equal(resolveRouteAccessGuards(owner).defaultAuthenticatedDestination, '/');

    // 4. Authenticated warden -> / allowed; /loading & /sign-in redirect to /; owner routes redirect to /
    const warden: RoutingSnapshotInput = {
      ...owner,
      accessStatus: 'warden',
      activeRole: 'warden',
    };
    assert.deepEqual(evaluateRouteNavigation('/', warden), {
      allowed: true,
      redirectTo: null,
    });
    assert.deepEqual(evaluateRouteNavigation('/loading', warden), {
      allowed: false,
      redirectTo: '/',
    });
    assert.deepEqual(evaluateRouteNavigation('/sign-in', warden), {
      allowed: false,
      redirectTo: '/',
    });
    assert.deepEqual(evaluateRouteNavigation('/staff', warden), {
      allowed: false,
      redirectTo: '/',
    });
    assert.deepEqual(evaluateRouteNavigation('/reports/audit', warden), {
      allowed: false,
      redirectTo: '/',
    });
    assert.deepEqual(
      evaluateRouteNavigation('/settings/ownership-transfer', warden),
      { allowed: false, redirectTo: '/' }
    );
    assert.equal(resolveRouteAccessGuards(warden).defaultAuthenticatedDestination, '/');

    // 5. Incomplete owner onboarding -> / and /loading redirect to /onboarding; /onboarding allowed
    const incompleteOnboarding: RoutingSnapshotInput = {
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
    };
    assert.deepEqual(evaluateRouteNavigation('/', incompleteOnboarding), {
      allowed: false,
      redirectTo: '/onboarding',
    });
    assert.deepEqual(evaluateRouteNavigation('/loading', incompleteOnboarding), {
      allowed: false,
      redirectTo: '/onboarding',
    });
    assert.deepEqual(
      evaluateRouteNavigation('/onboarding', incompleteOnboarding),
      { allowed: true, redirectTo: null }
    );

    // 6. Pending warden invitation -> /invite open across states & prioritized post-loading / post-sign-in
    const inviteWhileUnauth = resolveRouteAccessGuards({
      ...unauthenticated,
      hasPendingToken: true,
    });
    assert.equal(inviteWhileUnauth.canAccessInvite, true);
    assert.equal(inviteWhileUnauth.loadingRedirectTo, '/invite');
    assert.deepEqual(
      evaluateRouteNavigation('/invite', {
        ...unauthenticated,
        hasPendingToken: true,
      }),
      { allowed: true, redirectTo: null }
    );
    assert.deepEqual(
      evaluateRouteNavigation('/invite/[token]', {
        ...unauthenticated,
        hasPendingToken: true,
      }),
      { allowed: true, redirectTo: null }
    );

    const inviteWhileUnassigned = resolveRouteAccessGuards({
      ...incompleteOnboarding,
      hasPendingToken: true,
    });
    assert.equal(inviteWhileUnassigned.canAccessInvite, true);
    assert.equal(inviteWhileUnassigned.loadingRedirectTo, '/invite');
    assert.equal(inviteWhileUnassigned.signInRedirectTo, '/invite');
    assert.equal(inviteWhileUnassigned.defaultAuthenticatedDestination, '/invite');

    const inviteWhileWarden = resolveRouteAccessGuards({
      ...warden,
      hasPendingToken: true,
    });
    assert.equal(inviteWhileWarden.canAccessInvite, true);
    assert.equal(inviteWhileWarden.loadingRedirectTo, '/invite');
    assert.equal(inviteWhileWarden.signInRedirectTo, '/invite');
    assert.equal(inviteWhileWarden.defaultAuthenticatedDestination, '/');

    // 7. Pending incoming ownership transfer -> prioritized ahead of onboarding
    const pendingTransfer: RoutingSnapshotInput = {
      ...incompleteOnboarding,
      hasPendingIncomingTransfer: true,
    };
    assert.deepEqual(evaluateRouteNavigation('/', pendingTransfer), {
      allowed: false,
      redirectTo: '/ownership-transfer',
    });
    assert.deepEqual(evaluateRouteNavigation('/loading', pendingTransfer), {
      allowed: false,
      redirectTo: '/ownership-transfer',
    });
    assert.deepEqual(
      evaluateRouteNavigation('/ownership-transfer', pendingTransfer),
      { allowed: true, redirectTo: null }
    );

    // 8. User without access (revoked / completed without active role / access error) -> /no-access
    const revokedAccess: RoutingSnapshotInput = {
      isAuthLoading: false,
      isAuthenticated: true,
      accessStatus: 'no_access',
      activeRole: null,
      onboardingStatus: 'completed',
      hasOnboardingCompletion: false,
      hasPendingToken: false,
      inactiveMembershipCount: 1,
      archivedPropertyCount: 0,
      incomingTransferStatus: 'ready',
      hasPendingIncomingTransfer: false,
    };
    assert.deepEqual(evaluateRouteNavigation('/', revokedAccess), {
      allowed: false,
      redirectTo: '/no-access',
    });
    assert.deepEqual(evaluateRouteNavigation('/loading', revokedAccess), {
      allowed: false,
      redirectTo: '/no-access',
    });
    assert.deepEqual(evaluateRouteNavigation('/onboarding', revokedAccess), {
      allowed: false,
      redirectTo: '/no-access',
    });
    assert.deepEqual(evaluateRouteNavigation('/no-access', revokedAccess), {
      allowed: true,
      redirectTo: null,
    });

    const accessErrorState: RoutingSnapshotInput = {
      ...revokedAccess,
      accessStatus: 'error',
      inactiveMembershipCount: 0,
    };
    assert.deepEqual(evaluateRouteNavigation('/', accessErrorState), {
      allowed: false,
      redirectTo: '/no-access',
    });
    assert.deepEqual(evaluateRouteNavigation('/no-access', accessErrorState), {
      allowed: true,
      redirectTo: null,
    });
  });
});
