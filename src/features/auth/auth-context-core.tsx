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
  fetchAuthenticatedAccountStateRpc,
  mapAuthAccountRpcError,
  registerVerifiedOwnerRpc,
  type AuthAccountClientResolverResult,
} from './account';
import {
  createAuthController,
  type AuthController,
} from './auth-controller';
import {
  resolveOtpDeliveryChannel,
  type OtpDeliveryChannel,
} from './channel';
import {
  createConsentCoordinator,
  type ConsentClientResolverResult,
  type ConsentCoordinator,
  type RecordPreAuthConsentInput,
  type RecordPreAuthConsentOutcome,
} from './consent';
import { normalizeIndianPhoneNumber } from './phone';
import type {
  AuthActionResult,
  AuthClientResolverResult,
  AuthContextValue,
  AuthFlowDraft,
  AuthStateSnapshot,
  FetchAccountStateActionResult,
  RegisterOwnerActionResult,
} from './types';

export const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderBaseProps {
  children?: ReactNode;
  resolveAuthClient: () => AuthClientResolverResult;
  resolveConsentClient?: () => ConsentClientResolverResult;
  resolveAccountClient?: () => AuthAccountClientResolverResult;
  otpChannel?: OtpDeliveryChannel;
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

const UNCONFIGURED_CONSENT_RESOLVER = (): ConsentClientResolverResult => ({
  ok: false,
  error: new Error('Consent RPC client is not configured.'),
  message: 'Consent RPC client is not configured.',
});

const UNCONFIGURED_ACCOUNT_RESOLVER = (): AuthAccountClientResolverResult => ({
  ok: false,
  error: new Error('Account RPC client is not configured.'),
  message: 'Account RPC client is not configured.',
});

/**
 * Pure React Auth Context Provider implementation decoupled from direct
 * native runtime bindings so it can be reused across app runtime and tests.
 */
export function AuthProviderBase({
  children,
  resolveAuthClient,
  resolveConsentClient,
  resolveAccountClient,
  otpChannel,
  now,
  cooldownDurationMs,
}: AuthProviderBaseProps) {
  const resolvedOtpChannel = otpChannel ?? resolveOtpDeliveryChannel();
  const controllerRef = useRef<AuthController | null>(null);
  const consentCoordinatorRef = useRef<ConsentCoordinator | null>(null);
  const [snapshot, setSnapshot] = useState<AuthStateSnapshot>(INITIAL_SNAPSHOT);
  const [authFlowDraft, setAuthFlowDraftState] = useState<AuthFlowDraft | null>(
    null
  );
  const [pendingSignupProfile, setPendingSignupProfile] = useState<{
    fullName: string;
    phoneE164: string;
  } | null>(null);
  const [isPostOtpResolving, setIsPostOtpResolving] = useState(false);

  useEffect(() => {
    const controller = createAuthController({
      resolveAuthClient,
      otpChannel: resolvedOtpChannel,
      now,
      cooldownDurationMs,
    });
    const coordinator = createConsentCoordinator({
      resolveClient: resolveConsentClient ?? UNCONFIGURED_CONSENT_RESOLVER,
    });
    controllerRef.current = controller;
    consentCoordinatorRef.current = coordinator;

    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });
    const stopController = controller.start();

    return () => {
      unsubscribe();
      stopController();
      coordinator.clearPendingConsent();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      if (consentCoordinatorRef.current === coordinator) {
        consentCoordinatorRef.current = null;
      }
    };
  }, [
    resolveAuthClient,
    resolveConsentClient,
    resolvedOtpChannel,
    now,
    cooldownDurationMs,
  ]);

  useEffect(() => {
    if (!snapshot.isAuthenticated || !snapshot.user?.id) {
      return;
    }
    const coordinator = consentCoordinatorRef.current;
    if (coordinator && coordinator.getPendingConsent()) {
      void coordinator.linkPendingConsentForAuthenticatedUser({
        userId: snapshot.user.id,
        verifiedPhone: snapshot.user.phone,
      });
    }
  }, [
    snapshot.isAuthenticated,
    snapshot.user?.id,
    snapshot.user?.phone,
    snapshot.session?.access_token,
  ]);

  const activePendingSignupProfile = useMemo(() => {
    if (!pendingSignupProfile) {
      return null;
    }
    if (snapshot.user?.phone) {
      const normalized = normalizeIndianPhoneNumber(snapshot.user.phone);
      if (
        normalized.isValid &&
        normalized.e164 !== pendingSignupProfile.phoneE164
      ) {
        return null;
      }
    }
    return pendingSignupProfile;
  }, [pendingSignupProfile, snapshot.user?.phone]);

  const setAuthFlowDraft = useCallback((draft: AuthFlowDraft | null) => {
    setAuthFlowDraftState(draft);
    if (
      draft &&
      draft.origin === 'signup' &&
      draft.ownerFullName.trim().length > 0 &&
      draft.phoneE164
    ) {
      setPendingSignupProfile({
        fullName: draft.ownerFullName.trim().replace(/\s+/g, ' '),
        phoneE164: draft.phoneE164,
      });
    } else if (draft && draft.origin !== 'signup') {
      setPendingSignupProfile(null);
    }
  }, []);

  const clearPendingSignupFullName = useCallback(() => {
    setPendingSignupProfile(null);
    setAuthFlowDraftState(null);
  }, []);

  const beginPostOtpResolution = useCallback(() => {
    setIsPostOtpResolving(true);
  }, []);

  const endPostOtpResolution = useCallback(() => {
    setIsPostOtpResolving(false);
  }, []);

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
      const result = await controller.verifyPhoneOtp(phoneInput, tokenInput);
      if (result.ok) {
        const snap = controller.getSnapshot();
        const coordinator = consentCoordinatorRef.current;
        if (snap.isAuthenticated && snap.user?.id && coordinator?.getPendingConsent()) {
          void coordinator.linkPendingConsentForAuthenticatedUser({
            userId: snap.user.id,
            verifiedPhone: snap.user.phone ?? result.normalizedPhone,
          });
        }
      }
      return result;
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
    consentCoordinatorRef.current?.clearPendingConsent();
    setAuthFlowDraftState(null);
    setPendingSignupProfile(null);
    setIsPostOtpResolving(false);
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

  const recordPreAuthConsent = useCallback(
    async (
      input: RecordPreAuthConsentInput
    ): Promise<RecordPreAuthConsentOutcome> => {
      const coordinator = consentCoordinatorRef.current;
      if (!coordinator) {
        return {
          ok: false,
          error: 'Authentication is still initializing. Please try again.',
        };
      }
      return coordinator.recordPreAuthConsent(input);
    },
    []
  );

  const clearPendingConsent = useCallback(() => {
    consentCoordinatorRef.current?.clearPendingConsent();
  }, []);

  const fetchAuthenticatedAccountState = useCallback(
    async (): Promise<FetchAccountStateActionResult> => {
      const resolver = resolveAccountClient ?? UNCONFIGURED_ACCOUNT_RESOLVER;
      const resolved = resolver();
      if (!resolved.ok) {
        return {
          ok: false,
          error: resolved.message,
        };
      }

      const expectedUserId = controllerRef.current?.getSnapshot().user?.id;
      try {
        const accountState = await fetchAuthenticatedAccountStateRpc(
          resolved.client,
          expectedUserId
        );
        return {
          ok: true,
          state: accountState,
        };
      } catch (error) {
        return {
          ok: false,
          error: mapAuthAccountRpcError(error),
        };
      }
    },
    [resolveAccountClient]
  );

  const registerVerifiedOwner = useCallback(
    async (fullName: string): Promise<RegisterOwnerActionResult> => {
      const resolver = resolveAccountClient ?? UNCONFIGURED_ACCOUNT_RESOLVER;
      const resolved = resolver();
      if (!resolved.ok) {
        return {
          ok: false,
          error: resolved.message,
        };
      }

      const expectedUserId = controllerRef.current?.getSnapshot().user?.id;
      try {
        const outcome = await registerVerifiedOwnerRpc(
          resolved.client,
          fullName,
          expectedUserId
        );
        if (outcome.status === 'registered' && outcome.fullName) {
          setPendingSignupProfile({
            fullName: outcome.fullName,
            phoneE164: outcome.phoneE164,
          });
        }
        return {
          ok: true,
          outcome,
        };
      } catch (error) {
        return {
          ok: false,
          error: mapAuthAccountRpcError(error),
        };
      }
    },
    [resolveAccountClient]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session: snapshot.session,
      user: snapshot.user,
      isLoading: snapshot.isLoading,
      isAuthenticated: snapshot.isAuthenticated,
      authError: snapshot.authError,
      resendCooldownEndsAtMs: snapshot.resendCooldownEndsAtMs,
      otpDeliveryChannel: resolvedOtpChannel,
      authFlowDraft,
      pendingSignupFullName: activePendingSignupProfile?.fullName ?? null,
      isPostOtpResolving,
      setAuthFlowDraft,
      clearPendingSignupFullName,
      beginPostOtpResolution,
      endPostOtpResolution,
      sendPhoneOtp,
      verifyPhoneOtp,
      resendPhoneOtp,
      signOut,
      clearAuthError,
      recordPreAuthConsent,
      clearPendingConsent,
      fetchAuthenticatedAccountState,
      registerVerifiedOwner,
    }),
    [
      snapshot,
      resolvedOtpChannel,
      authFlowDraft,
      activePendingSignupProfile,
      isPostOtpResolving,
      setAuthFlowDraft,
      clearPendingSignupFullName,
      beginPostOtpResolution,
      endPostOtpResolution,
      sendPhoneOtp,
      verifyPhoneOtp,
      resendPhoneOtp,
      signOut,
      clearAuthError,
      recordPreAuthConsent,
      clearPendingConsent,
      fetchAuthenticatedAccountState,
      registerVerifiedOwner,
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
