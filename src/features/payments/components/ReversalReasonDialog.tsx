import { useState } from 'react';
import {
  Modal,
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
  const [reason, setReason] = useState(initialReason);
  const [hasInteracted, setHasInteracted] = useState(false);

  const trimmedLength = reason.trim().length;
  const validation = validateReversalReasonText(reason);
  const showValidationError =
    (hasInteracted || reason.length > 0) && !validation.ok;
  const canConfirm = !isSubmitting && validation.ok;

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

      <View style={styles.actions}>
        <AppButton
          label={cancelLabel}
          variant="outline"
          disabled={isSubmitting}
          onPress={onRequestClose}
          style={styles.actionButton}
        />
        <AppButton
          label={isSubmitting ? 'Reversing...' : confirmLabel}
          variant={destructive ? 'danger' : 'primary'}
          loading={isSubmitting}
          disabled={!canConfirm}
          onPress={handleConfirmPress}
          style={styles.actionButton}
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
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss reversal dialog"
        onPress={handleRequestClose}
        style={[styles.backdrop, { backgroundColor: colors.overlayBackdrop }]}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[
            styles.dialog,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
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
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    padding: Spacing.xl,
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
  },
  headerText: {
    flex: 1,
    gap: Spacing.xs,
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
    flexDirection: 'row',
    gap: Spacing.md,
    justifyContent: 'flex-end',
  },
  actionButton: {
    flex: 1,
  },
});
