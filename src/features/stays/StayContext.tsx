import { type ReactNode, useCallback, useMemo } from 'react';

import {
  getSharedPropertyInvalidationBus,
  useAccess,
} from '@/features/access';
import { useStructure } from '@/features/structure';
import { useTenants } from '@/features/tenants';

import {
  StayContext,
  StayProviderBase,
  useStays,
} from './stay-context-core';
import type { StayChangedMeta } from './stay-controller';
import { resolveSingletonStayClient } from './supabase-client-adapter';
import type { StayClientResolverResult } from './types';

export { StayContext, useStays };

export interface StayProviderProps {
  children: ReactNode;
  resolveClient?: () => StayClientResolverResult;
}

export function StayProvider({ children, resolveClient }: StayProviderProps) {
  const { status, userId, activeProperty } = useAccess();
  const { refreshStructure } = useStructure();
  const { refreshDirectory, refreshTenantDetail } = useTenants();
  const invalidationBus = useMemo(
    () => getSharedPropertyInvalidationBus(),
    []
  );

  const accessSync = useMemo(
    () => ({
      userId,
      activePropertyId: activeProperty?.id ?? null,
      activeRole: activeProperty?.role ?? null,
      propertyStatus: activeProperty?.status ?? null,
      isAccessResolving: status === 'loading' || status === 'unauthenticated',
    }),
    [
      userId,
      activeProperty?.id,
      activeProperty?.role,
      activeProperty?.status,
      status,
    ]
  );

  const clientResolver = useCallback(
    () => (resolveClient ? resolveClient() : resolveSingletonStayClient()),
    [resolveClient]
  );

  const handleStaysChanged = useCallback(
    async (meta?: StayChangedMeta) => {
      if (meta && meta.reason !== 'conflict_recovery') {
        return;
      }
      await Promise.all([
        refreshStructure(),
        refreshDirectory(),
        refreshTenantDetail(),
      ]);
    },
    [refreshStructure, refreshDirectory, refreshTenantDetail]
  );

  return (
    <StayProviderBase
      access={accessSync}
      resolveClient={clientResolver}
      onStaysChanged={handleStaysChanged}
      invalidationBus={invalidationBus}>
      {children}
    </StayProviderBase>
  );
}
