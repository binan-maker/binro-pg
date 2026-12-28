import { useRouter } from 'expo-router';
import { Building2, ChevronDown, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FinanceSearchBar } from '@/components/finance/finance-search-bar';
import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import {
  PropertyErrorState,
  PropertyLoadingState,
} from '@/components/property/property-state-views';
import { RoomList } from '@/components/property/room-list';
import { RoomTabs } from '@/components/property/room-tabs';
import { RoomsSummaryRow } from '@/components/property/rooms-summary-row';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_ROOMS } from '@/data/mock-home-data';
import type { RoomListItem, RoomTab } from '@/types/property';
import { buildFilteredRooms, computeRoomsSummary } from '@/utils/rooms';

export default function PropertyScreen() {
  const router = useRouter();
  const {
    properties,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
  } = usePropertySelection();

  const [activeTab, setActiveTab] = useState<RoomTab>('all');
  const [propertySheetVisible, setPropertySheetVisible] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const scopedAllRooms = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return MOCK_ROOMS.filter((room) => propertyIds.has(room.propertyId));
  }, [properties]);

  const summary = useMemo(
    () => computeRoomsSummary(scopedAllRooms, selectedPropertyId),
    [scopedAllRooms, selectedPropertyId]
  );

  const filteredRooms = useMemo(
    () => buildFilteredRooms(scopedAllRooms, properties, selectedPropertyId, activeTab),
    [scopedAllRooms, properties, selectedPropertyId, activeTab]
  );

  const handlePressSearch = () => {
    setNotice({
      title: 'Search — Specification Pending',
      message:
        'Room search fields and filtering criteria have not yet been finalized in PLAN.md.',
      note: 'No search criteria have been invented or enabled yet.',
    });
  };

  const handlePressRoom = (room: RoomListItem) => {
    const statusLabel =
      room.status === 'vacant'
        ? 'Vacant'
        : room.status === 'full'
          ? 'Full'
          : 'Occupied';
    setNotice({
      title: `Room ${room.roomNumber}`,
      message: `${room.floor} · ${room.propertyName}\nOccupancy: ${room.occupiedBeds} / ${room.totalBeds} ${room.totalBeds === 1 ? 'bed' : 'beds'} · Status: ${statusLabel}`,
      note: 'The Room Details screen has not been specified yet.',
    });
  };

  const handleAddNewProperty = () => {
    setNotice({
      title: 'Add New Property',
      message:
        'The Add Property screen route has not been created yet. It will be connected once property creation routes are built.',
    });
  };

  const hasProperties = properties.length > 0;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <View style={styles.container}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.inner}>
            <View style={styles.topHeader}>
              <View>
                <Text style={styles.brand}>BinRo PG</Text>
                <Text style={styles.title}>Property</Text>
              </View>

              <Pressable
                onPress={() => setPropertySheetVisible(true)}
                accessibilityRole="button"
                accessibilityLabel={`Property: ${selectedPropertyLabel}. Tap to change property.`}
                style={({ pressed }) => [styles.propertyPill, pressed && styles.pressed]}>
                <Building2 size={15} color={Colors.light.primary} strokeWidth={2} />
                <Text style={styles.propertyPillText} numberOfLines={1}>
                  {selectedPropertyLabel}
                </Text>
                <ChevronDown size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
              </Pressable>
            </View>

            <Pressable
              onPress={handlePressSearch}
              accessibilityRole="button"
              accessibilityLabel="Search rooms — specification pending"
              style={({ pressed }) => [pressed && styles.pressed]}>
              <View pointerEvents="none">
                <FinanceSearchBar
                  value=""
                  onChangeText={() => {}}
                  placeholder="Search rooms (coming soon)..."
                  accessibilityLabel="Search rooms input placeholder"
                />
              </View>
            </Pressable>

            <RoomTabs activeTab={activeTab} onChangeTab={setActiveTab} />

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
            ) : (
              <View style={styles.contentBody}>
                <RoomsSummaryRow summary={summary} />

                <RoomList
                  items={filteredRooms}
                  activeTab={activeTab}
                  selectedPropertyLabel={selectedPropertyLabel}
                  onPressRoom={handlePressRoom}
                />
              </View>
            )}

            <Text style={styles.mockFooterNote}>
              Mock data preview · Sample rooms shown for UI testing only.
            </Text>
          </View>
        </ScrollView>

        <Pressable
          onPress={() => router.push('/property/add-room')}
          accessibilityRole="button"
          accessibilityLabel="Add Room"
          style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}>
          <Plus size={20} color={Colors.light.surface} strokeWidth={2.4} />
          <Text style={styles.fabLabel}>Add Room</Text>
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
    position: 'relative',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: 96,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingTop: Spacing.three,
  },
  brand: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Colors.light.primary,
  },
  title: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: Colors.light.text,
  },
  propertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '58%',
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
  },
  propertyPillText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  contentBody: {
    gap: Spacing.three,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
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
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  mockFooterNote: {
    fontSize: 11,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingTop: Spacing.one,
  },
  fab: {
    position: 'absolute',
    right: Spacing.three,
    bottom: Spacing.three,
    height: 52,
    paddingHorizontal: 18,
    borderRadius: 26,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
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
  pressed: {
    opacity: 0.74,
  },
});
