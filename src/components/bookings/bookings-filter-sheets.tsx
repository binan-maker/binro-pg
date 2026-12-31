import { useEffect, useMemo, useState } from 'react';
import { Text, View, StyleSheet } from 'react-native';

import {
  SplitFilterCheckboxRow,
  SplitFilterRadioRow,
  SplitFilterSectionHeader,
  SplitFilterSheet,
  type SplitFilterCategory,
} from '@/components/ui/split-filter-sheet';
import { Colors } from '@/constants/theme';
import {
  countActiveBookingFilters,
  countActiveMoveInHistoryFilters,
  createDefaultBookingFilters,
  createDefaultMoveInHistoryFilters,
} from '@/lib/bookings';
import type {
  BookingDatePreset,
  BookingFilterState,
  BookingSortBy,
  BookingStatusFilter,
  MoveInHistoryDatePreset,
  MoveInHistoryFilterState,
  MoveInHistorySortBy,
  MoveInHistoryStatusFilter,
} from '@/types/bookings';
import type { MockProperty } from '@/types/home';

type BookingFilterCategoryId = 'status' | 'date' | 'sort_by' | 'properties' | 'rooms';

const BOOKING_STATUS_OPTIONS: readonly { id: BookingStatusFilter; label: string }[] = [
  { id: 'all', label: 'All bookings' },
  { id: 'pending', label: 'Pending review' },
  { id: 'accepted', label: 'Accepted (awaiting move-in)' },
  { id: 'moved_in', label: 'Moved in' },
  { id: 'cancelled', label: 'Cancelled' },
];

const BOOKING_DATE_OPTIONS: readonly { id: BookingDatePreset; label: string }[] = [
  { id: 'all_time', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last_7_days', label: 'Last 7 days' },
  { id: 'this_month', label: 'This Month' },
];

const BOOKING_SORT_OPTIONS: readonly { id: BookingSortBy; label: string }[] = [
  { id: 'latest_booking', label: 'Latest booking first' },
  { id: 'earliest_booking', label: 'Earliest booking first' },
  { id: 'expected_move_in_asc', label: 'Upcoming move-in first' },
  { id: 'expected_move_in_desc', label: 'Latest move-in first' },
  { id: 'name_asc', label: 'Name (A–Z)' },
];

export function BookingsFilterSheet({
  visible,
  filters,
  properties,
  availableRooms,
  onApply,
  onClose,
}: {
  visible: boolean;
  filters: BookingFilterState;
  properties: readonly MockProperty[];
  availableRooms: readonly string[];
  onApply: (next: BookingFilterState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<BookingFilterState>(filters);
  const [activeCategory, setActiveCategory] = useState<BookingFilterCategoryId>('status');

  useEffect(() => {
    if (visible) {
      setDraft({
        ...filters,
        propertyIds: [...filters.propertyIds],
        roomNumbers: [...filters.roomNumbers],
      });
      setActiveCategory('status');
    }
  }, [visible, filters]);

  const categories: readonly SplitFilterCategory[] = useMemo(
    () => [
      { id: 'status', label: 'Status', isActive: draft.status !== 'all' },
      { id: 'date', label: 'Date range', isActive: draft.datePreset !== 'all_time' },
      { id: 'sort_by', label: 'Sort by', isActive: draft.sortBy !== 'latest_booking' },
      { id: 'properties', label: 'Properties', isActive: draft.propertyIds.length > 0 },
      { id: 'rooms', label: 'Room no.', isActive: draft.roomNumbers.length > 0 },
    ],
    [draft]
  );

  const toggleProperty = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      propertyIds: prev.propertyIds.includes(id)
        ? prev.propertyIds.filter((item) => item !== id)
        : [...prev.propertyIds, id],
    }));
  };

  const toggleRoom = (room: string) => {
    setDraft((prev) => ({
      ...prev,
      roomNumbers: prev.roomNumbers.includes(room)
        ? prev.roomNumbers.filter((item) => item !== room)
        : [...prev.roomNumbers, room],
    }));
  };

  return (
    <SplitFilterSheet
      visible={visible}
      title="Filter bookings"
      categories={categories}
      activeCategoryId={activeCategory}
      onSelectCategory={(id) => setActiveCategory(id as BookingFilterCategoryId)}
      canReset={countActiveBookingFilters(draft) > 0}
      onReset={() => setDraft(createDefaultBookingFilters())}
      onApply={() => {
        onApply(draft);
        onClose();
      }}
      onClose={onClose}>
      {activeCategory === 'status' ? (
        <View>
          <SplitFilterSectionHeader title="Booking status" />
          {BOOKING_STATUS_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.status === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, status: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'date' ? (
        <View>
          <SplitFilterSectionHeader title="Booked on" />
          {BOOKING_DATE_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.datePreset === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, datePreset: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'sort_by' ? (
        <View>
          <SplitFilterSectionHeader title="Sort by" />
          {BOOKING_SORT_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.sortBy === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, sortBy: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'properties' ? (
        <View>
          <SplitFilterSectionHeader
            title="Properties"
            subtitle={draft.propertyIds.length === 0 ? 'Showing all' : `${draft.propertyIds.length} selected`}
            actionLabel="All"
            onAction={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
          />
          <SplitFilterCheckboxRow
            label="All Properties"
            checked={draft.propertyIds.length === 0}
            onPress={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
          />
          {properties.map((prop) => (
            <SplitFilterCheckboxRow
              key={prop.id}
              label={prop.name}
              checked={draft.propertyIds.includes(prop.id)}
              onPress={() => toggleProperty(prop.id)}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'rooms' ? (
        <View>
          <SplitFilterSectionHeader
            title="Room numbers"
            subtitle={draft.roomNumbers.length === 0 ? 'Showing all' : `${draft.roomNumbers.length} selected`}
            actionLabel="All"
            onAction={() => setDraft((prev) => ({ ...prev, roomNumbers: [] }))}
          />
          {availableRooms.length === 0 ? (
            <Text style={styles.emptyHint}>No rooms available for bookings yet.</Text>
          ) : (
            availableRooms.map((roomNo) => (
              <SplitFilterCheckboxRow
                key={roomNo}
                label={`Room ${roomNo}`}
                checked={draft.roomNumbers.includes(roomNo)}
                onPress={() => toggleRoom(roomNo)}
              />
            ))
          )}
        </View>
      ) : null}
    </SplitFilterSheet>
  );
}

type HistoryFilterCategoryId = 'status' | 'date' | 'sort_by' | 'properties';

const HISTORY_STATUS_OPTIONS: readonly { id: MoveInHistoryStatusFilter; label: string }[] = [
  { id: 'all', label: 'All records' },
  { id: 'moved_in', label: 'Moved In' },
  { id: 'accepted', label: 'Accepted (awaiting move-in)' },
];

const HISTORY_DATE_OPTIONS: readonly { id: MoveInHistoryDatePreset; label: string }[] = [
  { id: 'all_time', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
];

const HISTORY_SORT_OPTIONS: readonly { id: MoveInHistorySortBy; label: string }[] = [
  { id: 'latest', label: 'Latest first' },
  { id: 'earliest', label: 'Earliest first' },
  { id: 'name_asc', label: 'Name (A–Z)' },
];

export function MoveInHistoryFilterSheet({
  visible,
  filters,
  properties,
  onApply,
  onClose,
}: {
  visible: boolean;
  filters: MoveInHistoryFilterState;
  properties: readonly MockProperty[];
  onApply: (next: MoveInHistoryFilterState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<MoveInHistoryFilterState>(filters);
  const [activeCategory, setActiveCategory] = useState<HistoryFilterCategoryId>('status');

  useEffect(() => {
    if (visible) {
      setDraft({
        ...filters,
        propertyIds: [...filters.propertyIds],
      });
      setActiveCategory('status');
    }
  }, [visible, filters]);

  const categories: readonly SplitFilterCategory[] = useMemo(
    () => [
      { id: 'status', label: 'Status', isActive: draft.status !== 'all' },
      { id: 'date', label: 'Date range', isActive: draft.datePreset !== 'all_time' },
      { id: 'sort_by', label: 'Sort by', isActive: draft.sortBy !== 'latest' },
      { id: 'properties', label: 'Properties', isActive: draft.propertyIds.length > 0 },
    ],
    [draft]
  );

  const toggleProperty = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      propertyIds: prev.propertyIds.includes(id)
        ? prev.propertyIds.filter((item) => item !== id)
        : [...prev.propertyIds, id],
    }));
  };

  return (
    <SplitFilterSheet
      visible={visible}
      title="Filter move-ins"
      categories={categories}
      activeCategoryId={activeCategory}
      onSelectCategory={(id) => setActiveCategory(id as HistoryFilterCategoryId)}
      canReset={countActiveMoveInHistoryFilters(draft) > 0}
      onReset={() => setDraft(createDefaultMoveInHistoryFilters())}
      onApply={() => {
        onApply(draft);
        onClose();
      }}
      onClose={onClose}>
      {activeCategory === 'status' ? (
        <View>
          <SplitFilterSectionHeader title="Move-in status" />
          {HISTORY_STATUS_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.status === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, status: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'date' ? (
        <View>
          <SplitFilterSectionHeader title="Move-in date" />
          {HISTORY_DATE_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.datePreset === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, datePreset: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'sort_by' ? (
        <View>
          <SplitFilterSectionHeader title="Sort by" />
          {HISTORY_SORT_OPTIONS.map((opt) => (
            <SplitFilterRadioRow
              key={opt.id}
              label={opt.label}
              selected={draft.sortBy === opt.id}
              onPress={() => setDraft((prev) => ({ ...prev, sortBy: opt.id }))}
            />
          ))}
        </View>
      ) : null}

      {activeCategory === 'properties' ? (
        <View>
          <SplitFilterSectionHeader
            title="Properties"
            subtitle={draft.propertyIds.length === 0 ? 'Showing all' : `${draft.propertyIds.length} selected`}
            actionLabel="All"
            onAction={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
          />
          <SplitFilterCheckboxRow
            label="All Properties"
            checked={draft.propertyIds.length === 0}
            onPress={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
          />
          {properties.map((prop) => (
            <SplitFilterCheckboxRow
              key={prop.id}
              label={prop.name}
              checked={draft.propertyIds.includes(prop.id)}
              onPress={() => toggleProperty(prop.id)}
            />
          ))}
        </View>
      ) : null}
    </SplitFilterSheet>
  );
}

const styles = StyleSheet.create({
  emptyHint: {
    fontSize: 13.5,
    color: Colors.light.textMuted,
    paddingVertical: 14,
  },
});
