import type {
  AuthenticatedAccountStateKey,
  Json,
} from '@/lib/supabase/types';

import type {
  OnboardingRpcClientLike,
  OwnerOnboardingCompletionResult,
  OwnerOnboardingStatusData,
  ValidatedOwnerOnboardingPayload,
} from './types';

const VALID_ACCOUNT_STATES: ReadonlySet<string> = new Set<AuthenticatedAccountStateKey>([
  'blocked',
  'active_owner',
  'active_warden',
  'incoming_transfer_pending',
  'pending_owner_claim',
  'archived_owner',
  'owner_onboarding_required',
  'warden_inactive',
  'owner_registration_required',
]);

function isJsonObject(value: Json | null): value is { [key: string]: Json | undefined } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
  throw new Error(`Invalid onboarding response field: ${key}`);
}

function readRequiredString(
  obj: { [key: string]: Json | undefined },
  key: string
): string {
  const value = obj[key];
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  throw new Error(`Missing required onboarding response field: ${key}`);
}

function readRequiredBoolean(
  obj: { [key: string]: Json | undefined },
  key: string
): boolean {
  const value = obj[key];
  if (typeof value === 'boolean') {
    return value;
  }
  throw new Error(`Invalid onboarding boolean field: ${key}`);
}

function readOptionalBoolean(
  obj: { [key: string]: Json | undefined },
  key: string,
  fallback: boolean
): boolean {
  const value = obj[key];
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  throw new Error(`Invalid onboarding boolean field: ${key}`);
}

function readRequiredInteger(
  obj: { [key: string]: Json | undefined },
  key: string
): number {
  const value = obj[key];
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  throw new Error(`Invalid onboarding integer field: ${key}`);
}

function readOptionalInteger(
  obj: { [key: string]: Json | undefined },
  key: string,
  fallback: number
): number {
  const value = obj[key];
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  throw new Error(`Invalid onboarding integer field: ${key}`);
}

function readOptionalAccountState(
  obj: { [key: string]: Json | undefined },
  key: string
): AuthenticatedAccountStateKey | null {
  const value = obj[key];
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === 'string' && VALID_ACCOUNT_STATES.has(value)) {
    return value as AuthenticatedAccountStateKey;
  }
  throw new Error(`Invalid onboarding account state field: ${key}`);
}

export function parseOwnerOnboardingStatusPayload(
  raw: Json | null,
  expectedUserId?: string
): OwnerOnboardingStatusData {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid onboarding status response.');
  }

  const userId = readRequiredString(raw, 'user_id');
  if (expectedUserId && userId !== expectedUserId) {
    throw new Error('Authentication required: mismatched user identity.');
  }

  const ownedPropertyCount = readRequiredInteger(raw, 'owned_property_count');
  const onboardingCompleted = readRequiredBoolean(raw, 'onboarding_completed');

  return {
    userId,
    fullName: readOptionalString(raw, 'full_name'),
    phoneE164: readOptionalString(raw, 'phone_e164'),
    onboardingCompleted,
    ownedPropertyCount,
    activeWardenMembershipCount: readRequiredInteger(
      raw,
      'active_warden_membership_count'
    ),
    firstPropertyId: readOptionalString(raw, 'first_property_id'),
    firstPropertyName: readOptionalString(raw, 'first_property_name'),
    hasOwnerRegistration: readOptionalBoolean(
      raw,
      'has_owner_registration',
      ownedPropertyCount > 0 || onboardingCompleted
    ),
    pendingOwnerClaimCount: readOptionalInteger(
      raw,
      'pending_owner_claim_count',
      0
    ),
    isBlocked: readOptionalBoolean(raw, 'is_blocked', false),
    accountState: readOptionalAccountState(raw, 'account_state'),
  };
}

export function parseCompleteOwnerOnboardingPayload(
  raw: Json | null,
  expectedUserId?: string
): OwnerOnboardingCompletionResult {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid onboarding completion response.');
  }

  const userId = readRequiredString(raw, 'user_id');
  if (expectedUserId && userId !== expectedUserId) {
    throw new Error('Authentication required: mismatched user identity.');
  }

  const onboardingCompleted = readRequiredBoolean(raw, 'onboarding_completed');
  if (!onboardingCompleted) {
    throw new Error('Onboarding did not complete.');
  }

  return {
    userId,
    fullName: readRequiredString(raw, 'full_name'),
    propertyId: readRequiredString(raw, 'property_id'),
    propertyName: readRequiredString(raw, 'property_name'),
    city: readRequiredString(raw, 'city'),
    state: readRequiredString(raw, 'state'),
    postalCode: readRequiredString(raw, 'postal_code'),
    countryCode: readRequiredString(raw, 'country_code'),
    currencyCode: readRequiredString(raw, 'currency_code'),
    onboardingCompleted: true,
    idempotentReplay: readRequiredBoolean(raw, 'idempotent_replay'),
  };
}

export async function fetchOwnerOnboardingStatus(
  client: OnboardingRpcClientLike,
  expectedUserId?: string
): Promise<OwnerOnboardingStatusData> {
  const { data, error } = await client.rpc('get_owner_onboarding_status');
  if (error) {
    throw error;
  }

  return parseOwnerOnboardingStatusPayload(data, expectedUserId);
}

export async function submitOwnerOnboardingRpc(
  client: OnboardingRpcClientLike,
  payload: ValidatedOwnerOnboardingPayload,
  idempotencyKey: string,
  expectedUserId?: string
): Promise<OwnerOnboardingCompletionResult> {
  const { data, error } = await client.rpc('complete_owner_onboarding', {
    p_full_name: payload.fullName,
    p_property_name: payload.propertyName,
    p_address_line: payload.addressLine,
    p_locality: payload.locality,
    p_city: payload.city,
    p_state: payload.state,
    p_postal_code: payload.postalCode,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    throw error;
  }

  return parseCompleteOwnerOnboardingPayload(data, expectedUserId);
}
