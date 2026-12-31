import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Briefcase,
  Building2,
  ChevronLeft,
  ChevronRight,
  Home,
  Phone,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
  X,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { MoveInHistoryFilterSheet } from '@/components/bookings/bookings-filter-sheets';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Radius, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  buildMoveInHistoryItems,
  countActiveMoveInHistoryFilters,
  createDefaultMoveInHistoryFilters,
  filterAndSortMoveInHistory,
} from '@/lib/bookings';
import { formatInrAmount } from '@/lib/room-form';
import type { MoveInHistoryFilterState, MoveInHistoryItem } from '@/types/bookings';
import { ALL_PROPERTIES_ID } from '@/types/home';
import { formatShortDate } from '@/utils/finance';

export default function MoveInHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    properties,
    tenants,
    movedOutTenants,
    tenancyHistory,
    bookings,
    selectedPropertyId,
    selectProperty,
  } = usePropertySelection();

  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<MoveInHistoryFilterState>(() =>
    createDefaultMoveInHistoryFilters()
  );
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);

  const activeFilterCount = useMemo(() => countActiveMoveInHistoryFilters(filters), [filters]);

  const historyItems = useMemo(
    () =>
      buildMoveInHistoryItems({
        bookings,
        tenancyHistory,
        tenants,
        movedOutTenants,
        properties,
        selectedPropertyId:
          filters.propertyIds.length > 0 ? ALL_PROPERTIES_ID : selectedPropertyId,
      }),
    [bookings, tenancyHistory, tenants, movedOutTenants, properties, selectedPropertyId, filters.propertyIds.length]
  );

  const filteredItems = useMemo(
    () =>
      filterAndSortMoveInHistory({
        items: historyItems,
        searchQuery,
        filters,
      }),
    [historyItems, searchQuery, filters]
  );

  const cycleProperty = (direction: -1 | 1) => {
    const cycleIds = [ALL_PROPERTIES_ID, ...properties.map((p) => p.id)];
    const currentIdx = Math.max(0, cycleIds.indexOf(selectedPropertyId));
    const nextIdx = (currentIdx + direction + cycleIds.length) % cycleIds.length;
    selectProperty(cycleIds[nextIdx]);
  };

  const selectedPropLabel = useMemo(() => {
    if (selectedPropertyId === ALL_PROPERTIES_ID) return 'All Properties';
    return properties.find((p) => p.id === selectedPropertyId)?.name ?? 'All Properties';
  }, [properties, selectedPropertyId]);

  const cycleIndexLabel = useMemo(() => {
    const total = properties.length + 1;
    if (selectedPropertyId === ALL_PROPERTIES_ID) return `1/${total}`;
    const idx = properties.findIndex((p) => p.id === selectedPropertyId);
    return idx >= 0 ? `${idx + 2}/${total}` : `1/${total}`;
  }, [properties, selectedPropertyId]);

  const handleOpenItem = (item: MoveInHistoryItem) => {
    if (item.bookingId) {
      router.push({
        pathname: '/bookings/[bookingId]',
        params: { bookingId: item.bookingId },
      });
      return;
    }
    if (item.tenantId && !item.isArchivedTenant) {
      router.push({
        pathname: '/tenants/[tenantId]',
        params: { tenantId: item.tenantId },
      });
    }
  };

  const confirmedCount = filteredItems.filter((item) => item.status === 'moved_in').length;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="bookingsHistoryBgGrad" />
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
        <Text style={styles.headerTitle}>Move-In History</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 20 },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {/* Property Switcher Pill */}
        <View style={styles.propertySwitcher}>
          <Pressable
            onPress={() => cycleProperty(-1)}
            hitSlop={10}
            style={({ pressed }) => [styles.switcherArrow, pressed && styles.pressed]}>
            <ChevronLeft size={18} color={Colors.light.text} />
          </Pressable>
          <View style={styles.switcherCenter}>
            <Building2 size={16} color={Colors.light.primary} />
            <Text style={styles.switcherName} numberOfLines={1}>
              {selectedPropLabel}
            </Text>
            <Text style={styles.switcherIndex}>{cycleIndexLabel}</Text>
          </View>
          <Pressable
            onPress={() => cycleProperty(1)}
            hitSlop={10}
            style={({ pressed }) => [styles.switcherArrow, pressed && styles.pressed]}>
            <ChevronRight size={18} color={Colors.light.text} />
          </Pressable>
        </View>

        {/* Search + Filter */}
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Search size={18} color={Colors.light.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search name, phone or room"
              placeholderTextColor={Colors.light.textMuted}
              style={styles.searchInput}
            />
            {searchQuery.length > 0 ? (
              <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                <X size={16} color={Colors.light.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            onPress={() => setFilterSheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel="Filter move-in history"
            style={({ pressed }) => [
              styles.filterBtn,
              activeFilterCount > 0 && styles.filterBtnActive,
              pressed && styles.pressed,
            ]}>
            <SlidersHorizontal
              size={18}
              color={activeFilterCount > 0 ? Colors.light.primary : Colors.light.text}
            />
            {activeFilterCount > 0 ? (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        {/* Count Banner */}
        <View style={styles.countBanner}>
          <Text style={styles.countBannerLabel}>Confirmed Move-Ins</Text>
          <View style={styles.countPill}>
            <Text style={styles.countPillText}>{confirmedCount}</Text>
          </View>
        </View>

        {filteredItems.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No move-in history found</Text>
            <Text style={styles.emptySubtitle}>
              Accepted bookings and completed tenant move-ins will appear here.
            </Text>
          </View>
        ) : (
          filteredItems.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => handleOpenItem(item)}
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
              <View style={styles.cardTop}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {item.fullName
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0]?.toUpperCase() ?? '')
                      .join('') || 'T'}
                  </Text>
                </View>
                <View style={styles.nameWrap}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.fullName}
                  </Text>
                  <View style={styles.phoneRow}>
                    <Phone size={12} color={Colors.light.textMuted} />
                    <Text style={styles.phoneText}>{item.phone || '—'}</Text>
                  </View>
                </View>
                <View
                  style={[
                    styles.statusPill,
                    item.status === 'moved_in' ? styles.statusMovedIn : styles.statusAccepted,
                  ]}>
                  <Text
                    style={[
                      styles.statusPillText,
                      item.status === 'moved_in'
                        ? styles.statusMovedInText
                        : styles.statusAcceptedText,
                    ]}>
                    {item.status === 'moved_in' ? 'Moved In' : 'Accepted'}
                  </Text>
                </View>
              </View>

              <View style={styles.dateStrip}>
                {item.bookingDate ? (
                  <View style={styles.dateCol}>
                    <Text style={styles.dateColLabel}>Booked On</Text>
                    <Text style={styles.dateColValue}>{formatShortDate(item.bookingDate)}</Text>
                  </View>
                ) : null}
                {item.actualMoveInDate ? (
                  <View style={styles.dateCol}>
                    <Text style={styles.dateColLabel}>Moved In</Text>
                    <Text style={styles.dateColValue}>
                      {formatShortDate(item.actualMoveInDate)}
                    </Text>
                  </View>
                ) : item.expectedMoveInDate ? (
                  <View style={styles.dateCol}>
                    <Text style={styles.dateColLabel}>Expected Move-In</Text>
                    <Text style={styles.dateColValue}>
                      {formatShortDate(item.expectedMoveInDate)}
                    </Text>
                  </View>
                ) : null}
                {item.bookingDate && item.actualMoveInDate && item.expectedMoveInDate ? (
                  <View style={styles.dateCol}>
                    <Text style={styles.dateColLabel}>Expected</Text>
                    <Text style={styles.dateColValue}>
                      {formatShortDate(item.expectedMoveInDate)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.metaStrip}>
                <View style={styles.metaItem}>
                  <Home size={13} color={Colors.light.primary} />
                  <Text style={styles.metaText}>
                    Room {item.roomNumber}
                    {item.bedLabel ? ` (${item.bedLabel})` : ''}
                  </Text>
                </View>
                {item.rentAmount !== undefined ? (
                  <View style={styles.metaItem}>
                    <Wallet size={13} color={Colors.light.primary} />
                    <Text style={styles.metaText}>{formatInrAmount(item.rentAmount)}</Text>
                  </View>
                ) : null}
                {item.securityDeposit !== undefined ? (
                  <View style={styles.metaItem}>
                    <ShieldCheck size={13} color={Colors.light.primary} />
                    <Text style={styles.metaText}>{formatInrAmount(item.securityDeposit)}</Text>
                  </View>
                ) : null}
                {item.profession ? (
                  <View style={styles.metaItem}>
                    <Briefcase size={13} color={Colors.light.primary} />
                    <Text style={styles.metaText}>{item.profession}</Text>
                  </View>
                ) : null}
                {item.isArchivedTenant ? (
                  <Text style={styles.archivedTag}>Checked Out</Text>
                ) : null}
              </View>
            </Pressable>
          ))
        )}

        {filteredItems.length > 0 ? (
          <Text style={styles.footerCount}>
            Showing all {filteredItems.length} {filteredItems.length === 1 ? 'item' : 'items'}
          </Text>
        ) : null}
      </ScrollView>

      <MoveInHistoryFilterSheet
        visible={filterSheetVisible}
        filters={filters}
        properties={properties}
        onApply={setFilters}
        onClose={() => setFilterSheetVisible(false)}
      />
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
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
  headerSpacer: {
    width: 36,
    height: 36,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.three,
    gap: 12,
  },
  propertySwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  switcherArrow: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switcherCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  switcherName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Colors.light.text,
    maxWidth: '72%',
  },
  switcherIndex: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchBox: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: Colors.light.text,
  },
  filterBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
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
  countBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  countBannerLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  countPill: {
    minWidth: 26,
    height: 24,
    borderRadius: 8,
    backgroundColor: Colors.light.successMuted,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  countPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.light.success,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 28,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  emptySubtitle: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    gap: 12,
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  nameWrap: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 15.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  phoneText: {
    fontSize: 12.5,
    color: Colors.light.textMuted,
    fontWeight: '500',
  },
  statusPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusMovedIn: {
    backgroundColor: Colors.light.successMuted,
  },
  statusAccepted: {
    backgroundColor: Colors.light.primaryMuted,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusMovedInText: {
    color: Colors.light.success,
  },
  statusAcceptedText: {
    color: Colors.light.primary,
  },
  dateStrip: {
    flexDirection: 'row',
    backgroundColor: '#EEF4FF',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    justifyContent: 'space-around',
    gap: 8,
  },
  dateCol: {
    alignItems: 'center',
    gap: 2,
  },
  dateColLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  dateColValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  metaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    alignItems: 'center',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  archivedTag: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.light.due,
  },
  footerCount: {
    textAlign: 'center',
    fontSize: 12.5,
    color: Colors.light.textMuted,
    marginTop: 6,
  },
  pressed: {
    opacity: 0.72,
  },
});
