import { useCallback, useEffect, useRef } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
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
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import { useAuth } from '@/features/auth';
import { usePayments } from '@/features/payments';
import {
  AUDIT_CATEGORY_FILTER_OPTIONS,
  buildAuditCardDisplayModel,
  canAccessAuditHistoryScreen,
} from '@/features/payments/audit-ui-helpers';
import type { FinancialAuditEventCategory } from '@/features/payments/types';
import { useTheme } from '@/hooks/use-theme';

export default function FinancialAuditHistoryScreen() {
  const { colors } = useTheme();
  const { isLoading: isAuthLoading, isAuthenticated } = useAuth();
  const { status: accessStatus, activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    auditHistory,
    loadPropertyAuditHistory,
    refreshPropertyAuditHistory,
    loadMorePropertyAuditHistory,
    clearPropertyAuditHistory,
  } = usePayments();

  const canAccessAudit = canAccessAuditHistoryScreen({
    isAuthLoading,
    isAuthenticated,
    accessStatus,
    activeProperty,
    canViewAuditReports: permissions.canViewAuditReports,
  });

  const ownerPropertyId =
    canAccessAudit && activeProperty ? activeProperty.id : null;

  const wasBlurredRef = useRef(false);
  const loadMoreGuardRef = useRef(false);
  const auditStateRef = useRef({
    propertyId: auditHistory.propertyId,
    loadStatus: auditHistory.loadStatus,
    isRefreshing: auditHistory.isRefreshing,
  });

  useEffect(() => {
    auditStateRef.current = {
      propertyId: auditHistory.propertyId,
      loadStatus: auditHistory.loadStatus,
      isRefreshing: auditHistory.isRefreshing,
    };
  }, [
    auditHistory.propertyId,
    auditHistory.loadStatus,
    auditHistory.isRefreshing,
  ]);

  useEffect(() => {
    wasBlurredRef.current = false;
    loadMoreGuardRef.current = false;

    if (!ownerPropertyId) {
      clearPropertyAuditHistory();
      return;
    }

    void loadPropertyAuditHistory({ categoryFilter: 'all' });

    return () => {
      clearPropertyAuditHistory();
    };
  }, [ownerPropertyId, loadPropertyAuditHistory, clearPropertyAuditHistory]);

  useFocusEffect(
    useCallback(() => {
      if (wasBlurredRef.current && ownerPropertyId) {
        wasBlurredRef.current = false;
        const current = auditStateRef.current;
        if (
          current.propertyId === ownerPropertyId &&
          current.loadStatus === 'ready' &&
          !current.isRefreshing
        ) {
          void refreshPropertyAuditHistory();
        }
      }

      return () => {
        wasBlurredRef.current = true;
      };
    }, [ownerPropertyId, refreshPropertyAuditHistory])
  );

  const handleSelectCategory = useCallback(
    (category: FinancialAuditEventCategory) => {
      if (!ownerPropertyId) {
        return;
      }
      if (
        auditHistory.categoryFilter === category &&
        auditHistory.loadStatus === 'ready' &&
        !auditHistory.loadError
      ) {
        return;
      }
      loadMoreGuardRef.current = false;
      void loadPropertyAuditHistory({ categoryFilter: category });
    },
    [
      ownerPropertyId,
      auditHistory.categoryFilter,
      auditHistory.loadStatus,
      auditHistory.loadError,
      loadPropertyAuditHistory,
    ]
  );

  const handleRefresh = useCallback(() => {
    if (!ownerPropertyId || auditHistory.isRefreshing) {
      return;
    }
    void refreshPropertyAuditHistory();
  }, [ownerPropertyId, auditHistory.isRefreshing, refreshPropertyAuditHistory]);

  const handleLoadMore = useCallback(() => {
    if (
      !ownerPropertyId ||
      loadMoreGuardRef.current ||
      auditHistory.isLoadingMore ||
      auditHistory.isRefreshing ||
      !auditHistory.hasMore
    ) {
      return;
    }
    loadMoreGuardRef.current = true;
    void loadMorePropertyAuditHistory().finally(() => {
      loadMoreGuardRef.current = false;
    });
  }, [
    ownerPropertyId,
    auditHistory.isLoadingMore,
    auditHistory.isRefreshing,
    auditHistory.hasMore,
    loadMorePropertyAuditHistory,
  ]);

  if (!canAccessAudit || !activeProperty || !ownerPropertyId) {
    const isResolving = isAuthLoading || accessStatus === 'loading';
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Financial Audit History"
            subtitle="Owner access verification"
            showBack
          />
        }>
        {isResolving ? (
          <LoadingState
            title="Verifying owner access..."
            description="Confirming active property ownership before loading financial audit history."
          />
        ) : (
          <ErrorState
            title="Owner Access Required"
            message="Financial audit history is available only to the active property owner."
          />
        )}
      </ScreenContainer>
    );
  }

  const isPropertyMismatch = auditHistory.propertyId !== ownerPropertyId;
  const isInitialLoading =
    isPropertyMismatch ||
    auditHistory.loadStatus === 'idle' ||
    (auditHistory.loadStatus === 'loading' && auditHistory.items.length === 0);
  const isBlockingError =
    !isPropertyMismatch &&
    auditHistory.loadStatus === 'error' &&
    auditHistory.items.length === 0;
  const visibleItems = isPropertyMismatch ? [] : auditHistory.items;

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={!isPropertyMismatch && auditHistory.isRefreshing}
          onRefresh={handleRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Financial Audit History"
          subtitle={`${activeProperty.name} · Chronological activity (IST)`}
          showBack
          rightAction={<StatusBadge label="Owner Only" tone="success" />}
        />
      }>
      <SurfaceCard
        style={{
          ...styles.infoBanner,
          backgroundColor: colors.infoSurface,
          borderColor: colors.infoBorder,
        }}>
        <View style={styles.infoBannerHeader}>
          <AppIcon name="shield" size="sm" color={colors.info} />
          <AppText variant="label" color="info" style={styles.flex}>
            Immutable Financial Activity Trail
          </AppText>
        </View>
        <AppText variant="caption" color="textSecondary">
          Tracks recorded rent payments, period allocations, security deposit
          activity, and billing updates for {activeProperty.name}. All times are
          shown in IST.
        </AppText>
      </SurfaceCard>

      <View style={styles.filterSection}>
        <SectionHeader
          title="Filter Activity"
          subtitle="Scoped strictly to this active PG property"
        />
        <View style={styles.filterRow}>
          {AUDIT_CATEGORY_FILTER_OPTIONS.map((option) => (
            <AppButton
              key={option.value}
              label={option.label}
              size="sm"
              variant={
                auditHistory.categoryFilter === option.value
                  ? 'primary'
                  : 'outline'
              }
              disabled={auditHistory.isRefreshing}
              onPress={() => handleSelectCategory(option.value)}
            />
          ))}
        </View>
      </View>

      {isInitialLoading ? (
        <LoadingState
          title="Loading financial audit history..."
          description="Fetching chronological financial events for this property."
        />
      ) : isBlockingError ? (
        <ErrorState
          title="Could Not Load Audit History"
          message={
            auditHistory.loadError ??
            'Unable to fetch financial audit history right now.'
          }
          retryLabel="Retry"
          onRetry={() => {
            void loadPropertyAuditHistory({
              categoryFilter: auditHistory.categoryFilter,
            });
          }}
        />
      ) : (
        <View style={styles.timelineSection}>
          <SectionHeader
            title="Activity Timeline"
            subtitle={
              visibleItems.length === 0
                ? 'No matching events recorded'
                : `${visibleItems.length} event${visibleItems.length === 1 ? '' : 's'} shown`
            }
          />

          {auditHistory.loadError ? (
            <SurfaceCard
              style={{
                ...styles.inlineErrorBanner,
                backgroundColor: colors.errorSurface,
                borderColor: colors.errorBorder,
              }}>
              <View style={styles.inlineErrorRow}>
                <AppIcon name="error" size="sm" color={colors.error} />
                <AppText variant="caption" color="error" style={styles.flex}>
                  {auditHistory.loadError}
                </AppText>
              </View>
              <View style={styles.inlineErrorActions}>
                <AppButton
                  label={
                    auditHistory.loadErrorSource === 'load_more' &&
                    auditHistory.hasMore
                      ? 'Retry Load More'
                      : 'Retry Refresh'
                  }
                  size="sm"
                  variant="outline"
                  loading={
                    auditHistory.loadErrorSource === 'load_more'
                      ? auditHistory.isLoadingMore
                      : auditHistory.isRefreshing
                  }
                  disabled={
                    auditHistory.isLoadingMore || auditHistory.isRefreshing
                  }
                  onPress={() => {
                    if (
                      auditHistory.loadErrorSource === 'load_more' &&
                      auditHistory.hasMore
                    ) {
                      handleLoadMore();
                    } else {
                      handleRefresh();
                    }
                  }}
                />
              </View>
            </SurfaceCard>
          ) : null}

          {visibleItems.length === 0 ? (
            <EmptyState
              icon="shield"
              title="No Financial Activity Yet"
              description={
                auditHistory.categoryFilter === 'all'
                  ? 'Recorded rent payments, allocations, security deposit transactions, and billing updates will appear here.'
                  : 'No financial events match this category filter in the active property.'
              }
              actionLabel={
                auditHistory.categoryFilter === 'all'
                  ? 'Refresh'
                  : 'Show All Activity'
              }
              onActionPress={() => {
                if (auditHistory.categoryFilter === 'all') {
                  handleRefresh();
                } else {
                  handleSelectCategory('all');
                }
              }}
            />
          ) : (
            <View style={styles.cardStack}>
              {visibleItems.map((item) => {
                const model = buildAuditCardDisplayModel(item);
                const detailRoute = model.paymentDetailRoute;

                const cardBody = (
                  <SurfaceCard style={styles.auditCard}>
                    <View style={styles.cardHeader}>
                      <View style={styles.titleBlock}>
                        <AppText variant="subheading" color="textPrimary">
                          {model.title}
                        </AppText>
                        <View style={styles.badgeRow}>
                          <StatusBadge
                            label={model.categoryLabel}
                            tone={model.badgeTone}
                          />
                          {model.isReplacementPayment ? (
                            <StatusBadge label="Replacement" tone="info" />
                          ) : null}
                        </View>
                      </View>
                      {model.amountLabel ? (
                        <AppText variant="heading" color="primary" tabularNums>
                          {model.amountLabel}
                        </AppText>
                      ) : null}
                    </View>

                    <AppText variant="body" color="textPrimary">
                      {model.description}
                    </AppText>

                    {model.contextFields.length > 0 ? (
                      <View
                        style={[
                          styles.contextBlock,
                          { borderTopColor: colors.divider },
                        ]}>
                        {model.contextFields.map((field) => (
                          <View key={field.label} style={styles.contextRow}>
                            <AppText variant="caption" color="textMuted">
                              {field.label}
                            </AppText>
                            <AppText
                              variant="caption"
                              color="textSecondary"
                              style={styles.contextValue}>
                              {field.value}
                            </AppText>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.footerRow,
                        { borderTopColor: colors.divider },
                      ]}>
                      <AppText variant="caption" color="textMuted">
                        {model.timestampIstLabel}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {model.actorLabel}
                      </AppText>
                    </View>

                    {detailRoute ? (
                      <View
                        style={[
                          styles.linkRow,
                          { borderTopColor: colors.divider },
                        ]}>
                        <AppText variant="label" color="primary">
                          View Payment Details
                        </AppText>
                        <AppIcon
                          name="chevronRight"
                          size="sm"
                          color={colors.primary}
                        />
                      </View>
                    ) : null}
                  </SurfaceCard>
                );

                if (!detailRoute) {
                  return <View key={model.id}>{cardBody}</View>;
                }

                return (
                  <Pressable
                    key={model.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${model.title} — View Payment Details`}
                    onPress={() => router.push(detailRoute)}
                    style={({ pressed }) => [
                      styles.pressableCard,
                      pressed && styles.cardPressed,
                    ]}>
                    {cardBody}
                  </Pressable>
                );
              })}

              {auditHistory.hasMore ? (
                <AppButton
                  label={
                    auditHistory.isLoadingMore
                      ? 'Loading Older Activity...'
                      : 'Load Older Activity'
                  }
                  variant="outline"
                  fullWidth
                  loading={auditHistory.isLoadingMore}
                  disabled={
                    auditHistory.isLoadingMore || auditHistory.isRefreshing
                  }
                  onPress={handleLoadMore}
                />
              ) : (
                <AppText
                  variant="caption"
                  color="textMuted"
                  align="center"
                  style={styles.endOfListNote}>
                  Showing all recorded audit events for this view.
                </AppText>
              )}
            </View>
          )}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  infoBanner: {
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  infoBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  filterSection: {
    gap: Spacing.md,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  timelineSection: {
    gap: Spacing.md,
  },
  inlineErrorBanner: {
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  inlineErrorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
  },
  inlineErrorActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  cardStack: {
    gap: Spacing.md,
  },
  pressableCard: {
    borderRadius: Radii.lg,
  },
  cardPressed: {
    opacity: 0.88,
  },
  auditCard: {
    gap: Spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  titleBlock: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xs,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  contextBlock: {
    borderTopWidth: LayoutConstants.borderWidth,
    paddingTop: Spacing.sm,
    gap: Spacing.xs,
  },
  contextRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  contextValue: {
    flexShrink: 1,
    textAlign: 'right',
  },
  footerRow: {
    borderTopWidth: LayoutConstants.borderWidth,
    paddingTop: Spacing.sm,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  linkRow: {
    borderTopWidth: LayoutConstants.borderWidth,
    paddingTop: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  endOfListNote: {
    paddingVertical: Spacing.sm,
  },
});
