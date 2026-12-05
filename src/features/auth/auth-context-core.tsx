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

import {
  createAuthController,
  type AuthController,
} from './auth-controller';
import type {
  AuthActionResult,
  AuthClientResolverResult,
  AuthContextValue,
  AuthStateSnapshot,
} from './types';

export const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderBaseProps {
  children?: ReactNode;
  resolveAuthClient: () => AuthClientResolverResult;
  now?: () => number;
  cooldownDurationMs?: number;
}

const INITIAL_SNAPSHOT: AuthStateSnapshot = {
  session: null,
  user: null,
  isLoading: true,
  isAuthenticated: false,
  authError: null,
  resendCooldownEndsAtMs: null,
};

/**
 * Pure React Auth Context Provider implementation decoupled from direct
 * native runtime bindings so it can be reused across app runtime and tests.
 */
export function AuthProviderBase({
  children,
  resolveAuthClient,
  now,
  cooldownDurationMs,
}: AuthProviderBaseProps) {
  const controllerRef = useRef<AuthController | null>(null);
  const [snapshot, setSnapshot] = useState<AuthStateSnapshot>(INITIAL_SNAPSHOT);

  useEffect(() => {
    const controller = createAuthController({
      resolveAuthClient,
      now,
      cooldownDurationMs,
    });
    controllerRef.current = controller;

    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });
    const stopController = controller.start();

    return () => {
      unsubscribe();
      stopController();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [resolveAuthClient, now, cooldownDurationMs]);

  const sendPhoneOtp = useCallback(
    async (phoneInput: string): Promise<AuthActionResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Authentication is still initializing. Please try again.',
        };
      }
      return controller.sendPhoneOtp(phoneInput);
    },
    []
  );

  const verifyPhoneOtp = useCallback(
    async (phoneInput: string, tokenInput: string): Promise<AuthActionResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Authentication is still initializing. Please try again.',
        };
      }
      return controller.verifyPhoneOtp(phoneInput, tokenInput);
    },
    []
  );

  const resendPhoneOtp = useCallback(
    async (phoneInput: string): Promise<AuthActionResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Authentication is still initializing. Please try again.',
        };
      }
      return controller.resendPhoneOtp(phoneInput);
    },
    []
  );

  const signOut = useCallback(async (): Promise<AuthActionResult> => {
    const controller = controllerRef.current;
    if (!controller) {
      return {
        ok: false,
        error: 'Authentication is still initializing. Please try again.',
      };
    }
    return controller.signOut();
  }, []);

  const clearAuthError = useCallback(() => {
    controllerRef.current?.clearAuthError();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session: snapshot.session,
      user: snapshot.user,
      isLoading: snapshot.isLoading,
      isAuthenticated: snapshot.isAuthenticated,
      authError: snapshot.authError,
      resendCooldownEndsAtMs: snapshot.resendCooldownEndsAtMs,
      sendPhoneOtp,
      verifyPhoneOtp,
      resendPhoneOtp,
      signOut,
      clearAuthError,
    }),
    [
      snapshot,
      sendPhoneOtp,
      verifyPhoneOtp,
      resendPhoneOtp,
      signOut,
      clearAuthError,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
