import type { PropertyMemberStatus } from '@/lib/supabase/types';

import {
  WARDEN_ROSTER_DEFAULT_LIMIT,
  WARDEN_ROSTER_MAX_LIMIT,
  WARDEN_ROSTER_MIN_LIMIT,
  type StaffRosterRpcClientLike,
  type WardenLifecycleAction,
  type WardenLifecycleAuditAction,
  type WardenLifecycleTransitionResult,
  type WardenRosterCounts,
  type WardenRosterMember,
} from './staff-types';

const VALID_MEMBER_STATUSES = new Set<PropertyMemberStatus>([
  'invited',
  'active',
  'suspended',
  'revoked',
]);

const VALID_AUDIT_ACTIONS = new Set<WardenLifecycleAuditAction>([
  'suspended',
  'reactivated',
  'revoked',
]);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readOptionalTrimmedString(row: object, key: string): string | null {
  const value = Reflect.get(row, key);
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseMemberStatus(value: unknown): PropertyMemberStatus | null {
  if (typeof value !== 'string') {
    return null;
  }
  for (const status of VALID_MEMBER_STATUSES) {
    if (value === status) {
      return status;
    }
  }
  return null;
}

function parseAuditAction(value: unknown): WardenLifecycleAuditAction | null {
  if (typeof value !== 'string') {
    return null;
  }
  for (const action of VALID_AUDIT_ACTIONS) {
    if (value === action) {
      return action;
    }
  }
  return null;
}

export function clampWardenRosterLimit(limit?: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return WARDEN_ROSTER_DEFAULT_LIMIT;
  }
  const floored = Math.floor(limit);
  if (floored < WARDEN_ROSTER_MIN_LIMIT) {
    return WARDEN_ROSTER_MIN_LIMIT;
  }
  if (floored > WARDEN_ROSTER_MAX_LIMIT) {
    return WARDEN_ROSTER_MAX_LIMIT;
  }
  return floored;
}

export function normalizeWardenRosterOffset(offset?: number): number {
  if (typeof offset !== 'number' || !Number.isFinite(offset)) {
    return 0;
  }
  return Math.max(0, Math.floor(offset));
}

export function computeWardenRosterCounts(
  members: readonly WardenRosterMember[]
): WardenRosterCounts {
  let active = 0;
  let suspended = 0;
  let invited = 0;
  let revoked = 0;

  for (const member of members) {
    if (member.status === 'active') active += 1;
    else if (member.status === 'suspended') suspended += 1;
    else if (member.status === 'invited') invited += 1;
    else if (member.status === 'revoked') revoked += 1;
  }

  return {
    total: members.length,
    active,
    suspended,
    invited,
    revoked,
  };
}

export function parseWardenRosterMemberRow(
  raw: unknown
): WardenRosterMember | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const membershipId = Reflect.get(raw, 'membership_id');
  const propertyId = Reflect.get(raw, 'property_id');
  const userId = Reflect.get(raw, 'user_id');
  const role = Reflect.get(raw, 'role');
  const status = parseMemberStatus(Reflect.get(raw, 'status'));
  const joinedAt = Reflect.get(raw, 'joined_at');
  const updatedAt = Reflect.get(raw, 'updated_at');

  if (
    !isNonEmptyString(membershipId) ||
    !isNonEmptyString(propertyId) ||
    !isNonEmptyString(userId) ||
    role !== 'warden' ||
    !status ||
    !isNonEmptyString(joinedAt) ||
    !isNonEmptyString(updatedAt)
  ) {
    return null;
  }

  return {
    membershipId: membershipId.trim(),
    propertyId: propertyId.trim(),
    userId: userId.trim(),
    role: 'warden',
    status,
    fullName: readOptionalTrimmedString(raw, 'full_name'),
    phoneE164: readOptionalTrimmedString(raw, 'phone_e164'),
    invitedBy: readOptionalTrimmedString(raw, 'invited_by'),
    joinedAt: joinedAt.trim(),
    updatedAt: updatedAt.trim(),
    invitationAcceptedAt: readOptionalTrimmedString(
      raw,
      'invitation_accepted_at'
    ),
  };
}

export function parseWardenRosterListPayload(
  payload: unknown
): WardenRosterMember[] {
  if (!Array.isArray(payload)) {
    throw new Error('Invalid warden roster response payload.');
  }

  const parsed: WardenRosterMember[] = [];
  for (const row of payload) {
    const item = parseWardenRosterMemberRow(row);
    if (!item) {
      throw new Error('Malformed warden roster member record.');
    }
    parsed.push(item);
  }
  return parsed;
}

export function parseWardenLifecycleTransitionPayload(
  payload: unknown
): WardenLifecycleTransitionResult {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Invalid warden lifecycle transition response payload.');
  }

  const membershipId = Reflect.get(payload, 'membership_id');
  const propertyId = Reflect.get(payload, 'property_id');
  const userId = Reflect.get(payload, 'user_id');
  const role = Reflect.get(payload, 'role');
  const previousStatus = parseMemberStatus(
    Reflect.get(payload, 'previous_status')
  );
  const status = parseMemberStatus(Reflect.get(payload, 'status'));
  const action = parseAuditAction(Reflect.get(payload, 'action'));
  const changed = Reflect.get(payload, 'changed');
  const updatedAt = Reflect.get(payload, 'updated_at');
  const auditLogId = readOptionalTrimmedString(payload, 'audit_log_id');

  if (
    !isNonEmptyString(membershipId) ||
    !isNonEmptyString(propertyId) ||
    !isNonEmptyString(userId) ||
    role !== 'warden' ||
    !previousStatus ||
    !status ||
    !action ||
    typeof changed !== 'boolean' ||
    !isNonEmptyString(updatedAt)
  ) {
    throw new Error('Incomplete warden lifecycle transition response payload.');
  }

  return {
    membershipId: membershipId.trim(),
    propertyId: propertyId.trim(),
    userId: userId.trim(),
    role: 'warden',
    previousStatus,
    status,
    action,
    changed,
    updatedAt: updatedAt.trim(),
    auditLogId,
  };
}

export function getAllowedWardenLifecycleActions(
  status: PropertyMemberStatus
): readonly WardenLifecycleAction[] {
  switch (status) {
    case 'active':
      return ['suspend', 'revoke'];
    case 'suspended':
      return ['reactivate', 'revoke'];
    case 'invited':
      return ['revoke'];
    case 'revoked':
      return [];
  }
}

export function resolveWardenDisplayName(fullName: string | null): string {
  const trimmed = fullName?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : 'Unnamed Warden';
}

export async function listPropertyWardenRosterRpc(
  client: StaffRosterRpcClientLike,
  propertyId: string,
  options?: { limit?: number; offset?: number }
): Promise<WardenRosterMember[]> {
  const trimmedPropertyId = propertyId.trim();
  if (!trimmedPropertyId) {
    throw new Error('property_id is required to load the warden roster.');
  }

  const limit = clampWardenRosterLimit(options?.limit);
  const offset = normalizeWardenRosterOffset(options?.offset);

  const response = await client.rpc('list_property_warden_roster', {
    p_property_id: trimmedPropertyId,
    p_limit: limit,
    p_offset: offset,
  });

  if (response.error) {
    throw response.error;
  }

  return parseWardenRosterListPayload(response.data ?? []);
}

export async function suspendWardenMembershipRpc(
  client: StaffRosterRpcClientLike,
  propertyId: string,
  membershipId: string
): Promise<WardenLifecycleTransitionResult> {
  const trimmedPropertyId = propertyId.trim();
  const trimmedMembershipId = membershipId.trim();
  if (!trimmedPropertyId || !trimmedMembershipId) {
    throw new Error('property_id and membership_id are required.');
  }

  const response = await client.rpc('suspend_warden_membership', {
    p_property_id: trimmedPropertyId,
    p_membership_id: trimmedMembershipId,
  });

  if (response.error) {
    throw response.error;
  }

  return parseWardenLifecycleTransitionPayload(response.data);
}

export async function reactivateWardenMembershipRpc(
  client: StaffRosterRpcClientLike,
  propertyId: string,
  membershipId: string
): Promise<WardenLifecycleTransitionResult> {
  const trimmedPropertyId = propertyId.trim();
  const trimmedMembershipId = membershipId.trim();
  if (!trimmedPropertyId || !trimmedMembershipId) {
    throw new Error('property_id and membership_id are required.');
  }

  const response = await client.rpc('reactivate_warden_membership', {
    p_property_id: trimmedPropertyId,
    p_membership_id: trimmedMembershipId,
  });

  if (response.error) {
    throw response.error;
  }

  return parseWardenLifecycleTransitionPayload(response.data);
}

export async function revokeWardenMembershipRpc(
  client: StaffRosterRpcClientLike,
  propertyId: string,
  membershipId: string
): Promise<WardenLifecycleTransitionResult> {
  const trimmedPropertyId = propertyId.trim();
  const trimmedMembershipId = membershipId.trim();
  if (!trimmedPropertyId || !trimmedMembershipId) {
    throw new Error('property_id and membership_id are required.');
  }

  const response = await client.rpc('revoke_warden_membership', {
    p_property_id: trimmedPropertyId,
    p_membership_id: trimmedMembershipId,
  });

  if (response.error) {
    throw response.error;
  }

  return parseWardenLifecycleTransitionPayload(response.data);
}
