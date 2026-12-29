export const INDIA_COUNTRY_CODE = '+91';
export const INDIA_PHONE_DIGIT_LENGTH = 10;
export const MAX_NAME_LENGTH = 100;
export const ONBOARDING_ROUTE_PATH = '/onboarding';

const INDIA_E164_REGEX = /^\+91[0-9]{10}$/;
const DIGITS_ONLY_REGEX = /^[0-9]+$/;

export type UserProfile = {
  user_id: string;
  first_name: string;
  middle_name: string | null;
  last_name: string | null;
  phone_number: string;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
};

export type ProfileStatus = 'idle' | 'loading' | 'ready' | 'error';

export type OnboardingFormValues = {
  firstName: string;
  middleName: string;
  lastName: string;
  phoneNumber: string;
};

export type OnboardingFieldErrors = {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  phoneNumber?: string;
};

export type ValidatedOnboardingData = {
  first_name: string;
  middle_name: string | null;
  last_name: string | null;
  phone_number: string;
};

export type OnboardingValidationResult =
  | {
      valid: true;
      data: ValidatedOnboardingData;
      errors: OnboardingFieldErrors;
    }
  | {
      valid: false;
      errors: OnboardingFieldErrors;
    };

export type AppGateState =
  | 'callback'
  | 'loading'
  | 'login'
  | 'redirect_login'
  | 'profile_error'
  | 'onboarding'
  | 'redirect_onboarding'
  | 'redirect_home'
  | 'app';

export type AppGateInput = {
  isInitialized: boolean;
  sessionUserId: string | null;
  profileStatus: ProfileStatus;
  profile: UserProfile | null;
  pathname: string;
};

/**
 * Strips leading and trailing whitespace without mutating internal spacing.
 */
export function trimName(value: string): string {
  return value.trim();
}

/**
 * Extracts raw 10-digit Indian mobile number from a stored +91XXXXXXXXXX value
 * so incomplete existing profiles can be pre-filled cleanly on /onboarding.
 */
export function extractIndianPhoneDigits(storedPhone: string | null | undefined): string {
  if (!storedPhone) {
    return '';
  }
  const trimmed = storedPhone.trim();
  if (INDIA_E164_REGEX.test(trimmed)) {
    return trimmed.slice(INDIA_COUNTRY_CODE.length);
  }
  return '';
}

/**
 * Filters a user-typed phone field to ASCII digits (max 10) while reporting
 * why characters were rejected so the UI can show immediate feedback.
 */
export function filterPhoneInput(raw: string): {
  digits: string;
  rejectedNonDigit: boolean;
  exceededMaxLength: boolean;
} {
  const rejectedNonDigit = /[^0-9]/.test(raw);
  const onlyDigits = raw.replace(/[^0-9]/g, '');
  const exceededMaxLength = onlyDigits.length > INDIA_PHONE_DIGIT_LENGTH;
  return {
    digits: onlyDigits.slice(0, INDIA_PHONE_DIGIT_LENGTH),
    rejectedNonDigit,
    exceededMaxLength,
  };
}

/**
 * Strictly validates onboarding form values before submitting to Supabase.
 * Does NOT silently strip invalid characters from phoneNumber.
 */
export function validateOnboardingForm(
  values: OnboardingFormValues
): OnboardingValidationResult {
  const errors: OnboardingFieldErrors = {};

  const firstName = trimName(values.firstName);
  if (!firstName) {
    errors.firstName = 'First name is required.';
  } else if (firstName.length > MAX_NAME_LENGTH) {
    errors.firstName = `First name must be ${MAX_NAME_LENGTH} characters or fewer.`;
  }

  const middleNameRaw = trimName(values.middleName);
  let middleName: string | null = null;
  if (middleNameRaw.length > 0) {
    if (middleNameRaw.length > MAX_NAME_LENGTH) {
      errors.middleName = `Middle name must be ${MAX_NAME_LENGTH} characters or fewer.`;
    } else {
      middleName = middleNameRaw;
    }
  }

  const lastNameRaw = trimName(values.lastName);
  let lastName: string | null = null;
  if (lastNameRaw.length > 0) {
    if (lastNameRaw.length > MAX_NAME_LENGTH) {
      errors.lastName = `Last name must be ${MAX_NAME_LENGTH} characters or fewer.`;
    } else {
      lastName = lastNameRaw;
    }
  }

  const rawPhone = values.phoneNumber;
  if (!rawPhone || rawPhone.length === 0) {
    errors.phoneNumber = 'Phone number is required.';
  } else if (!DIGITS_ONLY_REGEX.test(rawPhone)) {
    errors.phoneNumber = 'Phone number must contain only digits (0-9).';
  } else if (rawPhone.length !== INDIA_PHONE_DIGIT_LENGTH) {
    errors.phoneNumber = 'Please enter a valid 10-digit phone number.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    errors: {},
    data: {
      first_name: firstName,
      middle_name: middleName,
      last_name: lastName,
      phone_number: `${INDIA_COUNTRY_CODE}${rawPhone}`,
    },
  };
}

/**
 * Authoritative client-side completeness check against a Supabase profile row.
 * Never trusts local storage or partial rows.
 */
export function isProfileComplete(profile: UserProfile | null | undefined): boolean {
  if (!profile) {
    return false;
  }
  if (typeof profile.user_id !== 'string' || profile.user_id.trim().length === 0) {
    return false;
  }
  if (profile.onboarding_completed !== true) {
    return false;
  }
  if (typeof profile.first_name !== 'string' || profile.first_name.trim().length === 0) {
    return false;
  }
  if (typeof profile.phone_number !== 'string' || !INDIA_E164_REGEX.test(profile.phone_number)) {
    return false;
  }
  return true;
}

/**
 * Returns the authenticated user's trimmed first name only when the profile
 * belongs strictly to expectedUserId. Prevents flashing or leaking another user's name.
 */
export function getVerifiedFirstName(
  profile: UserProfile | null | undefined,
  expectedUserId: string | null | undefined
): string | null {
  if (!profile || !expectedUserId || profile.user_id !== expectedUserId) {
    return null;
  }
  const trimmed = profile.first_name?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Normalizes an Expo Router pathname for deterministic route-guard checks.
 */
export function normalizeRoutePath(pathname: string): string {
  const withoutQueryOrHash = pathname.split(/[?#]/)[0] ?? '/';
  const collapsed = withoutQueryOrHash.replace(/\/+$/, '');
  return collapsed || '/';
}

/**
 * Central route-protection decision engine.
 * Fails closed: any unresolved, mismatched, errored, or incomplete profile
 * blocks access to Home and all bottom-tab routes.
 */
export function resolveAppGateState(input: AppGateInput): AppGateState {
  const normalizedPath = normalizeRoutePath(input.pathname);

  if (normalizedPath === '/auth/callback' || normalizedPath === '/google-auth') {
    return 'callback';
  }

  if (!input.isInitialized) {
    return 'loading';
  }

  if (!input.sessionUserId) {
    return normalizedPath === '/' ? 'login' : 'redirect_login';
  }

  if (input.profileStatus === 'idle' || input.profileStatus === 'loading') {
    return 'loading';
  }

  if (input.profileStatus === 'error') {
    return 'profile_error';
  }

  const profileMatchesSession = input.profile?.user_id === input.sessionUserId;
  const complete = profileMatchesSession && isProfileComplete(input.profile);

  if (!complete) {
    return normalizedPath === ONBOARDING_ROUTE_PATH ? 'onboarding' : 'redirect_onboarding';
  }

  return normalizedPath === ONBOARDING_ROUTE_PATH ? 'redirect_home' : 'app';
}

/**
 * Maps Supabase / PostgREST / network errors from profile reads or writes to
 * safe, clear user-facing messages without leaking SQL, tokens, or stack details.
 */
export function mapProfileErrorMessage(
  error: unknown,
  fallback = 'Unable to save your profile right now. Please try again.'
): string {
  if (!error) {
    return fallback;
  }

  const code =
    typeof error === 'object' &&
    'code' in error &&
    typeof (error as { code: unknown }).code === 'string'
      ? (error as { code: string }).code
      : '';

  const rawMessage =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : typeof error === 'object' &&
            'message' in error &&
            typeof (error as { message: unknown }).message === 'string'
          ? (error as { message: string }).message
          : '';

  const normalized = rawMessage.toLowerCase();

  if (
    code === '42501' ||
    normalized.includes('row-level security') ||
    normalized.includes('permission denied') ||
    normalized.includes('insufficient privilege') ||
    normalized.includes('not authorized')
  ) {
    return 'You do not have permission to access this profile. Please sign in again and retry.';
  }

  if (code === 'PGRST205' || normalized.includes('could not find the table')) {
    return 'Profile storage is not set up in Supabase yet. Please apply the profiles migration and try again.';
  }

  if (code === 'PGRST202' || normalized.includes('could not find the function')) {
    return 'Onboarding service is not set up in Supabase yet. Please apply the latest security migration and try again.';
  }

  if (code === '23514' || code === '22023' || normalized.includes('check constraint')) {
    return 'Please check your name and 10-digit Indian phone number and try again.';
  }

  if (
    code === 'PGRST301' ||
    normalized.includes('jwt expired') ||
    normalized.includes('invalid jwt') ||
    normalized.includes('not authenticated') ||
    normalized.includes('auth session missing')
  ) {
    return 'Your sign-in session has expired. Please sign in again.';
  }

  if (
    normalized.includes('network') ||
    normalized.includes('fetch failed') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('timeout') ||
    normalized.includes('offline')
  ) {
    return 'Network unavailable. Please check your internet connection and try again.';
  }

  return fallback;
}
