import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';

/**
 * Safety route matching the native redirect URI path (binro-pg://google-auth).
 * Actual PKCE code exchange is executed inside AuthProvider; this prevents
 * Expo Router from ever displaying an unmatched-route screen on Android.
 */
export default function GoogleAuthCallbackScreen() {
  const router = useRouter();
  const { isInitialized, isAuthenticating } = useAuth();

  useEffect(() => {
    if (isInitialized && !isAuthenticating) {
      router.replace('/(tabs)');
    }
  }, [isInitialized, isAuthenticating, router]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <BrandedScreenBackground gradientId="googleAuthCallbackBgGrad" />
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
