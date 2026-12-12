import type {
  AuthChangeEvent,
  Session,
  SupportedStorage,
  SupabaseClient,
  User,
} from '@supabase/supabase-js';

import type { Database } from './database.types';

export type {
  AcceptedOwnershipTransferRpcPayload,
  AuthenticatedAccountStateKey,
  AuthenticatedAccountStateRpcPayload,
  BillingCycle,
  BusinessOnboardingStatus,
  BusinessOwnershipTransferRecoveryRpcPayload,
  BusinessStatus,
  CalculateRentPeriodPreviewRow,
  CancelledOwnershipTransferRpcPayload,
  Database,
  FinancialAuditEntityType,
  InitiatedOwnershipTransferRpcPayload,
  Json,
  OperatorManagedBusinessCreateRpcPayload,
  OperatorStatusRpcPayload,
  OwnershipTransferStatus,
  PaymentAllocationSource,
  PaymentAllocationStatus,
  PaymentStatus,
  PendingOwnerOnboardingChannel,
  PendingOwnerRegistrationStatus,
  PendingOwnershipTransferRpcRow,
  PlatformAuditLogRpcRow,
  PreviewAgreementRentScheduleRow,
  PropertyMemberRole,
  PropertyMemberStatus,
  PropertyStaffSummaryRpcRow,
  PropertyStatus,
  PropertyWardenInvitationRpcRow,
  PropertyWardenPermissionRpcRow,
  PropertyWardenRosterRpcRow,
  PublicFunctionName,
  PublicSchema,
  PublicTableName,
  RecommendedAuthDestination,
  RegisterVerifiedOwnerRpcPayload,
  RentAgreementStatus,
  RentBillingPeriodStatus,
  ResolveWardenOnboardingLinkRpcPayload,
  RpcArgs,
  RpcReturn,
  SecurityDepositStatus,
  SecurityDepositTransactionStatus,
  SecurityDepositTransactionType,
  SubscriptionAccessPolicy,
  SubscriptionPaymentMethod,
  SubscriptionPaymentRecorderType,
  SubscriptionPaymentVerificationStatus,
  SubscriptionStatus,
  TableInsert,
  TableRow,
  TableUpdate,
  TenantStatus,
  TenantStayStatus,
  WardenAccessLevel,
  WardenFeatureKey,
  WardenOnboardingLinkStatus,
} from './database.types';

export type TypedSupabaseClient = SupabaseClient<Database>;

export type SupabaseConfigErrorCode =
  | 'MISSING_SUPABASE_URL'
  | 'INVALID_SUPABASE_URL'
  | 'MISSING_SUPABASE_ANON_KEY'
  | 'INVALID_SUPABASE_ANON_KEY'
  | 'DISALLOWED_SERVICE_ROLE_KEY'
  | 'DISALLOWED_SECRET_KEY';

export interface SupabaseEnvIssue {
  code: SupabaseConfigErrorCode;
  variable: 'EXPO_PUBLIC_SUPABASE_URL' | 'EXPO_PUBLIC_SUPABASE_ANON_KEY';
  message: string;
}

export interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
}

export interface RawSupabaseEnv {
  EXPO_PUBLIC_SUPABASE_URL?: string;
  EXPO_PUBLIC_SUPABASE_ANON_KEY?: string;
}

export type SupabaseEnvValidationResult =
  | {
      isValid: true;
      config: SupabaseEnvConfig;
      issues: [];
    }
  | {
      isValid: false;
      config: null;
      issues: SupabaseEnvIssue[];
      message: string;
    };

export type SupabaseClientInitResult =
  | {
      ok: true;
      client: TypedSupabaseClient;
      config: SupabaseEnvConfig;
    }
  | {
      ok: false;
      client: null;
      issues: SupabaseEnvIssue[];
      message: string;
    };

export interface AuthSessionStorageAdapter extends SupportedStorage {
  isServer?: boolean;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SecureStoreDriver {
  isAvailableAsync(): Promise<boolean>;
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface AppStateSubscriptionLike {
  remove(): void;
}

export type NativeAppStateStatus =
  | 'active'
  | 'background'
  | 'inactive'
  | 'unknown'
  | 'extension';

export interface AppStateAdapter {
  currentState: string | null | undefined;
  addEventListener(
    type: 'change',
    listener: (state: NativeAppStateStatus) => void
  ): AppStateSubscriptionLike;
}

export type AuthStateChangeCallback = (
  event: AuthChangeEvent,
  session: Session | null
) => void;

export interface SupabaseAuthAvailability {
  configured: boolean;
  message: string | null;
  issues: SupabaseEnvIssue[];
}

export type { AuthChangeEvent, Session, SupportedStorage, User };

export class SupabaseConfigurationError extends Error {
  public readonly issues: SupabaseEnvIssue[];

  constructor(message: string, issues: SupabaseEnvIssue[]) {
    super(message);
    this.name = 'SupabaseConfigurationError';
    this.issues = issues;
  }
}

export type SecureSessionStorageErrorCode =
  | 'STORAGE_UNAVAILABLE'
  | 'INVALID_KEY'
  | 'STORAGE_READ_FAILED'
  | 'STORAGE_WRITE_FAILED'
  | 'STORAGE_REMOVE_FAILED';

export class SecureSessionStorageError extends Error {
  public readonly code: SecureSessionStorageErrorCode;

  constructor(
    code: SecureSessionStorageErrorCode,
    message: string,
    cause?: unknown
  ) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'SecureSessionStorageError';
    this.code = code;
  }
}
