import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';

export interface AuthActionResult {
  ok: boolean;
  error: string | null;
  normalizedPhone?: string;
}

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
  sendPhoneOtp: (phoneInput: string) => Promise<AuthActionResult>;
  verifyPhoneOtp: (phoneInput: string, tokenInput: string) => Promise<AuthActionResult>;
  resendPhoneOtp: (phoneInput: string) => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
  clearAuthError: () => void;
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
      channel?: 'sms';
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
