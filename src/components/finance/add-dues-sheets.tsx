import {
  ArrowLeft,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  Users,
  X,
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

import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import type { DueCategory, MockRoom, MockTenant } from '@/types/home';
import { getTodayDateString, isValidDateString } from '@/utils/finance';

/* -------------------------------------------------------------------------- */
/*                               Due Categories                               */
/* -------------------------------------------------------------------------- */

export type AddDueCategoryId =
  | 'manual_rent'
  | 'security_deposit'
  | 'water'
  | 'maintenance'
  | 'fine'
  | 'other';

export type AddDueCategoryOption = {
  id: AddDueCategoryId;
  label: string;
  subtitle: string;
  /** Mapped strictly onto BinRo PG's existing DueCategory union so Rentbook, Finance, and ledger stay compatible. */
  recordCategory: DueCategory;
};

export const ADD_DUE_CATEGORY_OPTIONS: readonly AddDueCategoryOption[] = [
  {
    id: 'manual_rent',
    label: 'Manual Rent',
    subtitle: 'Rent for the period you choose',
    recordCategory: 'Rent',
  },
  {
    id: 'security_deposit',
    label: 'Security Deposit',
    subtitle: 'Refundable on move-out',
    recordCategory: 'Security Deposit',
  },
  {
    id: 'water',
    label: 'Water',
    subtitle: 'Water charges for the period',
    recordCategory: 'Water',
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    subtitle: 'Upkeep or common area charges',
    recordCategory: 'Maintenance',
  },
  {
    id: 'fine',
    label: 'Fine',
    subtitle: 'Penalty, like a late payment or damage',
    recordCategory: 'Fine',
  },
  {
    id: 'other',
    label: 'Other',
    subtitle: 'Name your own, like Gas or Cable TV',
    recordCategory: 'Other',
  },
] as const;

export function getAddDueCategoryOption(
  id: AddDueCategoryId | null
): AddDueCategoryOption | null {
  if (!id) return null;
  return ADD_DUE_CATEGORY_OPTIONS.find((item) => item.id === id) ?? null;
}

/* -------------------------------------------------------------------------- */
/*                        Select Due Category Bottom Sheet                    */
/* -------------------------------------------------------------------------- */

type SelectDueCategorySheetProps = {
  visible: boolean;
  selectedId: AddDueCategoryId | null;
  onSelect: (option: AddDueCategoryOption) => void;
  onClose: () => void;
};

export function SelectDueCategorySheet({
  visible,
  selectedId,
  onSelect,
  onClose,
}: SelectDueCategorySheetProps) {
  const insets = useSafeAreaInsets();

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close due category selection"
      sheetStyle={[
        styles.categorySheet,
        { paddingBottom: Math.max(insets.bottom, Spacing.three) + 6 },
      ]}>
      <View style={styles.sheetHandle} />

      <View style={styles.sheetHeader}>
        <Text style={styles.sheetTitle}>Select Due Category</Text>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={({ pressed }) => [styles.sheetCloseBtn, pressed && styles.pressed]}>
          <X size={18} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <View style={styles.sheetDivider} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        bounces={false}
        contentContainerStyle={styles.categoryList}>
        {ADD_DUE_CATEGORY_OPTIONS.map((option, index) => {
          const selected = option.id === selectedId;
          const isLast = index === ADD_DUE_CATEGORY_OPTIONS.length - 1;

          return (
            <Pressable
              key={option.id}
              onPress={() => {
                onSelect(option);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`${option.label}. ${option.subtitle}`}
              style={({ pressed }) => [
                styles.categoryRow,
                !isLast && styles.categoryRowBorder,
                pressed && styles.categoryRowPressed,
              ]}>
              <View style={styles.categoryTextWrap}>
                <Text
                  style={[
                    styles.categoryLabel,
                    selected && styles.categoryLabelSelected,
                  ]}>
                  {option.label}
                </Text>
                <Text style={styles.categorySubtitle}>{option.subtitle}</Text>
              </View>

              <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                {selected ? <View style={styles.radioInner} /> : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                       Select Tenants / Rooms Full Modal                    */
/* -------------------------------------------------------------------------- */

type SelectionTab = 'rooms' | 'tenants';

type SelectTenantsRoomsModalProps = {
  visible: boolean;
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  propertyNameMap: ReadonlyMap<string, string>;
  showPropertyLabel: boolean;
  selectedTenantIds: readonly string[];
  onConfirm: (tenantIds: string[]) => void;
  onClose: () => void;
};

function getTenantsForRoom(
  room: MockRoom,
  tenants: readonly MockTenant[]
): MockTenant[] {
  return tenants.filter(
    (tenant) =>
      tenant.roomId === room.id ||
      (tenant.propertyId === room.propertyId && tenant.roomNumber === room.roomNumber)
  );
}

export function SelectTenantsRoomsModal({
  visible,
  rooms,
  tenants,
  propertyNameMap,
  showPropertyLabel,
  selectedTenantIds,
  onConfirm,
  onClose,
}: SelectTenantsRoomsModalProps) {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}>
      <SelectTenantsRoomsModalBody
        rooms={rooms}
        tenants={tenants}
        propertyNameMap={propertyNameMap}
        showPropertyLabel={showPropertyLabel}
        initialSelectedTenantIds={selectedTenantIds}
        onConfirm={onConfirm}
        onClose={onClose}
      />
    </Modal>
  );
}

function SelectTenantsRoomsModalBody({
  rooms,
  tenants,
  propertyNameMap,
  showPropertyLabel,
  initialSelectedTenantIds,
  onConfirm,
  onClose,
}: {
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  propertyNameMap: ReadonlyMap<string, string>;
  showPropertyLabel: boolean;
  initialSelectedTenantIds: readonly string[];
  onConfirm: (tenantIds: string[]) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<SelectionTab>('rooms');
  const [searchQuery, setSearchQuery] = useState('');
  const [draftIds, setDraftIds] = useState<Set<string>>(
    () => new Set(initialSelectedTenantIds)
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const roomEntries = useMemo(() => {
    return rooms
      .map((room) => ({
        room,
        tenants: getTenantsForRoom(room, tenants),
        propertyName: propertyNameMap.get(room.propertyId) ?? '',
      }))
      .filter(({ room, propertyName }) => {
        if (!normalizedQuery) return true;
        const label = `room ${room.roomNumber} ${room.floor} ${propertyName}`.toLowerCase();
        return label.includes(normalizedQuery);
      });
  }, [rooms, tenants, propertyNameMap, normalizedQuery]);

  const filteredTenants = useMemo(() => {
    return tenants.filter((tenant) => {
      if (!normalizedQuery) return true;
      const propertyName = propertyNameMap.get(tenant.propertyId) ?? '';
      return `${tenant.name} room ${tenant.roomNumber} ${propertyName}`
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [tenants, propertyNameMap, normalizedQuery]);

  const toggleTenant = (tenantId: string) => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      if (next.has(tenantId)) {
        next.delete(tenantId);
      } else {
        next.add(tenantId);
      }
      return next;
    });
  };

  const toggleRoom = (roomTenants: readonly MockTenant[]) => {
    if (roomTenants.length === 0) return;
    setDraftIds((prev) => {
      const next = new Set(prev);
      const allSelected = roomTenants.every((t) => next.has(t.id));
      for (const tenant of roomTenants) {
        if (allSelected) {
          next.delete(tenant.id);
        } else {
          next.add(tenant.id);
        }
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      if (activeTab === 'rooms') {
        for (const entry of roomEntries) {
          for (const tenant of entry.tenants) {
            next.add(tenant.id);
          }
        }
      } else {
        for (const tenant of filteredTenants) {
          next.add(tenant.id);
        }
      }
      return next;
    });
  };

  const handleDeselectAll = () => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      if (activeTab === 'rooms') {
        for (const entry of roomEntries) {
          for (const tenant of entry.tenants) {
            next.delete(tenant.id);
          }
        }
      } else {
        for (const tenant of filteredTenants) {
          next.delete(tenant.id);
        }
      }
      return next;
    });
  };

  const selectedCount = draftIds.size;
  const confirmLabel =
    selectedCount > 0
      ? activeTab === 'rooms'
        ? `Select Room (${selectedCount})`
        : `Select ${selectedCount === 1 ? 'Tenant' : 'Tenants'} (${selectedCount})`
      : activeTab === 'rooms'
        ? 'Select Room'
        : 'Select Tenants';

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.selectorSafeArea}>
      <BrandedScreenBackground gradientId="selectTenantsRoomsModalBgGrad" />
      {/* Header */}
      <View style={styles.selectorHeader}>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Back to Add Dues"
          style={({ pressed }) => [styles.selectorBackBtn, pressed && styles.pressed]}>
          <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
        <Text style={styles.selectorTitle}>Select Tenants</Text>
      </View>

      <View style={styles.selectorBody}>
        <View style={styles.selectorInner}>
          {/* Segmented Tabs: Rooms | Tenants */}
          <View style={styles.tabRow}>
            <Pressable
              onPress={() => {
                setActiveTab('rooms');
                setSearchQuery('');
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'rooms' }}
              style={({ pressed }) => [
                styles.segmentTab,
                activeTab === 'rooms' && styles.segmentTabActive,
                pressed && styles.pressed,
              ]}>
              <Building2
                size={18}
                color={activeTab === 'rooms' ? Colors.light.text : Colors.light.textSecondary}
                strokeWidth={2}
              />
              <Text
                style={[
                  styles.segmentTabText,
                  activeTab === 'rooms' && styles.segmentTabTextActive,
                ]}>
                Rooms
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                setActiveTab('tenants');
                setSearchQuery('');
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'tenants' }}
              style={({ pressed }) => [
                styles.segmentTab,
                activeTab === 'tenants' && styles.segmentTabActive,
                pressed && styles.pressed,
              ]}>
              <Users
                size={18}
                color={activeTab === 'tenants' ? Colors.light.text : Colors.light.textSecondary}
                strokeWidth={2}
              />
              <Text
                style={[
                  styles.segmentTabText,
                  activeTab === 'tenants' && styles.segmentTabTextActive,
                ]}>
                Tenants
              </Text>
            </Pressable>
          </View>

          {/* Select All / Deselect All */}
          <View style={styles.bulkActionRow}>
            <Pressable
              onPress={handleSelectAll}
              accessibilityRole="button"
              style={({ pressed }) => [styles.bulkBtn, pressed && styles.pressed]}>
              <Text style={styles.bulkBtnText}>Select All</Text>
            </Pressable>
            <Pressable
              onPress={handleDeselectAll}
              accessibilityRole="button"
              style={({ pressed }) => [styles.bulkBtn, pressed && styles.pressed]}>
              <Text style={styles.bulkBtnText}>Deselect All</Text>
            </Pressable>
          </View>

          {/* Search Input */}
          <View style={styles.searchBox}>
            <Search size={18} color={Colors.light.textDisabled} strokeWidth={2} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={
                activeTab === 'rooms' ? 'Search by room name' : 'Search by tenant name'
              }
              placeholderTextColor={Colors.light.textDisabled}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel={
                activeTab === 'rooms' ? 'Search by room name' : 'Search by tenant name'
              }
              style={styles.searchInput}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                onPress={() => setSearchQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search">
                <X size={16} color={Colors.light.textMuted} strokeWidth={2} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Scrollable Cards */}
        <ScrollView
          style={styles.selectorScroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.selectorListContent}>
          <View style={styles.selectorInner}>
            {activeTab === 'rooms' ? (
              roomEntries.length > 0 ? (
                <View style={styles.cardList}>
                  {roomEntries.map(({ room, tenants: roomTenants, propertyName }) => {
                    const count = roomTenants.length;
                    const disabled = count === 0;
                    const allSelected =
                      !disabled && roomTenants.every((tenant) => draftIds.has(tenant.id));
                    const roomTitle = room.floor
                      ? `Room ${room.roomNumber} (${room.floor})`
                      : `Room ${room.roomNumber}`;
                    const subtitle = showPropertyLabel && propertyName
                      ? `${count} ${count === 1 ? 'Tenant' : 'Tenants'} In This Room · ${propertyName}`
                      : `${count} ${count === 1 ? 'Tenant' : 'Tenants'} In This Room`;

                    return (
                      <Pressable
                        key={room.id}
                        disabled={disabled}
                        onPress={() => toggleRoom(roomTenants)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: allSelected, disabled }}
                        accessibilityLabel={`${roomTitle}, ${subtitle}`}
                        style={({ pressed }) => [
                          styles.selectCard,
                          allSelected && styles.selectCardSelected,
                          disabled && styles.selectCardDisabled,
                          pressed && !disabled && styles.pressed,
                        ]}>
                        <View style={styles.roomIconTile}>
                          <Building2 size={21} color={Colors.light.text} strokeWidth={1.85} />
                        </View>

                        <View style={styles.selectCardText}>
                          <Text style={styles.selectCardTitle} numberOfLines={1}>
                            {roomTitle}
                          </Text>
                          <Text style={styles.selectCardSubtitle} numberOfLines={1}>
                            {subtitle}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.checkbox,
                            allSelected && styles.checkboxSelected,
                            disabled && styles.checkboxDisabled,
                          ]}>
                          {allSelected ? (
                            <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyTitle}>No rooms found</Text>
                  <Text style={styles.emptyMessage}>
                    {normalizedQuery
                      ? 'Try searching with a different room name.'
                      : 'Add a room with tenants first to assign dues.'}
                  </Text>
                </View>
              )
            ) : filteredTenants.length > 0 ? (
              <View style={styles.cardList}>
                {filteredTenants.map((tenant) => {
                  const selected = draftIds.has(tenant.id);
                  const propertyName = propertyNameMap.get(tenant.propertyId) ?? '';
                  const subtitle =
                    showPropertyLabel && propertyName
                      ? `Room ${tenant.roomNumber} · ${propertyName}`
                      : `Room ${tenant.roomNumber}`;

                  return (
                    <Pressable
                      key={tenant.id}
                      onPress={() => toggleTenant(tenant.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      accessibilityLabel={`${tenant.name}, ${subtitle}`}
                      style={({ pressed }) => [
                        styles.selectCard,
                        selected && styles.selectCardSelected,
                        pressed && styles.pressed,
                      ]}>
                      <TenantAvatar
                        name={tenant.name}
                        avatarUri={tenant.avatarUri}
                        size={44}
                      />

                      <View style={styles.selectCardText}>
                        <Text style={styles.selectCardTitle} numberOfLines={1}>
                          {tenant.name}
                        </Text>
                        <Text style={styles.selectCardSubtitle} numberOfLines={1}>
                          {subtitle}
                        </Text>
                      </View>

                      <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                        {selected ? (
                          <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>No tenants found</Text>
                <Text style={styles.emptyMessage}>
                  {normalizedQuery
                    ? 'Try searching with a different tenant name.'
                    : 'Add a tenant first to assign dues.'}
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
      </View>

      {/* Bottom Confirm Button */}
      <View
        style={[
          styles.selectorFooter,
          { paddingBottom: Math.max(insets.bottom, Spacing.three) },
        ]}>
        <View style={styles.selectorInner}>
          <Pressable
            onPress={() => onConfirm(Array.from(draftIds))}
            accessibilityRole="button"
            accessibilityLabel={confirmLabel}
            style={({ pressed }) => [
              styles.selectorConfirmBtn,
              selectedCount > 0 && styles.selectorConfirmBtnActive,
              pressed && styles.pressed,
            ]}>
            <Text
              style={[
                styles.selectorConfirmText,
                selectedCount > 0 && styles.selectorConfirmTextActive,
              ]}>
              {confirmLabel}
            </Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Due Date Picker Calendar Modal                     */
/* -------------------------------------------------------------------------- */

const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function parseIsoParts(value: string): { year: number; month: number; day: number } {
  if (isValidDateString(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return { year: y, month: m - 1, day: d };
  }
  const today = getTodayDateString();
  const [y, m, d] = today.split('-').map(Number);
  return { year: y, month: m - 1, day: d };
}

function formatPickerHeaderDate(isoDate: string): { yearLabel: string; dateLabel: string } {
  const { year, month, day } = parseIsoParts(isoDate);
  const dt = new Date(year, month, day);
  return {
    yearLabel: String(year),
    dateLabel: `${SHORT_WEEKDAYS[dt.getDay()]}, ${day} ${SHORT_MONTHS[month]}`,
  };
}

export function formatDueDateDisplay(isoDate: string): string {
  if (!isValidDateString(isoDate)) return '';
  const { year, month, day } = parseIsoParts(isoDate);
  return `${day} ${SHORT_MONTHS[month]} ${year}`;
}

type DueDatePickerModalProps = {
  visible: boolean;
  value: string;
  minDate?: string;
  onConfirm: (isoDate: string) => void;
  onClose: () => void;
};

export function DueDatePickerModal({
  visible,
  value,
  minDate,
  onConfirm,
  onClose,
}: DueDatePickerModalProps) {
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <DueDatePickerModalBody
        initialValue={value}
        minDate={minDate}
        onConfirm={onConfirm}
        onClose={onClose}
      />
    </Modal>
  );
}

function DueDatePickerModalBody({
  initialValue,
  minDate,
  onConfirm,
  onClose,
}: {
  initialValue: string;
  minDate?: string;
  onConfirm: (isoDate: string) => void;
  onClose: () => void;
}) {
  const seedDate = isValidDateString(initialValue)
    ? initialValue
    : minDate && isValidDateString(minDate)
      ? minDate
      : getTodayDateString();
  const initialParts = parseIsoParts(seedDate);

  const [draftDate, setDraftDate] = useState(seedDate);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);

  const header = useMemo(() => formatPickerHeaderDate(draftDate), [draftDate]);

  const cells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) list.push(d);
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <View style={styles.calBackdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={styles.calCard}>
        {/* Header matching Screenshot 6 layout in BinRo PG palette */}
        <View style={styles.calHeader}>
          <Text style={styles.calYear}>{header.yearLabel}</Text>
          <Text style={styles.calDateTitle}>{header.dateLabel}</Text>
        </View>

        <View style={styles.calBody}>
          <View style={styles.calMonthRow}>
            <Pressable
              onPress={handlePrevMonth}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              style={({ pressed }) => [styles.calNavBtn, pressed && styles.pressed]}>
              <ChevronLeft size={20} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.calMonthTitle}>
              {MONTH_NAMES[viewMonth]} {viewYear}
            </Text>
            <Pressable
              onPress={handleNextMonth}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              style={({ pressed }) => [styles.calNavBtn, pressed && styles.pressed]}>
              <ChevronRight size={20} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
          </View>

          <View style={styles.calWeekRow}>
            {WEEKDAY_INITIALS.map((letter, idx) => (
              <Text key={`${letter}-${idx}`} style={styles.calWeekday}>
                {letter}
              </Text>
            ))}
          </View>

          <View style={styles.calGrid}>
            {cells.map((day, idx) => {
              if (day === null) {
                return <View key={`e-${idx}`} style={styles.calDayCell} />;
              }
              const cellIso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const selected = draftDate === cellIso;
              const disabled = Boolean(minDate && isValidDateString(minDate) && cellIso < minDate);

              return (
                <Pressable
                  key={cellIso}
                  disabled={disabled}
                  onPress={() => setDraftDate(cellIso)}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled }}
                  accessibilityLabel={cellIso}
                  style={styles.calDayCell}>
                  <View
                    style={[
                      styles.calDayCircle,
                      selected && styles.calDayCircleSelected,
                    ]}>
                    <Text
                      style={[
                        styles.calDayText,
                        selected && styles.calDayTextSelected,
                        disabled && styles.calDayTextDisabled,
                      ]}>
                      {day}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.calActions}>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              style={({ pressed }) => [styles.calActionBtn, pressed && styles.pressed]}>
              <Text style={styles.calActionText}>CANCEL</Text>
            </Pressable>
            <Pressable
              onPress={() => onConfirm(draftDate)}
              hitSlop={8}
              accessibilityRole="button"
              style={({ pressed }) => [styles.calActionBtn, pressed && styles.pressed]}>
              <Text style={styles.calActionText}>OK</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  /* Category bottom sheet */
  categorySheet: {
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    maxHeight: '82%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 56,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primary,
    marginBottom: 18,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  sheetTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetDivider: {
    height: 1,
    backgroundColor: Colors.light.primaryBorder,
  },
  categoryList: {
    paddingHorizontal: 20,
    paddingTop: 4,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 15,
  },
  categoryRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D6E2F5',
  },
  categoryRowPressed: {
    opacity: 0.72,
  },
  categoryTextWrap: {
    flex: 1,
    gap: 3,
  },
  categoryLabel: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    color: Colors.light.text,
  },
  categoryLabelSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  categorySubtitle: {
    fontSize: 13.5,
    lineHeight: 18,
    color: Colors.light.textMuted,
  },
  radioOuter: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.75,
    borderColor: Colors.light.textDisabled,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 2,
  },
  radioInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.light.primary,
  },

  /* Full-screen tenant/room selector modal */
  selectorSafeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  selectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    backgroundColor: 'transparent',
  },
  selectorBackBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  selectorTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
  },
  selectorBody: {
    flex: 1,
  },
  selectorInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
    marginBottom: 14,
  },
  segmentTab: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  segmentTabActive: {
    backgroundColor: '#DCEAFF',
    borderColor: '#C9DFFA',
  },
  segmentTabText: {
    fontSize: 15,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  segmentTabTextActive: {
    color: Colors.light.text,
    fontWeight: '600',
  },
  bulkActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  bulkBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  bulkBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.text,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  selectorScroll: {
    flex: 1,
  },
  selectorListContent: {
    paddingBottom: Spacing.four,
  },
  cardList: {
    gap: 10,
  },
  selectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
  },
  selectCardSelected: {
    borderColor: Colors.light.primaryBorder,
    backgroundColor: '#F8FBFF',
  },
  selectCardDisabled: {
    opacity: 0.55,
  },
  roomIconTile: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  selectCardText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  selectCardTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
  },
  selectCardSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textMuted,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxSelected: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  checkboxDisabled: {
    backgroundColor: Colors.light.backgroundElement,
    borderColor: Colors.light.border,
  },
  emptyState: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.four,
    alignItems: 'center',
    gap: 6,
    marginTop: Spacing.two,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  selectorFooter: {
    paddingTop: 12,
    backgroundColor: 'transparent',
  },
  selectorConfirmBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: '#D6E4FB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectorConfirmBtnActive: {
    backgroundColor: Colors.light.primary,
  },
  selectorConfirmText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  selectorConfirmTextActive: {
    color: Colors.light.surface,
  },

  /* Calendar date picker modal */
  calBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  calCard: {
    width: '100%',
    maxWidth: 328,
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    overflow: 'hidden',
  },
  calHeader: {
    backgroundColor: Colors.light.primary,
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 16,
    gap: 2,
  },
  calYear: {
    fontSize: 14,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.85)',
  },
  calDateTitle: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
    color: Colors.light.surface,
  },
  calBody: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
  },
  calMonthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  calNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calMonthTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  calWeekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  calWeekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calDayCell: {
    width: '14.2857%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calDayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calDayCircleSelected: {
    backgroundColor: Colors.light.primary,
  },
  calDayText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  calDayTextSelected: {
    color: Colors.light.surface,
    fontWeight: '700',
  },
  calDayTextDisabled: {
    color: Colors.light.textDisabled,
  },
  calActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 16,
    paddingTop: 12,
    paddingHorizontal: 8,
    paddingBottom: 4,
  },
  calActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  calActionText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.primary,
    letterSpacing: 0.4,
  },

  pressed: {
    opacity: 0.72,
  },
});
