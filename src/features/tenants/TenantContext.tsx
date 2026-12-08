import { type ReactNode, useCallback, useMemo } from 'react';

import {
  getSharedPropertyInvalidationBus,
  useAccess,
} from '@/features/access';

import { resolveSingletonTenantClient } from './supabase-client-adapter';
import {
  TenantContext,
  TenantProviderBase,
  useTenants,
} from './tenant-context-core';
import type { TenantClientResolverResult } from './types';

export { TenantContext, useTenants };

export interface TenantProviderProps {
  children: ReactNode;
  resolveClient?: () => TenantClientResolverResult;
  pageSize?: number;
}

export function TenantProvider({
  children,
  resolveClient,
  pageSize,
}: TenantProviderProps) {
  const { status, userId, activeProperty } = useAccess();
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
    () => (resolveClient ? resolveClient() : resolveSingletonTenantClient()),
    [resolveClient]
  );

  return (
    <TenantProviderBase
      access={accessSync}
      resolveClient={clientResolver}
      pageSize={pageSize}
      invalidationBus={invalidationBus}>
      {children}
    </TenantProviderBase>
  );
}
