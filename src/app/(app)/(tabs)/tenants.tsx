import { router } from 'expo-router';

import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, ListRow, SectionHeader, StatusBadge, SurfaceCard } from '@/components/ui';
import { useAccess, usePermissions } from '@/features/access';
import { TENANTS_PLANNED_CAPABILITIES } from '@/features/modules';
import { APP_ROUTES } from '@/types/navigation';

export default function TenantsScreen() {
  const { activeProperty } = useAccess();
  const permissions = usePermissions();

  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="Tenants"
          subtitle={
            activeProperty
              ? `${activeProperty.name} · Residents & stays`
              : 'Residents, stays & allocations'
          }
          rightAction={
            <StatusBadge
              label={permissions.canManageTenants ? 'Operational' : 'Restricted'}
              tone={permissions.canManageTenants ? 'success' : 'neutral'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canManageRentAgreements
            ? 'Owners and active wardens can manage resident stays and bed transfers once the directory UI connects. Rent agreements remain owner-managed.'
            : 'Wardens can handle resident profiles, check-ins, checkouts, and bed transfers for this active property. Rent agreements are view-only.'
        }
      />

      <SectionHeader
        title="Stay-Bound Rent Agreements"
        subtitle={
          permissions.canManageRentAgreements
            ? 'Stage 04 calculation engine & agreement management preview'
            : 'Stage 04 read-only calculation & proration preview'
        }
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Rent Agreement & Proration Preview"
          subtitle={
            permissions.canManageRentAgreements
              ? 'Inspect agreement lifecycle, versioned terms, and checkout/transfer stops'
              : 'View agreed rent terms, scheduled dues, and checkout stop calculations'
          }
          leadingIcon="payments"
          trailingAccessory={
            <StatusBadge
              label={permissions.canManageRentAgreements ? 'Owner' : 'View Only'}
              tone="info"
            />
          }
          showChevron
          onPress={() => router.push(APP_ROUTES.RENT_PREVIEW)}
        />
      </SurfaceCard>

      <EmptyState
        icon="tenants"
        title="Tenant Directory"
        description="Hold active and past resident records, room and bed assignments, monthly or daily rent agreements, and move-out records."
      />

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle="Designed to replace paper admission registers"
        items={TENANTS_PLANNED_CAPABILITIES}
      />
    </ScreenContainer>
  );
}
