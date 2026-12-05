import { router } from 'expo-router';

import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, ListRow, SectionHeader, StatusBadge, SurfaceCard } from '@/components/ui';
import { useAccess, usePermissions } from '@/features/access';
import { PAYMENTS_PLANNED_CAPABILITIES } from '@/features/modules';
import { APP_ROUTES } from '@/types/navigation';
import { formatIndianDate, formatInr } from '@/utils/format';

export default function PaymentsScreen() {
  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const sampleDate = formatIndianDate(new Date());

  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="Payments"
          subtitle={
            activeProperty
              ? `${activeProperty.name} · Rent dues & deposits`
              : 'Rent dues, collections & deposits'
          }
          rightAction={
            <StatusBadge
              label={permissions.canManagePayments ? 'Owner · Manage' : 'Warden · Read-Only'}
              tone={permissions.canManagePayments ? 'success' : 'info'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canManagePayments
            ? 'Rent calculations are previewed locally. Payment recording, allocations, reversals, and security deposit updates are restricted to the property owner.'
            : 'Wardens have read-only visibility into rent schedules, payment status, and security deposits. Recording or reversing payments is restricted to the property owner.'
        }
      />

      <SectionHeader
        title="Rent Calculation Preview"
        subtitle={
          permissions.canManageRentAgreements
            ? 'Deterministic rent agreement terms & monthly/daily proration'
            : 'Read-only view of deterministic rent proration rules'
        }
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Rent Agreements & Calculation Preview"
          subtitle={
            permissions.canManageRentAgreements
              ? 'Test monthly/daily cycles, mid-period rent changes, and role rules'
              : 'Inspect monthly/daily cycles and proration schedules (read-only)'
          }
          leadingIcon="rupee"
          trailingAccessory={
            <StatusBadge
              label={permissions.canManageRentAgreements ? 'Owner' : 'Read-Only'}
              tone="info"
            />
          }
          showChevron
          onPress={() => router.push(APP_ROUTES.RENT_PREVIEW)}
        />
      </SurfaceCard>

      <EmptyState
        icon="payments"
        title="Rent & Payment Ledger"
        description={
          permissions.canManagePayments
            ? 'Manage monthly and daily rent dues, full and partial payments, advances, security deposits, and audited reversals.'
            : 'View monthly and daily rent dues, recorded collections, and deposit balances for your assigned property.'
        }
      />

      <SectionHeader
        title="Formatting Conventions"
        subtitle="INR and Indian date display standards"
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
