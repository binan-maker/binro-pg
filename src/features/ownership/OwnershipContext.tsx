import { type ReactNode, useCallback, useMemo } from 'react';

import { useAccess } from '@/features/access/access-context-core';
import { getSharedPropertyInvalidationBus } from '@/features/access/property-invalidation';
import { useAuth } from '@/features/auth';
import { useOnboarding } from '@/features/onboarding';

import {
  resolveSingletonOwnershipBusinessAdapter,
  resolveSingletonOwnershipRpcClient,
} from './client';
import { OwnershipProviderBase } from './ownership-context-core';
import type { AcceptedOwnershipTransfer } from './types';

export { OwnershipContext, useOwnership } from './ownership-context-core';

export interface OwnershipProviderProps {
  children: ReactNode;
}

/**
 * Application-wide OwnershipProvider synced to AuthProvider, AccessProvider,
 * OnboardingProvider, and the PropertyInvalidationBus.
 */
export function OwnershipProvider({ children }: OwnershipProviderProps) {
  const { isLoading, isAuthenticated, user, session } = useAuth();
  const { refreshAccess } = useAccess();
  const { refreshStatus: refreshOnboardingStatus } = useOnboarding();

  const authState = useMemo(
    () => ({
      isLoading,
      isAuthenticated,
      userId: user?.id ?? null,
      accessToken: session?.access_token ?? null,
    }),
    [isLoading, isAuthenticated, user?.id, session?.access_token]
  );

  const handleAccepted = useCallback(
    async (result: AcceptedOwnershipTransfer) => {
      const bus = getSharedPropertyInvalidationBus();
      for (const propertyId of result.propertyIds) {
        bus.publish({
          propertyId,
          userId: result.ownerUserId,
          source: 'ownership',
          domains: [
            'property',
            'staff',
            'home',
            'structure',
            'tenants',
            'stays',
            'agreements',
            'payments',
            'deposits',
          ],
          reason: 'confirmed',
          mutationKey: `ownership-transfer:${result.transferId}`,
        });
      }

      await Promise.all([
        refreshAccess({
          forceFresh: true,
          preferredPropertyId: result.firstPropertyId,
        }),
        refreshOnboardingStatus(),
      ]);
    },
    [refreshAccess, refreshOnboardingStatus]
  );

  return (
    <OwnershipProviderBase
      auth={authState}
      resolveRpcClient={resolveSingletonOwnershipRpcClient}
      resolveBusinessAdapter={resolveSingletonOwnershipBusinessAdapter}
      onAccepted={handleAccepted}>
      {children}
    </OwnershipProviderBase>
  );
}
