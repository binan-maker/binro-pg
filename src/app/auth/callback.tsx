import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';

/**
 * Web PKCE OAuth callback route (/auth/callback).
 * Exchanges the authorization code returned by Google/Supabase for a persistent session,
 * then navigates into the app (or back to the Login Screen on error).
 */
export default function AuthCallbackScreen() {
  const router = useRouter();
  const { completeOAuthCallback } = useAuth();
  const handledRef = useRef(false);

  useEffect(() => {
    if (handledRef.current) {
      return;
    }
    if (typeof window === 'undefined' || !window.location?.href) {
      return;
    }

    handledRef.current = true;
    const currentUrl = window.location.href;

    void completeOAuthCallback(currentUrl).finally(() => {
      router.replace('/(tabs)');
    });
  }, [completeOAuthCallback, router]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <BrandedScreenBackground gradientId="authCallbackBgGrad" />
      <View style={styles.container}>
        <ActivityIndicator size="large" color={Colors.light.primary} />
        <Text style={styles.statusText}>Completing sign-in…</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
  },
  statusText: {
    fontSize: 15,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
});
