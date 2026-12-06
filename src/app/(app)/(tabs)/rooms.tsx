import { useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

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
import {
  PropertySwitcherCard,
  useAccess,
  usePermissions,
} from '@/features/access';
import {
  ActionErrorBanner,
  type BuildingSummary,
  OccupancyStatusBanner,
  StructureFormModal,
  type StructureFormModalConfig,
  StructureMetricsCard,
  formatOccupancyCount,
  useStructure,
} from '@/features/structure';
import { useTheme } from '@/hooks/use-theme';
import { buildBuildingRoute } from '@/types/navigation';

export default function RoomsScreen() {
  const { colors } = useTheme();
  const { activeProperty, hasMultipleProperties, isRefreshing: isAccessRefreshing } =
    useAccess();
  const permissions = usePermissions();
  const {
    loadStatus,
    occupancyStatus,
    loadError,
    occupancyError,
    actionError,
    isRefreshing,
    isMutating,
    propertySummary,
    buildingSummaries,
    refreshStructure,
    createBuilding,
    updateBuilding,
    setBuildingActive,
    clearActionError,
  } = useStructure();

  const [formConfig, setFormConfig] = useState<StructureFormModalConfig | null>(null);
  const [toggleTarget, setToggleTarget] = useState<BuildingSummary | null>(null);

  const canManage = permissions.canManageRooms;

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        hasBottomTabBar
        header={<ScreenHeader title="Rooms" subtitle="Property structure" />}>
        <LoadingState
          title="Verifying access..."
          description="Confirming your active property permissions."
        />
      </ScreenContainer>
    );
  }

  const isInitialLoading = loadStatus === 'idle' || loadStatus === 'loading';

  const handleConfirmToggleBuilding = async () => {
    if (!toggleTarget || isMutating) {
      return;
    }
    const target = toggleTarget;
    setToggleTarget(null);
    await setBuildingActive(target.building.id, !target.building.isActive);
  };

  return (
    <ScreenContainer
      hasBottomTabBar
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
          title="Rooms"
          subtitle={`${activeProperty.name} · Buildings, floors & beds`}
          rightAction={
            <StatusBadge
              label={canManage ? 'Owner · Manage' : 'Warden · Read Only'}
              tone={canManage ? 'success' : 'info'}
            />
          }
        />
      }>
      {hasMultipleProperties ? <PropertySwitcherCard compact /> : null}

      {isInitialLoading || isAccessRefreshing ? (
        <LoadingState
          title="Loading structure..."
          description="Fetching property buildings, floors, and beds."
        />
      ) : loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Property Structure"
          message={
            loadError ||
            'Unable to fetch buildings, floors, rooms, and beds for this property.'
          }
          onRetry={() => {
            void refreshStructure();
          }}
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

          <StructureMetricsCard
            title="Property Structure Summary"
            subtitle={
              canManage
                ? 'Tap a building to manage floors, rooms, and bed capacity.'
                : 'Read-only structural and occupancy overview for this property.'
            }
            badgeLabel={
              occupancyStatus === 'ready'
                ? `${propertySummary.availableBeds ?? 0} Available`
                : occupancyStatus === 'loading'
                  ? 'Checking...'
                  : 'Occupancy Unverified'
            }
            badgeTone={
              occupancyStatus === 'ready'
                ? (propertySummary.availableBeds ?? 0) > 0
                  ? 'success'
                  : 'neutral'
                : 'warning'
            }
            metrics={[
              {
                label: 'Buildings',
                value: String(propertySummary.totalBuildings),
                tone: 'primary',
              },
              {
                label: 'Floors',
                value: String(propertySummary.totalFloors),
              },
              {
                label: 'Rooms',
                value: String(propertySummary.totalRooms),
              },
              {
                label: 'Total Beds',
                value: String(propertySummary.totalBeds),
              },
              {
                label: 'Occupied',
                value: formatOccupancyCount(
                  propertySummary.occupiedBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'warning' : 'muted',
              },
              {
                label: 'Available',
                value: formatOccupancyCount(
                  propertySummary.availableBeds,
                  occupancyStatus
                ),
                tone: occupancyStatus === 'ready' ? 'success' : 'muted',
              },
            ]}
            footerNote={
              propertySummary.inactiveBeds > 0
                ? `${propertySummary.inactiveBeds} inactive bed${propertySummary.inactiveBeds === 1 ? '' : 's'} excluded from active availability.`
                : undefined
            }
          />

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Buildings"
              subtitle={
                buildingSummaries.length === 0
                  ? 'No buildings configured yet'
                  : `${buildingSummaries.length} building${buildingSummaries.length === 1 ? '' : 's'} in ${activeProperty.name}`
              }
              actionLabel={canManage ? '+ Add Building' : undefined}
              onActionPress={
                canManage
                  ? () => {
                      if (isMutating) return;
                      clearActionError();
                      setFormConfig({ kind: 'building', mode: 'create' });
                    }
                  : undefined
              }
            />

            {buildingSummaries.length === 0 ? (
              <EmptyState
                icon="building"
                title="No Buildings Added Yet"
                description={
                  canManage
                    ? 'Start by adding your first building or block (e.g. Main Block), then add floors, rooms, and beds.'
                    : 'No buildings have been set up for this property yet. Ask the property owner to configure the building structure.'
                }
                actionLabel={canManage ? 'Add First Building' : undefined}
                onActionPress={
                  canManage
                    ? () => {
                        clearActionError();
                        setFormConfig({ kind: 'building', mode: 'create' });
                      }
                    : undefined
                }
              />
            ) : (
              <View style={styles.listStack}>
                {buildingSummaries.map((summary) => {
                  const { building } = summary;
                  const occupancyLine =
                    summary.occupancyAvailable &&
                    summary.occupiedBeds !== null &&
                    summary.availableBeds !== null
                      ? `${summary.occupiedBeds} occupied · ${summary.availableBeds} available`
                      : 'Occupancy unverified';

                  return (
                    <SurfaceCard key={building.id} padded={false}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open building ${building.name}`}
                        onPress={() => {
                          router.push(buildBuildingRoute(building.id));
                        }}
                        style={({ pressed }) => [
                          styles.buildingHeaderPress,
                          pressed && { backgroundColor: colors.surfaceSubtle },
                        ]}>
                        <View
                          style={[
                            styles.iconWell,
                            {
                              backgroundColor: building.isActive
                                ? colors.primarySurface
                                : colors.surfaceSubtle,
                            },
                          ]}>
                          <AppIcon
                            name="building"
                            size="md"
                            color={
                              building.isActive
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
                              {building.name}
                            </AppText>
                            <StatusBadge
                              label={building.isActive ? 'Active' : 'Inactive'}
                              tone={building.isActive ? 'success' : 'neutral'}
                            />
                          </View>

                          <AppText variant="caption" color="textSecondary">
                            {summary.totalFloors} floor
                            {summary.totalFloors === 1 ? '' : 's'} ·{' '}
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
                            label="Floors"
                            size="sm"
                            variant="outline"
                            onPress={() => {
                              router.push(buildBuildingRoute(building.id));
                            }}
                          />
                          <AppButton
                            label="Edit"
                            size="sm"
                            variant="outline"
                            disabled={isMutating}
                            onPress={() => {
                              clearActionError();
                              setFormConfig({
                                kind: 'building',
                                mode: 'edit',
                                building,
                              });
                            }}
                          />
                          <AppButton
                            label={building.isActive ? 'Deactivate' : 'Reactivate'}
                            size="sm"
                            variant="ghost"
                            disabled={isMutating}
                            onPress={() => {
                              clearActionError();
                              setToggleTarget(summary);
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
        onSubmitBuilding={async (values) => {
          if (values.mode === 'create') {
            return createBuilding({ name: values.name });
          }
          return updateBuilding({
            buildingId: values.buildingId ?? '',
            name: values.name,
          });
        }}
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
        onSubmitBed={async () => ({
          ok: false,
          error: 'Invalid modal action.',
          category: 'unknown',
        })}
      />

      <ConfirmDialog
        visible={toggleTarget !== null}
        destructive={Boolean(toggleTarget?.building.isActive)}
        icon={toggleTarget?.building.isActive ? 'warning' : 'check'}
        title={
          toggleTarget?.building.isActive
            ? `Deactivate "${toggleTarget.building.name}"?`
            : `Reactivate "${toggleTarget?.building.name ?? ''}"?`
        }
        message={
          toggleTarget?.building.isActive
            ? toggleTarget.occupiedBeds && toggleTarget.occupiedBeds > 0
              ? `Deactivating this building stops new floors and new check-ins inside it. ${toggleTarget.occupiedBeds} bed(s) currently have active stays and will remain occupied until checked out or transferred.`
              : 'Deactivating this building hides it from active bed allocation and prevents adding new floors inside it until reactivated.'
            : 'Reactivating this building makes it active again for floor management and bed allocation (inactive child floors, rooms, or beds keep their own status).'
        }
        confirmLabel={toggleTarget?.building.isActive ? 'Deactivate' : 'Reactivate'}
        onCancel={() => setToggleTarget(null)}
        onConfirm={() => {
          void handleConfirmToggleBuilding();
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  sectionBlock: {
    gap: Spacing.md,
  },
  listStack: {
    gap: Spacing.md,
  },
  buildingHeaderPress: {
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
