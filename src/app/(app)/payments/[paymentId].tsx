import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';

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
  type PaymentAllocationDetail,
  ReversalReasonDialog,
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
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildPaymentDetailRoute,
  buildReplacePaymentRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';
import { formatIndianDate, formatIsoDateToIndian } from '@/utils/format';

type ReversalDialogTarget =
  | {
      kind: 'allocation';
      allocation: PaymentAllocationDetail;
      periodLabel: string;
    }
  | {
      kind: 'payment';
      initialReason?: string;
    };

interface PartialReversalUiState {
  propertyId: string;
  paymentId: string;
  reversedInRunCount: number;
  totalActiveBeforeRun: number;
  reasonUsed: string;
  errorMessage: string;
}

function parseReversedCountFromPartialError(
  errorMessage: string,
  fallbackReversed: number,
  fallbackTotal: number
): { reversedCount: number; totalCount: number } {
  const match = /^Reversed\s+(\d+)\s+of\s+(\d+)\s+active\s+allocation/i.exec(
    errorMessage.trim()
  );
  if (!match) {
    return { reversedCount: fallbackReversed, totalCount: fallbackTotal };
  }
  const reversed = Number.parseInt(match[1] ?? '', 10);
  const total = Number.parseInt(match[2] ?? '', 10);
  if (Number.isSafeInteger(reversed) && Number.isSafeInteger(total)) {
    return { reversedCount: reversed, totalCount: total };
  }
  return { reversedCount: fallbackReversed, totalCount: fallbackTotal };
}

export default function PaymentDetailScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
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
    reversePaymentAllocation,
    reverseRentPayment,
    retryPendingReplacementStorage,
    dismissReplacementConflict,
    clearActionError,
  } = usePayments();

  const [notice, setNotice] = useState<string | null>(null);
  const [dialogTarget, setDialogTarget] = useState<ReversalDialogTarget | null>(
    null
  );
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [isSubmittingReversal, setIsSubmittingReversal] = useState(false);
  const [partialReversal, setPartialReversal] =
    useState<PartialReversalUiState | null>(null);
  const submitGuardRef = useRef(false);
  const wasBlurredRef = useRef(false);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);

  useEffect(() => {
    if (!hasAccess || !activePropertyId || !isPaymentIdValid) {
      return;
    }
    wasBlurredRef.current = false;
    void loadPaymentDetail(paymentId);
    return () => {
      submitGuardRef.current = false;
      setNotice(null);
      setDialogTarget(null);
      setDialogError(null);
      setIsSubmittingReversal(false);
      setPartialReversal(null);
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

  useFocusEffect(
    useCallback(() => {
      if (
        wasBlurredRef.current &&
        hasAccess &&
        activePropertyId &&
        isPaymentIdValid &&
        detail.paymentId === paymentId &&
        detail.loadStatus === 'ready'
      ) {
        wasBlurredRef.current = false;
        void refreshPaymentDetail();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [
      hasAccess,
      activePropertyId,
      isPaymentIdValid,
      paymentId,
      detail.paymentId,
      detail.loadStatus,
      refreshPaymentDetail,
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

  const bundle = detail.bundle;
  const activeAllocations = useMemo(
    () =>
      bundle
        ? bundle.allocations.filter((alloc) => alloc.status === 'active')
        : [],
    [bundle]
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
  const activeAllocatedPaise = bundle
    ? bundle.allocationSummary.activeAllocatedPaise
    : 0;
  const remainingActiveCount = activeAllocations.length;
  const reversalBusy =
    isSubmittingReversal || mutation.isMutating || mutation.isReconciling;
  const activePartialReversal =
    permissions.canManagePayments &&
    partialReversal &&
    activePropertyId &&
    partialReversal.propertyId === activePropertyId &&
    partialReversal.paymentId === paymentId
      ? partialReversal
      : null;
  const unresolvedReplacementPending =
    permissions.canManagePayments &&
    mutation.unresolvedAmbiguousReplacement &&
    activePropertyId &&
    mutation.unresolvedAmbiguousReplacement.propertyId === activePropertyId
      ? mutation.unresolvedAmbiguousReplacement
      : null;
  const activeReplacementConflict =
    permissions.canManagePayments &&
    mutation.replacementConflict &&
    activePropertyId &&
    mutation.replacementConflict.propertyId === activePropertyId
      ? mutation.replacementConflict
      : null;
  const replacementPersistenceBlocked =
    permissions.canManagePayments &&
    Boolean(mutation.replacementPersistenceError);

  const openAllocationReversalDialog = (
    allocation: PaymentAllocationDetail,
    periodLabel: string
  ) => {
    if (!permissions.canManagePayments || reversalBusy) {
      return;
    }
    setNotice(null);
    setDialogError(null);
    clearActionError();
    setDialogTarget({
      kind: 'allocation',
      allocation,
      periodLabel,
    });
  };

  const openPaymentReversalDialog = (initialReason?: string) => {
    if (!permissions.canManagePayments || reversalBusy || !bundle) {
      return;
    }
    setNotice(null);
    setDialogError(null);
    clearActionError();
    setDialogTarget({
      kind: 'payment',
      initialReason,
    });
  };

  const closeReversalDialog = () => {
    if (isSubmittingReversal) {
      return;
    }
    setDialogTarget(null);
    setDialogError(null);
  };

  const handleConfirmReversal = async (trimmedReason: string) => {
    if (
      !permissions.canManagePayments ||
      !bundle ||
      !dialogTarget ||
      submitGuardRef.current ||
      reversalBusy
    ) {
      return;
    }

    submitGuardRef.current = true;
    setIsSubmittingReversal(true);
    setDialogError(null);

    try {
      if (dialogTarget.kind === 'allocation') {
        const targetAlloc = dialogTarget.allocation;
        const targetPeriodLabel = dialogTarget.periodLabel;
        const res = await reversePaymentAllocation({
          allocationId: targetAlloc.id,
          reversalReason: trimmedReason,
        });

        if (!res.ok) {
          setDialogError(res.error);
          return;
        }

        setDialogTarget(null);
        setDialogError(null);
        setNotice(
          res.reconciled
            ? `Allocation reversal confirmed after connection recovery (${formatPaiseInr(targetAlloc.amountPaise)} returned from ${targetPeriodLabel}).`
            : `Reversed ${formatPaiseInr(targetAlloc.amountPaise)} allocation from ${targetPeriodLabel}.`
        );
        return;
      }

      const activeBeforeRun = activeAllocations.length;
      const res = await reverseRentPayment({
        paymentId: bundle.payment.id,
        reversalReason: trimmedReason,
        reverseActiveAllocationsFirst: activeBeforeRun > 0,
      });

      if (!res.ok) {
        if (res.outcome === 'partial') {
          const parsed = parseReversedCountFromPartialError(
            res.error,
            0,
            activeBeforeRun
          );
          setDialogTarget(null);
          setDialogError(null);
          setNotice(null);
          setPartialReversal({
            propertyId: activeProperty.id,
            paymentId: bundle.payment.id,
            reversedInRunCount: parsed.reversedCount,
            totalActiveBeforeRun: parsed.totalCount,
            reasonUsed: trimmedReason,
            errorMessage: res.error,
          });
          return;
        }

        setDialogError(res.error);
        return;
      }

      setPartialReversal(null);
      setDialogTarget(null);
      setDialogError(null);
      setNotice(
        res.reconciled
          ? `Payment reversal confirmed after connection recovery for ${formatPaiseInr(bundle.payment.amountPaise)}.`
          : res.data.reversedAllocationCount > 0
            ? `Reversed ${res.data.reversedAllocationCount} active allocation${res.data.reversedAllocationCount === 1 ? '' : 's'} and reversed the ${formatPaiseInr(bundle.payment.amountPaise)} rent payment.`
            : `Reversed the ${formatPaiseInr(bundle.payment.amountPaise)} rent payment.`
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmittingReversal(false);
    }
  };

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

      {replacementPersistenceBlocked ? (
        <SurfaceCard
          style={{
            ...styles.recoveryCard,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <View style={styles.recoveryHeader}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <View style={styles.flex}>
              <AppText variant="label" color="error">
                Replacement Recovery Storage Check Needed
              </AppText>
              <AppText variant="caption" color="error">
                {mutation.replacementPersistenceError}
              </AppText>
            </View>
          </View>
          <View style={styles.recoveryActions}>
            <AppButton
              label="Retry Storage Check"
              variant="outline"
              size="sm"
              loading={mutation.isHydratingPendingReplacement}
              disabled={reversalBusy || mutation.isHydratingPendingReplacement}
              onPress={() => void retryPendingReplacementStorage()}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {activeReplacementConflict ? (
        <SurfaceCard
          style={{
            ...styles.recoveryCard,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <View style={styles.recoveryHeader}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <View style={styles.flex}>
              <AppText variant="label" color="error">
                Replacement Already Recorded
              </AppText>
              <AppText variant="caption" color="textPrimary">
                {activeReplacementConflict.message}
              </AppText>
            </View>
          </View>
          <View style={styles.recoveryActions}>
            <AppButton
              label="Inspect Existing Replacement"
              variant="primary"
              size="sm"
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
              variant="outline"
              size="sm"
              onPress={dismissReplacementConflict}
            />
          </View>
        </SurfaceCard>
      ) : unresolvedReplacementPending ? (
        <SurfaceCard
          style={{
            ...styles.recoveryCard,
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          }}>
          <View style={styles.recoveryHeader}>
            <AppIcon name="warning" size="sm" color={colors.warning} />
            <View style={styles.flex}>
              <AppText variant="label" color="warning">
                Unconfirmed Replacement Pending Verification
              </AppText>
              <AppText variant="caption" color="textPrimary">
                A replacement payment of{' '}
                {formatPaiseInr(unresolvedReplacementPending.amountPaise)} dated{' '}
                {formatIsoDateToIndian(
                  unresolvedReplacementPending.paymentDate
                )}{' '}
                (IST) is awaiting verification against the ledger.
              </AppText>
            </View>
          </View>
          <View style={styles.recoveryActions}>
            <AppButton
              label="Verify Replacement Status"
              variant="primary"
              size="sm"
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

      {activePartialReversal && bundle ? (
        <SurfaceCard
          style={{
            ...styles.recoveryCard,
            backgroundColor:
              bundle.payment.status === 'posted'
                ? colors.warningSurface
                : colors.successSurface,
            borderColor:
              bundle.payment.status === 'posted'
                ? colors.warningBorder
                : colors.successBorder,
          }}>
          <View style={styles.recoveryHeader}>
            <AppIcon
              name={bundle.payment.status === 'posted' ? 'warning' : 'check'}
              size="sm"
              color={
                bundle.payment.status === 'posted'
                  ? colors.warning
                  : colors.success
              }
            />
            <View style={styles.flex}>
              <AppText
                variant="label"
                color={
                  bundle.payment.status === 'posted' ? 'warning' : 'success'
                }>
                {bundle.payment.status === 'posted'
                  ? 'Partial Reversal Recovery Needed'
                  : 'Payment Reversal Reconciled'}
              </AppText>
              <AppText variant="caption" color="textPrimary">
                {bundle.payment.status === 'posted'
                  ? `Reversed ${activePartialReversal.reversedInRunCount} of ${activePartialReversal.totalActiveBeforeRun} allocation${activePartialReversal.totalActiveBeforeRun === 1 ? '' : 's'} in the previous step · ${remainingActiveCount} active allocation${remainingActiveCount === 1 ? '' : 's'} (${formatPaiseInr(activeAllocatedPaise)}) remaining · Payment is still posted.`
                  : 'This rent payment is now marked reversed on the ledger.'}
              </AppText>
            </View>
          </View>

          {bundle.payment.status === 'posted' ? (
            <>
              <AppText variant="caption" color="textSecondary">
                {activePartialReversal.errorMessage}
              </AppText>
              <AppText variant="caption" color="textMuted">
                Already-reversed allocations will not be reversed again.
                Continuing reversal processes only the remaining active
                allocation(s) before reversing the payment.
              </AppText>
              <View style={styles.recoveryActions}>
                <AppButton
                  label="Complete Remaining Reversal"
                  variant="danger"
                  size="sm"
                  disabled={reversalBusy}
                  onPress={() =>
                    openPaymentReversalDialog(activePartialReversal.reasonUsed)
                  }
                  style={styles.flex}
                />
                <AppButton
                  label="Dismiss"
                  variant="outline"
                  size="sm"
                  disabled={isSubmittingReversal}
                  onPress={() => setPartialReversal(null)}
                />
              </View>
            </>
          ) : (
            <View style={styles.recoveryActions}>
              <AppButton
                label="Dismiss"
                variant="outline"
                size="sm"
                onPress={() => setPartialReversal(null)}
              />
            </View>
          )}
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
                  }
                  tabularNums>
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

              <View
                style={[
                  styles.splitRow,
                  layout.isSmallPhone && styles.splitRowStacked,
                ]}>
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

            {permissions.canManagePayments &&
            bundle.payment.status === 'posted' ? (
              <>
                <View
                  style={[styles.divider, { borderTopColor: colors.divider }]}
                />
                <View
                  style={[
                    styles.ownerActionFooter,
                    layout.isSmallPhone && styles.ownerActionFooterStacked,
                  ]}>
                  <AppText
                    variant="caption"
                    color="textSecondary"
                    style={styles.flex}>
                    {remainingActiveCount > 0
                      ? `${remainingActiveCount} active allocation${remainingActiveCount === 1 ? '' : 's'} (${formatPaiseInr(activeAllocatedPaise)}) will be reversed before reversing this payment.`
                      : 'No active period allocations remain on this payment.'}
                  </AppText>
                  <AppButton
                    label="Reverse Payment"
                    variant="danger"
                    size="sm"
                    disabled={reversalBusy}
                    onPress={() => openPaymentReversalDialog()}
                  />
                </View>
              </>
            ) : null}

            {permissions.canManagePayments &&
            bundle.payment.status === 'reversed' &&
            !bundle.supersedingPayment ? (
              <>
                <View
                  style={[styles.divider, { borderTopColor: colors.divider }]}
                />
                <View
                  style={[
                    styles.ownerActionFooter,
                    layout.isSmallPhone && styles.ownerActionFooterStacked,
                  ]}>
                  <AppText
                    variant="caption"
                    color="textSecondary"
                    style={styles.flex}>
                    {remainingActiveCount > 0
                      ? `${remainingActiveCount} active allocation${remainingActiveCount === 1 ? '' : 's'} remain on this payment. Reverse active allocations before recording a replacement payment.`
                      : 'This reversed payment has not been replaced yet. Record a linked replacement payment to supersede it.'}
                  </AppText>
                  {remainingActiveCount === 0 ? (
                    <AppButton
                      label="Record Replacement Payment"
                      variant="primary"
                      size="sm"
                      disabled={reversalBusy}
                      onPress={() =>
                        router.push(buildReplacePaymentRoute(bundle.payment.id))
                      }
                    />
                  ) : null}
                </View>
              </>
            ) : null}
          </SurfaceCard>

          {bundle.lineageChain.length > 1 ||
          bundle.lineageStatus === 'partial' ? (
            <>
              <SectionHeader
                title={`Replacement Lineage (${bundle.lineageChain.length})`}
                subtitle="Chronological audit chain from original payment to latest replacement"
              />
              <SurfaceCard style={styles.card}>
                {bundle.lineageStatus === 'partial' && bundle.lineageError ? (
                  <View
                    style={[
                      styles.bannerBox,
                      {
                        backgroundColor: colors.warningSurface,
                        borderColor: colors.warningBorder,
                      },
                    ]}>
                    <AppIcon
                      name="warning"
                      size="sm"
                      color={colors.warning}
                    />
                    <AppText
                      variant="caption"
                      color="textSecondary"
                      style={styles.flex}>
                      {bundle.lineageError}
                    </AppText>
                  </View>
                ) : null}

                <View style={styles.lineageList}>
                  {bundle.lineageChain.map((node, index) => {
                    const nodeBadge = getPaymentStatusBadge(node.payment.status);
                    const relationLabel = node.isCurrent
                      ? 'Current'
                      : node.stepIndex === 0
                        ? 'Original'
                        : node.relationshipToCurrent === 'ancestor'
                          ? 'Earlier Replacement'
                          : index === bundle.lineageChain.length - 1
                            ? 'Latest Replacement'
                            : 'Newer Replacement';

                    return (
                      <View
                        key={node.payment.id}
                        style={[
                          styles.lineageItem,
                          {
                            backgroundColor: node.isCurrent
                              ? colors.primarySurface
                              : colors.surfaceSubtle,
                            borderColor: node.isCurrent
                              ? colors.primary
                              : colors.border,
                          },
                        ]}>
                        <View style={styles.rowBetween}>
                          <View style={styles.lineageBadges}>
                            <StatusBadge
                              label={relationLabel}
                              tone={node.isCurrent ? 'info' : 'neutral'}
                            />
                            <StatusBadge
                              label={nodeBadge.label}
                              tone={nodeBadge.tone}
                            />
                          </View>
                          <AppText
                            variant="subheading"
                            color={
                              node.payment.status === 'posted'
                                ? 'primary'
                                : 'textSecondary'
                            }
                            tabularNums>
                            {formatPaiseInr(node.payment.amountPaise)}
                          </AppText>
                        </View>

                        <View style={styles.rowBetween}>
                          <View style={styles.flex}>
                            <AppText variant="caption" color="textSecondary">
                              {formatIsoDateToIndian(node.payment.paymentDate)}{' '}
                              (IST)
                              {node.payment.reference
                                ? ` · Ref: ${node.payment.reference}`
                                : ''}
                            </AppText>
                            {node.payment.status === 'reversed' &&
                            node.payment.reversalReason ? (
                              <AppText variant="caption" color="warning">
                                Reason: {node.payment.reversalReason}
                              </AppText>
                            ) : null}
                          </View>

                          {!node.isCurrent ? (
                            <AppButton
                              label="Inspect"
                              size="sm"
                              variant="outline"
                              onPress={() =>
                                router.push(
                                  buildPaymentDetailRoute(node.payment.id)
                                )
                              }
                            />
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </SurfaceCard>
            </>
          ) : null}

          <SectionHeader
            title="Allocation & Advance Balance"
            subtitle="How this payment is applied to stay billing periods"
          />

          <SurfaceCard style={styles.card}>
            <View style={styles.statsGrid}>
              <View
                style={[
                  styles.statCell,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Total Paid
                </AppText>
                <AppText variant="subheading" color="textPrimary" tabularNums>
                  {formatPaiseInr(bundle.allocationSummary.amountPaise)}
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Allocated
                </AppText>
                <AppText variant="subheading" color="success" tabularNums>
                  {formatPaiseInr(bundle.allocationSummary.activeAllocatedPaise)}
                </AppText>
              </View>
              <View
                style={[
                  styles.statCell,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Unallocated Advance
                </AppText>
                <AppText
                  variant="subheading"
                  color={
                    bundle.allocationSummary.unallocatedPaise > 0
                      ? 'info'
                      : 'textPrimary'
                  }
                  tabularNums>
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
                const periodLabel =
                  alloc.periodStart && alloc.periodEndExclusive
                    ? formatBillingPeriodRangeLabel(
                        alloc.periodStart,
                        alloc.periodEndExclusive
                      )
                    : 'Billing Period';
                return (
                  <SurfaceCard key={alloc.id} style={styles.allocCard}>
                    <View style={styles.rowBetween}>
                      <View style={styles.flex}>
                        <AppText variant="subheading" color="textPrimary">
                          {periodLabel}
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
                          }
                          tabularNums>
                          {formatPaiseInr(alloc.amountPaise)}
                        </AppText>
                        <StatusBadge
                          label={allocBadge.label}
                          tone={allocBadge.tone}
                        />
                      </View>
                    </View>

                    {alloc.periodCalculatedAmountPaise !== null ? (
                      <AppText variant="caption" color="textMuted" tabularNums>
                        Period calculated rent:{' '}
                        {formatPaiseInr(alloc.periodCalculatedAmountPaise)}
                      </AppText>
                    ) : null}

                    {alloc.status === 'reversed' && alloc.reversalReason ? (
                      <AppText variant="caption" color="warning">
                        Reversal reason: {alloc.reversalReason}
                      </AppText>
                    ) : null}

                    {permissions.canManagePayments &&
                    alloc.status === 'active' &&
                    bundle.payment.status === 'posted' ? (
                      <View style={styles.allocActionRow}>
                        <AppButton
                          label="Reverse Allocation"
                          variant="outline"
                          size="sm"
                          disabled={reversalBusy}
                          onPress={() =>
                            openAllocationReversalDialog(alloc, periodLabel)
                          }
                        />
                      </View>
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
                  <View
                    style={[
                      styles.statCell,
                      layout.isSmallPhone && styles.smallPhoneHalfCell,
                    ]}>
                    <AppText variant="caption" color="textSecondary">
                      Stay Calculated Rent
                    </AppText>
                    <AppText
                      variant="bodyMedium"
                      color="textPrimary"
                      tabularNums>
                      {formatPaiseInr(
                        bundle.stayFinancialSummary.calculatedRentTotalPaise
                      )}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.statCell,
                      layout.isSmallPhone && styles.smallPhoneHalfCell,
                    ]}>
                    <AppText variant="caption" color="textSecondary">
                      Stay Outstanding
                    </AppText>
                    <AppText variant="bodyMedium" color="warning" tabularNums>
                      {formatPaiseInr(
                        bundle.stayFinancialSummary
                          .calculatedRentOutstandingPaise
                      )}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.statCell,
                      layout.isSmallPhone && styles.smallPhoneHalfCell,
                    ]}>
                    <AppText variant="caption" color="textSecondary">
                      Stay Total Advance
                    </AppText>
                    <AppText variant="bodyMedium" color="info" tabularNums>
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
                        {entry.title}
                      </AppText>
                      {entry.amountPaise !== null ? (
                        <AppText variant="bodyMedium" color="primary" tabularNums>
                          {formatPaiseInr(entry.amountPaise)}
                        </AppText>
                      ) : null}
                    </View>
                    <AppText variant="caption" color="textSecondary">
                      {entry.description}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {entry.timestampIstLabel} · {entry.actorLabel}
                      {entry.reasonSummary ? ` · ${entry.reasonSummary}` : ''}
                    </AppText>
                  </SurfaceCard>
                ))}
              </View>
            </>
          ) : null}
        </>
      )}

      {permissions.canManagePayments && bundle ? (
        <ReversalReasonDialog
          visible={dialogTarget !== null}
          title={
            dialogTarget?.kind === 'allocation'
              ? 'Reverse Period Allocation'
              : activePartialReversal && bundle.payment.status === 'posted'
                ? 'Complete Remaining Payment Reversal'
                : 'Reverse Rent Payment'
          }
          description={
            dialogTarget?.kind === 'allocation'
              ? `Reverse ${formatPaiseInr(dialogTarget.allocation.amountPaise)} allocated to ${dialogTarget.periodLabel}?`
              : `Reverse ${formatPaiseInr(bundle.payment.amountPaise)} rent payment recorded on ${formatIsoDateToIndian(bundle.payment.paymentDate)}? This action cannot be undone.`
          }
          impactSummary={
            dialogTarget?.kind === 'allocation'
              ? `Reversing this allocation reopens ${formatPaiseInr(dialogTarget.allocation.amountPaise)} due on ${dialogTarget.periodLabel}. While this payment remains posted, ${formatPaiseInr(dialogTarget.allocation.amountPaise)} returns to this payment's unallocated advance balance on this stay.`
              : remainingActiveCount > 0
                ? activePartialReversal && bundle.payment.status === 'posted'
                  ? `${remainingActiveCount} active allocation${remainingActiveCount === 1 ? '' : 's'} totaling ${formatPaiseInr(activeAllocatedPaise)} still remain on this posted payment. Continuing reverses only those remaining active allocation(s) sequentially first, then reverses the payment itself.`
                  : `This payment has ${remainingActiveCount} active allocation${remainingActiveCount === 1 ? '' : 's'} totaling ${formatPaiseInr(activeAllocatedPaise)}. All ${remainingActiveCount} active allocation${remainingActiveCount === 1 ? '' : 's'} will be reversed sequentially first before the payment itself can be reversed, reopening those billing period balances.`
                : `This payment has no remaining active billing period allocations (${formatPaiseInr(bundle.allocationSummary.unallocatedPaise)} unallocated advance). Reversing it cancels this posted payment and removes its unallocated advance from this stay.`
          }
          confirmLabel={
            dialogTarget?.kind === 'allocation'
              ? 'Reverse Allocation'
              : remainingActiveCount > 0
                ? 'Reverse Allocations & Payment'
                : 'Reverse Payment'
          }
          destructive
          isSubmitting={reversalBusy}
          submitError={dialogError}
          initialReason={
            dialogTarget?.kind === 'payment'
              ? dialogTarget.initialReason ?? ''
              : ''
          }
          onCancel={closeReversalDialog}
          onConfirm={handleConfirmReversal}
        />
      ) : null}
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
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  splitRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  splitRowStacked: {
    flexDirection: 'column',
    gap: Spacing.sm,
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
  smallPhoneHalfCell: {
    minWidth: '45%',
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
  ownerActionFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  ownerActionFooterStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: Spacing.sm,
  },
  allocActionRow: {
    marginTop: Spacing.xs,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  recoveryCard: {
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  recoveryHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  recoveryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  lineageList: {
    gap: Spacing.sm,
  },
  lineageItem: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  lineageBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
});
