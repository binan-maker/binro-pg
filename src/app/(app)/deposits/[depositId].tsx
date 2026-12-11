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
import {
  DepositTransactionModal,
  DepositTransactionRow,
  type DepositTransactionStatusFilter,
  type DepositTransactionTypeFilter,
  type PersistedDepositTransaction,
  type SecurityDepositTransactionType,
  SettleDepositModal,
  getDepositStatusBadge,
  useDeposits,
} from '@/features/deposits';
import { formatPaiseInr } from '@/features/financial';
import {
  ReversalReasonDialog,
  buildBedLocationLabelMap,
  getStayBadgeConfigForPayment,
  isValidUuid,
} from '@/features/payments';
import { buildAuditCardDisplayModel } from '@/features/payments/audit-ui-helpers';
import { useStructure } from '@/features/structure';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { APP_ROUTES, buildTenantDetailRoute } from '@/types/navigation';
import { formatIndianDate, formatIsoDateToIndian } from '@/utils/format';

const TYPE_FILTERS: readonly DepositTransactionTypeFilter[] = [
  'all',
  'receipt',
  'deduction',
  'refund',
];

const STATUS_FILTERS: readonly DepositTransactionStatusFilter[] = [
  'all',
  'posted',
  'reversed',
];

export default function DepositDetailScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const params = useLocalSearchParams<{ depositId?: string | string[] }>();
  const rawDepositId = Array.isArray(params.depositId)
    ? params.depositId[0] ?? ''
    : params.depositId ?? '';
  const depositId = rawDepositId.trim();
  const isDepositIdValid = isValidUuid(depositId);

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const { buildings, floors, rooms, beds } = useStructure();
  const {
    methods,
    detail,
    mutation,
    loadPaymentMethods,
    loadDepositDetail,
    refreshDepositDetail,
    setDepositTransactionFilters,
    loadMoreDepositTransactions,
    clearDepositDetail,
    recordDepositReceipt,
    verifyPendingDepositReceipt,
    recordDepositDeduction,
    recordDepositRefund,
    reverseDepositTransaction,
    settleSecurityDeposit,
    retryPendingReceiptStorage,
    dismissReceiptConflict,
    dismissNonIdempotentAmbiguityWarning,
    clearActionError,
  } = useDeposits();

  const [notice, setNotice] = useState<string | null>(null);
  const [txnModalMode, setTxnModalMode] =
    useState<SecurityDepositTransactionType | null>(null);
  const [txnModalError, setTxnModalError] = useState<string | null>(null);
  const [isSettleModalVisible, setIsSettleModalVisible] = useState(false);
  const [settleModalError, setSettleModalError] = useState<string | null>(null);
  const [reversalTarget, setReversalTarget] =
    useState<PersistedDepositTransaction | null>(null);
  const [reversalError, setReversalError] = useState<string | null>(null);
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);
  const [isRetryingStorage, setIsRetryingStorage] = useState(false);
  const [isVerifyingReceipt, setIsVerifyingReceipt] = useState(false);

  const submitGuardRef = useRef(false);
  const wasBlurredRef = useRef(false);

  const activePropertyId = activeProperty?.id ?? null;
  const hasAccess = Boolean(
    activeProperty && permissions.hasPropertyAccess && permissions.canViewDeposits
  );

  useEffect(() => {
    if (!hasAccess || !activePropertyId || !isDepositIdValid) {
      return;
    }
    wasBlurredRef.current = false;
    void loadDepositDetail(depositId);
    if (permissions.canManageDeposits) {
      void loadPaymentMethods();
    }
    return () => {
      submitGuardRef.current = false;
      setNotice(null);
      setTxnModalMode(null);
      setTxnModalError(null);
      setIsSettleModalVisible(false);
      setSettleModalError(null);
      setReversalTarget(null);
      setReversalError(null);
      setIsSubmittingModal(false);
      clearActionError();
      clearDepositDetail();
    };
  }, [
    hasAccess,
    activePropertyId,
    isDepositIdValid,
    depositId,
    permissions.canManageDeposits,
    loadDepositDetail,
    loadPaymentMethods,
    clearActionError,
    clearDepositDetail,
  ]);

  useFocusEffect(
    useCallback(() => {
      if (
        wasBlurredRef.current &&
        hasAccess &&
        activePropertyId &&
        isDepositIdValid &&
        detail.depositId === depositId &&
        detail.loadStatus === 'ready'
      ) {
        wasBlurredRef.current = false;
        void refreshDepositDetail();
      }
      return () => {
        wasBlurredRef.current = true;
      };
    }, [
      hasAccess,
      activePropertyId,
      isDepositIdValid,
      depositId,
      detail.depositId,
      detail.loadStatus,
      refreshDepositDetail,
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
      router.replace(APP_ROUTES.DEPOSITS);
    }
  };

  if (!isDepositIdValid) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Deposit Details"
            subtitle="Invalid link"
            showBack
            onBackPress={handleBack}
          />
        }>
        <ErrorState
          title="Invalid Deposit Link"
          message="The security deposit identifier in this link is invalid."
          retryLabel="Back to Deposits"
          onRetry={() => router.replace(APP_ROUTES.DEPOSITS)}
        />
      </ScreenContainer>
    );
  }

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Deposit Details"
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

  if (!permissions.canViewDeposits) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Deposit Details"
            subtitle={`${activeProperty.name} · Restricted`}
            showBack
            onBackPress={handleBack}
          />
        }>
        <EmptyState
          icon="lock"
          title="Deposit Access Unavailable"
          description="Your current property membership cannot view security deposits."
          actionLabel="Back to Payments"
          onActionPress={() => router.replace(APP_ROUTES.PAYMENTS)}
        />
      </ScreenContainer>
    );
  }

  const bundle = detail.propertyId === activeProperty.id ? detail.bundle : null;
  const isInitialLoading =
    detail.propertyId !== activeProperty.id ||
    detail.depositId !== depositId ||
    detail.loadStatus === 'idle' ||
    (detail.loadStatus === 'loading' && !bundle);

  const mutationBusy =
    isSubmittingModal ||
    isVerifyingReceipt ||
    mutation.isMutating ||
    mutation.isReconciling;

  const activePersistenceBlocked =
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

  const isReceiptLockedByRecovery =
    activePersistenceBlocked ||
    Boolean(activeReceiptConflict) ||
    Boolean(activeUnresolvedReceipt) ||
    mutation.isHydratingPendingReceipt;

  const isMutationBlockedByNonIdempotentAmbiguity =
    Boolean(activeAmbiguousNonIdempotent) &&
    activeAmbiguousNonIdempotent?.depositId === depositId;

  const openTransactionModal = (mode: SecurityDepositTransactionType) => {
    if (
      !permissions.canManageDeposits ||
      mutationBusy ||
      !bundle ||
      bundle.deposit.status !== 'open'
    ) {
      return;
    }
    setNotice(null);
    setTxnModalError(null);
    clearActionError();
    setTxnModalMode(mode);
  };

  const handleSubmitReceipt = async (paramsInput: {
    depositId: string;
    transactionDate: string;
    amountRupeesInput: string;
    paymentMethodCode: string;
    reference: string;
    reason: string;
  }) => {
    if (submitGuardRef.current || mutationBusy) {
      return;
    }
    submitGuardRef.current = true;
    setIsSubmittingModal(true);
    setTxnModalError(null);
    try {
      const res = await recordDepositReceipt({
        depositId: paramsInput.depositId,
        transactionDate: paramsInput.transactionDate,
        amountRupeesInput: paramsInput.amountRupeesInput,
        paymentMethodCode: paramsInput.paymentMethodCode,
        reference: paramsInput.reference,
        reason: paramsInput.reason,
      });
      if (!res.ok) {
        setTxnModalError(res.error);
        if (res.outcome === 'ambiguous') {
          setTxnModalMode(null);
        }
        return;
      }
      setTxnModalMode(null);
      setTxnModalError(null);
      setNotice(
        res.reconciled
          ? `Deposit receipt of ${formatPaiseInr(res.data.amountPaise)} confirmed after connection recovery.`
          : `Recorded ${formatPaiseInr(res.data.amountPaise)} deposit receipt.`
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  const handleSubmitDeduction = async (paramsInput: {
    depositId: string;
    transactionDate: string;
    amountRupeesInput: string;
    reason: string;
  }) => {
    if (submitGuardRef.current || mutationBusy) {
      return;
    }
    submitGuardRef.current = true;
    setIsSubmittingModal(true);
    setTxnModalError(null);
    try {
      const res = await recordDepositDeduction(paramsInput);
      if (!res.ok) {
        setTxnModalError(res.error);
        if (res.outcome === 'ambiguous') {
          setTxnModalMode(null);
        }
        return;
      }
      setTxnModalMode(null);
      setTxnModalError(null);
      setNotice(
        `Recorded ${formatPaiseInr(res.data.amountPaise)} deposit deduction.`
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  const handleSubmitRefund = async (paramsInput: {
    depositId: string;
    transactionDate: string;
    amountRupeesInput: string;
    paymentMethodCode: string;
    reference: string;
    reason: string;
  }) => {
    if (submitGuardRef.current || mutationBusy) {
      return;
    }
    submitGuardRef.current = true;
    setIsSubmittingModal(true);
    setTxnModalError(null);
    try {
      const res = await recordDepositRefund(paramsInput);
      if (!res.ok) {
        setTxnModalError(res.error);
        if (res.outcome === 'ambiguous') {
          setTxnModalMode(null);
        }
        return;
      }
      setTxnModalMode(null);
      setTxnModalError(null);
      setNotice(
        `Recorded ${formatPaiseInr(res.data.amountPaise)} deposit refund.`
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  const handleConfirmReverseTransaction = async (trimmedReason: string) => {
    if (
      !permissions.canManageDeposits ||
      !reversalTarget ||
      submitGuardRef.current ||
      mutationBusy
    ) {
      return;
    }
    submitGuardRef.current = true;
    setIsSubmittingModal(true);
    setReversalError(null);
    try {
      const target = reversalTarget;
      const res = await reverseDepositTransaction({
        transactionId: target.id,
        reversalReason: trimmedReason,
      });
      if (!res.ok) {
        setReversalError(res.error);
        return;
      }
      setReversalTarget(null);
      setReversalError(null);
      setNotice(
        res.reconciled
          ? `Transaction reversal confirmed after recovery (${formatPaiseInr(target.amountPaise)}).`
          : `Reversed ${target.transactionType} entry (${formatPaiseInr(target.amountPaise)}).`
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  const handleConfirmSettle = async (paramsInput: {
    depositId: string;
    settlementNotes: string | null;
  }) => {
    if (
      !permissions.canManageDeposits ||
      submitGuardRef.current ||
      mutationBusy
    ) {
      return;
    }
    submitGuardRef.current = true;
    setIsSubmittingModal(true);
    setSettleModalError(null);
    try {
      const res = await settleSecurityDeposit(paramsInput);
      if (!res.ok) {
        setSettleModalError(res.error);
        return;
      }
      setIsSettleModalVisible(false);
      setSettleModalError(null);
      setNotice(
        res.reconciled
          ? 'Security deposit settlement confirmed after connection recovery.'
          : 'Security deposit permanently settled.'
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmittingModal(false);
    }
  };

  const handleVerifyPendingReceipt = async (allowSubmitWithSameKey: boolean) => {
    if (submitGuardRef.current || mutationBusy) {
      return;
    }
    submitGuardRef.current = true;
    setIsVerifyingReceipt(true);
    setNotice(null);
    try {
      const res = await verifyPendingDepositReceipt({ allowSubmitWithSameKey });
      if (!res.ok) {
        return;
      }
      if (res.data) {
        setNotice(
          res.reconciled
            ? `Pending deposit receipt confirmed (${formatPaiseInr(res.data.amountPaise)}).`
            : `Pending deposit receipt verified (${formatPaiseInr(res.data.amountPaise)}).`
        );
      } else {
        setNotice('No pending deposit receipt found on the ledger.');
      }
    } finally {
      submitGuardRef.current = false;
      setIsVerifyingReceipt(false);
    }
  };

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={detail.isRefreshing}
          onRefresh={() => {
            setNotice(null);
            void refreshDepositDetail();
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Security Deposit Details"
          subtitle={`${activeProperty.name} · Stay deposit`}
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
      {!permissions.canManageDeposits ? (
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <AppText variant="caption" color="textSecondary" style={styles.flex}>
              Read-only inspection: wardens can inspect security deposits, held
              balances, and transactions. Financial mutations and audit logs are
              restricted to the active property owner.
            </AppText>
            <StatusBadge label="Read-Only" tone="info" />
          </View>
        </SurfaceCard>
      ) : null}

      {activePersistenceBlocked ? (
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
                Receipt Recovery Storage Check Needed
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
              disabled={mutationBusy || isRetryingStorage}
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
                {activeUnresolvedReceipt.depositId === depositId
                  ? 'Unconfirmed Deposit Receipt on This Record'
                  : 'Unconfirmed Deposit Receipt on Another Deposit'}
              </AppText>
              <AppText variant="caption" color="textPrimary">
                A {formatPaiseInr(activeUnresolvedReceipt.amountPaise)} receipt
                dated{' '}
                {formatIsoDateToIndian(activeUnresolvedReceipt.transactionDate)}{' '}
                (IST) is awaiting verification.
              </AppText>
            </View>
          </View>
          <View style={styles.alertActions}>
            <AppButton
              label="Verify Receipt Status"
              size="sm"
              variant="outline"
              loading={isVerifyingReceipt}
              disabled={mutationBusy}
              onPress={() => void handleVerifyPendingReceipt(false)}
            />
            <AppButton
              label="Verify or Retry Exact Receipt"
              size="sm"
              variant="primary"
              loading={isVerifyingReceipt}
              disabled={mutationBusy}
              onPress={() => void handleVerifyPendingReceipt(true)}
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
                Connection Dropped During Non-Idempotent{' '}
                {activeAmbiguousNonIdempotent.transactionType === 'deduction'
                  ? 'Deduction'
                  : 'Refund'}
              </AppText>
              <AppText variant="caption" color="textPrimary">
                {activeAmbiguousNonIdempotent.message}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                This app will NOT auto-retry or guess deductions/refunds.
                Inspect the refreshed transaction list below to see whether the{' '}
                {formatPaiseInr(activeAmbiguousNonIdempotent.amountPaise)} entry
                was saved before dismissing.
              </AppText>
            </View>
          </View>
          <View style={styles.alertActions}>
            <AppButton
              label="Refresh & Inspect Transactions"
              size="sm"
              variant="outline"
              disabled={detail.isRefreshing}
              onPress={() => void refreshDepositDetail()}
            />
            <AppButton
              label="I Checked Transactions · Dismiss"
              size="sm"
              variant="primary"
              onPress={dismissNonIdempotentAmbiguityWarning}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {notice ? (
        <SurfaceCard
          style={{
            ...styles.noticeCard,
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
          title="Loading security deposit..."
          description="Fetching deposit balance, stay details, and transactions."
        />
      ) : detail.loadStatus === 'error' || !bundle ? (
        <ErrorState
          title="Could Not Load Deposit"
          message={
            detail.loadError ??
            'Unable to fetch this security deposit record right now.'
          }
          onRetry={() => void refreshDepositDetail()}
        />
      ) : (
        <>
          <SurfaceCard style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="label" color="textSecondary">
                  Held Deposit Balance
                </AppText>
                <AppText
                  variant="title"
                  tabularNums
                  color={
                    bundle.balance.heldBalancePaise > 0
                      ? 'primary'
                      : 'textPrimary'
                  }>
                  {formatPaiseInr(bundle.balance.heldBalancePaise)}
                </AppText>
              </View>
              <StatusBadge
                label={getDepositStatusBadge(bundle.deposit.status).label}
                tone={getDepositStatusBadge(bundle.deposit.status).tone}
              />
            </View>

            <View
              style={[styles.divider, { borderTopColor: colors.divider }]}
            />

            <View style={styles.statsGrid}>
              <View style={styles.statCell}>
                <AppText variant="caption" color="textMuted">
                  Expected
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                  {bundle.deposit.expectedAmountPaise !== null
                    ? formatPaiseInr(bundle.deposit.expectedAmountPaise)
                    : 'Not set'}
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="caption" color="textMuted">
                  Received
                </AppText>
                <AppText variant="bodyMedium" color="success" tabularNums>
                  {formatPaiseInr(bundle.balance.receiptTotalPaise)}
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="caption" color="textMuted">
                  Deducted
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                  {formatPaiseInr(bundle.balance.deductionTotalPaise)}
                </AppText>
              </View>
              <View style={styles.statCell}>
                <AppText variant="caption" color="textMuted">
                  Refunded
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                  {formatPaiseInr(bundle.balance.refundTotalPaise)}
                </AppText>
              </View>
            </View>

            {bundle.balance.remainingToCollectPaise !== null &&
            bundle.balance.remainingToCollectPaise > 0 ? (
              <AppText variant="caption" color="textSecondary">
                Remaining to collect toward expected deposit:{' '}
                {formatPaiseInr(bundle.balance.remainingToCollectPaise)}
              </AppText>
            ) : bundle.balance.excessOverExpectedPaise > 0 ? (
              <AppText variant="caption" color="textSecondary">
                Receipts exceed expected amount by{' '}
                {formatPaiseInr(bundle.balance.excessOverExpectedPaise)}.
              </AppText>
            ) : null}

            <View
              style={[styles.divider, { borderTopColor: colors.divider }]}
            />

            <View style={styles.detailGrid}>
              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Resident
                </AppText>
                <View style={styles.rowBetween}>
                  <View style={styles.inlineWrap}>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {bundle.tenantName}
                    </AppText>
                    {bundle.tenantStatus === 'archived' ? (
                      <StatusBadge label="Archived" tone="neutral" />
                    ) : null}
                  </View>
                  <AppButton
                    label="Open Profile"
                    size="sm"
                    variant="outline"
                    onPress={() =>
                      router.push(
                        buildTenantDetailRoute(bundle.deposit.tenantId)
                      )
                    }
                  />
                </View>
              </View>

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Linked Stay
                </AppText>
                {bundle.stay ? (
                  <View style={styles.inlineWrap}>
                    <AppText variant="bodyMedium" color="textPrimary">
                      {bedLocationMap.get(bundle.stay.bedId) ?? 'Assigned Bed'} ·{' '}
                      {formatIsoDateToIndian(bundle.stay.checkInDate)}
                      {bundle.stay.checkOutDate
                        ? ` → ${formatIsoDateToIndian(bundle.stay.checkOutDate)}`
                        : ' → Active'}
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

              <View style={styles.detailRow}>
                <AppText variant="label" color="textSecondary">
                  Notes
                </AppText>
                <AppText variant="body" color="textPrimary">
                  {bundle.deposit.notes ?? 'No creation notes added.'}
                </AppText>
              </View>

              <AppText variant="caption" color="textMuted">
                Created on {formatIndianDate(bundle.deposit.createdAt)}
              </AppText>
            </View>

            {bundle.deposit.status === 'settled' ? (
              <View
                style={[
                  styles.infoBox,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}>
                <AppIcon name="check" size="sm" color={colors.success} />
                <View style={styles.flex}>
                  <AppText variant="label" color="textPrimary">
                    Deposit Permanently Settled
                  </AppText>
                  <AppText variant="caption" color="textSecondary">
                    Settled on{' '}
                    {bundle.deposit.settledAt
                      ? formatIndianDate(bundle.deposit.settledAt)
                      : 'record'}{' '}
                    ·{' '}
                    {bundle.deposit.settlementNotes ??
                      'No settlement notes provided.'}
                  </AppText>
                </View>
              </View>
            ) : (
              <View
                style={[
                  styles.infoBox,
                  {
                    backgroundColor: bundle.balance.canSettle
                      ? colors.successSurface
                      : colors.infoSurface,
                    borderColor: bundle.balance.canSettle
                      ? colors.successBorder
                      : colors.infoBorder,
                  },
                ]}>
                <AppIcon
                  name={bundle.balance.canSettle ? 'check' : 'info'}
                  size="sm"
                  color={bundle.balance.canSettle ? colors.success : colors.info}
                />
                <AppText
                  variant="caption"
                  color="textPrimary"
                  style={styles.flex}>
                  {bundle.balance.canSettle
                    ? 'Held balance is ₹0. This security deposit is eligible to be settled.'
                    : `Held balance is ${formatPaiseInr(bundle.balance.heldBalancePaise)}. Deposits can only be settled after deductions and/or refunds bring the held balance to ₹0.`}
                </AppText>
              </View>
            )}
          </SurfaceCard>

          {permissions.canManageDeposits &&
          bundle.deposit.status === 'open' ? (
            <SurfaceCard style={styles.card}>
              <SectionHeader
                title="Deposit Actions"
                subtitle="Owner-only deposit ledger mutations"
              />
              <View style={styles.actionGrid}>
                <AppButton
                  label="Record Receipt"
                  variant="primary"
                  size="sm"
                  disabled={
                    mutationBusy ||
                    isReceiptLockedByRecovery ||
                    isMutationBlockedByNonIdempotentAmbiguity
                  }
                  onPress={() => openTransactionModal('receipt')}
                  style={{
                    ...styles.actionCell,
                    minWidth: layout.isSmallPhone ? '100%' : '47%',
                  }}
                />
                <AppButton
                  label="Record Deduction"
                  variant="outline"
                  size="sm"
                  disabled={
                    mutationBusy ||
                    bundle.balance.heldBalancePaise <= 0 ||
                    isMutationBlockedByNonIdempotentAmbiguity
                  }
                  onPress={() => openTransactionModal('deduction')}
                  style={{
                    ...styles.actionCell,
                    minWidth: layout.isSmallPhone ? '100%' : '47%',
                  }}
                />
                <AppButton
                  label="Record Refund"
                  variant="outline"
                  size="sm"
                  disabled={
                    mutationBusy ||
                    bundle.balance.heldBalancePaise <= 0 ||
                    isMutationBlockedByNonIdempotentAmbiguity
                  }
                  onPress={() => openTransactionModal('refund')}
                  style={{
                    ...styles.actionCell,
                    minWidth: layout.isSmallPhone ? '100%' : '47%',
                  }}
                />
                <AppButton
                  label="Settle Deposit"
                  variant="secondary"
                  size="sm"
                  disabled={
                    mutationBusy ||
                    !bundle.balance.canSettle ||
                    isMutationBlockedByNonIdempotentAmbiguity
                  }
                  onPress={() => {
                    setNotice(null);
                    setSettleModalError(null);
                    clearActionError();
                    setIsSettleModalVisible(true);
                  }}
                  style={{
                    ...styles.actionCell,
                    minWidth: layout.isSmallPhone ? '100%' : '47%',
                  }}
                />
              </View>
            </SurfaceCard>
          ) : null}

          <View style={styles.sectionBlock}>
            <SectionHeader
              title="Transaction History"
              subtitle={`${detail.visibleTransactions.length} entr${detail.visibleTransactions.length === 1 ? 'y' : 'ies'} shown`}
            />

            <View style={styles.filterGroup}>
              <View style={styles.filterRow}>
                {TYPE_FILTERS.map((t) => (
                  <AppButton
                    key={`type:${t}`}
                    label={t[0].toUpperCase() + t.slice(1)}
                    size="sm"
                    variant={detail.typeFilter === t ? 'primary' : 'outline'}
                    onPress={() => {
                      void setDepositTransactionFilters({ typeFilter: t });
                    }}
                  />
                ))}
              </View>
              <View style={styles.filterRow}>
                {STATUS_FILTERS.map((st) => (
                  <AppButton
                    key={`status:${st}`}
                    label={st[0].toUpperCase() + st.slice(1)}
                    size="sm"
                    variant={detail.statusFilter === st ? 'primary' : 'outline'}
                    onPress={() => {
                      void setDepositTransactionFilters({ statusFilter: st });
                    }}
                  />
                ))}
              </View>
            </View>

            {detail.visibleTransactions.length === 0 ? (
              <EmptyState
                icon="payments"
                title="No Matching Transactions"
                description={
                  detail.typeFilter === 'all' && detail.statusFilter === 'all'
                    ? 'No receipts, deductions, or refunds have been recorded on this security deposit yet.'
                    : 'No deposit transactions match the selected filters.'
                }
              />
            ) : (
              <View style={styles.cardStack}>
                {detail.visibleTransactions.map((txn) => (
                  <DepositTransactionRow
                    key={txn.id}
                    transaction={txn}
                    depositStatus={bundle.deposit.status}
                    heldBalancePaise={bundle.balance.heldBalancePaise}
                    methodsByCode={bundle.methodsByCode}
                    canManageDeposits={permissions.canManageDeposits}
                    isMutating={mutationBusy}
                    onPressReverse={(targetTxn) => {
                      setNotice(null);
                      setReversalError(null);
                      clearActionError();
                      setReversalTarget(targetTxn);
                    }}
                  />
                ))}

                {detail.hasMoreTransactions ? (
                  <AppButton
                    label={
                      detail.isLoadingMoreTransactions
                        ? 'Loading More...'
                        : 'Load More Transactions'
                    }
                    variant="outline"
                    loading={detail.isLoadingMoreTransactions}
                    disabled={detail.isLoadingMoreTransactions}
                    onPress={() => {
                      void loadMoreDepositTransactions();
                    }}
                  />
                ) : null}
              </View>
            )}
          </View>

          {permissions.canViewAuditReports ? (
            <View style={styles.sectionBlock}>
              <SectionHeader
                title={`Deposit Audit Trail (${bundle.auditLogs.items.length})`}
                subtitle="Owner-only audit events for this security deposit"
              />
              {bundle.auditLogs.status === 'error' ? (
                <SurfaceCard
                  style={{
                    ...styles.alertCard,
                    backgroundColor: colors.errorSurface,
                    borderColor: colors.errorBorder,
                  }}>
                  <AppText variant="caption" color="error">
                    {bundle.auditLogs.errorMessage ??
                      'Unable to fetch deposit audit logs right now.'}
                  </AppText>
                </SurfaceCard>
              ) : bundle.auditLogs.items.length === 0 ? (
                <EmptyState
                  icon="shield"
                  title="No Deposit Audit Events"
                  description="No financial audit log rows were found for this security deposit."
                />
              ) : (
                <View style={styles.cardStack}>
                  {bundle.auditLogs.items.map((item) => {
                    const model = buildAuditCardDisplayModel(item);
                    return (
                      <SurfaceCard key={model.id} style={styles.auditCard}>
                        <View style={styles.rowBetween}>
                          <View style={styles.flex}>
                            <AppText variant="subheading" color="textPrimary">
                              {model.title}
                            </AppText>
                            <StatusBadge
                              label={model.categoryLabel}
                              tone={model.badgeTone}
                            />
                          </View>
                          {model.amountLabel ? (
                            <AppText variant="heading" color="primary" tabularNums>
                              {model.amountLabel}
                            </AppText>
                          ) : null}
                        </View>
                        <AppText variant="caption" color="textPrimary">
                          {model.description}
                        </AppText>
                        <AppText variant="caption" color="textMuted">
                          {model.timestampIstLabel} · {model.actorLabel}
                          {model.contextFields.length > 0
                            ? ` · ${model.contextFields
                                .map((f) => `${f.label}: ${f.value}`)
                                .join(' · ')}`
                            : ''}
                        </AppText>
                      </SurfaceCard>
                    );
                  })}
                </View>
              )}
            </View>
          ) : null}
        </>
      )}

      {permissions.canManageDeposits &&
      bundle &&
      bundle.deposit.status === 'open' ? (
        <>
          <DepositTransactionModal
            visible={txnModalMode !== null}
            mode={txnModalMode ?? 'receipt'}
            depositId={bundle.deposit.id}
            tenantName={bundle.tenantName}
            heldBalancePaise={bundle.balance.heldBalancePaise}
            remainingToCollectPaise={bundle.balance.remainingToCollectPaise}
            methods={methods}
            isSubmitting={mutationBusy}
            submitError={txnModalError}
            onClose={() => {
              if (!mutationBusy) {
                setTxnModalMode(null);
                setTxnModalError(null);
              }
            }}
            onSubmitReceipt={handleSubmitReceipt}
            onSubmitDeduction={handleSubmitDeduction}
            onSubmitRefund={handleSubmitRefund}
          />

          <SettleDepositModal
            visible={isSettleModalVisible}
            depositId={bundle.deposit.id}
            tenantName={bundle.tenantName}
            balance={bundle.balance}
            isSubmitting={mutationBusy}
            submitError={settleModalError}
            onClose={() => {
              if (!mutationBusy) {
                setIsSettleModalVisible(false);
                setSettleModalError(null);
              }
            }}
            onConfirmSettle={handleConfirmSettle}
          />

          <ReversalReasonDialog
            visible={reversalTarget !== null}
            title={
              reversalTarget
                ? `Reverse Deposit ${reversalTarget.transactionType[0].toUpperCase() + reversalTarget.transactionType.slice(1)}`
                : 'Reverse Deposit Transaction'
            }
            description={
              reversalTarget
                ? `Reverse ${formatPaiseInr(reversalTarget.amountPaise)} ${reversalTarget.transactionType} dated ${formatIsoDateToIndian(reversalTarget.transactionDate)} (IST)?`
                : ''
            }
            impactSummary={
              reversalTarget?.transactionType === 'receipt'
                ? 'Reversing a receipt reduces held deposit balance. Held balance cannot become negative.'
                : 'Reversing a deduction or refund restores that amount back into the held deposit balance.'
            }
            confirmLabel="Confirm Reversal"
            isSubmitting={mutationBusy}
            submitError={reversalError}
            onCancel={() => {
              if (!mutationBusy) {
                setReversalTarget(null);
                setReversalError(null);
              }
            }}
            onConfirm={handleConfirmReverseTransaction}
          />
        </>
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 160,
  },
  card: {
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
    gap: Spacing.md,
  },
  statCell: {
    minWidth: '45%',
    flex: 1,
    gap: Spacing.xxs,
  },
  detailGrid: {
    gap: Spacing.md,
  },
  detailRow: {
    gap: Spacing.xxs,
  },
  inlineWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  actionCell: {
    flexGrow: 1,
  },
  sectionBlock: {
    gap: Spacing.md,
  },
  filterGroup: {
    gap: Spacing.xs,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  cardStack: {
    gap: Spacing.md,
  },
  auditCard: {
    gap: Spacing.xs,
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
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
});
