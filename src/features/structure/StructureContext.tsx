import { type ReactNode, useCallback, useMemo } from 'react';

import {
  getSharedPropertyInvalidationBus,
  useAccess,
} from '@/features/access';

import {
  StructureContext,
  StructureProviderBase,
  useStructure,
} from './structure-context-core';
import { resolveSingletonStructureClient } from './supabase-client-adapter';
import type { StructureClientResolverResult } from './types';

export { StructureContext, useStructure };

export interface StructureProviderProps {
  children: ReactNode;
  resolveClient?: () => StructureClientResolverResult;
}

export function StructureProvider({
  children,
  resolveClient,
}: StructureProviderProps) {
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
    () => (resolveClient ? resolveClient() : resolveSingletonStructureClient()),
    [resolveClient]
  );

  return (
    <StructureProviderBase
      access={accessSync}
      resolveClient={clientResolver}
      invalidationBus={invalidationBus}>
      {children}
    </StructureProviderBase>
  );
}
