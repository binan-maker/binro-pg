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
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import {
  REVERSAL_REASON_MAX_LENGTH,
  validateReversalReasonText,
} from '../validation';

export interface ReversalReasonDialogProps {
  visible: boolean;
  title: string;
  description: string;
  impactSummary?: string | null;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  isSubmitting?: boolean;
  submitError?: string | null;
  initialReason?: string;
  onCancel: () => void;
  onConfirm: (trimmedReason: string) => void | Promise<void>;
}

interface ReversalReasonDialogBodyProps {
  title: string;
  description: string;
  impactSummary: string | null;
  confirmLabel: string;
  cancelLabel: string;
  destructive: boolean;
  isSubmitting: boolean;
  submitError: string | null;
  initialReason: string;
  onRequestClose: () => void;
  onConfirm: (trimmedReason: string) => void | Promise<void>;
}

function ReversalReasonDialogBody({
  title,
  description,
  impactSummary,
  confirmLabel,
  cancelLabel,
  destructive,
  isSubmitting,
  submitError,
  initialReason,
  onRequestClose,
  onConfirm,
}: ReversalReasonDialogBodyProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const [reason, setReason] = useState(initialReason);
  const [hasInteracted, setHasInteracted] = useState(false);

  const trimmedLength = reason.trim().length;
  const validation = validateReversalReasonText(reason);
  const showValidationError =
    (hasInteracted || reason.length > 0) && !validation.ok;
  const canConfirm = !isSubmitting && validation.ok;
  const stackButtons =
    layout.isSmallPhone || confirmLabel.length > 14 || cancelLabel.length > 14;

  const handleConfirmPress = () => {
    if (isSubmitting) {
      return;
    }
    setHasInteracted(true);
    if (!validation.ok) {
      return;
    }
    void onConfirm(validation.reason);
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}>
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconBadge,
            {
              backgroundColor: destructive
                ? colors.errorSurface
                : colors.warningSurface,
            },
          ]}>
          <AppIcon
            name="warning"
            size="lg"
            color={destructive ? colors.error : colors.warning}
          />
        </View>
        <View style={styles.headerText}>
          <AppText variant="heading" color="textPrimary">
            {title}
          </AppText>
          <AppText variant="body" color="textSecondary">
            {description}
          </AppText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
          disabled={isSubmitting}
          onPress={onRequestClose}
          style={styles.closeBtn}>
          <AppIcon name="close" size="md" color={colors.textSecondary} />
        </Pressable>
      </View>

      {impactSummary ? (
        <View
          style={[
            styles.impactBox,
            {
              backgroundColor: colors.warningSurface,
              borderColor: colors.warningBorder,
            },
          ]}>
          <AppIcon name="info" size="sm" color={colors.warning} />
          <AppText variant="caption" color="textPrimary" style={styles.flex}>
            {impactSummary}
          </AppText>
        </View>
      ) : null}

      {submitError ? (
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
            {submitError}
          </AppText>
        </View>
      ) : null}

      <AppInput
        label="Reversal Reason"
        required
        multiline
        numberOfLines={3}
        textAlignVertical="top"
        value={reason}
        onChangeText={(next) => {
          setReason(next);
          if (!hasInteracted) {
            setHasInteracted(true);
          }
        }}
        onBlur={() => setHasInteracted(true)}
        editable={!isSubmitting}
        maxLength={REVERSAL_REASON_MAX_LENGTH + 50}
        placeholder="Explain why this entry is being reversed (e.g., wrong billing period or bounced UPI transfer)"
        errorText={showValidationError && !validation.ok ? validation.error : undefined}
        helperText={
          showValidationError && !validation.ok
            ? undefined
            : `${trimmedLength}/${REVERSAL_REASON_MAX_LENGTH} characters (audit-logged)`
        }
      />

      <View
        style={[
          styles.actions,
          stackButtons ? styles.actionsStacked : styles.actionsRow,
        ]}>
        <AppButton
          label={cancelLabel}
          variant="outline"
          disabled={isSubmitting}
          onPress={onRequestClose}
          fullWidth={stackButtons}
          style={stackButtons ? undefined : styles.actionButton}
        />
        <AppButton
          label={isSubmitting ? 'Reversing...' : confirmLabel}
          variant={destructive ? 'danger' : 'primary'}
          loading={isSubmitting}
          disabled={!canConfirm}
          onPress={handleConfirmPress}
          fullWidth={stackButtons}
          style={stackButtons ? undefined : styles.actionButton}
        />
      </View>
    </ScrollView>
  );
}

export function ReversalReasonDialog({
  visible,
  title,
  description,
  impactSummary = null,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = true,
  isSubmitting = false,
  submitError = null,
  initialReason = '',
  onCancel,
  onConfirm,
}: ReversalReasonDialogProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();

  const handleRequestClose = () => {
    if (isSubmitting) {
      return;
    }
    onCancel();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleRequestClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss reversal dialog"
          onPress={handleRequestClose}
          style={[
            styles.backdrop,
            {
              backgroundColor: colors.overlayBackdrop,
              padding: layout.modalBackdropPadding,
            },
          ]}>
          <Pressable
            onPress={(event) => event.stopPropagation()}
            style={[
              styles.dialog,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                maxWidth: layout.modalMaxWidth,
                padding: layout.modalCardPadding,
              },
            ]}>
            {visible ? (
              <ReversalReasonDialogBody
                title={title}
                description={description}
                impactSummary={impactSummary}
                confirmLabel={confirmLabel}
                cancelLabel={cancelLabel}
                destructive={destructive}
                isSubmitting={isSubmitting}
                submitError={submitError}
                initialReason={initialReason}
                onRequestClose={handleRequestClose}
                onConfirm={onConfirm}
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
    gap: Spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.md,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  headerText: {
    flex: 1,
    gap: Spacing.xs,
  },
  closeBtn: {
    padding: Spacing.xs,
  },
  impactBox: {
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
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  actionsStacked: {
    flexDirection: 'column-reverse',
  },
  actionButton: {
    flex: 1,
  },
});
