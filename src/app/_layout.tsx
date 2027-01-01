import {
  DefaultTheme,
  Slot,
  Stack,
  ThemeProvider,
  usePathname,
  useRouter,
  type Theme,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { LoginScreen } from '@/components/auth/login-screen';
import { OnboardingScreen } from '@/components/auth/onboarding-screen';
import { ProfileErrorScreen } from '@/components/auth/profile-error-screen';
import { AddPropertyModalHost } from '@/components/property/add-property-modal';
import { ThreeDotLoader } from '@/components/ui/three-dot-loader';
import { BrandedBackground, Colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/context/auth-context';
import { PropertyProvider } from '@/context/property-context';
import {
  startAppLaunchTracking,
  trackAppLaunchFailed,
} from '@/lib/launch-analytics';
import { ONBOARDING_ROUTE_PATH, resolveAppGateState } from '@/lib/onboarding';

SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
  anchor: '(tabs)',
};

const binroLightTheme: Theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Colors.light.primary,
    background: BrandedBackground.baseColor,
    card: Colors.light.surface,
    text: Colors.light.text,
    border: Colors.light.border,
  },
};

function RootNavigator({ gateState, userId }: { gateState: ReturnType<typeof resolveAppGateState>; userId: string | null }) {
  const router = useRouter();

  useEffect(() => {
    if (gateState === 'redirect_onboarding') {
      router.replace(ONBOARDING_ROUTE_PATH);
    } else if (gateState === 'redirect_home' || gateState === 'redirect_login') {
      router.replace('/(tabs)');
    }
  }, [gateState, router]);

  useEffect(() => {
    if (gateState === 'profile_error') {
      trackAppLaunchFailed('profile_check', 'profile_load_failed', userId);
    }
  }, [gateState, userId]);

  if (gateState === 'callback') {
    return <Slot />;
  }

  if (gateState === 'loading' || gateState === 'redirect_home') {
    return (
      <View style={styles.loadingContainer} accessibilityLabel="Loading BinRo PG">
        <ThreeDotLoader />
      </View>
    );
  }

  if (gateState === 'login' || gateState === 'redirect_login') {
    return <LoginScreen />;
  }

  if (gateState === 'profile_error') {
    return <ProfileErrorScreen />;
  }

  if (gateState === 'onboarding' || gateState === 'redirect_onboarding') {
    return <OnboardingScreen key={userId ?? 'no-user'} />;
  }

  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: BrandedBackground.baseColor },
        }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="finance" />
        <Stack.Screen name="tenants" />
        <Stack.Screen name="property" />
        <Stack.Screen name="bookings" />
        <Stack.Screen name="agreements" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="staff" />
        <Stack.Screen name="settings" />
      </Stack>
      <AddPropertyModalHost />
    </>
  );
}

function RootShell() {
  const { user, profile, profileStatus, isInitialized } = useAuth();
  const pathname = usePathname();

  const gateState = resolveAppGateState({
    isInitialized,
    sessionUserId: user?.id ?? null,
    profileStatus,
    profile,
    pathname,
  });

  const readyToDismissSplash = gateState !== 'loading' && gateState !== 'redirect_home';

  return (
    <>
      <StatusBar style="dark" />
      <AnimatedSplashOverlay readyToDismiss={readyToDismissSplash} />
      <PropertyProvider>
        <RootNavigator gateState={gateState} userId={user?.id ?? null} />
      </PropertyProvider>
    </>
  );
}

export default function RootLayout() {
  useEffect(() => {
    return startAppLaunchTracking();
  }, []);

  return (
    <ThemeProvider value={binroLightTheme}>
      <AuthProvider>
        <RootShell />
      </AuthProvider>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
