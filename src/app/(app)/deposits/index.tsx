import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import {
  FoundationBanner,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppText,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import {
  DepositSummaryCard,
  type DepositStatusFilter,
  useDeposits,
} from '@/features/deposits';
import { formatPaiseInr } from '@/features/financial';
import { buildBedLocationLabelMap } from '@/features/payments';
import { useStructure } from '@/features/structure';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildCreateDepositRoute,
  buildDepositDetailRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

const STATUS_FILTERS: readonly DepositStatusFilter[] = [
  'all',
  'open',
  'settled',
];

export default function DepositsOverviewScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const { buildings, floors, rooms, beds } = useStructure();
  const {
    overview,
    mutation,
    loadPropertyDeposits,
    refreshPropertyDeposits,
    loadMorePropertyDeposits,
    retryPendingReceiptStorage,
    dismissReceiptConflict,
    dismissNonIdempotentAmbiguityWarning,
  } = useDeposits();

  const [isRetryingStorage, setIsRetryingStorage] = useState(false);
  const wasBlurredRef = useRef(false);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(
    activeProperty && permissions.hasPropertyAccess && permissions.canViewDeposits
  );

  useEffect(() => {
    if (!hasAccess || !activePropertyId) {
      return;
    }
    wasBlurredRef.current = false;
    void loadPropertyDeposits({ statusFilter: 'all' });
  }, [hasAccess, activePropertyId, loadPropertyDeposits]);

  useFocusEffect(
    useCallback(() => {
      if (
        wasBlurredRef.current &&
        hasAccess &&
        activePropertyId &&
        overview.propertyId === activePropertyId &&
        overview.loadStatus === 'ready'
      ) {
        wasBlurredRef.current = false;
        void refreshPropertyDeposits();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [
      hasAccess,
      activePropertyId,
      overview.propertyId,
      overview.loadStatus,
      refreshPropertyDeposits,
    ])
  );

  const bedLocationMap = useMemo(
    () =>
      buildBedLocationLabelMap({
        propertyId: activePropertyId,
        buildings,
        floors,
        rooms,
        beds,
      }),
    [activePropertyId, buildings, floors, rooms, beds]
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(APP_ROUTES.PAYMENTS);
    }
  };

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Security Deposits"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming active property access for security deposits."
        />
      </ScreenContainer>
    );
  }

  if (!permissions.canViewDeposits) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Security Deposits"
            subtitle={`${activeProperty.name} · Restricted`}
            showBack
            onBackPress={handleBack}
          />
        }>
        <EmptyState
          icon="lock"
          title="Deposit Access Unavailable"
          description="Your current membership cannot view security deposits in this property."
          actionLabel="Back to Payments"
          onActionPress={() => router.replace(APP_ROUTES.PAYMENTS)}
        />
      </ScreenContainer>
    );
  }

  const isPropertyMismatch = overview.propertyId !== activeProperty.id;
  const isInitialLoading =
    isPropertyMismatch ||
    overview.loadStatus === 'idle' ||
    (overview.loadStatus === 'loading' && overview.items.length === 0);

  const activeReceiptPersistenceBlocked =
    permissions.canManageDeposits && Boolean(mutation.persistenceError);
  const activeReceiptConflict =
    permissions.canManageDeposits &&
    mutation.receiptConflict &&
    mutation.receiptConflict.propertyId === activeProperty.id
      ? mutation.receiptConflict
      : null;
  const activeUnresolvedReceipt =
    permissions.canManageDeposits &&
    mutation.unresolvedAmbiguousReceipt &&
    mutation.unresolvedAmbiguousReceipt.propertyId === activeProperty.id
      ? mutation.unresolvedAmbiguousReceipt
      : null;
  const activeAmbiguousNonIdempotent =
    permissions.canManageDeposits &&
    mutation.unresolvedAmbiguousNonIdempotentTxn &&
    mutation.unresolvedAmbiguousNonIdempotentTxn.propertyId === activeProperty.id
      ? mutation.unresolvedAmbiguousNonIdempotentTxn
      : null;

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={!isPropertyMismatch && overview.isRefreshing}
          onRefresh={() => {
            void refreshPropertyDeposits();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Security Deposits"
          subtitle={`${activeProperty.name} · Held balances & settlements`}
          showBack
          onBackPress={handleBack}
          rightAction={
            <StatusBadge
              label={
                permissions.canManageDeposits
                  ? 'Owner · Manage'
                  : 'Warden · Read-Only'
              }
              tone={permissions.canManageDeposits ? 'success' : 'info'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canManageDeposits
            ? 'Track stay-scoped security deposits, record receipts, deductions, and refunds, and settle deposits once held balances reach ₹0.'
            : 'Read-only inspection: wardens can inspect property security deposits, held balances, and transaction history. Financial changes and audit logs require owner access.'
        }
      />

      {activeReceiptPersistenceBlocked ? (
        <SurfaceCard
          style={{
            ...styles.alertCard,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <View style={styles.alertRow}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <View style={styles.flex}>
              <AppText variant="label" color="error">
                Deposit Receipt Recovery Check Needed
              </AppText>
              <AppText variant="caption" color="error">
                {mutation.persistenceError}
              </AppText>
            </View>
          </View>
          <View style={styles.alertActions}>
            <AppButton
              label="Retry Storage Check"
              size="sm"
              variant="outline"
              loading={isRetryingStorage || mutation.isHydratingPendingReceipt}
              disabled={isRetryingStorage || mutation.isHydratingPendingReceipt}
              onPress={() => {
                setIsRetryingStorage(true);
                void retryPendingReceiptStorage().finally(() =>
                  setIsRetryingStorage(false)
                );
              }}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {activeReceiptConflict ? (
        <SurfaceCard
          style={{
            ...styles.alertCard,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <View style={styles.alertRow}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <View style={styles.flex}>
              <AppText variant="label" color="error">
                Receipt Submission Key Conflict
              </AppText>
              <AppText variant="caption" color="textPrimary">
                {activeReceiptConflict.message}
              </AppText>
            </View>
          </View>
          <View style={styles.alertActions}>
            <AppButton
              label="Inspect Deposit"
              size="sm"
              variant="primary"
              onPress={() =>
                router.push(
                  buildDepositDetailRoute(activeReceiptConflict.depositId)
                )
              }
            />
            <AppButton
              label="Dismiss"
              size="sm"
              variant="outline"
              onPress={dismissReceiptConflict}
            />
          </View>
        </SurfaceCard>
      ) : activeUnresolvedReceipt ? (
        <SurfaceCard
          style={{
            ...styles.alertCard,
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          }}>
          <View style={styles.alertRow}>
            <AppIcon name="warning" size="sm" color={colors.warning} />
            <View style={styles.flex}>
              <AppText variant="label" color="warning">
                Unconfirmed Deposit Receipt Pending Verification
              </AppText>
              <AppText variant="caption" color="textPrimary">
                A receipt of {formatPaiseInr(activeUnresolvedReceipt.amountPaise)}{' '}
                dated{' '}
                {formatIsoDateToIndian(activeUnresolvedReceipt.transactionDate)}{' '}
                (IST) needs server verification before new receipts are
                submitted.
              </AppText>
            </View>
          </View>
          <View style={styles.alertActions}>
            <AppButton
              label="Verify Pending Receipt"
              size="sm"
              variant="primary"
              onPress={() =>
                router.push(
                  buildDepositDetailRoute(activeUnresolvedReceipt.depositId)
                )
              }
            />
          </View>
        </SurfaceCard>
      ) : null}

      {activeAmbiguousNonIdempotent ? (
        <SurfaceCard
          style={{
            ...styles.alertCard,
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          }}>
          <View style={styles.alertRow}>
            <AppIcon name="warning" size="sm" color={colors.warning} />
            <View style={styles.flex}>
              <AppText variant="label" color="warning">
                Check Deposit Transactions Before Retrying{' '}
                {activeAmbiguousNonIdempotent.transactionType === 'deduction'
                  ? 'Deduction'
                  : 'Refund'}
              </AppText>
              <AppText variant="caption" color="textPrimary">
                {activeAmbiguousNonIdempotent.message}
              </AppText>
            </View>
          </View>
          <View style={styles.alertActions}>
            <AppButton
              label="Inspect Deposit"
              size="sm"
              variant="primary"
              onPress={() =>
                router.push(
                  buildDepositDetailRoute(
                    activeAmbiguousNonIdempotent.depositId
                  )
                )
              }
            />
            <AppButton
              label="Dismiss"
              size="sm"
              variant="outline"
              onPress={dismissNonIdempotentAmbiguityWarning}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {permissions.canManageDeposits ? (
        <AppButton
          label="Create Security Deposit"
          leadingIcon="add"
          variant="primary"
          fullWidth
          onPress={() => router.push(buildCreateDepositRoute())}
        />
      ) : null}

      {isInitialLoading ? (
        <LoadingState
          title="Loading security deposits..."
          description="Fetching stay-scoped deposit records and held balances."
        />
      ) : !isPropertyMismatch &&
        overview.loadStatus === 'error' &&
        overview.items.length === 0 ? (
        <ErrorState
          title="Could Not Load Security Deposits"
          message={
            overview.loadError ??
            'Unable to fetch security deposits for this property right now.'
          }
          onRetry={() => {
            void refreshPropertyDeposits();
          }}
        />
      ) : (
        <>
          <SectionHeader
            title="Property Deposit Totals"
            subtitle="Authoritative held balance across open and settled stay deposits"
          />

          <SurfaceCard style={styles.summaryCard}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="label" color="textSecondary">
                  Total Held Deposit Balance
                </AppText>
                <AppText variant="title" color="primary" tabularNums>
                  {formatPaiseInr(overview.summary.totalHeldBalancePaise)}
                </AppText>
              </View>
              <View style={styles.badgeCol}>
                <StatusBadge
                  label={`${overview.summary.openCount} Open`}
                  tone={overview.summary.openCount > 0 ? 'success' : 'neutral'}
                />
                {overview.summary.openWithZeroHeldCount > 0 ? (
                  <StatusBadge
                    label={`${overview.summary.openWithZeroHeldCount} Ready to Settle`}
                    tone="info"
                  />
                ) : null}
              </View>
            </View>

            <View
              style={[styles.divider, { borderTopColor: colors.divider }]}
            />

            <View style={styles.statsGrid}>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 96 },
                ]}>
                <AppText variant="bodyMedium" color="success" tabularNums>
                  {formatPaiseInr(overview.summary.totalReceiptsPaise)}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Received
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 96 },
                ]}>
                <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                  {formatPaiseInr(overview.summary.totalDeductionsPaise)}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Deducted
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '100%' : 96 },
                ]}>
                <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                  {formatPaiseInr(overview.summary.totalRefundsPaise)}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Refunded
                </AppText>
              </View>
            </View>

            {overview.summary.settledCount > 0 ? (
              <AppText variant="caption" color="textMuted">
                {overview.summary.settledCount} settled deposit
                {overview.summary.settledCount === 1 ? '' : 's'} closed out (
                {overview.summary.totalDepositsCount} total).
              </AppText>
            ) : null}

            {overview.summary.isTruncated ? (
              <AppText variant="caption" color="textMuted">
                Property totals are capped at the first 10,000 deposit records.
              </AppText>
            ) : null}
          </SurfaceCard>

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Security Deposit Records"
              subtitle={`${overview.items.length} record${overview.items.length === 1 ? '' : 's'} shown`}
            />

            <View style={styles.filterRow}>
              {STATUS_FILTERS.map((option) => (
                <AppButton
                  key={option}
                  label={option[0].toUpperCase() + option.slice(1)}
                  size="sm"
                  variant={
                    overview.statusFilter === option ? 'primary' : 'outline'
                  }
                  onPress={() => {
                    void loadPropertyDeposits({ statusFilter: option });
                  }}
                />
              ))}
            </View>

            {overview.loadError ? (
              <SurfaceCard
                style={{
                  ...styles.alertCard,
                  backgroundColor: colors.errorSurface,
                  borderColor: colors.errorBorder,
                }}>
                <View style={styles.alertRow}>
                  <AppIcon name="error" size="sm" color={colors.error} />
                  <AppText variant="caption" color="error" style={styles.flex}>
                    {overview.loadError}
                  </AppText>
                </View>
                <View style={styles.alertActions}>
                  <AppButton
                    label={
                      overview.loadErrorSource === 'load_more' &&
                      overview.hasMore
                        ? 'Retry Load More'
                        : 'Retry Refresh'
                    }
                    size="sm"
                    variant="outline"
                    loading={
                      overview.loadErrorSource === 'load_more'
                        ? overview.isLoadingMore
                        : overview.isRefreshing
                    }
                    disabled={overview.isLoadingMore || overview.isRefreshing}
                    onPress={() => {
                      if (
                        overview.loadErrorSource === 'load_more' &&
                        overview.hasMore
                      ) {
                        void loadMorePropertyDeposits();
                      } else {
                        void refreshPropertyDeposits();
                      }
                    }}
                  />
                </View>
              </SurfaceCard>
            ) : null}

            {overview.items.length === 0 ? (
              <EmptyState
                icon="shield"
                title="No Security Deposits Found"
                description={
                  overview.statusFilter === 'all'
                    ? permissions.canManageDeposits
                      ? 'Create a security deposit record for any resident with an active stay to start tracking receipts, deductions, and refunds.'
                      : 'No security deposit records exist in this property yet.'
                    : `No ${overview.statusFilter} security deposits exist in this property.`
                }
                actionLabel={
                  overview.statusFilter === 'all' && permissions.canManageDeposits
                    ? 'Create First Deposit'
                    : undefined
                }
                onActionPress={
                  overview.statusFilter === 'all' && permissions.canManageDeposits
                    ? () => router.push(buildCreateDepositRoute())
                    : undefined
                }
              />
            ) : (
              <View style={styles.cardStack}>
                {overview.items.map((item) => (
                  <DepositSummaryCard
                    key={item.deposit.id}
                    item={item}
                    bedLabel={
                      item.stay
                        ? bedLocationMap.get(item.stay.bedId) ?? null
                        : null
                    }
                    onPress={() =>
                      router.push(buildDepositDetailRoute(item.deposit.id))
                    }
                  />
                ))}

                {overview.hasMore ? (
                  <AppButton
                    label={
                      overview.isLoadingMore
                        ? 'Loading More...'
                        : 'Load More Deposits'
                    }
                    variant="outline"
                    loading={overview.isLoadingMore}
                    disabled={overview.isLoadingMore}
                    onPress={() => {
                      void loadMorePropertyDeposits();
                    }}
                  />
                ) : null}
              </View>
            )}
          </View>
        </>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 160,
  },
  summaryCard: {
    gap: Spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  badgeCol: {
    alignItems: 'flex-end',
    gap: Spacing.xs,
  },
  divider: {
    borderTopWidth: LayoutConstants.borderWidth,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  statCell: {
    flexGrow: 1,
    flexBasis: 0,
    alignItems: 'center',
    gap: Spacing.xxs,
    paddingVertical: Spacing.xs,
  },
  sectionBlock: {
    gap: Spacing.md,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  cardStack: {
    gap: Spacing.md,
  },
  alertCard: {
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  alertActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: Spacing.sm,
  },
});
