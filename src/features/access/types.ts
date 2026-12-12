import type { PostgrestError } from '@supabase/supabase-js';

export type PropertyRole = 'owner' | 'warden';

export type AccessStatus =
  | 'loading'
  | 'unauthenticated'
  | 'owner'
  | 'warden'
  | 'no_access'
  | 'error';

export type AccessErrorCategory = 'network' | 'config' | 'auth' | 'unknown';

export interface AuthorizedProperty {
  id: string;
  name: string;
  role: PropertyRole;
  status: 'active';
  ownerUserId: string | null;
  city: string;
  state: string;
  currencyCode: string;
  membershipId: string | null;
  membershipStatus: 'active' | null;
  createdAt: string;
}

export interface AccessPermissions {
  role: PropertyRole | null;
  hasPropertyAccess: boolean;
  canManageProperty: boolean;
  canManageStaff: boolean;
  canManageInvitations: boolean;
  canViewRooms: boolean;
  canManageRooms: boolean;
  canViewTenants: boolean;
  canManageTenants: boolean;
  canViewPayments: boolean;
  canManagePayments: boolean;
  canViewDeposits: boolean;
  canManageDeposits: boolean;
  canManageRentAgreements: boolean;
  canViewReports: boolean;
  canViewAuditReports: boolean;
}

export interface AccessSnapshot {
  status: AccessStatus;
  userId: string | null;
  properties: AuthorizedProperty[];
  activeProperty: AuthorizedProperty | null;
  activePropertyId: string | null;
  hasMultipleProperties: boolean;
  errorMessage: string | null;
  errorCategory: AccessErrorCategory | null;
  isRefreshing: boolean;
  lastResolvedAt: string | null;
  inactiveMembershipCount: number;
  archivedPropertyCount: number;
}

export interface AccessFetchResult {
  properties: AuthorizedProperty[];
  inactiveMembershipCount: number;
  archivedPropertyCount: number;
}

export interface PropertyAccessRow {
  id: string;
  owner_user_id: string | null;
  name: string;
  city: string | null;
  state: string | null;
  status: string;
  currency_code: string;
  created_at: string;
}

export interface PropertyMemberAccessRow {
  id: string;
  property_id: string;
  user_id: string;
  role: string;
  status: string;
  created_at: string;
}

export interface AccessQueryResponse<Row> {
  data: Row[] | null;
  error: Pick<PostgrestError, 'message' | 'code' | 'details' | 'hint'> | {
    message?: string;
    code?: string;
    details?: string | null;
    hint?: string | null;
    status?: number;
    statusText?: string;
  } | null;
  status?: number;
  statusText?: string;
}

export interface PropertiesQueryChain {
  select(columns: string): PropertiesQueryChain;
  eq(column: 'owner_user_id' | 'id', value: string): PropertiesQueryChain;
  in(column: 'id' | 'owner_user_id', values: readonly string[]): PropertiesQueryChain;
  order(
    column: 'created_at' | 'id',
    options?: { ascending?: boolean }
  ): PropertiesQueryChain & PromiseLike<AccessQueryResponse<PropertyAccessRow>>;
}

export interface PropertyMembersQueryChain {
  select(columns: string): PropertyMembersQueryChain;
  eq(column: 'user_id' | 'property_id' | 'id', value: string): PropertyMembersQueryChain;
  order(
    column: 'created_at' | 'id',
    options?: { ascending?: boolean }
  ): PropertyMembersQueryChain &
    PromiseLike<AccessQueryResponse<PropertyMemberAccessRow>>;
}

export interface AccessQueryClientLike {
  from(table: 'properties'): PropertiesQueryChain;
  from(table: 'property_members'): PropertyMembersQueryChain;
}

export type AccessClientResolverResult =
  | {
      ok: true;
      client: AccessQueryClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export interface RefreshAccessOptions {
  forceFresh?: boolean;
  preferredPropertyId?: string | null;
}

export type RefreshAccessResult =
  | {
      ok: true;
      status: Exclude<AccessStatus, 'loading' | 'unauthenticated' | 'error'>;
      activeProperty: AuthorizedProperty | null;
      properties: AuthorizedProperty[];
    }
  | {
      ok: false;
      error: string;
      category: AccessErrorCategory;
    };

export type SwitchPropertyResult =
  | {
      ok: true;
      activeProperty: AuthorizedProperty;
    }
  | {
      ok: false;
      error: string;
    };

export interface AccessContextValue extends AccessSnapshot {
  permissions: AccessPermissions;
  refreshAccess: (options?: RefreshAccessOptions) => Promise<RefreshAccessResult>;
  switchActiveProperty: (propertyId: string) => Promise<SwitchPropertyResult>;
}
