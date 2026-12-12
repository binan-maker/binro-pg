import type { TypedSupabaseClient } from '@/lib/supabase';

import {
  AccessQueryError,
  AccessResolutionError,
  summarizeAccessErrorForDiagnostics,
} from './errors';
import {
  PROPERTY_ACCESS_COLUMNS,
  PROPERTY_MEMBER_ACCESS_COLUMNS,
} from './repository';
import type {
  AccessQueryClientLike,
  AccessQueryResponse,
  PropertiesQueryChain,
  PropertyAccessRow,
  PropertyMemberAccessRow,
  PropertyMembersQueryChain,
} from './types';

function isDevDiagnosticsEnabled(): boolean {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
}

export interface AccessSessionReaderLike {
  auth: {
    getSession(): Promise<{
      data: { session: { access_token?: string | null } | null };
      error: unknown;
    }>;
  };
}

export async function ensureAuthenticatedAccessSession(
  supabase: AccessSessionReaderLike
): Promise<void> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    if (isDevDiagnosticsEnabled()) {
      console.warn(
        '[BinRo Access] Session check failed before property access query',
        summarizeAccessErrorForDiagnostics(error)
      );
    }
    throw error;
  }

  if (!data.session?.access_token) {
    if (isDevDiagnosticsEnabled()) {
      console.warn(
        '[BinRo Access] No active access token available before property access query'
      );
    }
    throw new AccessResolutionError(
      'auth',
      'Your session could not be verified. Please sign out and sign in again with OTP.'
    );
  }
}

export function finalizePostgrestResponse<Row>(
  table: 'properties' | 'property_members',
  res: {
    data: Row[] | null;
    error: AccessQueryResponse<Row>['error'];
    status?: number;
    statusText?: string;
  }
): AccessQueryResponse<Row> {
  if (
    !res.error &&
    res.data === null &&
    (res.status === 204 ||
      (typeof res.status === 'number' && res.status >= 400))
  ) {
    const normalizedStatus = res.status === 204 ? 404 : res.status;
    const synthesizedError = new AccessQueryError({
      message: 'Supabase REST endpoint returned an unexpected empty response.',
      status: normalizedStatus,
      statusText: res.statusText,
    });
    if (isDevDiagnosticsEnabled()) {
      console.warn('[BinRo Access] Unexpected PostgREST response', {
        table,
        ...summarizeAccessErrorForDiagnostics(synthesizedError),
      });
    }
    return {
      data: null,
      error: {
        message: synthesizedError.message,
        status: normalizedStatus,
        statusText: res.statusText,
      },
      status: normalizedStatus,
      statusText: res.statusText,
    };
  }

  if (res.error && isDevDiagnosticsEnabled()) {
    const diagError = new AccessQueryError({
      message: res.error.message ?? '',
      code: res.error.code,
      details: res.error.details,
      hint: res.error.hint,
      status: res.status,
      statusText: res.statusText,
    });
    console.warn('[BinRo Access] Property query returned error', {
      table,
      ...summarizeAccessErrorForDiagnostics(diagError),
    });
  }

  return {
    data: res.data,
    error: res.error,
    status: res.status,
    statusText: res.statusText,
  };
}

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

    await ensureAuthenticatedAccessSession(supabase);

    let query = supabase.from('properties').select(PROPERTY_ACCESS_COLUMNS);
    if (filter?.kind === 'eq') {
      query = query.eq(filter.column, filter.value);
    } else if (filter?.kind === 'in') {
      query = query.in(filter.column, filter.values);
    }
    for (const orderSpec of orders) {
      query = query.order(orderSpec.column, { ascending: orderSpec.ascending });
    }
    const res = await query;
    return finalizePostgrestResponse('properties', res);
  };

  const chain: PropertiesQueryChain &
    PromiseLike<AccessQueryResponse<PropertyAccessRow>> = {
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

    await ensureAuthenticatedAccessSession(supabase);

    let query = supabase
      .from('property_members')
      .select(PROPERTY_MEMBER_ACCESS_COLUMNS);
    if (filter?.kind === 'eq') {
      query = query.eq(filter.column, filter.value);
    }
    for (const orderSpec of orders) {
      query = query.order(orderSpec.column, { ascending: orderSpec.ascending });
    }
    const res = await query;
    return finalizePostgrestResponse('property_members', res);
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

export function createSupabaseAccessQueryClient(
  supabase: TypedSupabaseClient
): AccessQueryClientLike {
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

  return {
    from,
  };
}
