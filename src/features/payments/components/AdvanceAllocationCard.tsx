import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ConfirmDialog,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import {
  formatPaiseForInput,
  formatPaiseInr,
  parseRupeesToPaise,
  subtractPaiseNonNegativeSafe,
} from '@/features/financial';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { formatIsoDateToIndian } from '@/utils/format';

import type { AllocatePaymentMutationResult } from '../payment-controller';
import {
  computeMaxAllocatablePaise,
  filterEligibleAdvanceAllocationPeriods,
  formatBillingPeriodRangeLabel,
} from '../recording-helpers';
import type {
  AllocatePaymentToPeriodInput,
  PaymentActionResult,
  PaymentDetailBundle,
} from '../types';
import { validateAllocatePaymentInput } from '../validation';

export interface AdvanceAllocationCardProps {
  propertyId: string;
  bundle: PaymentDetailBundle;
  isMutating: boolean;
  isReconciling: boolean;
  onAllocate: (
    input: AllocatePaymentToPeriodInput
  ) => Promise<PaymentActionResult<AllocatePaymentMutationResult>>;
  onAllocatedSuccess?: (message: string) => void;
}

export function AdvanceAllocationCard({
  propertyId,
  bundle,
  isMutating,
  isReconciling,
  onAllocate,
  onAllocatedSuccess,
}: AdvanceAllocationCardProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguous, setIsAmbiguous] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitGuardRef = useRef(false);

  const {
    payment,
    allocationSummary,
    billingPeriods,
    allocations,
    stayFinancialSummary,
  } = bundle;
  const unallocatedPaise = allocationSummary.unallocatedPaise;

  if (payment.status !== 'posted' || unallocatedPaise <= 0) {
    return null;
  }

  const {
    eligiblePeriods,
    blockedByExistingPairPeriods,
    supersededCount,
  } = filterEligibleAdvanceAllocationPeriods({
    payment,
    periods: billingPeriods,
    existingAllocations: allocations,
    stayPeriodSummaries: stayFinancialSummary?.periodSummaries,
  });

  const selectedRow =
    eligiblePeriods.find((row) => row.period.id === selectedPeriodId) ?? null;

  const maxForSelectedPaise = selectedRow
    ? computeMaxAllocatablePaise(unallocatedPaise, selectedRow.remainingDuePaise)
    : 0;

  const parsedAmount = amountInput.trim()
    ? parseRupeesToPaise(amountInput, {
        allowZero: false,
        fieldLabel: 'Allocation amount',
      })
    : null;

  const handleSelectPeriod = (periodId: string, remainingDuePaise: number) => {
    setSelectedPeriodId(periodId);
    setFieldError(undefined);
    setSubmitError(null);
    setIsAmbiguous(false);
    const defaultPaise = computeMaxAllocatablePaise(
      unallocatedPaise,
      remainingDuePaise
    );
    setAmountInput(defaultPaise > 0 ? formatPaiseForInput(defaultPaise) : '');
  };

  const handleReviewConfirm = () => {
    setFieldError(undefined);
    setSubmitError(null);
    setIsAmbiguous(false);

    if (!selectedRow) {
      setSubmitError('Select an eligible billing period to allocate funds.');
      return;
    }

    const validation = validateAllocatePaymentInput(
      {
        paymentId: payment.id,
        billingPeriodId: selectedRow.period.id,
        amountRupeesInput: amountInput,
      },
      {
        propertyId,
        payment,
        period: selectedRow.period,
        existingAllocations: allocations,
      }
    );

    if (!validation.isValid) {
      setFieldError(validation.fieldErrors.amountRupeesInput);
      setSubmitError(
        validation.fieldErrors.billingPeriodId ??
          validation.fieldErrors.paymentId ??
          validation.summaryError
      );
      return;
    }

    if (validation.value.amountPaise > maxForSelectedPaise) {
      const limitErr = `Allocation amount exceeds the eligible remaining balance (${formatPaiseInr(maxForSelectedPaise)}).`;
      setFieldError(limitErr);
      setSubmitError(limitErr);
      return;
    }

    setConfirmVisible(true);
  };

  const handleExecuteAllocation = async () => {
    if (submitGuardRef.current || isSubmitting || isMutating || !selectedRow) {
      return;
    }
    submitGuardRef.current = true;
    setConfirmVisible(false);
    setIsSubmitting(true);
    setSubmitError(null);
    setIsAmbiguous(false);

    try {
      const res = await onAllocate({
        paymentId: payment.id,
        billingPeriodId: selectedRow.period.id,
        amountRupeesInput: amountInput,
      });

      if (!res.ok) {
        setSubmitError(res.error);
        setIsAmbiguous(res.outcome === 'ambiguous');
        return;
      }

      setSelectedPeriodId('');
      setAmountInput('');
      setFieldError(undefined);
      onAllocatedSuccess?.(
        res.reconciled
          ? 'Advance allocation confirmed after connection recovery.'
          : `Allocated ${formatPaiseInr(parsedAmount?.ok ? parsedAmount.paise : maxForSelectedPaise)} from unallocated advance.`
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting || isMutating || isReconciling;
  const remainingAdvanceAfter =
    parsedAmount?.ok && parsedAmount.paise <= unallocatedPaise
      ? subtractPaiseNonNegativeSafe(unallocatedPaise, parsedAmount.paise)
      : null;

  return (
    <SurfaceCard style={{ ...styles.card, borderColor: colors.infoBorder }}>
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <AppText variant="subheading" color="textPrimary">
            Allocate Unallocated Advance
          </AppText>
          <AppText variant="caption" color="textSecondary" tabularNums>
            Available advance on this stay:{' '}
            <AppText variant="label" color="info" tabularNums>
              {formatPaiseInr(unallocatedPaise)}
            </AppText>
          </AppText>
        </View>
        <StatusBadge label="Advance Available" tone="info" />
      </View>

      {submitError ? (
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: isAmbiguous
                ? colors.warningSurface
                : colors.errorSurface,
              borderColor: isAmbiguous
                ? colors.warningBorder
                : colors.errorBorder,
            },
          ]}>
          <AppIcon
            name={isAmbiguous ? 'warning' : 'error'}
            size="sm"
            color={isAmbiguous ? colors.warning : colors.error}
          />
          <AppText
            variant="caption"
            color={isAmbiguous ? 'warning' : 'error'}
            style={styles.flex}>
            {submitError}
          </AppText>
        </View>
      ) : null}

      {eligiblePeriods.length === 0 ? (
        <View
          style={[
            styles.emptyBox,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}>
          <AppText variant="bodyMedium" color="textPrimary">
            No Eligible Billing Periods Ready
          </AppText>
          <AppText variant="caption" color="textSecondary">
            {blockedByExistingPairPeriods.length > 0
              ? 'Unpaid billing periods on this stay already have an active allocation from this payment. Each payment can only hold one active allocation per billing period.'
              : 'All calculated billing periods on this stay are settled or none have been generated yet. This advance remains preserved on this stay.'}
          </AppText>
          {supersededCount > 0 ? (
            <AppText variant="caption" color="textMuted">
              {supersededCount} superseded period
              {supersededCount === 1 ? ' is' : 's are'} ineligible.
            </AppText>
          ) : null}
        </View>
      ) : (
        <View style={styles.body}>
          <AppText variant="label" color="textSecondary">
            1. Select an eligible billing period on this stay
          </AppText>

          <View style={styles.periodList}>
            {eligiblePeriods.map((row) => {
              const isSelected = row.period.id === selectedPeriodId;
              return (
                <SurfaceCard
                  key={row.period.id}
                  subtle={!isSelected}
                  style={
                    isSelected
                      ? {
                          ...styles.periodOption,
                          borderColor: colors.primary,
                          backgroundColor: colors.primarySurface,
                        }
                      : styles.periodOption
                  }>
                  <View style={styles.periodTop}>
                    <View style={styles.flex}>
                      <AppText variant="bodyMedium" color="textPrimary">
                        {formatBillingPeriodRangeLabel(
                          row.period.periodStart,
                          row.period.periodEndExclusive
                        )}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        Due {formatIsoDateToIndian(row.period.dueDate)} · Rent{' '}
                        {formatPaiseInr(row.calculatedAmountPaise)} ·
                        Outstanding {formatPaiseInr(row.remainingDuePaise)}
                      </AppText>
                    </View>
                    <AppButton
                      label={isSelected ? 'Selected' : 'Select'}
                      size="sm"
                      variant={isSelected ? 'primary' : 'outline'}
                      disabled={busy}
                      onPress={() =>
                        handleSelectPeriod(
                          row.period.id,
                          row.remainingDuePaise
                        )
                      }
                    />
                  </View>
                </SurfaceCard>
              );
            })}
          </View>

          {selectedRow ? (
            <View style={styles.amountSection}>
              <AppText variant="label" color="textSecondary">
                2. Enter allocation amount (Max{' '}
                {formatPaiseInr(maxForSelectedPaise)})
              </AppText>

              <AppInput
                label="Allocation Amount"
                required
                prefixText="₹"
                value={amountInput}
                onChangeText={(next) => {
                  setAmountInput(next);
                  setFieldError(undefined);
                  setSubmitError(null);
                }}
                editable={!busy}
                keyboardType="decimal-pad"
                placeholder={formatPaiseForInput(maxForSelectedPaise)}
                errorText={fieldError}
                helperText={
                  fieldError
                    ? undefined
                    : remainingAdvanceAfter !== null
                      ? `Unallocated advance remaining after this step: ${formatPaiseInr(remainingAdvanceAfter)}`
                      : `Up to ${formatPaiseInr(maxForSelectedPaise)} can be allocated to this period`
                }
              />

              <View
                style={[
                  styles.actionsRow,
                  layout.isSmallPhone && styles.actionsRowStacked,
                ]}>
                <AppButton
                  label="Use Max Eligible"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  fullWidth={layout.isSmallPhone}
                  onPress={() =>
                    setAmountInput(formatPaiseForInput(maxForSelectedPaise))
                  }
                />
                <AppButton
                  label={
                    isReconciling
                      ? 'Verifying...'
                      : busy
                        ? 'Allocating...'
                        : 'Review & Allocate'
                  }
                  size="sm"
                  variant="primary"
                  loading={busy}
                  disabled={busy || !amountInput.trim()}
                  fullWidth={layout.isSmallPhone}
                  onPress={handleReviewConfirm}
                  style={!layout.isSmallPhone ? styles.confirmBtn : undefined}
                />
              </View>
            </View>
          ) : null}

          {blockedByExistingPairPeriods.length > 0 ? (
            <AppText variant="caption" color="textMuted">
              Note: {blockedByExistingPairPeriods.length} unpaid period
              {blockedByExistingPairPeriods.length === 1
                ? ' already has'
                : 's already have'}{' '}
              an active allocation from this payment and cannot be allocated a
              second time from the same payment.
            </AppText>
          ) : null}
        </View>
      )}

      <ConfirmDialog
        visible={confirmVisible && selectedRow !== null}
        icon="rupee"
        title="Confirm Advance Allocation?"
        message={
          selectedRow && parsedAmount?.ok
            ? `Allocate ${formatPaiseInr(parsedAmount.paise)} from this payment's unallocated advance to billing period ${formatBillingPeriodRangeLabel(selectedRow.period.periodStart, selectedRow.period.periodEndExclusive)}?\n\nAdvance remaining after allocation: ${formatPaiseInr(subtractPaiseNonNegativeSafe(unallocatedPaise, parsedAmount.paise))}`
            : ''
        }
        confirmLabel="Allocate Funds"
        onCancel={() => setConfirmVisible(false)}
        onConfirm={() => {
          void handleExecuteAllocation();
        }}
      />
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  flex: {
    flex: 1,
    minWidth: 160,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  emptyBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  body: {
    gap: Spacing.md,
  },
  periodList: {
    gap: Spacing.sm,
  },
  periodOption: {
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  periodTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  amountSection: {
    gap: Spacing.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  actionsRowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  confirmBtn: {
    flex: 1,
  },
});
