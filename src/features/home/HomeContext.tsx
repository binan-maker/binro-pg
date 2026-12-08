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

import { HomeProviderBase } from './home-context-core';
import { createHomeDbClientFromSupabase } from './supabase-client-adapter';
import type { HomeClientResolverResult } from './types';

export function resolveSingletonHomeClient(): HomeClientResolverResult {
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
    client: createHomeDbClientFromSupabase(initResult.client),
  };
}

export interface HomeProviderProps {
  children?: ReactNode;
}

export function HomeProvider({ children }: HomeProviderProps) {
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
    <HomeProviderBase
      access={{
        userId: user?.id ?? null,
        activePropertyId: activeProperty?.id ?? null,
        activeRole,
        propertyStatus: activeProperty?.status ?? null,
        isAccessResolving: status === 'loading',
      }}
      resolveClient={resolveSingletonHomeClient}
      getTodayIst={getTodayIndianIsoDate}
      invalidationBus={invalidationBus}>
      {children}
    </HomeProviderBase>
  );
}
