import Stack from 'expo-router/stack';

import { useRouteGuards } from '@/features/access';

export default function AppGroupLayout() {
  const guards = useRouteGuards();

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected
        guard={guards.canAccessWardenRoutes}
        redirectTo={guards.wardenRedirectTo}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="reports/index" />
        <Stack.Screen name="settings/index" />
        <Stack.Screen name="rent-preview/index" />
      </Stack.Protected>

      <Stack.Protected
        guard={guards.canAccessOwnerRoutes}
        redirectTo={guards.ownerRedirectTo}>
        <Stack.Screen name="staff/index" />
      </Stack.Protected>
    </Stack>
  );
}
