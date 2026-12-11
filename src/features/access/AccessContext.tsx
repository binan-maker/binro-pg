import { type ReactNode, useCallback, useEffect, useMemo } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/features/auth';
import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
  type TypedSupabaseClient,
} from '@/lib/supabase';

import {
  AccessContext,
  AccessProviderBase,
  useAccess,
  usePermissions,
} from './access-context-core';
import {
  PROPERTY_ACCESS_COLUMNS,
  PROPERTY_MEMBER_ACCESS_COLUMNS,
} from './repository';
import type {
  AccessClientResolverResult,
  AccessQueryClientLike,
  AccessQueryResponse,
  PropertiesQueryChain,
  PropertyAccessRow,
  PropertyMemberAccessRow,
  PropertyMembersQueryChain,
} from './types';

export { AccessContext, useAccess, usePermissions };

function createPropertiesQueryChain(
  supabase: TypedSupabaseClient
): PropertiesQueryChain {
  let selectedColumns: string = PROPERTY_ACCESS_COLUMNS;
  let filter:
    | { kind: 'eq'; column: 'owner_user_id' | 'id'; value: string }
    | { kind: 'in'; column: 'id' | 'owner_user_id'; values: readonly string[] }
    | null = null;
  const orders: { column: 'created_at' | 'id'; ascending: boolean }[] = [];

  const execute = async (): Promise<AccessQueryResponse<PropertyAccessRow>> => {
    if (selectedColumns !== PROPERTY_ACCESS_COLUMNS) {
      throw new Error(`Unsupported properties select columns: ${selectedColumns}`);
    }

    let query = supabase.from('properties').select(PROPERTY_ACCESS_COLUMNS);
    if (filter?.kind === 'eq') {
      query = query.eq(filter.column, filter.value);
    } else if (filter?.kind === 'in') {
      query = query.in(filter.column, filter.values);
    }
    for (const orderSpec of orders) {
      query = query.order(orderSpec.column, { ascending: orderSpec.ascending });
    }
    return query;
  };

  const chain: PropertiesQueryChain & PromiseLike<AccessQueryResponse<PropertyAccessRow>> = {
    select(columns: string) {
      selectedColumns = columns;
      return chain;
    },
    eq(column: 'owner_user_id' | 'id', value: string) {
      filter = { kind: 'eq', column, value };
      return chain;
    },
    in(column: 'id' | 'owner_user_id', values: readonly string[]) {
      filter = { kind: 'in', column, values };
      return chain;
    },
    order(column: 'created_at' | 'id', options?: { ascending?: boolean }) {
      orders.push({ column, ascending: options?.ascending ?? true });
      return chain;
    },
    then(onfulfilled, onrejected) {
      return execute().then(onfulfilled, onrejected);
    },
  };

  return chain;
}

function createPropertyMembersQueryChain(
  supabase: TypedSupabaseClient
): PropertyMembersQueryChain {
  let selectedColumns: string = PROPERTY_MEMBER_ACCESS_COLUMNS;
  let filter:
    | { kind: 'eq'; column: 'user_id' | 'property_id' | 'id'; value: string }
    | null = null;
  const orders: { column: 'created_at' | 'id'; ascending: boolean }[] = [];

  const execute = async (): Promise<
    AccessQueryResponse<PropertyMemberAccessRow>
  > => {
    if (selectedColumns !== PROPERTY_MEMBER_ACCESS_COLUMNS) {
      throw new Error(
        `Unsupported property_members select columns: ${selectedColumns}`
      );
    }

    let query = supabase
      .from('property_members')
      .select(PROPERTY_MEMBER_ACCESS_COLUMNS);
    if (filter?.kind === 'eq') {
      query = query.eq(filter.column, filter.value);
    }
    for (const orderSpec of orders) {
      query = query.order(orderSpec.column, { ascending: orderSpec.ascending });
    }
    return query;
  };

  const chain: PropertyMembersQueryChain &
    PromiseLike<AccessQueryResponse<PropertyMemberAccessRow>> = {
    select(columns: string) {
      selectedColumns = columns;
      return chain;
    },
    eq(column: 'user_id' | 'property_id' | 'id', value: string) {
      filter = { kind: 'eq', column, value };
      return chain;
    },
    order(column: 'created_at' | 'id', options?: { ascending?: boolean }) {
      orders.push({ column, ascending: options?.ascending ?? true });
      return chain;
    },
    then(onfulfilled, onrejected) {
      return execute().then(onfulfilled, onrejected);
    },
  };

  return chain;
}

export function resolveSingletonAccessClient(): AccessClientResolverResult {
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

  const supabase = initResult.client;

  function from(table: 'properties'): PropertiesQueryChain;
  function from(table: 'property_members'): PropertyMembersQueryChain;
  function from(
    table: 'properties' | 'property_members'
  ): PropertiesQueryChain | PropertyMembersQueryChain {
    if (table === 'properties') {
      return createPropertiesQueryChain(supabase);
    }
    return createPropertyMembersQueryChain(supabase);
  }

  const queryClient: AccessQueryClientLike = {
    from,
  };

  return {
    ok: true,
    client: queryClient,
  };
}

export interface AccessProviderProps {
  children: ReactNode;
  resolveClient?: () => AccessClientResolverResult;
}

function AccessForegroundRecovery() {
  const { isLoading, isAuthenticated } = useAuth();
  const { status, errorCategory, isRefreshing, refreshAccess } = useAccess();

  useEffect(() => {
    if (
      isLoading ||
      !isAuthenticated ||
      status !== 'error' ||
      errorCategory === 'config'
    ) {
      return undefined;
    }

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active' && !isRefreshing) {
        void refreshAccess({ forceFresh: true });
      }
    });

    return () => {
      subscription.remove();
    };
  }, [isLoading, isAuthenticated, status, errorCategory, isRefreshing, refreshAccess]);

  return null;
}

/**
 * Application-wide AccessProvider wired to the Stage 07D AuthProvider
 * and the Stage 07C singleton Supabase client.
 */
export function AccessProvider({
  children,
  resolveClient,
}: AccessProviderProps) {
  const { isLoading, isAuthenticated, user, session } = useAuth();

  const authState = useMemo(
    () => ({
      isLoading,
      isAuthenticated,
      userId: user?.id ?? null,
      accessToken: session?.access_token ?? null,
    }),
    [isLoading, isAuthenticated, user?.id, session?.access_token]
  );

  const clientResolver = useCallback(
    () => (resolveClient ? resolveClient() : resolveSingletonAccessClient()),
    [resolveClient]
  );

  return (
    <AccessProviderBase auth={authState} resolveClient={clientResolver}>
      <AccessForegroundRecovery />
      {children}
    </AccessProviderBase>
  );
}
