import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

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
import { useAuth } from '@/features/auth';
import {
  type OwnedPropertyRecord,
  type PropertyManagementSnapshot,
  createPropertyManagementController,
  formatPropertyAddressSummary,
  resolveSingletonSettingsAdapter,
} from '@/features/settings';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES } from '@/types/navigation';

function formatArchivedTimestamp(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return 'Updated recently';
  }
  return `Last updated ${parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })}`;
}

export default function ArchivedPropertiesScreen() {
  const { colors } = useTheme();
  const { user, isLoading: isAuthLoading, isAuthenticated } = useAuth();
  const {
    status: accessStatus,
    activeProperty,
    refreshAccess,
    switchActiveProperty,
  } = useAccess();
  const permissions = usePermissions();

  const [controller] = useState(() =>
    createPropertyManagementController({
      resolveAdapter: resolveSingletonSettingsAdapter,
    })
  );
  const [snapshot, setSnapshot] = useState<PropertyManagementSnapshot>(() =>
    controller.getSnapshot()
  );

  const [isRefreshingPull, setIsRefreshingPull] = useState(false);
  const [confirmReactivateTarget, setConfirmReactivateTarget] =
    useState<OwnedPropertyRecord | null>(null);
  const [lastReactivated, setLastReactivated] =
    useState<OwnedPropertyRecord | null>(null);
  const [isSwitchingRestored, setIsSwitchingRestored] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const actionBusyRef = useRef(false);
  const wasBlurredRef = useRef(false);

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setSnapshot(next);
    });
    return () => {
      unsubscribe();
      controller.dispose();
    };
  }, [controller]);

  const canAccessArchivedProperties =
    !isAuthLoading &&
    isAuthenticated &&
    Boolean(user?.id) &&
    accessStatus === 'owner' &&
    permissions.canManageProperty &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const ownerUserId = canAccessArchivedProperties ? (user?.id ?? null) : null;
  const ownerPropertyId = canAccessArchivedProperties
    ? activeProperty.id
    : null;

  useEffect(() => {
    controller.setContext({
      userId: ownerUserId,
      activePropertyId: ownerPropertyId,
      canManageActiveProperty: Boolean(ownerUserId && ownerPropertyId),
      canCreateProperty: Boolean(ownerUserId && ownerPropertyId),
      loadCurrentProperty: false,
      loadArchivedProperties: Boolean(ownerUserId),
    });
  }, [controller, ownerPropertyId, ownerUserId]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && ownerUserId) {
        wasBlurredRef.current = false;
        void controller.refreshArchivedProperties();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [controller, ownerUserId])
  );

  const ownedArchived = snapshot.archivedProperties.filter(
    (item) => Boolean(ownerUserId) && item.ownerUserId === ownerUserId
  );

  const activeConfirmTarget =
    confirmReactivateTarget &&
    ownedArchived.some((item) => item.id === confirmReactivateTarget.id)
      ? confirmReactivateTarget
      : null;

  const scopedLastReactivated =
    lastReactivated &&
    ownerUserId &&
    lastReactivated.ownerUserId === ownerUserId
      ? lastReactivated
      : null;

  const isMutating = snapshot.mutatingStatusPropertyId !== null;

  const handlePullRefresh = useCallback(async () => {
    if (!ownerUserId || isMutating) {
      return;
    }
    setIsRefreshingPull(true);
    try {
      await Promise.all([
        controller.refreshArchivedProperties(),
        refreshAccess({ forceFresh: true }),
      ]);
    } finally {
      setIsRefreshingPull(false);
    }
  }, [controller, isMutating, ownerUserId, refreshAccess]);

  const handleConfirmReactivate = async () => {
    const target = activeConfirmTarget;
    setConfirmReactivateTarget(null);
    if (!target || actionBusyRef.current || isMutating) {
      return;
    }
    setSwitchError(null);
    actionBusyRef.current = true;
    try {
      const outcome = await controller.reactivateProperty(target.id);
      if (outcome.ok) {
        setLastReactivated(outcome.property);
        try {
          await refreshAccess({
            forceFresh: true,
            preferredPropertyId: ownerPropertyId ?? outcome.property.id,
          });
        } catch {
          // Confirmed DB reactivation remains authoritative.
        }
      }
    } finally {
      actionBusyRef.current = false;
    }
  };

  const handleSwitchToRestored = async (property: OwnedPropertyRecord) => {
    if (isSwitchingRestored || isMutating) {
      return;
    }
    setSwitchError(null);
    setIsSwitchingRestored(true);
    try {
      const result = await switchActiveProperty(property.id);
      if (result.ok) {
        setLastReactivated(null);
        router.replace(APP_ROUTES.HOME);
      } else {
        setSwitchError(result.error);
      }
    } finally {
      setIsSwitchingRestored(false);
    }
  };

  if (!canAccessArchivedProperties) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Archived Properties"
            subtitle="Owner access required"
            showBack
          />
        }>
        <ErrorState
          title="Owner access required"
          message="Only verified property owners can view and reactivate archived properties."
        />
      </ScreenContainer>
    );
  }

  const isInitialLoading =
    snapshot.archivedLoadStatus === 'loading' && ownedArchived.length === 0;
  const isInitialError =
    snapshot.archivedLoadStatus === 'error' && ownedArchived.length === 0;
  const feedback = snapshot.feedback;

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Archived Properties"
          subtitle="Restore owned properties with historical data intact"
          showBack
          rightAction={<StatusBadge label="Owner" tone="success" />}
        />
      }
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingPull}
          onRefresh={() => {
            void handlePullRefresh();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }>
      <SurfaceCard subtle style={styles.infoCard}>
        <View style={styles.row}>
          <AppIcon name="info" size="sm" color={colors.primary} />
          <AppText
            variant="caption"
            color="textSecondary"
            style={styles.flexText}>
            Archived properties are hidden from your regular active property
            switcher. Reactivating restores owner access with all rooms,
            tenants, stays, agreements, payments, deposits, and audit logs
            preserved.
          </AppText>
        </View>
      </SurfaceCard>

      {feedback ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor:
                feedback.tone === 'success'
                  ? colors.successSurface
                  : feedback.tone === 'warning'
                    ? colors.warningSurface
                    : feedback.tone === 'info'
                      ? colors.infoSurface
                      : colors.errorSurface,
              borderColor:
                feedback.tone === 'success'
                  ? colors.successBorder
                  : feedback.tone === 'warning'
                    ? colors.warningBorder
                    : feedback.tone === 'info'
                      ? colors.infoBorder
                      : colors.errorBorder,
            },
          ]}>
          <View style={styles.row}>
            <AppIcon
              name={
                feedback.tone === 'success'
                  ? 'check'
                  : feedback.tone === 'warning'
                    ? 'warning'
                    : feedback.tone === 'info'
                      ? 'info'
                      : 'error'
              }
              size="sm"
              color={
                feedback.tone === 'success'
                  ? colors.success
                  : feedback.tone === 'warning'
                    ? colors.warning
                    : feedback.tone === 'info'
                      ? colors.info
                      : colors.error
              }
            />
            <AppText
              variant="caption"
              color="textPrimary"
              style={styles.flexText}>
              {feedback.message}
            </AppText>
          </View>
          {feedback.isAmbiguous ? (
            <AppButton
              label="Refresh List"
              variant="outline"
              size="sm"
              disabled={isMutating}
              onPress={() => {
                void handlePullRefresh();
              }}
            />
          ) : null}
          {scopedLastReactivated &&
          (feedback.tone === 'success' || feedback.tone === 'info') ? (
            <View style={styles.restoredActionBlock}>
              <AppButton
                label={
                  isSwitchingRestored
                    ? 'Switching...'
                    : `Switch to ${scopedLastReactivated.name}`
                }
                variant="outline"
                size="sm"
                loading={isSwitchingRestored}
                disabled={isSwitchingRestored || isMutating}
                onPress={() => {
                  void handleSwitchToRestored(scopedLastReactivated);
                }}
              />
              {switchError ? (
                <AppText variant="caption" color="error">
                  {switchError}
                </AppText>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {isInitialLoading ? (
        <LoadingState title="Loading archived properties..." />
      ) : isInitialError ? (
        <ErrorState
          title="Unable to load archived properties"
          message={
            snapshot.archivedError ??
            'Could not load your archived properties right now. Please try again.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void controller.refreshArchivedProperties();
          }}
        />
      ) : ownedArchived.length === 0 ? (
        <EmptyState
          icon="building"
          title="No archived properties"
          description="You do not currently have any archived PG properties under your owner account. Active properties can be archived from Edit & Archive Property once all stays, agreements, and deposits are closed."
          actionLabel="Back to Settings"
          onActionPress={() => router.replace(APP_ROUTES.SETTINGS)}
        />
      ) : (
        <>
          <SectionHeader
            title={`Archived Properties (${ownedArchived.length})`}
            subtitle="Only properties owned by your account are shown"
          />
          {ownedArchived.map((property) => {
            const isItemMutating =
              snapshot.mutatingStatusPropertyId === property.id;
            return (
              <SurfaceCard key={property.id} style={styles.propertyCard}>
                <View style={styles.cardHeader}>
                  <View style={styles.cardTitleBlock}>
                    <AppText variant="subheading" color="textPrimary">
                      {property.name}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {formatPropertyAddressSummary(property)}
                    </AppText>
                  </View>
                  <StatusBadge label="Archived" tone="warning" />
                </View>

                <View
                  style={[styles.divider, { backgroundColor: colors.divider }]}
                />

                <View style={styles.metaRow}>
                  <AppText variant="caption" color="textSecondary">
                    {property.currencyCode} · {property.timezone}
                  </AppText>
                  <AppText variant="caption" color="textMuted">
                    {formatArchivedTimestamp(property.updatedAt)}
                  </AppText>
                </View>

                <AppButton
                  label={
                    isItemMutating ? 'Reactivating...' : 'Reactivate Property'
                  }
                  leadingIcon="refresh"
                  loading={isItemMutating}
                  disabled={isMutating || isSwitchingRestored}
                  fullWidth
                  onPress={() => {
                    controller.clearFeedback();
                    setSwitchError(null);
                    setConfirmReactivateTarget(property);
                  }}
                />
              </SurfaceCard>
            );
          })}
        </>
      )}

      <ConfirmDialog
        visible={activeConfirmTarget !== null}
        title="Reactivate Property?"
        message={
          activeConfirmTarget
            ? `${activeConfirmTarget.name} will return to active status and appear in your Property Switcher. Your current active property (${activeProperty.name}) stays selected until you switch. All historical records remain preserved without duplication.`
            : ''
        }
        confirmLabel="Reactivate Property"
        cancelLabel="Keep Archived"
        icon="refresh"
        onConfirm={() => {
          void handleConfirmReactivate();
        }}
        onCancel={() => setConfirmReactivateTarget(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  infoCard: {
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  flexText: {
    flex: 1,
  },
  banner: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  restoredActionBlock: {
    gap: Spacing.xs,
    alignItems: 'flex-start',
  },
  propertyCard: {
    gap: Spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  cardTitleBlock: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xxs,
  },
  divider: {
    height: LayoutConstants.borderWidth,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
});
