import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, StatusBadge } from '@/components/ui';
import { useAccess, usePermissions } from '@/features/access';
import { REPORTS_PLANNED_CAPABILITIES } from '@/features/modules';

export default function ReportsScreen() {
  const { activeProperty } = useAccess();
  const permissions = usePermissions();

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
