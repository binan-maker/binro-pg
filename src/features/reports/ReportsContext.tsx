import { type ReactNode, useMemo } from 'react';

import {
  getSharedPropertyInvalidationBus,
  useAccess,
} from '@/features/access';
import { useAuth } from '@/features/auth';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
} from '@/lib/supabase';

import { ReportsProviderBase } from './reports-context-core';
import { createReportsDbClientFromSupabase } from './supabase-client-adapter';
import type { ReportsClientResolverResult } from './types';

export function resolveSingletonReportsClient(): ReportsClientResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new SupabaseConfigurationError(
        initResult.message,
        initResult.issues
      ),
      message: initResult.message,
    };
  }

  return {
    ok: true,
    client: createReportsDbClientFromSupabase(initResult.client),
  };
}

export interface ReportsProviderProps {
  children?: ReactNode;
}

export function ReportsProvider({ children }: ReportsProviderProps) {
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
    <ReportsProviderBase
      access={{
        userId: user?.id ?? null,
        activePropertyId: activeProperty?.id ?? null,
        activePropertyName: activeProperty?.name ?? null,
        activeRole,
        propertyStatus: activeProperty?.status ?? null,
        isAccessResolving: status === 'loading',
      }}
      resolveClient={resolveSingletonReportsClient}
      getTodayIst={getTodayIndianIsoDate}
      invalidationBus={invalidationBus}>
      {children}
    </ReportsProviderBase>
  );
}
