import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Radius, Spacing } from '@/constants/theme';
import type { BookingRecord } from '@/types/bookings';

type CancelBookingSheetProps = {
  visible: boolean;
  booking: BookingRecord | null;
  onKeep: () => void;
  onConfirmCancel: (reason: string | undefined) => void;
};

export function CancelBookingSheet({
  visible,
  booking,
  onKeep,
  onConfirmCancel,
}: CancelBookingSheetProps) {
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (visible) {
      setReason('');
      setIsSubmitting(false);
      submittingRef.current = false;
    }
  }, [visible, booking?.id]);

  const handleKeep = () => {
    Keyboard.dismiss();
    if (submittingRef.current) return;
    onKeep();
  };

  const handleConfirm = () => {
    Keyboard.dismiss();
    if (!booking || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    onConfirmCancel(reason.trim() || undefined);
  };

  return (
    <SheetOverlayModal
      visible={visible && booking !== null}
      onRequestClose={handleKeep}
      backdropAccessibilityLabel="Close Cancel Booking sheet"
      sheetStyle={[
        styles.sheet,
        {
          paddingBottom: Math.max(insets.bottom, 16) + 8,
        },
      ]}>
      <View style={styles.handle} />

      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          Cancel Booking
        </Text>
        <Pressable
          onPress={handleKeep}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close Cancel Booking sheet"
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <Text style={styles.description}>
        {booking
          ? `Cancelling ${booking.fullName}’s booking for Room ${booking.roomNumber} will release any bed reservation. The booking record and history will be preserved.`
          : 'This booking will be cancelled and any bed reservation will be released.'}
      </Text>

      <View style={styles.field}>
        <Text style={styles.label}>Cancellation Reason (optional)</Text>
        <TextInput
          value={reason}
          onChangeText={setReason}
          placeholder="Enter a reason for cancelling"
          placeholderTextColor={Colors.light.textMuted}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
          maxLength={240}
          style={styles.input}
        />
      </View>

      <View style={styles.footer}>
        <Pressable
          onPress={handleKeep}
          disabled={isSubmitting}
          accessibilityRole="button"
          accessibilityLabel="Keep Booking"
          style={({ pressed }) => [styles.keepBtn, pressed && !isSubmitting && styles.pressed]}>
          <Text style={styles.keepBtnText}>Keep Booking</Text>
        </Pressable>

        <Pressable
          onPress={handleConfirm}
          disabled={isSubmitting}
          accessibilityRole="button"
          accessibilityLabel="Confirm Cancellation"
          style={({ pressed }) => [
            styles.confirmBtn,
            isSubmitting && styles.confirmBtnDisabled,
            pressed && !isSubmitting && styles.pressed,
          ]}>
          <Text style={styles.confirmBtnText}>
            {isSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
          </Text>
        </Pressable>
      </View>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 72,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primary,
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.three,
  },
  field: {
    gap: 8,
    marginBottom: Spacing.four,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  input: {
    minHeight: 84,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    lineHeight: 20,
    color: Colors.light.text,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  keepBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  keepBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  confirmBtn: {
    flex: 1.35,
    minHeight: 48,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.expense,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  confirmBtnDisabled: {
    opacity: 0.65,
  },
  confirmBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
