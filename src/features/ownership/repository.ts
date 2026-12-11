import type {
  BusinessStatus,
  Json,
  OwnershipTransferStatus,
} from '@/lib/supabase/types';

import type {
  AcceptBusinessOwnershipTransferInput,
  AcceptedOwnershipTransfer,
  BusinessOwnershipTransferRecovery,
  CancelBusinessOwnershipTransferInput,
  CancelledOwnershipTransfer,
  CreateOperatorManagedBusinessInput,
  CreatedOperatorManagedBusiness,
  InitiateBusinessOwnershipTransferInput,
  InitiatedOwnershipTransfer,
  ListPendingOwnershipTransfersResponse,
  OperatorStatus,
  OwnershipRpcClientLike,
  PendingOwnershipTransfer,
} from './types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const E164_INDIAN_PHONE_PATTERN = /^\+91[6-9][0-9]{9}$/;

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
  if (typeof value === 'string' && value.trim().length > 0) {
    return value;
  }
  throw new Error(`Missing or invalid ownership field: ${key}`);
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
  throw new Error(`Invalid optional ownership field: ${key}`);
}

function readRequiredUuid(
  obj: { [key: string]: Json | undefined },
  key: string
): string {
  const value = readRequiredString(obj, key);
  if (!UUID_PATTERN.test(value)) {
    throw new Error(`Invalid UUID ownership field: ${key}`);
  }
  return value;
}

function readRequiredIndianPhoneE164(
  obj: { [key: string]: Json | undefined },
  key: string
): string {
  const value = readRequiredString(obj, key);
  if (!E164_INDIAN_PHONE_PATTERN.test(value)) {
    throw new Error(`Invalid E.164 Indian mobile field: ${key}`);
  }
  return value;
}

function readRequiredBoolean(
  obj: { [key: string]: Json | undefined },
  key: string
): boolean {
  const value = obj[key];
  if (typeof value === 'boolean') {
    return value;
  }
  throw new Error(`Invalid boolean ownership field: ${key}`);
}

function readRequiredInteger(
  obj: { [key: string]: Json | undefined },
  key: string,
  minValue: number
): number {
  const value = obj[key];
  if (typeof value === 'number' && Number.isInteger(value) && value >= minValue) {
    return value;
  }
  throw new Error(`Invalid integer ownership field: ${key}`);
}

function readRequiredTimestamp(
  obj: { [key: string]: Json | undefined },
  key: string
): string {
  const value = readRequiredString(obj, key);
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error(`Invalid timestamp ownership field: ${key}`);
  }
  return value;
}

function readOptionalTimestamp(
  obj: { [key: string]: Json | undefined },
  key: string
): string | null {
  const value = readOptionalString(obj, key);
  if (value === null) {
    return null;
  }
  if (!Number.isFinite(Date.parse(value))) {
    throw new Error(`Invalid optional timestamp ownership field: ${key}`);
  }
  return value;
}

function assertNullField(
  obj: { [key: string]: Json | undefined },
  key: string
): void {
  const value = obj[key];
  if (value !== null && value !== undefined) {
    throw new Error(`Expected null ownership field: ${key}`);
  }
}

function readRequiredStringArray(
  obj: { [key: string]: Json | undefined },
  key: string
): string[] {
  const value = obj[key];
  if (!Array.isArray(value)) {
    throw new Error(`Invalid array ownership field: ${key}`);
  }
  return value.map((entry, idx) => {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new Error(`Invalid string array item at ${key}[${idx}]`);
    }
    return entry;
  });
}

function readRequiredUuidArray(
  obj: { [key: string]: Json | undefined },
  key: string
): string[] {
  const value = readRequiredStringArray(obj, key);
  if (value.length === 0) {
    throw new Error(`Expected non-empty UUID array field: ${key}`);
  }
  for (const item of value) {
    if (!UUID_PATTERN.test(item)) {
      throw new Error(`Invalid UUID item in ${key}`);
    }
  }
  return value;
}

function readRequiredBusinessStatus(
  obj: { [key: string]: Json | undefined },
  key: string
): BusinessStatus {
  const value = readRequiredString(obj, key);
  if (
    value === 'pending_owner' ||
    value === 'active' ||
    value === 'suspended' ||
    value === 'archived'
  ) {
    return value;
  }
  throw new Error(`Unexpected business status: ${value}`);
}

function readRequiredOwnershipTransferStatus(
  obj: { [key: string]: Json | undefined },
  key: string
): OwnershipTransferStatus {
  const value = readRequiredString(obj, key);
  if (
    value === 'pending_acceptance' ||
    value === 'accepted' ||
    value === 'cancelled' ||
    value === 'expired'
  ) {
    return value;
  }
  throw new Error(`Unexpected ownership transfer status: ${value}`);
}

export function parseOperatorStatusPayload(raw: Json | null): OperatorStatus {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid operator status response.');
  }

  return {
    isOperator: readRequiredBoolean(raw, 'is_operator'),
  };
}

export function parseCreatedOperatorManagedBusinessPayload(
  raw: Json | null
): CreatedOperatorManagedBusiness {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid create operator-managed business response.');
  }

  const subscriptionStatus = readRequiredString(raw, 'subscription_status');
  if (subscriptionStatus !== 'trial') {
    throw new Error(
      `Unexpected operator-managed subscription status: ${subscriptionStatus}`
    );
  }

  const planCode = readRequiredString(raw, 'plan_code');
  if (planCode !== 'trial_14d') {
    throw new Error(`Unexpected operator-managed plan code: ${planCode}`);
  }

  return {
    businessId: readRequiredUuid(raw, 'business_id'),
    businessName: readRequiredString(raw, 'business_name'),
    legalName: readOptionalString(raw, 'legal_name'),
    propertyId: readRequiredUuid(raw, 'property_id'),
    propertyName: readRequiredString(raw, 'property_name'),
    ownerUserId: readRequiredUuid(raw, 'owner_user_id'),
    subscriptionId: readRequiredUuid(raw, 'subscription_id'),
    subscriptionStatus: 'trial',
    planCode: 'trial_14d',
    trialEndsAt: readRequiredTimestamp(raw, 'trial_ends_at'),
    createdAt: readRequiredTimestamp(raw, 'created_at'),
  };
}

export function parseInitiatedOwnershipTransferPayload(
  raw: Json | null
): InitiatedOwnershipTransfer {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid initiate ownership transfer response.');
  }

  const status = readRequiredString(raw, 'status');
  if (status !== 'pending_acceptance') {
    throw new Error(`Unexpected initiated transfer status: ${status}`);
  }

  return {
    transferId: readRequiredUuid(raw, 'transfer_id'),
    businessId: readRequiredUuid(raw, 'business_id'),
    businessName: readRequiredString(raw, 'business_name'),
    fromOwnerUserId: readRequiredUuid(raw, 'from_owner_user_id'),
    targetOwnerPhoneE164: readRequiredIndianPhoneE164(
      raw,
      'target_owner_phone_e164'
    ),
    targetOwnerName: readOptionalString(raw, 'target_owner_name'),
    propertyCount: readRequiredInteger(raw, 'property_count', 1),
    status: 'pending_acceptance',
    expiresAt: readRequiredTimestamp(raw, 'expires_at'),
  };
}

export function parseCancelledOwnershipTransferPayload(
  raw: Json | null
): CancelledOwnershipTransfer {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid cancel ownership transfer response.');
  }

  const status = readRequiredString(raw, 'status');
  if (status !== 'cancelled') {
    throw new Error(`Unexpected cancelled transfer status: ${status}`);
  }

  return {
    transferId: readRequiredUuid(raw, 'transfer_id'),
    businessId: readRequiredUuid(raw, 'business_id'),
    status: 'cancelled',
    cancelledAt: readRequiredTimestamp(raw, 'cancelled_at'),
  };
}

export function parsePendingOwnershipTransfersPayload(
  raw: ListPendingOwnershipTransfersResponse,
  nowMs?: number
): PendingOwnershipTransfer[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid pending ownership transfers response.');
  }

  const currentMs = nowMs ?? Date.now();
  const transfers: PendingOwnershipTransfer[] = [];

  for (const item of raw) {
    if (!isJsonObject(item)) {
      throw new Error('Invalid pending ownership transfer list item.');
    }

    const status = readRequiredString(item, 'status');
    if (status !== 'pending_acceptance') {
      throw new Error(`Unexpected pending ownership transfer status: ${status}`);
    }

    const expiresAt = readRequiredTimestamp(item, 'expires_at');
    const expiresAtMs = Date.parse(expiresAt);
    const record: PendingOwnershipTransfer = {
      transferId: readRequiredUuid(item, 'transfer_id'),
      businessId: readRequiredUuid(item, 'business_id'),
      businessName: readRequiredString(item, 'business_name'),
      legalName: readOptionalString(item, 'legal_name'),
      targetOwnerName: readOptionalString(item, 'target_owner_name'),
      targetOwnerPhoneE164: readRequiredIndianPhoneE164(
        item,
        'target_owner_phone_e164'
      ),
      status: 'pending_acceptance',
      propertyCount: readRequiredInteger(item, 'property_count', 0),
      propertyNames: readRequiredStringArray(item, 'property_names'),
      expiresAt,
      createdAt: readRequiredTimestamp(item, 'created_at'),
    };

    // Defensive expiry guard: never surface a clock-expired transfer as actionable.
    if (expiresAtMs <= currentMs) {
      continue;
    }

    transfers.push(record);
  }

  return transfers;
}

export function parseAcceptedOwnershipTransferPayload(
  raw: Json | null
): AcceptedOwnershipTransfer {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid accept ownership transfer response.');
  }

  const status = readRequiredString(raw, 'status');
  if (status !== 'accepted') {
    throw new Error(`Unexpected accepted transfer status: ${status}`);
  }

  const propertyIds = readRequiredUuidArray(raw, 'property_ids');
  const firstPropertyId = readRequiredUuid(raw, 'first_property_id');
  if (!propertyIds.includes(firstPropertyId)) {
    throw new Error(
      'Accepted ownership transfer first_property_id must be included in property_ids.'
    );
  }

  return {
    transferId: readRequiredUuid(raw, 'transfer_id'),
    businessId: readRequiredUuid(raw, 'business_id'),
    businessName: readRequiredString(raw, 'business_name'),
    previousOwnerUserId: readRequiredUuid(raw, 'previous_owner_user_id'),
    ownerUserId: readRequiredUuid(raw, 'owner_user_id'),
    propertyIds,
    firstPropertyId,
    revokedWardenMembershipCount: readRequiredInteger(
      raw,
      'revoked_warden_membership_count',
      0
    ),
    status: 'accepted',
    acceptedAt: readRequiredTimestamp(raw, 'accepted_at'),
  };
}

export function parseBusinessOwnershipTransferRecoveryPayload(
  raw: Json | null,
  nowMs?: number
): BusinessOwnershipTransferRecovery {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid business ownership transfer recovery response.');
  }

  const hasTransfer = readRequiredBoolean(raw, 'has_transfer');
  const businessId = readRequiredUuid(raw, 'business_id');
  const businessName = readRequiredString(raw, 'business_name');
  const businessStatus = readRequiredBusinessStatus(raw, 'business_status');
  const propertyCount = readRequiredInteger(raw, 'property_count', 0);
  const rawActionablePending = readRequiredBoolean(
    raw,
    'is_actionable_pending'
  );
  const rawIsExpired = readRequiredBoolean(raw, 'is_expired');
  const rawCanCancel = readRequiredBoolean(raw, 'can_cancel');

  if (!hasTransfer) {
    if (rawActionablePending || rawIsExpired || rawCanCancel) {
      throw new Error(
        'Contradictory transfer flags on empty business ownership transfer payload.'
      );
    }

    assertNullField(raw, 'transfer_id');
    assertNullField(raw, 'status');
    assertNullField(raw, 'target_owner_phone_e164');
    assertNullField(raw, 'target_owner_name');
    assertNullField(raw, 'reason');
    assertNullField(raw, 'expires_at');
    assertNullField(raw, 'accepted_at');
    assertNullField(raw, 'cancelled_at');
    assertNullField(raw, 'created_at');
    assertNullField(raw, 'updated_at');

    return {
      hasTransfer: false,
      businessId,
      businessName,
      businessStatus,
      propertyCount,
      transferId: null,
      status: null,
      isActionablePending: false,
      isExpired: false,
      canCancel: false,
      targetOwnerPhoneE164: null,
      targetOwnerName: null,
      reason: null,
      expiresAt: null,
      acceptedAt: null,
      cancelledAt: null,
      createdAt: null,
      updatedAt: null,
    };
  }

  const rawStatus = readRequiredOwnershipTransferStatus(raw, 'status');
  const expiresAt = readRequiredTimestamp(raw, 'expires_at');
  const acceptedAt = readOptionalTimestamp(raw, 'accepted_at');
  const cancelledAt = readOptionalTimestamp(raw, 'cancelled_at');
  const createdAt = readRequiredTimestamp(raw, 'created_at');
  const updatedAt = readRequiredTimestamp(raw, 'updated_at');

  if (rawStatus === 'accepted' && acceptedAt === null) {
    throw new Error('Accepted ownership transfer recovery requires accepted_at.');
  }
  if (rawStatus === 'cancelled' && cancelledAt === null) {
    throw new Error(
      'Cancelled ownership transfer recovery requires cancelled_at.'
    );
  }

  const currentMs = nowMs ?? Date.now();
  const isClockExpired = Date.parse(expiresAt) <= currentMs;
  const effectiveStatus: OwnershipTransferStatus =
    rawStatus === 'pending_acceptance' && (rawIsExpired || isClockExpired)
      ? 'expired'
      : rawStatus;

  const isExpired = effectiveStatus === 'expired';
  const isActionablePending =
    effectiveStatus === 'pending_acceptance' &&
    businessStatus === 'active' &&
    rawActionablePending;
  const canCancel =
    effectiveStatus === 'pending_acceptance' && rawCanCancel;

  return {
    hasTransfer: true,
    businessId,
    businessName,
    businessStatus,
    propertyCount,
    transferId: readRequiredUuid(raw, 'transfer_id'),
    status: effectiveStatus,
    isActionablePending,
    isExpired,
    canCancel,
    targetOwnerPhoneE164: readRequiredIndianPhoneE164(
      raw,
      'target_owner_phone_e164'
    ),
    targetOwnerName: readOptionalString(raw, 'target_owner_name'),
    reason: readOptionalString(raw, 'reason'),
    expiresAt,
    acceptedAt,
    cancelledAt,
    createdAt,
    updatedAt,
  };
}

export async function fetchMyOperatorStatusRpc(
  client: OwnershipRpcClientLike
): Promise<OperatorStatus> {
  const { data, error } = await client.rpc('get_my_operator_status');
  if (error) {
    throw error;
  }
  return parseOperatorStatusPayload(data);
}

export async function createOperatorManagedBusinessRpc(
  client: OwnershipRpcClientLike,
  input: CreateOperatorManagedBusinessInput
): Promise<CreatedOperatorManagedBusiness> {
  const { data, error } = await client.rpc('create_operator_managed_business', {
    p_business_name: input.businessName,
    p_property_name: input.propertyName,
    p_address_line: input.addressLine,
    p_city: input.city,
    p_state: input.state,
    p_postal_code: input.postalCode,
    p_locality: input.locality ?? null,
    p_legal_name: input.legalName ?? null,
    p_operator_full_name: input.operatorFullName ?? null,
  });

  if (error) {
    throw error;
  }

  return parseCreatedOperatorManagedBusinessPayload(data);
}

export async function initiateBusinessOwnershipTransferRpc(
  client: OwnershipRpcClientLike,
  input: InitiateBusinessOwnershipTransferInput
): Promise<InitiatedOwnershipTransfer> {
  const args =
    input.expiresInDays !== undefined
      ? {
          p_business_id: input.businessId,
          p_target_owner_phone: input.targetOwnerPhone,
          p_target_owner_name: input.targetOwnerName ?? null,
          p_expires_in_days: input.expiresInDays,
        }
      : {
          p_business_id: input.businessId,
          p_target_owner_phone: input.targetOwnerPhone,
          p_target_owner_name: input.targetOwnerName ?? null,
        };

  const { data, error } = await client.rpc(
    'initiate_business_ownership_transfer',
    args
  );

  if (error) {
    throw error;
  }

  return parseInitiatedOwnershipTransferPayload(data);
}

export async function cancelBusinessOwnershipTransferRpc(
  client: OwnershipRpcClientLike,
  input: CancelBusinessOwnershipTransferInput
): Promise<CancelledOwnershipTransfer> {
  const { data, error } = await client.rpc(
    'cancel_business_ownership_transfer',
    {
      p_transfer_id: input.transferId,
      p_reason: input.reason ?? null,
    }
  );

  if (error) {
    throw error;
  }

  return parseCancelledOwnershipTransferPayload(data);
}

export async function fetchMyPendingOwnershipTransfersRpc(
  client: OwnershipRpcClientLike,
  nowMs?: number
): Promise<PendingOwnershipTransfer[]> {
  const { data, error } = await client.rpc(
    'get_my_pending_ownership_transfers'
  );

  if (error) {
    throw error;
  }

  return parsePendingOwnershipTransfersPayload(data, nowMs);
}

export async function acceptBusinessOwnershipTransferRpc(
  client: OwnershipRpcClientLike,
  input: AcceptBusinessOwnershipTransferInput
): Promise<AcceptedOwnershipTransfer> {
  const { data, error } = await client.rpc(
    'accept_business_ownership_transfer',
    {
      p_transfer_id: input.transferId,
      p_owner_full_name: input.ownerFullName ?? null,
    }
  );

  if (error) {
    throw error;
  }

  return parseAcceptedOwnershipTransferPayload(data);
}

export async function fetchMyBusinessOwnershipTransferRpc(
  client: OwnershipRpcClientLike,
  businessId: string,
  nowMs?: number
): Promise<BusinessOwnershipTransferRecovery> {
  const { data, error } = await client.rpc(
    'get_my_business_ownership_transfer',
    {
      p_business_id: businessId,
    }
  );

  if (error) {
    throw error;
  }

  return parseBusinessOwnershipTransferRecoveryPayload(data, nowMs);
}
