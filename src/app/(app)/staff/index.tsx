import { router } from 'expo-router';

import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, StatusBadge } from '@/components/ui';
import { STAFF_PLANNED_CAPABILITIES } from '@/features/modules';
import { APP_ROUTES } from '@/types/navigation';

export default function StaffScreen() {
  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Staff & Wardens"
          subtitle="Invitations & property permissions"
          showBack
          rightAction={<StatusBadge label="Owner" tone="neutral" />}
        />
      }>
      <FoundationBanner message="Staff invitations and role-based permissions will be connected with Supabase in a future stage." />

      <EmptyState
        icon="staff"
        title="Team & Warden Access"
        description="PG owners will use this screen to invite wardens, assign property-specific permissions, and oversee payment corrections."
        actionLabel="Preview Invitation Screen"
        onActionPress={() => router.push(APP_ROUTES.INVITE)}
      />

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle="Owner-controlled staff access"
        items={STAFF_PLANNED_CAPABILITIES}
      />
    </ScreenContainer>
  );
}
