import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, StatusBadge } from '@/components/ui';
import { ROOMS_PLANNED_CAPABILITIES } from '@/features/modules';

export default function RoomsScreen() {
  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="Rooms"
          subtitle="Buildings, floors, rooms & beds"
          rightAction={<StatusBadge label="Foundation" tone="info" />}
        />
      }>
      <FoundationBanner message="Room and bed inventory management will be built in a future stage. No buildings or beds exist yet." />

      <EmptyState
        icon="rooms"
        title="Rooms & Bed Inventory"
        description="This screen will let owners and wardens organise buildings, floors, rooms, and individual bed capacity so vacancies are always clear."
      />

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle="Core structure defined for upcoming stages"
        items={ROOMS_PLANNED_CAPABILITIES}
      />
    </ScreenContainer>
  );
}
