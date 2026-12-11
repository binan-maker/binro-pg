import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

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
import { computePeriodAllocationSummary, formatPaiseInr } from '@/features/financial';
import { formatStayLocationLabel } from '@/features/tenants/repository';
import type {
  TenantStayAvailabilityStatus,
  TenantStayRecord,
} from '@/features/tenants/types';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import {
  buildPaymentDetailRoute,
  buildRecordPaymentRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

import {
  type StayPaymentsLoadCursor,
  evaluateStayPaymentsSync,
} from '../focus-recovery';
import { usePayments } from '../payment-context-core';
import {
  formatBillingPeriodRangeLabel,
  getStayBadgeConfigForPayment,
} from '../recording-helpers';
import { PaymentSummaryCard } from './PaymentSummaryCard';

export interface StayPaymentsSectionProps {
  tenantId: string;
  tenantName: string;
  stays: readonly TenantStayRecord[];
  activeStay: TenantStayRecord | null;
  stayStatus: TenantStayAvailabilityStatus;
  canViewPayments: boolean;
  canManagePayments: boolean;
  focusNonce?: number;
  onSelectedStayChange?: (stayId: string | null) => void;
  onRefreshParent: () => void;
}

export function StayPaymentsSection({
  tenantId,
  tenantName,
  stays,
  activeStay,
  stayStatus,
  canViewPayments,
  canManagePayments,
  focusNonce = 0,
  onSelectedStayChange,
  onRefreshParent,
}: StayPaymentsSectionProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const { stayPayments, loadStayPayments } = usePayments();

  const defaultStayId = activeStay?.id ?? stays[0]?.id ?? null;
  const [selectedStayIdState, setSelectedStayIdState] = useState<string | null>(
    defaultStayId
  );

  const selectedStay =
    (selectedStayIdState
      ? stays.find((s) => s.id === selectedStayIdState)
      : undefined) ??
    activeStay ??
    stays[0] ??
    null;
  const selectedStayId = selectedStay?.id ?? null;

  const lastLoadedRef = useRef<StayPaymentsLoadCursor | null>(null);
  const prevLoadStatusRef = useRef(stayPayments.loadStatus);

  useEffect(() => {
    onSelectedStayChange?.(selectedStayId);
  }, [selectedStayId, onSelectedStayChange]);

  useEffect(() => {
    const decision = evaluateStayPaymentsSync({
      canViewPayments,
      stayStatus,
      tenantId,
      selectedStayId,
      focusNonce,
      stayPaymentsLoadStatus: stayPayments.loadStatus,
      lastLoaded: lastLoadedRef.current,
      prevLoadStatus: prevLoadStatusRef.current,
    });
    lastLoadedRef.current = decision.nextLastLoaded;
    prevLoadStatusRef.current = decision.nextPrevLoadStatus;

    if (decision.shouldLoad && selectedStayId) {
      void loadStayPayments(tenantId, selectedStayId);
    }
  }, [
    canViewPayments,
    stayStatus,
    tenantId,
    selectedStayId,
    focusNonce,
    stayPayments.loadStatus,
    loadStayPayments,
  ]);

  if (!canViewPayments) {
    return null;
  }

  const hasTransferredStay = stays.some((s) => s.status === 'transferred');
  const isLoadedForSelection =
    stayPayments.tenantId === tenantId &&
    stayPayments.stayId === selectedStayId &&
    stayPayments.loadStatus === 'ready';

  const calculatedPeriods = isLoadedForSelection
    ? stayPayments.billingPeriods.filter((bp) => bp.status === 'calculated')
    : [];

  return (
    <View style={styles.root}>
      <SectionHeader
        title="Stay Payments & Balance"
        subtitle={
          canManagePayments
            ? 'Rent collections, period allocations, and stay-scoped advances'
            : 'Read-only rent payments, allocations, and advance balances'
        }
        actionLabel={
          canManagePayments && selectedStay ? 'Record Payment' : undefined
        }
        onActionPress={
          canManagePayments && selectedStay
            ? () =>
                router.push(
                  buildRecordPaymentRoute({
                    tenantId,
                    stayId: selectedStay.id,
                  })
                )
            : undefined
        }
      />

      {!canManagePayments ? (
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <AppText variant="caption" color="textSecondary" style={styles.flex}>
              Read-only access: wardens can inspect rent payments and balances
              for {tenantName}, while recording or allocating payments is
              restricted to the active property owner.
            </AppText>
            <StatusBadge label="Read-Only" tone="info" />
          </View>
        </SurfaceCard>
      ) : null}

      {hasTransferredStay ? (
        <SurfaceCard
          style={{
            ...styles.infoBanner,
            backgroundColor: colors.infoSurface,
            borderColor: colors.infoBorder,
          }}>
          <AppIcon name="info" size="sm" color={colors.info} />
          <AppText variant="caption" color="textSecondary" style={styles.flex}>
            Payments and unallocated advances remain attached to the stay on
            which they were recorded and never auto-transfer across bed moves.
            Select a stay below to inspect its separate balance.
          </AppText>
        </SurfaceCard>
      ) : null}

      {stayStatus !== 'ready' ? (
        <LoadingState
          title="Waiting for stay details..."
          description="Confirming stay records before loading stay financial balances."
        />
      ) : stays.length === 0 ? (
        <EmptyState
          icon="payments"
          title="No Stay Payments Yet"
          description="Payments are recorded against a resident stay. Allocate a bed first before recording rent payments."
        />
      ) : (
        <>
          {stays.length > 1 ? (
            <View style={styles.staySwitcherRow}>
              {stays.map((stay) => {
                const isSelected = stay.id === selectedStayId;
                const badge = getStayBadgeConfigForPayment(stay.status);
                const shortLabel = stay.location
                  ? `Room ${stay.location.roomLabel} · ${stay.location.bedLabel}`
                  : `Stay ${formatIsoDateToIndian(stay.checkInDate)}`;

                return (
                  <AppButton
                    key={stay.id}
                    label={`${shortLabel} (${badge.label.replace(' Stay', '')})`}
                    size="sm"
                    variant={isSelected ? 'primary' : 'outline'}
                    onPress={() => setSelectedStayIdState(stay.id)}
                  />
                );
              })}
            </View>
          ) : null}

          {stayPayments.loadStatus === 'loading' ||
          stayPayments.loadStatus === 'idle' ||
          stayPayments.tenantId !== tenantId ||
          (selectedStayId !== null &&
            stayPayments.stayId !== selectedStayId &&
            stayPayments.loadStatus !== 'error') ? (
            <LoadingState
              title="Loading stay financial balance..."
              description="Fetching payments, allocations, and billing periods for this stay."
            />
          ) : stayPayments.loadStatus === 'error' ? (
            <ErrorState
              title="Could Not Load Stay Payments"
              message={
                stayPayments.loadError ??
                'Unable to fetch payments and balances for this stay right now.'
              }
              onRetry={() => {
                if (selectedStayId) {
                  void loadStayPayments(tenantId, selectedStayId);
                }
                onRefreshParent();
              }}
            />
          ) : (
            <>
              {stayPayments.financialSummary ? (
                <SurfaceCard style={styles.summaryCard}>
                  <View style={styles.rowBetween}>
                    <View style={styles.flex}>
                      <AppText variant="subheading" color="textPrimary">
                        {selectedStay?.location
                          ? formatStayLocationLabel(selectedStay.location)
                          : 'Selected Stay Balance'}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {selectedStay
                          ? `Check-in ${formatIsoDateToIndian(selectedStay.checkInDate)}${
                              selectedStay.checkOutDate
                                ? ` · Check-out ${formatIsoDateToIndian(selectedStay.checkOutDate)}`
                                : ' · Open stay'
                            }`
                          : ''}
                      </AppText>
                    </View>
                    <StatusBadge
                      label={
                        getStayBadgeConfigForPayment(
                          selectedStay?.status ?? null
                        ).label
                      }
                      tone={
                        getStayBadgeConfigForPayment(
                          selectedStay?.status ?? null
                        ).tone
                      }
                    />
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
                        { minWidth: layout.isSmallPhone ? '45%' : 110 },
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Calculated Rent
                      </AppText>
                      <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                        {formatPaiseInr(
                          stayPayments.financialSummary.calculatedRentTotalPaise
                        )}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.statCell,
                        { minWidth: layout.isSmallPhone ? '45%' : 110 },
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Allocated
                      </AppText>
                      <AppText variant="bodyMedium" color="success" tabularNums>
                        {formatPaiseInr(
                          stayPayments.financialSummary
                            .activeAllocatedToCalculatedPeriodsPaise
                        )}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.statCell,
                        { minWidth: layout.isSmallPhone ? '45%' : 110 },
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Outstanding
                      </AppText>
                      <AppText
                        variant="bodyMedium"
                        tabularNums
                        color={
                          stayPayments.financialSummary
                            .calculatedRentOutstandingPaise > 0
                            ? 'warning'
                            : 'textPrimary'
                        }>
                        {formatPaiseInr(
                          stayPayments.financialSummary
                            .calculatedRentOutstandingPaise
                        )}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.statCell,
                        { minWidth: layout.isSmallPhone ? '45%' : 110 },
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Advance Credit
                      </AppText>
                      <AppText
                        variant="bodyMedium"
                        tabularNums
                        color={
                          stayPayments.financialSummary.unallocatedAdvancePaise >
                          0
                            ? 'info'
                            : 'textPrimary'
                        }>
                        {formatPaiseInr(
                          stayPayments.financialSummary.unallocatedAdvancePaise
                        )}
                      </AppText>
                    </View>
                  </View>

                  {stayPayments.financialSummary.reversedPaymentCount > 0 ? (
                    <AppText variant="caption" color="textMuted">
                      {stayPayments.financialSummary.reversedPaymentCount}{' '}
                      reversed payment
                      {stayPayments.financialSummary.reversedPaymentCount === 1
                        ? ' is'
                        : 's are'}{' '}
                      excluded from active totals.
                    </AppText>
                  ) : null}

                  {canManagePayments && selectedStay ? (
                    <AppButton
                      label={
                        selectedStay.status === 'active'
                          ? 'Record Rent Payment'
                          : `Record Payment for ${getStayBadgeConfigForPayment(selectedStay.status).label}`
                      }
                      leadingIcon="add"
                      variant="primary"
                      size="sm"
                      onPress={() =>
                        router.push(
                          buildRecordPaymentRoute({
                            tenantId,
                            stayId: selectedStay.id,
                          })
                        )
                      }
                    />
                  ) : null}
                </SurfaceCard>
              ) : null}

              {calculatedPeriods.length > 0 ? (
                <View style={styles.subBlock}>
                  <AppText variant="label" color="textSecondary">
                    Billing Period Balances ({calculatedPeriods.length})
                  </AppText>
                  <SurfaceCard padded={false}>
                    {calculatedPeriods.map((period, idx) => {
                      const periodSummary = computePeriodAllocationSummary(
                        period,
                        stayPayments.allocations
                      );
                      const remaining = periodSummary.remainingDuePaise ?? 0;
                      const isSettled = remaining === 0;

                      return (
                        <View
                          key={period.id}
                          style={[
                            styles.periodRow,
                            idx < calculatedPeriods.length - 1 && {
                              borderBottomWidth: LayoutConstants.borderWidth,
                              borderBottomColor: colors.divider,
                            },
                          ]}>
                          <View style={styles.periodInfoCol}>
                            <AppText variant="bodyMedium" color="textPrimary">
                              {formatBillingPeriodRangeLabel(
                                period.periodStart,
                                period.periodEndExclusive
                              )}
                            </AppText>
                            <AppText variant="caption" color="textSecondary" tabularNums>
                              Due {formatIsoDateToIndian(period.dueDate)} · Rent{' '}
                              {formatPaiseInr(period.calculatedAmountPaise)} ·
                              Paid{' '}
                              {formatPaiseInr(
                                periodSummary.allocatedPaise ?? 0
                              )}
                            </AppText>
                          </View>
                          <StatusBadge
                            label={
                              isSettled
                                ? 'Paid'
                                : `Due ${formatPaiseInr(remaining)}`
                            }
                            tone={isSettled ? 'success' : 'warning'}
                          />
                        </View>
                      );
                    })}
                  </SurfaceCard>
                </View>
              ) : null}

              {stayPayments.items.length === 0 ? (
                <EmptyState
                  icon="payments"
                  title="No Payments Recorded for This Stay"
                  description={
                    canManagePayments
                      ? 'Record a rent payment, partial payment, or advance payment for this stay.'
                      : 'No rent payments have been recorded on this stay yet.'
                  }
                  actionLabel={
                    canManagePayments && selectedStay
                      ? 'Record Payment'
                      : undefined
                  }
                  onActionPress={
                    canManagePayments && selectedStay
                      ? () =>
                          router.push(
                            buildRecordPaymentRoute({
                              tenantId,
                              stayId: selectedStay.id,
                            })
                          )
                      : undefined
                  }
                />
              ) : (
                <View style={styles.subBlock}>
                  <AppText variant="label" color="textSecondary">
                    Recorded Payments ({stayPayments.items.length})
                  </AppText>
                  <View style={styles.cardStack}>
                    {stayPayments.items.map((item) => (
                      <PaymentSummaryCard
                        key={item.payment.id}
                        item={item}
                        showTenantName={false}
                        onPress={() =>
                          router.push(buildPaymentDetailRoute(item.payment.id))
                        }
                      />
                    ))}
                  </View>
                </View>
              )}
            </>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  flex: {
    flex: 1,
    minWidth: 160,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  staySwitcherRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  summaryCard: {
    gap: Spacing.md,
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
    flexGrow: 1,
    gap: Spacing.xxs,
  },
  subBlock: {
    gap: Spacing.xs,
  },
  periodRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  periodInfoCol: {
    flex: 1,
    minWidth: 160,
  },
  cardStack: {
    gap: Spacing.md,
  },
});
