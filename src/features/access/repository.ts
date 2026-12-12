import { SupabaseConfigurationError } from '@/lib/supabase/types';

import { AccessQueryError, AccessResolutionError } from './errors';
import type {
  AccessFetchResult,
  AccessQueryClientLike,
  AccessQueryResponse,
  AuthorizedProperty,
  PropertyAccessRow,
  PropertyMemberAccessRow,
} from './types';

export const PROPERTY_ACCESS_COLUMNS =
  'id, owner_user_id, name, city, state, status, currency_code, created_at' as const;
export const PROPERTY_MEMBER_ACCESS_COLUMNS =
  'id, property_id, user_id, role, status, created_at' as const;

function normalizeAccessQueryError(
  error: NonNullable<AccessQueryResponse<PropertyAccessRow>['error']>,
  responseStatus?: number,
  responseStatusText?: string
): unknown {
  if (
    error instanceof AccessResolutionError ||
    error instanceof SupabaseConfigurationError ||
    error instanceof AccessQueryError
  ) {
    return error;
  }

  const embeddedStatus = Reflect.get(error, 'status');
  const status =
    typeof responseStatus === 'number'
      ? responseStatus
      : typeof embeddedStatus === 'number'
        ? embeddedStatus
        : undefined;

  if (error instanceof Error && status === embeddedStatus) {
    return error;
  }

  const embeddedStatusText = Reflect.get(error, 'statusText');
  const statusText =
    typeof responseStatusText === 'string' && responseStatusText.length > 0
      ? responseStatusText
      : typeof embeddedStatusText === 'string' && embeddedStatusText.length > 0
        ? embeddedStatusText
        : undefined;

  return new AccessQueryError({
    message:
      typeof error.message === 'string' && error.message.length > 0
        ? error.message
        : statusText || 'Property access query failed.',
    code: typeof error.code === 'string' ? error.code : undefined,
    details:
      typeof error.details === 'string' || error.details === null
        ? error.details
        : undefined,
    hint:
      typeof error.hint === 'string' || error.hint === null
        ? error.hint
        : undefined,
    status,
    statusText,
  });
}

function compareStringsAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function sortAuthorizedPropertiesDeterministically(
  items: AuthorizedProperty[]
): AuthorizedProperty[] {
  return [...items].sort((a, b) => {
    if (a.role !== b.role) {
      return a.role === 'owner' ? -1 : 1;
    }
    const createdCmp = compareStringsAsc(a.createdAt, b.createdAt);
    if (createdCmp !== 0) {
      return createdCmp;
    }
    return compareStringsAsc(a.id, b.id);
  });
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readRowField(row: object, key: string): unknown {
  return Reflect.get(row, key);
}

function parsePropertyRow(row: unknown): PropertyAccessRow | null {
  if (!row || typeof row !== 'object') {
    return null;
  }
  const id = readRowField(row, 'id');
  const ownerUserId = readRowField(row, 'owner_user_id');
  const name = readRowField(row, 'name');
  const city = readRowField(row, 'city');
  const state = readRowField(row, 'state');
  const status = readRowField(row, 'status');
  const currencyCode = readRowField(row, 'currency_code');
  const createdAt = readRowField(row, 'created_at');

  const parsedOwnerUserId =
    ownerUserId === null
      ? null
      : isNonEmptyString(ownerUserId)
        ? ownerUserId
        : undefined;

  if (
    !isNonEmptyString(id) ||
    parsedOwnerUserId === undefined ||
    !isNonEmptyString(name) ||
    !isNonEmptyString(status) ||
    !isNonEmptyString(createdAt)
  ) {
    return null;
  }

  return {
    id,
    owner_user_id: parsedOwnerUserId,
    name,
    city: typeof city === 'string' ? city : '',
    state: typeof state === 'string' ? state : '',
    status,
    currency_code:
      typeof currencyCode === 'string' && currencyCode.trim().length > 0
        ? currencyCode
        : 'INR',
    created_at: createdAt,
  };
}

function parsePropertyMemberRow(row: unknown): PropertyMemberAccessRow | null {
  if (!row || typeof row !== 'object') {
    return null;
  }
  const id = readRowField(row, 'id');
  const propertyId = readRowField(row, 'property_id');
  const userId = readRowField(row, 'user_id');
  const role = readRowField(row, 'role');
  const status = readRowField(row, 'status');
  const createdAt = readRowField(row, 'created_at');

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(propertyId) ||
    !isNonEmptyString(userId) ||
    !isNonEmptyString(role) ||
    !isNonEmptyString(status) ||
    !isNonEmptyString(createdAt)
  ) {
    return null;
  }

  return {
    id,
    property_id: propertyId,
    user_id: userId,
    role,
    status,
    created_at: createdAt,
  };
}

/**
 * Fetches database-verified active property ownerships (`public.properties`) and
 * active warden memberships (`public.property_members`) for the authenticated user.
 *
 * Security invariants:
 * - Filters strictly by authenticated `userId` obtained from AuthContext.
 * - Queries only required non-secret fields from RLS-protected tables.
 * - Grants access ONLY to `status === 'active'` properties and `role === 'warden' && status === 'active'` memberships.
 * - Rejects owner self-membership conflicts and never accesses `app_private`.
 */
export async function fetchAuthorizedProperties(
  client: AccessQueryClientLike,
  userId: string
): Promise<AccessFetchResult> {
  if (!isNonEmptyString(userId)) {
    throw new AccessResolutionError(
      'auth',
      'Authenticated user session is required to check property access.'
    );
  }

  const [ownedRes, membershipsRes] = await Promise.all([
    client
      .from('properties')
      .select(PROPERTY_ACCESS_COLUMNS)
      .eq('owner_user_id', userId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true }),
    client
      .from('property_members')
      .select(PROPERTY_MEMBER_ACCESS_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true }),
  ]);

  if (ownedRes.error) {
    throw normalizeAccessQueryError(
      ownedRes.error,
      ownedRes.status,
      ownedRes.statusText
    );
  }

  if (membershipsRes.error) {
    throw normalizeAccessQueryError(
      membershipsRes.error,
      membershipsRes.status,
      membershipsRes.statusText
    );
  }

  const ownedRows = Array.isArray(ownedRes.data)
    ? ownedRes.data.map(parsePropertyRow).filter((r): r is PropertyAccessRow => r !== null)
    : [];

  const memberRows = Array.isArray(membershipsRes.data)
    ? membershipsRes.data
        .map(parsePropertyMemberRow)
        .filter((r): r is PropertyMemberAccessRow => r !== null)
    : [];

  let archivedPropertyCount = 0;
  let inactiveMembershipCount = 0;

  const authorizedById = new Map<string, AuthorizedProperty>();
  const ownedPropertyIds = new Set<string>();

  for (const prop of ownedRows) {
    if (prop.owner_user_id !== userId) {
      continue;
    }

    ownedPropertyIds.add(prop.id);

    if (prop.status !== 'active') {
      archivedPropertyCount += 1;
      continue;
    }

    authorizedById.set(prop.id, {
      id: prop.id,
      name: prop.name,
      role: 'owner',
      status: 'active',
      ownerUserId: prop.owner_user_id,
      city: prop.city ?? '',
      state: prop.state ?? '',
      currencyCode: prop.currency_code,
      membershipId: null,
      membershipStatus: null,
      createdAt: prop.created_at,
    });
  }

  const activeWardenMemberships: PropertyMemberAccessRow[] = [];
  const candidateWardenPropertyIds: string[] = [];

  for (const membership of memberRows) {
    if (membership.user_id !== userId) {
      continue;
    }

    if (membership.role !== 'warden') {
      continue;
    }

    if (membership.status !== 'active') {
      inactiveMembershipCount += 1;
      continue;
    }

    // Owner always takes precedence on the same property; skip redundant membership lookup.
    if (ownedPropertyIds.has(membership.property_id)) {
      continue;
    }

    activeWardenMemberships.push(membership);
    if (!candidateWardenPropertyIds.includes(membership.property_id)) {
      candidateWardenPropertyIds.push(membership.property_id);
    }
  }

  if (candidateWardenPropertyIds.length > 0) {
    const wardenPropsRes = await client
      .from('properties')
      .select(PROPERTY_ACCESS_COLUMNS)
      .in('id', candidateWardenPropertyIds)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });

    if (wardenPropsRes.error) {
      throw normalizeAccessQueryError(
        wardenPropsRes.error,
        wardenPropsRes.status,
        wardenPropsRes.statusText
      );
    }

    const wardenPropRows = Array.isArray(wardenPropsRes.data)
      ? wardenPropsRes.data
          .map(parsePropertyRow)
          .filter((r): r is PropertyAccessRow => r !== null)
      : [];

    const propById = new Map<string, PropertyAccessRow>();
    for (const row of wardenPropRows) {
      propById.set(row.id, row);
    }

    for (const membership of activeWardenMemberships) {
      if (authorizedById.has(membership.property_id)) {
        continue;
      }

      const prop = propById.get(membership.property_id);
      if (!prop) {
        continue;
      }

      if (prop.owner_user_id === userId) {
        continue;
      }

      if (prop.status !== 'active') {
        archivedPropertyCount += 1;
        continue;
      }

      authorizedById.set(prop.id, {
        id: prop.id,
        name: prop.name,
        role: 'warden',
        status: 'active',
        ownerUserId: prop.owner_user_id,
        city: prop.city ?? '',
        state: prop.state ?? '',
        currencyCode: prop.currency_code,
        membershipId: membership.id,
        membershipStatus: 'active',
        createdAt: prop.created_at,
      });
    }
  }

  return {
    properties: sortAuthorizedPropertiesDeterministically(
      Array.from(authorizedById.values())
    ),
    inactiveMembershipCount,
    archivedPropertyCount,
  };
}
