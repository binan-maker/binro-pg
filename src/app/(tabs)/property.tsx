import { useRouter } from 'expo-router';
import { Building2, ChevronDown, CirclePlus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { FinanceSearchBar } from '@/components/finance/finance-search-bar';
import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import {
  PropertyEmptyRoomsState,
  PropertyErrorState,
  PropertyLoadingState,
} from '@/components/property/property-state-views';
import { RoomList } from '@/components/property/room-list';
import { RoomTabs } from '@/components/property/room-tabs';
import { RoomsSummaryRow } from '@/components/property/rooms-summary-row';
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
import { usePropertySelection } from '@/context/property-context';
import { MOCK_ROOMS } from '@/data/mock-home-data';
import { buildRoomShareMessage } from '@/lib/room-form';
import type { RoomListItem, RoomTab } from '@/types/property';
import { buildFilteredRooms, computeRoomsSummary } from '@/utils/rooms';

const MOCK_ROOM_IDS = new Set(MOCK_ROOMS.map((room) => room.id));

export default function PropertyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    properties,
    rooms,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
  } = usePropertySelection();

  const [activeTab, setActiveTab] = useState<RoomTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [propertySheetVisible, setPropertySheetVisible] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = event.nativeEvent.contentOffset.y > 4;
    setIsScrolled((prev) => (prev === next ? prev : next));
  };

  const scopedAllRooms = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return rooms.filter(
      (room) => propertyIds.has(room.propertyId) && !MOCK_ROOM_IDS.has(room.id)
    );
  }, [properties, rooms]);

  const summary = useMemo(
    () => computeRoomsSummary(scopedAllRooms, selectedPropertyId),
    [scopedAllRooms, selectedPropertyId]
  );

  const filteredRooms = useMemo(
    () =>
      buildFilteredRooms(
        scopedAllRooms,
        properties,
        selectedPropertyId,
        activeTab,
        searchQuery
      ),
    [scopedAllRooms, properties, selectedPropertyId, activeTab, searchQuery]
  );

  const handlePressRoom = (room: RoomListItem) => {
    router.push({
      pathname: '/property/[roomId]',
      params: { roomId: room.id },
    });
  };

  const handleShareRoom = async (room: RoomListItem) => {
    const message = buildRoomShareMessage({
      roomNumber: room.roomNumber,
      propertyName: room.propertyName,
      totalBeds: room.totalBeds,
      occupiedBeds: room.occupiedBeds,
      rentPerBed: room.rentPerBed,
      floor: room.floor,
    });

    try {
      await Share.share({
        title: `Room ${room.roomNumber} · ${room.propertyName}`,
        message,
      });
    } catch {
      setNotice({
        title: 'Unable to Share',
        message: 'Sharing is not available on this device right now.',
      });
    }
  };

  const hasProperties = properties.length > 0;
  const hasRoomsForSelection = summary.totalRoomsCount > 0;
  const fabBottomOffset = Math.max(insets.bottom, 10) + 86;

  const showRoomTabs = hasProperties && hasRoomsForSelection;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedTopSafeAreaTint />
      <View style={styles.container}>
        <StickyHeaderSurface
          gradientId="propertyHeaderGrad"
          paddingBottom={showRoomTabs ? 0 : 12}
          gap={10}>
          {/* Header */}
          <View style={styles.topHeader}>
            <Text style={styles.title}>Property</Text>

            <Pressable
              onPress={() => setPropertySheetVisible(true)}
              hitSlop={{ top: 6, bottom: 6, left: 8, right: 4 }}
              accessibilityRole="button"
              accessibilityLabel={`Property: ${selectedPropertyLabel}. Tap to change property.`}
              style={({ pressed }) => [styles.propertyPill, pressed && styles.pressed]}>
              <Text
                style={[
                  styles.propertyPillText,
                  !hasProperties && styles.propertyPillTextEmpty,
                ]}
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

          {/* Category Navigation */}
          {showRoomTabs ? (
            <RoomTabs activeTab={activeTab} onChangeTab={setActiveTab} />
          ) : null}
        </StickyHeaderSurface>

        <View style={styles.scrollArea}>
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: 92 + fabBottomOffset },
            ]}
            onScroll={handleScroll}
            scrollEventThrottle={32}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <BrandedBodyFade gradientId="propertyBodyTopGradient" />
            <View style={styles.inner}>

            {isLoading ? (
              <PropertyLoadingState />
            ) : errorMessage ? (
              <PropertyErrorState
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
                  Add a property first to view rooms, occupancy summaries, and availability.
                </Text>
              </View>
            ) : !hasRoomsForSelection ? (
              <PropertyEmptyRoomsState />
            ) : (
              <View style={styles.contentBody}>
                <FinanceSearchBar
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder='Search "Room 101"'
                  accessibilityLabel="Search rooms by name or number"
                />

                <RoomsSummaryRow summary={summary} />

                <RoomList
                  items={filteredRooms}
                  activeTab={activeTab}
                  selectedPropertyLabel={selectedPropertyLabel}
                  searchQuery={searchQuery}
                  onPressRoom={handlePressRoom}
                  onShareRoom={handleShareRoom}
                />
              </View>
            )}
            </View>
          </ScrollView>

          <StickyHeaderBottomFade fadeId="propertyHeaderFade" isScrolled={isScrolled} />
        </View>

        <Pressable
          onPress={() => router.push('/property/add-room')}
          accessibilityRole="button"
          accessibilityLabel="Add Room"
          style={({ pressed }) => [
            styles.fab,
            { bottom: fabBottomOffset },
            pressed && styles.fabPressed,
          ]}>
          <CirclePlus size={20} color={Colors.light.surface} strokeWidth={2.1} />
          <Text style={styles.fabLabel}>Add Room</Text>
        </Pressable>
      </View>

      <PropertySelectionSheet
        visible={propertySheetVisible}
        properties={properties}
        selectedPropertyId={selectedPropertyId}
        onClose={() => setPropertySheetVisible(false)}
        onSelect={selectProperty}
        onAddNewProperty={openAddPropertyModal}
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
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
  },
  inner: {
    flexGrow: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 14,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: Spacing.two + 4,
  },
  title: {
    flexShrink: 0,
    ...Typography.pageTitle,
    color: Colors.light.text,
  },
  propertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '60%',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
  propertyPillTextEmpty: {
    color: Colors.light.textSecondary,
  },
  contentBody: {
    gap: 14,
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
    borderRadius: 14,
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
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: Spacing.three,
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
        shadowOpacity: 0.18,
        shadowRadius: 12,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 6px 16px rgba(15, 23, 42, 0.18)',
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
  pressed: {
    opacity: 0.72,
  },
});
