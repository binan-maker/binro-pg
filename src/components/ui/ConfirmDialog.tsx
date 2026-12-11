import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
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
  const layout = useResponsiveLayout();
  const stackButtons =
    layout.isSmallPhone || confirmLabel.length > 14 || cancelLabel.length > 14;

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
              maxWidth: 420,
              maxHeight: layout.height * 0.84,
              padding: layout.modalCardPadding,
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

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.textBlock}
            showsVerticalScrollIndicator={false}>
            <AppText variant="heading" color="textPrimary">
              {title}
            </AppText>
            <AppText variant="body" color="textSecondary">
              {message}
            </AppText>
          </ScrollView>

          <View
            style={[
              styles.actions,
              stackButtons ? styles.actionsStacked : styles.actionsRow,
            ]}>
            <AppButton
              label={cancelLabel}
              variant="outline"
              onPress={onCancel}
              fullWidth={stackButtons}
              style={stackButtons ? undefined : styles.actionButton}
            />
            <AppButton
              label={confirmLabel}
              variant={destructive ? 'danger' : 'primary'}
              onPress={onConfirm}
              fullWidth={stackButtons}
              style={stackButtons ? undefined : styles.actionButton}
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
  },
  dialog: {
    width: '100%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.lg,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollArea: {
    flexGrow: 0,
  },
  textBlock: {
    gap: Spacing.sm,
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
