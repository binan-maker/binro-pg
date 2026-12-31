import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Home,
  Mail,
  Phone,
  UserCheck,
  XCircle,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { getRoomBedOccupancySnapshot } from '@/lib/bookings';
import { formatInrAmount } from '@/lib/room-form';
import { formatShortDate } from '@/utils/finance';

export default function BookingDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ bookingId?: string }>();
  const { profile } = useAuth();
  const {
    properties,
    rooms,
    tenants,
    movedOutTenants,
    bookings,
    acceptBooking,
    cancelBooking,
  } = usePropertySelection();

  const bookingId = typeof params.bookingId === 'string' ? params.bookingId : '';
  const booking = useMemo(
    () => bookings.find((b) => b.id === bookingId) ?? null,
    [bookings, bookingId]
  );

  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const property = useMemo(
    () => (booking ? properties.find((p) => p.id === booking.propertyId) ?? null : null),
    [booking, properties]
  );
  const room = useMemo(
    () => (booking ? rooms.find((r) => r.id === booking.roomId) ?? null : null),
    [booking, rooms]
  );

  const roomSnapshot = useMemo(() => {
    if (!room || !booking) return null;
    return getRoomBedOccupancySnapshot({
      room,
      activeTenants: tenants,
      movedOutTenants,
      bookings,
      excludeBookingId: booking.id,
    });
  }, [room, booking, tenants, movedOutTenants, bookings]);

  const linkedTenant = useMemo(() => {
    if (!booking?.linkedTenantId) return null;
    return (
      tenants.find((t) => t.id === booking.linkedTenantId) ??
      movedOutTenants.find((t) => t.id === booking.linkedTenantId) ??
      null
    );
  }, [booking, tenants, movedOutTenants]);

  if (!booking) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="bookingDetailEmptyBgGrad" />
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <Text style={styles.headerTitle}>Booking Details</Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.centerFallback}>
          <Text style={styles.fallbackText}>Booking not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const isMovedIn = Boolean(booking.linkedTenantId);
  const badgeLabel = isMovedIn
    ? 'Moved In'
    : booking.status === 'accepted'
      ? 'Accepted'
      : booking.status === 'cancelled'
        ? 'Cancelled'
        : 'Pending';

  const badgeStyle = isMovedIn
    ? styles.badgeSuccess
    : booking.status === 'accepted'
      ? styles.badgePrimary
      : booking.status === 'cancelled'
        ? styles.badgeDanger
        : styles.badgeWarning;

  const badgeTextStyle = isMovedIn
    ? styles.badgeTextSuccess
    : booking.status === 'accepted'
      ? styles.badgeTextPrimary
      : booking.status === 'cancelled'
        ? styles.badgeTextDanger
        : styles.badgeTextWarning;

  const actorName =
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim() || undefined;

  const handleAccept = () => {
    const result = acceptBooking(booking.id, {
      actorName,
    });
    if (!result.ok) {
      setNotice({ title: 'Cannot Accept Booking', message: result.message });
    }
  };

  const handleConfirmCancel = () => {
    const result = cancelBooking(booking.id, {
      reason: cancelReason.trim() || undefined,
      actorName,
    });
    setCancelModalVisible(false);
    setCancelReason('');
    if (!result.ok) {
      setNotice({ title: 'Cannot Cancel Booking', message: result.message });
    }
  };

  const handleCompleteMoveIn = () => {
    if (booking.status !== 'accepted' || booking.linkedTenantId) return;
    router.push({
      pathname: '/tenants/add-tenant',
      params: { bookingId: booking.id },
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="bookingDetailBgGrad" />
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
        <Text style={styles.headerTitle}>Booking Review</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 16 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={styles.topRow}>
            <View style={styles.nameWrap}>
              <Text style={styles.guestName}>{booking.fullName}</Text>
              <Text style={styles.propertySub}>
                {property?.name ?? 'Property'} · Room {booking.roomNumber}
                {booking.bedLabel ? ` (${booking.bedLabel})` : ''}
              </Text>
            </View>
            <View style={[styles.badge, badgeStyle]}>
              <Text style={[styles.badgeText, badgeTextStyle]}>{badgeLabel}</Text>
            </View>
          </View>

          <View style={styles.infoList}>
            <View style={styles.infoRow}>
              <Phone size={15} color={Colors.light.primary} />
              <Text style={styles.infoText}>{booking.phone}</Text>
            </View>
            {booking.email ? (
              <View style={styles.infoRow}>
                <Mail size={15} color={Colors.light.primary} />
                <Text style={styles.infoText}>{booking.email}</Text>
              </View>
            ) : null}
            <View style={styles.infoRow}>
              <Home size={15} color={Colors.light.primary} />
              <Text style={styles.infoText}>
                {roomSnapshot
                  ? `${roomSnapshot.freeBeds} of ${roomSnapshot.totalBeds} beds currently free`
                  : `Room ${booking.roomNumber}`}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Dates & Terms</Text>
          <View style={styles.dateGrid}>
            <View style={styles.dateTile}>
              <Text style={styles.dateLabel}>Booking Date</Text>
              <Text style={styles.dateValue}>{formatShortDate(booking.bookingDate)}</Text>
            </View>
            <View style={styles.dateTile}>
              <Text style={styles.dateLabel}>Expected Move-In</Text>
              <Text style={styles.dateValue}>{formatShortDate(booking.expectedMoveInDate)}</Text>
            </View>
            {booking.actualMoveInDate ? (
              <View style={styles.dateTile}>
                <Text style={styles.dateLabel}>Actual Move-In</Text>
                <Text style={styles.dateValue}>{formatShortDate(booking.actualMoveInDate)}</Text>
              </View>
            ) : null}
          </View>

          {(booking.expectedRentAmount !== undefined ||
            booking.expectedDepositAmount !== undefined ||
            booking.rentalType ||
            booking.gender) ? (
            <View style={styles.metaGrid}>
              {booking.expectedRentAmount !== undefined ? (
                <Text style={styles.metaItem}>
                  Expected Rent: <Text style={styles.metaStrong}>{formatInrAmount(booking.expectedRentAmount)}</Text>
                </Text>
              ) : null}
              {booking.expectedDepositAmount !== undefined ? (
                <Text style={styles.metaItem}>
                  Expected Deposit: <Text style={styles.metaStrong}>{formatInrAmount(booking.expectedDepositAmount)}</Text>
                </Text>
              ) : null}
              {booking.rentalType ? (
                <Text style={styles.metaItem}>
                  Stay Type: <Text style={styles.metaStrong}>{booking.rentalType}</Text>
                </Text>
              ) : null}
              {booking.gender ? (
                <Text style={styles.metaItem}>
                  Gender: <Text style={styles.metaStrong}>{booking.gender}</Text>
                </Text>
              ) : null}
            </View>
          ) : null}

          {booking.notes ? (
            <View style={styles.notesBox}>
              <Text style={styles.notesLabel}>Notes</Text>
              <Text style={styles.notesBody}>{booking.notes}</Text>
            </View>
          ) : null}

          {booking.cancelReason ? (
            <View style={[styles.notesBox, styles.cancelBox]}>
              <Text style={[styles.notesLabel, styles.cancelLabel]}>Cancellation Reason</Text>
              <Text style={styles.notesBody}>{booking.cancelReason}</Text>
            </View>
          ) : null}
        </View>

        {/* Actions based strictly on booking lifecycle state */}
        {booking.status === 'pending' ? (
          <View style={styles.actionsCard}>
            <Pressable
              onPress={handleAccept}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}>
              <CheckCircle2 size={18} color={Colors.light.surface} strokeWidth={2.2} />
              <Text style={styles.primaryBtnText}>Accept Booking</Text>
            </Pressable>
            <Pressable
              onPress={() => setCancelModalVisible(true)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dangerOutlineBtn, pressed && styles.pressed]}>
              <XCircle size={18} color={Colors.light.expense} strokeWidth={2.2} />
              <Text style={styles.dangerOutlineText}>Cancel Booking</Text>
            </Pressable>
          </View>
        ) : null}

        {booking.status === 'accepted' && !isMovedIn ? (
          <View style={styles.actionsCard}>
            <Text style={styles.acceptedHint}>
              Booking is accepted and holding a bed. Complete the tenant onboarding form once the guest actually moves in.
            </Text>
            <Pressable
              onPress={handleCompleteMoveIn}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}>
              <UserCheck size={18} color={Colors.light.surface} strokeWidth={2.2} />
              <Text style={styles.primaryBtnText}>Complete Move-In</Text>
            </Pressable>
            <Pressable
              onPress={() => setCancelModalVisible(true)}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dangerOutlineBtn, pressed && styles.pressed]}>
              <XCircle size={18} color={Colors.light.expense} strokeWidth={2.2} />
              <Text style={styles.dangerOutlineText}>Cancel Booking</Text>
            </Pressable>
          </View>
        ) : null}

        {isMovedIn && booking.linkedTenantId ? (
          <View style={styles.actionsCard}>
            <Text style={styles.acceptedHint}>
              {linkedTenant
                ? `Linked to tenant ${linkedTenant.name}.`
                : 'This booking has been converted into a tenant move-in.'}
            </Text>
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/tenants/[tenantId]',
                  params: { tenantId: booking.linkedTenantId as string },
                })
              }
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryBtnPressed]}>
              <Text style={styles.primaryBtnText}>View Tenant Profile</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Activity Timeline</Text>
          <View style={styles.timeline}>
            {[...booking.history].reverse().map((event) => (
              <View key={event.id} style={styles.timelineRow}>
                <Calendar size={14} color={Colors.light.primary} />
                <View style={styles.timelineBody}>
                  <Text style={styles.timelineTitle}>
                    {event.type === 'created'
                      ? 'Booking created'
                      : event.type === 'accepted'
                        ? 'Booking accepted'
                        : event.type === 'cancelled'
                          ? 'Booking cancelled'
                          : 'Tenant moved in'}
                  </Text>
                  {event.note ? <Text style={styles.timelineNote}>{event.note}</Text> : null}
                  <Text style={styles.timelineMeta}>
                    {event.timestamp.slice(0, 10)}
                    {event.actorName ? ` · ${event.actorName}` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Cancel confirmation modal */}
      <Modal
        visible={cancelModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelModalVisible(false)}>
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setCancelModalVisible(false)}>
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Cancel this booking?</Text>
            <Text style={styles.modalBody}>
              This will release the reserved bed for {booking.fullName}. The booking record and history will be preserved.
            </Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="Reason (optional)"
              placeholderTextColor={Colors.light.textMuted}
              style={styles.modalInput}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setCancelModalVisible(false)}
                style={styles.modalSecondaryBtn}>
                <Text style={styles.modalSecondaryText}>Keep Booking</Text>
              </Pressable>
              <Pressable
                onPress={handleConfirmCancel}
                style={styles.modalDangerBtn}>
                <Text style={styles.modalDangerText}>Confirm Cancel</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  header: {
    height: 56,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'transparent',
    borderBottomWidth: 1,
    borderBottomColor: 'transparent',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.text,
  },
  headerSpacer: {
    width: 36,
    height: 36,
  },
  centerFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    fontSize: 15,
    color: Colors.light.textSecondary,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.three,
    gap: 12,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 12,
  },
  actionsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  nameWrap: {
    flex: 1,
    gap: 3,
  },
  guestName: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.light.text,
  },
  propertySub: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  badge: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeWarning: {
    backgroundColor: Colors.light.dueMuted,
  },
  badgePrimary: {
    backgroundColor: Colors.light.primaryMuted,
  },
  badgeSuccess: {
    backgroundColor: Colors.light.successMuted,
  },
  badgeDanger: {
    backgroundColor: Colors.light.expenseMuted,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  badgeTextWarning: {
    color: Colors.light.due,
  },
  badgeTextPrimary: {
    color: Colors.light.primary,
  },
  badgeTextSuccess: {
    color: Colors.light.success,
  },
  badgeTextDanger: {
    color: Colors.light.expense,
  },
  infoList: {
    gap: 8,
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  infoText: {
    fontSize: 14,
    color: Colors.light.text,
    fontWeight: '500',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
  dateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  dateTile: {
    flex: 1,
    minWidth: 110,
    backgroundColor: Colors.light.backgroundElement,
    borderRadius: 12,
    padding: 12,
    gap: 3,
  },
  dateLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  dateValue: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
  metaGrid: {
    gap: 5,
    paddingTop: 4,
  },
  metaItem: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
  },
  metaStrong: {
    color: Colors.light.text,
    fontWeight: '700',
  },
  notesBox: {
    backgroundColor: Colors.light.backgroundElement,
    borderRadius: 10,
    padding: 12,
    gap: 3,
  },
  cancelBox: {
    backgroundColor: Colors.light.expenseMuted,
  },
  notesLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
  },
  cancelLabel: {
    color: Colors.light.expense,
  },
  notesBody: {
    fontSize: 13.5,
    color: Colors.light.text,
    lineHeight: 19,
  },
  acceptedHint: {
    fontSize: 13,
    color: Colors.light.textSecondary,
    lineHeight: 19,
  },
  primaryBtn: {
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnPressed: {
    backgroundColor: Colors.light.primaryAccent,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.surface,
  },
  dangerOutlineBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.expense,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dangerOutlineText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Colors.light.expense,
  },
  timeline: {
    gap: 12,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  timelineBody: {
    flex: 1,
    gap: 2,
  },
  timelineTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  timelineNote: {
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  timelineMeta: {
    fontSize: 11.5,
    color: Colors.light.textMuted,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalCard: {
    width: '100%',
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    padding: Spacing.four,
    gap: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
  modalBody: {
    fontSize: 14,
    color: Colors.light.textSecondary,
    lineHeight: 20,
  },
  modalInput: {
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    paddingHorizontal: 12,
    fontSize: 14,
    color: Colors.light.text,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalSecondaryBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSecondaryText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  modalDangerBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    backgroundColor: Colors.light.expense,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDangerText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
