import { useRouter } from 'expo-router';
import {
  ArrowRightCircle,
  Building2,
  CalendarPlus,
  ChevronDown,
  Home,
  MessageCircle,
  Phone,
  SearchX,
  SlidersHorizontal,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookingReviewSheet } from '@/components/bookings/booking-review-sheet';
import { BookingsFilterSheet } from '@/components/bookings/bookings-filter-sheets';
import { CancelBookingSheet } from '@/components/bookings/cancel-booking-sheet';
import { FinanceSearchBar } from '@/components/finance/finance-search-bar';
import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { TenantsFilterSheet } from '@/components/tenants/tenants-filter-sheet';
import { TenantsSectionTabs } from '@/components/tenants/tenants-section-tabs';
import {
  TenantsErrorState,
  TenantsLoadingState,
} from '@/components/tenants/tenants-state-views';
import { TenantsSummaryRow } from '@/components/tenants/tenants-summary-row';
import {
  BrandedBodyFade,
  BrandedTopSafeAreaTint,
} from '@/components/ui/branded-screen-background';
import {
  STICKY_HEADER_TOP_COLOR,
  StickyHeaderBottomFade,
  StickyHeaderSurface,
} from '@/components/ui/sticky-header-surface';
import { BrandedBackground, Colors, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import {
  computeBookingsSummary,
  countActiveBookingFilters,
  createDefaultBookingFilters,
  filterAndSortBookings,
} from '@/lib/bookings';
import { formatInrAmount } from '@/lib/room-form';
import { formatTenantPhone } from '@/lib/tenant-form';
import type { BookingFilterState } from '@/types/bookings';
import { ALL_PROPERTIES_ID } from '@/types/home';
import type { TenantsFilterState, TenantsSectionTab } from '@/types/tenants';
import { filterByProperty, formatShortDate } from '@/utils/finance';
import {
  computeTenantsSummary,
  countActiveTenantFilters,
  createDefaultTenantFilters,
  filterAndSortTenants,
} from '@/utils/tenants';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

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

export default function TenantsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const fabBottomOffset = Math.max(insets.bottom, 10) + 86;
  const { profile } = useAuth();
  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    staff,
    bookings,
    activeTenantStatuses,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
    financialRecords,
    acceptAndMoveInBooking,
    cancelBooking,
  } = usePropertySelection();

  const [activeSection, setActiveSection] = useState<TenantsSectionTab>('tenants');
  const [searchQuery, setSearchQuery] = useState('');
  const [bookingSearchQuery, setBookingSearchQuery] = useState('');
  const [tenantFilters, setTenantFilters] = useState<TenantsFilterState>(() =>
    createDefaultTenantFilters()
  );
  const [bookingFilters, setBookingFilters] = useState<BookingFilterState>(() =>
    createDefaultBookingFilters()
  );
  const [tenantFilterSheetVisible, setTenantFilterSheetVisible] = useState(false);
  const [bookingFilterSheetVisible, setBookingFilterSheetVisible] = useState(false);
  const [propertySheetVisible, setPropertySheetVisible] = useState(false);
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [cancelBookingId, setCancelBookingId] = useState<string | null>(null);
  const pendingCancelBookingIdRef = useRef<string | null>(null);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  const actorName =
    [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim() || undefined;
  const reviewBooking = useMemo(
    () => (reviewBookingId ? bookings.find((b) => b.id === reviewBookingId) ?? null : null),
    [bookings, reviewBookingId]
  );
  const cancelTargetBooking = useMemo(
    () => (cancelBookingId ? bookings.find((b) => b.id === cancelBookingId) ?? null : null),
    [bookings, cancelBookingId]
  );
  const reviewPropertyName = useMemo(() => {
    if (!reviewBooking) return 'Property';
    return properties.find((p) => p.id === reviewBooking.propertyId)?.name ?? 'Property';
  }, [properties, reviewBooking]);

  const activeTenantFilterCount = useMemo(
    () => countActiveTenantFilters(tenantFilters),
    [tenantFilters]
  );
  const activeBookingFilterCount = useMemo(
    () => countActiveBookingFilters(bookingFilters),
    [bookingFilters]
  );

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 4;
    setIsScrolled((prev) => (prev === next ? prev : next));
  };

  const activeDataset = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return {
      properties,
      rooms: rooms.filter((r) => propertyIds.has(r.propertyId)),
      tenants: tenants.filter(
        (t) => propertyIds.has(t.propertyId) && (isDemoMode || !MOCK_TENANT_IDS.has(t.id))
      ),
      staff: staff.filter((s) => propertyIds.has(s.propertyId)),
      financialRecords: financialRecords.filter((f) => propertyIds.has(f.propertyId)),
    };
  }, [isDemoMode, properties, rooms, tenants, staff, financialRecords]);

  const summary = useMemo(
    () =>
      computeTenantsSummary(
        activeDataset,
        activeTenantStatuses,
        selectedPropertyId,
        bookings
      ),
    [activeDataset, activeTenantStatuses, selectedPropertyId, bookings]
  );

  const bookingsSummary = useMemo(
    () => computeBookingsSummary(bookings, selectedPropertyId),
    [bookings, selectedPropertyId]
  );

  const availableRoomNumbers = useMemo(() => {
    const set = new Set<string>();
    for (const room of activeDataset.rooms) {
      if (room.roomNumber?.trim()) set.add(room.roomNumber.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [activeDataset.rooms]);

  const activeTenantsList = useMemo(() => {
    const propertyMap = new Map(properties.map((p) => [p.id, p.name]));
    const statusMap = new Map(activeTenantStatuses.map((s) => [s.tenantId, s.status]));
    const dueByTenant = new Map<string, number>();

    for (const record of activeDataset.financialRecords) {
      if (record.type !== 'due' || record.paymentStatus === 'paid' || !record.tenantId) continue;
      dueByTenant.set(record.tenantId, (dueByTenant.get(record.tenantId) ?? 0) + record.amount);
    }

    const baseScope =
      tenantFilters.propertyIds.length > 0 ? ALL_PROPERTIES_ID : selectedPropertyId;

    return filterByProperty(activeDataset.tenants, baseScope).map((tenant) => {
      const status = statusMap.get(tenant.id);
      const displayPhone =
        tenant.phone ||
        (tenant.phoneNumber
          ? formatTenantPhone(tenant.phoneCountryCode ?? '+91', tenant.phoneNumber)
          : undefined);
      return {
        tenant,
        propertyName: propertyMap.get(tenant.propertyId) ?? 'Property',
        displayPhone,
        pendingDueAmount: dueByTenant.get(tenant.id) ?? 0,
        statusLabel:
          status === 'notice'
            ? 'Under Notice'
            : status === 'ready_to_move_out'
              ? 'Ready to Move Out'
              : 'Active',
        isNotice: status === 'notice' || status === 'ready_to_move_out',
      };
    });
  }, [
    activeDataset.financialRecords,
    activeDataset.tenants,
    activeTenantStatuses,
    properties,
    selectedPropertyId,
    tenantFilters.propertyIds.length,
  ]);

  const trimmedSearchQuery = searchQuery.trim();
  const isSearching = trimmedSearchQuery.length > 0;

  const filteredActiveTenants = useMemo(
    () =>
      filterAndSortTenants({
        items: activeTenantsList,
        statusAssignments: activeTenantStatuses,
        financialRecords: activeDataset.financialRecords,
        searchQuery,
        filters: tenantFilters,
      }),
    [activeTenantsList, activeTenantStatuses, activeDataset.financialRecords, searchQuery, tenantFilters]
  );

  const filteredBookings = useMemo(
    () =>
      filterAndSortBookings({
        bookings,
        selectedPropertyId,
        searchQuery: bookingSearchQuery,
        filters: bookingFilters,
      }),
    [bookings, selectedPropertyId, bookingSearchQuery, bookingFilters]
  );

  const totalSearchMatches = filteredActiveTenants.length;

  const handleCall = async (phone?: string) => {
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

  const handleWhatsApp = async (phone?: string) => {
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

  const handleAddNewProperty = () => {
    openAddPropertyModal();
  };

  const handlePressAddTenant = () => {
    if (selectedPropertyId && selectedPropertyId !== ALL_PROPERTIES_ID) {
      router.push({
        pathname: '/tenants/add-tenant',
        params: { propertyId: selectedPropertyId },
      });
      return;
    }
    router.push('/tenants/add-tenant');
  };

  const handlePressNewBooking = () => {
    if (selectedPropertyId && selectedPropertyId !== ALL_PROPERTIES_ID) {
      router.push({
        pathname: '/tenants/add-tenant',
        params: { mode: 'booking', propertyId: selectedPropertyId },
      });
      return;
    }
    router.push({
      pathname: '/tenants/add-tenant',
      params: { mode: 'booking' },
    });
  };

  const hasProperties = properties.length > 0;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedTopSafeAreaTint />
      <View style={styles.container}>
        <StickyHeaderSurface gradientId="tenantsHeaderGrad" paddingBottom={12} gap={10}>
          <View style={styles.topHeader}>
            <Text style={styles.title}>Tenants</Text>

            <Pressable
              onPress={() => setPropertySheetVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={`Property: ${selectedPropertyLabel}. Tap to change property.`}
              style={({ pressed }) => [styles.propertyPill, pressed && styles.pressed]}>
              <Text
                style={styles.propertyPillText}
                numberOfLines={1}
                ellipsizeMode="tail">
                {selectedPropertyLabel}
              </Text>
              <ChevronDown
                size={15}
                color={Colors.light.textSecondary}
                strokeWidth={2.2}
                style={styles.propertyPillChevron}
              />
            </Pressable>
          </View>

          <TenantsSectionTabs
            activeSection={activeSection}
            onChangeSection={setActiveSection}
          />

          {activeSection === 'tenants' ? (
            <View style={styles.searchFilterRow}>
              <View style={styles.searchFlex}>
                <FinanceSearchBar
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder='Search "Raghav" or "Room 101"'
                  accessibilityLabel='Search tenants by name or room'
                />
              </View>
              <Pressable
                onPress={() => setTenantFilterSheetVisible(true)}
                accessibilityRole="button"
                accessibilityLabel="Filter tenants"
                style={({ pressed }) => [
                  styles.filterIconBtn,
                  activeTenantFilterCount > 0 && styles.filterIconBtnActive,
                  pressed && styles.pressed,
                ]}>
                <SlidersHorizontal
                  size={18}
                  color={activeTenantFilterCount > 0 ? Colors.light.primary : Colors.light.text}
                  strokeWidth={2}
                />
                {activeTenantFilterCount > 0 ? (
                  <View style={styles.filterBadge}>
                    <Text style={styles.filterBadgeText}>{activeTenantFilterCount}</Text>
                  </View>
                ) : null}
              </Pressable>
            </View>
          ) : (
            <View style={styles.searchFilterRow}>
              <View style={styles.searchFlex}>
                <FinanceSearchBar
                  value={bookingSearchQuery}
                  onChangeText={setBookingSearchQuery}
                  placeholder='Search "Raghav" or "Room 101"'
                  accessibilityLabel='Search bookings by name, phone, or room'
                />
              </View>
              <Pressable
                onPress={() => setBookingFilterSheetVisible(true)}
                accessibilityRole="button"
                accessibilityLabel="Filter bookings"
                style={({ pressed }) => [
                  styles.filterIconBtn,
                  activeBookingFilterCount > 0 && styles.filterIconBtnActive,
                  pressed && styles.pressed,
                ]}>
                <SlidersHorizontal
                  size={18}
                  color={activeBookingFilterCount > 0 ? Colors.light.primary : Colors.light.text}
                  strokeWidth={2}
                />
                {activeBookingFilterCount > 0 ? (
                  <View style={styles.filterBadge}>
                    <Text style={styles.filterBadgeText}>{activeBookingFilterCount}</Text>
                  </View>
                ) : null}
              </Pressable>
            </View>
          )}
        </StickyHeaderSurface>

        <View style={styles.scrollArea}>
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: 80 + fabBottomOffset },
            ]}
            onScroll={handleScroll}
            scrollEventThrottle={32}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <BrandedBodyFade gradientId="tenantsBodyTopGradient" />
            <View style={styles.bodyInner}>

            {isLoading ? (
              <TenantsLoadingState />
            ) : errorMessage ? (
              <TenantsErrorState
                message={errorMessage}
                onRetry={() => setErrorMessage(null)}
              />
            ) : !hasProperties ? (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconWrap}>
                  <Building2 size={24} color={Colors.light.primary} strokeWidth={1.9} />
                </View>
                <Text style={styles.emptyTitle}>No properties added yet</Text>
                <Text style={styles.emptyMessage}>
                  Add a property first to view tenant counts, status lists, and upcoming bookings.
                </Text>
              </View>
            ) : activeSection === 'tenants' ? (
              <View style={styles.sectionBody}>
                <TenantsSummaryRow summary={summary} />

                {(isSearching || activeTenantFilterCount > 0) && totalSearchMatches === 0 ? (
                  <View style={styles.emptyCard}>
                    <View style={styles.emptyIconWrap}>
                      <SearchX size={22} color={Colors.light.primary} strokeWidth={1.9} />
                    </View>
                    <Text style={styles.emptyTitle}>No matching tenants</Text>
                    <Text style={styles.emptyMessage}>
                      No tenants match your current search or filters in {selectedPropertyLabel}.
                    </Text>
                    <Pressable
                      onPress={() => {
                        setSearchQuery('');
                        setTenantFilters(createDefaultTenantFilters());
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Clear search and filters"
                      style={({ pressed }) => [
                        styles.clearSearchButton,
                        pressed && styles.pressed,
                      ]}>
                      <Text style={styles.clearSearchButtonText}>Reset search & filters</Text>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    {filteredActiveTenants.length > 0 ? (
                      <View style={styles.activeList}>
                        {filteredActiveTenants.map(
                        ({
                          tenant,
                          propertyName,
                          displayPhone,
                          pendingDueAmount,
                          statusLabel,
                          isNotice,
                        }) => {
                          return (
                            <View key={tenant.id} style={styles.activeCard}>
                              <Pressable
                                onPress={() =>
                                  router.push({
                                    pathname: '/tenants/[tenantId]',
                                    params: { tenantId: tenant.id },
                                  })
                                }
                                accessibilityRole="button"
                                accessibilityLabel={`Open details for ${tenant.name}`}
                                style={({ pressed }) => [
                                  styles.activeTopRow,
                                  pressed && styles.pressed,
                                ]}>
                                <TenantAvatar
                                  name={tenant.name}
                                  avatarUri={tenant.avatarUri}
                                  size={44}
                                />
                                <View style={styles.activeInfo}>
                                  <View style={styles.activeNameRow}>
                                    <Text style={styles.activeName} numberOfLines={1}>
                                      {tenant.name}
                                    </Text>
                                    <View
                                      style={[
                                        styles.activeStatusBadge,
                                        isNotice ? styles.badgeDue : styles.badgeOk,
                                      ]}>
                                      <Text
                                        style={[
                                          styles.activeStatusText,
                                          isNotice ? styles.badgeDueText : styles.badgeOkText,
                                        ]}>
                                        {statusLabel}
                                      </Text>
                                    </View>
                                  </View>
                                  <View style={styles.activeMetaRow}>
                                    <Home size={12.5} color={Colors.light.primary} strokeWidth={2} />
                                    <Text style={styles.activeMeta} numberOfLines={1}>
                                      Room {tenant.roomNumber} · {tenant.bedLabel} · {propertyName}
                                    </Text>
                                  </View>
                                  {displayPhone ? (
                                    <Text style={styles.activeSubMeta} numberOfLines={1}>
                                      {displayPhone}
                                      {tenant.rentAmount !== undefined
                                        ? ` · ${formatInrAmount(tenant.rentAmount)}/mo`
                                        : ''}
                                    </Text>
                                  ) : null}
                                </View>
                              </Pressable>

                              <View style={styles.activeFooterRow}>
                                <Text style={styles.activeDueLabel}>
                                  Pending Dues:{' '}
                                  <Text
                                    style={
                                      pendingDueAmount > 0
                                        ? styles.activeDueDanger
                                        : styles.activeDueOk
                                    }>
                                    {formatInrAmount(pendingDueAmount)}
                                  </Text>
                                </Text>

                                <View style={styles.activeIconActions}>
                                  <Pressable
                                    onPress={() => handleCall(displayPhone)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Call ${tenant.name}`}
                                    style={({ pressed }) => [
                                      styles.contactBtn,
                                      pressed && styles.pressed,
                                    ]}>
                                    <Phone size={15} color={Colors.light.primary} strokeWidth={2} />
                                  </Pressable>
                                  <Pressable
                                    onPress={() => handleWhatsApp(displayPhone)}
                                    accessibilityRole="button"
                                    accessibilityLabel={`WhatsApp ${tenant.name}`}
                                    style={({ pressed }) => [
                                      styles.contactBtn,
                                      styles.whatsappBtn,
                                      pressed && styles.pressed,
                                    ]}>
                                    <MessageCircle size={15} color={Colors.light.successText} strokeWidth={2} />
                                  </Pressable>
                                </View>
                              </View>
                            </View>
                          );
                        }
                      )}
                      </View>
                    ) : !isSearching ? (
                      <View style={styles.emptyCard}>
                        <View style={styles.emptyIconWrap}>
                          <Users size={22} color={Colors.light.primary} strokeWidth={1.8} />
                        </View>
                        <Text style={styles.emptyTitle}>No active tenants yet</Text>
                        <Text style={styles.emptyMessage}>
                          Tap Add Tenant to assign your first tenant to an available room.
                        </Text>
                      </View>
                    ) : null}
                  </>
                )}
              </View>
            ) : (
              <View style={styles.sectionBody}>
                {/* 3 Booking Summary Cards */}
                <View style={styles.bookingSummaryRow}>
                  <View style={styles.bookingSummaryCard}>
                    <Text style={[styles.bookingSummaryValue, { color: Colors.light.primary }]}>
                      {bookingsSummary.todayCount}
                    </Text>
                    <Text style={styles.bookingSummaryLabel}>Today Booking</Text>
                  </View>
                  <View style={styles.bookingSummaryCard}>
                    <Text style={[styles.bookingSummaryValue, { color: Colors.light.primary }]}>
                      {bookingsSummary.yesterdayCount}
                    </Text>
                    <Text style={styles.bookingSummaryLabel}>Yesterday Booking</Text>
                  </View>
                  <View style={styles.bookingSummaryCard}>
                    <Text style={[styles.bookingSummaryValue, { color: Colors.light.primary }]}>
                      {bookingsSummary.last7DaysCount}
                    </Text>
                    <Text style={styles.bookingSummaryLabel}>7 Day Booking</Text>
                  </View>
                </View>

                {/* Move-In History Banner */}
                <Pressable
                  onPress={() => router.push('/bookings/history')}
                  accessibilityRole="button"
                  accessibilityLabel="Open Move-In History"
                  style={({ pressed }) => [styles.historyBanner, pressed && styles.pressed]}>
                  <View style={styles.historyBannerLeft}>
                    <Zap size={16} color={Colors.light.due} strokeWidth={2.4} />
                    <Text style={styles.historyBannerText}>Move-In History</Text>
                  </View>
                  <ArrowRightCircle size={18} color={Colors.light.due} strokeWidth={2.1} />
                </Pressable>

                {filteredBookings.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <View style={styles.emptyIconWrap}>
                      <CalendarPlus size={22} color={Colors.light.primary} strokeWidth={1.9} />
                    </View>
                    <Text style={styles.emptyTitle}>No bookings found</Text>
                    <Text style={styles.emptyMessage}>
                      {bookingSearchQuery.trim() || activeBookingFilterCount > 0
                        ? 'Try clearing your booking search or filters.'
                        : 'Tap New Booking to reserve a bed and manage move-ins.'}
                    </Text>
                    {bookingSearchQuery.trim() || activeBookingFilterCount > 0 ? (
                      <Pressable
                        onPress={() => {
                          setBookingSearchQuery('');
                          setBookingFilters(createDefaultBookingFilters());
                        }}
                        style={({ pressed }) => [
                          styles.clearSearchButton,
                          pressed && styles.pressed,
                        ]}>
                        <Text style={styles.clearSearchButtonText}>Reset search & filters</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.activeList}>
                    {filteredBookings.map((booking) => {
                      const isMovedIn = Boolean(booking.linkedTenantId);
                      const statusLabel = isMovedIn
                        ? 'Moved In'
                        : booking.status === 'accepted'
                          ? 'Accepted'
                          : booking.status === 'cancelled'
                            ? 'Cancelled'
                            : 'Waiting';
                      return (
                        <View key={booking.id} style={styles.bookingCard}>
                          <View style={styles.bookingCardTop}>
                            <TenantAvatar name={booking.fullName} size={46} />
                            <View style={styles.bookingCardInfo}>
                              <View style={styles.bookingCardHeaderRow}>
                                <Text style={styles.bookingName} numberOfLines={1}>
                                  {booking.fullName}
                                </Text>
                                <View
                                  style={[
                                    styles.bookingStatusPill,
                                    isMovedIn
                                      ? styles.badgeOk
                                      : booking.status === 'accepted'
                                        ? styles.bookingBadgeAccepted
                                        : booking.status === 'cancelled'
                                          ? styles.bookingBadgeCancelled
                                          : styles.badgeDue,
                                  ]}>
                                  <Text
                                    style={[
                                      styles.bookingStatusText,
                                      isMovedIn
                                        ? styles.badgeOkText
                                        : booking.status === 'accepted'
                                          ? styles.bookingBadgeAcceptedText
                                          : booking.status === 'cancelled'
                                            ? styles.bookingBadgeCancelledText
                                            : styles.badgeDueText,
                                    ]}>
                                    {statusLabel}
                                  </Text>
                                </View>
                              </View>
                              <View style={styles.bookingMetaInline}>
                                <Phone size={12.5} color={Colors.light.primary} />
                                <Text style={styles.bookingMetaText}>{booking.phone}</Text>
                                <Home size={12.5} color={Colors.light.primary} />
                                <Text style={styles.bookingMetaText}>Room {booking.roomNumber}</Text>
                              </View>
                            </View>
                          </View>

                          <View style={styles.bookingCardBottom}>
                            <View style={styles.bookingDateCol}>
                              <Text style={styles.bookingDateLabel}>Booking Date :</Text>
                              <Text style={styles.bookingDateValue}>
                                {formatShortDate(booking.bookingDate)}
                              </Text>
                            </View>
                            <View style={styles.bookingDateCol}>
                              <Text style={styles.bookingDateLabel}>Joining Date :</Text>
                              <Text style={styles.bookingDateValue}>
                                {formatShortDate(booking.expectedMoveInDate)}
                              </Text>
                            </View>
                            <Pressable
                              onPress={() => setReviewBookingId(booking.id)}
                              accessibilityRole="button"
                              accessibilityLabel={`Review booking for ${booking.fullName}`}
                              style={({ pressed }) => [
                                styles.reviewBtn,
                                pressed && styles.pressed,
                              ]}>
                              <Text style={styles.reviewBtnText}>Review</Text>
                            </Pressable>
                          </View>
                        </View>
                      );
                    })}
                    <Text style={styles.bookingCountFooter}>
                      Showing all {filteredBookings.length}{' '}
                      {filteredBookings.length === 1 ? 'item' : 'items'}
                    </Text>
                  </View>
                )}
              </View>
            )}

            {isDemoMode ? (
              <Text style={styles.mockFooterNote}>
                Mock data preview · Sample records shown for UI testing only.
              </Text>
            ) : null}
            </View>
          </ScrollView>

          <StickyHeaderBottomFade fadeId="tenantsHeaderFade" isScrolled={isScrolled} />
        </View>

        <Pressable
          onPress={activeSection === 'tenants' ? handlePressAddTenant : handlePressNewBooking}
          accessibilityRole="button"
          accessibilityLabel={activeSection === 'tenants' ? 'Add Tenant' : 'New Booking'}
          style={({ pressed }) => [
            styles.fab,
            { bottom: fabBottomOffset },
            pressed && styles.fabPressed,
          ]}>
          {activeSection === 'tenants' ? (
            <UserPlus size={19} color={Colors.light.surface} strokeWidth={2.2} />
          ) : (
            <CalendarPlus size={19} color={Colors.light.surface} strokeWidth={2.2} />
          )}
          <Text style={styles.fabLabel}>
            {activeSection === 'tenants' ? 'Add Tenant' : 'New Booking'}
          </Text>
        </Pressable>
      </View>

      <PropertySelectionSheet
        visible={propertySheetVisible}
        properties={properties}
        selectedPropertyId={selectedPropertyId}
        onClose={() => setPropertySheetVisible(false)}
        onSelect={selectProperty}
        onAddNewProperty={handleAddNewProperty}
      />

      <TenantsFilterSheet
        visible={tenantFilterSheetVisible}
        filters={tenantFilters}
        properties={properties}
        availableRooms={availableRoomNumbers}
        onApply={setTenantFilters}
        onClose={() => setTenantFilterSheetVisible(false)}
      />

      <BookingsFilterSheet
        visible={bookingFilterSheetVisible}
        filters={bookingFilters}
        properties={properties}
        availableRooms={availableRoomNumbers}
        onApply={setBookingFilters}
        onClose={() => setBookingFilterSheetVisible(false)}
      />

      <BookingReviewSheet
        visible={reviewBookingId !== null && reviewBooking !== null}
        booking={reviewBooking}
        propertyName={reviewPropertyName}
        onClose={() => {
          pendingCancelBookingIdRef.current = null;
          setReviewBookingId(null);
        }}
        onDismiss={() => {
          const nextCancelId = pendingCancelBookingIdRef.current;
          if (nextCancelId) {
            pendingCancelBookingIdRef.current = null;
            setCancelBookingId(nextCancelId);
          }
        }}
        onAccept={(booking) => {
          const result = acceptAndMoveInBooking(booking.id, { actorName });
          if (!result.ok) {
            setReviewBookingId(null);
            setNotice({ title: 'Cannot Accept Booking', message: result.message });
            return;
          }
          setReviewBookingId(null);
        }}
        onRequestCancel={(booking) => {
          pendingCancelBookingIdRef.current = booking.id;
          setReviewBookingId(null);
        }}
        onEdit={(booking) => {
          pendingCancelBookingIdRef.current = null;
          setReviewBookingId(null);
          router.push({
            pathname: '/tenants/add-tenant',
            params: { mode: 'booking', editBookingId: booking.id },
          });
        }}
        onViewTenant={(tenantId) => {
          pendingCancelBookingIdRef.current = null;
          setReviewBookingId(null);
          router.push({
            pathname: '/tenants/[tenantId]',
            params: { tenantId },
          });
        }}
      />

      <CancelBookingSheet
        visible={cancelBookingId !== null && cancelTargetBooking !== null}
        booking={cancelTargetBooking}
        onKeep={() => setCancelBookingId(null)}
        onConfirmCancel={(reason) => {
          if (!cancelTargetBooking) return;
          const result = cancelBooking(cancelTargetBooking.id, {
            reason,
            actorName,
          });
          setCancelBookingId(null);
          if (!result.ok) {
            setNotice({ title: 'Cannot Cancel Booking', message: result.message });
          }
        }}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: STICKY_HEADER_TOP_COLOR,
  },
  container: {
    flex: 1,
    position: 'relative',
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollArea: {
    flex: 1,
    position: 'relative',
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollContent: {
    paddingBottom: 118,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: Spacing.two + 4,
  },
  title: {
    ...Typography.pageTitle,
    color: Colors.light.text,
  },
  propertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexShrink: 1,
    minWidth: 0,
    gap: 8,
    maxWidth: '60%',
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  propertyPillText: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  propertyPillChevron: {
    flexShrink: 0,
  },
  bodyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    gap: Spacing.three,
  },
  sectionBody: {
    gap: Spacing.three + 2,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  pendingCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: Spacing.two + 2,
  },
  pendingIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pendingTitle: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
    textAlign: 'center',
  },
  pendingMessage: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  mockFooterNote: {
    fontSize: 11.5,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingTop: Spacing.one,
  },
  fab: {
    position: 'absolute',
    right: Spacing.three,
    bottom: Spacing.three,
    minHeight: 50,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 25,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 12,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 6px 16px rgba(15, 23, 42, 0.2)',
      },
    }),
  },
  fabPressed: {
    opacity: 0.85,
  },
  fabLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  clearSearchButton: {
    marginTop: Spacing.one,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearSearchButtonText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  activeList: {
    gap: Spacing.two + 2,
  },
  activeCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 14,
    gap: 12,
  },
  activeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  activeAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  activeAvatarText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  activeInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  activeNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activeName: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  activeStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  badgeOk: {
    backgroundColor: Colors.light.successMuted,
  },
  badgeDue: {
    backgroundColor: Colors.light.dueMuted,
  },
  activeStatusText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
  },
  badgeOkText: {
    color: Colors.light.successText,
  },
  badgeDueText: {
    color: Colors.light.due,
  },
  activeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  activeMeta: {
    flexShrink: 1,
    fontSize: 13,
    color: Colors.light.textSecondary,
    fontWeight: '500',
  },
  activeSubMeta: {
    fontSize: 12,
    color: Colors.light.textMuted,
    fontVariant: ['tabular-nums'],
  },
  activeFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  activeDueLabel: {
    flex: 1,
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  activeDueOk: {
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  activeDueDanger: {
    fontWeight: '600',
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  activeIconActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  contactBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whatsappBtn: {
    borderColor: Colors.light.successBorder,
    backgroundColor: Colors.light.successMuted,
  },
  pressed: {
    opacity: 0.74,
  },
  searchFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchFlex: {
    flex: 1,
  },
  filterIconBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterIconBtnActive: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  filterBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.light.surface,
  },
  bookingSummaryRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  bookingSummaryCard: {
    flex: 1,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 10,
    paddingVertical: 12,
    gap: 5,
  },
  bookingSummaryValue: {
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  bookingSummaryLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.text,
  },
  historyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FEF6E4',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F3D28A',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  historyBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  historyBannerText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#9A6300',
  },
  bookingCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 14,
    gap: 12,
  },
  bookingCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bookingCardInfo: {
    flex: 1,
    gap: 6,
  },
  bookingCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bookingName: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  bookingStatusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  bookingBadgeAccepted: {
    backgroundColor: Colors.light.primaryMuted,
  },
  bookingBadgeCancelled: {
    backgroundColor: Colors.light.expenseMuted,
  },
  bookingStatusText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  bookingBadgeAcceptedText: {
    color: Colors.light.primary,
  },
  bookingBadgeCancelledText: {
    color: Colors.light.expense,
  },
  bookingMetaInline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  bookingMetaText: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
    marginRight: 4,
  },
  bookingCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    gap: 8,
  },
  bookingDateCol: {
    gap: 2,
  },
  bookingDateLabel: {
    fontSize: 11.5,
    color: Colors.light.textMuted,
    fontWeight: '500',
  },
  bookingDateValue: {
    fontSize: 13,
    color: Colors.light.text,
    fontWeight: '600',
  },
  reviewBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.surface,
  },
  reviewBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  bookingCountFooter: {
    fontSize: 12.5,
    color: Colors.light.textMuted,
    textAlign: 'center',
    marginTop: 4,
  },
});
