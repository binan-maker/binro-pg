import { useMemo } from 'react';

import { useAuth } from '@/features/auth';
import { useWardenInvite } from '@/features/invitations/invite-flow-context-core';
import { useOnboarding } from '@/features/onboarding';
import { useOwnership } from '@/features/ownership/ownership-context-core';

import { useAccess } from './access-context-core';
import { type RouteAccessGuards, resolveRouteAccessGuards } from './route-guards';

export function useRouteGuards(): RouteAccessGuards {
  const {
    isLoading: isAuthLoading,
    isAuthenticated,
    isPostOtpResolving,
    user,
  } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    inactiveMembershipCount,
    archivedPropertyCount,
  } = useAccess();
  const {
    status: onboardingStatus,
    data: onboardingData,
    completionResult,
  } = useOnboarding();
  const { hasPendingToken } = useWardenInvite();
  const {
    status: incomingTransferStatus,
    hasPendingTransfer: hasPendingIncomingTransfer,
  } = useOwnership();

  const activeRole = activeProperty?.role ?? null;
  const hasOnboardingCompletion = Boolean(
    completionResult && (!user?.id || completionResult.userId === user.id)
  );
  const hasOwnerRegistration = Boolean(onboardingData?.hasOwnerRegistration);
  const hasPendingOwnerClaim = (onboardingData?.pendingOwnerClaimCount ?? 0) > 0;
  const isAccountBlocked = Boolean(onboardingData?.isBlocked);

  return useMemo(
    () =>
      resolveRouteAccessGuards({
        isAuthLoading,
        isAuthenticated,
        accessStatus,
        activeRole,
        onboardingStatus,
        hasOnboardingCompletion,
        hasOwnerRegistration,
        hasPendingOwnerClaim,
        isAccountBlocked,
        isPostOtpResolving,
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
      hasOwnerRegistration,
      hasPendingOwnerClaim,
      isAccountBlocked,
      isPostOtpResolving,
      hasPendingToken,
      inactiveMembershipCount,
      archivedPropertyCount,
      incomingTransferStatus,
      hasPendingIncomingTransfer,
    ]
  );
}
