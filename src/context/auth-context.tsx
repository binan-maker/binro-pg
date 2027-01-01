import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';

import {
  getWebGoogleAuthRedirectUri,
  isWebGoogleAuthCallbackUrl,
  mapAuthErrorMessage,
  parseOAuthCallbackParams,
} from '@/lib/google-auth';
import { signInWithNativeGoogle, signOutNativeGoogle } from '@/lib/native-google-auth';
import {
  isProfileComplete,
  type OnboardingFormValues,
  type ProfileStatus,
  type UserProfile,
} from '@/lib/onboarding';
import {
  fetchOwnUserProfile,
  saveOwnOnboardingProfile,
  type SaveProfileResult,
} from '@/lib/profile';
import {
  trackAppInitializationStarted,
  trackAppLaunchFailed,
  trackAuthenticationFailed,
  trackAuthenticationSuccess,
  trackSessionCheckStarted,
  trackSessionRestored,
  trackUserSignedOut,
} from '@/lib/launch-analytics';
import { supabase, supabaseConfigError } from '@/lib/supabase';

type CallbackCompletionResult = {
  ok: boolean;
  errorMessage?: string;
};

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  profileStatus: ProfileStatus;
  profileError: string | null;
  isOnboardingComplete: boolean;
  isSavingProfile: boolean;
  isInitialized: boolean;
  isAuthenticating: boolean;
  authError: string | null;
  clearAuthError: () => void;
  refreshProfile: () => Promise<void>;
  saveOnboardingProfile: (values: OnboardingFormValues) => Promise<SaveProfileResult>;
  signInWithGoogle: () => Promise<void>;
  completeOAuthCallback: (callbackUrl: string) => Promise<CallbackCompletionResult>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileStatus, setProfileStatus] = useState<ProfileStatus>('idle');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isInitialized, setIsInitialized] = useState(() => !supabase);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const authInFlightRef = useRef(false);
  const exchangingCodeRef = useRef(false);
  const saveInFlightRef = useRef(false);
  const signOutInFlightRef = useRef(false);
  const logoutPromiseRef = useRef<Promise<void> | null>(null);
  const processedCodesRef = useRef<Set<string>>(new Set());
  const sessionRef = useRef<Session | null>(null);
  const activeUserIdRef = useRef<string | null>(null);
  const profileRequestEpochRef = useRef(0);
  const saveRequestEpochRef = useRef(0);
  const sessionMutationEpochRef = useRef(0);
  const isMountedRef = useRef(true);
  const webUnlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      profileRequestEpochRef.current += 1;
      saveRequestEpochRef.current += 1;
    };
  }, []);

  const resetTransientAuthLocks = useCallback(() => {
    if (webUnlockTimerRef.current) {
      clearTimeout(webUnlockTimerRef.current);
      webUnlockTimerRef.current = null;
    }
    authInFlightRef.current = false;
    exchangingCodeRef.current = false;
    saveInFlightRef.current = false;
    if (isMountedRef.current) {
      setIsAuthenticating(false);
      setIsSavingProfile(false);
    }
  }, []);

  /**
   * Synchronously applies session changes and resets all profile state immediately
   * whenever the active user ID changes or signs out. Leaves profile untouched on
   * silent token refreshes for the same authenticated user.
   */
  const applySession = useCallback((nextSession: Session | null) => {
    const nextUserId = nextSession?.user?.id ?? null;
    const prevUserId = activeUserIdRef.current;

    sessionRef.current = nextSession;
    setSession(nextSession);

    if (nextUserId !== prevUserId) {
      profileRequestEpochRef.current += 1;
      saveRequestEpochRef.current += 1;
      activeUserIdRef.current = nextUserId;
      saveInFlightRef.current = false;
      setIsSavingProfile(false);
      setProfile(null);
      setProfileError(null);
      setProfileStatus(nextUserId ? 'loading' : 'idle');

      if (Platform.OS !== 'web' && supabase) {
        if (nextUserId && AppState.currentState === 'active') {
          supabase.auth.startAutoRefresh();
        } else if (!nextUserId) {
          supabase.auth.stopAutoRefresh();
        }
      }
    }
  }, []);

  const runProfileFetch = useCallback(async (targetUserId: string) => {
    if (!supabase) {
      if (isMountedRef.current && activeUserIdRef.current === targetUserId) {
        setProfile(null);
        setProfileError(supabaseConfigError ?? 'Authentication is not configured yet.');
        setProfileStatus('error');
      }
      return;
    }

    const requestEpoch = ++profileRequestEpochRef.current;
    const result = await fetchOwnUserProfile(supabase, targetUserId);

    // Discard stale responses if component unmounted, user switched, or a newer request started.
    if (
      !isMountedRef.current ||
      requestEpoch !== profileRequestEpochRef.current ||
      activeUserIdRef.current !== targetUserId
    ) {
      return;
    }

    if (!result.ok) {
      setProfile(null);
      setProfileError(result.errorMessage);
      setProfileStatus('error');
      return;
    }

    if (result.profile && result.profile.user_id !== targetUserId) {
      setProfile(null);
      setProfileError('Profile ownership verification failed. Please sign in again.');
      setProfileStatus('error');
      return;
    }

    setProfile(result.profile);
    setProfileError(null);
    setProfileStatus('ready');
  }, []);

  const currentUserId = session?.user?.id ?? null;

  useEffect(() => {
    if (!currentUserId) {
      return;
    }
    let cancelled = false;
    const requestEpoch = ++profileRequestEpochRef.current;

    async function load() {
      if (!supabase) {
        if (!cancelled && isMountedRef.current && activeUserIdRef.current === currentUserId) {
          setProfile(null);
          setProfileError(supabaseConfigError ?? 'Authentication is not configured yet.');
          setProfileStatus('error');
        }
        return;
      }

      const result = await fetchOwnUserProfile(supabase, currentUserId as string);
      if (
        cancelled ||
        !isMountedRef.current ||
        requestEpoch !== profileRequestEpochRef.current ||
        activeUserIdRef.current !== currentUserId
      ) {
        return;
      }

      if (!result.ok) {
        setProfile(null);
        setProfileError(result.errorMessage);
        setProfileStatus('error');
        return;
      }

      if (result.profile && result.profile.user_id !== currentUserId) {
        setProfile(null);
        setProfileError('Profile ownership verification failed. Please sign in again.');
        setProfileStatus('error');
        return;
      }

      setProfile(result.profile);
      setProfileError(null);
      setProfileStatus('ready');
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  const refreshProfile = useCallback(async () => {
    const activeUserId = activeUserIdRef.current;
    if (!activeUserId) {
      return;
    }
    setProfileError(null);
    setProfileStatus('loading');
    await runProfileFetch(activeUserId);
  }, [runProfileFetch]);

  const saveOnboardingProfile = useCallback(
    async (values: OnboardingFormValues): Promise<SaveProfileResult> => {
      if (saveInFlightRef.current) {
        return {
          ok: false,
          errorMessage: 'Saving your profile is already in progress.',
        };
      }

      if (!supabase) {
        return {
          ok: false,
          errorMessage: supabaseConfigError ?? 'Authentication is not configured yet.',
        };
      }

      const expectedUserId = activeUserIdRef.current;
      if (!expectedUserId) {
        return {
          ok: false,
          errorMessage: 'Your sign-in session has expired. Please sign in again.',
        };
      }

      saveInFlightRef.current = true;
      setIsSavingProfile(true);
      const mySaveEpoch = ++saveRequestEpochRef.current;
      const saveEpoch = ++profileRequestEpochRef.current;

      try {
        const result = await saveOwnOnboardingProfile(supabase, expectedUserId, values);

        if (
          !isMountedRef.current ||
          saveEpoch !== profileRequestEpochRef.current ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return {
            ok: false,
            errorMessage: 'Your account changed during submission. Please review and try again.',
          };
        }

        if (!result.ok) {
          return result;
        }

        if (result.profile.user_id !== expectedUserId || !isProfileComplete(result.profile)) {
          return {
            ok: false,
            errorMessage: 'Could not confirm your saved profile. Please try again.',
          };
        }

        setProfile(result.profile);
        setProfileError(null);
        setProfileStatus('ready');
        return result;
      } finally {
        if (mySaveEpoch === saveRequestEpochRef.current) {
          saveInFlightRef.current = false;
          if (isMountedRef.current) {
            setIsSavingProfile(false);
          }
        }
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (webUnlockTimerRef.current) {
        clearTimeout(webUnlockTimerRef.current);
      }
    };
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  /**
   * Completes the web-only PKCE OAuth callback (/auth/callback).
   * Native Android authentication uses Credential Manager + signInWithIdToken directly.
   */
  const completeOAuthCallback = useCallback(
    async (callbackUrl: string): Promise<CallbackCompletionResult> => {
      if (Platform.OS !== 'web') {
        return { ok: false, errorMessage: 'Web callback is not used on native devices.' };
      }

      if (!supabase) {
        const message = supabaseConfigError ?? 'Authentication is not configured yet.';
        setAuthError(message);
        return { ok: false, errorMessage: message };
      }

      if (!isWebGoogleAuthCallbackUrl(callbackUrl)) {
        return { ok: false, errorMessage: 'Invalid sign-in callback URL.' };
      }

      const { code, error, errorDescription } = parseOAuthCallbackParams(callbackUrl);

      if (error) {
        const message = mapAuthErrorMessage(errorDescription ?? error);
        trackAuthenticationFailed('sign_in', 'oauth_callback_error');
        setAuthError(message);
        return { ok: false, errorMessage: message };
      }

      if (!code) {
        const message = mapAuthErrorMessage('missing_code');
        trackAuthenticationFailed('sign_in', 'oauth_missing_code');
        setAuthError(message);
        return { ok: false, errorMessage: message };
      }

      if (processedCodesRef.current.has(code)) {
        return { ok: Boolean(sessionRef.current) };
      }

      processedCodesRef.current.add(code);
      exchangingCodeRef.current = true;
      setIsAuthenticating(true);
      setAuthError(null);

      try {
        const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          const message = mapAuthErrorMessage(exchangeError);
          trackAuthenticationFailed('sign_in', 'oauth_exchange_error');
          setAuthError(message);
          return { ok: false, errorMessage: message };
        }

        if (!data.session) {
          const message = mapAuthErrorMessage('Unable to establish session.');
          trackAuthenticationFailed('sign_in', 'oauth_no_session');
          setAuthError(message);
          return { ok: false, errorMessage: message };
        }

        sessionMutationEpochRef.current += 1;
        applySession(data.session);
        trackAuthenticationSuccess(data.session.user.id, 'google_web');
        setAuthError(null);
        return { ok: true };
      } catch (err) {
        const message = mapAuthErrorMessage(err);
        trackAuthenticationFailed('sign_in', 'oauth_exchange_exception');
        setAuthError(message);
        return { ok: false, errorMessage: message };
      } finally {
        exchangingCodeRef.current = false;
        setIsAuthenticating(false);
        setIsInitialized(true);
      }
    },
    [applySession]
  );

  // Resolve existing persisted session and subscribe to auth state changes.
  useEffect(() => {
    let isMounted = true;

    trackAppInitializationStarted();

    if (!supabase) {
      trackAppLaunchFailed('config', 'supabase_unconfigured');
      return;
    }

    const client = supabase;

    const { data: authListener } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!isMounted) return;
      sessionMutationEpochRef.current += 1;

      if (event === 'SIGNED_OUT') {
        trackUserSignedOut();
        applySession(null);
        // If a user is not already in a deliberate sign-out/re-login flow, reset
        // any stale locks caused by an expired session or rejected token refresh.
        if (!signOutInFlightRef.current) {
          resetTransientAuthLocks();
        }
      } else if (nextSession) {
        applySession(nextSession);
        setAuthError(null);
      } else if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        applySession(null);
      }
    });

    async function restoreInitialSession() {
      const restoreEpoch = sessionMutationEpochRef.current;
      trackSessionCheckStarted();
      try {
        const { data, error } = await client.auth.getSession();
        if (!isMounted || restoreEpoch !== sessionMutationEpochRef.current) return;

        if (error) {
          trackAuthenticationFailed('session_restore', 'session_restore_error');
          applySession(null);
          setAuthError(
            mapAuthErrorMessage(
              error,
              'Your previous session could not be restored. Please sign in again.'
            )
          );
        } else if (data.session?.user?.id) {
          trackSessionRestored(data.session.user.id);
          trackAuthenticationSuccess(data.session.user.id, 'session_restore');
          applySession(data.session);
        } else {
          applySession(null);
        }
      } catch (err) {
        if (!isMounted || restoreEpoch !== sessionMutationEpochRef.current) return;
        trackAuthenticationFailed('session_restore', 'session_restore_exception');
        applySession(null);
        setAuthError(
          mapAuthErrorMessage(err, 'Unable to restore your session. Please sign in again.')
        );
      } finally {
        if (isMounted) {
          setIsInitialized(true);
        }
      }
    }

    void restoreInitialSession();

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
    };
  }, [applySession, resetTransientAuthLocks]);

  // Automatically refresh tokens while the native app is in the foreground with an active session.
  useEffect(() => {
    if (Platform.OS === 'web' || !supabase) {
      return;
    }

    const client = supabase;
    if (AppState.currentState === 'active' && activeUserIdRef.current) {
      client.auth.startAutoRefresh();
    }

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && activeUserIdRef.current) {
        client.auth.startAutoRefresh();
      } else {
        client.auth.stopAutoRefresh();
      }
    });

    return () => {
      subscription.remove();
      client.auth.stopAutoRefresh();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (authInFlightRef.current || exchangingCodeRef.current) {
      return;
    }

    if (!supabase) {
      setAuthError(supabaseConfigError ?? 'Authentication is not configured yet.');
      return;
    }

    authInFlightRef.current = true;
    setIsAuthenticating(true);
    setAuthError(null);

    try {
      // Wait for any in-flight logout cleanup (bounded by timeout) so native
      // Credential Manager clearState / Supabase signOut never race with re-login.
      if (logoutPromiseRef.current) {
        await logoutPromiseRef.current;
      }

      // Web uses Supabase's browser OAuth flow with PKCE (/auth/callback).
      if (Platform.OS === 'web') {
        const redirectTo = getWebGoogleAuthRedirectUri();
        if (!redirectTo) {
          setAuthError('Unable to determine sign-in redirect URL for this environment.');
          authInFlightRef.current = false;
          setIsAuthenticating(false);
          return;
        }

        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo,
            queryParams: {
              prompt: 'select_account',
            },
          },
        });

        if (error) {
          setAuthError(mapAuthErrorMessage(error));
          authInFlightRef.current = false;
          setIsAuthenticating(false);
          return;
        }

        // Release lock safely if the browser did not navigate away.
        if (webUnlockTimerRef.current) {
          clearTimeout(webUnlockTimerRef.current);
        }
        webUnlockTimerRef.current = setTimeout(() => {
          authInFlightRef.current = false;
          setIsAuthenticating(false);
        }, 4000);
        return;
      }

      // Native Android/iOS: genuine Credential Manager account picker + ID token exchange.
      // No Chrome, custom tab, or browser OAuth redirect is ever used on Android.
      const nativeResult = await signInWithNativeGoogle();

      if (nativeResult.status === 'cancelled') {
        setAuthError('Google sign-in was cancelled.');
        return;
      }

      if (nativeResult.status === 'no_account') {
        setAuthError(
          'No Google account is available on this device. Please add a Google account and try again.'
        );
        return;
      }

      if (nativeResult.status === 'error') {
        trackAuthenticationFailed('sign_in', 'native_google_error');
        setAuthError(nativeResult.message);
        return;
      }

      const { data, error } = await supabase.auth.signInWithIdToken({
        provider: 'google',
        token: nativeResult.idToken,
        nonce: nativeResult.rawNonce,
      });

      if (error) {
        trackAuthenticationFailed('sign_in', 'id_token_exchange_error');
        setAuthError(mapAuthErrorMessage(error));
        return;
      }

      if (!data.session) {
        trackAuthenticationFailed('sign_in', 'id_token_no_session');
        setAuthError(mapAuthErrorMessage('Unable to establish session.'));
        return;
      }

      sessionMutationEpochRef.current += 1;
      applySession(data.session);
      trackAuthenticationSuccess(data.session.user.id, 'google_native');
      setAuthError(null);
    } catch (err) {
      trackAuthenticationFailed('sign_in', 'sign_in_exception');
      setAuthError(mapAuthErrorMessage(err));
    } finally {
      if (Platform.OS !== 'web') {
        authInFlightRef.current = false;
        setIsAuthenticating(false);
      }
    }
  }, [applySession]);

  const signOut = useCallback(async () => {
    if (signOutInFlightRef.current && logoutPromiseRef.current) {
      return logoutPromiseRef.current;
    }

    signOutInFlightRef.current = true;
    // Clear active session, profile, and transient auth locks immediately so the
    // Login Screen renders cleanly and every control is immediately interactive.
    sessionMutationEpochRef.current += 1;
    resetTransientAuthLocks();
    trackUserSignedOut();
    applySession(null);
    setAuthError(null);

    const runCleanup = async () => {
      const SIGN_OUT_TIMEOUT_MS = 4000;
      const withTimeout = (task: Promise<unknown>) => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        return Promise.race([
          task.finally(() => {
            if (timer) clearTimeout(timer);
          }),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, SIGN_OUT_TIMEOUT_MS);
          }),
        ]);
      };

      try {
        const tasks: Promise<unknown>[] = [];
        if (Platform.OS !== 'web') {
          tasks.push(signOutNativeGoogle());
        }
        if (supabase) {
          // Use scope: 'local' so Supabase removes the persisted session BEFORE
          // attempting network revocation — guaranteeing offline/5xx/expired-token
          // logouts never leave stale credentials in SecureStore or localStorage.
          tasks.push(supabase.auth.signOut({ scope: 'local' }));
        }
        await withTimeout(Promise.allSettled(tasks));
      } catch {
        // Ensure local session stays cleared even if remote revoke fails offline.
      } finally {
        signOutInFlightRef.current = false;
        logoutPromiseRef.current = null;
        // Only clear session state if no newer sign-in started while cleanup was settling.
        if (isMountedRef.current && activeUserIdRef.current === null) {
          applySession(null);
          setAuthError(null);
        }
      }
    };

    const promise = runCleanup();
    logoutPromiseRef.current = promise;
    return promise;
  }, [applySession, resetTransientAuthLocks]);

  const isOnboardingComplete = useMemo(() => {
    if (!currentUserId || profileStatus !== 'ready' || !profile) {
      return false;
    }
    return profile.user_id === currentUserId && isProfileComplete(profile);
  }, [currentUserId, profileStatus, profile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile: profile && currentUserId && profile.user_id === currentUserId ? profile : null,
      profileStatus,
      profileError,
      isOnboardingComplete,
      isSavingProfile,
      isInitialized,
      isAuthenticating,
      authError,
      clearAuthError,
      refreshProfile,
      saveOnboardingProfile,
      signInWithGoogle,
      completeOAuthCallback,
      signOut,
    }),
    [
      session,
      profile,
      currentUserId,
      profileStatus,
      profileError,
      isOnboardingComplete,
      isSavingProfile,
      isInitialized,
      isAuthenticating,
      authError,
      clearAuthError,
      refreshProfile,
      saveOnboardingProfile,
      signInWithGoogle,
      completeOAuthCallback,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
