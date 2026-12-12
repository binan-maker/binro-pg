import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';

import type {
  AuthAccountClientResolverResult,
  AuthenticatedAccountStateData,
  RegisterVerifiedOwnerOutcome,
} from './account';
import type { OtpDeliveryChannel } from './channel';
import type {
  RecordPreAuthConsentInput,
  RecordPreAuthConsentOutcome,
} from './consent';

export type AuthFlowOrigin = 'login' | 'signup' | 'invite';

export interface AuthFlowDraft {
  origin: AuthFlowOrigin;
  phoneDigits: string;
  phoneE164: string;
  ownerFullName: string;
  consentAccepted: boolean;
  preVerified?: boolean;
  noticeMessage?: string | null;
}

export interface AuthActionResult {
  ok: boolean;
  error: string | null;
  normalizedPhone?: string;
}

export type FetchAccountStateActionResult =
  | {
      ok: true;
      state: AuthenticatedAccountStateData;
    }
  | {
      ok: false;
      error: string;
    };

export type RegisterOwnerActionResult =
  | {
      ok: true;
      outcome: RegisterVerifiedOwnerOutcome;
    }
  | {
      ok: false;
      error: string;
    };

export interface AuthStateSnapshot {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  authError: string | null;
  resendCooldownEndsAtMs: number | null;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  authError: string | null;
  resendCooldownEndsAtMs: number | null;
  otpDeliveryChannel: OtpDeliveryChannel;
  authFlowDraft: AuthFlowDraft | null;
  pendingSignupFullName: string | null;
  isPostOtpResolving: boolean;
  setAuthFlowDraft: (draft: AuthFlowDraft | null) => void;
  clearPendingSignupFullName: () => void;
  beginPostOtpResolution: () => void;
  endPostOtpResolution: () => void;
  sendPhoneOtp: (phoneInput: string) => Promise<AuthActionResult>;
  verifyPhoneOtp: (phoneInput: string, tokenInput: string) => Promise<AuthActionResult>;
  resendPhoneOtp: (phoneInput: string) => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
  clearAuthError: () => void;
  recordPreAuthConsent: (
    input: RecordPreAuthConsentInput
  ) => Promise<RecordPreAuthConsentOutcome>;
  clearPendingConsent: () => void;
  fetchAuthenticatedAccountState: () => Promise<FetchAccountStateActionResult>;
  registerVerifiedOwner: (fullName: string) => Promise<RegisterOwnerActionResult>;
}

export interface AuthSubscriptionLike {
  unsubscribe(): void;
}

export interface AuthResultErrorLike {
  message?: string;
  name?: string;
  status?: number;
  code?: string;
}

export interface SupabaseAuthClientLike {
  getSession(): Promise<{
    data: { session: Session | null };
    error: AuthResultErrorLike | null;
  }>;
  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: Session | null) => void
  ): {
    data: { subscription: AuthSubscriptionLike };
  };
  signInWithOtp(credentials: {
    phone: string;
    options?: {
      channel?: OtpDeliveryChannel;
    };
  }): Promise<{
    data: { user: User | null; session: Session | null; messageId?: string | null } | null;
    error: AuthResultErrorLike | null;
  }>;
  verifyOtp(params: {
    phone: string;
    token: string;
    type: 'sms';
  }): Promise<{
    data: { user: User | null; session: Session | null };
    error: AuthResultErrorLike | null;
  }>;
  signOut(): Promise<{
    error: AuthResultErrorLike | null;
  }>;
}

export type AuthClientResolverResult =
  | {
      ok: true;
      auth: SupabaseAuthClientLike;
    }
  | {
      ok: false;
      error: unknown;
      message: string;
    };

export type { AuthAccountClientResolverResult };
