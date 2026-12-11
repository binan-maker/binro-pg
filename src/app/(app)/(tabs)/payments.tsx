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
import {
  DepositSummaryCard,
  type DepositStatusFilter,
  useDeposits,
} from '@/features/deposits';
import { formatPaiseInr } from '@/features/financial';
import {
  PaymentSummaryCard,
  buildBedLocationLabelMap,
  isValidUuid,
  usePayments,
} from '@/features/payments';
import { useStructure } from '@/features/structure';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import type { PaymentStatus } from '@/lib/supabase/types';
import type { SemanticTone } from '@/types/common';
import {
  APP_ROUTES,
  buildCreateDepositRoute,
  buildDepositDetailRoute,
  buildPaymentDetailRoute,
  buildRecordPaymentRoute,
  buildReplacePaymentRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

type PaymentsTabSection = 'payments' | 'agreements' | 'deposits';
type AgreementFilter = 'all' | 'active' | 'draft' | 'ended' | 'cancelled';
type LedgerStatusFilter = PaymentStatus | 'all';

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
  const layout = useResponsiveLayout();
  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const { buildings, floors, rooms, beds } = useStructure();
  const {
    hub,
    loadPropertyHub,
    refreshPropertyHub,
    previewDatabaseSchedule,
    previewLocalSchedule,
    generateBillingPeriods,
  } = useAgreements();
  const {
    mutation,
    ledger,
    loadPropertyLedger,
    refreshPropertyLedger,
    loadMorePropertyLedger,
    retryPendingReplacementStorage,
    dismissReplacementConflict,
  } = usePayments();
  const {
    overview: depositOverview,
    loadPropertyDeposits,
    refreshPropertyDeposits,
    loadMorePropertyDeposits,
  } = useDeposits();

  const [activeSection, setActiveSection] =
    useState<PaymentsTabSection>('payments');
  const [filter, setFilter] = useState<AgreementFilter>('all');
  const [selectedScheduleAgreementId, setSelectedScheduleAgreementId] =
    useState<string | null>(null);
  const [hubNotice, setHubNotice] = useState<string | null>(null);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);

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

  useEffect(() => {
    if (!hasAccess || !activePropertyId) {
      return;
    }
    void loadPropertyHub();
    void loadPropertyLedger();
    if (permissions.canViewDeposits) {
      void loadPropertyDeposits({ statusFilter: 'all' });
    }
  }, [
    hasAccess,
    activePropertyId,
    permissions.canViewDeposits,
    loadPropertyHub,
    loadPropertyLedger,
    loadPropertyDeposits,
  ]);

  useFocusEffect(
    useCallback(() => {
      if (!hasAccess || !activePropertyId) {
        return;
      }
      if (hub.loadStatus === 'ready') {
        void refreshPropertyHub();
      }
      if (ledger.loadStatus === 'ready') {
        void refreshPropertyLedger();
      }
      if (
        permissions.canViewDeposits &&
        depositOverview.loadStatus === 'ready'
      ) {
        void refreshPropertyDeposits();
      }
    }, [
      hasAccess,
      activePropertyId,
      hub.loadStatus,
      ledger.loadStatus,
      permissions.canViewDeposits,
      depositOverview.loadStatus,
      refreshPropertyHub,
      refreshPropertyLedger,
      refreshPropertyDeposits,
    ])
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
          description="Confirming active property access for rent payments and billing."
        />
      </ScreenContainer>
    );
  }

  const isAgreementsLoading =
    hub.loadStatus === 'idle' ||
    hub.loadStatus === 'loading' ||
    hub.propertyId !== activeProperty.id;

  const isLedgerLoading =
    ledger.loadStatus === 'idle' ||
    ledger.loadStatus === 'loading' ||
    ledger.propertyId !== activeProperty.id;

  const isDepositsLoading =
    depositOverview.loadStatus === 'idle' ||
    depositOverview.loadStatus === 'loading' ||
    depositOverview.propertyId !== activeProperty.id;

  const isRefreshingActive =
    activeSection === 'payments'
      ? ledger.isRefreshing
      : activeSection === 'agreements'
        ? hub.isRefreshing
        : depositOverview.isRefreshing;

  const unresolvedPending =
    permissions.canManagePayments &&
    mutation.unresolvedAmbiguousPayment &&
    mutation.unresolvedAmbiguousPayment.propertyId === activeProperty.id
      ? mutation.unresolvedAmbiguousPayment
      : null;
  const persistenceBlocked =
    permissions.canManagePayments && Boolean(mutation.persistenceError);
  const unresolvedReplacementPending =
    permissions.canManagePayments &&
    mutation.unresolvedAmbiguousReplacement &&
    mutation.unresolvedAmbiguousReplacement.propertyId === activeProperty.id
      ? mutation.unresolvedAmbiguousReplacement
      : null;
  const activeReplacementConflict =
    permissions.canManagePayments &&
    mutation.replacementConflict &&
    mutation.replacementConflict.propertyId === activeProperty.id
      ? mutation.replacementConflict
      : null;
  const replacementPersistenceBlocked =
    permissions.canManagePayments &&
    Boolean(mutation.replacementPersistenceError);

  return (
    <ScreenContainer
      hasBottomTabBar
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingActive}
          onRefresh={() => {
            setHubNotice(null);
            void refreshPropertyLedger();
            void refreshPropertyHub();
            if (permissions.canViewDeposits) {
              void refreshPropertyDeposits();
            }
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Payments & Billing"
          subtitle={`${activeProperty.name} · Rent ledger & agreements`}
          rightAction={
            <StatusBadge
              label={
                permissions.canManagePayments
                  ? 'Owner · Manage'
                  : 'Warden · Read-Only'
              }
              tone={permissions.canManagePayments ? 'success' : 'info'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canManagePayments
            ? 'Record rent payments, allocate funds across billing periods, track unallocated advances, and manage rent agreements.'
            : 'Read-only financial access: inspect recorded rent payments, advances, agreements, and calculated billing periods. Financial mutations are restricted to the active property owner.'
        }
      />

      {persistenceBlocked ? (
        <SurfaceCard
          style={{
            ...styles.recoveryBanner,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <View style={styles.ledgerErrorRow}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <View style={[styles.flex, styles.recoveryBannerBody]}>
              <AppText variant="bodyMedium" color="error">
                Payment Recovery Storage Check Needed
              </AppText>
              <AppText variant="caption" color="error">
                {mutation.persistenceError}
              </AppText>
            </View>
          </View>
          <View style={styles.ledgerErrorActions}>
            <AppButton
              label="Open Recovery Screen"
              size="sm"
              variant="outline"
              onPress={() => router.push(buildRecordPaymentRoute())}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {unresolvedPending ? (
        <SurfaceCard
          style={{
            ...styles.recoveryBanner,
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          }}>
          <View style={styles.ledgerErrorRow}>
            <AppIcon name="warning" size="sm" color={colors.warning} />
            <View style={[styles.flex, styles.recoveryBannerBody]}>
              <AppText variant="bodyMedium" color="warning">
                Unconfirmed Payment Pending Verification
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {formatPaiseInr(unresolvedPending.amountPaise)} on{' '}
                {formatIsoDateToIndian(unresolvedPending.paymentDate)} (IST) is
                awaiting server verification. Verify status or retry the exact
                original details before recording another payment.
              </AppText>
            </View>
          </View>
          <View style={styles.ledgerErrorActions}>
            <AppButton
              label="Verify Pending Payment"
              size="sm"
              variant="primary"
              onPress={() =>
                router.push(
                  buildRecordPaymentRoute({
                    tenantId: isValidUuid(unresolvedPending.tenantId)
                      ? unresolvedPending.tenantId
                      : undefined,
                    stayId: isValidUuid(unresolvedPending.stayId)
                      ? unresolvedPending.stayId
                      : undefined,
                  })
                )
              }
            />
          </View>
        </SurfaceCard>
      ) : null}

      {replacementPersistenceBlocked ? (
        <SurfaceCard
          style={{
            ...styles.recoveryBanner,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <View style={styles.ledgerErrorRow}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <View style={[styles.flex, styles.recoveryBannerBody]}>
              <AppText variant="bodyMedium" color="error">
                Replacement Recovery Storage Check Needed
              </AppText>
              <AppText variant="caption" color="error">
                {mutation.replacementPersistenceError}
              </AppText>
            </View>
          </View>
          <View style={styles.ledgerErrorActions}>
            <AppButton
              label="Retry Storage Check"
              size="sm"
              variant="outline"
              loading={mutation.isHydratingPendingReplacement}
              disabled={mutation.isHydratingPendingReplacement}
              onPress={() => void retryPendingReplacementStorage()}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {activeReplacementConflict ? (
        <SurfaceCard
          style={{
            ...styles.recoveryBanner,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <View style={styles.ledgerErrorRow}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <View style={[styles.flex, styles.recoveryBannerBody]}>
              <AppText variant="bodyMedium" color="error">
                Replacement Already Recorded
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {activeReplacementConflict.message}
              </AppText>
            </View>
          </View>
          <View style={styles.ledgerErrorActions}>
            <AppButton
              label="Inspect Replacement"
              size="sm"
              variant="primary"
              onPress={() =>
                router.push(
                  buildPaymentDetailRoute(
                    activeReplacementConflict.existingPaymentId
                  )
                )
              }
            />
            <AppButton
              label="Dismiss"
              size="sm"
              variant="outline"
              onPress={dismissReplacementConflict}
            />
          </View>
        </SurfaceCard>
      ) : unresolvedReplacementPending ? (
        <SurfaceCard
          style={{
            ...styles.recoveryBanner,
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          }}>
          <View style={styles.ledgerErrorRow}>
            <AppIcon name="warning" size="sm" color={colors.warning} />
            <View style={[styles.flex, styles.recoveryBannerBody]}>
              <AppText variant="bodyMedium" color="warning">
                Unconfirmed Replacement Pending Verification
              </AppText>
              <AppText variant="caption" color="textSecondary">
                Replacement of{' '}
                {formatPaiseInr(unresolvedReplacementPending.amountPaise)} dated{' '}
                {formatIsoDateToIndian(
                  unresolvedReplacementPending.paymentDate
                )}{' '}
                (IST) is awaiting verification against the ledger.
              </AppText>
            </View>
          </View>
          <View style={styles.ledgerErrorActions}>
            <AppButton
              label="Verify Replacement Status"
              size="sm"
              variant="primary"
              onPress={() =>
                router.push(
                  buildReplacePaymentRoute(
                    unresolvedReplacementPending.supersedesPaymentId
                  )
                )
              }
            />
          </View>
        </SurfaceCard>
      ) : null}

      <View style={styles.sectionToggleRow}>
        <AppButton
          label={`Rent Payments${ledger.summary.totalPaymentCount > 0 ? ` (${ledger.summary.totalPaymentCount})` : ''}`}
          size="sm"
          variant={activeSection === 'payments' ? 'primary' : 'outline'}
          onPress={() => setActiveSection('payments')}
          style={{
            ...styles.sectionToggleBtn,
            minWidth: layout.isSmallPhone ? '46%' : 100,
          }}
        />
        <AppButton
          label={`Agreements${hub.agreements.length > 0 ? ` (${hub.agreements.length})` : ''}`}
          size="sm"
          variant={activeSection === 'agreements' ? 'primary' : 'outline'}
          onPress={() => setActiveSection('agreements')}
          style={{
            ...styles.sectionToggleBtn,
            minWidth: layout.isSmallPhone ? '46%' : 100,
          }}
        />
        <AppButton
          label={`Deposits${depositOverview.summary.totalDepositsCount > 0 ? ` (${depositOverview.summary.totalDepositsCount})` : ''}`}
          size="sm"
          variant={activeSection === 'deposits' ? 'primary' : 'outline'}
          onPress={() => setActiveSection('deposits')}
          style={{
            ...styles.sectionToggleBtn,
            minWidth: layout.isSmallPhone ? '100%' : 100,
          }}
        />
      </View>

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

      {activeSection === 'payments' ? (
        isLedgerLoading ? (
          <LoadingState
            title="Loading rent payments..."
            description="Fetching recorded payments, allocations, and advance balances."
          />
        ) : ledger.loadStatus === 'error' ? (
          <ErrorState
            title="Could Not Load Rent Payments"
            message={
              ledger.loadError ??
              'Unable to fetch recorded payments for this property right now.'
            }
            onRetry={() => {
              void refreshPropertyLedger();
            }}
          />
        ) : (
          <>
            {permissions.canManagePayments ? (
              <AppButton
                label="Record Rent Payment"
                leadingIcon="add"
                variant="primary"
                fullWidth
                onPress={() => router.push(buildRecordPaymentRoute())}
              />
            ) : null}

            <SectionHeader
              title="Property Collections Summary"
              subtitle="Posted payments, active rent allocations, and unallocated advances"
            />

            <SurfaceCard style={styles.overviewCard}>
              <View style={styles.rowBetween}>
                <View style={styles.flex}>
                  <AppText variant="label" color="textSecondary">
                    Posted Collections
                  </AppText>
                  <AppText variant="title" color="primary" tabularNums>
                    {formatPaiseInr(ledger.summary.postedTotalPaise)}
                  </AppText>
                </View>
                <StatusBadge
                  label={`${ledger.summary.postedCount} Posted`}
                  tone="success"
                />
              </View>

              <View
                style={[styles.divider, { borderTopColor: colors.divider }]}
              />

              <View style={styles.statsGrid}>
                <View
                  style={[
                    styles.statCell,
                    { minWidth: layout.isSmallPhone ? '45%' : 110 },
                  ]}>
                  <AppText variant="heading" color="success" tabularNums>
                    {formatPaiseInr(ledger.summary.activeAllocatedTotalPaise)}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    Allocated to Rent
                  </AppText>
                </View>
                <View
                  style={[
                    styles.statCell,
                    { minWidth: layout.isSmallPhone ? '45%' : 110 },
                  ]}>
                  <AppText variant="heading" color="info" tabularNums>
                    {formatPaiseInr(ledger.summary.unallocatedAdvanceTotalPaise)}
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    Advances
                  </AppText>
                </View>
              </View>

              {ledger.summary.reversedCount > 0 ? (
                <AppText variant="caption" color="textMuted">
                  {ledger.summary.reversedCount} reversed payment
                  {ledger.summary.reversedCount === 1 ? '' : 's'} (
                  {formatPaiseInr(ledger.summary.reversedTotalPaise)}) excluded
                  from posted collections.
                </AppText>
              ) : null}

              {ledger.summary.isTruncated ? (
                <AppText variant="caption" color="textMuted">
                  Summary capped at the first 10,000 property payment records.
                </AppText>
              ) : null}
            </SurfaceCard>

            <View style={styles.sectionBlock}>
              <SectionHeader
                title="Payment History"
                subtitle={`${ledger.items.length} payment${ledger.items.length === 1 ? '' : 's'} shown`}
              />

              <View style={styles.filterRow}>
                {(['all', 'posted', 'reversed'] as readonly LedgerStatusFilter[]).map(
                  (option) => (
                    <AppButton
                      key={option}
                      label={option[0].toUpperCase() + option.slice(1)}
                      size="sm"
                      variant={
                        ledger.statusFilter === option ? 'primary' : 'outline'
                      }
                      onPress={() => {
                        void loadPropertyLedger({ statusFilter: option });
                      }}
                    />
                  )
                )}
              </View>

              {ledger.loadError ? (
                <SurfaceCard
                  style={{
                    ...styles.ledgerErrorBanner,
                    backgroundColor: colors.errorSurface,
                    borderColor: colors.errorBorder,
                  }}>
                  <View style={styles.ledgerErrorRow}>
                    <AppIcon name="error" size="sm" color={colors.error} />
                    <AppText variant="caption" color="error" style={styles.flex}>
                      {ledger.loadError}
                    </AppText>
                  </View>
                  <View style={styles.ledgerErrorActions}>
                    <AppButton
                      label={
                        ledger.loadErrorSource === 'load_more' && ledger.hasMore
                          ? 'Retry Load More'
                          : 'Retry Refresh'
                      }
                      size="sm"
                      variant="outline"
                      loading={
                        ledger.loadErrorSource === 'load_more'
                          ? ledger.isLoadingMore
                          : ledger.isRefreshing
                      }
                      disabled={ledger.isLoadingMore || ledger.isRefreshing}
                      onPress={() => {
                        if (
                          ledger.loadErrorSource === 'load_more' &&
                          ledger.hasMore
                        ) {
                          void loadMorePropertyLedger();
                        } else {
                          void refreshPropertyLedger();
                        }
                      }}
                    />
                  </View>
                </SurfaceCard>
              ) : null}

              {ledger.items.length === 0 ? (
                <EmptyState
                  icon="payments"
                  title="No Payments Recorded"
                  description={
                    ledger.statusFilter === 'all'
                      ? permissions.canManagePayments
                        ? 'Record your first rent payment, partial payment, or advance credit for a resident stay.'
                        : 'No rent payments have been recorded in this property yet.'
                      : `No ${ledger.statusFilter} rent payments found in this property.`
                  }
                  actionLabel={
                    ledger.statusFilter === 'all' &&
                    permissions.canManagePayments
                      ? 'Record First Payment'
                      : undefined
                  }
                  onActionPress={
                    ledger.statusFilter === 'all' &&
                    permissions.canManagePayments
                      ? () => router.push(buildRecordPaymentRoute())
                      : undefined
                  }
                />
              ) : (
                <View style={styles.cardStack}>
                  {ledger.items.map((item) => (
                    <PaymentSummaryCard
                      key={item.payment.id}
                      item={item}
                      showTenantName
                      showStayStatus
                      onPress={() =>
                        router.push(buildPaymentDetailRoute(item.payment.id))
                      }
                    />
                  ))}

                  {ledger.hasMore ? (
                    <AppButton
                      label={
                        ledger.isLoadingMore
                          ? 'Loading More...'
                          : 'Load More Payments'
                      }
                      variant="outline"
                      loading={ledger.isLoadingMore}
                      disabled={ledger.isLoadingMore}
                      onPress={() => {
                        void loadMorePropertyLedger();
                      }}
                    />
                  ) : null}
                </View>
              )}
            </View>
          </>
        )
      ) : activeSection === 'agreements' ? (
        isAgreementsLoading ? (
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
                <AppText variant="title" color="primary" tabularNums>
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
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 72 },
                ]}>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {hub.activeAgreementCount}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Active
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 72 },
                ]}>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {hub.draftAgreementCount}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Drafts
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 72 },
                ]}>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {hub.endedAgreementCount}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Ended
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 72 },
                ]}>
                <AppText variant="heading" color="textPrimary" tabularNums>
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
                        <AppText variant="caption" color="textSecondary" style={styles.flex}>
                          {latestTerm
                            ? `Rate: ${formatPaiseInr(latestTerm.rentAmountPaise)} / ${agreement.billingCycle === 'monthly' ? 'mo' : 'day'}`
                            : 'No rent term'}
                          {' · '}
                          {formatIsoDateToIndian(agreement.startDate)}
                          {agreement.endDate
                            ? ` → ${formatIsoDateToIndian(agreement.endDate)}`
                            : ' → Open'}
                        </AppText>
                        <AppText variant="bodyMedium" color="primary" tabularNums>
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
        )
      ) : !permissions.canViewDeposits ? (
        <EmptyState
          icon="lock"
          title="Deposit Access Unavailable"
          description="Your current membership cannot view security deposits in this property."
        />
      ) : isDepositsLoading ? (
        <LoadingState
          title="Loading security deposits..."
          description="Fetching stay-scoped deposit records and held balances."
        />
      ) : depositOverview.loadStatus === 'error' &&
        depositOverview.items.length === 0 ? (
        <ErrorState
          title="Could Not Load Security Deposits"
          message={
            depositOverview.loadError ??
            'Unable to fetch security deposits for this property right now.'
          }
          onRetry={() => {
            void refreshPropertyDeposits();
          }}
        />
      ) : (
        <>
          <View style={styles.depositTopActions}>
            {permissions.canManageDeposits ? (
              <AppButton
                label="Create Security Deposit"
                leadingIcon="add"
                variant="primary"
                onPress={() => router.push(buildCreateDepositRoute())}
                style={styles.sectionToggleBtn}
              />
            ) : null}
            <AppButton
              label="Full Deposits View"
              variant="outline"
              onPress={() => router.push(APP_ROUTES.DEPOSITS)}
              style={styles.sectionToggleBtn}
            />
          </View>

          <SectionHeader
            title="Security Deposits Overview"
            subtitle="Held deposit balances, deductions, refunds, and settlements"
          />

          <SurfaceCard style={styles.overviewCard}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="label" color="textSecondary">
                  Total Held Deposit Balance
                </AppText>
                <AppText variant="title" color="primary" tabularNums>
                  {formatPaiseInr(depositOverview.summary.totalHeldBalancePaise)}
                </AppText>
              </View>
              <StatusBadge
                label={`${depositOverview.summary.openCount} Open`}
                tone={
                  depositOverview.summary.openCount > 0 ? 'success' : 'neutral'
                }
              />
            </View>

            <View
              style={[styles.divider, { borderTopColor: colors.divider }]}
            />

            <View style={styles.statsGrid}>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 110 },
                ]}>
                <AppText variant="heading" color="success" tabularNums>
                  {formatPaiseInr(depositOverview.summary.totalReceiptsPaise)}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Received
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  { minWidth: layout.isSmallPhone ? '45%' : 110 },
                ]}>
                <AppText variant="heading" color="textPrimary" tabularNums>
                  {formatPaiseInr(
                    depositOverview.summary.totalDeductionsPaise +
                      depositOverview.summary.totalRefundsPaise
                  )}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Deducted & Refunded
                </AppText>
              </View>
            </View>
          </SurfaceCard>

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Property Deposits"
              subtitle={`${depositOverview.items.length} record${depositOverview.items.length === 1 ? '' : 's'} shown`}
            />

            <View style={styles.filterRow}>
              {(['all', 'open', 'settled'] as readonly DepositStatusFilter[]).map(
                (option) => (
                  <AppButton
                    key={`dep:${option}`}
                    label={option[0].toUpperCase() + option.slice(1)}
                    size="sm"
                    variant={
                      depositOverview.statusFilter === option
                        ? 'primary'
                        : 'outline'
                    }
                    onPress={() => {
                      void loadPropertyDeposits({ statusFilter: option });
                    }}
                  />
                )
              )}
            </View>

            {depositOverview.items.length === 0 ? (
              <EmptyState
                icon="shield"
                title="No Security Deposits Found"
                description={
                  depositOverview.statusFilter === 'all'
                    ? permissions.canManageDeposits
                      ? 'Create a security deposit for an active resident stay to track receipts, deductions, and refunds.'
                      : 'No security deposit records exist in this property yet.'
                    : `No ${depositOverview.statusFilter} security deposits exist in this property.`
                }
                actionLabel={
                  depositOverview.statusFilter === 'all' &&
                  permissions.canManageDeposits
                    ? 'Create Security Deposit'
                    : undefined
                }
                onActionPress={
                  depositOverview.statusFilter === 'all' &&
                  permissions.canManageDeposits
                    ? () => router.push(buildCreateDepositRoute())
                    : undefined
                }
              />
            ) : (
              <View style={styles.cardStack}>
                {depositOverview.items.map((item) => (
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

                {depositOverview.hasMore ? (
                  <AppButton
                    label={
                      depositOverview.isLoadingMore
                        ? 'Loading More...'
                        : 'Load More Deposits'
                    }
                    variant="outline"
                    loading={depositOverview.isLoadingMore}
                    disabled={depositOverview.isLoadingMore}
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
  sectionToggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  sectionToggleBtn: {
    flexGrow: 1,
  },
  depositTopActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  flex: {
    flex: 1,
    minWidth: 140,
  },
  overviewCard: {
    gap: Spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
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
  itemCard: {
    gap: Spacing.xs,
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  ledgerErrorBanner: {
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  ledgerErrorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  ledgerErrorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    justifyContent: 'flex-end',
  },
  recoveryBanner: {
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  recoveryBannerBody: {
    gap: Spacing.xxs,
  },
});
