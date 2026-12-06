import type { ReactNode } from 'react';

import { useAccess } from '@/features/access';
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
      getTodayIst={getTodayIndianIsoDate}>
      {children}
    </AgreementProviderBase>
  );
}
