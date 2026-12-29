export type NativeGoogleSignInResult =
  | { status: 'success'; idToken: string; rawNonce: string }
  | { status: 'cancelled' }
  | { status: 'no_account' }
  | { status: 'error'; message: string };

/**
 * Web / non-native fallback.
 * Metro resolves `native-google-auth.native.ts` on Android and iOS, ensuring
 * `react-native-nitro-google-signin` and `react-native-nitro-modules` are never
 * imported or bundled on web.
 */
export async function signInWithNativeGoogle(): Promise<NativeGoogleSignInResult> {
  return {
    status: 'error',
    message: 'Native Google Sign-In is only available on mobile devices.',
  };
}

export async function signOutNativeGoogle(): Promise<void> {
  // No-op on web.
}
