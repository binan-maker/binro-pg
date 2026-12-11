import { useEffect } from 'react';
import { DefaultTheme, ThemeProvider } from 'expo-router';
import Stack from 'expo-router/stack';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AccessProvider, useRouteGuards } from '@/features/access';
import { AuthProvider } from '@/features/auth';
import { WardenInviteProvider } from '@/features/invitations';
import { OnboardingProvider } from '@/features/onboarding';
import { OwnershipProvider } from '@/features/ownership';
import { useTheme } from '@/hooks/use-theme';

SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore if splash screen is already hidden or unavailable on web.
});

function RootNavigator() {
  const guards = useRouteGuards();

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected
        guard={guards.canAccessLoading}
        redirectTo={guards.loadingRedirectTo}>
        <Stack.Screen name="loading" />
      </Stack.Protected>

      <Stack.Protected
        guard={guards.canAccessApp}
        redirectTo={guards.appRedirectTo}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>

      <Stack.Screen name="(auth)" />
    </Stack>
  );
}

export default function RootLayout() {
  const { colors } = useTheme();

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {
      // Ignore splash hide errors in non-native environments.
    });
  }, []);

  const navigationTheme = {
    ...DefaultTheme,
    colors: {
      ...DefaultTheme.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.textPrimary,
      border: colors.border,
      notification: colors.primary,
    },
  };

  return (
    <SafeAreaProvider>
      <ThemeProvider value={navigationTheme}>
        <AuthProvider>
          <OnboardingProvider>
            <AccessProvider>
              <OwnershipProvider>
                <WardenInviteProvider>
                  <StatusBar style="dark" />
                  <RootNavigator />
                </WardenInviteProvider>
              </OwnershipProvider>
            </AccessProvider>
          </OnboardingProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
