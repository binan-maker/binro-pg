import type {
  Json,
  PropertyWardenInvitationRpcRow,
  WardenOnboardingLinkStatus,
} from '@/lib/supabase/types';

import type {
  AcceptedWardenInvitation,
  CreateWardenInvitationInput,
  CreatedWardenInvitation,
  InvitationErrorCategory,
  InvitationRpcClientLike,
  ListPropertyWardenInvitationsResponse,
  RevokedWardenInvitation,
  WardenInvitationDisplayStatus,
  WardenInvitationRecord,
  WardenOnboardingLinkPreview,
} from './types';

function isJsonObject(
  value: unknown
): value is { [key: string]: Json | undefined } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRequiredString(
  obj: { [key: string]: Json | undefined },
  key: string
): string {
  const value = obj[key];
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  throw new Error(`Missing required invitation field: ${key}`);
}

function readOptionalString(
  obj: { [key: string]: Json | undefined },
  key: string
): string | null {
  const value = obj[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return value;
  }
  throw new Error(`Invalid optional invitation field: ${key}`);
}

function readRequiredBoolean(
  obj: { [key: string]: Json | undefined },
  key: string
): boolean {
  const value = obj[key];
  if (typeof value === 'boolean') {
    return value;
  }
  throw new Error(`Invalid boolean invitation field: ${key}`);
}

export function resolveInvitationDisplayStatus(params: {
  rawStatus: string;
  isExpiredFlag: boolean;
  expiresAt: string;
  nowMs?: number;
}): WardenInvitationDisplayStatus {
  const normalized = params.rawStatus.trim().toLowerCase();

  if (normalized === 'accepted') {
    return 'accepted';
  }
  if (normalized === 'revoked') {
    return 'revoked';
  }
  if (normalized === 'expired' || params.isExpiredFlag) {
    return 'expired';
  }

  if (normalized === 'pending') {
    const expiresAtMs = Date.parse(params.expiresAt);
    const currentMs = params.nowMs ?? Date.now();
    if (Number.isFinite(expiresAtMs) && expiresAtMs <= currentMs) {
      return 'expired';
    }
    return 'pending';
  }

  throw new Error(`Unexpected invitation status: ${params.rawStatus}`);
}

export function parseCreatedWardenInvitationPayload(
  raw: Json | null
): CreatedWardenInvitation {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid create invitation response.');
  }

  const status = readRequiredString(raw, 'status');
  if (status !== 'pending') {
    throw new Error('Unexpected created invitation status.');
  }

  return {
    invitationId: readRequiredString(raw, 'invitation_id'),
    propertyId: readRequiredString(raw, 'property_id'),
    invitedPhoneE164: readRequiredString(raw, 'invited_phone_e164'),
    status: 'pending',
    token: readRequiredString(raw, 'token'),
    createdAt: readRequiredString(raw, 'created_at'),
    expiresAt: readRequiredString(raw, 'expires_at'),
  };
}

export function parseWardenInvitationListPayload(
  raw: ListPropertyWardenInvitationsResponse | readonly PropertyWardenInvitationRpcRow[],
  nowMs?: number
): WardenInvitationRecord[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid invitation list response.');
  }

  return raw.map((item) => {
    if (!isJsonObject(item)) {
      throw new Error('Invalid invitation list item.');
    }

    const rawStatus = readRequiredString(item, 'status');
    const isExpiredFlag = readRequiredBoolean(item, 'is_expired');
    const expiresAt = readRequiredString(item, 'expires_at');
    const displayStatus = resolveInvitationDisplayStatus({
      rawStatus,
      isExpiredFlag,
      expiresAt,
      nowMs,
    });

    return {
      id: readRequiredString(item, 'id'),
      propertyId: readRequiredString(item, 'property_id'),
      invitedPhoneE164: readRequiredString(item, 'invited_phone_e164'),
      status: displayStatus,
      rawStatus,
      isExpired: displayStatus === 'expired',
      createdBy: readRequiredString(item, 'created_by'),
      createdAt: readRequiredString(item, 'created_at'),
      expiresAt,
      acceptedAt: readOptionalString(item, 'accepted_at'),
      acceptedBy: readOptionalString(item, 'accepted_by'),
      revokedAt: readOptionalString(item, 'revoked_at'),
      revokedBy: readOptionalString(item, 'revoked_by'),
    };
  });
}

export function parseRevokedWardenInvitationPayload(
  raw: Json | null
): RevokedWardenInvitation {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid revoke invitation response.');
  }

  const status = readRequiredString(raw, 'status');
  if (status !== 'revoked') {
    throw new Error('Unexpected revoked invitation status.');
  }

  return {
    invitationId: readRequiredString(raw, 'invitation_id'),
    propertyId: readRequiredString(raw, 'property_id'),
    invitedPhoneE164: readRequiredString(raw, 'invited_phone_e164'),
    status: 'revoked',
    revokedAt: readRequiredString(raw, 'revoked_at'),
    revokedBy: readRequiredString(raw, 'revoked_by'),
  };
}

export function parseAcceptedWardenInvitationPayload(
  raw: Json | null
): AcceptedWardenInvitation {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid accept invitation response.');
  }

  const role = readRequiredString(raw, 'role');
  const status = readRequiredString(raw, 'status');
  if (role !== 'warden' || status !== 'active') {
    throw new Error('Unexpected accepted membership role or status.');
  }

  return {
    invitationId: readRequiredString(raw, 'invitation_id'),
    propertyId: readRequiredString(raw, 'property_id'),
    propertyName: readRequiredString(raw, 'property_name'),
    propertyMemberId: readRequiredString(raw, 'property_member_id'),
    userId: readRequiredString(raw, 'user_id'),
    role: 'warden',
    status: 'active',
    acceptedAt: readRequiredString(raw, 'accepted_at'),
  };
}

export async function createWardenInvitationRpc(
  client: InvitationRpcClientLike,
  input: CreateWardenInvitationInput
): Promise<CreatedWardenInvitation> {
  const { data, error } = await client.rpc('create_warden_invitation', {
    p_property_id: input.propertyId,
    p_invited_phone: input.invitedPhone,
    p_expires_in_hours: input.expiresInHours,
  });

  if (error) {
    throw error;
  }

  return parseCreatedWardenInvitationPayload(data);
}

export async function listPropertyWardenInvitationsRpc(
  client: InvitationRpcClientLike,
  propertyId: string,
  nowMs?: number
): Promise<WardenInvitationRecord[]> {
  const { data, error } = await client.rpc('list_property_warden_invitations', {
    p_property_id: propertyId,
  });

  if (error) {
    throw error;
  }

  return parseWardenInvitationListPayload(data, nowMs);
}

export async function revokeWardenInvitationRpc(
  client: InvitationRpcClientLike,
  invitationId: string
): Promise<RevokedWardenInvitation> {
  const { data, error } = await client.rpc('revoke_warden_invitation', {
    p_invitation_id: invitationId,
  });

  if (error) {
    throw error;
  }

  return parseRevokedWardenInvitationPayload(data);
}

export async function acceptWardenInvitationRpc(
  client: InvitationRpcClientLike,
  token: string
): Promise<AcceptedWardenInvitation> {
  const { data, error } = await client.rpc('accept_warden_invitation', {
    p_token: token,
  });

  if (error) {
    throw error;
  }

  return parseAcceptedWardenInvitationPayload(data);
}

const VALID_LINK_STATUSES: ReadonlySet<WardenOnboardingLinkStatus> = new Set([
  'pending',
  'expired',
  'revoked',
  'accepted',
  'inactive_property',
  'invalid',
]);

function isWardenOnboardingLinkStatus(
  value: string
): value is WardenOnboardingLinkStatus {
  return VALID_LINK_STATUSES.has(value as never);
}

export function parseResolveWardenOnboardingLinkPayload(
  raw: Json | null
): WardenOnboardingLinkPreview {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid warden onboarding link response.');
  }

  const valid = readRequiredBoolean(raw, 'valid');
  const statusRaw = readRequiredString(raw, 'status');
  if (!isWardenOnboardingLinkStatus(statusRaw)) {
    throw new Error(`Unexpected warden onboarding link status: ${statusRaw}`);
  }

  return {
    valid,
    status: statusRaw,
    propertyId: readOptionalString(raw, 'property_id'),
    propertyName: readOptionalString(raw, 'property_name'),
    expiresAt: readOptionalString(raw, 'expires_at'),
  };
}

export function mapLinkPreviewStatusToError(
  status: WardenOnboardingLinkStatus
): { category: InvitationErrorCategory; message: string } {
  switch (status) {
    case 'expired':
      return {
        category: 'expired',
        message:
          'This invitation has expired. Ask the property owner to send a new invitation.',
      };
    case 'revoked':
      return {
        category: 'revoked',
        message: 'This invitation was revoked by the property owner.',
      };
    case 'accepted':
      return {
        category: 'already_accepted',
        message: 'This invitation has already been accepted.',
      };
    case 'inactive_property':
      return {
        category: 'inactive_property',
        message:
          'This property is inactive or archived, so this invitation cannot be used.',
      };
    default:
      return {
        category: 'invalid_token',
        message: 'This invitation link or token is invalid or unrecognized.',
      };
  }
}

export async function resolveWardenOnboardingLinkRpc(
  client: InvitationRpcClientLike,
  token: string
): Promise<WardenOnboardingLinkPreview> {
  const { data, error } = await client.rpc('resolve_warden_onboarding_link', {
    p_token: token,
  });

  if (error) {
    throw error;
  }

  return parseResolveWardenOnboardingLinkPayload(data);
}
