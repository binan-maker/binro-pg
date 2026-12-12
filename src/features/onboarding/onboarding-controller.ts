import { classifyAndMapOnboardingError } from './errors';
import {
  fetchOwnerOnboardingStatus,
  submitOwnerOnboardingRpc,
} from './repository';
import type {
  OnboardingActionResult,
  OnboardingClientResolverResult,
  OnboardingSnapshot,
  OwnerOnboardingFormInput,
} from './types';
import {
  createOnboardingPayloadSignature,
  generateOnboardingIdempotencyKey,
  validateOwnerOnboardingForm,
} from './validation';

export interface AuthSyncState {
  isLoading: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  accessToken?: string | null;
}

export interface OnboardingControllerOptions {
  resolveClient: () => OnboardingClientResolverResult;
  generateIdempotencyKey?: () => string;
}

export interface OnboardingController {
  getSnapshot(): OnboardingSnapshot;
  subscribe(listener: (snapshot: OnboardingSnapshot) => void): () => void;
  syncAuthState(auth: AuthSyncState): void;
  refreshStatus(): Promise<void>;
  submitOnboarding(input: OwnerOnboardingFormInput): Promise<OnboardingActionResult>;
  clearError(): void;
  dispose(): void;
}

const UNAUTHENTICATED_SNAPSHOT: OnboardingSnapshot = {
  status: 'unauthenticated',
  checkedUserId: null,
  data: null,
  errorMessage: null,
  isSubmitting: false,
  completionResult: null,
};

/**
 * Pure, testable onboarding state machine coordinated with Stage 07D Auth state.
 *
 * - Never treats a network, config, or server error as "onboarding incomplete".
 * - Discards stale asynchronous RPC resolutions across sign-out, account switch, or refresh.
 * - Prevents duplicate concurrent submissions and preserves a stable idempotency key
 *   across retries of the exact same payload.
 */
export function createOnboardingController(
  options: OnboardingControllerOptions
): OnboardingController {
  const createIdempotencyKey =
    options.generateIdempotencyKey ?? generateOnboardingIdempotencyKey;

  const listeners = new Set<(snapshot: OnboardingSnapshot) => void>();

  let state: OnboardingSnapshot = { ...UNAUTHENTICATED_SNAPSHOT };
  let disposed = false;
  let activeAuthUserId: string | null = null;
  let activeAccessToken: string | null = null;
  let requestEpoch = 0;

  let submissionInFlight = false;
  let pendingSignature: string | null = null;
  let pendingIdempotencyKey: string | null = null;

  function emit(next: OnboardingSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function resetToUnauthenticated(): void {
    requestEpoch += 1;
    activeAuthUserId = null;
    activeAccessToken = null;
    submissionInFlight = false;
    pendingSignature = null;
    pendingIdempotencyKey = null;
    emit({ ...UNAUTHENTICATED_SNAPSHOT });
  }

  async function runStatusCheck(userId: string, epoch: number): Promise<void> {
    const resolved = options.resolveClient();
    if (!resolved.ok) {
      if (disposed || epoch !== requestEpoch || activeAuthUserId !== userId) {
        return;
      }
      const mapped = classifyAndMapOnboardingError(
        resolved.error ?? new Error(resolved.message),
        'status'
      );
      emit({
        status: mapped.category === 'network' ? 'network_error' : 'config_error',
        checkedUserId: userId,
        data: null,
        errorMessage: mapped.message,
        isSubmitting: false,
        completionResult: null,
      });
      return;
    }

    try {
      const data = await fetchOwnerOnboardingStatus(resolved.client, userId);
      if (disposed || epoch !== requestEpoch || activeAuthUserId !== userId) {
        return;
      }

      emit({
        status: data.onboardingCompleted ? 'completed' : 'incomplete',
        checkedUserId: userId,
        data,
        errorMessage: null,
        isSubmitting: false,
        completionResult:
          state.completionResult && state.completionResult.userId === userId
            ? state.completionResult
            : null,
      });
    } catch (error) {
      if (disposed || epoch !== requestEpoch || activeAuthUserId !== userId) {
        return;
      }

      const mapped = classifyAndMapOnboardingError(error, 'status');
      emit({
        status: mapped.category === 'network' ? 'network_error' : 'config_error',
        checkedUserId: userId,
        data: null,
        errorMessage: mapped.message,
        isSubmitting: false,
        completionResult: null,
      });
    }
  }

  function startStatusCheckForUser(userId: string): Promise<void> {
    requestEpoch += 1;
    const epoch = requestEpoch;

    emit({
      status: 'loading',
      checkedUserId: userId,
      data: state.checkedUserId === userId ? state.data : null,
      errorMessage: null,
      isSubmitting: false,
      completionResult:
        state.completionResult && state.completionResult.userId === userId
          ? state.completionResult
          : null,
    });

    return runStatusCheck(userId, epoch);
  }

  function syncAuthState(auth: AuthSyncState): void {
    if (disposed) {
      return;
    }

    if (auth.isLoading) {
      // Wait for Stage 07D session hydration without assuming unauthenticated or incomplete.
      if (state.status !== 'loading') {
        requestEpoch += 1;
        activeAuthUserId = null;
        activeAccessToken = null;
        emit({
          status: 'loading',
          checkedUserId: null,
          data: null,
          errorMessage: null,
          isSubmitting: false,
          completionResult: null,
        });
      }
      return;
    }

    if (!auth.isAuthenticated || !auth.userId) {
      if (activeAuthUserId !== null || state.status !== 'unauthenticated') {
        resetToUnauthenticated();
      }
      return;
    }

    const nextToken = auth.accessToken ?? null;
    const tokenRefreshedInErrorState =
      Boolean(nextToken) &&
      activeAccessToken !== nextToken &&
      (state.status === 'network_error' || state.status === 'config_error');

    if (
      activeAuthUserId !== auth.userId ||
      tokenRefreshedInErrorState ||
      state.status === 'unauthenticated'
    ) {
      activeAuthUserId = auth.userId;
      activeAccessToken = nextToken;
      submissionInFlight = false;
      pendingSignature = null;
      pendingIdempotencyKey = null;
      void startStatusCheckForUser(auth.userId);
    } else if (nextToken) {
      activeAccessToken = nextToken;
    }
  }

  async function refreshStatus(): Promise<void> {
    if (disposed || !activeAuthUserId) {
      return;
    }

    await startStatusCheckForUser(activeAuthUserId);
  }

  async function submitOnboarding(
    input: OwnerOnboardingFormInput
  ): Promise<OnboardingActionResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Onboarding is no longer active.',
        errorCategory: 'unknown',
      };
    }

    if (!activeAuthUserId) {
      return {
        ok: false,
        error: 'Sign in with your mobile number before creating a property.',
        errorCategory: 'auth',
      };
    }

    if (submissionInFlight) {
      return {
        ok: false,
        error: 'Creating your owner account and property. Please wait.',
        errorCategory: 'validation',
      };
    }

    if (state.status === 'completed') {
      return {
        ok: false,
        error: 'Your owner account and first property are already set up.',
        errorCategory: 'already_completed',
      };
    }

    if (state.status !== 'incomplete') {
      return {
        ok: false,
        error:
          'Verify your account status before submitting onboarding details.',
        errorCategory: state.status === 'network_error' ? 'network' : 'config',
      };
    }

    const validation = validateOwnerOnboardingForm(input);
    if (!validation.isValid) {
      emit({
        ...state,
        errorMessage: validation.summaryError,
      });
      return {
        ok: false,
        error: validation.summaryError,
        errorCategory: 'validation',
        fieldErrors: validation.errors,
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapOnboardingError(
        resolved.error ?? new Error(resolved.message),
        'submit'
      );
      emit({
        ...state,
        errorMessage: mapped.message,
      });
      return {
        ok: false,
        error: mapped.message,
        errorCategory: mapped.category,
      };
    }

    const targetUserId = activeAuthUserId;
    const submitEpoch = requestEpoch;

    const payloadSignature = createOnboardingPayloadSignature(validation.payload);
    if (pendingSignature !== payloadSignature || !pendingIdempotencyKey) {
      pendingSignature = payloadSignature;
      pendingIdempotencyKey = createIdempotencyKey();
    }
    const idempotencyKey = pendingIdempotencyKey;

    submissionInFlight = true;
    emit({
      ...state,
      isSubmitting: true,
      errorMessage: null,
    });

    try {
      const result = await submitOwnerOnboardingRpc(
        resolved.client,
        validation.payload,
        idempotencyKey,
        targetUserId
      );

      if (
        disposed ||
        activeAuthUserId !== targetUserId ||
        requestEpoch !== submitEpoch
      ) {
        return {
          ok: false,
          error: 'Sign-in state changed during onboarding submission.',
          errorCategory: 'auth',
        };
      }

      pendingSignature = null;
      pendingIdempotencyKey = null;

      emit({
        status: 'completed',
        checkedUserId: targetUserId,
        data: {
          userId: targetUserId,
          fullName: result.fullName,
          phoneE164: state.data?.phoneE164 ?? null,
          onboardingCompleted: true,
          ownedPropertyCount: Math.max(1, state.data?.ownedPropertyCount ?? 1),
          activeWardenMembershipCount:
            state.data?.activeWardenMembershipCount ?? 0,
          firstPropertyId: result.propertyId,
          firstPropertyName: result.propertyName,
          hasOwnerRegistration: true,
          pendingOwnerClaimCount: state.data?.pendingOwnerClaimCount ?? 0,
          isBlocked: false,
          accountState: 'active_owner',
        },
        errorMessage: null,
        isSubmitting: false,
        completionResult: result,
      });

      return {
        ok: true,
        error: null,
        result,
      };
    } catch (error) {
      if (
        disposed ||
        activeAuthUserId !== targetUserId ||
        requestEpoch !== submitEpoch
      ) {
        return {
          ok: false,
          error: 'Sign-in state changed during onboarding submission.',
          errorCategory: 'auth',
        };
      }

      const mapped = classifyAndMapOnboardingError(error, 'submit');

      if (mapped.category === 'already_completed') {
        pendingSignature = null;
        pendingIdempotencyKey = null;
        await startStatusCheckForUser(targetUserId);
        return {
          ok: false,
          error: mapped.message,
          errorCategory: 'already_completed',
        };
      }

      emit({
        ...state,
        isSubmitting: false,
        errorMessage: mapped.message,
      });

      return {
        ok: false,
        error: mapped.message,
        errorCategory: mapped.category,
      };
    } finally {
      submissionInFlight = false;
    }
  }

  function clearError(): void {
    if (disposed || state.errorMessage === null) {
      return;
    }
    emit({
      ...state,
      errorMessage: null,
    });
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    requestEpoch += 1;
    activeAuthUserId = null;
    submissionInFlight = false;
    pendingSignature = null;
    pendingIdempotencyKey = null;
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
    refreshStatus,
    submitOnboarding,
    clearError,
    dispose,
  };
}
