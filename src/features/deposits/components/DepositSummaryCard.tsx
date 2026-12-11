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
import type { SemanticTone } from '@/types/common';
import { formatIsoDateToIndian } from '@/utils/format';

import type { PropertyDepositCardItem, SecurityDepositStatus } from '../types';

export function getDepositStatusBadge(status: SecurityDepositStatus): {
  label: string;
  tone: SemanticTone;
} {
  return status === 'settled'
    ? { label: 'Settled', tone: 'neutral' }
    : { label: 'Open', tone: 'success' };
}

export interface DepositSummaryCardProps {
  item: PropertyDepositCardItem;
  bedLabel?: string | null;
  onPress?: () => void;
}

export function DepositSummaryCard({
  item,
  bedLabel,
  onPress,
}: DepositSummaryCardProps) {
  const { colors } = useTheme();
  const { deposit, tenantName, stay, balance } = item;
  const badge = getDepositStatusBadge(deposit.status);

  const stayStatusLabel = stay
    ? stay.status === 'active'
      ? 'Active stay'
      : stay.status === 'transferred'
        ? 'Transferred stay'
        : 'Vacated stay'
    : 'Stay record';

  const cardBody = (
    <SurfaceCard style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <View style={styles.nameRow}>
            <AppText variant="subheading" color="textPrimary">
              {tenantName}
            </AppText>
            {item.tenantStatus === 'archived' ? (
              <StatusBadge label="Archived Resident" tone="neutral" />
            ) : null}
          </View>
          <AppText variant="caption" color="textSecondary">
            {bedLabel ? `${bedLabel} · ` : ''}
            {stayStatusLabel}
            {stay ? ` (since ${formatIsoDateToIndian(stay.checkInDate)})` : ''}
          </AppText>
        </View>
        <StatusBadge label={badge.label} tone={badge.tone} />
      </View>

      <View style={[styles.divider, { borderTopColor: colors.divider }]} />

      <View style={styles.metricsGrid}>
        <View style={styles.metricCell}>
          <AppText variant="caption" color="textMuted">
            Held Balance
          </AppText>
          <AppText
            variant="heading"
            tabularNums
            color={balance.heldBalancePaise > 0 ? 'primary' : 'textPrimary'}>
            {formatPaiseInr(balance.heldBalancePaise)}
          </AppText>
        </View>
        <View style={styles.metricCell}>
          <AppText variant="caption" color="textMuted">
            Expected
          </AppText>
          <AppText variant="bodyMedium" color="textPrimary" tabularNums>
            {deposit.expectedAmountPaise !== null
              ? formatPaiseInr(deposit.expectedAmountPaise)
              : 'Not set'}
          </AppText>
        </View>
        <View style={styles.metricCell}>
          <AppText variant="caption" color="textMuted">
            Received
          </AppText>
          <AppText variant="bodyMedium" color="success" tabularNums>
            {formatPaiseInr(balance.receiptTotalPaise)}
          </AppText>
        </View>
        <View style={styles.metricCell}>
          <AppText variant="caption" color="textMuted">
            Deducted / Refunded
          </AppText>
          <AppText variant="bodyMedium" color="textSecondary" tabularNums>
            {formatPaiseInr(
              balance.deductionTotalPaise + balance.refundTotalPaise
            )}
          </AppText>
        </View>
      </View>

      {deposit.status === 'open' && balance.heldBalancePaise === 0 ? (
        <View
          style={[
            styles.hintRow,
            {
              backgroundColor: colors.infoSurface,
              borderColor: colors.infoBorder,
            },
          ]}>
          <AppIcon name="info" size="sm" color={colors.info} />
          <AppText variant="caption" color="textSecondary" style={styles.flex}>
            {balance.receiptTotalPaise === 0
              ? 'No receipts recorded yet, or ₹0 held balance — ready for receipts or settlement.'
              : 'Held balance is ₹0 — ready to settle this security deposit.'}
          </AppText>
        </View>
      ) : null}

      {onPress ? (
        <View style={[styles.linkRow, { borderTopColor: colors.divider }]}>
          <AppText variant="label" color="primary">
            View Deposit & Transactions
          </AppText>
          <AppIcon name="chevronRight" size="sm" color={colors.primary} />
        </View>
      ) : null}
    </SurfaceCard>
  );

  if (!onPress) {
    return cardBody;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Security deposit for ${tenantName}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pressable,
        pressed && styles.pressed,
      ]}>
      {cardBody}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressable: {
    borderRadius: Radii.lg,
  },
  pressed: {
    opacity: 0.88,
  },
  card: {
    gap: Spacing.sm,
  },
  headerRow: {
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
  nameRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  divider: {
    borderTopWidth: LayoutConstants.borderWidth,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
  },
  metricCell: {
    minWidth: '42%',
    flex: 1,
    gap: Spacing.xxs,
  },
  hintRow: {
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
  linkRow: {
    borderTopWidth: LayoutConstants.borderWidth,
    paddingTop: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
