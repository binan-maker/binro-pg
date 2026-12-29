import { Info, X } from 'lucide-react-native';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export type ActionNotice = {
  title: string;
  message: string;
  note?: string;
};

type ActionNoticeModalProps = {
  notice: ActionNotice | null;
  onClose: () => void;
};

export function ActionNoticeModal({ notice, onClose }: ActionNoticeModalProps) {
  return (
    <Modal
      visible={notice !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Dismiss" />
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.iconBadge}>
              <Info size={20} color={Colors.light.primary} strokeWidth={2} />
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close dialog"
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <X size={20} color={Colors.light.textSecondary} strokeWidth={2} />
            </Pressable>
          </View>

          <Text style={styles.title}>{notice?.title ?? ''}</Text>
          <Text style={styles.message}>{notice?.message ?? ''}</Text>
          {notice?.note ? <Text style={styles.note}>{notice.note}</Text> : null}

          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Got it"
            style={({ pressed }) => [styles.confirmButton, pressed && styles.pressed]}>
            <Text style={styles.confirmLabel}>Got it</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.three,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
    marginBottom: Spacing.two,
  },
  message: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.light.textSecondary,
  },
  note: {
    marginTop: Spacing.two,
    fontSize: 12.5,
    lineHeight: 18.5,
    color: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 10,
    overflow: 'hidden',
  },
  confirmButton: {
    marginTop: Spacing.four,
    minHeight: 48,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
