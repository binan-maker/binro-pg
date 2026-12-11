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
import { formatPaiseForInput, formatPaiseInr } from '@/features/financial';
import { PaymentDateField } from '@/features/payments/components/PaymentDateField';
import type { PaymentMethodRecord } from '@/features/payments/types';
import { getTodayIndianIsoDate } from '@/features/stays/dates';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import type { SecurityDepositTransactionType } from '../types';
import {
  DEPOSIT_REASON_MAX_LENGTH,
  DEPOSIT_REFERENCE_MAX_LENGTH,
  validateRecordDepositDeductionInput,
  validateRecordDepositReceiptInput,
  validateRecordDepositRefundInput,
} from '../validation';

export interface DepositTransactionModalProps {
  visible: boolean;
  mode: SecurityDepositTransactionType;
  depositId: string;
  tenantName: string;
  heldBalancePaise: number;
  remainingToCollectPaise: number | null;
  methods: readonly PaymentMethodRecord[];
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onSubmitReceipt: (params: {
    depositId: string;
    transactionDate: string;
    amountRupeesInput: string;
    paymentMethodCode: string;
    reference: string;
    reason: string;
  }) => Promise<void>;
  onSubmitDeduction: (params: {
    depositId: string;
    transactionDate: string;
    amountRupeesInput: string;
    reason: string;
  }) => Promise<void>;
  onSubmitRefund: (params: {
    depositId: string;
    transactionDate: string;
    amountRupeesInput: string;
    paymentMethodCode: string;
    reference: string;
    reason: string;
  }) => Promise<void>;
}

function ModalBody({
  mode,
  depositId,
  tenantName,
  heldBalancePaise,
  remainingToCollectPaise,
  methods,
  isSubmitting,
  submitError,
  onClose,
  onSubmitReceipt,
  onSubmitDeduction,
  onSubmitRefund,
}: Omit<DepositTransactionModalProps, 'visible'>) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const activeMethods = methods.filter((m) => m.isActive);
  const defaultMethodCode = activeMethods[0]?.code ?? '';

  const initialAmount =
    mode === 'receipt' && remainingToCollectPaise && remainingToCollectPaise > 0
      ? formatPaiseForInput(remainingToCollectPaise)
      : mode === 'refund' && heldBalancePaise > 0
        ? formatPaiseForInput(heldBalancePaise)
        : '';

  const [transactionDate, setTransactionDate] = useState(
    getTodayIndianIsoDate()
  );
  const [amountInput, setAmountInput] = useState(initialAmount);
  const [methodCode, setMethodCode] = useState(defaultMethodCode);
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const selectedMethod =
    methods.find((m) => m.code === methodCode) ?? activeMethods[0] ?? null;

  const title =
    mode === 'receipt'
      ? 'Record Deposit Receipt'
      : mode === 'deduction'
        ? 'Record Deposit Deduction'
        : 'Record Deposit Refund';

  const subtitle =
    mode === 'receipt'
      ? `Log security deposit collected from ${tenantName}.`
      : mode === 'deduction'
        ? `Deduct damages or unpaid dues from ${tenantName}'s held deposit (${formatPaiseInr(heldBalancePaise)} held).`
        : `Refund deposit funds back to ${tenantName} (${formatPaiseInr(heldBalancePaise)} held).`;

  const handleSubmit = () => {
    if (isSubmitting) {
      return;
    }
    setLocalError(null);

    if (mode === 'receipt') {
      const check = validateRecordDepositReceiptInput(
        {
          depositId,
          transactionDate,
          amountRupeesInput: amountInput,
          paymentMethodCode: selectedMethod?.code ?? methodCode,
          reference,
          reason,
        },
        { methods, depositStatus: 'open' }
      );
      if (!check.ok) {
        setLocalError(check.error);
        return;
      }
      void onSubmitReceipt({
        depositId,
        transactionDate: check.value.transactionDate,
        amountRupeesInput: amountInput,
        paymentMethodCode: check.value.paymentMethodCode,
        reference: check.value.reference ?? '',
        reason: check.value.reason ?? '',
      });
      return;
    }

    if (mode === 'deduction') {
      const check = validateRecordDepositDeductionInput(
        {
          depositId,
          transactionDate,
          amountRupeesInput: amountInput,
          reason,
        },
        { depositStatus: 'open', heldBalancePaise }
      );
      if (!check.ok) {
        setLocalError(check.error);
        return;
      }
      void onSubmitDeduction({
        depositId,
        transactionDate: check.value.transactionDate,
        amountRupeesInput: amountInput,
        reason: check.value.reason,
      });
      return;
    }

    const check = validateRecordDepositRefundInput(
      {
        depositId,
        transactionDate,
        amountRupeesInput: amountInput,
        paymentMethodCode: selectedMethod?.code ?? methodCode,
        reference,
        reason,
      },
      { methods, depositStatus: 'open', heldBalancePaise }
    );
    if (!check.ok) {
      setLocalError(check.error);
      return;
    }
    void onSubmitRefund({
      depositId,
      transactionDate: check.value.transactionDate,
      amountRupeesInput: amountInput,
      paymentMethodCode: check.value.paymentMethodCode,
      reference: check.value.reference ?? '',
      reason: check.value.reason ?? '',
    });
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
            {title}
          </AppText>
          <AppText variant="caption" color="textSecondary">
            {subtitle}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
          disabled={isSubmitting}
          onPress={onClose}
          style={styles.closeBtn}>
          <AppIcon name="close" size="md" color={colors.textSecondary} />
        </Pressable>
      </View>

      {mode !== 'receipt' ? (
        <View
          style={[
            styles.infoBox,
            {
              backgroundColor: colors.warningSurface,
              borderColor: colors.warningBorder,
            },
          ]}>
          <AppIcon name="info" size="sm" color={colors.warning} />
          <AppText variant="caption" color="textPrimary" style={styles.flex}>
            Current held balance: {formatPaiseInr(heldBalancePaise)}.{' '}
            {mode === 'deduction'
              ? 'Deductions require a clear reason and are non-idempotent — never tap twice if connection drops.'
              : 'Refunds cannot exceed the held balance and are non-idempotent — inspect history before retrying if connection drops.'}
          </AppText>
        </View>
      ) : null}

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

      <PaymentDateField
        label="Transaction Date (IST)"
        value={transactionDate}
        onChangeText={setTransactionDate}
        editable={!isSubmitting}
      />

      <AppInput
        label="Amount (₹ INR)"
        required
        keyboardType="decimal-pad"
        value={amountInput}
        onChangeText={setAmountInput}
        editable={!isSubmitting}
        placeholder="e.g. 5000 or 2500.50"
        helperText={
          mode === 'refund' && heldBalancePaise > 0
            ? `Max refundable right now: ${formatPaiseInr(heldBalancePaise)}`
            : mode === 'deduction' && heldBalancePaise > 0
              ? `Max deductible right now: ${formatPaiseInr(heldBalancePaise)}`
              : undefined
        }
      />

      {mode !== 'deduction' ? (
        <>
          <View style={styles.methodSection}>
            <AppText variant="label" color="textPrimary">
              Payment Method *
            </AppText>
            <View style={styles.methodGrid}>
              {activeMethods.map((m) => (
                <AppButton
                  key={m.code}
                  label={m.label}
                  size="sm"
                  variant={
                    (selectedMethod?.code ?? methodCode) === m.code
                      ? 'primary'
                      : 'outline'
                  }
                  disabled={isSubmitting}
                  onPress={() => setMethodCode(m.code)}
                />
              ))}
            </View>
          </View>

          <AppInput
            label={
              selectedMethod?.requiresReference
                ? 'Reference / Transaction ID'
                : 'Reference (Optional)'
            }
            required={Boolean(selectedMethod?.requiresReference)}
            value={reference}
            onChangeText={setReference}
            editable={!isSubmitting}
            maxLength={DEPOSIT_REFERENCE_MAX_LENGTH}
            placeholder={
              selectedMethod?.requiresReference
                ? 'Required for this payment method'
                : 'Optional receipt or transfer reference'
            }
          />
        </>
      ) : null}

      <AppInput
        label={mode === 'deduction' ? 'Deduction Reason' : 'Notes (Optional)'}
        required={mode === 'deduction'}
        multiline
        numberOfLines={3}
        textAlignVertical="top"
        value={reason}
        onChangeText={setReason}
        editable={!isSubmitting}
        maxLength={DEPOSIT_REASON_MAX_LENGTH}
        placeholder={
          mode === 'deduction'
            ? 'Explain the deduction (e.g., Pending electricity bill or room key replacement)'
            : 'Optional notes for this deposit entry'
        }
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
          label={
            isSubmitting
              ? 'Saving...'
              : mode === 'receipt'
                ? 'Save Receipt'
                : mode === 'deduction'
                  ? 'Save Deduction'
                  : 'Save Refund'
          }
          variant="primary"
          loading={isSubmitting}
          disabled={isSubmitting || (mode !== 'deduction' && activeMethods.length === 0)}
          onPress={handleSubmit}
          fullWidth={layout.isSmallPhone}
          style={layout.isSmallPhone ? undefined : styles.actionBtn}
        />
      </View>
    </ScrollView>
  );
}

export function DepositTransactionModal(props: DepositTransactionModalProps) {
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
          accessibilityLabel="Dismiss dialog"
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
              <ModalBody
                mode={props.mode}
                depositId={props.depositId}
                tenantName={props.tenantName}
                heldBalancePaise={props.heldBalancePaise}
                remainingToCollectPaise={props.remainingToCollectPaise}
                methods={props.methods}
                isSubmitting={props.isSubmitting}
                submitError={props.submitError}
                onClose={handleRequestClose}
                onSubmitReceipt={props.onSubmitReceipt}
                onSubmitDeduction={props.onSubmitDeduction}
                onSubmitRefund={props.onSubmitRefund}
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
    maxHeight: '92%',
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
  infoBox: {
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
  methodSection: {
    gap: Spacing.xs,
  },
  methodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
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
