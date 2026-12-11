import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { formatPaiseInr } from '@/features/financial';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import type { DepositBalanceSummary } from '../types';
import {
  DEPOSIT_SETTLEMENT_NOTES_MAX_LENGTH,
  validateSettleDepositInput,
} from '../validation';

export interface SettleDepositModalProps {
  visible: boolean;
  depositId: string;
  tenantName: string;
  balance: DepositBalanceSummary;
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onConfirmSettle: (params: {
    depositId: string;
    settlementNotes: string | null;
  }) => Promise<void>;
}

function SettleModalBody({
  depositId,
  tenantName,
  balance,
  isSubmitting,
  submitError,
  onClose,
  onConfirmSettle,
}: Omit<SettleDepositModalProps, 'visible'>) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const [notes, setNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleConfirm = () => {
    if (isSubmitting) {
      return;
    }
    setLocalError(null);
    const check = validateSettleDepositInput(
      { depositId, settlementNotes: notes },
      { depositStatus: balance.status, heldBalancePaise: balance.heldBalancePaise }
    );
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }
    void onConfirmSettle(check.value);
  };

  const displayError = localError ?? submitError;

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <AppText variant="heading" color="textPrimary">
            Settle Security Deposit
          </AppText>
          <AppText variant="caption" color="textSecondary">
            Close out {tenantName}&apos;s security deposit permanently.
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close settlement dialog"
          disabled={isSubmitting}
          onPress={onClose}
          style={styles.closeBtn}>
          <AppIcon name="close" size="md" color={colors.textSecondary} />
        </Pressable>
      </View>

      <View
        style={[
          styles.summaryBox,
          {
            backgroundColor: colors.surfaceSubtle,
            borderColor: colors.border,
          },
        ]}>
        <View style={styles.summaryRow}>
          <AppText variant="caption" color="textMuted">
            Total Received
          </AppText>
          <AppText variant="bodyMedium" color="success" tabularNums>
            {formatPaiseInr(balance.receiptTotalPaise)}
          </AppText>
        </View>
        <View style={styles.summaryRow}>
          <AppText variant="caption" color="textMuted">
            Total Deducted
          </AppText>
          <AppText variant="bodyMedium" color="textPrimary" tabularNums>
            {formatPaiseInr(balance.deductionTotalPaise)}
          </AppText>
        </View>
        <View style={styles.summaryRow}>
          <AppText variant="caption" color="textMuted">
            Total Refunded
          </AppText>
          <AppText variant="bodyMedium" color="textPrimary" tabularNums>
            {formatPaiseInr(balance.refundTotalPaise)}
          </AppText>
        </View>
        <View style={[styles.divider, { borderTopColor: colors.divider }]} />
        <View style={styles.summaryRow}>
          <AppText variant="label" color="textPrimary">
            Held Balance
          </AppText>
          <AppText
            variant="heading"
            color={balance.heldBalancePaise === 0 ? 'success' : 'error'}
            tabularNums>
            {formatPaiseInr(balance.heldBalancePaise)}
          </AppText>
        </View>
      </View>

      <View
        style={[
          styles.warningBox,
          {
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          },
        ]}>
        <AppIcon name="warning" size="sm" color={colors.warning} />
        <AppText variant="caption" color="textPrimary" style={styles.flex}>
          Settling is final and permanent. Once settled, no new receipts,
          deductions, refunds, or reversals can be recorded on this deposit.
        </AppText>
      </View>

      {displayError ? (
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: colors.errorSurface,
              borderColor: colors.errorBorder,
            },
          ]}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <AppText variant="caption" color="error" style={styles.flex}>
            {displayError}
          </AppText>
        </View>
      ) : null}

      <AppInput
        label="Settlement Notes (Optional)"
        multiline
        numberOfLines={3}
        textAlignVertical="top"
        value={notes}
        onChangeText={setNotes}
        editable={!isSubmitting}
        maxLength={DEPOSIT_SETTLEMENT_NOTES_MAX_LENGTH}
        placeholder="Optional closing notes (e.g., Full deposit refunded via UPI upon key handover)"
      />

      <View
        style={[
          styles.actions,
          layout.isSmallPhone ? styles.actionsStacked : styles.actionsRow,
        ]}>
        <AppButton
          label="Cancel"
          variant="outline"
          disabled={isSubmitting}
          onPress={onClose}
          fullWidth={layout.isSmallPhone}
          style={layout.isSmallPhone ? undefined : styles.actionBtn}
        />
        <AppButton
          label={isSubmitting ? 'Settling...' : 'Confirm Settlement'}
          variant="primary"
          loading={isSubmitting}
          disabled={isSubmitting || !balance.canSettle}
          onPress={handleConfirm}
          fullWidth={layout.isSmallPhone}
          style={layout.isSmallPhone ? undefined : styles.actionBtn}
        />
      </View>
    </ScrollView>
  );
}

export function SettleDepositModal(props: SettleDepositModalProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const handleRequestClose = () => {
    if (!props.isSubmitting) {
      props.onClose();
    }
  };

  return (
    <Modal
      visible={props.visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleRequestClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss settlement dialog"
          onPress={handleRequestClose}
          style={[
            styles.backdrop,
            {
              backgroundColor: colors.overlayBackdrop,
              padding: layout.modalBackdropPadding,
            },
          ]}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.dialog,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                maxWidth: layout.modalMaxWidth,
                padding: layout.modalCardPadding,
              },
            ]}>
            {props.visible ? (
              <SettleModalBody
                depositId={props.depositId}
                tenantName={props.tenantName}
                balance={props.balance}
                isSubmitting={props.isSubmitting}
                submitError={props.submitError}
                onClose={handleRequestClose}
                onConfirmSettle={props.onConfirmSettle}
              />
            ) : null}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  keyboardWrap: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dialog: {
    width: '100%',
    maxHeight: '90%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
  },
  scrollContent: {
    gap: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  headerText: {
    flex: 1,
    gap: Spacing.xxs,
  },
  closeBtn: {
    padding: Spacing.xs,
  },
  summaryBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  divider: {
    borderTopWidth: LayoutConstants.borderWidth,
    marginVertical: Spacing.xxs,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  flex: {
    flex: 1,
  },
  actions: {
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  actionsStacked: {
    flexDirection: 'column-reverse',
  },
  actionBtn: {
    flex: 1,
  },
});
