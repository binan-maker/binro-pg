import { classifyAndMapInvitationError } from './errors';
import { extractInvitationToken } from './links';
import {
  acceptWardenInvitationRpc,
  mapLinkPreviewStatusToError,
  resolveWardenOnboardingLinkRpc,
} from './repository';
import type {
  AcceptInvitationActionResult,
  AcceptedWardenInvitation,
  InvitationClientResolverResult,
  InviteFlowSnapshot,
  StageTokenResult,
  ValidateInvitationLinkResult,
} from './types';

export interface InviteFlowAuthState {
  isLoading: boolean;
  isAuthenticated: boolean;
  userId: string | null;
}

export interface InviteFlowControllerOptions {
  resolveClient: () => InvitationClientResolverResult;
  onAccepted?: (result: AcceptedWardenInvitation) => Promise<void> | void;
}

export interface InviteFlowController {
  getSnapshot(): InviteFlowSnapshot;
  subscribe(listener: (snapshot: InviteFlowSnapshot) => void): () => void;
  syncAuthState(auth: InviteFlowAuthState): void;
  stageTokenFromDeepLink(rawInput: string): StageTokenResult;
  submitManualInvitationInput(rawInput: string): StageTokenResult;
  validateStagedInvitationLink(): Promise<ValidateInvitationLinkResult>;
  acceptPendingInvitation(): Promise<AcceptInvitationActionResult>;
  clearAcceptanceError(): void;
  cancelInviteFlow(): void;
  dispose(): void;
}

const INITIAL_SNAPSHOT: InviteFlowSnapshot = {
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

/**
 * Pure, testable warden invitation acceptance state machine.
 *
 * Security & lifecycle invariants:
 * - Holds the raw invitation token strictly in closure memory (never storage/URL/logs).
 * - Preserves the staged token while an unauthenticated user completes OTP login
 *   or switches accounts on phone mismatch.
 * - Clears the raw token from memory immediately on acceptance success, terminal error,
 *   explicit cancellation, or disposal.
 */
export function createInviteFlowController(
  options: InviteFlowControllerOptions
): InviteFlowController {
  const listeners = new Set<(snapshot: InviteFlowSnapshot) => void>();

  let state: InviteFlowSnapshot = { ...INITIAL_SNAPSHOT };
  let authState: InviteFlowAuthState = {
    isLoading: false,
    isAuthenticated: false,
    userId: null,
  };
  let pendingToken: string | null = null;
  let tokenRevision = 0;
  let acceptEpoch = 0;
  let acceptInFlight = false;
  let validateInFlight = false;
  let disposed = false;

  function emit(next: InviteFlowSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function stageExtractedToken(rawInput: string): StageTokenResult {
    if (disposed) {
      return {
        ok: false,
        error: 'Invitation flow is no longer active.',
      };
    }

    const extracted = extractInvitationToken(rawInput);
    if (!extracted.ok) {
      return {
        ok: false,
        error: extracted.error,
      };
    }

    // If the same token is already staged and not in a terminal state, avoid cycling revisions unnecessarily.
    if (pendingToken === extracted.token && state.hasPendingToken) {
      return { ok: true };
    }

    pendingToken = extracted.token;
    tokenRevision += 1;
    acceptEpoch += 1;
    acceptInFlight = false;
    validateInFlight = false;

    emit({
      hasPendingToken: true,
      tokenRevision,
      linkValidationStatus: 'idle',
      linkPreview: null,
      acceptanceStatus: 'staged',
      acceptedResult: null,
      errorMessage: null,
      errorCategory: null,
      isSubmitting: false,
    });

    return { ok: true };
  }

  async function validateStagedInvitationLink(): Promise<ValidateInvitationLinkResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Invitation flow is no longer active.',
        category: 'unknown',
      };
    }

    if (!pendingToken) {
      return {
        ok: false,
        error: 'This invitation link or token is invalid or unrecognized.',
        category: 'invalid_token',
      };
    }

    if (state.linkValidationStatus === 'valid' && state.linkPreview?.valid) {
      return {
        ok: true,
        preview: state.linkPreview,
      };
    }

    if (validateInFlight) {
      return {
        ok: false,
        error: 'Verifying invitation link. Please wait.',
        category: 'validation',
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapInvitationError(
        resolved.error ?? new Error(resolved.message),
        'validate'
      );
      emit({
        ...state,
        linkValidationStatus: 'error',
        linkPreview: null,
        errorMessage: mapped.message,
        errorCategory: mapped.category,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    }

    const tokenToCheck = pendingToken;
    const targetRevision = tokenRevision;
    const currentEpoch = acceptEpoch;
    validateInFlight = true;

    emit({
      ...state,
      linkValidationStatus: 'validating',
      linkPreview: null,
      errorMessage: null,
      errorCategory: null,
    });

    try {
      const preview = await resolveWardenOnboardingLinkRpc(
        resolved.client,
        tokenToCheck
      );

      if (
        disposed ||
        currentEpoch !== acceptEpoch ||
        targetRevision !== tokenRevision
      ) {
        return {
          ok: false,
          error: 'Invitation state changed while verifying link.',
          category: 'unknown',
        };
      }

      if (preview.valid && preview.status === 'pending') {
        emit({
          ...state,
          hasPendingToken: pendingToken !== null,
          linkValidationStatus: 'valid',
          linkPreview: preview,
          errorMessage: null,
          errorCategory: null,
        });
        return {
          ok: true,
          preview,
        };
      }

      const mappedInvalid = mapLinkPreviewStatusToError(preview.status);
      pendingToken = null;
      emit({
        hasPendingToken: false,
        tokenRevision,
        linkValidationStatus: 'invalid',
        linkPreview: preview,
        acceptanceStatus: 'error',
        acceptedResult: null,
        errorMessage: mappedInvalid.message,
        errorCategory: mappedInvalid.category,
        isSubmitting: false,
      });

      return {
        ok: false,
        error: mappedInvalid.message,
        category: mappedInvalid.category,
      };
    } catch (error) {
      if (
        disposed ||
        currentEpoch !== acceptEpoch ||
        targetRevision !== tokenRevision
      ) {
        return {
          ok: false,
          error: 'Invitation state changed while verifying link.',
          category: 'unknown',
        };
      }

      const mapped = classifyAndMapInvitationError(error, 'validate');
      emit({
        ...state,
        hasPendingToken: pendingToken !== null,
        linkValidationStatus: 'error',
        linkPreview: null,
        errorMessage: mapped.message,
        errorCategory: mapped.category,
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      validateInFlight = false;
    }
  }

  function syncAuthState(nextAuth: InviteFlowAuthState): void {
    if (disposed) {
      return;
    }

    const prevUserId = authState.userId;
    authState = { ...nextAuth };

    // If the user switched accounts while on a recoverable error (e.g. phone_mismatch),
    // return to 'staged' so the new authenticated account can accept cleanly.
    if (
      pendingToken !== null &&
      nextAuth.isAuthenticated &&
      nextAuth.userId &&
      nextAuth.userId !== prevUserId &&
      state.acceptanceStatus === 'error'
    ) {
      emit({
        ...state,
        acceptanceStatus: 'staged',
        errorMessage: null,
        errorCategory: null,
      });
    }
  }

  async function acceptPendingInvitation(): Promise<AcceptInvitationActionResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Invitation flow is no longer active.',
        category: 'unknown',
      };
    }

    if (acceptInFlight) {
      return {
        ok: false,
        error: 'Accepting invitation. Please wait.',
        category: 'validation',
      };
    }

    if (!pendingToken) {
      return {
        ok: false,
        error: 'No active invitation token is available. Open the invitation link again.',
        category: 'invalid_token',
      };
    }

    if (authState.isLoading) {
      return {
        ok: false,
        error: 'Checking your sign-in session. Please wait.',
        category: 'auth',
      };
    }

    if (!authState.isAuthenticated || !authState.userId) {
      return {
        ok: false,
        error: 'Sign in with your invited Indian mobile number to accept this invitation.',
        category: 'auth',
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapInvitationError(
        resolved.error ?? new Error(resolved.message),
        'accept'
      );
      emit({
        ...state,
        hasPendingToken: pendingToken !== null,
        acceptanceStatus: 'error',
        errorMessage: mapped.message,
        errorCategory: mapped.category,
        isSubmitting: false,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    }

    const tokenToSubmit = pendingToken;
    const targetRevision = tokenRevision;
    const targetUserId = authState.userId;
    const currentEpoch = acceptEpoch;

    acceptInFlight = true;
    emit({
      ...state,
      hasPendingToken: true,
      acceptanceStatus: 'accepting',
      acceptedResult: null,
      errorMessage: null,
      errorCategory: null,
      isSubmitting: true,
    });

    try {
      const result = await acceptWardenInvitationRpc(resolved.client, tokenToSubmit);

      if (
        disposed ||
        currentEpoch !== acceptEpoch ||
        targetRevision !== tokenRevision ||
        authState.userId !== targetUserId
      ) {
        return {
          ok: false,
          error: 'Invitation state changed while accepting. Please try again.',
          category: 'unknown',
        };
      }

      // Clear raw token from memory immediately upon completion.
      pendingToken = null;
      emit({
        hasPendingToken: false,
        tokenRevision,
        linkValidationStatus: state.linkValidationStatus,
        linkPreview: state.linkPreview,
        acceptanceStatus: 'accepted',
        acceptedResult: result,
        errorMessage: null,
        errorCategory: null,
        isSubmitting: false,
      });

      if (options.onAccepted) {
        try {
          await options.onAccepted(result);
        } catch {
          // Do not fail acceptance UI if secondary status refresh errors transiently.
        }
      }

      return {
        ok: true,
        result,
      };
    } catch (error) {
      if (
        disposed ||
        currentEpoch !== acceptEpoch ||
        targetRevision !== tokenRevision
      ) {
        return {
          ok: false,
          error: 'Invitation state changed while accepting. Please try again.',
          category: 'unknown',
        };
      }

      const mapped = classifyAndMapInvitationError(error, 'accept');

      if (mapped.isTerminalTokenError) {
        // Clear raw token from memory immediately on terminal errors (expired, revoked, already accepted, invalid, etc.).
        pendingToken = null;
      }

      emit({
        hasPendingToken: pendingToken !== null,
        tokenRevision,
        linkValidationStatus: mapped.isTerminalTokenError
          ? 'invalid'
          : state.linkValidationStatus,
        linkPreview: state.linkPreview,
        acceptanceStatus: 'error',
        acceptedResult: null,
        errorMessage: mapped.message,
        errorCategory: mapped.category,
        isSubmitting: false,
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      acceptInFlight = false;
    }
  }

  function clearAcceptanceError(): void {
    if (disposed) {
      return;
    }
    if (state.errorMessage === null && state.errorCategory === null) {
      return;
    }
    emit({
      ...state,
      acceptanceStatus: pendingToken !== null ? 'staged' : 'idle',
      errorMessage: null,
      errorCategory: null,
    });
  }

  function cancelInviteFlow(): void {
    if (disposed) {
      return;
    }
    pendingToken = null;
    acceptEpoch += 1;
    acceptInFlight = false;
    validateInFlight = false;

    emit({
      hasPendingToken: false,
      tokenRevision,
      linkValidationStatus: 'idle',
      linkPreview: null,
      acceptanceStatus: 'idle',
      acceptedResult: null,
      errorMessage: null,
      errorCategory: null,
      isSubmitting: false,
    });
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    pendingToken = null;
    acceptEpoch += 1;
    acceptInFlight = false;
    validateInFlight = false;
    listeners.clear();
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncAuthState,
    stageTokenFromDeepLink: stageExtractedToken,
    submitManualInvitationInput: stageExtractedToken,
    validateStagedInvitationLink,
    acceptPendingInvitation,
    clearAcceptanceError,
    cancelInviteFlow,
    dispose,
  };
}
