import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  type InviteFlowAuthState,
  type InviteFlowController,
  createInviteFlowController,
} from './invite-flow-controller';
import type {
  AcceptInvitationActionResult,
  AcceptedWardenInvitation,
  InvitationClientResolverResult,
  InviteFlowSnapshot,
  StageTokenResult,
  ValidateInvitationLinkResult,
  WardenInviteContextValue,
} from './types';

export const WardenInviteContext =
  createContext<WardenInviteContextValue | null>(null);

export interface WardenInviteProviderBaseProps {
  children?: ReactNode;
  auth: InviteFlowAuthState;
  resolveClient: () => InvitationClientResolverResult;
  onAccepted?: (result: AcceptedWardenInvitation) => Promise<void> | void;
}

const INITIAL_INVITE_SNAPSHOT: InviteFlowSnapshot = {
  hasPendingToken: false,
  tokenRevision: 0,
  linkValidationStatus: 'idle',
  linkPreview: null,
  acceptanceStatus: 'idle',
  acceptedResult: null,
  errorMessage: null,
  errorCategory: null,
  isSubmitting: false,
};

export function WardenInviteProviderBase({
  children,
  auth,
  resolveClient,
  onAccepted,
}: WardenInviteProviderBaseProps) {
  const controllerRef = useRef<InviteFlowController | null>(null);
  const [snapshot, setSnapshot] = useState<InviteFlowSnapshot>(
    INITIAL_INVITE_SNAPSHOT
  );

  useEffect(() => {
    const controller = createInviteFlowController({
      resolveClient,
      onAccepted,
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
  }, [resolveClient, onAccepted]);

  useEffect(() => {
    controllerRef.current?.syncAuthState({
      isLoading: auth.isLoading,
      isAuthenticated: auth.isAuthenticated,
      userId: auth.userId,
    });
  }, [
    auth.isLoading,
    auth.isAuthenticated,
    auth.userId,
    resolveClient,
    onAccepted,
  ]);

  const stageTokenFromDeepLink = useCallback(
    (rawInput: string): StageTokenResult => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Invitation flow is still initializing. Please try again.',
        };
      }
      return controller.stageTokenFromDeepLink(rawInput);
    },
    []
  );

  const submitManualInvitationInput = useCallback(
    (rawInput: string): StageTokenResult => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Invitation flow is still initializing. Please try again.',
        };
      }
      return controller.submitManualInvitationInput(rawInput);
    },
    []
  );

  const validateStagedInvitationLink = useCallback(
    async (): Promise<ValidateInvitationLinkResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Invitation flow is still initializing. Please try again.',
          category: 'unknown',
        };
      }
      return controller.validateStagedInvitationLink();
    },
    []
  );

  const acceptPendingInvitation = useCallback(
    async (): Promise<AcceptInvitationActionResult> => {
      const controller = controllerRef.current;
      if (!controller) {
        return {
          ok: false,
          error: 'Invitation flow is still initializing. Please try again.',
          category: 'unknown',
        };
      }
      return controller.acceptPendingInvitation();
    },
    []
  );

  const clearAcceptanceError = useCallback(() => {
    controllerRef.current?.clearAcceptanceError();
  }, []);

  const cancelInviteFlow = useCallback(() => {
    controllerRef.current?.cancelInviteFlow();
  }, []);

  const value = useMemo<WardenInviteContextValue>(
    () => ({
      ...snapshot,
      stageTokenFromDeepLink,
      submitManualInvitationInput,
      validateStagedInvitationLink,
      acceptPendingInvitation,
      clearAcceptanceError,
      cancelInviteFlow,
    }),
    [
      snapshot,
      stageTokenFromDeepLink,
      submitManualInvitationInput,
      validateStagedInvitationLink,
      acceptPendingInvitation,
      clearAcceptanceError,
      cancelInviteFlow,
    ]
  );

  return (
    <WardenInviteContext.Provider value={value}>
      {children}
    </WardenInviteContext.Provider>
  );
}

export function useWardenInvite(): WardenInviteContextValue {
  const ctx = useContext(WardenInviteContext);
  if (!ctx) {
    throw new Error(
      'useWardenInvite must be used within a WardenInviteProvider.'
    );
  }
  return ctx;
}
