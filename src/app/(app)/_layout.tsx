import Stack from 'expo-router/stack';

import { useRouteGuards } from '@/features/access';
import { StructureProvider } from '@/features/structure';
import { TenantProvider } from '@/features/tenants';

export default function AppGroupLayout() {
  const guards = useRouteGuards();

  return (
    <StructureProvider>
      <TenantProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Protected
            guard={guards.canAccessWardenRoutes}
            redirectTo={guards.wardenRedirectTo}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="structure/building/[buildingId]" />
            <Stack.Screen name="structure/floor/[floorId]" />
            <Stack.Screen name="structure/room/[roomId]" />
            <Stack.Screen name="tenants/[tenantId]" />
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
      </TenantProvider>
    </StructureProvider>
  );
}
