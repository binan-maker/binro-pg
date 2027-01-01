import {
  Building2,
  CheckCircle2,
  Phone,
  X,
  XCircle,
} from 'lucide-react-native';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Radius, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { BookingRecord } from '@/types/bookings';
import { formatShortDate } from '@/utils/finance';

type BookingReviewSheetProps = {
  visible: boolean;
  booking: BookingRecord | null;
  propertyName: string;
  onClose: () => void;
  onDismiss?: () => void;
  onAccept: (booking: BookingRecord) => void;
  onRequestCancel: (booking: BookingRecord) => void;
  onEdit: (booking: BookingRecord) => void;
  onViewTenant: (tenantId: string) => void;
};

function sanitizeDialNumber(phone: string): string {
  return phone.replace(/[^\d+]/g, '');
}

function sanitizeWhatsAppNumber(countryCode: string, phoneNumber: string): string {
  const digits = `${countryCode}${phoneNumber}`.replace(/\D/g, '');
  return digits;
}

export function BookingReviewSheet({
  visible,
  booking,
  propertyName,
  onClose,
  onDismiss,
  onAccept,
  onRequestCancel,
  onEdit,
  onViewTenant,
}: BookingReviewSheetProps) {
  const insets = useSafeAreaInsets();

  const handleCall = () => {
    if (!booking?.phone) return;
    const dial = sanitizeDialNumber(booking.phone);
    if (!dial) return;
    Linking.openURL(`tel:${dial}`).catch(() => {});
  };

  const handleWhatsApp = () => {
    if (!booking?.phoneNumber) return;
    const waDigits = sanitizeWhatsAppNumber(
      booking.phoneCountryCode || '+91',
      booking.phoneNumber
    );
    if (!waDigits) return;
    Linking.openURL(`https://wa.me/${waDigits}`).catch(() => {});
  };

  const isMovedIn = Boolean(booking?.linkedTenantId);
  const isPending = booking?.status === 'pending' && !isMovedIn;
  const isAccepted = booking?.status === 'accepted' && !isMovedIn;
  const isCancelled = booking?.status === 'cancelled';

  const rentLabel =
    booking?.expectedRentAmount !== undefined
      ? formatInrAmount(booking.expectedRentAmount)
      : 'Not set';
  const depositLabel =
    booking?.expectedDepositAmount !== undefined
      ? formatInrAmount(booking.expectedDepositAmount)
      : 'Not set';

  return (
    <SheetOverlayModal
      visible={visible && booking !== null}
      onRequestClose={onClose}
      onDismiss={onDismiss}
      backdropAccessibilityLabel="Close booking review sheet"
      sheetStyle={[
        styles.sheet,
        {
          paddingBottom: Math.max(insets.bottom, 16) + 8,
        },
      ]}>
      <View style={styles.handle} />

      <Pressable
        onPress={onClose}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Close booking review"
        style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
        <X size={16} color={Colors.light.text} strokeWidth={2.2} />
      </Pressable>

      {booking ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          bounces={false}
          contentContainerStyle={styles.scrollContent}>
          {/* Centered Guest Identity */}
          <View style={styles.identityBlock}>
            <TenantAvatar name={booking.fullName} size={76} />

            <View style={styles.nameRow}>
              <Text style={styles.guestName} numberOfLines={2}>
                {booking.fullName}
              </Text>
              {booking.phone ? (
                <Pressable
                  onPress={handleCall}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Call ${booking.fullName}`}
                  style={({ pressed }) => [styles.iconActionBtn, pressed && styles.pressed]}>
                  <Phone size={18} color={Colors.light.primary} strokeWidth={2.1} />
                </Pressable>
              ) : null}
              {booking.phoneNumber ? (
                <Pressable
                  onPress={handleWhatsApp}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Message ${booking.fullName} on WhatsApp`}
                  style={({ pressed }) => [styles.iconActionBtn, pressed && styles.pressed]}>
                  <WhatsAppLogo size={21} variant="official" />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.propertyRow}>
              <Building2 size={16} color={Colors.light.primary} strokeWidth={1.8} />
              <Text style={styles.propertyName} numberOfLines={1}>
                {propertyName}
              </Text>
            </View>
          </View>

          {/* White Summary Card matching reference layout */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Room Number</Text>
              <Text style={styles.summaryValue}>{booking.roomNumber}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Joining in</Text>
              <Text style={styles.summaryValue}>
                {formatShortDate(booking.expectedMoveInDate)}
              </Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Rent Amount</Text>
              <Text style={styles.summaryValue}>{rentLabel}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Security Deposit</Text>
              <Text style={styles.summaryValue}>{depositLabel}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Booking Date</Text>
              <Text style={styles.summaryValue}>
                {formatShortDate(booking.bookingDate)}
              </Text>
            </View>
            {isCancelled && booking.cancelReason ? (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Reason</Text>
                <Text style={[styles.summaryValue, styles.summaryReasonValue]} numberOfLines={2}>
                  {booking.cancelReason}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Action Buttons matching reference hierarchy & BinRo lifecycle */}
          {isPending || isAccepted ? (
            <>
              <View style={styles.decisionRow}>
                <Pressable
                  onPress={() => onRequestCancel(booking)}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel booking"
                  style={({ pressed }) => [styles.cancelActionBtn, pressed && styles.pressed]}>
                  <XCircle size={17} color={Colors.light.primary} strokeWidth={2} />
                  <Text style={styles.cancelActionText}>Cancel</Text>
                </Pressable>

                <Pressable
                  onPress={() => onAccept(booking)}
                  accessibilityRole="button"
                  accessibilityLabel={isPending ? 'Accept booking' : 'Move in guest'}
                  style={({ pressed }) => [styles.acceptActionBtn, pressed && styles.acceptPressed]}>
                  <CheckCircle2 size={17} color={Colors.light.surface} strokeWidth={2.1} />
                  <Text style={styles.acceptActionText}>
                    {isPending ? 'Accept' : 'Move In'}
                  </Text>
                </Pressable>
              </View>

              {isPending ? (
                <Pressable
                  onPress={() => onEdit(booking)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit Booking"
                  style={({ pressed }) => [styles.editBookingBtn, pressed && styles.pressed]}>
                  <Text style={styles.editBookingText}>Edit Booking</Text>
                </Pressable>
              ) : null}
            </>
          ) : null}

          {isMovedIn && booking.linkedTenantId ? (
            <View style={styles.statusBlock}>
              <Text style={styles.statusNoteMovedIn}>
                This booking has moved in as an active tenant.
              </Text>
              <Pressable
                onPress={() => onViewTenant(booking.linkedTenantId as string)}
                accessibilityRole="button"
                accessibilityLabel="View Tenant Profile"
                style={({ pressed }) => [styles.fullPrimaryBtn, pressed && styles.acceptPressed]}>
                <Text style={styles.fullPrimaryBtnText}>View Tenant Profile</Text>
              </Pressable>
            </View>
          ) : null}

          {isCancelled ? (
            <View style={styles.statusBlock}>
              <Text style={styles.statusNoteCancelled}>
                This booking was cancelled. Its record and history are preserved.
              </Text>
            </View>
          ) : null}
        </ScrollView>
      ) : null}
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    maxHeight: '86%',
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
    marginBottom: 8,
  },
  closeBtn: {
    position: 'absolute',
    top: 26,
    right: 20,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  scrollContent: {
    paddingTop: 14,
    paddingBottom: 6,
  },
  identityBlock: {
    alignItems: 'center',
    gap: 8,
    marginBottom: 20,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
    paddingHorizontal: 24,
  },
  guestName: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  iconActionBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propertyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  propertyName: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  summaryCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginBottom: 20,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
  },
  summaryLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  summaryValue: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  summaryReasonValue: {
    flex: 1,
    color: Colors.light.expenseText,
  },
  decisionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginBottom: 20,
  },
  cancelActionBtn: {
    minWidth: 112,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  cancelActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  acceptActionBtn: {
    minWidth: 112,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  acceptPressed: {
    backgroundColor: Colors.light.primaryAccent,
  },
  acceptActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  editBookingBtn: {
    width: '100%',
    minHeight: 50,
    borderRadius: Radius.md,
    backgroundColor: '#1E242B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBookingText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  statusBlock: {
    gap: Spacing.three,
  },
  statusNoteMovedIn: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.successText,
    backgroundColor: Colors.light.successMuted,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: Radius.md,
    textAlign: 'center',
  },
  statusNoteCancelled: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.expenseText,
    backgroundColor: Colors.light.expenseMuted,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: Radius.md,
    textAlign: 'center',
  },
  fullPrimaryBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullPrimaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
