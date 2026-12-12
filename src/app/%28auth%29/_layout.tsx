import Stack from 'expo-router/stack';

import { useRouteGuards } from '@/features/access';

export default function AuthLayout() {
  const guards = useRouteGuards();

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected
        guard={guards.canAccessSignIn}
        redirectTo={guards.signInRedirectTo}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="verify-otp" />
      </Stack.Protected>

      <Stack.Protected
        guard={guards.canAccessSignUp}
        redirectTo={guards.signUpRedirectTo}>
        <Stack.Screen name="sign-up" />
      </Stack.Protected>

      <Stack.Protected
        guard={guards.canAccessOnboarding}
        redirectTo={guards.onboardingRedirectTo}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>

      <Stack.Protected
        guard={guards.canAccessNoAccess}
        redirectTo={guards.noAccessRedirectTo}>
        <Stack.Screen name="no-access" />
      </Stack.Protected>

      <Stack.Protected
        guard={guards.canAccessIncomingTransfer}
        redirectTo={guards.incomingTransferRedirectTo}>
        <Stack.Screen name="ownership-transfer" />
      </Stack.Protected>

      <Stack.Screen name="invite" />
    </Stack>
  );
}
