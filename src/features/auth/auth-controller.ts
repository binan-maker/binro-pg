import type { AuthChangeEvent, Session } from '@supabase/supabase-js';

import { resolveOtpDeliveryChannel, type OtpDeliveryChannel } from './channel';
import {
  createCooldownDeadline,
  getRemainingCooldownSeconds,
  isCooldownActive,
  OTP_RESEND_COOLDOWN_MS,
} from './cooldown';
import { mapAuthErrorToUserMessage } from './errors';
import { validateOtpCode } from './otp';
import { normalizeIndianPhoneNumber } from './phone';
import type {
  AuthActionResult,
  AuthClientResolverResult,
  AuthStateSnapshot,
  AuthSubscriptionLike,
  SupabaseAuthClientLike,
} from './types';

function isDevDiagnosticsEnabled(): boolean {
  return typeof __DEV__ !== 'undefined' && Boolean(__DEV__);
}

function readAuthErrorDiagnostics(error: unknown): {
  name: string | null;
  code: string | null;
  status: number | null;
} {
  if (!error || typeof error !== 'object') {
    return { name: null, code: null, status: null };
  }
  const name = Reflect.get(error, 'name');
  const code = Reflect.get(error, 'code');
  const status = Reflect.get(error, 'status');
  return {
    name: typeof name === 'string' ? name : null,
    code: typeof code === 'string' ? code : null,
    status: typeof status === 'number' ? status : null,
  };
}

export interface AuthControllerOptions {
  resolveAuthClient: () => AuthClientResolverResult;
  now?: () => number;
  cooldownDurationMs?: number;
  otpChannel?: OtpDeliveryChannel;
}

export interface AuthController {
  getSnapshot(): AuthStateSnapshot;
  subscribe(listener: (snapshot: AuthStateSnapshot) => void): () => void;
  start(): () => void;
  sendPhoneOtp(phoneInput: string): Promise<AuthActionResult>;
  verifyPhoneOtp(phoneInput: string, tokenInput: string): Promise<AuthActionResult>;
  resendPhoneOtp(phoneInput: string): Promise<AuthActionResult>;
  signOut(): Promise<AuthActionResult>;
  clearAuthError(): void;
  dispose(): void;
}

/**
 * Pure, testable authentication state machine and Supabase Auth coordinator.
 *
 * - Relies on the existing Stage 07C singleton client (never triggers a second initialize()).
 * - Performs zero async Supabase operations inside onAuthStateChange callbacks.
 * - Prevents duplicate concurrent OTP send, verify, resend, and sign-out submissions.
 * - Tracks resend cooldown by wall-clock timestamp to survive app backgrounding.
 */
export function createAuthController(
  options: AuthControllerOptions
): AuthController {
  const now = options.now ?? (() => Date.now());
  const cooldownDurationMs =
    options.cooldownDurationMs ?? OTP_RESEND_COOLDOWN_MS;
  const otpChannel = options.otpChannel ?? resolveOtpDeliveryChannel();

  const listeners = new Set<(snapshot: AuthStateSnapshot) => void>();

  let state: AuthStateSnapshot = {
    session: null,
    user: null,
    isLoading: true,
    isAuthenticated: false,
    authError: null,
    resendCooldownEndsAtMs: null,
  };

  let authClient: SupabaseAuthClientLike | null = null;
  let subscription: AuthSubscriptionLike | null = null;
  let started = false;
  let disposed = false;
  let eventEpoch = 0;
  let authOpEpoch = 0;

  let otpSendInFlight = false;
  let otpVerifyInFlight = false;
  let signOutInFlight = false;

  function buildSnapshot(partial: Partial<AuthStateSnapshot>): AuthStateSnapshot {
    const nextSession =
      partial.session !== undefined ? partial.session : state.session;
    const nextUser =
      partial.user !== undefined
        ? partial.user
        : nextSession?.user ?? null;

    return {
      session: nextSession,
      user: nextUser,
      isLoading: partial.isLoading !== undefined ? partial.isLoading : state.isLoading,
      isAuthenticated: Boolean(nextSession && nextUser),
      authError: partial.authError !== undefined ? partial.authError : state.authError,
      resendCooldownEndsAtMs:
        partial.resendCooldownEndsAtMs !== undefined
          ? partial.resendCooldownEndsAtMs
          : state.resendCooldownEndsAtMs,
    };
  }

  function updateState(partial: Partial<AuthStateSnapshot>): void {
    if (disposed) {
      return;
    }
    state = buildSnapshot(partial);
    for (const listener of listeners) {
      listener(state);
    }
  }

  function handleAuthEvent(
    event: AuthChangeEvent,
    nextSession: Session | null
  ): void {
    // Strictly synchronous state transition: never invoke async Supabase methods here.
    if (disposed) {
      return;
    }

    eventEpoch += 1;

    if (isDevDiagnosticsEnabled()) {
      console.info('[BinRo Auth] Auth event', {
        event,
        hasSession: Boolean(nextSession),
        hasAccessToken: Boolean(nextSession?.access_token),
      });
    }

    switch (event) {
      case 'SIGNED_OUT':
        authOpEpoch += 1;
        updateState({
          session: null,
          user: null,
          isLoading: false,
          resendCooldownEndsAtMs: null,
        });
        return;

      case 'INITIAL_SESSION':
        updateState({
          session: nextSession,
          user: nextSession?.user ?? null,
          isLoading: false,
          ...(nextSession ? { authError: null } : {}),
        });
        return;

      case 'SIGNED_IN':
      case 'TOKEN_REFRESHED':
      case 'USER_UPDATED':
      case 'PASSWORD_RECOVERY':
      case 'MFA_CHALLENGE_VERIFIED':
        updateState({
          session: nextSession,
          user: nextSession?.user ?? null,
          isLoading: false,
          authError: null,
        });
        return;

      default:
        updateState({
          session: nextSession,
          user: nextSession?.user ?? null,
          isLoading: false,
        });
    }
  }

  async function hydrateInitialSession(client: SupabaseAuthClientLike): Promise<void> {
    const startEpoch = eventEpoch;

    try {
      const { data, error } = await client.getSession();
      if (disposed) {
        return;
      }

      if (error && isDevDiagnosticsEnabled()) {
        console.warn(
          '[BinRo Auth] Initial session hydration error',
          readAuthErrorDiagnostics(error)
        );
      }

      if (eventEpoch !== startEpoch) {
        if (error && !state.isAuthenticated && !state.authError) {
          updateState({
            isLoading: false,
            authError: mapAuthErrorToUserMessage(error, 'init'),
          });
        } else if (state.isLoading) {
          updateState({ isLoading: false });
        }
        return;
      }

      if (error) {
        updateState({
          session: null,
          user: null,
          isLoading: false,
          authError: mapAuthErrorToUserMessage(error, 'init'),
        });
        return;
      }

      if (isDevDiagnosticsEnabled()) {
        console.info('[BinRo Auth] Initial session hydrated', {
          hasSession: Boolean(data.session),
          hasAccessToken: Boolean(data.session?.access_token),
        });
      }

      updateState({
        session: data.session,
        user: data.session?.user ?? null,
        isLoading: false,
      });
    } catch (error) {
      if (disposed) {
        return;
      }

      if (isDevDiagnosticsEnabled()) {
        console.warn(
          '[BinRo Auth] Initial session hydration threw',
          readAuthErrorDiagnostics(error)
        );
      }

      if (eventEpoch !== startEpoch) {
        if (!state.isAuthenticated) {
          updateState({
            isLoading: false,
            authError: mapAuthErrorToUserMessage(error, 'init'),
          });
        } else if (state.isLoading) {
          updateState({ isLoading: false });
        }
        return;
      }

      updateState({
        session: null,
        user: null,
        isLoading: false,
        authError: mapAuthErrorToUserMessage(error, 'init'),
      });
    }
  }

  function ensureAuthClient(): SupabaseAuthClientLike | null {
    if (authClient) {
      return authClient;
    }

    const resolved = options.resolveAuthClient();
    if (!resolved.ok) {
      updateState({
        isLoading: false,
        authError: mapAuthErrorToUserMessage(
          resolved.error ?? new Error(resolved.message),
          'init'
        ),
      });
      return null;
    }

    authClient = resolved.auth;
    return authClient;
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    authOpEpoch += 1;
    if (subscription) {
      subscription.unsubscribe();
      subscription = null;
    }
    listeners.clear();
  }

  function start(): () => void {
    if (disposed) {
      return () => undefined;
    }

    if (started) {
      return dispose;
    }
    started = true;

    const resolved = options.resolveAuthClient();
    if (!resolved.ok) {
      updateState({
        session: null,
        user: null,
        isLoading: false,
        authError: mapAuthErrorToUserMessage(
          resolved.error ?? new Error(resolved.message),
          'init'
        ),
      });
      return dispose;
    }

    authClient = resolved.auth;

    try {
      const { data } = authClient.onAuthStateChange((event, nextSession) => {
        handleAuthEvent(event, nextSession);
      });
      subscription = data.subscription;
    } catch (error) {
      updateState({
        session: null,
        user: null,
        isLoading: false,
        authError: mapAuthErrorToUserMessage(error, 'init'),
      });
      return dispose;
    }

    void hydrateInitialSession(authClient);
    return dispose;
  }

  async function sendPhoneOtp(phoneInput: string): Promise<AuthActionResult> {
    const normalized = normalizeIndianPhoneNumber(phoneInput);
    if (!normalized.isValid) {
      updateState({ authError: normalized.error });
      return {
        ok: false,
        error: normalized.error,
      };
    }

    if (otpSendInFlight) {
      return {
        ok: false,
        error: 'An OTP request is already in progress.',
        normalizedPhone: normalized.e164,
      };
    }

    const client = ensureAuthClient();
    if (!client) {
      return {
        ok: false,
        error:
          state.authError ??
          'Authentication is not configured in this environment yet.',
        normalizedPhone: normalized.e164,
      };
    }

    otpSendInFlight = true;
    updateState({ authError: null });

    try {
      const { error } = await client.signInWithOtp({
        phone: normalized.e164,
        options: { channel: otpChannel },
      });

      if (error) {
        const message = mapAuthErrorToUserMessage(error, 'send_otp');
        updateState({ authError: message });
        return {
          ok: false,
          error: message,
          normalizedPhone: normalized.e164,
        };
      }

      updateState({
        authError: null,
        resendCooldownEndsAtMs: createCooldownDeadline(now(), cooldownDurationMs),
      });

      return {
        ok: true,
        error: null,
        normalizedPhone: normalized.e164,
      };
    } catch (error) {
      const message = mapAuthErrorToUserMessage(error, 'send_otp');
      updateState({ authError: message });
      return {
        ok: false,
        error: message,
        normalizedPhone: normalized.e164,
      };
    } finally {
      otpSendInFlight = false;
    }
  }

  async function verifyPhoneOtp(
    phoneInput: string,
    tokenInput: string
  ): Promise<AuthActionResult> {
    const normalized = normalizeIndianPhoneNumber(phoneInput);
    if (!normalized.isValid) {
      updateState({ authError: normalized.error });
      return {
        ok: false,
        error: normalized.error,
      };
    }

    const otpCheck = validateOtpCode(tokenInput);
    if (!otpCheck.isValid) {
      updateState({ authError: otpCheck.error });
      return {
        ok: false,
        error: otpCheck.error,
        normalizedPhone: normalized.e164,
      };
    }

    if (otpVerifyInFlight) {
      return {
        ok: false,
        error: 'Verification is already in progress.',
        normalizedPhone: normalized.e164,
      };
    }

    const client = ensureAuthClient();
    if (!client) {
      return {
        ok: false,
        error:
          state.authError ??
          'Authentication is not configured in this environment yet.',
        normalizedPhone: normalized.e164,
      };
    }

    const verifyEpoch = authOpEpoch;
    otpVerifyInFlight = true;
    updateState({ authError: null });

    try {
      const { data, error } = await client.verifyOtp({
        phone: normalized.e164,
        token: otpCheck.token,
        type: 'sms',
      });

      if (disposed || verifyEpoch !== authOpEpoch) {
        return {
          ok: false,
          error: 'Verification was cancelled because the session changed.',
          normalizedPhone: normalized.e164,
        };
      }

      if (error) {
        const message = mapAuthErrorToUserMessage(error, 'verify_otp');
        updateState({ authError: message });
        return {
          ok: false,
          error: message,
          normalizedPhone: normalized.e164,
        };
      }

      // GoTrueClient emits SIGNED_IN via onAuthStateChange and persists the
      // session in SecureStore automatically. Only clear authError/cooldown here;
      // if an injected mock returns a session directly without firing the listener,
      // sync state cleanly without manually writing tokens to storage.
      if (data.session && state.session !== data.session) {
        updateState({
          session: data.session,
          user: data.session.user ?? data.user ?? null,
          isLoading: false,
          authError: null,
          resendCooldownEndsAtMs: null,
        });
      } else {
        updateState({
          authError: null,
          resendCooldownEndsAtMs: null,
        });
      }

      return {
        ok: true,
        error: null,
        normalizedPhone: normalized.e164,
      };
    } catch (error) {
      if (disposed || verifyEpoch !== authOpEpoch) {
        return {
          ok: false,
          error: 'Verification was cancelled because the session changed.',
          normalizedPhone: normalized.e164,
        };
      }

      const message = mapAuthErrorToUserMessage(error, 'verify_otp');
      updateState({ authError: message });
      return {
        ok: false,
        error: message,
        normalizedPhone: normalized.e164,
      };
    } finally {
      otpVerifyInFlight = false;
    }
  }

  async function resendPhoneOtp(phoneInput: string): Promise<AuthActionResult> {
    const normalized = normalizeIndianPhoneNumber(phoneInput);
    if (!normalized.isValid) {
      updateState({ authError: normalized.error });
      return {
        ok: false,
        error: normalized.error,
      };
    }

    const currentNow = now();
    if (isCooldownActive(state.resendCooldownEndsAtMs, currentNow)) {
      const remaining = getRemainingCooldownSeconds(
        state.resendCooldownEndsAtMs,
        currentNow
      );
      const waitMessage = `Please wait ${remaining} seconds before requesting a new OTP.`;
      return {
        ok: false,
        error: waitMessage,
        normalizedPhone: normalized.e164,
      };
    }

    if (otpSendInFlight) {
      return {
        ok: false,
        error: 'An OTP request is already in progress.',
        normalizedPhone: normalized.e164,
      };
    }

    const client = ensureAuthClient();
    if (!client) {
      return {
        ok: false,
        error:
          state.authError ??
          'Authentication is not configured in this environment yet.',
        normalizedPhone: normalized.e164,
      };
    }

    otpSendInFlight = true;
    updateState({ authError: null });

    try {
      const { error } = await client.signInWithOtp({
        phone: normalized.e164,
        options: { channel: otpChannel },
      });

      if (error) {
        const message = mapAuthErrorToUserMessage(error, 'resend_otp');
        updateState({ authError: message });
        return {
          ok: false,
          error: message,
          normalizedPhone: normalized.e164,
        };
      }

      updateState({
        authError: null,
        resendCooldownEndsAtMs: createCooldownDeadline(now(), cooldownDurationMs),
      });

      return {
        ok: true,
        error: null,
        normalizedPhone: normalized.e164,
      };
    } catch (error) {
      const message = mapAuthErrorToUserMessage(error, 'resend_otp');
      updateState({ authError: message });
      return {
        ok: false,
        error: message,
        normalizedPhone: normalized.e164,
      };
    } finally {
      otpSendInFlight = false;
    }
  }

  async function signOut(): Promise<AuthActionResult> {
    if (signOutInFlight) {
      return {
        ok: false,
        error: 'Sign-out is already in progress.',
      };
    }

    const client = ensureAuthClient();
    if (!client) {
      return {
        ok: false,
        error:
          state.authError ??
          'Authentication is not configured in this environment yet.',
      };
    }

    signOutInFlight = true;
    authOpEpoch += 1;
    updateState({ authError: null });

    try {
      const { error } = await client.signOut();
      if (error) {
        const message = mapAuthErrorToUserMessage(error, 'sign_out');
        updateState({ authError: message });
        return {
          ok: false,
          error: message,
        };
      }

      updateState({
        session: null,
        user: null,
        authError: null,
        resendCooldownEndsAtMs: null,
      });

      return {
        ok: true,
        error: null,
      };
    } catch (error) {
      const message = mapAuthErrorToUserMessage(error, 'sign_out');
      updateState({ authError: message });
      return {
        ok: false,
        error: message,
      };
    } finally {
      signOutInFlight = false;
    }
  }

  function clearAuthError(): void {
    if (state.authError !== null) {
      updateState({ authError: null });
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    sendPhoneOtp,
    verifyPhoneOtp,
    resendPhoneOtp,
    signOut,
    clearAuthError,
    dispose,
  };
}
