import { Pressable, StyleSheet, View } from 'react-native';

import {
  AppIcon,
  AppText,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { formatPaiseInr } from '@/features/financial';
import { useTheme } from '@/hooks/use-theme';
import { formatIsoDateToIndian } from '@/utils/format';

import {
  getPaymentStatusBadge,
  getStayBadgeConfigForPayment,
} from '../recording-helpers';
import type { PaymentSummaryCardItem } from '../types';

export interface PaymentSummaryCardProps {
  item: PaymentSummaryCardItem;
  showTenantName?: boolean;
  showStayStatus?: boolean;
  onPress?: () => void;
}

export function PaymentSummaryCard({
  item,
  showTenantName = true,
  showStayStatus = false,
  onPress,
}: PaymentSummaryCardProps) {
  const { colors } = useTheme();
  const { payment, allocationSummary } = item;
  const statusBadge = getPaymentStatusBadge(payment.status);
  const stayBadge = getStayBadgeConfigForPayment(item.stayStatus);

  const isPosted = payment.status === 'posted';
  const hasAdvance = isPosted && allocationSummary.unallocatedPaise > 0;
  const activeAllocCount = allocationSummary.activeAllocationCount;

  const content = (
    <SurfaceCard
      style={
        isPosted && hasAdvance
          ? { ...styles.card, borderColor: colors.infoBorder }
          : styles.card
      }>
      <View style={styles.topRow}>
        <View style={styles.titleBlock}>
          {showTenantName ? (
            <AppText variant="subheading" color="textPrimary">
              {item.tenantName}
            </AppText>
          ) : (
            <AppText variant="subheading" color="textPrimary">
              {formatIsoDateToIndian(payment.paymentDate)} · {item.methodLabel}
            </AppText>
          )}
          <AppText variant="caption" color="textSecondary">
            {showTenantName
              ? `${formatIsoDateToIndian(payment.paymentDate)} · ${item.methodLabel}`
              : item.stayCheckInDate
                ? `Stay from ${formatIsoDateToIndian(item.stayCheckInDate)}`
                : 'Recorded rent payment'}
            {payment.reference ? ` · Ref: ${payment.reference}` : ''}
          </AppText>
        </View>

        <View style={styles.rightCol}>
          <AppText
            variant="subheading"
            color={isPosted ? 'primary' : 'textSecondary'}
            tabularNums>
            {formatPaiseInr(payment.amountPaise)}
          </AppText>
          <StatusBadge label={statusBadge.label} tone={statusBadge.tone} />
        </View>
      </View>

      <View
        style={[
          styles.summaryBox,
          {
            backgroundColor: colors.surfaceSubtle,
            borderColor: colors.border,
          },
        ]}>
        {isPosted ? (
          <View style={styles.summaryRow}>
            <View style={styles.summaryStat}>
              <AppText variant="caption" color="textSecondary">
                Allocated
              </AppText>
              <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                {formatPaiseInr(allocationSummary.activeAllocatedPaise)}
                {activeAllocCount > 0
                  ? ` (${activeAllocCount} period${activeAllocCount === 1 ? '' : 's'})`
                  : ''}
              </AppText>
            </View>
            <View style={styles.summaryStatRight}>
              <AppText variant="caption" color="textSecondary">
                {hasAdvance ? 'Advance / Unallocated' : 'Allocation Status'}
              </AppText>
              {hasAdvance ? (
                <StatusBadge
                  label={`Advance ${formatPaiseInr(allocationSummary.unallocatedPaise)}`}
                  tone="info"
                />
              ) : (
                <StatusBadge label="Fully Allocated" tone="success" />
              )}
            </View>
          </View>
        ) : (
          <View style={styles.reversedInfo}>
            <AppText variant="caption" color="warning">
              Reversed
              {payment.reversalReason ? ` · ${payment.reversalReason}` : ''}
            </AppText>
            {item.supersedingPaymentId ? (
              <AppText variant="caption" color="textSecondary">
                Replaced by a newer payment record.
              </AppText>
            ) : null}
          </View>
        )}
      </View>

      <View style={styles.footerRow}>
        <View style={styles.badgesRow}>
          {showStayStatus && item.stayStatus ? (
            <StatusBadge label={stayBadge.label} tone={stayBadge.tone} />
          ) : null}
          {!item.methodIsActive ? (
            <StatusBadge label="Inactive Method" tone="neutral" />
          ) : null}
        </View>

        {onPress ? (
          <View style={styles.inspectLink}>
            <AppText variant="caption" color="primary">
              Inspect Details
            </AppText>
            <AppIcon name="chevronRight" size="sm" color={colors.primary} />
          </View>
        ) : null}
      </View>
    </SurfaceCard>
  );

  if (!onPress) {
    return content;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Inspect payment of ${formatPaiseInr(payment.amountPaise)} for ${item.tenantName}`}
      onPress={onPress}
      style={({ pressed }) => [pressed && styles.pressed]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.sm,
  },
  pressed: {
    opacity: 0.9,
  },
  topRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  titleBlock: {
    flex: 1,
    minWidth: 160,
    gap: Spacing.xxs,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: Spacing.xs,
    flexShrink: 0,
  },
  summaryBox: {
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  summaryStat: {
    flex: 1,
    minWidth: 130,
    gap: Spacing.xxs,
  },
  summaryStatRight: {
    alignItems: 'flex-end',
    gap: Spacing.xxs,
  },
  reversedInfo: {
    gap: Spacing.xxs,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  inspectLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xxs,
  },
});
