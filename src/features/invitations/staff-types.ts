import type {
  Json,
  PropertyMemberStatus,
  PropertyWardenRosterRpcRow,
  RpcArgs,
} from '@/lib/supabase/types';

export const WARDEN_ROSTER_DEFAULT_LIMIT = 100;
export const WARDEN_ROSTER_MIN_LIMIT = 1;
export const WARDEN_ROSTER_MAX_LIMIT = 200;

export type WardenLifecycleAction = 'suspend' | 'reactivate' | 'revoke';

export type WardenLifecycleAuditAction = 'suspended' | 'reactivated' | 'revoked';

export type StaffRosterLoadStatus = 'idle' | 'loading' | 'loaded' | 'error';

export type StaffRosterErrorCategory =
  | 'auth'
  | 'permission'
  | 'validation'
  | 'inactive_property'
  | 'revoked_terminal'
  | 'invalid_transition'
  | 'network'
  | 'config'
  | 'unknown';

export interface ClassifiedStaffRosterError {
  category: StaffRosterErrorCategory;
  message: string;
  isAmbiguous: boolean;
}

export interface WardenRosterMember {
  membershipId: string;
  propertyId: string;
  userId: string;
  role: 'warden';
  status: PropertyMemberStatus;
  fullName: string | null;
  phoneE164: string | null;
  invitedBy: string | null;
  joinedAt: string;
  updatedAt: string;
  invitationAcceptedAt: string | null;
}

export interface WardenRosterCounts {
  total: number;
  active: number;
  suspended: number;
  invited: number;
  revoked: number;
}

export interface WardenLifecycleTransitionResult {
  membershipId: string;
  propertyId: string;
  userId: string;
  role: 'warden';
  previousStatus: PropertyMemberStatus;
  status: PropertyMemberStatus;
  action: WardenLifecycleAuditAction;
  changed: boolean;
  updatedAt: string;
  auditLogId: string | null;
}

export interface StaffRosterRpcErrorLike {
  message?: string;
  code?: string;
  status?: number;
  details?: string | null;
  hint?: string | null;
}

export interface StaffRosterRpcResultLike<TData = Json> {
  data: TData | null;
  error: StaffRosterRpcErrorLike | null;
}

export type ListPropertyWardenRosterResponse = PropertyWardenRosterRpcRow[];

export interface StaffRosterRpcClientLike {
  rpc(
    fn: 'list_property_warden_roster',
    args: RpcArgs<'list_property_warden_roster'>
  ): PromiseLike<StaffRosterRpcResultLike<ListPropertyWardenRosterResponse>>;
  rpc(
    fn: 'suspend_warden_membership',
    args: RpcArgs<'suspend_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  rpc(
    fn: 'reactivate_warden_membership',
    args: RpcArgs<'reactivate_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
  rpc(
    fn: 'revoke_warden_membership',
    args: RpcArgs<'revoke_warden_membership'>
  ): PromiseLike<StaffRosterRpcResultLike>;
}

export type StaffRosterClientResolverResult =
  | {
      ok: true;
      client: StaffRosterRpcClientLike;
    }
  | {
      ok: false;
      error?: unknown;
      message: string;
    };

export interface StaffActionFeedback {
  tone: 'success' | 'info' | 'warning' | 'error';
  message: string;
  isAmbiguous: boolean;
}

export interface OwnerStaffSnapshot {
  propertyId: string | null;
  userId: string | null;
  loadStatus: StaffRosterLoadStatus;
  members: WardenRosterMember[];
  counts: WardenRosterCounts;
  hasMore: boolean;
  loadError: string | null;
  loadErrorCategory: StaffRosterErrorCategory | null;
  mutatingMembershipId: string | null;
  mutatingAction: WardenLifecycleAction | null;
  feedback: StaffActionFeedback | null;
  lastLoadedAt: string | null;
}

export type StaffLifecycleActionOutcome =
  | {
      ok: true;
      result: WardenLifecycleTransitionResult;
      refreshFailed: boolean;
      message: string;
    }
  | {
      ok: false;
      error: string;
      category: StaffRosterErrorCategory;
      isAmbiguous: boolean;
    };

export type StaffRosterRefreshOutcome =
  | {
      ok: true;
      members: WardenRosterMember[];
    }
  | {
      ok: false;
      error: string;
      category: StaffRosterErrorCategory;
      stale?: boolean;
    };
