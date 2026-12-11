import { StyleSheet, View } from 'react-native';

import {
  AppButton,
  AppText,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { formatPaiseInr } from '@/features/financial';
import type { PaymentMethodRecord } from '@/features/payments/types';
import { useTheme } from '@/hooks/use-theme';
import type { SemanticTone } from '@/types/common';
import { formatIsoDateToIndian } from '@/utils/format';

import type {
  PersistedDepositTransaction,
  SecurityDepositStatus,
  SecurityDepositTransactionType,
} from '../types';

export function getDepositTransactionTypeBadge(
  type: SecurityDepositTransactionType
): { label: string; tone: SemanticTone } {
  switch (type) {
    case 'receipt':
      return { label: 'Receipt', tone: 'success' };
    case 'deduction':
      return { label: 'Deduction', tone: 'warning' };
    case 'refund':
      return { label: 'Refund', tone: 'info' };
  }
}

export interface DepositTransactionRowProps {
  transaction: PersistedDepositTransaction;
  depositStatus: SecurityDepositStatus;
  heldBalancePaise: number;
  methodsByCode: Record<string, PaymentMethodRecord>;
  canManageDeposits: boolean;
  isMutating?: boolean;
  onPressReverse?: (transaction: PersistedDepositTransaction) => void;
}

export function DepositTransactionRow({
  transaction,
  depositStatus,
  heldBalancePaise,
  methodsByCode,
  canManageDeposits,
  isMutating = false,
  onPressReverse,
}: DepositTransactionRowProps) {
  const { colors } = useTheme();
  const typeBadge = getDepositTransactionTypeBadge(transaction.transactionType);
  const isReversed = transaction.status === 'reversed';
  const methodLabel = transaction.paymentMethodCode
    ? methodsByCode[transaction.paymentMethodCode]?.label ??
      transaction.paymentMethodCode.toUpperCase()
    : null;

  const receiptReversalWouldDropBelowZero =
    transaction.transactionType === 'receipt' &&
    transaction.status === 'posted' &&
    heldBalancePaise - transaction.amountPaise < 0;

  const showReverseAction =
    canManageDeposits &&
    depositStatus === 'open' &&
    transaction.status === 'posted' &&
    Boolean(onPressReverse);

  const amountPrefix =
    transaction.transactionType === 'receipt' ? '+' : '-';

  return (
    <SurfaceCard style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.badgeRow}>
          <StatusBadge label={typeBadge.label} tone={typeBadge.tone} />
          <StatusBadge
            label={isReversed ? 'Reversed' : 'Posted'}
            tone={isReversed ? 'warning' : 'neutral'}
          />
        </View>
        <AppText
          variant="heading"
          tabularNums
          color={
            isReversed
              ? 'textMuted'
              : transaction.transactionType === 'receipt'
                ? 'success'
                : 'textPrimary'
          }>
          {amountPrefix}
          {formatPaiseInr(transaction.amountPaise)}
        </AppText>
      </View>

      <View style={styles.metaList}>
        <View style={styles.metaRow}>
          <AppText variant="caption" color="textMuted">
            Transaction Date (IST)
          </AppText>
          <AppText variant="caption" color="textSecondary">
            {formatIsoDateToIndian(transaction.transactionDate)}
          </AppText>
        </View>

        {methodLabel ? (
          <View style={styles.metaRow}>
            <AppText variant="caption" color="textMuted">
              Payment Method
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {methodLabel}
            </AppText>
          </View>
        ) : null}

        {transaction.reference ? (
          <View style={styles.metaRow}>
            <AppText variant="caption" color="textMuted">
              Reference
            </AppText>
            <AppText
              variant="caption"
              color="textSecondary"
              style={styles.metaValue}>
              {transaction.reference}
            </AppText>
          </View>
        ) : null}

        {transaction.reason ? (
          <View style={styles.metaRow}>
            <AppText variant="caption" color="textMuted">
              {transaction.transactionType === 'deduction' ? 'Reason' : 'Notes'}
            </AppText>
            <AppText
              variant="caption"
              color="textSecondary"
              style={styles.metaValue}>
              {transaction.reason}
            </AppText>
          </View>
        ) : null}
      </View>

      {isReversed && transaction.reversalReason ? (
        <View
          style={[
            styles.reversalBox,
            {
              backgroundColor: colors.warningSurface,
              borderColor: colors.warningBorder,
            },
          ]}>
          <AppText variant="caption" color="warning">
            Reversed: {transaction.reversalReason}
          </AppText>
        </View>
      ) : null}

      {showReverseAction ? (
        <View style={[styles.footerRow, { borderTopColor: colors.divider }]}>
          {receiptReversalWouldDropBelowZero ? (
            <AppText variant="caption" color="textMuted" style={styles.flex}>
              Reversing this receipt is blocked until deductions or refunds are
              reversed first (held balance cannot drop below ₹0).
            </AppText>
          ) : (
            <View style={styles.flex} />
          )}
          <AppButton
            label="Reverse Entry"
            size="sm"
            variant="outline"
            disabled={isMutating || receiptReversalWouldDropBelowZero}
            onPress={() => onPressReverse?.(transaction)}
          />
        </View>
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  metaList: {
    gap: Spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  metaValue: {
    flex: 1,
    minWidth: 130,
    textAlign: 'right',
  },
  reversalBox: {
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  footerRow: {
    borderTopWidth: LayoutConstants.borderWidth,
    paddingTop: Spacing.sm,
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
});
