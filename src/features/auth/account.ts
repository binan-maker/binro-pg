import type {
  AuthenticatedAccountStateKey,
  Json,
  RecommendedAuthDestination,
  RpcArgs,
} from '@/lib/supabase/types';

export interface AuthenticatedAccountStateData {
  userId: string;
  phoneE164: string | null;
  phoneConfirmed: boolean;
  fullName: string | null;
  hasOwnerRegistration: boolean;
  ownedActivePropertyCount: number;
  ownedArchivedPropertyCount: number;
  activeWardenMembershipCount: number;
  inactiveWardenMembershipCount: number;
  pendingIncomingTransferCount: number;
  pendingOwnerClaimCount: number;
  isBlocked: boolean;
  canAccessDashboard: boolean;
  accountState: AuthenticatedAccountStateKey;
  recommendedDestination: RecommendedAuthDestination;
}

export interface RegisterVerifiedOwnerOutcome {
  status: 'registered' | 'already_registered' | 'pending_owner_claim';
  alreadyRegistered: boolean;
  existingRole: 'owner' | 'warden' | 'pending_owner' | null;
  userId: string;
  phoneE164: string;
  fullName: string | null;
  hasOwnerRegistration: boolean;
  onboardingCompleted: boolean;
  canAccessDashboard: boolean;
  accountState: AuthenticatedAccountStateKey;
  recommendedDestination: RecommendedAuthDestination;
}

export interface AuthAccountRpcErrorLike {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface AuthAccountRpcResultLike {
  data: Json | null;
  error: AuthAccountRpcErrorLike | null;
}

export interface AuthAccountRpcClientLike {
  rpc(fn: 'get_authenticated_account_state'): PromiseLike<AuthAccountRpcResultLike>;
  rpc(
    fn: 'register_verified_owner',
    args: RpcArgs<'register_verified_owner'>
  ): PromiseLike<AuthAccountRpcResultLike>;
}

export type AuthAccountClientResolverResult =
  | {
      ok: true;
      client: AuthAccountRpcClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

const VALID_ACCOUNT_STATES: ReadonlySet<AuthenticatedAccountStateKey> = new Set([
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

const VALID_DESTINATIONS: ReadonlySet<RecommendedAuthDestination> = new Set([
  '/',
  '/onboarding',
  '/sign-up',
  '/ownership-transfer',
  '/no-access',
]);

function isJsonObject(value: Json | null): value is { [key: string]: Json | undefined } {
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
  throw new Error(`Missing required account field: ${key}`);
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
  throw new Error(`Invalid optional account field: ${key}`);
}

function readRequiredBoolean(
  obj: { [key: string]: Json | undefined },
  key: string
): boolean {
  const value = obj[key];
  if (typeof value === 'boolean') {
    return value;
  }
  throw new Error(`Invalid boolean account field: ${key}`);
}

function readRequiredInteger(
  obj: { [key: string]: Json | undefined },
  key: string
): number {
  const value = obj[key];
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  throw new Error(`Invalid integer account field: ${key}`);
}

function readAccountStateKey(value: Json | undefined): AuthenticatedAccountStateKey {
  if (typeof value === 'string') {
    for (const candidate of VALID_ACCOUNT_STATES) {
      if (candidate === value) {
        return candidate;
      }
    }
  }
  throw new Error('Invalid account_state value in account response.');
}

function readDestination(value: Json | undefined): RecommendedAuthDestination {
  if (typeof value === 'string') {
    for (const candidate of VALID_DESTINATIONS) {
      if (candidate === value) {
        return candidate;
      }
    }
  }
  throw new Error('Invalid recommended_destination value in account response.');
}

export function parseAuthenticatedAccountStatePayload(
  raw: Json | null,
  expectedUserId?: string
): AuthenticatedAccountStateData {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid authenticated account state response.');
  }

  const userId = readRequiredString(raw, 'user_id');
  if (expectedUserId && userId !== expectedUserId) {
    throw new Error('Authentication required: mismatched user identity.');
  }

  return {
    userId,
    phoneE164: readOptionalString(raw, 'phone_e164'),
    phoneConfirmed: readRequiredBoolean(raw, 'phone_confirmed'),
    fullName: readOptionalString(raw, 'full_name'),
    hasOwnerRegistration: readRequiredBoolean(raw, 'has_owner_registration'),
    ownedActivePropertyCount: readRequiredInteger(
      raw,
      'owned_active_property_count'
    ),
    ownedArchivedPropertyCount: readRequiredInteger(
      raw,
      'owned_archived_property_count'
    ),
    activeWardenMembershipCount: readRequiredInteger(
      raw,
      'active_warden_membership_count'
    ),
    inactiveWardenMembershipCount: readRequiredInteger(
      raw,
      'inactive_warden_membership_count'
    ),
    pendingIncomingTransferCount: readRequiredInteger(
      raw,
      'pending_incoming_transfer_count'
    ),
    pendingOwnerClaimCount: readRequiredInteger(
      raw,
      'pending_owner_claim_count'
    ),
    isBlocked: readRequiredBoolean(raw, 'is_blocked'),
    canAccessDashboard: readRequiredBoolean(raw, 'can_access_dashboard'),
    accountState: readAccountStateKey(raw.account_state),
    recommendedDestination: readDestination(raw.recommended_destination),
  };
}

export function parseRegisterVerifiedOwnerPayload(
  raw: Json | null,
  expectedUserId?: string
): RegisterVerifiedOwnerOutcome {
  if (!isJsonObject(raw)) {
    throw new Error('Invalid owner registration response.');
  }

  const userId = readRequiredString(raw, 'user_id');
  if (expectedUserId && userId !== expectedUserId) {
    throw new Error('Authentication required: mismatched user identity.');
  }

  const rawStatus = readRequiredString(raw, 'status');
  const status: RegisterVerifiedOwnerOutcome['status'] =
    rawStatus === 'registered'
      ? 'registered'
      : rawStatus === 'already_registered'
        ? 'already_registered'
        : rawStatus === 'pending_owner_claim'
          ? 'pending_owner_claim'
          : (() => {
              throw new Error(`Unexpected owner registration status: ${rawStatus}`);
            })();

  const rawRole = readOptionalString(raw, 'existing_role');
  const existingRole: RegisterVerifiedOwnerOutcome['existingRole'] =
    rawRole === null
      ? null
      : rawRole === 'owner'
        ? 'owner'
        : rawRole === 'warden'
          ? 'warden'
          : rawRole === 'pending_owner'
            ? 'pending_owner'
            : (() => {
                throw new Error(`Unexpected existing_role value: ${rawRole}`);
              })();

  return {
    status,
    alreadyRegistered: readRequiredBoolean(raw, 'already_registered'),
    existingRole,
    userId,
    phoneE164: readRequiredString(raw, 'phone_e164'),
    fullName: readOptionalString(raw, 'full_name'),
    hasOwnerRegistration: readRequiredBoolean(raw, 'has_owner_registration'),
    onboardingCompleted: readRequiredBoolean(raw, 'onboarding_completed'),
    canAccessDashboard: readRequiredBoolean(raw, 'can_access_dashboard'),
    accountState: readAccountStateKey(raw.account_state),
    recommendedDestination: readDestination(raw.recommended_destination),
  };
}

export function mapAuthAccountRpcError(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const maybeMessage = Reflect.get(error, 'message');
    const maybeCode = Reflect.get(error, 'code');
    const msg = typeof maybeMessage === 'string' ? maybeMessage.toLowerCase() : '';
    const code = typeof maybeCode === 'string' ? maybeCode.toUpperCase() : '';

    if (
      msg.includes('network request failed') ||
      msg.includes('failed to fetch') ||
      msg.includes('fetch failed') ||
      msg.includes('timeout')
    ) {
      return 'Unable to reach BinRo PG right now. Check your internet connection and try again.';
    }

    if (code === 'PGRST202' || code === '42883') {
      return 'Account verification service is unavailable. Please try again later.';
    }

    if (msg.includes('owner full_name') || code === '23514') {
      return 'Please enter a valid owner full name (at least 2 characters).';
    }

    if (
      code === '42501' ||
      msg.includes('authentication required') ||
      msg.includes('verified indian mobile')
    ) {
      return 'Your mobile verification session could not be confirmed. Please sign in again.';
    }
  }

  return 'Unable to verify your BinRo PG account right now. Please try again.';
}

export async function fetchAuthenticatedAccountStateRpc(
  client: AuthAccountRpcClientLike,
  expectedUserId?: string
): Promise<AuthenticatedAccountStateData> {
  const { data, error } = await client.rpc('get_authenticated_account_state');
  if (error) {
    throw error;
  }

  return parseAuthenticatedAccountStatePayload(data, expectedUserId);
}

export async function registerVerifiedOwnerRpc(
  client: AuthAccountRpcClientLike,
  fullName: string,
  expectedUserId?: string
): Promise<RegisterVerifiedOwnerOutcome> {
  const cleanedName = fullName.trim().replace(/\s+/g, ' ').slice(0, 120);
  const { data, error } = await client.rpc('register_verified_owner', {
    p_full_name: cleanedName,
  });
  if (error) {
    throw error;
  }

  return parseRegisterVerifiedOwnerPayload(data, expectedUserId);
}
