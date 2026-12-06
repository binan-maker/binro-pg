import { useCallback, useEffect, useMemo, useState } from 'react';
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
  ListRow,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import {
  BillingScheduleModal,
  type PropertyAgreementSummary,
  useAgreements,
} from '@/features/agreements';
import { formatPaiseInr } from '@/features/financial';
import { useTheme } from '@/hooks/use-theme';
import type { SemanticTone } from '@/types/common';
import { APP_ROUTES, buildTenantDetailRoute } from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

type AgreementFilter = 'all' | 'active' | 'draft' | 'ended' | 'cancelled';

function statusTone(
  status: PropertyAgreementSummary['agreement']['status']
): SemanticTone {
  switch (status) {
    case 'active':
      return 'success';
    case 'draft':
      return 'info';
    case 'ended':
      return 'neutral';
    case 'cancelled':
      return 'warning';
  }
}

export default function PaymentsScreen() {
  const { colors } = useTheme();
  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const {
    hub,
    loadPropertyHub,
    refreshPropertyHub,
    previewDatabaseSchedule,
    previewLocalSchedule,
    generateBillingPeriods,
  } = useAgreements();

  const [filter, setFilter] = useState<AgreementFilter>('all');
  const [selectedScheduleAgreementId, setSelectedScheduleAgreementId] =
    useState<string | null>(null);
  const [hubNotice, setHubNotice] = useState<string | null>(null);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);

  useEffect(() => {
    if (!hasAccess || !activePropertyId) {
      return;
    }
    void loadPropertyHub();
  }, [hasAccess, activePropertyId, loadPropertyHub]);

  useFocusEffect(
    useCallback(() => {
      if (!hasAccess || !activePropertyId) {
        return;
      }
      if (hub.loadStatus === 'ready') {
        void refreshPropertyHub();
      }
    }, [hasAccess, activePropertyId, hub.loadStatus, refreshPropertyHub])
  );

  const filteredAgreements = useMemo(() => {
    if (filter === 'all') {
      return hub.agreements;
    }
    return hub.agreements.filter((item) => item.agreement.status === filter);
  }, [hub.agreements, filter]);

  const draftAgreements = useMemo(
    () => hub.agreements.filter((item) => item.agreement.status === 'draft'),
    [hub.agreements]
  );

  const agreementsNeedingPeriods = useMemo(
    () => hub.agreements.filter((item) => item.needsPeriodGeneration),
    [hub.agreements]
  );

  const selectedScheduleSummary = selectedScheduleAgreementId
    ? hub.agreements.find(
        (item) => item.agreement.id === selectedScheduleAgreementId
      ) ?? null
    : null;

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        hasBottomTabBar
        header={
          <ScreenHeader
            title="Payments & Billing"
            subtitle="Verifying access"
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming active property access for rent agreements and billing."
        />
      </ScreenContainer>
    );
  }

  const isInitialLoading =
    hub.loadStatus === 'idle' ||
    hub.loadStatus === 'loading' ||
    hub.propertyId !== activeProperty.id;

  return (
    <ScreenContainer
      hasBottomTabBar
      refreshControl={
        <RefreshControl
          refreshing={hub.isRefreshing}
          onRefresh={() => {
            setHubNotice(null);
            void refreshPropertyHub();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Payments & Billing"
          subtitle={`${activeProperty.name} · Rent agreements & billing`}
          rightAction={
            <StatusBadge
              label={
                permissions.canManageRentAgreements
                  ? 'Owner · Manage'
                  : 'Warden · Read-Only'
              }
              tone={permissions.canManageRentAgreements ? 'success' : 'info'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canManageRentAgreements
            ? 'Showing live rent agreements and persisted billing periods. Totals reflect Calculated Rent only — payment collection & security deposit ledgers follow in the next update.'
            : 'Read-only access: inspect rent agreements, versioned terms, and calculated billing periods. Creating agreements or generating billing periods is restricted to the active property owner.'
        }
      />

      {hubNotice ? (
        <SurfaceCard
          style={{
            ...styles.noticeBanner,
            backgroundColor: colors.successSurface,
            borderColor: colors.successBorder,
          }}>
          <AppIcon name="check" size="sm" color={colors.success} />
          <AppText variant="caption" color="success" style={styles.flex}>
            {hubNotice}
          </AppText>
        </SurfaceCard>
      ) : null}

      {isInitialLoading ? (
        <LoadingState
          title="Loading rent agreements & billing..."
          description="Fetching agreements and persisted billing periods for this property."
        />
      ) : hub.loadStatus === 'error' ? (
        <ErrorState
          title="Could Not Load Billing Hub"
          message={
            hub.loadError ??
            'Unable to fetch rent agreements and billing periods right now.'
          }
          onRetry={() => {
            void refreshPropertyHub();
          }}
        />
      ) : (
        <>
          <SectionHeader
            title="Property Calculated Rent Overview"
            subtitle="Authoritative persisted rent billing periods (Calculated Rent only)"
          />
          <SurfaceCard style={styles.overviewCard}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="label" color="textSecondary">
                  Total Saved Calculated Rent
                </AppText>
                <AppText variant="title" color="primary">
                  {formatPaiseInr(hub.totalCalculatedPaise)}
                </AppText>
              </View>
              <StatusBadge label="Calculated Only" tone="info" />
            </View>

            <View
              style={[
                styles.divider,
                { borderTopColor: colors.divider },
              ]}
            />

            <View style={styles.statsGrid}>
              <View style={styles.statCell}>
                <AppText variant="heading" color="textPrimary">
                  {hub.activeAgreementCount}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Active
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="heading" color="textPrimary">
                  {hub.draftAgreementCount}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Drafts
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="heading" color="textPrimary">
                  {hub.endedAgreementCount}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Ended
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="heading" color="textPrimary">
                  {hub.activeStaysWithoutAgreement.length}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  No Agreement
                </AppText>
              </View>
            </View>

            {hub.hasMoreAgreements ? (
              <AppText variant="caption" color="textMuted">
                Showing the most recent 100 agreements in this property summary.
              </AppText>
            ) : null}
          </SurfaceCard>

          {(hub.activeStaysWithoutAgreement.length > 0 ||
            draftAgreements.length > 0 ||
            agreementsNeedingPeriods.length > 0) && (
            <View style={styles.sectionBlock}>
              <SectionHeader
                title="Needs Attention"
                subtitle="Stays without agreements, pending drafts, and agreements without saved periods"
              />
              <SurfaceCard padded={false}>
                {hub.activeStaysWithoutAgreement.map((stayItem, idx) => (
                  <ListRow
                    key={`missing-agr:${stayItem.stayId}`}
                    title={stayItem.tenantName}
                    subtitle={
                      stayItem.previousStayId
                        ? `Transferred active stay (checked in ${formatIsoDateToIndian(stayItem.checkInDate)}) — previous agreement did not clone`
                        : `Active stay checked in ${formatIsoDateToIndian(stayItem.checkInDate)} — no agreement yet`
                    }
                    leadingIcon="warning"
                    trailingAccessory={
                      <StatusBadge label="Needs Agreement" tone="warning" />
                    }
                    showChevron
                    showDivider={
                      idx < hub.activeStaysWithoutAgreement.length - 1 ||
                      draftAgreements.length > 0 ||
                      agreementsNeedingPeriods.length > 0
                    }
                    onPress={() =>
                      router.push(buildTenantDetailRoute(stayItem.tenantId))
                    }
                  />
                ))}

                {draftAgreements.map((item, idx) => (
                  <ListRow
                    key={`draft-attn:${item.agreement.id}`}
                    title={`${item.tenantName} · ${item.agreement.agreementNumber ?? 'Draft'}`}
                    subtitle={`Draft ${item.agreement.billingCycle} agreement starting ${formatIsoDateToIndian(item.agreement.startDate)}`}
                    leadingIcon="schedule"
                    trailingAccessory={
                      <StatusBadge label="Draft" tone="info" />
                    }
                    showChevron
                    showDivider={
                      idx < draftAgreements.length - 1 ||
                      agreementsNeedingPeriods.length > 0
                    }
                    onPress={() =>
                      router.push(buildTenantDetailRoute(item.agreement.tenantId))
                    }
                  />
                ))}

                {agreementsNeedingPeriods.map((item, idx) => (
                  <ListRow
                    key={`no-periods:${item.agreement.id}`}
                    title={`${item.tenantName} · ${item.agreement.agreementNumber ?? 'Agreement'}`}
                    subtitle={`${item.agreement.status.toUpperCase()} agreement has 0 saved billing periods`}
                    leadingIcon="payments"
                    trailingAccessory={
                      <StatusBadge label="No Periods" tone="warning" />
                    }
                    showChevron
                    showDivider={idx < agreementsNeedingPeriods.length - 1}
                    onPress={() =>
                      setSelectedScheduleAgreementId(item.agreement.id)
                    }
                  />
                ))}
              </SurfaceCard>
            </View>
          )}

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Rent Agreements Directory"
              subtitle={`${hub.agreements.length} agreement${hub.agreements.length === 1 ? '' : 's'} loaded`}
            />

            <View style={styles.filterRow}>
              {(
                ['all', 'active', 'draft', 'ended', 'cancelled'] as const
              ).map((option) => (
                <AppButton
                  key={option}
                  label={option[0].toUpperCase() + option.slice(1)}
                  size="sm"
                  variant={filter === option ? 'primary' : 'outline'}
                  onPress={() => setFilter(option)}
                />
              ))}
            </View>

            {filteredAgreements.length === 0 ? (
              <EmptyState
                icon="payments"
                title="No Rent Agreements Found"
                description={
                  filter === 'all'
                    ? 'Open any resident profile with an active stay from the Tenants tab to create a rent agreement.'
                    : `No ${filter} rent agreements exist in this view.`
                }
                actionLabel="Open Tenants"
                onActionPress={() => router.push(APP_ROUTES.TENANTS)}
              />
            ) : (
              <View style={styles.cardStack}>
                {filteredAgreements.map((item) => {
                  const agreement = item.agreement;
                  const latestTerm = item.terms[item.terms.length - 1] ?? null;

                  return (
                    <SurfaceCard key={agreement.id} style={styles.itemCard}>
                      <View style={styles.rowBetween}>
                        <View style={styles.flex}>
                          <AppText variant="subheading" color="textPrimary">
                            {item.tenantName}
                          </AppText>
                          <AppText variant="caption" color="textSecondary">
                            {agreement.agreementNumber ??
                              `AGR-${agreement.id.slice(0, 8).toUpperCase()}`}{' '}
                            · {agreement.billingCycle.toUpperCase()}
                            {item.stayStatus
                              ? ` · Stay ${item.stayStatus.toUpperCase()}`
                              : ''}
                          </AppText>
                        </View>
                        <StatusBadge
                          label={agreement.status.toUpperCase()}
                          tone={statusTone(agreement.status)}
                        />
                      </View>

                      <View style={styles.rowBetween}>
                        <AppText variant="caption" color="textSecondary">
                          {latestTerm
                            ? `Rate: ${formatPaiseInr(latestTerm.rentAmountPaise)} / ${agreement.billingCycle === 'monthly' ? 'mo' : 'day'}`
                            : 'No rent term'}
                          {' · '}
                          {formatIsoDateToIndian(agreement.startDate)}
                          {agreement.endDate
                            ? ` → ${formatIsoDateToIndian(agreement.endDate)}`
                            : ' → Open'}
                        </AppText>
                        <AppText variant="bodyMedium" color="primary">
                          {formatPaiseInr(
                            item.billingSummary.totalCalculatedPaise
                          )}
                        </AppText>
                      </View>

                      <View style={styles.rowBetween}>
                        <AppText variant="caption" color="textMuted">
                          {item.billingSummary.calculatedPeriodCount} saved
                          period
                          {item.billingSummary.calculatedPeriodCount === 1
                            ? ''
                            : 's'}
                        </AppText>
                        <View style={styles.itemActions}>
                          <AppButton
                            label={
                              agreement.status === 'active' ||
                              agreement.status === 'ended'
                                ? 'Schedule & Periods'
                                : 'Preview'
                            }
                            size="sm"
                            variant="outline"
                            onPress={() =>
                              setSelectedScheduleAgreementId(agreement.id)
                            }
                          />
                          <AppButton
                            label="Resident"
                            size="sm"
                            variant="ghost"
                            onPress={() =>
                              router.push(
                                buildTenantDetailRoute(agreement.tenantId)
                              )
                            }
                          />
                        </View>
                      </View>
                    </SurfaceCard>
                  );
                })}
              </View>
            )}
          </View>

          <SectionHeader
            title="Rent Calculation Sandbox"
            subtitle="Test custom monthly/daily proration scenarios locally without saving"
          />
          <SurfaceCard padded={false}>
            <ListRow
              title="Rent Calculation Preview Tool"
              subtitle="Verify leap-year February, mid-month check-in, and rent change proration locally"
              leadingIcon="rupee"
              trailingAccessory={<StatusBadge label="Sandbox" tone="neutral" />}
              showChevron
              onPress={() => router.push(APP_ROUTES.RENT_PREVIEW)}
            />
          </SurfaceCard>
        </>
      )}

      <BillingScheduleModal
        visible={selectedScheduleSummary !== null}
        bundle={selectedScheduleSummary}
        stayCheckOutDate={selectedScheduleSummary?.stayCheckOutDate ?? null}
        canManageRentAgreements={permissions.canManageRentAgreements}
        onClose={() => setSelectedScheduleAgreementId(null)}
        onPreviewDatabaseSchedule={previewDatabaseSchedule}
        onPreviewLocalSchedule={previewLocalSchedule}
        onGenerateBillingPeriods={generateBillingPeriods}
        onGenerated={(msg) => setHubNotice(msg)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  flex: {
    flex: 1,
  },
  overviewCard: {
    gap: Spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  divider: {
    borderTopWidth: LayoutConstants.borderWidth,
  },
  statsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  statCell: {
    flex: 1,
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
  itemCard: {
    gap: Spacing.xs,
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
});
