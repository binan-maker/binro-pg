import { useCallback, useEffect, useRef } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppText,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { Radii, Spacing, TouchTargets } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { formatPaiseInr } from '@/features/financial';
import {
  FoundationOverviewCard,
  type HomeAlertTargetRoute,
  useHome,
} from '@/features/home';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import type { SemanticTone } from '@/types/common';
import {
  APP_ROUTES,
  buildRecordPaymentRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';

function resolveAlertRoute(target: HomeAlertTargetRoute) {
  switch (target.kind) {
    case 'rooms':
      return APP_ROUTES.ROOMS;
    case 'tenants':
      return APP_ROUTES.TENANTS;
    case 'tenant_detail':
      return buildTenantDetailRoute(target.tenantId);
    case 'payments':
      return APP_ROUTES.PAYMENTS;
    case 'deposits':
      return APP_ROUTES.DEPOSITS;
  }
}

function getAlertTone(severity: 'error' | 'warning' | 'info'): SemanticTone {
  switch (severity) {
    case 'error':
      return 'error';
    case 'warning':
      return 'warning';
    case 'info':
      return 'info';
  }
}

function getAlertIcon(
  severity: 'error' | 'warning' | 'info'
): 'error' | 'warning' | 'info' {
  switch (severity) {
    case 'error':
      return 'error';
    case 'warning':
      return 'warning';
    case 'info':
      return 'info';
  }
}

export default function HomeScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    propertyId: dashboardPropertyId,
    loadStatus,
    isRefreshing,
    loadError,
    currentMonthLabel,
    metrics,
    alerts,
    isTruncated,
    loadDashboard,
    refreshDashboard,
  } = useHome();

  const wasBlurredRef = useRef(false);
  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);

  useEffect(() => {
    if (!hasAccess || !activePropertyId) {
      return;
    }
    let cancelled = false;
    wasBlurredRef.current = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadDashboard();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hasAccess, activePropertyId, loadDashboard]);

  useFocusEffect(
    useCallback(() => {
      if (
        wasBlurredRef.current &&
        hasAccess &&
        activePropertyId &&
        dashboardPropertyId === activePropertyId &&
        loadStatus === 'ready'
      ) {
        wasBlurredRef.current = false;
        void refreshDashboard();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [
      hasAccess,
      activePropertyId,
      dashboardPropertyId,
      loadStatus,
      refreshDashboard,
    ])
  );

  const headerSubtitle = activeProperty
    ? `${activeProperty.name} · ${activeProperty.role === 'owner' ? 'Owner' : 'Warden'}`
    : 'PG & Hostel Operations';

  const isDashboardCurrent =
    Boolean(activePropertyId) && dashboardPropertyId === activePropertyId;
  const isInitialLoading =
    hasAccess &&
    (!isDashboardCurrent || loadStatus === 'idle' || loadStatus === 'loading');

  return (
    <ScreenContainer
      hasBottomTabBar
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => {
            void refreshDashboard();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="BinRo PG"
          subtitle={headerSubtitle}
          showBrandMark
          rightAction={
            <View style={styles.headerActionsRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh Dashboard"
                onPress={() => {
                  void refreshDashboard();
                }}
                style={({ pressed }) => [
                  styles.headerAction,
                  {
                    backgroundColor: pressed
                      ? colors.surfaceSubtle
                      : 'transparent',
                  },
                ]}>
                <AppIcon
                  name="refresh"
                  size="md"
                  color={colors.textPrimary}
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open Settings"
                onPress={() => router.push(APP_ROUTES.SETTINGS)}
                style={({ pressed }) => [
                  styles.headerAction,
                  {
                    backgroundColor: pressed
                      ? colors.surfaceSubtle
                      : 'transparent',
                  },
                ]}>
                <AppIcon
                  name="settings"
                  size="lg"
                  color={colors.textPrimary}
                />
              </Pressable>
            </View>
          }
        />
      }>
      <SectionHeader
        title="Property Overview"
        subtitle={
          permissions.canManageProperty
            ? 'Live property metrics for your PG operations'
            : 'Live property operations (financial actions owner-only)'
        }
      />
      <FoundationOverviewCard />

      {!hasAccess ? null : isInitialLoading ? (
        <LoadingState
          title="Loading property dashboard..."
          description="Fetching live occupancy, rent dues, payments, and security deposits."
        />
      ) : loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Dashboard"
          message={
            loadError ?? 'Unable to load live dashboard metrics right now.'
          }
          onRetry={() => {
            void refreshDashboard();
          }}
        />
      ) : (
        <>
          {loadError ? (
            <SurfaceCard
              style={{
                ...styles.noticeBanner,
                backgroundColor: colors.warningSurface,
                borderColor: colors.warningBorder,
              }}>
              <AppIcon name="warning" size="sm" color={colors.warning} />
              <AppText variant="caption" color="warning" style={styles.flex}>
                Showing last synced metrics. Refresh failed: {loadError}
              </AppText>
              <AppButton
                label="Retry"
                size="sm"
                variant="outline"
                onPress={() => {
                  void refreshDashboard();
                }}
              />
            </SurfaceCard>
          ) : null}

          {isTruncated ? (
            <SurfaceCard
              style={{
                ...styles.noticeBanner,
                backgroundColor: colors.infoSurface,
                borderColor: colors.infoBorder,
              }}>
              <AppIcon name="info" size="sm" color={colors.info} />
              <AppText variant="caption" color="info" style={styles.flex}>
                Dashboard metrics reached the 10,000-record per-entity query cap.
                Inspect domain tabs for full history.
              </AppText>
            </SurfaceCard>
          ) : null}

          <SectionHeader
            title="Occupancy & Active Residents"
            subtitle="Active beds and current resident stays"
            actionLabel="Rooms"
            onActionPress={() => router.push(APP_ROUTES.ROOMS)}
          />
          <SurfaceCard style={styles.sectionCard}>
            <View style={styles.kpiRow}>
              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 96,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Occupied / Beds
                </AppText>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {`${metrics.occupiedBedsCount} / ${metrics.occupiableBedsCount}`}
                </AppText>
                <AppText variant="caption" color="textMuted" tabularNums>
                  {`${metrics.occupancyPercent}% occupancy`}
                </AppText>
              </View>

              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 96,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Vacant Beds
                </AppText>
                <AppText
                  variant="heading"
                  tabularNums
                  color={metrics.vacantBedsCount > 0 ? 'primary' : 'textPrimary'}>
                  {String(metrics.vacantBedsCount)}
                </AppText>
                <AppText variant="caption" color="textMuted">
                  Ready for check-in
                </AppText>
              </View>

              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '100%' : 96,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Residents
                </AppText>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {String(metrics.activeResidentsCount)}
                </AppText>
                <AppText variant="caption" color="textMuted">
                  Active stays
                </AppText>
              </View>
            </View>

            {metrics.occupiableBedsCount === 0 &&
            metrics.totalActiveBedsCount === 0 ? (
              <AppText variant="caption" color="textSecondary">
                {permissions.canManageRooms
                  ? 'No active rooms or beds added yet. Open Rooms & Beds to set up buildings, floors, rooms, and beds.'
                  : 'No active beds are configured in this property yet.'}
              </AppText>
            ) : metrics.unavailableBedsCount > 0 ? (
              <AppText variant="caption" color="textMuted">
                {metrics.unavailableBedsCount} bed
                {metrics.unavailableBedsCount === 1 ? '' : 's'} sit under an
                inactive building, floor, or room and are excluded from
                occupiable capacity.
              </AppText>
            ) : null}
          </SurfaceCard>

          <SectionHeader
            title={`Rent & Collections (${currentMonthLabel ?? 'This Month'})`}
            subtitle={
              permissions.canManagePayments
                ? 'Allocated rent collected, pending dues, and advances'
                : 'Read-only rent collection and dues overview'
            }
            actionLabel="Payments"
            onActionPress={() => router.push(APP_ROUTES.PAYMENTS)}
          />
          <SurfaceCard style={styles.sectionCard}>
            <View style={styles.kpiRow}>
              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 120,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Collected ({currentMonthLabel ?? 'Month'})
                </AppText>
                <AppText variant="heading" color="success" tabularNums>
                  {formatPaiseInr(metrics.monthAllocatedCollectedPaise)}
                </AppText>
                <AppText variant="caption" color="textMuted" tabularNums>
                  {metrics.monthPostedPaymentCount} posted payment
                  {metrics.monthPostedPaymentCount === 1 ? '' : 's'}
                </AppText>
              </View>

              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 120,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Pending Rent
                </AppText>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {formatPaiseInr(metrics.pendingRentPaise)}
                </AppText>
                <AppText variant="caption" color="textMuted" tabularNums>
                  {metrics.pendingPeriodsCount} open period
                  {metrics.pendingPeriodsCount === 1 ? '' : 's'}
                </AppText>
              </View>
            </View>

            <View style={styles.kpiRow}>
              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor:
                      metrics.overdueRentPaise > 0
                        ? colors.errorSurface
                        : colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 120,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Overdue Dues
                </AppText>
                <AppText
                  variant="heading"
                  tabularNums
                  color={metrics.overdueRentPaise > 0 ? 'error' : 'textPrimary'}>
                  {formatPaiseInr(metrics.overdueRentPaise)}
                </AppText>
                <AppText variant="caption" color="textMuted" tabularNums>
                  {metrics.overduePeriodsCount > 0
                    ? `${metrics.overduePeriodsCount} period${metrics.overduePeriodsCount === 1 ? '' : 's'} · ${metrics.overdueTenantsCount} resident${metrics.overdueTenantsCount === 1 ? '' : 's'}`
                    : 'No overdue periods'}
                </AppText>
              </View>

              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 120,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Unallocated Advances
                </AppText>
                <AppText variant="heading" color="info" tabularNums>
                  {formatPaiseInr(metrics.unallocatedAdvancesPaise)}
                </AppText>
                <AppText variant="caption" color="textMuted" tabularNums>
                  {metrics.paymentsWithAdvanceCount} payment
                  {metrics.paymentsWithAdvanceCount === 1 ? '' : 's'} with credit
                </AppText>
              </View>
            </View>

            {metrics.monthPostedReceiptsPaise !==
            metrics.monthAllocatedCollectedPaise ? (
              <AppText variant="caption" color="textMuted" tabularNums>
                Total posted receipts in {currentMonthLabel ?? 'this month'}:{' '}
                {formatPaiseInr(metrics.monthPostedReceiptsPaise)} (includes
                unallocated advance portions).
              </AppText>
            ) : null}
          </SurfaceCard>

          <SectionHeader
            title="Security Deposits"
            subtitle="Open refundable deposits and held balances"
            actionLabel="Deposits"
            onActionPress={() => router.push(APP_ROUTES.DEPOSITS)}
          />
          <SurfaceCard style={styles.sectionCard}>
            <View style={styles.kpiRow}>
              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 120,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Open Deposits
                </AppText>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {String(metrics.openDepositsCount)}
                </AppText>
                <AppText variant="caption" color="textMuted" tabularNums>
                  {metrics.settledDepositsCount} settled
                </AppText>
              </View>

              <View
                style={[
                  styles.kpiTile,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    minWidth: layout.isSmallPhone ? '45%' : 120,
                  },
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Held Balance
                </AppText>
                <AppText variant="heading" color="primary" tabularNums>
                  {formatPaiseInr(metrics.openDepositsHeldBalancePaise)}
                </AppText>
                <AppText variant="caption" color="textMuted" tabularNums>
                  {metrics.openDepositsRemainingToCollectPaise > 0
                    ? `${formatPaiseInr(metrics.openDepositsRemainingToCollectPaise)} expected pending`
                    : 'Across open stays'}
                </AppText>
              </View>
            </View>
          </SurfaceCard>

          <SectionHeader
            title="Operational Alerts"
            subtitle={
              alerts.length > 0
                ? `${alerts.length} item${alerts.length === 1 ? '' : 's'} requiring review`
                : 'Live operational health checks'
            }
          />
          {alerts.length === 0 ? (
            <SurfaceCard
              style={{
                ...styles.noticeBanner,
                backgroundColor: colors.successSurface,
                borderColor: colors.successBorder,
              }}>
              <AppIcon name="check" size="sm" color={colors.success} />
              <AppText variant="caption" color="success" style={styles.flex}>
                All clear — no overdue billing periods, missing agreements, or
                pending setup alerts right now.
              </AppText>
            </SurfaceCard>
          ) : (
            <SurfaceCard padded={false}>
              {alerts.map((alert, index) => (
                <ListRow
                  key={alert.id}
                  title={alert.title}
                  subtitle={alert.description}
                  leadingIcon={getAlertIcon(alert.severity)}
                  trailingAccessory={
                    <StatusBadge
                      label={alert.badgeLabel}
                      tone={getAlertTone(alert.severity)}
                    />
                  }
                  showChevron
                  showDivider={index < alerts.length - 1}
                  onPress={() => router.push(resolveAlertRoute(alert.target))}
                />
              ))}
            </SurfaceCard>
          )}
        </>
      )}

      <SectionHeader
        title="Quick Shortcuts"
        subtitle={
          permissions.canManagePayments
            ? 'Navigate directly to core PG workflows'
            : 'Operational screens (financial entries owner-only)'
        }
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Rooms & Beds"
          subtitle="Buildings, floors, bed availability, and stay allocations"
          leadingIcon="rooms"
          showChevron
          showDivider
          onPress={() => router.push(APP_ROUTES.ROOMS)}
        />
        <ListRow
          title="Tenants"
          subtitle="Resident profiles, active stays, transfers, and checkouts"
          leadingIcon="tenants"
          showChevron
          showDivider
          onPress={() => router.push(APP_ROUTES.TENANTS)}
        />
        {permissions.canManagePayments ? (
          <ListRow
            title="Record Rent Payment"
            subtitle="Record rent receipt, FIFO allocation, or advance credit"
            leadingIcon="add"
            showChevron
            showDivider
            trailingAccessory={<StatusBadge label="Owner" tone="success" />}
            onPress={() => router.push(buildRecordPaymentRoute())}
          />
        ) : null}
        <ListRow
          title="Payments & Agreements"
          subtitle="Payment ledger, rent agreements, and billing schedules"
          leadingIcon="payments"
          showChevron
          showDivider
          onPress={() => router.push(APP_ROUTES.PAYMENTS)}
        />
        <ListRow
          title="Security Deposits"
          subtitle="Deposit balances, receipts, deductions, refunds, and settlements"
          leadingIcon="shield"
          showChevron
          onPress={() => router.push(APP_ROUTES.DEPOSITS)}
        />
      </SurfaceCard>

      <SectionHeader
        title="Management & Oversight"
        subtitle={
          permissions.canManageStaff
            ? 'Reports, staff invitations, and property preferences'
            : 'Operational reports and account preferences'
        }
      />
      <SurfaceCard padded={false}>
        <ListRow
          title="Reports"
          subtitle={
            permissions.canViewAuditReports
              ? 'Monthly rent registers, occupancy summaries, and audit logs'
              : 'Monthly rent registers and occupancy summaries (audit logs owner-only)'
          }
          leadingIcon="reports"
          showChevron
          showDivider
          trailingAccessory={
            <StatusBadge
              label={permissions.canViewAuditReports ? 'Owner' : 'Operational'}
              tone={permissions.canViewAuditReports ? 'success' : 'info'}
            />
          }
          onPress={() => router.push(APP_ROUTES.REPORTS)}
        />

        {permissions.canManageStaff ? (
          <ListRow
            title="Staff & Wardens"
            subtitle="Invite wardens, track acceptance, and revoke pending access"
            leadingIcon="staff"
            showChevron
            showDivider
            trailingAccessory={<StatusBadge label="Owner" tone="success" />}
            onPress={() => router.push(APP_ROUTES.STAFF)}
          />
        ) : null}

        <ListRow
          title="Settings"
          subtitle="Account identity, active property switcher, and sign out"
          leadingIcon="settings"
          showChevron
          onPress={() => router.push(APP_ROUTES.SETTINGS)}
        />
      </SurfaceCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  headerAction: {
    width: TouchTargets.minimum,
    height: TouchTargets.minimum,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  flex: {
    flex: 1,
  },
  sectionCard: {
    gap: Spacing.md,
  },
  kpiRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  kpiTile: {
    flexGrow: 1,
    flexBasis: 0,
    borderRadius: Radii.md,
    padding: Spacing.md,
    gap: Spacing.xxs,
  },
});
