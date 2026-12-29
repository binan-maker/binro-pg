import type { SupabaseClient } from '@supabase/supabase-js';

import {
  isProfileComplete,
  mapProfileErrorMessage,
  validateOnboardingForm,
  type OnboardingFieldErrors,
  type OnboardingFormValues,
  type UserProfile,
} from '@/lib/onboarding';

const PROFILES_TABLE = 'profiles';
export const COMPLETE_ONBOARDING_RPC = 'complete_user_onboarding';
const PROFILE_COLUMNS =
  'user_id, first_name, middle_name, last_name, phone_number, onboarding_completed, created_at, updated_at';

export type FetchProfileResult =
  | { ok: true; profile: UserProfile | null; userId: string }
  | { ok: false; errorMessage: string; userId?: string };

export type SaveProfileResult =
  | { ok: true; profile: UserProfile }
  | { ok: false; errorMessage: string; fieldErrors?: OnboardingFieldErrors };

export type CompleteOnboardingRpcArgs = {
  p_first_name: string;
  p_middle_name: string | null;
  p_last_name: string | null;
  p_phone_number: string;
};

/**
 * Fetches the authenticated user's own profile from Supabase.
 * Verifies the live authenticated user ID via Supabase Auth and rejects any
 * mismatched user ID before returning data.
 */
export async function fetchOwnUserProfile(
  client: SupabaseClient,
  expectedUserId: string
): Promise<FetchProfileResult> {
  try {
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError || !authData.user) {
      return {
        ok: false,
        errorMessage: mapProfileErrorMessage(
          authError ?? 'auth session missing',
          'Your sign-in session could not be verified. Please sign in again.'
        ),
      };
    }

    const authenticatedUserId = authData.user.id;
    if (authenticatedUserId !== expectedUserId) {
      return {
        ok: false,
        errorMessage: 'Active account changed while loading your profile. Please retry.',
      };
    }

    const { data, error } = await client
      .from(PROFILES_TABLE)
      .select(PROFILE_COLUMNS)
      .eq('user_id', authenticatedUserId)
      .maybeSingle<UserProfile>();

    if (error) {
      return {
        ok: false,
        userId: authenticatedUserId,
        errorMessage: mapProfileErrorMessage(
          error,
          'Unable to load your profile. Please check your connection and try again.'
        ),
      };
    }

    if (data && data.user_id !== authenticatedUserId) {
      return {
        ok: false,
        userId: authenticatedUserId,
        errorMessage: 'Profile ownership verification failed. Please sign in again.',
      };
    }

    return {
      ok: true,
      userId: authenticatedUserId,
      profile: data ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      errorMessage: mapProfileErrorMessage(
        err,
        'Unable to load your profile. Please check your connection and try again.'
      ),
    };
  }
}

/**
 * Completes mandatory one-time onboarding exclusively via the secured
 * `public.complete_user_onboarding` RPC.
 *
 * Security guarantees on the client side:
 * - Never writes `user_id` or `onboarding_completed` directly from the client.
 * - Verifies the active authenticated session matches `expectedSessionUserId` before calling RPC.
 * - Sends only validated/normalized name and +91 phone fields to the RPC.
 * - Handles RPC errors explicitly without falling back to direct table writes.
 * - Fetches and re-verifies the saved profile belongs to the currently authenticated user
 *   and passes completeness checks before returning success.
 */
export async function saveOwnOnboardingProfile(
  client: SupabaseClient,
  expectedSessionUserId: string,
  values: OnboardingFormValues
): Promise<SaveProfileResult> {
  const validation = validateOnboardingForm(values);
  if (!validation.valid) {
    return {
      ok: false,
      fieldErrors: validation.errors,
      errorMessage:
        validation.errors.firstName ??
        validation.errors.phoneNumber ??
        validation.errors.middleName ??
        validation.errors.lastName ??
        'Please check your details and try again.',
    };
  }

  try {
    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError || !authData.user) {
      return {
        ok: false,
        errorMessage: mapProfileErrorMessage(
          authError ?? 'auth session missing',
          'Your sign-in session could not be verified. Please sign in again.'
        ),
      };
    }

    const authenticatedUserId = authData.user.id;
    if (authenticatedUserId !== expectedSessionUserId) {
      return {
        ok: false,
        errorMessage: 'Your account changed during submission. Please review and try again.',
      };
    }

    const rpcArgs: CompleteOnboardingRpcArgs = {
      p_first_name: validation.data.first_name,
      p_middle_name: validation.data.middle_name,
      p_last_name: validation.data.last_name,
      p_phone_number: validation.data.phone_number,
    };

    const { data: rpcData, error: rpcError } = await client.rpc(
      COMPLETE_ONBOARDING_RPC,
      rpcArgs
    );

    if (rpcError) {
      return {
        ok: false,
        errorMessage: mapProfileErrorMessage(rpcError),
      };
    }

    const rpcProfile = Array.isArray(rpcData)
      ? ((rpcData[0] ?? null) as UserProfile | null)
      : ((rpcData ?? null) as UserProfile | null);

    if (!rpcProfile || rpcProfile.user_id !== authenticatedUserId || !isProfileComplete(rpcProfile)) {
      return {
        ok: false,
        errorMessage: 'Could not confirm your saved profile. Please try again.',
      };
    }

    // Re-fetch and verify the persisted profile strictly under the live authenticated user ID.
    const verifiedResult = await fetchOwnUserProfile(client, authenticatedUserId);
    if (!verifiedResult.ok) {
      return {
        ok: false,
        errorMessage: verifiedResult.errorMessage,
      };
    }

    const confirmed = verifiedResult.profile;
    if (!confirmed || confirmed.user_id !== authenticatedUserId || !isProfileComplete(confirmed)) {
      return {
        ok: false,
        errorMessage: 'Could not confirm your saved profile. Please try again.',
      };
    }

    return { ok: true, profile: confirmed };
  } catch (err) {
    return {
      ok: false,
      errorMessage: mapProfileErrorMessage(err),
    };
  }
}
