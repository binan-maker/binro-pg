import { type ReactNode, useMemo } from 'react';

import {
  getSharedPropertyInvalidationBus,
  useAccess,
} from '@/features/access';
import { useAuth } from '@/features/auth';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import {
  getSharedAuthSessionStorage,
  initializeSupabaseClient,
  SupabaseConfigurationError,
} from '@/lib/supabase';

import { DepositProviderBase } from './deposit-context-core';
import { createDepositDbClientFromSupabase } from './supabase-client-adapter';
import type { DepositClientResolverResult } from './types';

export function resolveSingletonDepositClient(): DepositClientResolverResult {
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
    client: createDepositDbClientFromSupabase(initResult.client),
  };
}

export interface DepositProviderProps {
  children?: ReactNode;
}

export function DepositProvider({ children }: DepositProviderProps) {
  const { user } = useAuth();
  const { activeProperty, status } = useAccess();

  const pendingReceiptStorage = useMemo(
    () => getSharedAuthSessionStorage(),
    []
  );
  const invalidationBus = useMemo(
    () => getSharedPropertyInvalidationBus(),
    []
  );

  const activeRole =
    activeProperty?.role === 'owner' || activeProperty?.role === 'warden'
      ? activeProperty.role
      : null;

  return (
    <DepositProviderBase
      access={{
        userId: user?.id ?? null,
        activePropertyId: activeProperty?.id ?? null,
        activeRole,
        propertyStatus: activeProperty?.status ?? null,
        isAccessResolving: status === 'loading',
      }}
      resolveClient={resolveSingletonDepositClient}
      getTodayIst={getTodayIndianIsoDate}
      pendingReceiptStorage={pendingReceiptStorage}
      invalidationBus={invalidationBus}>
      {children}
    </DepositProviderBase>
  );
}
