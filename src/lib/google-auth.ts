import { Platform } from 'react-native';

export const APP_SCHEME = 'binro-pg';
export const WEB_GOOGLE_AUTH_CALLBACK_PATH = '/auth/callback';

export type OAuthCallbackParams = {
  code: string | null;
  error: string | null;
  errorDescription: string | null;
};

/**
 * Returns the web PKCE OAuth redirect URI for Supabase browser sign-in.
 */
export function getWebGoogleAuthRedirectUri(): string {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location?.origin) {
    return '';
  }
  return `${window.location.origin}${WEB_GOOGLE_AUTH_CALLBACK_PATH}`;
}

function splitUrlParts(rawUrl: string): {
  scheme: string;
  authorityAndPath: string;
  query: string;
  hash: string;
} | null {
  const trimmed = rawUrl.trim();
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(trimmed);
  if (!schemeMatch) {
    return null;
  }

  const scheme = schemeMatch[1].toLowerCase();
  const remainder = trimmed.slice(schemeMatch[0].length);

  const hashIndex = remainder.indexOf('#');
  const beforeHash = hashIndex >= 0 ? remainder.slice(0, hashIndex) : remainder;
  const hash = hashIndex >= 0 ? remainder.slice(hashIndex + 1) : '';

  const queryIndex = beforeHash.indexOf('?');
  const authorityAndPath = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
  const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '';

  return { scheme, authorityAndPath, query, hash };
}

function getQueryParam(rawParams: string, targetKey: string): string | null {
  if (!rawParams) {
    return null;
  }
  const pairs = rawParams.split('&');
  for (const pair of pairs) {
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    const rawKey = eqIndex >= 0 ? pair.slice(0, eqIndex) : pair;
    const rawValue = eqIndex >= 0 ? pair.slice(eqIndex + 1) : '';
    try {
      const decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      if (decodedKey === targetKey) {
        return decodeURIComponent(rawValue.replace(/\+/g, ' '));
      }
    } catch {
      if (rawKey === targetKey) {
        return rawValue;
      }
    }
  }
  return null;
}

/**
 * Returns true only for the web Google OAuth callback URL (/auth/callback).
 * Leaves all deep links (such as binro-pg://invite/<token>) untouched.
 */
export function isWebGoogleAuthCallbackUrl(url: string): boolean {
  if (!url) {
    return false;
  }

  const parts = splitUrlParts(url);
  if (!parts || (parts.scheme !== 'http' && parts.scheme !== 'https')) {
    return false;
  }

  const slashIndex = parts.authorityAndPath.indexOf('/');
  const pathname = slashIndex >= 0 ? parts.authorityAndPath.slice(slashIndex) : '/';
  const normalizedPath = pathname.replace(/\/+$/g, '');
  return normalizedPath === WEB_GOOGLE_AUTH_CALLBACK_PATH;
}

/**
 * Parses PKCE authorization code and OAuth error parameters from a web callback URL.
 * Pure TypeScript parsing avoids Hermes URLSearchParams incompatibilities.
 * Does not accept implicit access/refresh tokens from fragments and never logs values.
 */
export function parseOAuthCallbackParams(url: string): OAuthCallbackParams {
  const parts = splitUrlParts(url);
  if (!parts) {
    return {
      code: null,
      error: 'invalid_callback',
      errorDescription: null,
    };
  }

  let error = getQueryParam(parts.query, 'error');
  let errorDescription = getQueryParam(parts.query, 'error_description');

  // Some OAuth providers return error info in the URL fragment; read errors only.
  if (!error && !errorDescription && parts.hash) {
    error = getQueryParam(parts.hash, 'error');
    errorDescription = getQueryParam(parts.hash, 'error_description');
  }

  return {
    code: getQueryParam(parts.query, 'code'),
    error,
    errorDescription,
  };
}

/**
 * Maps native Google Sign-In, OAuth, Supabase, and network errors to concise,
 * safe user-facing messages. Never exposes tokens, nonces, or credentials.
 */
export function mapAuthErrorMessage(
  error: unknown,
  fallback = 'Unable to sign in with Google. Please try again.'
): string {
  if (!error) {
    return fallback;
  }

  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : typeof error === 'object' &&
            'message' in error &&
            typeof (error as { message: unknown }).message === 'string'
          ? (error as { message: string }).message
          : '';

  const normalized = raw.toLowerCase();

  if (!normalized) {
    return fallback;
  }
  if (normalized.includes('access_denied') || normalized.includes('cancel')) {
    return 'Google sign-in was cancelled.';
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
  if (normalized.includes('play services')) {
    return 'Google Play Services are unavailable or outdated on this device.';
  }
  if (
    normalized.includes('developer_error') ||
    normalized.includes('sha-1') ||
    normalized.includes('sha1') ||
    normalized.includes('unregistered_on_api_console')
  ) {
    return 'Google Sign-In configuration mismatch (SHA-1, package name, or Web Client ID).';
  }
  if (normalized.includes('nonce')) {
    return 'Sign-in security verification failed. Please tap Continue with Google again.';
  }
  if (normalized.includes('no credential') || normalized.includes('no google account')) {
    return 'No Google account is available on this device. Please add a Google account and try again.';
  }
  if (
    normalized.includes('redirect_uri') ||
    normalized.includes('redirect uri') ||
    normalized.includes('redirect url')
  ) {
    return 'Sign-in redirect configuration mismatch. Please contact support.';
  }
  if (
    normalized.includes('provider is not enabled') ||
    normalized.includes('unsupported provider')
  ) {
    return 'Google sign-in is not enabled right now. Please contact support.';
  }
  if (
    normalized.includes('invalid_client') ||
    normalized.includes('invalid oauth') ||
    normalized.includes('audience')
  ) {
    return 'Google sign-in client configuration is invalid. Please contact support.';
  }
  if (
    normalized.includes('pkce') ||
    normalized.includes('code verifier') ||
    normalized.includes('invalid_grant')
  ) {
    return 'Your sign-in session expired. Please tap Continue with Google to try again.';
  }
  if (normalized.includes('missing_code') || normalized.includes('invalid_callback')) {
    return 'Did not receive a valid sign-in response. Please try again.';
  }
  if (normalized.includes('id token') || normalized.includes('idtoken')) {
    return 'Could not verify your Google identity token. Please try again.';
  }
  if (normalized.includes('session')) {
    return 'Unable to verify your sign-in session. Please try again.';
  }

  return fallback;
}
