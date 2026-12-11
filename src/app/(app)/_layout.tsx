import Stack from 'expo-router/stack';

import { useRouteGuards } from '@/features/access';
import { AgreementProvider } from '@/features/agreements';
import { DepositProvider } from '@/features/deposits';
import { HomeProvider } from '@/features/home';
import { PaymentProvider } from '@/features/payments';
import { ReportsProvider } from '@/features/reports';
import { StayProvider } from '@/features/stays';
import { StructureProvider } from '@/features/structure';
import { TenantProvider } from '@/features/tenants';

export default function AppGroupLayout() {
  const guards = useRouteGuards();

  return (
    <StructureProvider>
      <TenantProvider>
        <StayProvider>
          <AgreementProvider>
            <PaymentProvider>
              <DepositProvider>
                <HomeProvider>
                  <ReportsProvider>
                    <Stack screenOptions={{ headerShown: false }}>
                      <Stack.Protected
                        guard={guards.canAccessWardenRoutes}
                        redirectTo={guards.wardenRedirectTo}>
                        <Stack.Screen name="(tabs)" />
                        <Stack.Screen name="structure/building/[buildingId]" />
                        <Stack.Screen name="structure/floor/[floorId]" />
                        <Stack.Screen name="structure/room/[roomId]" />
                        <Stack.Screen name="tenants/[tenantId]" />
                        <Stack.Screen name="stays/allocate" />
                        <Stack.Screen name="stays/transfer" />
                        <Stack.Screen name="payments/[paymentId]" />
                        <Stack.Screen name="deposits/index" />
                        <Stack.Screen name="deposits/[depositId]" />
                        <Stack.Screen name="reports/index" />
                        <Stack.Screen name="reports/monthly-collection" />
                        <Stack.Screen name="reports/pending-rent" />
                        <Stack.Screen name="reports/occupancy" />
                        <Stack.Screen name="reports/active-tenants" />
                        <Stack.Screen name="reports/security-deposits" />
                        <Stack.Screen name="settings/index" />
                        <Stack.Screen name="rent-preview/index" />
                      </Stack.Protected>

                      <Stack.Protected
                        guard={guards.canAccessOwnerRoutes}
                        redirectTo={guards.ownerRedirectTo}>
                        <Stack.Screen name="staff/index" />
                        <Stack.Screen name="settings/profile" />
                        <Stack.Screen name="settings/edit-property" />
                        <Stack.Screen name="settings/add-property" />
                        <Stack.Screen name="settings/archived-properties" />
                        <Stack.Screen name="settings/ownership-transfer" />
                        <Stack.Screen name="payments/record" />
                        <Stack.Screen name="payments/replace/[paymentId]" />
                        <Stack.Screen name="deposits/create" />
                        <Stack.Screen name="reports/audit" />
                      </Stack.Protected>
                    </Stack>
                  </ReportsProvider>
                </HomeProvider>
              </DepositProvider>
            </PaymentProvider>
          </AgreementProvider>
        </StayProvider>
      </TenantProvider>
    </StructureProvider>
  );
}
