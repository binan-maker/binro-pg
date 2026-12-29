import * as Crypto from 'expo-crypto';
import {
  GoogleOneTapSignIn,
  isCancelledResponse,
  isErrorWithCode,
  isNoSavedCredentialFoundResponse,
  isSuccessResponse,
  statusCodes,
} from 'react-native-nitro-google-signin';

import { mapAuthErrorMessage } from '@/lib/google-auth';
import type { NativeGoogleSignInResult } from '@/lib/native-google-auth';

const GOOGLE_WEB_CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Generates a fresh 256-bit cryptographically secure raw nonce and its
 * lowercase SHA-256 hex digest for Google ID token replay protection.
 * - Digest is passed to Google Credential Manager (`configure({ nonce })`).
 * - Raw nonce is passed to `supabase.auth.signInWithIdToken({ nonce })`.
 */
async function createSecureNoncePair(): Promise<{ rawNonce: string; nonceDigest: string }> {
  const randomBytes = await Crypto.getRandomBytesAsync(32);
  const rawNonce = bytesToHex(randomBytes);
  const nonceDigest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    rawNonce
  );
  return { rawNonce, nonceDigest: nonceDigest.toLowerCase() };
}

function getConfiguredWebClientId(): { webClientId: string | null; error: string | null } {
  const raw = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? '';
  if (!raw) {
    return {
      webClientId: null,
      error:
        'Google Sign-In is not configured yet. Please set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to your Google Web OAuth Client ID.',
    };
  }
  if (!raw.endsWith(GOOGLE_WEB_CLIENT_ID_SUFFIX)) {
    return {
      webClientId: null,
      error: 'Invalid Google Web OAuth Client ID configuration. Check EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID.',
    };
  }
  return { webClientId: raw, error: null };
}

function mapNativeGoogleError(error: unknown): string {
  if (isErrorWithCode(error)) {
    switch (error.code) {
      case statusCodes.SIGN_IN_CANCELLED:
        return 'Google sign-in was cancelled.';
      case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
        return 'Google Play Services are unavailable or need to be updated on this device.';
      case statusCodes.DEVELOPER_ERROR:
        return 'Google Sign-In configuration error (DEVELOPER_ERROR). Verify package com.binro.pg, SHA-1 fingerprints, and the Web OAuth Client ID.';
      case statusCodes.IN_PROGRESS:
        return 'Google sign-in is already in progress. Please try again.';
      case statusCodes.SIGN_IN_REQUIRED:
        return 'Please select a Google account to continue.';
      case statusCodes.ONE_TAP_START_FAILED:
      default:
        return mapAuthErrorMessage(
          error.message,
          'Unable to start native Google sign-in. Please try again.'
        );
    }
  }

  return mapAuthErrorMessage(error, 'Unable to sign in with Google. Please try again.');
}

/**
 * Launches the genuine native Android Credential Manager Google account picker
 * (GetSignInWithGoogleOption — shows all device accounts and "Add another account")
 * without opening Chrome, a custom tab, or any embedded browser.
 *
 * Returns the verified Google ID token and matching raw nonce for Supabase.
 * Never logs tokens, nonces, or client IDs.
 */
export async function signInWithNativeGoogle(): Promise<NativeGoogleSignInResult> {
  const { webClientId, error: configError } = getConfiguredWebClientId();
  if (!webClientId) {
    return {
      status: 'error',
      message: configError ?? 'Google Sign-In is not configured yet.',
    };
  }

  try {
    const { rawNonce, nonceDigest } = await createSecureNoncePair();

    GoogleOneTapSignIn.configure({
      webClientId,
      nonce: nonceDigest,
      autoSelectOnSignIn: false,
    });

    await GoogleOneTapSignIn.checkPlayServices(true);

    // Explicitly opens the native Google account chooser dialog (all accounts + Add account)
    // on Android via Credential Manager without redirecting to Chrome.
    const response = await GoogleOneTapSignIn.presentExplicitSignIn();

    if (isCancelledResponse(response)) {
      return { status: 'cancelled' };
    }

    if (isNoSavedCredentialFoundResponse(response)) {
      return { status: 'no_account' };
    }

    if (!isSuccessResponse(response)) {
      return {
        status: 'error',
        message: 'Google sign-in did not complete. Please try again.',
      };
    }

    const idToken = response.data.idToken?.trim();
    if (!idToken) {
      return {
        status: 'error',
        message: 'Google did not return an identity token. Please try again.',
      };
    }

    return {
      status: 'success',
      idToken,
      rawNonce,
    };
  } catch (error) {
    if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) {
      return { status: 'cancelled' };
    }
    return {
      status: 'error',
      message: mapNativeGoogleError(error),
    };
  }
}

export async function signOutNativeGoogle(): Promise<void> {
  try {
    await GoogleOneTapSignIn.signOut();
  } catch {
    // Ignore native sign-out errors so Supabase sign-out always completes cleanly.
  }
}
