import { type ReactNode, useMemo } from 'react';

import {
  getSharedPropertyInvalidationBus,
  useAccess,
} from '@/features/access';
import { useAuth } from '@/features/auth';
import { getTodayIndianIsoDate } from '@/features/stays/dates';

import { AgreementProviderBase } from './agreement-context-core';
import { resolveSingletonAgreementClient } from './supabase-client-adapter';

export interface AgreementProviderProps {
  children?: ReactNode;
}

export function AgreementProvider({ children }: AgreementProviderProps) {
  const { user } = useAuth();
  const { activeProperty, status } = useAccess();
  const invalidationBus = useMemo(
    () => getSharedPropertyInvalidationBus(),
    []
  );

  const activeRole =
    activeProperty?.role === 'owner' || activeProperty?.role === 'warden'
      ? activeProperty.role
      : null;

  return (
    <AgreementProviderBase
      access={{
        userId: user?.id ?? null,
        activePropertyId: activeProperty?.id ?? null,
        activeRole,
        propertyStatus: activeProperty?.status ?? null,
        isAccessResolving: status === 'loading',
      }}
      resolveClient={resolveSingletonAgreementClient}
      invalidationBus={invalidationBus}
      getTodayIst={getTodayIndianIsoDate}>
      {children}
    </AgreementProviderBase>
  );
}
