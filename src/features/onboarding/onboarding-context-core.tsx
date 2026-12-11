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
  createOnboardingController,
  type AuthSyncState,
  type OnboardingController,
} from './onboarding-controller';
import type {
  OnboardingActionResult,
  OnboardingClientResolverResult,
  OnboardingContextValue,
  OnboardingSnapshot,
  OwnerOnboardingFormInput,
} from './types';

export const OnboardingContext = createContext<OnboardingContextValue | null>(
  null
);

export interface OnboardingProviderBaseProps {
  children?: ReactNode;
  auth: AuthSyncState;
  resolveClient: () => OnboardingClientResolverResult;
  generateIdempotencyKey?: () => string;
}

function createInitialSnapshot(auth: AuthSyncState): OnboardingSnapshot {
  if (auth.isLoading || (auth.isAuthenticated && Boolean(auth.userId))) {
    return {
      status: 'loading',
      checkedUserId: auth.isAuthenticated ? auth.userId : null,
      data: null,
      errorMessage: null,
      isSubmitting: false,
      completionResult: null,
    };
  }

  return {
    status: 'unauthenticated',
    checkedUserId: null,
    data: null,
    errorMessage: null,
    isSubmitting: false,
    completionResult: null,
  };
}

/**
 * Pure React Context Provider for Stage 07E owner onboarding state.
 * Decoupled from React Native / singleton bindings so Node unit and SSR
 * tests can verify full provider and hook behavior deterministically.
 */
export function OnboardingProviderBase({
  children,
  auth,
  resolveClient,
  generateIdempotencyKey,
}: OnboardingProviderBaseProps) {
  const controllerRef = useRef<OnboardingController | null>(null);
  const [snapshot, setSnapshot] = useState<OnboardingSnapshot>(() =>
    createInitialSnapshot(auth)
  );

  useEffect(() => {
    const controller = createOnboardingController({
      resolveClient,
      generateIdempotencyKey,
    });
    controllerRef.current = controller;

    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });

    return () => {
      unsubscribe();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [resolveClient, generateIdempotencyKey]);

  useEffect(() => {
    controllerRef.current?.syncAuthState({
      isLoading: auth.isLoading,
      isAuthenticated: auth.isAuthenticated,
      userId: auth.userId,
      accessToken: auth.accessToken ?? null,
    });
  }, [
    auth.isLoading,
    auth.isAuthenticated,
    auth.userId,
    auth.accessToken,
    resolveClient,
    generateIdempotencyKey,
  ]);

  const refreshStatus = useCallback(async (): Promise<void> => {
    await controllerRef.current?.refreshStatus();
  }, []);

  const submitOnboarding = useCallback(
    async (
      input: OwnerOnboardingFormInput
    ): Promise<OnboardingActionResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Onboarding is still initializing. Please try again.',
          errorCategory: 'unknown',
        };
      }
      return controller.submitOnboarding(input);
    },
    []
  );

  const clearError = useCallback(() => {
    controllerRef.current?.clearError();
  }, []);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      status: snapshot.status,
      checkedUserId: snapshot.checkedUserId,
      data: snapshot.data,
      errorMessage: snapshot.errorMessage,
      isSubmitting: snapshot.isSubmitting,
      completionResult: snapshot.completionResult,
      refreshStatus,
      submitOnboarding,
      clearError,
    }),
    [snapshot, refreshStatus, submitOnboarding, clearError]
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding(): OnboardingContextValue {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error('useOnboarding must be used within an OnboardingProvider.');
  }
  return context;
}
