import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import {
  ActionErrorBanner,
  OccupancyStatusBanner,
  type RoomSummary,
  StructureFormModal,
  type StructureFormModalConfig,
  StructureMetricsCard,
  doesRoomHaveActiveStay,
  formatOccupancyCount,
  sortBuildingsDeterministically,
  sortFloorsDeterministically,
  useStructure,
} from '@/features/structure';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildBuildingRoute,
  buildRoomRoute,
} from '@/types/navigation';

export default function FloorDetailScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ floorId?: string | string[] }>();
  const floorId = Array.isArray(params.floorId)
    ? params.floorId[0] ?? ''
    : params.floorId ?? '';

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    buildings,
    floors,
    beds,
    activeStays,
    occupancyStatus,
    loadStatus,
    loadError,
    occupancyError,
    actionError,
    isRefreshing,
    isMutating,
    getFloorSummary,
    getBuildingSummary,
    getRoomsForFloor,
    refreshStructure,
    createRoom,
    updateRoom,
    setRoomActive,
    clearActionError,
  } = useStructure();

  const [formConfig, setFormConfig] = useState<StructureFormModalConfig | null>(
    null
  );
  const [toggleRoomTarget, setToggleRoomTarget] =
    useState<RoomSummary | null>(null);

  const canManage = permissions.canManageRooms;
  const floorSummary = floorId ? getFloorSummary(floorId) : null;
  const parentBuilding = floorSummary
    ? getBuildingSummary(floorSummary.floor.buildingId)?.building ?? null
    : null;
  const rooms = floorId ? getRoomsForFloor(floorId) : [];

  const isParentBuildingInactive = parentBuilding
    ? !parentBuilding.isActive
    : false;
  const isFloorInactive = floorSummary ? !floorSummary.floor.isActive : false;
  const canAddRoomHere =
    canManage && !isParentBuildingInactive && !isFloorInactive;

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (floorSummary) {
      router.replace(buildBuildingRoute(floorSummary.floor.buildingId));
    } else {
      router.replace(APP_ROUTES.ROOMS);
    }
  };

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Floor"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming your active property permissions."
        />
      </ScreenContainer>
    );
  }

  const isInitialLoading = loadStatus === 'idle' || loadStatus === 'loading';

  const buildingNameById = new Map(buildings.map((b) => [b.id, b.name]));
  const availableFloorChoices = sortFloorsDeterministically(
    floors.filter(
      (f) =>
        (f.isActive &&
          buildings.some((b) => b.id === f.buildingId && b.isActive)) ||
        f.id === floorId
    )
  ).map((f) => ({
    floor: f,
    buildingName: buildingNameById.get(f.buildingId) ?? 'Building',
  }));

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => {
            void refreshStructure();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title={floorSummary?.floor.floorLabel ?? 'Floor'}
          subtitle={
            parentBuilding
              ? `${parentBuilding.name} · Rooms & capacity`
              : `${activeProperty.name} · Rooms`
          }
          showBack
          onBackPress={handleBack}
          rightAction={
            <StatusBadge
              label={canManage ? 'Owner · Manage' : 'Warden · Read Only'}
              tone={canManage ? 'success' : 'info'}
            />
          }
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading floor..."
          description="Fetching floor rooms and bed summary."
        />
      ) : loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Floor"
          message={loadError || 'Unable to load rooms for this floor.'}
          onRetry={() => {
            void refreshStructure();
          }}
        />
      ) : !floorSummary ? (
        <EmptyState
          icon="rooms"
          title="Floor Not Found"
          description="This floor does not exist in the currently selected property."
          actionLabel="Back to Rooms"
          onActionPress={() => router.replace(APP_ROUTES.ROOMS)}
        />
      ) : (
        <>
          <OccupancyStatusBanner
            occupancyStatus={occupancyStatus}
            occupancyError={occupancyError}
            isRetrying={isRefreshing}
            onRetry={() => {
              void refreshStructure();
            }}
          />

          <ActionErrorBanner message={actionError} onDismiss={clearActionError} />

          {isParentBuildingInactive || isFloorInactive ? (
            <View
              style={[
                styles.noticeBanner,
                {
                  backgroundColor: colors.warningSurface,
                  borderColor: colors.warningBorder,
                },
              ]}>
              <AppIcon name="warning" size="sm" color={colors.warning} />
              <AppText variant="caption" color="warning" style={styles.flexText}>
                {isParentBuildingInactive
                  ? 'The parent building is inactive. Rooms on this floor cannot accept new stays and new rooms cannot be created until the building is reactivated.'
                  : 'This floor is inactive. New rooms cannot be created and beds on this floor are unavailable for new stays until this floor is reactivated.'}
              </AppText>
            </View>
          ) : null}

          <StructureMetricsCard
            title={floorSummary.floor.floorLabel}
            subtitle={
              parentBuilding
                ? `${parentBuilding.name} · Display Order ${floorSummary.floor.sortOrder}`
                : `Display Order ${floorSummary.floor.sortOrder}`
            }
            badgeLabel={
              floorSummary.floor.isActive && !isParentBuildingInactive
                ? 'Active Floor'
                : 'Inactive / Unavailable'
            }
            badgeTone={
              floorSummary.floor.isActive && !isParentBuildingInactive
                ? 'success'
                : 'neutral'
            }
            metrics={[
              {
                label: 'Rooms',
                value: String(floorSummary.totalRooms),
                tone: 'primary',
              },
              {
                label: 'Total Beds',
                value: String(floorSummary.totalBeds),
              },
              {
                label: 'Active Beds',
                value: String(floorSummary.activeBeds),
              },
              {
                label: 'Occupied',
                value: formatOccupancyCount(
                  floorSummary.occupiedBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'warning' : 'muted',
              },
              {
                label: 'Available',
                value: formatOccupancyCount(
                  floorSummary.availableBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'success' : 'muted',
              },
              {
                label: 'Inactive Beds',
                value: String(floorSummary.inactiveBeds),
              },
            ]}
          />

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Rooms"
              subtitle={
                rooms.length === 0
                  ? 'No rooms configured on this floor yet'
                  : `${rooms.length} room${rooms.length === 1 ? '' : 's'} · Capacity derived from bed records`
              }
              actionLabel={canAddRoomHere ? '+ Add Room' : undefined}
              onActionPress={
                canAddRoomHere
                  ? () => {
                      if (isMutating) return;
                      clearActionError();
                      setFormConfig({
                        kind: 'room',
                        mode: 'create',
                        floor: floorSummary.floor,
                        buildingName: parentBuilding?.name ?? 'Building',
                      });
                    }
                  : undefined
              }
            />

            {rooms.length === 0 ? (
              <EmptyState
                icon="rooms"
                title="No Rooms Added Yet"
                description={
                  canAddRoomHere
                    ? 'Add rooms on this floor and optionally set initial bed count (Bed 1, Bed 2, ...).'
                    : canManage
                      ? 'Activate both the building and floor before adding rooms here.'
                      : 'No rooms have been created on this floor yet.'
                }
                actionLabel={canAddRoomHere ? 'Add First Room' : undefined}
                onActionPress={
                  canAddRoomHere
                    ? () => {
                        clearActionError();
                        setFormConfig({
                          kind: 'room',
                          mode: 'create',
                          floor: floorSummary.floor,
                          buildingName: parentBuilding?.name ?? 'Building',
                        });
                      }
                    : undefined
                }
              />
            ) : (
              <View style={styles.listStack}>
                {rooms.map((summary) => {
                  const { room } = summary;
                  const occupancyLine =
                    summary.occupancyAvailable &&
                    summary.occupiedBeds !== null &&
                    summary.availableBeds !== null
                      ? `${summary.occupiedBeds} occupied · ${summary.availableBeds} available`
                      : 'Occupancy unverified';

                  return (
                    <SurfaceCard key={room.id} padded={false}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open room ${room.roomLabel}`}
                        onPress={() => {
                          router.push(buildRoomRoute(room.id));
                        }}
                        style={({ pressed }) => [
                          styles.rowPress,
                          pressed && { backgroundColor: colors.surfaceSubtle },
                        ]}>
                        <View
                          style={[
                            styles.iconWell,
                            {
                              backgroundColor: room.isActive
                                ? colors.primarySurface
                                : colors.surfaceSubtle,
                            },
                          ]}>
                          <AppIcon
                            name="rooms"
                            size="md"
                            color={
                              room.isActive
                                ? colors.primary
                                : colors.textSecondary
                            }
                          />
                        </View>

                        <View style={styles.itemBody}>
                          <View style={styles.itemTitleRow}>
                            <AppText
                              variant="subheading"
                              color="textPrimary"
                              style={styles.itemTitle}
                              numberOfLines={1}>
                              Room {room.roomLabel}
                            </AppText>
                            <StatusBadge
                              label={room.isActive ? 'Active' : 'Inactive'}
                              tone={room.isActive ? 'success' : 'neutral'}
                            />
                          </View>

                          <AppText variant="caption" color="textSecondary">
                            Capacity: {summary.activeBeds} active bed
                            {summary.activeBeds === 1 ? '' : 's'}
                            {summary.inactiveBeds > 0
                              ? ` · ${summary.inactiveBeds} inactive`
                              : ''}
                          </AppText>

                          <AppText
                            variant="caption"
                            color={
                              summary.occupancyAvailable ? 'primary' : 'warning'
                            }>
                            {occupancyLine}
                          </AppText>
                        </View>

                        <AppIcon
                          name="chevronRight"
                          size="md"
                          color={colors.textMuted}
                        />
                      </Pressable>

                      {canManage ? (
                        <View
                          style={[
                            styles.cardFooter,
                            {
                              borderTopColor: colors.divider,
                              backgroundColor: colors.surfaceSubtle,
                            },
                          ]}>
                          <AppButton
                            label="Beds"
                            size="sm"
                            variant="outline"
                            onPress={() => {
                              router.push(buildRoomRoute(room.id));
                            }}
                          />
                          <AppButton
                            label="Edit"
                            size="sm"
                            variant="outline"
                            disabled={isMutating}
                            onPress={() => {
                              clearActionError();
                              // Preserve deterministic order of active buildings then floors
                              const orderedBuildings =
                                sortBuildingsDeterministically(buildings);
                              const orderedChoices = orderedBuildings.flatMap(
                                (b) =>
                                  availableFloorChoices.filter(
                                    (choice) => choice.floor.buildingId === b.id
                                  )
                              );
                              setFormConfig({
                                kind: 'room',
                                mode: 'edit',
                                room,
                                availableFloors: orderedChoices,
                                hasActiveStayInRoom: doesRoomHaveActiveStay(
                                  room.id,
                                  beds,
                                  activeStays
                                ),
                              });
                            }}
                          />
                          <AppButton
                            label={room.isActive ? 'Deactivate' : 'Reactivate'}
                            size="sm"
                            variant="ghost"
                            disabled={isMutating}
                            onPress={() => {
                              clearActionError();
                              setToggleRoomTarget(summary);
                            }}
                          />
                        </View>
                      ) : null}
                    </SurfaceCard>
                  );
                })}
              </View>
            )}
          </View>
        </>
      )}

      <StructureFormModal
        visible={formConfig !== null}
        config={formConfig}
        onClose={() => setFormConfig(null)}
        onSubmitBuilding={async () => ({
          ok: false,
          error: 'Invalid modal action.',
          category: 'unknown',
        })}
        onSubmitFloor={async () => ({
          ok: false,
          error: 'Invalid modal action.',
          category: 'unknown',
        })}
        onSubmitRoom={async (values) => {
          if (values.mode === 'create') {
            return createRoom({
              floorId: values.floorId,
              roomLabel: values.roomLabel,
              initialBedCount: values.initialBedCount,
            });
          }
          return updateRoom({
            roomId: values.roomId ?? '',
            floorId: values.floorId,
            roomLabel: values.roomLabel,
          });
        }}
        onSubmitBed={async () => ({
          ok: false,
          error: 'Invalid modal action.',
          category: 'unknown',
        })}
      />

      <ConfirmDialog
        visible={toggleRoomTarget !== null}
        destructive={Boolean(toggleRoomTarget?.room.isActive)}
        icon={toggleRoomTarget?.room.isActive ? 'warning' : 'check'}
        title={
          toggleRoomTarget?.room.isActive
            ? `Deactivate Room "${toggleRoomTarget.room.roomLabel}"?`
            : `Reactivate Room "${toggleRoomTarget?.room.roomLabel ?? ''}"?`
        }
        message={
          toggleRoomTarget?.room.isActive
            ? toggleRoomTarget.occupiedBeds && toggleRoomTarget.occupiedBeds > 0
              ? `Deactivating this room prevents adding new beds or assigning new stays inside it. ${toggleRoomTarget.occupiedBeds} bed(s) currently have active stays and remain occupied until checked out or transferred.`
              : 'Deactivating this room makes its beds unavailable for new stays until reactivated.'
            : 'Reactivating this room makes its active beds available again (provided the building and floor are active).'
        }
        confirmLabel={
          toggleRoomTarget?.room.isActive ? 'Deactivate' : 'Reactivate'
        }
        onCancel={() => setToggleRoomTarget(null)}
        onConfirm={() => {
          const target = toggleRoomTarget;
          setToggleRoomTarget(null);
          if (target && !isMutating) {
            void setRoomActive(target.room.id, !target.room.isActive);
          }
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  flexText: {
    flex: 1,
  },
  sectionBlock: {
    gap: Spacing.md,
  },
  listStack: {
    gap: Spacing.md,
  },
  rowPress: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  iconWell: {
    width: 44,
    height: 44,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemBody: {
    flex: 1,
    gap: Spacing.xxs,
  },
  itemTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  itemTitle: {
    flex: 1,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderTopWidth: LayoutConstants.borderWidth,
  },
});
