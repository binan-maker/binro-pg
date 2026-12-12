import type {
  Json,
  PropertyWardenInvitationRpcRow,
  RpcArgs,
  WardenOnboardingLinkStatus,
} from '@/lib/supabase/types';
import type { OwnerOnboardingStatusData } from '@/features/onboarding';

export const INVITATION_EXPIRY_MIN_HOURS = 1;
export const INVITATION_EXPIRY_MAX_HOURS = 720;
export const INVITATION_EXPIRY_DEFAULT_HOURS = 168;

export interface InvitationExpiryPreset {
  hours: number;
  label: string;
}

export const INVITATION_EXPIRY_PRESETS: readonly InvitationExpiryPreset[] = [
  { hours: 24, label: '24 hrs' },
  { hours: 72, label: '3 days' },
  { hours: 168, label: '7 days' },
  { hours: 336, label: '14 days' },
  { hours: 720, label: '30 days' },
] as const;

export type WardenInvitationDisplayStatus =
  | 'pending'
  | 'accepted'
  | 'revoked'
  | 'expired';

export interface WardenInvitationRecord {
  id: string;
  propertyId: string;
  invitedPhoneE164: string;
  status: WardenInvitationDisplayStatus;
  rawStatus: string;
  isExpired: boolean;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  acceptedBy: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
}

export interface CreatedWardenInvitation {
  invitationId: string;
  propertyId: string;
  invitedPhoneE164: string;
  status: 'pending';
  token: string;
  createdAt: string;
  expiresAt: string;
}

export interface RevokedWardenInvitation {
  invitationId: string;
  propertyId: string;
  invitedPhoneE164: string;
  status: 'revoked';
  revokedAt: string;
  revokedBy: string;
}

export interface AcceptedWardenInvitation {
  invitationId: string;
  propertyId: string;
  propertyName: string;
  propertyMemberId: string;
  userId: string;
  role: 'warden';
  status: 'active';
  acceptedAt: string;
}

export type InvitationErrorCategory =
  | 'network'
  | 'config'
  | 'auth'
  | 'permission'
  | 'phone_mismatch'
  | 'expired'
  | 'revoked'
  | 'already_accepted'
  | 'invalid_token'
  | 'owner_self_accept'
  | 'existing_membership'
  | 'inactive_property'
  | 'validation'
  | 'unknown';

export interface ClassifiedInvitationError {
  category: InvitationErrorCategory;
  message: string;
  isTerminalTokenError: boolean;
}

export interface CreateWardenInvitationInput {
  propertyId: string;
  invitedPhone: string;
  expiresInHours: number;
}

export interface ShareableInvitationSummary {
  invitationId: string;
  propertyId: string;
  propertyName: string;
  invitedPhoneE164: string;
  createdAt: string;
  expiresAt: string;
  deepLink: string;
  shareMessage: string;
}

export interface InvitationRpcErrorLike {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface InvitationRpcResultLike<T = Json | null> {
  data: T;
  error: InvitationRpcErrorLike | null;
}

export type ListPropertyWardenInvitationsResponse =
  | readonly PropertyWardenInvitationRpcRow[]
  | Json
  | null;

export interface InvitationRpcClientLike {
  rpc(
    fn: 'create_warden_invitation',
    args: RpcArgs<'create_warden_invitation'>
  ): PromiseLike<InvitationRpcResultLike>;
  rpc(
    fn: 'list_property_warden_invitations',
    args: RpcArgs<'list_property_warden_invitations'>
  ): PromiseLike<InvitationRpcResultLike<ListPropertyWardenInvitationsResponse>>;
  rpc(
    fn: 'revoke_warden_invitation',
    args: RpcArgs<'revoke_warden_invitation'>
  ): PromiseLike<InvitationRpcResultLike>;
  rpc(
    fn: 'accept_warden_invitation',
    args: RpcArgs<'accept_warden_invitation'>
  ): PromiseLike<InvitationRpcResultLike>;
  rpc(
    fn: 'resolve_warden_onboarding_link',
    args: RpcArgs<'resolve_warden_onboarding_link'>
  ): PromiseLike<InvitationRpcResultLike>;
}

export type InvitationClientResolverResult =
  | {
      ok: true;
      client: InvitationRpcClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export type OwnerInvitationsLoadStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'error';

export interface OwnerInvitationsSnapshot {
  propertyId: string | null;
  loadStatus: OwnerInvitationsLoadStatus;
  invitations: WardenInvitationRecord[];
  loadError: string | null;
  actionError: string | null;
  isCreating: boolean;
  revokingInvitationId: string | null;
  recentShareable: ShareableInvitationSummary | null;
}

export type CreateInvitationActionResult =
  | {
      ok: true;
      invitation: CreatedWardenInvitation;
      shareable: ShareableInvitationSummary;
    }
  | {
      ok: false;
      error: string;
      category: InvitationErrorCategory;
    };

export type RevokeInvitationActionResult =
  | {
      ok: true;
      revoked: RevokedWardenInvitation;
    }
  | {
      ok: false;
      error: string;
      category: InvitationErrorCategory;
    };

export interface WardenOnboardingLinkPreview {
  valid: boolean;
  status: WardenOnboardingLinkStatus;
  propertyId: string | null;
  propertyName: string | null;
  expiresAt: string | null;
}

export type InviteLinkValidationStatus =
  | 'idle'
  | 'validating'
  | 'valid'
  | 'invalid'
  | 'error';

export type InviteAcceptanceStatus =
  | 'idle'
  | 'staged'
  | 'accepting'
  | 'accepted'
  | 'error';

export interface InviteFlowSnapshot {
  hasPendingToken: boolean;
  tokenRevision: number;
  linkValidationStatus: InviteLinkValidationStatus;
  linkPreview: WardenOnboardingLinkPreview | null;
  acceptanceStatus: InviteAcceptanceStatus;
  acceptedResult: AcceptedWardenInvitation | null;
  errorMessage: string | null;
  errorCategory: InvitationErrorCategory | null;
  isSubmitting: boolean;
}

export type StageTokenResult =
  | {
      ok: true;
    }
  | {
      ok: false;
      error: string;
    };

export type AcceptInvitationActionResult =
  | {
      ok: true;
      result: AcceptedWardenInvitation;
    }
  | {
      ok: false;
      error: string;
      category: InvitationErrorCategory;
    };

export type ValidateInvitationLinkResult =
  | {
      ok: true;
      preview: WardenOnboardingLinkPreview;
    }
  | {
      ok: false;
      error: string;
      category: InvitationErrorCategory;
    };

export interface WardenInviteContextValue extends InviteFlowSnapshot {
  stageTokenFromDeepLink: (rawInput: string) => StageTokenResult;
  submitManualInvitationInput: (rawInput: string) => StageTokenResult;
  validateStagedInvitationLink: () => Promise<ValidateInvitationLinkResult>;
  acceptPendingInvitation: () => Promise<AcceptInvitationActionResult>;
  clearAcceptanceError: () => void;
  cancelInviteFlow: () => void;
}

export type OwnerAccessCheck =
  | {
      allowed: true;
      propertyId: string;
      propertyName: string;
    }
  | {
      allowed: false;
      reason: 'warden_only' | 'onboarding_required';
    };

export type OnboardingDataForAccess = Pick<
  OwnerOnboardingStatusData,
  'ownedPropertyCount' | 'activeWardenMembershipCount' | 'firstPropertyId' | 'firstPropertyName'
>;
