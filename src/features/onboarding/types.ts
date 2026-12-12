import type {
  AuthenticatedAccountStateKey,
  Json,
  RpcArgs,
} from '@/lib/supabase/types';

export type OnboardingResolutionStatus =
  | 'unauthenticated'
  | 'loading'
  | 'incomplete'
  | 'completed'
  | 'network_error'
  | 'config_error';

export type OnboardingErrorCategory =
  | 'network'
  | 'config'
  | 'validation'
  | 'already_completed'
  | 'auth'
  | 'unknown';

export interface OwnerOnboardingStatusData {
  userId: string;
  fullName: string | null;
  phoneE164: string | null;
  onboardingCompleted: boolean;
  ownedPropertyCount: number;
  activeWardenMembershipCount: number;
  firstPropertyId: string | null;
  firstPropertyName: string | null;
  hasOwnerRegistration: boolean;
  pendingOwnerClaimCount: number;
  isBlocked: boolean;
  accountState: AuthenticatedAccountStateKey | null;
}

export interface OwnerOnboardingFormInput {
  fullName: string;
  propertyName: string;
  addressLine: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface ValidatedOwnerOnboardingPayload {
  fullName: string;
  propertyName: string;
  addressLine: string;
  locality: string | null;
  city: string;
  state: string;
  postalCode: string;
}

export type OwnerOnboardingFormErrors = Partial<
  Record<keyof OwnerOnboardingFormInput, string>
>;

export interface OwnerOnboardingCompletionResult {
  userId: string;
  fullName: string;
  propertyId: string;
  propertyName: string;
  city: string;
  state: string;
  postalCode: string;
  countryCode: string;
  currencyCode: string;
  onboardingCompleted: boolean;
  idempotentReplay: boolean;
}

export interface OnboardingActionResult {
  ok: boolean;
  error: string | null;
  errorCategory?: OnboardingErrorCategory;
  fieldErrors?: OwnerOnboardingFormErrors;
  result?: OwnerOnboardingCompletionResult;
}

export interface OnboardingSnapshot {
  status: OnboardingResolutionStatus;
  checkedUserId: string | null;
  data: OwnerOnboardingStatusData | null;
  errorMessage: string | null;
  isSubmitting: boolean;
  completionResult: OwnerOnboardingCompletionResult | null;
}

export interface OnboardingContextValue extends OnboardingSnapshot {
  refreshStatus: () => Promise<void>;
  submitOnboarding: (input: OwnerOnboardingFormInput) => Promise<OnboardingActionResult>;
  clearError: () => void;
}

export interface OnboardingRpcErrorLike {
  message?: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface OnboardingRpcResultLike {
  data: Json | null;
  error: OnboardingRpcErrorLike | null;
}

export interface OnboardingRpcClientLike {
  rpc(
    fn: 'get_owner_onboarding_status'
  ): PromiseLike<OnboardingRpcResultLike>;
  rpc(
    fn: 'complete_owner_onboarding',
    args: RpcArgs<'complete_owner_onboarding'>
  ): PromiseLike<OnboardingRpcResultLike>;
}

export type OnboardingClientResolverResult =
  | {
      ok: true;
      client: OnboardingRpcClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };
