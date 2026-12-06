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
  type FloorSummary,
  OccupancyStatusBanner,
  StructureFormModal,
  type StructureFormModalConfig,
  StructureMetricsCard,
  doesFloorHaveActiveStay,
  formatOccupancyCount,
  useStructure,
} from '@/features/structure';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES, buildFloorRoute } from '@/types/navigation';

export default function BuildingDetailScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ buildingId?: string | string[] }>();
  const buildingId = Array.isArray(params.buildingId)
    ? params.buildingId[0] ?? ''
    : params.buildingId ?? '';

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    buildings,
    rooms,
    beds,
    activeStays,
    occupancyStatus,
    loadStatus,
    loadError,
    occupancyError,
    actionError,
    isRefreshing,
    isMutating,
    getBuildingSummary,
    getFloorsForBuilding,
    refreshStructure,
    updateBuilding,
    setBuildingActive,
    createFloor,
    updateFloor,
    setFloorActive,
    clearActionError,
  } = useStructure();

  const [formConfig, setFormConfig] = useState<StructureFormModalConfig | null>(
    null
  );
  const [toggleFloorTarget, setToggleFloorTarget] =
    useState<FloorSummary | null>(null);
  const [confirmToggleBuilding, setConfirmToggleBuilding] = useState(false);

  const canManage = permissions.canManageRooms;
  const buildingSummary = buildingId ? getBuildingSummary(buildingId) : null;
  const floors = buildingId ? getFloorsForBuilding(buildingId) : [];

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(APP_ROUTES.ROOMS);
    }
  };

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Building"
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
  const suggestedNextSortOrder =
    floors.length === 0
      ? 0
      : Math.max(...floors.map((item) => item.floor.sortOrder)) + 1;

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
          title={buildingSummary?.building.name ?? 'Building'}
          subtitle={`${activeProperty.name} · Floors`}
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
          title="Loading building..."
          description="Fetching building details and floors."
        />
      ) : loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Building"
          message={loadError || 'Unable to load building details.'}
          onRetry={() => {
            void refreshStructure();
          }}
        />
      ) : !buildingSummary ? (
        <EmptyState
          icon="building"
          title="Building Not Found"
          description="This building does not exist in the currently selected property."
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

          {!buildingSummary.building.isActive ? (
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
                This building is inactive. New floors cannot be added and beds inside it are unavailable for new stays until the building is reactivated.
              </AppText>
            </View>
          ) : null}

          <StructureMetricsCard
            title={buildingSummary.building.name}
            subtitle={`Property: ${activeProperty.name}`}
            badgeLabel={
              buildingSummary.building.isActive ? 'Active Building' : 'Inactive'
            }
            badgeTone={buildingSummary.building.isActive ? 'success' : 'neutral'}
            metrics={[
              {
                label: 'Floors',
                value: String(buildingSummary.totalFloors),
                tone: 'primary',
              },
              {
                label: 'Rooms',
                value: String(buildingSummary.totalRooms),
              },
              {
                label: 'Total Beds',
                value: String(buildingSummary.totalBeds),
              },
              {
                label: 'Occupied',
                value: formatOccupancyCount(
                  buildingSummary.occupiedBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'warning' : 'muted',
              },
              {
                label: 'Available',
                value: formatOccupancyCount(
                  buildingSummary.availableBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'success' : 'muted',
              },
              {
                label: 'Inactive Beds',
                value: String(buildingSummary.inactiveBeds),
              },
            ]}
          />

          {canManage ? (
            <View style={styles.ownerToolbar}>
              <AppButton
                label="Edit Building"
                size="sm"
                variant="outline"
                disabled={isMutating}
                onPress={() => {
                  clearActionError();
                  setFormConfig({
                    kind: 'building',
                    mode: 'edit',
                    building: buildingSummary.building,
                  });
                }}
              />
              <AppButton
                label={
                  buildingSummary.building.isActive
                    ? 'Deactivate Building'
                    : 'Reactivate Building'
                }
                size="sm"
                variant="outline"
                disabled={isMutating}
                onPress={() => {
                  clearActionError();
                  setConfirmToggleBuilding(true);
                }}
              />
            </View>
          ) : null}

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Floors"
              subtitle={
                floors.length === 0
                  ? 'No floors added in this building yet'
                  : `${floors.length} floor${floors.length === 1 ? '' : 's'} sorted by display order`
              }
              actionLabel={
                canManage && buildingSummary.building.isActive
                  ? '+ Add Floor'
                  : undefined
              }
              onActionPress={
                canManage && buildingSummary.building.isActive
                  ? () => {
                      if (isMutating) return;
                      clearActionError();
                      setFormConfig({
                        kind: 'floor',
                        mode: 'create',
                        building: buildingSummary.building,
                        suggestedSortOrder: suggestedNextSortOrder,
                      });
                    }
                  : undefined
              }
            />

            {floors.length === 0 ? (
              <EmptyState
                icon="rooms"
                title="No Floors in This Building"
                description={
                  canManage
                    ? buildingSummary.building.isActive
                      ? 'Add floors (e.g. Ground Floor, 1st Floor) to organize rooms and beds.'
                      : 'Reactivate this building before adding floors.'
                    : 'No floors have been added to this building yet.'
                }
                actionLabel={
                  canManage && buildingSummary.building.isActive
                    ? 'Add First Floor'
                    : undefined
                }
                onActionPress={
                  canManage && buildingSummary.building.isActive
                    ? () => {
                        clearActionError();
                        setFormConfig({
                          kind: 'floor',
                          mode: 'create',
                          building: buildingSummary.building,
                          suggestedSortOrder: suggestedNextSortOrder,
                        });
                      }
                    : undefined
                }
              />
            ) : (
              <View style={styles.listStack}>
                {floors.map((summary) => {
                  const { floor } = summary;
                  const occupancyLine =
                    summary.occupancyAvailable &&
                    summary.occupiedBeds !== null &&
                    summary.availableBeds !== null
                      ? `${summary.occupiedBeds} occupied · ${summary.availableBeds} available`
                      : 'Occupancy unverified';

                  return (
                    <SurfaceCard key={floor.id} padded={false}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open floor ${floor.floorLabel}`}
                        onPress={() => {
                          router.push(buildFloorRoute(floor.id));
                        }}
                        style={({ pressed }) => [
                          styles.rowPress,
                          pressed && { backgroundColor: colors.surfaceSubtle },
                        ]}>
                        <View
                          style={[
                            styles.orderBadge,
                            {
                              backgroundColor: floor.isActive
                                ? colors.primarySurface
                                : colors.surfaceSubtle,
                              borderColor: floor.isActive
                                ? colors.primaryBorder
                                : colors.border,
                            },
                          ]}>
                          <AppText
                            variant="label"
                            color={floor.isActive ? 'primary' : 'textSecondary'}>
                            {floor.sortOrder}
                          </AppText>
                        </View>

                        <View style={styles.itemBody}>
                          <View style={styles.itemTitleRow}>
                            <AppText
                              variant="subheading"
                              color="textPrimary"
                              style={styles.itemTitle}
                              numberOfLines={1}>
                              {floor.floorLabel}
                            </AppText>
                            <StatusBadge
                              label={floor.isActive ? 'Active' : 'Inactive'}
                              tone={floor.isActive ? 'success' : 'neutral'}
                            />
                          </View>

                          <AppText variant="caption" color="textSecondary">
                            {summary.totalRooms} room
                            {summary.totalRooms === 1 ? '' : 's'} ·{' '}
                            {summary.totalBeds} bed
                            {summary.totalBeds === 1 ? '' : 's'}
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
                            label="Rooms"
                            size="sm"
                            variant="outline"
                            onPress={() => {
                              router.push(buildFloorRoute(floor.id));
                            }}
                          />
                          <AppButton
                            label="Edit"
                            size="sm"
                            variant="outline"
                            disabled={isMutating}
                            onPress={() => {
                              clearActionError();
                              const activeBuildings = buildings.filter(
                                (b) => b.isActive || b.id === floor.buildingId
                              );
                              setFormConfig({
                                kind: 'floor',
                                mode: 'edit',
                                floor,
                                availableBuildings: activeBuildings,
                                hasActiveStayInFloor: doesFloorHaveActiveStay(
                                  floor.id,
                                  rooms,
                                  beds,
                                  activeStays
                                ),
                              });
                            }}
                          />
                          <AppButton
                            label={floor.isActive ? 'Deactivate' : 'Reactivate'}
                            size="sm"
                            variant="ghost"
                            disabled={isMutating}
                            onPress={() => {
                              clearActionError();
                              setToggleFloorTarget(summary);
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
        onSubmitBuilding={async (values) =>
          updateBuilding({
            buildingId: values.buildingId ?? buildingId,
            name: values.name,
          })
        }
        onSubmitFloor={async (values) => {
          if (values.mode === 'create') {
            return createFloor({
              buildingId: values.buildingId,
              floorLabel: values.floorLabel,
              sortOrder: values.sortOrder,
            });
          }
          return updateFloor({
            floorId: values.floorId ?? '',
            buildingId: values.buildingId,
            floorLabel: values.floorLabel,
            sortOrder: values.sortOrder,
          });
        }}
        onSubmitRoom={async () => ({
          ok: false,
          error: 'Invalid modal action.',
          category: 'unknown',
        })}
        onSubmitBed={async () => ({
          ok: false,
          error: 'Invalid modal action.',
          category: 'unknown',
        })}
      />

      <ConfirmDialog
        visible={confirmToggleBuilding}
        destructive={Boolean(buildingSummary?.building.isActive)}
        icon={buildingSummary?.building.isActive ? 'warning' : 'check'}
        title={
          buildingSummary?.building.isActive
            ? `Deactivate "${buildingSummary.building.name}"?`
            : `Reactivate "${buildingSummary?.building.name ?? ''}"?`
        }
        message={
          buildingSummary?.building.isActive
            ? 'Deactivating this building prevents adding new floors or allocating beds inside it until reactivated.'
            : 'Reactivating this building makes it active again for floor management and bed allocation.'
        }
        confirmLabel={
          buildingSummary?.building.isActive ? 'Deactivate' : 'Reactivate'
        }
        onCancel={() => setConfirmToggleBuilding(false)}
        onConfirm={() => {
          const current = buildingSummary;
          setConfirmToggleBuilding(false);
          if (current && !isMutating) {
            void setBuildingActive(
              current.building.id,
              !current.building.isActive
            );
          }
        }}
      />

      <ConfirmDialog
        visible={toggleFloorTarget !== null}
        destructive={Boolean(toggleFloorTarget?.floor.isActive)}
        icon={toggleFloorTarget?.floor.isActive ? 'warning' : 'check'}
        title={
          toggleFloorTarget?.floor.isActive
            ? `Deactivate "${toggleFloorTarget.floor.floorLabel}"?`
            : `Reactivate "${toggleFloorTarget?.floor.floorLabel ?? ''}"?`
        }
        message={
          toggleFloorTarget?.floor.isActive
            ? toggleFloorTarget.occupiedBeds && toggleFloorTarget.occupiedBeds > 0
              ? `Deactivating this floor blocks new rooms and new check-ins on this floor. ${toggleFloorTarget.occupiedBeds} bed(s) currently have active stays and remain occupied until checked out or transferred.`
              : 'Deactivating this floor prevents adding new rooms or allocating beds on this floor until reactivated.'
            : 'Reactivating this floor allows rooms and active beds on this floor to accept new stays (if the building is active).'
        }
        confirmLabel={
          toggleFloorTarget?.floor.isActive ? 'Deactivate' : 'Reactivate'
        }
        onCancel={() => setToggleFloorTarget(null)}
        onConfirm={() => {
          const target = toggleFloorTarget;
          setToggleFloorTarget(null);
          if (target && !isMutating) {
            void setFloorActive(target.floor.id, !target.floor.isActive);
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
  ownerToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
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
  orderBadge: {
    width: 40,
    height: 40,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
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
