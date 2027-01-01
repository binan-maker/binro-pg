import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/theme';

type SignOutConfirmModalProps = {
  visible: boolean;
  isSigningOut: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function SignOutConfirmModal({
  visible,
  isSigningOut,
  onCancel,
  onConfirm,
}: SignOutConfirmModalProps) {
  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isSigningOut) onCancel();
      }}>
      <View style={styles.backdrop}>
        <Pressable
          style={styles.scrim}
          onPress={() => {
            if (!isSigningOut) onCancel();
          }}
          accessibilityLabel="Cancel sign out"
        />
        <View style={styles.card} accessibilityRole="alert">
          <Text style={styles.title}>Log out of BinRo PG?</Text>
          <Text style={styles.message}>
            You can sign back in anytime using your Google account. Your local workspace data remains safely separated per account.
          </Text>
          <View style={styles.actions}>
            <Pressable
              onPress={onCancel}
              disabled={isSigningOut}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={({ pressed }) => [
                styles.cancelButton,
                pressed && !isSigningOut && styles.cancelPressed,
              ]}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              disabled={isSigningOut}
              accessibilityRole="button"
              accessibilityLabel="Confirm Log out"
              style={({ pressed }) => [
                styles.confirmButton,
                isSigningOut && styles.confirmDisabled,
                pressed && !isSigningOut && styles.confirmPressed,
              ]}>
              {isSigningOut ? (
                <ActivityIndicator size="small" color={Colors.light.surface} />
              ) : (
                <Text style={styles.confirmText}>Log out</Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.modal,
    padding: Spacing.four,
    gap: Spacing.two + 4,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.14,
        shadowRadius: 20,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two + 4,
    marginTop: Spacing.two,
  },
  cancelButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelPressed: {
    backgroundColor: Colors.light.background,
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  confirmButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.expenseText,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDisabled: {
    opacity: 0.72,
  },
  confirmPressed: {
    backgroundColor: Colors.light.expense,
  },
  confirmText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
});
