import type {
  BusinessStatus,
  Json,
  OwnershipTransferStatus,
  PendingOwnershipTransferRpcRow,
  PropertyStatus,
  RpcArgs,
} from '@/lib/supabase/types';

export const OWNERSHIP_TRANSFER_EXPIRY_MIN_DAYS = 1;
export const OWNERSHIP_TRANSFER_EXPIRY_MAX_DAYS = 90;
export const OWNERSHIP_TRANSFER_EXPIRY_DEFAULT_DAYS = 14;

export const OWNERSHIP_TRANSFER_STATUSES: readonly OwnershipTransferStatus[] = [
  'pending_acceptance',
  'accepted',
  'cancelled',
  'expired',
] as const;

export interface OperatorStatus {
  isOperator: boolean;
}

export interface CreatedOperatorManagedBusiness {
  businessId: string;
  businessName: string;
  legalName: string | null;
  propertyId: string;
  propertyName: string;
  ownerUserId: string;
  subscriptionId: string;
  subscriptionStatus: 'trial';
  planCode: 'trial_14d';
  trialEndsAt: string;
  createdAt: string;
}

export interface InitiatedOwnershipTransfer {
  transferId: string;
  businessId: string;
  businessName: string;
  fromOwnerUserId: string;
  targetOwnerPhoneE164: string;
  targetOwnerName: string | null;
  propertyCount: number;
  status: 'pending_acceptance';
  expiresAt: string;
}

export interface CancelledOwnershipTransfer {
  transferId: string;
  businessId: string;
  status: 'cancelled';
  cancelledAt: string;
}

export interface PendingOwnershipTransfer {
  transferId: string;
  businessId: string;
  businessName: string;
  legalName: string | null;
  targetOwnerName: string | null;
  targetOwnerPhoneE164: string;
  status: 'pending_acceptance';
  propertyCount: number;
  propertyNames: string[];
  expiresAt: string;
  createdAt: string;
}

export interface AcceptedOwnershipTransfer {
  transferId: string;
  businessId: string;
  businessName: string;
  previousOwnerUserId: string;
  ownerUserId: string;
  propertyIds: string[];
  firstPropertyId: string;
  revokedWardenMembershipCount: number;
  status: 'accepted';
  acceptedAt: string;
}

export interface BusinessOwnershipTransferRecoveryEmpty {
  hasTransfer: false;
  businessId: string;
  businessName: string;
  businessStatus: BusinessStatus;
  propertyCount: number;
  transferId: null;
  status: null;
  isActionablePending: false;
  isExpired: false;
  canCancel: false;
  targetOwnerPhoneE164: null;
  targetOwnerName: null;
  reason: null;
  expiresAt: null;
  acceptedAt: null;
  cancelledAt: null;
  createdAt: null;
  updatedAt: null;
}

export interface BusinessOwnershipTransferRecoveryPresent {
  hasTransfer: true;
  businessId: string;
  businessName: string;
  businessStatus: BusinessStatus;
  propertyCount: number;
  transferId: string;
  status: OwnershipTransferStatus;
  isActionablePending: boolean;
  isExpired: boolean;
  canCancel: boolean;
  targetOwnerPhoneE164: string;
  targetOwnerName: string | null;
  reason: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type BusinessOwnershipTransferRecovery =
  | BusinessOwnershipTransferRecoveryEmpty
  | BusinessOwnershipTransferRecoveryPresent;

export interface CreateOperatorManagedBusinessInput {
  businessName: string;
  propertyName: string;
  addressLine: string;
  city: string;
  state: string;
  postalCode: string;
  locality?: string | null;
  legalName?: string | null;
  operatorFullName?: string | null;
}

export interface InitiateBusinessOwnershipTransferInput {
  businessId: string;
  targetOwnerPhone: string;
  targetOwnerName?: string | null;
  expiresInDays?: number | null;
}

export interface CancelBusinessOwnershipTransferInput {
  transferId: string;
  reason?: string | null;
}

export interface AcceptBusinessOwnershipTransferInput {
  transferId: string;
  ownerFullName?: string | null;
}

export interface OwnershipRpcErrorLike {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface OwnershipRpcResultLike<T = Json | null> {
  data: T;
  error: OwnershipRpcErrorLike | null;
}

export type ListPendingOwnershipTransfersResponse =
  | readonly PendingOwnershipTransferRpcRow[]
  | Json
  | null;

export interface OwnershipRpcClientLike {
  rpc(fn: 'get_my_operator_status'): PromiseLike<OwnershipRpcResultLike>;
  rpc(
    fn: 'create_operator_managed_business',
    args: RpcArgs<'create_operator_managed_business'>
  ): PromiseLike<OwnershipRpcResultLike>;
  rpc(
    fn: 'initiate_business_ownership_transfer',
    args: RpcArgs<'initiate_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  rpc(
    fn: 'cancel_business_ownership_transfer',
    args: RpcArgs<'cancel_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  rpc(
    fn: 'get_my_pending_ownership_transfers'
  ): PromiseLike<OwnershipRpcResultLike<ListPendingOwnershipTransfersResponse>>;
  rpc(
    fn: 'accept_business_ownership_transfer',
    args: RpcArgs<'accept_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
  rpc(
    fn: 'get_my_business_ownership_transfer',
    args: RpcArgs<'get_my_business_ownership_transfer'>
  ): PromiseLike<OwnershipRpcResultLike>;
}

export type OwnershipClientResolverResult =
  | {
      ok: true;
      client: OwnershipRpcClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export type OwnershipOperation =
  | 'operator_status'
  | 'create_operator_business'
  | 'initiate_transfer'
  | 'cancel_transfer'
  | 'list_pending_transfers'
  | 'accept_transfer'
  | 'recover_business_transfer';

export type OwnershipErrorCategory =
  | 'network'
  | 'config'
  | 'auth'
  | 'operator_required'
  | 'permission'
  | 'phone_mismatch'
  | 'expired'
  | 'cancelled'
  | 'already_accepted'
  | 'pending_exists'
  | 'self_transfer'
  | 'inactive_business'
  | 'ownership_changed'
  | 'validation'
  | 'unknown';

export interface ClassifiedOwnershipError {
  category: OwnershipErrorCategory;
  message: string;
  isTerminalTransferError: boolean;
}

export interface OwnedBusinessPropertyItem {
  propertyId: string;
  name: string;
  city: string | null;
  state: string | null;
  status: PropertyStatus;
}

export interface OwnedBusinessSummary {
  id: string;
  name: string;
  legalName: string | null;
  status: BusinessStatus;
  ownerUserId: string;
  onboardingStatus: string;
  createdAt: string;
  updatedAt: string;
  properties: OwnedBusinessPropertyItem[];
}

export interface OwnershipQueryResponse<T> {
  data: T[] | null;
  error: OwnershipRpcErrorLike | null;
}

export interface OwnershipBusinessAdapter {
  selectOwnedBusinesses(
    ownerUserId: string
  ): Promise<OwnershipQueryResponse<unknown>>;
  selectBusinessPropertyLinks(
    businessIds: readonly string[]
  ): Promise<OwnershipQueryResponse<unknown>>;
  selectOwnedPropertySummaries(
    ownerUserId: string
  ): Promise<OwnershipQueryResponse<unknown>>;
  selectOwnProfileFullName(
    userId: string
  ): Promise<OwnershipQueryResponse<unknown>>;
}

export type OwnershipBusinessAdapterResolverResult =
  | {
      ok: true;
      adapter: OwnershipBusinessAdapter;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export type IncomingTransferLoadStatus =
  | 'unauthenticated'
  | 'loading'
  | 'ready'
  | 'error';

export type AcceptTransferActionStatus =
  | 'idle'
  | 'submitting'
  | 'accepted'
  | 'error';

export interface IncomingTransferSnapshot {
  status: IncomingTransferLoadStatus;
  userId: string | null;
  transfers: readonly PendingOwnershipTransfer[];
  hasPendingTransfer: boolean;
  existingProfileFullName: string | null;
  isProfileFullNameLoaded: boolean;
  loadErrorMessage: string | null;
  loadErrorCategory: OwnershipErrorCategory | null;
  acceptStatus: AcceptTransferActionStatus;
  acceptingTransferId: string | null;
  acceptedResult: AcceptedOwnershipTransfer | null;
  acceptErrorMessage: string | null;
  acceptErrorCategory: OwnershipErrorCategory | null;
  isRefreshing: boolean;
  lastCheckedAt: number | null;
}

export type RefreshPendingTransfersOutcome =
  | {
      ok: true;
      transfers: readonly PendingOwnershipTransfer[];
    }
  | {
      ok: false;
      error: string;
      category: OwnershipErrorCategory;
    };

export type AcceptTransferOutcome =
  | {
      ok: true;
      result: AcceptedOwnershipTransfer;
    }
  | {
      ok: false;
      error: string;
      category: OwnershipErrorCategory;
      isTerminalTransferError: boolean;
    };

export interface OwnershipContextValue extends IncomingTransferSnapshot {
  refreshPendingTransfers: () => Promise<RefreshPendingTransfersOutcome>;
  acceptTransfer: (
    transferId: string,
    ownerFullName?: string | null
  ) => Promise<AcceptTransferOutcome>;
  clearAcceptError: () => void;
  clearAcceptedResult: () => void;
}

export type OutgoingLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type OutgoingMutationStatus = 'idle' | 'initiating' | 'cancelling';

export interface OwnershipActionFeedback {
  tone: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

export interface OutgoingTransferSnapshot {
  loadStatus: OutgoingLoadStatus;
  userId: string | null;
  businesses: readonly OwnedBusinessSummary[];
  selectedBusinessId: string | null;
  selectedBusiness: OwnedBusinessSummary | null;
  recoveryStatus: OutgoingLoadStatus;
  recovery: BusinessOwnershipTransferRecovery | null;
  loadError: string | null;
  recoveryError: string | null;
  mutationStatus: OutgoingMutationStatus;
  mutationError: string | null;
  mutationErrorCategory: OwnershipErrorCategory | null;
  lastCancelled: CancelledOwnershipTransfer | null;
  feedback: OwnershipActionFeedback | null;
  ownershipLost: boolean;
}

export type InitiateTransferOutcome =
  | {
      ok: true;
      transfer: InitiatedOwnershipTransfer;
    }
  | {
      ok: false;
      error: string;
      category: OwnershipErrorCategory;
    };

export type CancelTransferOutcome =
  | {
      ok: true;
      cancelled: CancelledOwnershipTransfer;
    }
  | {
      ok: false;
      error: string;
      category: OwnershipErrorCategory;
    };

