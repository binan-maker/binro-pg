import {
  INVITATION_TTL_DAYS,
  getEffectiveInvitationStatus,
  normalizeEmail,
  sanitizePhoneDigits10,
} from '@/lib/staff';
import type {
  CreateStaffInvitationInput,
  MockStaffMember,
  StaffInvitation,
  StaffMembership,
  StaffPermissions,
} from '@/types/home';

export type StaffActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

/**
 * Clean repository/service interface designed so the current local-workspace
 * implementation can be replaced with a Supabase-backed service later without
 * rewriting any Staff UI screens.
 */
export interface StaffInvitationService {
  createInvitation(
    input: CreateStaffInvitationInput
  ): StaffActionResult<{ invitation: StaffInvitation; staffMember: MockStaffMember }>;
  listInvitations(ownerId?: string): StaffInvitation[];
  findPendingInvitationForEmail(
    email: string,
    ownerId?: string
  ): StaffInvitation | null;
  resendInvitation(invitationId: string): StaffActionResult<StaffInvitation>;
  revokeInvitation(invitationId: string): StaffActionResult<StaffInvitation>;
  acceptInvitation(params: {
    invitationId: string;
    authenticatedEmail: string;
    authenticatedUserId?: string;
  }): StaffActionResult<{
    invitation: StaffInvitation;
    membership: StaffMembership;
    staffMember: MockStaffMember;
  }>;
  declineInvitation(params: {
    invitationId: string;
    authenticatedEmail: string;
  }): StaffActionResult<{ invitation: StaffInvitation; staffMember: MockStaffMember }>;
  getStaffMembership(staffMemberId: string): StaffMembership | null;
  updateStaffPermissions(
    staffMemberId: string,
    permissions: StaffPermissions
  ): StaffActionResult<StaffMembership | null>;
  updatePropertyAccess(
    staffMemberId: string,
    access: { allPropertiesAccess: boolean; propertyIds: readonly string[] }
  ): StaffActionResult<StaffMembership | null>;
}

export function hasDuplicatePendingInvitation(
  invitations: readonly StaffInvitation[],
  candidate: {
    normalizedEmail: string;
    allPropertiesAccess: boolean;
    propertyIds: readonly string[];
  },
  nowMs: number = Date.now()
): boolean {
  const candidateProps = new Set(candidate.propertyIds);
  return invitations.some((inv) => {
    if (inv.normalizedEmail !== candidate.normalizedEmail) return false;
    if (getEffectiveInvitationStatus(inv, nowMs) !== 'pending') return false;
    if (candidate.allPropertiesAccess || inv.allPropertiesAccess) return true;
    if (candidateProps.size === 0 && inv.propertyIds.length === 0) return true;
    return inv.propertyIds.some((id) => candidateProps.has(id));
  });
}

export const DEMO_OWNER_ID = 'demo-owner';

export function buildInvitationAndStaffRecords(params: {
  input: CreateStaffInvitationInput;
  existingInvitations: readonly StaffInvitation[];
  existingStaff: readonly MockStaffMember[];
  allPropertyIds: readonly string[];
  invitationId: string;
  staffMemberId: string;
  expectedOwnerId?: string;
  nowIso?: string;
}): StaffActionResult<{ invitation: StaffInvitation; staffMember: MockStaffMember }> {
  const {
    input,
    existingInvitations,
    allPropertyIds,
    invitationId,
    staffMemberId,
  } = params;
  const normalizedOwnerId = typeof input.ownerId === 'string' ? input.ownerId.trim() : '';
  if (!normalizedOwnerId || normalizedOwnerId === 'local-owner') {
    return {
      ok: false,
      code: 'owner_auth_required',
      message: 'Please sign in as the property owner before creating a staff invitation.',
    };
  }
  const normalizedExpectedOwnerId =
    typeof params.expectedOwnerId === 'string' ? params.expectedOwnerId.trim() : '';
  if (normalizedExpectedOwnerId && normalizedOwnerId !== normalizedExpectedOwnerId) {
    return {
      ok: false,
      code: 'owner_mismatch',
      message: 'Invitation owner does not match the active workspace account.',
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const normalized = normalizeEmail(input.email);

  if (!normalized) {
    return {
      ok: false,
      code: 'invalid_email',
      message: 'A valid email address is required to create an invitation.',
    };
  }

  const cleanPropertyIds = input.allPropertiesAccess
    ? [...allPropertyIds]
    : Array.from(new Set(input.propertyIds.filter((id) => Boolean(id))));

  if (
    hasDuplicatePendingInvitation(
      existingInvitations,
      {
        normalizedEmail: normalized,
        allPropertiesAccess: input.allPropertiesAccess,
        propertyIds: cleanPropertyIds,
      },
      nowMs
    )
  ) {
    return {
      ok: false,
      code: 'duplicate_invitation',
      message:
        'A pending invitation already exists for this email and selected property.',
    };
  }

  const phoneDigits = input.phone ? sanitizePhoneDigits10(input.phone) : '';
  const formattedPhone = phoneDigits.length === 10 ? `+91 ${phoneDigits}` : undefined;
  const rawWa = input.whatsappSameAsPhone ? input.phone ?? '' : input.whatsappNumber ?? '';
  const waDigits = rawWa ? sanitizePhoneDigits10(rawWa) : '';
  const formattedWa =
    waDigits.length === 10 ? `+91 ${waDigits}` : formattedPhone;

  const safeSalary = Number.isFinite(input.monthlySalary)
    ? Math.max(0, Math.round(input.monthlySalary))
    : 0;
  const expiresIso = new Date(
    nowMs + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const primaryPropertyId = cleanPropertyIds[0] ?? allPropertyIds[0] ?? '';
  const resolvedCustomRole =
    input.role === 'Custom Role' || input.role === 'Other'
      ? input.customRole?.trim() || undefined
      : undefined;

  const invitation: StaffInvitation = {
    id: invitationId,
    ownerId: input.ownerId,
    ownerName: input.ownerName.trim() || 'Property Owner',
    staffMemberId,
    fullName: input.name.trim(),
    email: input.email.trim(),
    normalizedEmail: normalized,
    phone: formattedPhone,
    whatsappNumber: formattedWa,
    whatsappSameAsPhone: input.whatsappSameAsPhone,
    monthlySalary: safeSalary,
    avatarUri: input.avatarUri?.trim() || undefined,
    staffType: input.staffType,
    roleId: input.roleId,
    roleName: input.role.trim(),
    customRole: resolvedCustomRole,
    propertyIds: cleanPropertyIds,
    allPropertiesAccess: input.allPropertiesAccess,
    permissions: { ...input.permissions },
    invitationStatus: 'pending',
    createdAt: nowIso,
    expiresAt: expiresIso,
  };

  const staffMember: MockStaffMember = {
    id: staffMemberId,
    ownerId: input.ownerId,
    propertyId: primaryPropertyId,
    assignedPropertyIds: cleanPropertyIds,
    allPropertiesAccess: input.allPropertiesAccess,
    name: input.name.trim(),
    email: input.email.trim(),
    normalizedEmail: normalized,
    roleId: input.roleId,
    role: input.role.trim(),
    customRole: resolvedCustomRole,
    staffType: input.staffType,
    phone: formattedPhone,
    whatsappNumber: formattedWa,
    whatsappSameAsPhone: input.whatsappSameAsPhone,
    monthlySalary: safeSalary,
    monthlySalaryPaise: safeSalary * 100,
    status: 'pending_invitation',
    avatarUri: input.avatarUri?.trim() || undefined,
    permissions: { ...input.permissions },
    invitationId,
    requiresEmailSetup: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { ok: true, data: { invitation, staffMember } };
}

export function evaluateInvitationAcceptance(params: {
  invitation: StaffInvitation;
  authenticatedEmail: string;
  authenticatedUserId?: string;
  existingMembership?: StaffMembership | null;
  membershipId: string;
  nowIso?: string;
}): StaffActionResult<{
  updatedInvitation: StaffInvitation;
  membership: StaffMembership;
}> {
  const { invitation, authenticatedEmail, authenticatedUserId, membershipId } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const effectiveStatus = getEffectiveInvitationStatus(invitation, nowMs);
  const normalizedAuthEmail = normalizeEmail(authenticatedEmail);

  if (!normalizedAuthEmail || normalizedAuthEmail !== invitation.normalizedEmail) {
    return {
      ok: false,
      code: 'email_mismatch',
      message: `This invitation is for ${invitation.email}. Sign in with that exact Google account email to accept.`,
    };
  }
  if (effectiveStatus === 'accepted') {
    return {
      ok: false,
      code: 'already_accepted',
      message: 'This invitation has already been accepted.',
    };
  }
  if (effectiveStatus === 'expired') {
    return {
      ok: false,
      code: 'expired',
      message: 'This invitation has expired. Ask the property owner to resend it.',
    };
  }
  if (effectiveStatus === 'revoked') {
    return {
      ok: false,
      code: 'revoked',
      message: 'This invitation has been revoked by the property owner.',
    };
  }
  if (effectiveStatus === 'declined') {
    return {
      ok: false,
      code: 'declined',
      message: 'This invitation was declined and can no longer be accepted.',
    };
  }

  const updatedInvitation: StaffInvitation = {
    ...invitation,
    invitationStatus: 'accepted',
    acceptedAt: nowIso,
  };

  const membership: StaffMembership = {
    id: params.existingMembership?.id ?? membershipId,
    ownerId: invitation.ownerId,
    authenticatedUserId,
    email: invitation.email,
    normalizedEmail: invitation.normalizedEmail,
    staffMemberId: invitation.staffMemberId,
    propertyIds: [...invitation.propertyIds],
    allPropertiesAccess: invitation.allPropertiesAccess,
    roleId: invitation.roleId,
    roleName:
      (invitation.roleName === 'Custom Role' || invitation.roleName === 'Other') &&
      invitation.customRole
        ? invitation.customRole
        : invitation.roleName,
    staffType: invitation.staffType,
    permissions: { ...invitation.permissions },
    status: 'active',
    joinedAt: nowIso,
  };

  return { ok: true, data: { updatedInvitation, membership } };
}

export function evaluateInvitationDecline(params: {
  invitation: StaffInvitation;
  authenticatedEmail: string;
  nowIso?: string;
}): StaffActionResult<StaffInvitation> {
  const { invitation, authenticatedEmail } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const effectiveStatus = getEffectiveInvitationStatus(invitation, nowMs);
  const normalizedAuthEmail = normalizeEmail(authenticatedEmail);

  if (!normalizedAuthEmail || normalizedAuthEmail !== invitation.normalizedEmail) {
    return {
      ok: false,
      code: 'email_mismatch',
      message: `This invitation is for ${invitation.email}.`,
    };
  }
  if (effectiveStatus === 'accepted') {
    return {
      ok: false,
      code: 'already_accepted',
      message: 'Accepted invitations cannot be declined.',
    };
  }
  if (effectiveStatus === 'revoked') {
    return {
      ok: false,
      code: 'revoked',
      message: 'This invitation has already been revoked.',
    };
  }
  if (effectiveStatus === 'expired') {
    return {
      ok: false,
      code: 'expired',
      message: 'This invitation has already expired.',
    };
  }

  return {
    ok: true,
    data: {
      ...invitation,
      invitationStatus: 'declined',
      declinedAt: nowIso,
    },
  };
}
