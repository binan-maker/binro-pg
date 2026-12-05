import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, StatusBadge } from '@/components/ui';
import { REPORTS_PLANNED_CAPABILITIES } from '@/features/modules';

export default function ReportsScreen() {
  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Reports"
          subtitle="Occupancy, collections & audit trail"
          showBack
          rightAction={<StatusBadge label="Foundation" tone="info" />}
        />
      }>
      <FoundationBanner message="Analytics, collection summaries, and audit history are not computed in Stage 01." />

      <EmptyState
        icon="reports"
        title="Reports & Audit History"
        description="This screen will provide clear monthly collection registers, pending rent lists, occupancy snapshots, and owner-visible financial audit logs."
      />

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle="Built to replace manual register reconciliation"
        items={REPORTS_PLANNED_CAPABILITIES}
      />
    </ScreenContainer>
  );
}
