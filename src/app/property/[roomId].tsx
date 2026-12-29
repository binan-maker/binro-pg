import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  BedDouble,
  BedSingle,
  Briefcase,
  DoorOpen,
  Layers,
  MessageCircle,
  Phone,
  Ticket,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_ROOMS, MOCK_TENANTS } from '@/data/mock-home-data';
import { formatInrAmount, formatTenantBlockingDeleteMessage } from '@/lib/room-form';
import type { RoomOccupancyStatus } from '@/types/property';
import { computeRoomDetailsSnapshot } from '@/utils/rooms';

const MOCK_ROOM_IDS = new Set(MOCK_ROOMS.map((room) => room.id));
const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

const STATUS_META: Record<
  RoomOccupancyStatus,
  { label: string; color: string; bg: string }
> = {
  vacant: {
    label: 'Available',
    color: Colors.light.successText,
    bg: Colors.light.successMuted,
  },
  occupied: {
    label: 'Occupied',
    color: Colors.light.due,
    bg: Colors.light.dueMuted,
  },
  full: {
    label: 'Full',
    color: Colors.light.expenseText,
    bg: Colors.light.expenseMuted,
  },
};

function sanitizePhoneForDial(raw?: string): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9+]/g, '');
  const digits = cleaned.replace(/[^0-9]/g, '');
  return digits.length >= 10 ? cleaned : null;
}

function sanitizePhoneForWhatsApp(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export default function RoomDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const params = useLocalSearchParams<{ roomId?: string }>();
  const roomId = typeof params.roomId === 'string' ? params.roomId : '';

  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    movedOutTenants,
    activeTenantStatuses,
    financialRecords,
    getRoomById,
    deleteRoom,
  } = usePropertySelection();

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [failedUris, setFailedUris] = useState<ReadonlySet<string>>(() => new Set());
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const deletingRef = useRef(false);

  const room = roomId && !MOCK_ROOM_IDS.has(roomId) ? getRoomById(roomId) : null;
  const property = useMemo(
    () => (room ? (properties.find((item) => item.id === room.propertyId) ?? null) : null),
    [properties, room]
  );

  const snapshot = useMemo(() => {
    if (!room) return null;
    return computeRoomDetailsSnapshot({
      room,
      allRooms: rooms,
      tenants,
      movedOutTenants,
      activeTenantStatuses,
      financialRecords,
      excludedTenantIds: isDemoMode ? undefined : MOCK_TENANT_IDS,
    });
  }, [activeTenantStatuses, financialRecords, isDemoMode, movedOutTenants, room, rooms, tenants]);

  const photos = useMemo(
    () => (room?.photos ?? []).filter((uri) => uri.trim().length > 0 && !failedUris.has(uri)),
    [failedUris, room?.photos]
  );

  const carouselWidth = Math.min(windowWidth, MaxContentWidth);
  const stackMetrics = windowWidth < 330;

  if (!room || !snapshot) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <View style={styles.missingWrap}>
          <DoorOpen size={38} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Room not found</Text>
          <Text style={styles.missingText}>
            This room may have been deleted or is no longer available.
          </Text>
          <Pressable
            onPress={() => router.replace('/(tabs)/property')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primaryBtn, styles.missingBtn, pressed && styles.pressed]}>
            <Text style={styles.primaryBtnText}>Back to Property</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const statusMeta = STATUS_META[snapshot.status];
  const rentText =
    room.rentPerBed !== undefined ? `${formatInrAmount(room.rentPerBed)} / bed` : 'Not set';
  const amenities = room.amenities ?? [];
  const blockingTenantCount = Math.max(
    snapshot.assignedTenants.length,
    Math.max(0, snapshot.occupiedBeds)
  );

  const handlePhotoScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (carouselWidth <= 0) return;
    const index = Math.round(event.nativeEvent.contentOffset.x / carouselWidth);
    if (Number.isFinite(index) && index >= 0) {
      setActivePhotoIndex(Math.min(Math.max(0, photos.length - 1), index));
    }
  };

  const handleImageError = (uri: string) => {
    setFailedUris((prev) => {
      if (prev.has(uri)) return prev;
      const next = new Set(prev);
      next.add(uri);
      return next;
    });
  };

  const handleCallTenant = async (phone?: string) => {
    const dialNumber = sanitizePhoneForDial(phone);
    if (!dialNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'A valid phone number is not available for this tenant.',
      });
      return;
    }
    try {
      const url = `tel:${dialNumber}`;
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        setNotice({
          title: 'Cannot Place Call',
          message: 'Phone calling is not supported on this device.',
        });
        return;
      }
      await Linking.openURL(url);
    } catch {
      setNotice({
        title: 'Cannot Place Call',
        message: 'Unable to open the phone dialer right now.',
      });
    }
  };

  const handleWhatsAppTenant = async (phone?: string) => {
    const waNumber = sanitizePhoneForWhatsApp(phone);
    if (!waNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'A valid phone number is required to open WhatsApp.',
      });
      return;
    }
    try {
      const url = `https://wa.me/${waNumber}`;
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        setNotice({
          title: 'WhatsApp Unavailable',
          message: 'WhatsApp could not be opened on this device.',
        });
        return;
      }
      await Linking.openURL(url);
    } catch {
      setNotice({
        title: 'WhatsApp Unavailable',
        message: 'Unable to open WhatsApp right now.',
      });
    }
  };

  const handlePressDeleteRoom = () => {
    if (blockingTenantCount > 0) {
      setBlockedMessage(formatTenantBlockingDeleteMessage(room.roomNumber, blockingTenantCount));
      setDeleteDialogOpen(true);
      return;
    }
    setBlockedMessage(null);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    const result = deleteRoom(room.id);
    if (!result.ok) {
      deletingRef.current = false;
      setBlockedMessage(result.message);
      return;
    }
    setDeleteDialogOpen(false);
    router.replace('/(tabs)/property');
  };

  const handlePressAddTenant = () => {
    router.push({
      pathname: '/tenants/add-tenant',
      params: {
        propertyId: room.propertyId,
        roomId: room.id,
      },
    });
  };

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.safeArea}>
      <View style={styles.container}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, Spacing.three) + 92 },
          ]}
          showsVerticalScrollIndicator={false}>
          <View style={styles.inner}>
            {/* Photo Header / Carousel */}
            <View style={[styles.photoSection, { paddingTop: insets.top }]}>
              {photos.length > 0 ? (
                <ScrollView
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  onMomentumScrollEnd={handlePhotoScroll}
                  scrollEventThrottle={16}
                  style={styles.carousel}>
                  {photos.map((uri, index) => (
                    <Image
                      key={uri}
                      source={{ uri }}
                      contentFit="cover"
                      onError={() => handleImageError(uri)}
                      accessibilityLabel={`Room ${room.roomNumber} photo ${index + 1}`}
                      style={[styles.heroImage, { width: carouselWidth }]}
                    />
                  ))}
                </ScrollView>
              ) : (
                <View style={styles.heroPlaceholder}>
                  <View style={styles.heroPlaceholderIcon}>
                    <BedDouble size={34} color={Colors.light.primary} strokeWidth={1.6} />
                  </View>
                  <Text style={styles.heroPlaceholderText}>No photos added yet</Text>
                </View>
              )}

              <Pressable
                onPress={() => router.back()}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Go back"
                style={({ pressed }) => [
                  styles.backFab,
                  { top: Math.max(insets.top + 10, 14) },
                  pressed && styles.pressed,
                ]}>
                <ArrowLeft size={20} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>

              {photos.length > 1 ? (
                <View style={styles.photoCounterWrap}>
                  <Text style={styles.photoCounterText}>
                    {Math.min(activePhotoIndex + 1, photos.length)} / {photos.length}
                  </Text>
                </View>
              ) : null}

              {photos.length > 1 ? (
                <View style={styles.dotsRow}>
                  {photos.map((uri, index) => (
                    <View
                      key={`dot-${uri}`}
                      style={[styles.dot, index === activePhotoIndex && styles.dotActive]}
                    />
                  ))}
                </View>
              ) : null}
            </View>

            {/* Body Card */}
            <View style={styles.body}>
              {/* Identity Header */}
              <View style={styles.identityRow}>
                <View style={styles.roomIconCircle}>
                  <BedDouble size={22} color={Colors.light.primary} strokeWidth={1.9} />
                </View>

                <View style={styles.identityText}>
                  <Text style={styles.roomTitle} numberOfLines={2}>
                    Room {room.roomNumber}
                  </Text>
                  <View style={styles.metaInline}>
                    <Banknote size={14} color={Colors.light.textSecondary} strokeWidth={1.9} />
                    <Text style={styles.metaText}>{rentText}</Text>
                    <Text style={styles.metaDot}>•</Text>
                    <Layers size={14} color={Colors.light.textSecondary} strokeWidth={1.9} />
                    <Text style={styles.metaText}>{room.floor}</Text>
                  </View>
                  {property ? (
                    <Text style={styles.propertyMeta} numberOfLines={1}>
                      {[
                        property.name,
                        room.isAC ? 'AC' : null,
                        room.hasIndividualMeter ? 'Individual meter' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  ) : null}
                </View>

                <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                  <Text style={[styles.statusBadgeText, { color: statusMeta.color }]}>
                    {statusMeta.label}
                  </Text>
                </View>
              </View>

              <View style={styles.sectionDivider} />

              {/* 2-Column Room Metrics */}
              <View style={[styles.metricsGrid, stackMetrics && styles.metricsGridStacked]}>
                <View style={styles.metricBlock}>
                  <View style={styles.metricHeader}>
                    <BedDouble size={18} color={Colors.light.text} strokeWidth={1.9} />
                    <Text style={styles.metricTitle}>
                      Bed:{' '}
                      <Text style={styles.metricValuePrimary}>{room.totalBeds}</Text>
                    </Text>
                  </View>
                  <View style={styles.metricSubList}>
                    <View style={styles.metricSubRow}>
                      <Text style={styles.metricSubLabel}>Available:</Text>
                      <BedSingle size={15} color={Colors.light.success} strokeWidth={2} />
                      <Text style={[styles.metricSubValue, { color: Colors.light.successText }]}>
                        {snapshot.vacantBeds}
                      </Text>
                    </View>
                    <View style={styles.metricSubRow}>
                      <Text style={styles.metricSubLabel}>Occupied:</Text>
                      <BedSingle size={15} color={Colors.light.expense} strokeWidth={2} />
                      <Text style={[styles.metricSubValue, { color: Colors.light.expenseText }]}>
                        {snapshot.occupiedBeds}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.metricBlock}>
                  <View style={styles.metricHeader}>
                    <Ticket size={18} color={Colors.light.text} strokeWidth={1.9} />
                    <Text style={styles.metricTitle}>
                      Active Tickets:{' '}
                      <Text style={styles.metricValueMuted}>—</Text>
                    </Text>
                  </View>
                  <Text style={styles.metricEmptyText}>Unavailable (no ticket source)</Text>
                </View>

                <View style={styles.metricBlock}>
                  <View style={styles.metricHeader}>
                    <Wallet size={18} color={Colors.light.text} strokeWidth={1.9} />
                    <Text style={styles.metricTitle}>
                      Rent Due:{' '}
                      <Text
                        style={
                          snapshot.rentDueTenantsCount > 0
                            ? styles.metricValueDanger
                            : styles.metricValuePrimary
                        }>
                        {snapshot.rentDueTenantsCount}
                      </Text>
                    </Text>
                  </View>
                  <Text style={styles.metricEmptyText}>
                    {snapshot.rentDueTenantsCount === 0
                      ? 'No pending dues'
                      : `${snapshot.rentDueTenantsCount} ${snapshot.rentDueTenantsCount === 1 ? 'tenant' : 'tenants'} with dues`}
                  </Text>
                </View>

                <View style={styles.metricBlock}>
                  <View style={styles.metricHeader}>
                    <Briefcase size={18} color={Colors.light.text} strokeWidth={1.9} />
                    <Text style={styles.metricTitle}>
                      Under Notice:{' '}
                      <Text style={styles.metricValuePrimary}>{snapshot.underNoticeCount}</Text>
                    </Text>
                  </View>
                  <Text style={styles.metricEmptyText}>
                    {snapshot.underNoticeCount === 0
                      ? 'No tenants under notice'
                      : `${snapshot.underNoticeCount} ${snapshot.underNoticeCount === 1 ? 'tenant' : 'tenants'} under notice`}
                  </Text>
                </View>
              </View>

              <View style={styles.sectionDivider} />

              {/* Amenities */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Amenities</Text>
                {amenities.length > 0 ? (
                  <View style={styles.chipsWrap}>
                    {amenities.map((amenity) => (
                      <View key={amenity} style={styles.amenityChip}>
                        <Text style={styles.amenityChipText}>{amenity}</Text>
                      </View>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.sectionEmptyText}>No amenities selected.</Text>
                )}
              </View>

              <View style={styles.sectionDivider} />

              {/* Currently Staying Tenants */}
              <View style={styles.section}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>Currently Staying Tenants</Text>
                  <Pressable
                    onPress={handlePressAddTenant}
                    accessibilityRole="button"
                    accessibilityLabel="Add Tenant"
                    style={({ pressed }) => [styles.addTenantLink, pressed && styles.pressed]}>
                    <UserPlus size={14} color={Colors.light.primary} strokeWidth={2.2} />
                    <Text style={styles.addTenantLinkText}>Add Tenant</Text>
                  </Pressable>
                </View>

                {snapshot.assignedTenants.length > 0 ? (
                  <View style={styles.tenantsList}>
                    {snapshot.assignedTenants.map((tenant) => {
                      const initial = tenant.name.trim().charAt(0).toUpperCase() || 'T';
                      const badgeBg = tenant.isUnderNotice
                        ? Colors.light.dueMuted
                        : Colors.light.successMuted;
                      const badgeColor = tenant.isUnderNotice
                        ? Colors.light.due
                        : Colors.light.successText;

                      return (
                        <View key={tenant.id} style={styles.tenantCard}>
                          <View style={styles.tenantTopRow}>
                            {tenant.avatarUri ? (
                              <Image
                                source={{ uri: tenant.avatarUri }}
                                contentFit="cover"
                                style={styles.tenantAvatar}
                              />
                            ) : (
                              <View style={styles.tenantAvatarFallback}>
                                <Text style={styles.tenantAvatarInitial}>{initial}</Text>
                              </View>
                            )}

                            <View style={styles.tenantInfo}>
                              <View style={styles.tenantNameRow}>
                                <Text style={styles.tenantName} numberOfLines={1}>
                                  {tenant.name}
                                </Text>
                                <View style={[styles.tenantBadge, { backgroundColor: badgeBg }]}>
                                  <Text style={[styles.tenantBadgeText, { color: badgeColor }]}>
                                    {tenant.statusLabel}
                                  </Text>
                                </View>
                              </View>
                              <Text style={styles.tenantMeta} numberOfLines={1}>
                                {tenant.bedLabel}
                                {tenant.phone ? ` · ${tenant.phone}` : ''}
                              </Text>
                            </View>
                          </View>

                          <View style={styles.tenantFooterRow}>
                            <Text style={styles.tenantDueText}>
                              Pending Dues:{' '}
                              <Text
                                style={
                                  tenant.pendingDueAmount > 0
                                    ? styles.tenantDueValueDanger
                                    : styles.tenantDueValueOk
                                }>
                                {formatInrAmount(tenant.pendingDueAmount)}
                              </Text>
                            </Text>

                            <View style={styles.tenantActions}>
                              <Pressable
                                onPress={() => handleCallTenant(tenant.phone)}
                                accessibilityRole="button"
                                accessibilityLabel={`Call ${tenant.name}`}
                                style={({ pressed }) => [
                                  styles.tenantIconBtn,
                                  pressed && styles.pressed,
                                ]}>
                                <Phone size={16} color={Colors.light.primary} strokeWidth={2} />
                              </Pressable>
                              <Pressable
                                onPress={() => handleWhatsAppTenant(tenant.phone)}
                                accessibilityRole="button"
                                accessibilityLabel={`Message ${tenant.name} on WhatsApp`}
                                style={({ pressed }) => [
                                  styles.tenantIconBtn,
                                  styles.whatsappBtn,
                                  pressed && styles.pressed,
                                ]}>
                                <MessageCircle size={16} color={Colors.light.successText} strokeWidth={2} />
                              </Pressable>
                            </View>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.emptyTenantsCard}>
                    <Users size={24} color={Colors.light.textSecondary} strokeWidth={1.7} />
                    <Text style={styles.emptyTenantsTitle}>No tenants assigned yet</Text>
                    <Text style={styles.emptyTenantsSubtitle}>
                      Assigned tenants for Room {room.roomNumber} will appear here.
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </ScrollView>

        {/* Bottom Actions */}
        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, Spacing.three) },
          ]}>
          <View style={styles.bottomBarInner}>
            <Pressable
              onPress={handlePressDeleteRoom}
              accessibilityRole="button"
              accessibilityLabel="Delete Room"
              style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}>
              <Text style={styles.deleteBtnText}>Delete Room</Text>
            </Pressable>

            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/property/edit-room/[roomId]',
                  params: { roomId: room.id },
                })
              }
              accessibilityRole="button"
              accessibilityLabel="Edit Room"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
              <Text style={styles.primaryBtnText}>Edit Room</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Delete Confirmation / Blocked Modal */}
      <Modal
        visible={deleteDialogOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setDeleteDialogOpen(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDeleteDialogOpen(false)}
            accessibilityLabel="Close dialog"
          />

          <View style={styles.dialogCard} accessibilityViewIsModal>
            <View
              style={[
                styles.dialogIconWrap,
                blockedMessage ? styles.dialogIconBlocked : styles.dialogIconDanger,
              ]}>
              <AlertTriangle size={22} color={Colors.light.expense} strokeWidth={2.1} />
            </View>

            <Text style={styles.dialogTitle} accessibilityRole="header">
              {blockedMessage ? 'Cannot Delete Room' : 'Delete Room?'}
            </Text>

            <Text style={styles.dialogMessage}>
              {blockedMessage ??
                'Are you sure you want to delete this room? This action cannot be undone.'}
            </Text>

            {blockedMessage ? (
              <Pressable
                onPress={() => setDeleteDialogOpen(false)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.dialogSingleBtn, pressed && styles.pressed]}>
                <Text style={styles.dialogSingleBtnText}>Okay</Text>
              </Pressable>
            ) : (
              <View style={styles.dialogActions}>
                <Pressable
                  onPress={() => setDeleteDialogOpen(false)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.dialogCancelBtn, pressed && styles.pressed]}>
                  <Text style={styles.dialogCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={handleConfirmDelete}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.dialogDeleteBtn, pressed && styles.pressed]}>
                  <Text style={styles.dialogDeleteText}>Delete Room</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </Modal>

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  photoSection: {
    width: '100%',
    backgroundColor: Colors.light.primaryMuted,
    position: 'relative',
  },
  carousel: {
    width: '100%',
  },
  heroImage: {
    height: 240,
    backgroundColor: Colors.light.backgroundElement,
  },
  heroPlaceholder: {
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingTop: 28,
  },
  heroPlaceholderIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroPlaceholderText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  backFab: {
    position: 'absolute',
    left: Spacing.three,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.light.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoCounterWrap: {
    position: 'absolute',
    right: Spacing.three,
    bottom: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(17, 24, 28, 0.65)',
  },
  photoCounterText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.surface,
    fontVariant: ['tabular-nums'],
  },
  dotsRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
  },
  dotActive: {
    width: 16,
    backgroundColor: Colors.light.surface,
  },
  body: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    marginTop: -16,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.four,
    gap: 20,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  roomIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  identityText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  roomTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  metaInline: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  metaText: {
    fontSize: 13.5,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  metaDot: {
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  propertyMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.primary,
    fontWeight: '500',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    flexShrink: 0,
  },
  statusBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 18,
    columnGap: 12,
  },
  metricsGridStacked: {
    flexDirection: 'column',
  },
  metricBlock: {
    width: '47%',
    minWidth: 140,
    flexGrow: 1,
    gap: 6,
  },
  metricHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  metricTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  metricValuePrimary: {
    color: Colors.light.primary,
    fontVariant: ['tabular-nums'],
  },
  metricValueDanger: {
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  metricValueMuted: {
    color: Colors.light.textSecondary,
  },
  metricSubList: {
    paddingLeft: 25,
    gap: 5,
  },
  metricSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metricSubLabel: {
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  metricSubValue: {
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  metricEmptyText: {
    paddingLeft: 25,
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  section: {
    gap: 12,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  amenityChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: Colors.light.background,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  amenityChipText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  sectionEmptyText: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
  },
  addTenantLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
  },
  addTenantLinkText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  tenantsList: {
    gap: 10,
  },
  tenantCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    gap: 12,
  },
  tenantTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tenantAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.light.backgroundElement,
  },
  tenantAvatarFallback: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tenantAvatarInitial: {
    fontSize: 17,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  tenantInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  tenantNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tenantName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  tenantBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
  },
  tenantBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  tenantMeta: {
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  tenantFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  tenantDueText: {
    flex: 1,
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  tenantDueValueDanger: {
    fontWeight: '600',
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  tenantDueValueOk: {
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  tenantActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tenantIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whatsappBtn: {
    borderColor: Colors.light.successBorder,
    backgroundColor: Colors.light.successMuted,
  },
  emptyTenantsCard: {
    backgroundColor: Colors.light.background,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    gap: 6,
  },
  emptyTenantsTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptyTenantsSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    alignItems: 'center',
  },
  bottomBarInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    gap: 12,
  },
  deleteBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: Colors.light.expense,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  deleteBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.expenseText,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: Spacing.two + 2,
  },
  missingTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  missingText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 280,
  },
  missingBtn: {
    flex: 0,
    marginTop: Spacing.two,
    paddingHorizontal: Spacing.four,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  dialogCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    alignItems: 'center',
    gap: 12,
  },
  dialogIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogIconDanger: {
    backgroundColor: Colors.light.expenseMuted,
  },
  dialogIconBlocked: {
    backgroundColor: Colors.light.dueMuted,
  },
  dialogTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  dialogMessage: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  dialogActions: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
    marginTop: 6,
  },
  dialogCancelBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogCancelText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  dialogDeleteBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.expenseText,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogDeleteText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  dialogSingleBtn: {
    width: '100%',
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  dialogSingleBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
