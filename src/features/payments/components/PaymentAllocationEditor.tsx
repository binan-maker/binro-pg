import { StyleSheet, View } from 'react-native';

import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { formatPaiseInr } from '@/features/financial';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import { formatIsoDateToIndian } from '@/utils/format';

import {
  type DraftPaymentAllocationSummary,
  type EligiblePeriodDraftRow,
  formatBillingPeriodRangeLabel,
} from '../recording-helpers';

export interface PaymentAllocationEditorProps {
  eligiblePeriods: readonly EligiblePeriodDraftRow[];
  settledCalculatedPeriodCount: number;
  supersededPeriodCount: number;
  summary: DraftPaymentAllocationSummary;
  inlineError?: string;
  disabled?: boolean;
  onChangePeriodInput: (periodId: string, nextValue: string) => void;
  onFillPeriod: (periodId: string) => void;
  onAutoFillFifo: () => void;
  onClearAll: () => void;
}

export function PaymentAllocationEditor({
  eligiblePeriods,
  settledCalculatedPeriodCount,
  supersededPeriodCount,
  summary,
  inlineError,
  disabled = false,
  onChangePeriodInput,
  onFillPeriod,
  onAutoFillFifo,
  onClearAll,
}: PaymentAllocationEditorProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const canAutoFill =
    !disabled &&
    summary.paymentAmountPaise !== null &&
    summary.paymentAmountPaise > 0 &&
    eligiblePeriods.length > 0;

  return (
    <View style={styles.root}>
      <SurfaceCard
        style={{
          ...styles.summaryCard,
          borderColor: summary.exceedsPaymentAmount
            ? colors.errorBorder
            : summary.remainingUnallocatedPaise !== null &&
                summary.remainingUnallocatedPaise > 0
              ? colors.infoBorder
              : colors.border,
        }}>
        <View style={styles.summaryHeader}>
          <AppText variant="subheading" color="textPrimary">
            Allocation & Advance Summary
          </AppText>
          {summary.remainingUnallocatedPaise !== null &&
          !summary.exceedsPaymentAmount ? (
            <StatusBadge
              label={
                summary.remainingUnallocatedPaise > 0
                  ? 'Includes Advance'
                  : 'Fully Allocated'
              }
              tone={
                summary.remainingUnallocatedPaise > 0 ? 'info' : 'success'
              }
            />
          ) : null}
        </View>

        <View style={styles.summaryGrid}>
          <View
            style={[
              styles.summaryItem,
              { minWidth: layout.isSmallPhone ? '45%' : 96 },
            ]}>
            <AppText variant="caption" color="textSecondary">
              Payment Amount
            </AppText>
            <AppText variant="subheading" color="textPrimary" tabularNums>
              {summary.paymentAmountPaise !== null
                ? formatPaiseInr(summary.paymentAmountPaise)
                : 'Enter amount'}
            </AppText>
          </View>

          <View
            style={[
              styles.summaryItem,
              { minWidth: layout.isSmallPhone ? '45%' : 96 },
            ]}>
            <AppText variant="caption" color="textSecondary">
              Allocated Now
            </AppText>
            <AppText
              variant="subheading"
              tabularNums
              color={summary.exceedsPaymentAmount ? 'error' : 'primary'}>
              {formatPaiseInr(summary.totalAllocatedPaise)}
            </AppText>
          </View>

          <View
            style={[
              styles.summaryItem,
              { minWidth: layout.isSmallPhone ? '100%' : 96 },
            ]}>
            <AppText variant="caption" color="textSecondary">
              Unallocated (Advance)
            </AppText>
            <AppText
              variant="subheading"
              tabularNums
              color={
                summary.exceedsPaymentAmount
                  ? 'error'
                  : summary.remainingUnallocatedPaise !== null &&
                      summary.remainingUnallocatedPaise > 0
                    ? 'info'
                    : 'textPrimary'
              }>
              {summary.remainingUnallocatedPaise !== null
                ? formatPaiseInr(summary.remainingUnallocatedPaise)
                : '—'}
            </AppText>
          </View>
        </View>

        {summary.exceedsMessage ? (
          <View
            style={[
              styles.alertBox,
              {
                backgroundColor: colors.errorSurface,
                borderColor: colors.errorBorder,
              },
            ]}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <AppText variant="caption" color="error" style={styles.flex}>
              {summary.exceedsMessage}
            </AppText>
          </View>
        ) : summary.remainingUnallocatedPaise !== null &&
          summary.remainingUnallocatedPaise > 0 ? (
          <View
            style={[
              styles.alertBox,
              {
                backgroundColor: colors.infoSurface,
                borderColor: colors.infoBorder,
              },
            ]}>
            <AppIcon name="info" size="sm" color={colors.info} />
            <AppText variant="caption" color="textSecondary" style={styles.flex}>
              {formatPaiseInr(summary.remainingUnallocatedPaise)} will be saved as
              unallocated advance balance on this stay and can be allocated to
              eligible billing periods later.
            </AppText>
          </View>
        ) : null}

        {inlineError && !summary.exceedsMessage ? (
          <View
            style={[
              styles.alertBox,
              {
                backgroundColor: colors.errorSurface,
                borderColor: colors.errorBorder,
              },
            ]}>
            <AppIcon name="error" size="sm" color={colors.error} />
            <AppText variant="caption" color="error" style={styles.flex}>
              {inlineError}
            </AppText>
          </View>
        ) : null}

        {eligiblePeriods.length > 0 ? (
          <View
            style={[
              styles.toolbarRow,
              layout.isSmallPhone && styles.toolbarRowStacked,
            ]}>
            <AppButton
              label="Auto-Fill Oldest First"
              size="sm"
              variant="secondary"
              disabled={!canAutoFill}
              onPress={onAutoFillFifo}
              fullWidth={layout.isSmallPhone}
              style={!layout.isSmallPhone ? styles.toolbarBtn : undefined}
            />
            <AppButton
              label="Clear All"
              size="sm"
              variant="outline"
              disabled={disabled || summary.totalAllocatedPaise === 0}
              onPress={onClearAll}
              fullWidth={layout.isSmallPhone}
              style={!layout.isSmallPhone ? styles.toolbarBtn : undefined}
            />
          </View>
        ) : null}
      </SurfaceCard>

      {eligiblePeriods.length === 0 ? (
        <SurfaceCard subtle style={styles.emptyPeriodsCard}>
          <AppText variant="subheading" color="textPrimary">
            No Eligible Unpaid Billing Periods
          </AppText>
          <AppText variant="caption" color="textSecondary">
            {settledCalculatedPeriodCount > 0
              ? `All ${settledCalculatedPeriodCount} calculated billing period${settledCalculatedPeriodCount === 1 ? ' is' : 's are'} already fully allocated. You can still record this payment — the entire amount will remain as an unallocated advance on this stay.`
              : 'No calculated billing periods with outstanding rent exist for this stay yet. You can record this payment as an advance and allocate it once billing periods are generated.'}
          </AppText>
          {supersededPeriodCount > 0 ? (
            <AppText variant="caption" color="textMuted">
              {supersededPeriodCount} superseded billing period
              {supersededPeriodCount === 1 ? ' is' : 's are'} excluded from
              allocation.
            </AppText>
          ) : null}
        </SurfaceCard>
      ) : (
        <View style={styles.periodList}>
          {eligiblePeriods.map((row) => {
            const hasDraft = row.draftInput.trim().length > 0;
            const hasError = Boolean(row.inputError);

            return (
              <SurfaceCard
                key={row.period.id}
                style={
                  hasError
                    ? { ...styles.periodCard, borderColor: colors.errorBorder }
                    : row.draftAmountPaise && row.draftAmountPaise > 0
                      ? { ...styles.periodCard, borderColor: colors.primary }
                      : styles.periodCard
                }>
                <View style={styles.periodHeader}>
                  <View style={styles.flex}>
                    <AppText variant="subheading" color="textPrimary">
                      {formatBillingPeriodRangeLabel(
                        row.period.periodStart,
                        row.period.periodEndExclusive
                      )}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      Due {formatIsoDateToIndian(row.period.dueDate)} ·{' '}
                      {row.period.billingCycle === 'monthly'
                        ? 'Monthly'
                        : 'Daily'}{' '}
                      ({row.period.occupiedDays}/{row.period.denominatorDays}d)
                    </AppText>
                  </View>
                  <StatusBadge label="Calculated" tone="info" />
                </View>

                <View
                  style={[
                    styles.amountsGrid,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.border,
                    },
                  ]}>
                  <View
                    style={[
                      styles.amountCell,
                      { minWidth: layout.isSmallPhone ? '44%' : 88 },
                    ]}>
                    <AppText variant="caption" color="textSecondary">
                      Rent Due
                    </AppText>
                    <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                      {formatPaiseInr(row.calculatedAmountPaise)}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.amountCell,
                      { minWidth: layout.isSmallPhone ? '44%' : 88 },
                    ]}>
                    <AppText variant="caption" color="textSecondary">
                      Allocated
                    </AppText>
                    <AppText variant="bodyMedium" color="textSecondary" tabularNums>
                      {formatPaiseInr(row.alreadyAllocatedPaise)}
                    </AppText>
                  </View>
                  <View
                    style={[
                      styles.amountCell,
                      { minWidth: layout.isSmallPhone ? '100%' : 88 },
                    ]}>
                    <AppText variant="caption" color="textSecondary">
                      Outstanding
                    </AppText>
                    <AppText variant="bodyMedium" color="primary" tabularNums>
                      {formatPaiseInr(row.remainingDuePaise)}
                    </AppText>
                  </View>
                </View>

                <View style={styles.inputRow}>
                  <View style={styles.inputWrap}>
                    <AppInput
                      label="Allocate to This Period"
                      prefixText="₹"
                      value={row.draftInput}
                      onChangeText={(next) =>
                        onChangePeriodInput(row.period.id, next)
                      }
                      editable={!disabled}
                      placeholder="0.00"
                      keyboardType="decimal-pad"
                      errorText={row.inputError ?? undefined}
                      helperText={
                        row.inputError
                          ? undefined
                          : row.draftAmountPaise &&
                              row.draftAmountPaise > 0 &&
                              row.remainingAfterDraftPaise !== null
                            ? `Remaining due after payment: ${formatPaiseInr(row.remainingAfterDraftPaise)}`
                            : 'Leave blank to skip allocating to this period'
                      }
                    />
                  </View>
                </View>

                <View style={styles.periodActions}>
                  <AppButton
                    label="Fill Max"
                    size="sm"
                    variant="outline"
                    disabled={
                      disabled ||
                      summary.paymentAmountPaise === null ||
                      summary.paymentAmountPaise <= 0
                    }
                    onPress={() => onFillPeriod(row.period.id)}
                  />
                  {hasDraft ? (
                    <AppButton
                      label="Clear"
                      size="sm"
                      variant="ghost"
                      disabled={disabled}
                      onPress={() => onChangePeriodInput(row.period.id, '')}
                    />
                  ) : null}
                </View>
              </SurfaceCard>
            );
          })}

          {supersededPeriodCount > 0 ? (
            <AppText variant="caption" color="textMuted">
              {supersededPeriodCount} superseded billing period
              {supersededPeriodCount === 1 ? ' is' : 's are'} hidden because
              superseded periods cannot receive allocations.
            </AppText>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.md,
  },
  summaryCard: {
    gap: Spacing.md,
  },
  summaryHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  summaryItem: {
    flexGrow: 1,
    gap: Spacing.xxs,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  flex: {
    flex: 1,
  },
  toolbarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  toolbarRowStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  toolbarBtn: {
    flex: 1,
  },
  emptyPeriodsCard: {
    gap: Spacing.xs,
  },
  periodList: {
    gap: Spacing.md,
  },
  periodCard: {
    gap: Spacing.sm,
  },
  periodHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  amountsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  amountCell: {
    flexGrow: 1,
    gap: Spacing.xxs,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  inputWrap: {
    flex: 1,
  },
  periodActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
});
