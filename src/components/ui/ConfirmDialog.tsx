import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { AppButton } from './AppButton';
import { AppIcon, AppIconName } from './AppIcon';
import { AppText } from './AppText';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  icon?: AppIconName;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  icon,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { colors } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss dialog"
        onPress={onCancel}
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
          {icon ? (
            <View
              style={[
                styles.iconBadge,
                {
                  backgroundColor: destructive
                    ? colors.errorSurface
                    : colors.primarySurface,
                },
              ]}>
              <AppIcon
                name={icon}
                size="lg"
                color={destructive ? colors.error : colors.primary}
              />
            </View>
          ) : null}

          <View style={styles.textBlock}>
            <AppText variant="heading" color="textPrimary">
              {title}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {message}
            </AppText>
          </View>

          <View style={styles.actions}>
            <AppButton
              label={cancelLabel}
              variant="outline"
              onPress={onCancel}
              style={styles.actionButton}
            />
            <AppButton
              label={confirmLabel}
              variant={destructive ? 'danger' : 'primary'}
              onPress={onConfirm}
              style={styles.actionButton}
            />
          </View>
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
    maxWidth: 400,
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    padding: Spacing.xl,
    gap: Spacing.lg,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textBlock: {
    gap: Spacing.sm,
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
