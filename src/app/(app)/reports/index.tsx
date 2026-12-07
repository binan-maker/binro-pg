import { router } from 'expo-router';

import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import {
  EmptyState,
  ListRow,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { useAccess, usePermissions } from '@/features/access';
import { REPORTS_PLANNED_CAPABILITIES } from '@/features/modules';
import { APP_ROUTES } from '@/types/navigation';

export default function ReportsScreen() {
  const { activeProperty } = useAccess();
  const permissions = usePermissions();

  const canOpenAuditHistory =
    permissions.canViewAuditReports &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const visibleCapabilities = permissions.canViewAuditReports
    ? REPORTS_PLANNED_CAPABILITIES
    : REPORTS_PLANNED_CAPABILITIES.filter((item) => !item.ownerOnly);

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Reports"
          subtitle={
            activeProperty
              ? `${activeProperty.name} · Occupancy & collections`
              : 'Occupancy, collections & audit trail'
          }
          showBack
          rightAction={
            <StatusBadge
              label={permissions.canViewAuditReports ? 'Owner' : 'Operational'}
              tone={permissions.canViewAuditReports ? 'success' : 'info'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canViewAuditReports
            ? 'Collection registers, occupancy summaries, and full financial audit logs are scoped to the selected PG property.'
            : 'Operational occupancy and collection summaries are scoped to this property. Financial audit logs are restricted to the property owner.'
        }
      />

      {canOpenAuditHistory ? (
        <>
          <SectionHeader
            title="Audit & Oversight"
            subtitle="Owner-only chronological trail of financial events"
          />
          <SurfaceCard padded={false}>
            <ListRow
              leadingIcon="shield"
              title="Financial Audit History"
              subtitle="Inspect rent payments, allocations, security deposits, and billing updates in IST"
              showChevron
              onPress={() => router.push(APP_ROUTES.REPORTS_AUDIT)}
              accessibilityLabel="Open Financial Audit History"
            />
          </SurfaceCard>
        </>
      ) : null}

      <EmptyState
        icon="reports"
        title="Reports & Summaries"
        description={
          permissions.canViewAuditReports
            ? 'Inspect monthly collection registers, pending rent lists, occupancy snapshots, and owner-only financial audit logs.'
            : 'Inspect monthly collection registers, pending rent lists, and occupancy snapshots for your assigned property.'
        }
      />

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle={
          permissions.canViewAuditReports
            ? 'Full register and audit visibility for property owners'
            : 'Operational reporting scope for active wardens'
        }
        items={visibleCapabilities}
      />
    </ScreenContainer>
  );
}
