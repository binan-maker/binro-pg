import { useEffect, useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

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
import { formatPaiseInr } from '@/features/financial';
import {
  AdvanceAllocationCard,
  buildBedLocationLabelMap,
  formatBillingPeriodRangeLabel,
  formatStayDescriptor,
  getAllocationStatusBadge,
  getPaymentStatusBadge,
  getStayBadgeConfigForPayment,
  isValidUuid,
  usePayments,
} from '@/features/payments';
import { useStructure } from '@/features/structure';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildPaymentDetailRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';
import { formatIndianDate, formatIsoDateToIndian } from '@/utils/format';

export default function PaymentDetailScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ paymentId?: string | string[] }>();
  const rawPaymentId = Array.isArray(params.paymentId)
    ? params.paymentId[0] ?? ''
    : params.paymentId ?? '';
  const paymentId = rawPaymentId.trim();
  const isPaymentIdValid = isValidUuid(paymentId);

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const { buildings, floors, rooms, beds } = useStructure();
  const {
    mutation,
    detail,
    loadPaymentDetail,
    refreshPaymentDetail,
    clearPaymentDetail,
    allocatePaymentToPeriod,
    clearActionError,
  } = usePayments();

  const [notice, setNotice] = useState<string | null>(null);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);

  useEffect(() => {
    if (!hasAccess || !activePropertyId || !isPaymentIdValid) {
      return;
    }
    void loadPaymentDetail(paymentId);
    return () => {
      setNotice(null);
      clearActionError();
      clearPaymentDetail();
    };
  }, [
    hasAccess,
    activePropertyId,
    isPaymentIdValid,
    paymentId,
    loadPaymentDetail,
    clearActionError,
    clearPaymentDetail,
  ]);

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

  if (!isPaymentIdValid) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Payment Details"
            subtitle="Invalid link"
            showBack
            onBackPress={handleBack}
          />
        }>
        <ErrorState
          title="Invalid Payment Link"
          message="The payment identifier in this link is invalid."
          retryLabel="Back to Payments"
          onRetry={() => router.replace(APP_ROUTES.PAYMENTS)}
        />
      </ScreenContainer>
    );
  }

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Payment Details"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming active property permissions."
        />
      </ScreenContainer>
    );
  }

  const isInitialLoading =
    detail.loadStatus === 'idle' ||
    detail.loadStatus === 'loading' ||
    detail.paymentId !== paymentId;
  const bundle = detail.bundle;

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={detail.isRefreshing}
          onRefresh={() => {
            setNotice(null);
            void refreshPaymentDetail();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Payment Details"
          subtitle={`${activeProperty.name} · Rent ledger`}
          showBack
          onBackPress={handleBack}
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
      {!permissions.canManagePayments ? (
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <AppText variant="caption" color="textSecondary" style={styles.flex}>
              Read-only inspection: wardens can inspect rent payments,
              allocations, and advance balances. Financial mutations and audit
              logs are restricted to the active property owner.
            </AppText>
            <StatusBadge label="Read-Only" tone="info" />
          </View>
        </SurfaceCard>
      ) : null}

      {notice ? (
        <SurfaceCard
          style={{
            ...styles.bannerCard,
            backgroundColor: colors.successSurface,
            borderColor: colors.successBorder,
          }}>
          <AppIcon name="check" size="sm" color={colors.success} />
          <AppText variant="caption" color="success" style={styles.flex}>
            {notice}
          </AppText>
        </SurfaceCard>
      ) : null}

      {isInitialLoading ? (
        <LoadingState
          title="Loading payment details..."
          description="Fetching payment metadata, allocations, and stay balances."
        />
      ) : detail.loadStatus === 'error' || !bundle ? (
        <ErrorState
          title="Could Not Load Payment"
          message={
            detail.loadError ??
            'Unable to fetch this rent payment record right now.'
          }
          onRetry={() => void refreshPaymentDetail()}
        />
      ) : (
        <>
          <SurfaceCard style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="label" color="textSecondary">
                  Payment Amount
                </AppText>
                <AppText
                  variant="title"
                  color={
                    bundle.payment.status === 'posted'
                      ? 'primary'
                      : 'textSecondary'
                  }>
                  {formatPaiseInr(bundle.payment.amountPaise)}
                </AppText>
              </View>
              <StatusBadge
                label={getPaymentStatusBadge(bundle.payment.status).label}
                tone={getPaymentStatusBadge(bundle.payment.status).tone}
              />
            </View>

            <View
              style={[styles.divider, { borderTopColor: colors.divider }]}
            />

            <View style={styles.detailGrid}>
              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Resident
                </AppText>
                <View style={styles.rowBetween}>
                  <AppText variant="bodyMedium" color="textPrimary">
                    {bundle.tenantName}
                  </AppText>
                  <AppButton
                    label="Open Profile"
                    size="sm"
                    variant="outline"
                    onPress={() =>
                      router.push(
                        buildTenantDetailRoute(bundle.payment.tenantId)
                      )
                    }
                  />
                </View>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Stay Context
                </AppText>
                {bundle.stay ? (
                  <View style={styles.stayContextWrap}>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {formatStayDescriptor(bundle.stay, bedLocationMap)}
                    </AppText>
                    <StatusBadge
                      label={
                        getStayBadgeConfigForPayment(bundle.stay.status).label
                      }
                      tone={
                        getStayBadgeConfigForPayment(bundle.stay.status).tone
                      }
                    />
                  </View>
                ) : (
                  <AppText variant="body" color="textSecondary">
                    Stay record linked
                  </AppText>
                )}
              </View>

              <View style={styles.splitRow}>
                <View style={styles.flex}>
                  <AppText variant="label" color="textSecondary">
                    Payment Date (IST)
                  </AppText>
                  <AppText variant="bodyMedium" color="textPrimary">
                    {formatIsoDateToIndian(bundle.payment.paymentDate)}
                  </AppText>
                </View>

                <View style={styles.flex}>
                  <AppText variant="label" color="textSecondary">
                    Payment Method
                  </AppText>
                  <View style={styles.methodInline}>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {bundle.method?.label ?? bundle.payment.paymentMethodCode}
                    </AppText>
                    {bundle.method && !bundle.method.isActive ? (
                      <StatusBadge label="Inactive" tone="neutral" />
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Reference / Transaction ID
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {bundle.payment.reference ?? 'None provided'}
                </AppText>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Notes
                </AppText>
                <AppText variant="body" color="textPrimary">
                  {bundle.payment.notes ?? 'No notes added.'}
                </AppText>
              </View>

              <AppText variant="caption" color="textMuted">
                Recorded on {formatIndianDate(bundle.payment.createdAt)}
              </AppText>
            </View>

            {bundle.payment.status === 'reversed' ? (
              <View
                style={[
                  styles.bannerBox,
                  {
                    backgroundColor: colors.warningSurface,
                    borderColor: colors.warningBorder,
                  },
                ]}>
                <AppIcon name="warning" size="sm" color={colors.warning} />
                <View style={styles.flex}>
                  <AppText variant="label" color="warning">
                    Payment Reversed
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    Reason:{' '}
                    {bundle.payment.reversalReason ?? 'No reason recorded.'}
                  </AppText>
                  {bundle.supersedingPayment ? (
                    <AppButton
                      label="View Replacement Payment"
                      size="sm"
                      variant="outline"
                      onPress={() =>
                        router.push(
                          buildPaymentDetailRoute(
                            bundle.supersedingPayment!.id
                          )
                        )
                      }
                      style={styles.inlineLinkBtn}
                    />
                  ) : null}
                </View>
              </View>
            ) : null}

            {bundle.supersededPayment ? (
              <View
                style={[
                  styles.bannerBox,
                  {
                    backgroundColor: colors.infoSurface,
                    borderColor: colors.infoBorder,
                  },
                ]}>
                <AppIcon name="info" size="sm" color={colors.info} />
                <View style={styles.flex}>
                  <AppText variant="caption" color="textSecondary">
                    This payment replaced a reversed payment from{' '}
                    {formatIsoDateToIndian(bundle.supersededPayment.paymentDate)}
                    .
                  </AppText>
                </View>
              </View>
            ) : null}
          </SurfaceCard>

          <SectionHeader
            title="Allocation & Advance Balance"
            subtitle="How this payment is applied to stay billing periods"
          />

          <SurfaceCard style={styles.card}>
            <View style={styles.statsGrid}>
              <View style={styles.statCell}>
                <AppText variant="caption" color="textSecondary">
                  Total Paid
                </AppText>
                <AppText variant="subheading" color="textPrimary">
                  {formatPaiseInr(bundle.allocationSummary.amountPaise)}
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="caption" color="textSecondary">
                  Allocated
                </AppText>
                <AppText variant="subheading" color="success">
                  {formatPaiseInr(bundle.allocationSummary.activeAllocatedPaise)}
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="caption" color="textSecondary">
                  Unallocated Advance
                </AppText>
                <AppText
                  variant="subheading"
                  color={
                    bundle.allocationSummary.unallocatedPaise > 0
                      ? 'info'
                      : 'textPrimary'
                  }>
                  {formatPaiseInr(bundle.allocationSummary.unallocatedPaise)}
                </AppText>
              </View>
            </View>

            {bundle.stay?.status === 'transferred' &&
            bundle.allocationSummary.unallocatedPaise > 0 ? (
              <AppText variant="caption" color="textMuted">
                This unallocated advance remains attached strictly to this
                transferred stay and does not carry over automatically to newer
                stays.
              </AppText>
            ) : null}
          </SurfaceCard>

          {permissions.canManagePayments &&
          bundle.payment.status === 'posted' &&
          bundle.allocationSummary.unallocatedPaise > 0 ? (
            <AdvanceAllocationCard
              propertyId={activeProperty.id}
              bundle={bundle}
              isMutating={mutation.isMutating}
              isReconciling={mutation.isReconciling}
              onAllocate={allocatePaymentToPeriod}
              onAllocatedSuccess={(msg) => setNotice(msg)}
            />
          ) : null}

          <SectionHeader
            title={`Period Allocations (${bundle.allocations.length})`}
            subtitle="Billing periods linked to this payment"
          />

          {bundle.allocations.length === 0 ? (
            <EmptyState
              icon="payments"
              title="No Period Allocations Yet"
              description={
                bundle.payment.status === 'posted'
                  ? 'None of this payment has been allocated to a billing period yet. The full amount is held as an unallocated advance on this stay.'
                  : 'This reversed payment has no billing period allocations.'
              }
            />
          ) : (
            <View style={styles.cardStack}>
              {bundle.allocations.map((alloc) => {
                const allocBadge = getAllocationStatusBadge(alloc.status);
                return (
                  <SurfaceCard key={alloc.id} style={styles.allocCard}>
                    <View style={styles.rowBetween}>
                      <View style={styles.flex}>
                        <AppText variant="subheading" color="textPrimary">
                          {alloc.periodStart && alloc.periodEndExclusive
                            ? formatBillingPeriodRangeLabel(
                                alloc.periodStart,
                                alloc.periodEndExclusive
                              )
                            : 'Billing Period'}
                        </AppText>
                        <AppText variant="caption" color="textSecondary">
                          {alloc.dueDate
                            ? `Due ${formatIsoDateToIndian(alloc.dueDate)} · `
                            : ''}
                          Source:{' '}
                          {alloc.allocationSource === 'manual'
                            ? 'Manual Allocation'
                            : 'Reconciliation'}
                        </AppText>
                      </View>
                      <View style={styles.rightCol}>
                        <AppText
                          variant="subheading"
                          color={
                            alloc.status === 'active'
                              ? 'primary'
                              : 'textSecondary'
                          }>
                          {formatPaiseInr(alloc.amountPaise)}
                        </AppText>
                        <StatusBadge
                          label={allocBadge.label}
                          tone={allocBadge.tone}
                        />
                      </View>
                    </View>

                    {alloc.periodCalculatedAmountPaise !== null ? (
                      <AppText variant="caption" color="textMuted">
                        Period calculated rent:{' '}
                        {formatPaiseInr(alloc.periodCalculatedAmountPaise)}
                      </AppText>
                    ) : null}

                    {alloc.status === 'reversed' && alloc.reversalReason ? (
                      <AppText variant="caption" color="warning">
                        Reversal reason: {alloc.reversalReason}
                      </AppText>
                    ) : null}
                  </SurfaceCard>
                );
              })}
            </View>
          )}

          {bundle.stayFinancialSummary ? (
            <>
              <SectionHeader
                title="Stay Financial Totals"
                subtitle="Aggregate rent due, allocated collections, and advance on this stay"
              />
              <SurfaceCard style={styles.card}>
                <View style={styles.statsGrid}>
                  <View style={styles.statCell}>
                    <AppText variant="caption" color="textSecondary">
                      Stay Calculated Rent
                    </AppText>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {formatPaiseInr(
                        bundle.stayFinancialSummary.calculatedRentTotalPaise
                      )}
                    </AppText>
                  </View>
                  <View style={styles.statCell}>
                    <AppText variant="caption" color="textSecondary">
                      Stay Outstanding
                    </AppText>
                    <AppText variant="bodyMedium" color="warning">
                      {formatPaiseInr(
                        bundle.stayFinancialSummary
                          .calculatedRentOutstandingPaise
                      )}
                    </AppText>
                  </View>
                  <View style={styles.statCell}>
                    <AppText variant="caption" color="textSecondary">
                      Stay Total Advance
                    </AppText>
                    <AppText variant="bodyMedium" color="info">
                      {formatPaiseInr(
                        bundle.stayFinancialSummary.unallocatedAdvancePaise
                      )}
                    </AppText>
                  </View>
                </View>
              </SurfaceCard>
            </>
          ) : null}

          {permissions.canViewAuditReports &&
          bundle.auditState.status === 'loaded' &&
          bundle.auditState.entries.length > 0 ? (
            <>
              <SectionHeader
                title={`Financial Audit Trail (${bundle.auditState.entries.length})`}
                subtitle="Owner-only ledger audit events for this payment"
              />
              <View style={styles.cardStack}>
                {bundle.auditState.entries.map((entry) => (
                  <SurfaceCard key={entry.id} subtle style={styles.auditCard}>
                    <View style={styles.rowBetween}>
                      <AppText variant="label" color="textPrimary">
                        {entry.action.replaceAll('_', ' ').toUpperCase()}
                      </AppText>
                      {entry.amountPaise !== null ? (
                        <AppText variant="bodyMedium" color="primary">
                          {formatPaiseInr(entry.amountPaise)}
                        </AppText>
                      ) : null}
                    </View>
                    <AppText variant="caption" color="textSecondary">
                      {formatIndianDate(entry.createdAt)}
                      {entry.reason ? ` · ${entry.reason}` : ''}
                    </AppText>
                  </SurfaceCard>
                ))}
              </View>
            </>
          ) : null}
        </>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.md,
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  bannerBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  splitRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  flex: {
    flex: 1,
  },
  divider: {
    borderTopWidth: LayoutConstants.borderWidth,
  },
  detailGrid: {
    gap: Spacing.md,
  },
  detailRow: {
    gap: Spacing.xxs,
  },
  stayContextWrap: {
    gap: Spacing.xs,
  },
  methodInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  inlineLinkBtn: {
    marginTop: Spacing.xs,
    alignSelf: 'flex-start',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  statCell: {
    flexGrow: 1,
    minWidth: 96,
    gap: Spacing.xxs,
  },
  cardStack: {
    gap: Spacing.md,
  },
  allocCard: {
    gap: Spacing.xs,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: Spacing.xs,
  },
  auditCard: {
    gap: Spacing.xxs,
  },
});
