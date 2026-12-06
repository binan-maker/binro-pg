import { useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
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
import { formatIndianPhoneDisplay } from '@/features/auth';
import {
  ActionErrorBanner,
  type BedAvailabilityState,
  type BedViewModel,
  OccupancyStatusBanner,
  StructureFormModal,
  type StructureFormModalConfig,
  StructureMetricsCard,
  doesBedHaveActiveStay,
  formatOccupancyCount,
  sortRoomsDeterministically,
  useStructure,
} from '@/features/structure';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildAllocateStayRoute,
  buildFloorRoute,
  buildTenantDetailRoute,
  buildTransferStayRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

function getBedBadgeConfig(state: BedAvailabilityState): {
  label: string;
  tone: 'success' | 'warning' | 'neutral' | 'error' | 'info';
} {
  switch (state) {
    case 'available':
      return { label: 'Available', tone: 'success' };
    case 'occupied':
      return { label: 'Occupied', tone: 'warning' };
    case 'inactive':
      return { label: 'Inactive', tone: 'neutral' };
    case 'unavailable':
      return { label: 'Parent Inactive', tone: 'neutral' };
    case 'unknown':
      return { label: 'Occupancy Unverified', tone: 'info' };
  }
}

export default function RoomDetailScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ roomId?: string | string[] }>();
  const roomId = Array.isArray(params.roomId)
    ? params.roomId[0] ?? ''
    : params.roomId ?? '';

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    buildings,
    floors,
    rooms,
    activeStays,
    occupancyStatus,
    loadStatus,
    loadError,
    occupancyError,
    actionError,
    isRefreshing,
    isMutating,
    getRoomSummary,
    getFloorSummary,
    getBuildingSummary,
    getBedsForRoom,
    refreshStructure,
    createBed,
    updateBed,
    setBedActive,
    clearActionError,
  } = useStructure();

  const [formConfig, setFormConfig] = useState<StructureFormModalConfig | null>(
    null
  );
  const [toggleBedTarget, setToggleBedTarget] =
    useState<BedViewModel | null>(null);

  const canManage = permissions.canManageRooms;
  const canManageTenants = permissions.canManageTenants;
  const roomSummary = roomId ? getRoomSummary(roomId) : null;
  const parentFloor = roomSummary
    ? getFloorSummary(roomSummary.room.floorId)?.floor ?? null
    : null;
  const parentBuilding = parentFloor
    ? getBuildingSummary(parentFloor.buildingId)?.building ?? null
    : null;
  const beds = roomId ? getBedsForRoom(roomId) : [];

  const isAnyParentInactive =
    (parentBuilding ? !parentBuilding.isActive : false) ||
    (parentFloor ? !parentFloor.isActive : false) ||
    (roomSummary ? !roomSummary.room.isActive : false);
  const canAddBedHere = canManage && !isAnyParentInactive;

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (roomSummary) {
      router.replace(buildFloorRoute(roomSummary.room.floorId));
    } else {
      router.replace(APP_ROUTES.ROOMS);
    }
  };

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Room"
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
  const suggestedBedLabel = `Bed ${beds.length + 1}`;

  const floorById = new Map(floors.map((f) => [f.id, f]));
  const buildingById = new Map(buildings.map((b) => [b.id, b]));
  const availableRoomChoices = sortRoomsDeterministically(
    rooms.filter((r) => {
      if (r.id === roomId) {
        return true;
      }
      if (!r.isActive) {
        return false;
      }
      const f = floorById.get(r.floorId);
      const b = f ? buildingById.get(f.buildingId) : undefined;
      return Boolean(f?.isActive && b?.isActive);
    })
  ).map((r) => ({
    room: r,
    floorLabel: floorById.get(r.floorId)?.floorLabel ?? 'Floor',
  }));

  const breadcrumbSubtitle = [
    parentBuilding?.name,
    parentFloor?.floorLabel,
    'Beds & occupancy',
  ]
    .filter(Boolean)
    .join(' · ');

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
          title={roomSummary ? `Room ${roomSummary.room.roomLabel}` : 'Room'}
          subtitle={breadcrumbSubtitle || activeProperty.name}
          showBack
          onBackPress={handleBack}
          rightAction={
            <StatusBadge
              label={
                canManage
                  ? 'Owner · Manage'
                  : canManageTenants
                    ? 'Warden · Manage Stays'
                    : 'Read Only'
              }
              tone={canManage || canManageTenants ? 'success' : 'info'}
            />
          }
        />
      }>
      {isInitialLoading ? (
        <LoadingState
          title="Loading room..."
          description="Fetching room beds and active occupancy."
        />
      ) : loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Room"
          message={loadError || 'Unable to load room details and beds.'}
          onRetry={() => {
            void refreshStructure();
          }}
        />
      ) : !roomSummary ? (
        <EmptyState
          icon="bed"
          title="Room Not Found"
          description="This room does not exist in the currently selected property."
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

          {isAnyParentInactive ? (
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
                {!roomSummary.room.isActive
                  ? 'This room is inactive. New beds cannot be added and beds in this room cannot accept new stays until the room is reactivated.'
                  : 'A parent building or floor is inactive. Beds here are unavailable for new stays and new beds cannot be added until parent levels are active.'}
              </AppText>
            </View>
          ) : null}

          <StructureMetricsCard
            title={`Room ${roomSummary.room.roomLabel}`}
            subtitle={
              [parentBuilding?.name, parentFloor?.floorLabel]
                .filter(Boolean)
                .join(' → ') || activeProperty.name
            }
            badgeLabel={
              roomSummary.room.isActive && !isAnyParentInactive
                ? 'Active Room'
                : 'Inactive / Unavailable'
            }
            badgeTone={
              roomSummary.room.isActive && !isAnyParentInactive
                ? 'success'
                : 'neutral'
            }
            metrics={[
              {
                label: 'Total Beds',
                value: String(roomSummary.totalBeds),
                tone: 'primary',
              },
              {
                label: 'Active Beds',
                value: String(roomSummary.activeBeds),
              },
              {
                label: 'Occupied',
                value: formatOccupancyCount(
                  roomSummary.occupiedBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'warning' : 'muted',
              },
              {
                label: 'Available',
                value: formatOccupancyCount(
                  roomSummary.availableBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'success' : 'muted',
              },
              {
                label: 'Inactive',
                value: String(roomSummary.inactiveBeds),
              },
            ]}
            footerNote="Room capacity equals the number of bed records configured below."
          />

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Beds & Occupancy"
              subtitle={
                beds.length === 0
                  ? 'No beds created in this room yet'
                  : `${beds.length} bed${beds.length === 1 ? '' : 's'} configured`
              }
              actionLabel={canAddBedHere ? '+ Add Bed' : undefined}
              onActionPress={
                canAddBedHere
                  ? () => {
                      if (isMutating) return;
                      clearActionError();
                      setFormConfig({
                        kind: 'bed',
                        mode: 'create',
                        room: roomSummary.room,
                        suggestedBedLabel,
                      });
                    }
                  : undefined
              }
            />

            {beds.length === 0 ? (
              <EmptyState
                icon="bed"
                title="No Beds in This Room"
                description={
                  canAddBedHere
                    ? 'Add beds (e.g. Bed 1, Bed 2) to define room capacity and track occupancy.'
                    : canManage
                      ? 'Ensure the building, floor, and room are active before adding beds.'
                      : 'No beds have been configured in this room yet.'
                }
                actionLabel={canAddBedHere ? 'Add First Bed' : undefined}
                onActionPress={
                  canAddBedHere
                    ? () => {
                        clearActionError();
                        setFormConfig({
                          kind: 'bed',
                          mode: 'create',
                          room: roomSummary.room,
                          suggestedBedLabel,
                        });
                      }
                    : undefined
                }
              />
            ) : (
              <View style={styles.listStack}>
                {beds.map((bedVm) => {
                  const { bed, availabilityState, activeStay } = bedVm;
                  const badge = getBedBadgeConfig(availabilityState);
                  const isOccupied = availabilityState === 'occupied';
                  const isDeactivateBlocked =
                    bed.isActive &&
                    (isOccupied || occupancyStatus !== 'ready');
                  const showAssignAction =
                    canManageTenants && availabilityState === 'available';
                  const showResidentAction = Boolean(
                    activeStay && permissions.canViewTenants
                  );
                  const showTransferAction = Boolean(
                    activeStay && canManageTenants
                  );
                  const hasFooterActions =
                    canManage ||
                    showAssignAction ||
                    showResidentAction ||
                    showTransferAction;

                  return (
                    <SurfaceCard key={bed.id} padded={false}>
                      <View style={styles.bedRow}>
                        <View
                          style={[
                            styles.iconWell,
                            {
                              backgroundColor:
                                availabilityState === 'available'
                                  ? colors.successSurface
                                  : availabilityState === 'occupied'
                                    ? colors.warningSurface
                                    : colors.surfaceSubtle,
                            },
                          ]}>
                          <AppIcon
                            name="bed"
                            size="md"
                            color={
                              availabilityState === 'available'
                                ? colors.success
                                : availabilityState === 'occupied'
                                  ? colors.warning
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
                              {bed.bedLabel}
                            </AppText>
                            <StatusBadge
                              label={badge.label}
                              tone={badge.tone}
                            />
                          </View>

                          {activeStay ? (
                            <View style={styles.occupantBox}>
                              <AppText variant="bodyMedium" color="textPrimary">
                                Resident: {activeStay.tenantName}
                              </AppText>
                              <AppText variant="caption" color="textSecondary">
                                {activeStay.tenantPhoneE164
                                  ? `${formatIndianPhoneDisplay(activeStay.tenantPhoneE164)} · `
                                  : ''}
                                Checked in{' '}
                                {formatIsoDateToIndian(activeStay.checkInDate)}
                              </AppText>
                            </View>
                          ) : availabilityState === 'available' ? (
                            <AppText variant="caption" color="success">
                              Ready for resident check-in
                            </AppText>
                          ) : availabilityState === 'inactive' ? (
                            <AppText variant="caption" color="textSecondary">
                              Bed is deactivated in inventory
                            </AppText>
                          ) : availabilityState === 'unavailable' ? (
                            <AppText variant="caption" color="textSecondary">
                              Active bed, blocked because parent building, floor, or room is inactive
                            </AppText>
                          ) : (
                            <AppText variant="caption" color="info">
                              {occupancyStatus === 'loading'
                                ? 'Checking active stay status...'
                                : 'Occupancy could not be verified'}
                            </AppText>
                          )}
                        </View>
                      </View>

                      {hasFooterActions ? (
                        <View
                          style={[
                            styles.cardFooter,
                            {
                              borderTopColor: colors.divider,
                              backgroundColor: colors.surfaceSubtle,
                            },
                          ]}>
                          {showAssignAction ? (
                            <AppButton
                              label="Assign Tenant"
                              size="sm"
                              variant="primary"
                              disabled={isMutating}
                              onPress={() =>
                                router.push(
                                  buildAllocateStayRoute({ bedId: bed.id })
                                )
                              }
                            />
                          ) : null}
                          {showResidentAction && activeStay ? (
                            <AppButton
                              label="View Resident"
                              size="sm"
                              variant="outline"
                              disabled={isMutating}
                              onPress={() =>
                                router.push(
                                  buildTenantDetailRoute(activeStay.tenantId)
                                )
                              }
                            />
                          ) : null}
                          {showTransferAction && activeStay ? (
                            <AppButton
                              label="Transfer"
                              size="sm"
                              variant="primary"
                              disabled={isMutating}
                              onPress={() =>
                                router.push(
                                  buildTransferStayRoute(activeStay.stayId)
                                )
                              }
                            />
                          ) : null}
                          {canManage ? (
                            <>
                              <AppButton
                                label="Edit"
                                size="sm"
                                variant="outline"
                                disabled={isMutating}
                                onPress={() => {
                                  clearActionError();
                                  setFormConfig({
                                    kind: 'bed',
                                    mode: 'edit',
                                    bed,
                                    availableRooms: availableRoomChoices,
                                    hasActiveStayInBed: doesBedHaveActiveStay(
                                      bed.id,
                                      activeStays
                                    ),
                                  });
                                }}
                              />
                              <AppButton
                                label={bed.isActive ? 'Deactivate' : 'Reactivate'}
                                size="sm"
                                variant="ghost"
                                disabled={isMutating || isDeactivateBlocked}
                                onPress={() => {
                                  clearActionError();
                                  setToggleBedTarget(bedVm);
                                }}
                              />
                            </>
                          ) : null}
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
        onSubmitRoom={async () => ({
          ok: false,
          error: 'Invalid modal action.',
          category: 'unknown',
        })}
        onSubmitBed={async (values) => {
          if (values.mode === 'create') {
            return createBed({
              roomId: values.roomId,
              bedLabel: values.bedLabel,
            });
          }
          return updateBed({
            bedId: values.bedId ?? '',
            roomId: values.roomId,
            bedLabel: values.bedLabel,
          });
        }}
      />

      <ConfirmDialog
        visible={toggleBedTarget !== null}
        destructive={Boolean(toggleBedTarget?.bed.isActive)}
        icon={toggleBedTarget?.bed.isActive ? 'warning' : 'check'}
        title={
          toggleBedTarget?.bed.isActive
            ? `Deactivate "${toggleBedTarget.bed.bedLabel}"?`
            : `Reactivate "${toggleBedTarget?.bed.bedLabel ?? ''}"?`
        }
        message={
          toggleBedTarget?.bed.isActive
            ? 'Deactivating this bed removes it from available capacity until reactivated. Beds with an active resident stay cannot be deactivated.'
            : 'Reactivating this bed restores it to room capacity and allows stays if the building, floor, and room are active.'
        }
        confirmLabel={
          toggleBedTarget?.bed.isActive ? 'Deactivate' : 'Reactivate'
        }
        onCancel={() => setToggleBedTarget(null)}
        onConfirm={() => {
          const target = toggleBedTarget;
          setToggleBedTarget(null);
          if (target && !isMutating) {
            void setBedActive(target.bed.id, !target.bed.isActive);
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
  bedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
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
    gap: Spacing.xs,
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
  occupantBox: {
    gap: Spacing.xxs,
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
