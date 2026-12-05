import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import { EmptyState, StatusBadge } from '@/components/ui';
import { useAccess, usePermissions } from '@/features/access';
import { ROOMS_PLANNED_CAPABILITIES } from '@/features/modules';

export default function RoomsScreen() {
  const { activeProperty } = useAccess();
  const permissions = usePermissions();

  return (
    <ScreenContainer
      hasBottomTabBar
      header={
        <ScreenHeader
          title="Rooms"
          subtitle={
            activeProperty
              ? `${activeProperty.name} · Buildings, floors & beds`
              : 'Buildings, floors, rooms & beds'
          }
          rightAction={
            <StatusBadge
              label={permissions.canManageRooms ? 'Owner · Manage' : 'Warden · View Only'}
              tone={permissions.canManageRooms ? 'success' : 'info'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canManageRooms
            ? 'Room and bed inventory editing UI will connect in the upcoming inventory stage. Only property owners can create or modify buildings, rooms, and beds.'
            : 'You have read-only warden access to view room and bed availability for this property. Building and bed changes are restricted to the property owner.'
        }
      />

      <EmptyState
        icon="rooms"
        title="Rooms & Bed Inventory"
        description={
          permissions.canManageRooms
            ? 'Define buildings, floors, rooms, and individual bed capacity so vacancies are always clear.'
            : 'Inspect room and bed occupancy availability during walk-in enquiries and check-ins.'
        }
      />

      <PlannedCapabilityList
        title="Planned in This Module"
        subtitle={
          permissions.canManageRooms
            ? 'Owner inventory management capabilities'
            : 'View-only inventory overview for wardens'
        }
        items={ROOMS_PLANNED_CAPABILITIES}
      />
    </ScreenContainer>
  );
}
