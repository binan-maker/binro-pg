import { router } from 'expo-router';

import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, ListRow, SectionHeader, StatusBadge, SurfaceCard } from '@/components/ui';
import { PAYMENTS_PLANNED_CAPABILITIES } from '@/features/modules';
import { APP_ROUTES } from '@/types/navigation';
import { formatIndianDate, formatInr } from '@/utils/format';

export default function PaymentsScreen() {
  const sampleDate = formatIndianDate(new Date());

  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="Payments"
          subtitle="Rent dues, collections & deposits"
          rightAction={<StatusBadge label="Foundation" tone="info" />}
        />
      }>
      <FoundationBanner message="Rent calculations are previewed locally in Stage 04. Payment entry, receipts, deposits, and ledger corrections remain excluded until Stage 05." />

      <SectionHeader
        title="Stage 04 Preview"
        subtitle="Deterministic rent agreement terms & monthly/daily proration"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Rent Agreements & Calculation Preview"
          subtitle="Test monthly/daily cycles, mid-period rent changes, and role rules"
          leadingIcon="rupee"
          trailingAccessory={<StatusBadge label="Preview" tone="info" />}
          showChevron
          onPress={() => router.push(APP_ROUTES.RENT_PREVIEW)}
        />
      </SurfaceCard>

      <EmptyState
        icon="payments"
        title="Rent & Payment Ledger"
        description="This screen will manage monthly and daily rent dues, full and partial payments, advances, security deposits, and audited payment corrections."
      />

      <SectionHeader
        title="Formatting Conventions"
        subtitle="INR and Indian date display standards prepared for Stage 02+"
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Currency Format (INR)"
          subtitle="Standard Indian numbering grouping"
          leadingIcon="rupee"
          trailingText={formatInr(0)}
          showDivider
        />
        <ListRow
          title="Date Format (India)"
          subtitle="Clear DD MMM YYYY operational dates"
          leadingIcon="schedule"
          trailingText={sampleDate}
        />
      </SurfaceCard>

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle="Built for reliable, tamper-evident financial records"
        items={PAYMENTS_PLANNED_CAPABILITIES}
      />
    </ScreenContainer>
  );
}
