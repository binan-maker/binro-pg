import { useMemo } from 'react';

import { useAuth } from '@/features/auth';
import { useWardenInvite } from '@/features/invitations/invite-flow-context-core';
import { useOnboarding } from '@/features/onboarding';
import { useOwnership } from '@/features/ownership/ownership-context-core';

import { useAccess } from './access-context-core';
import { type RouteAccessGuards, resolveRouteAccessGuards } from './route-guards';

export function useRouteGuards(): RouteAccessGuards {
  const { isLoading: isAuthLoading, isAuthenticated, user } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    inactiveMembershipCount,
    archivedPropertyCount,
  } = useAccess();
  const { status: onboardingStatus, completionResult } = useOnboarding();
  const { hasPendingToken } = useWardenInvite();
  const {
    status: incomingTransferStatus,
    hasPendingTransfer: hasPendingIncomingTransfer,
  } = useOwnership();

  const activeRole = activeProperty?.role ?? null;
  const hasOnboardingCompletion = Boolean(
    completionResult && (!user?.id || completionResult.userId === user.id)
  );

  return useMemo(
    () =>
      resolveRouteAccessGuards({
        isAuthLoading,
        isAuthenticated,
        accessStatus,
        activeRole,
        onboardingStatus,
        hasOnboardingCompletion,
        hasPendingToken,
        inactiveMembershipCount,
        archivedPropertyCount,
        incomingTransferStatus,
        hasPendingIncomingTransfer,
      }),
    [
      isAuthLoading,
      isAuthenticated,
      accessStatus,
      activeRole,
      onboardingStatus,
      hasOnboardingCompletion,
      hasPendingToken,
      inactiveMembershipCount,
      archivedPropertyCount,
      incomingTransferStatus,
      hasPendingIncomingTransfer,
    ]
  );
}
