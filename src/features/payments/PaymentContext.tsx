import { type ReactNode, useCallback, useMemo } from 'react';

import {
  getSharedPropertyInvalidationBus,
  useAccess,
} from '@/features/access';
import { useAgreements } from '@/features/agreements';
import { useAuth } from '@/features/auth';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import {
  getSharedAuthSessionStorage,
  initializeSupabaseClient,
  SupabaseConfigurationError,
} from '@/lib/supabase';

import { PaymentProviderBase } from './payment-context-core';
import { createPaymentDbClientFromSupabase } from './supabase-client-adapter';
import type { PaymentClientResolverResult } from './types';

export function resolveSingletonPaymentClient(): PaymentClientResolverResult {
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
    client: createPaymentDbClientFromSupabase(initResult.client),
  };
}

export interface PaymentProviderProps {
  children?: ReactNode;
}

export function PaymentProvider({ children }: PaymentProviderProps) {
  const { user } = useAuth();
  const { activeProperty, status } = useAccess();
  const {
    tenantAgreements,
    hub,
    agreementsChangeVersion,
    refreshTenantAgreements,
    refreshPropertyHub,
  } = useAgreements();

  const pendingPaymentStorage = useMemo(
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

  const handlePaymentsChanged = useCallback(async () => {
    const tasks: Promise<unknown>[] = [];
    if (tenantAgreements.tenantId) {
      tasks.push(refreshTenantAgreements());
    }
    if (hub.loadStatus !== 'idle') {
      tasks.push(refreshPropertyHub());
    }
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }, [
    tenantAgreements.tenantId,
    hub.loadStatus,
    refreshTenantAgreements,
    refreshPropertyHub,
  ]);

  return (
    <PaymentProviderBase
      access={{
        userId: user?.id ?? null,
        activePropertyId: activeProperty?.id ?? null,
        activeRole,
        propertyStatus: activeProperty?.status ?? null,
        isAccessResolving: status === 'loading',
      }}
      resolveClient={resolveSingletonPaymentClient}
      onPaymentsChanged={handlePaymentsChanged}
      invalidationBus={invalidationBus}
      getTodayIst={getTodayIndianIsoDate}
      pendingPaymentStorage={pendingPaymentStorage}
      externalRefreshVersion={agreementsChangeVersion}>
      {children}
    </PaymentProviderBase>
  );
}
