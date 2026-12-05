import { router } from 'expo-router';

import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, ListRow, SectionHeader, StatusBadge, SurfaceCard } from '@/components/ui';
import { TENANTS_PLANNED_CAPABILITIES } from '@/features/modules';
import { APP_ROUTES } from '@/types/navigation';

export default function TenantsScreen() {
  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="Tenants"
          subtitle="Residents, stays & allocations"
          rightAction={<StatusBadge label="Foundation" tone="info" />}
        />
      }>
      <FoundationBanner message="Tenant directory persistence is not connected yet. Use the Stage 04 preview below to verify stay-bound rent agreements and checkout proration." />

      <SectionHeader
        title="Stay-Bound Rent Agreements"
        subtitle="Stage 04 calculation engine & transfer stop rules"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Rent Agreement & Proration Preview"
          subtitle="Inspect agreement lifecycle, versioned terms, and checkout/transfer stops"
          leadingIcon="payments"
          trailingAccessory={<StatusBadge label="Stage 04" tone="info" />}
          showChevron
          onPress={() => router.push(APP_ROUTES.RENT_PREVIEW)}
        />
      </SurfaceCard>

      <EmptyState
        icon="tenants"
        title="Tenant Directory"
        description="This screen will hold active and past resident records, room and bed assignments, monthly or daily rent agreements, and move-out records."
      />

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle="Designed to replace paper admission registers"
        items={TENANTS_PLANNED_CAPABILITIES}
      />
    </ScreenContainer>
  );
}
