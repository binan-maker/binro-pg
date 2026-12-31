import { CalendarDays, Check, X } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CollectionDatePickerModal } from '@/components/finance/record-payment-steps';
import { BrandedSheetBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import type { MockProperty } from '@/types/home';
import {
  createDefaultFinanceFilters,
  FINANCE_DUE_TYPE_FILTER_OPTIONS,
  formatShortDate,
  getFinancialYearLabels,
  type FinanceDatePreset,
  type FinanceFilterState,
  type FinanceOverdueFilter,
  type FinanceSortBy,
} from '@/utils/finance';

type FinanceFilterMode = 'due' | 'collection' | 'refunds';
type FilterCategoryId = 'date' | 'overdue' | 'due_type' | 'sort_by' | 'properties';

type FinanceFilterSheetProps = {
  visible: boolean;
  mode: FinanceFilterMode;
  filters: FinanceFilterState;
  properties: readonly MockProperty[];
  onApply: (next: FinanceFilterState) => void;
  onClose: () => void;
};

const OVERDUE_OPTIONS: readonly { id: FinanceOverdueFilter; label: string }[] = [
  { id: 'all', label: 'All dues' },
  { id: 'any', label: 'Any overdue' },
  { id: '7_plus', label: 'Overdue 7+ days' },
  { id: '10_plus', label: 'Overdue 10+ days' },
  { id: '15_plus', label: 'Overdue 15+ days' },
  { id: '30_plus', label: 'Overdue 30+ days' },
];

export function FinanceFilterSheet({
  visible,
  mode,
  filters,
  properties,
  onApply,
  onClose,
}: FinanceFilterSheetProps) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<FinanceFilterState>(filters);
  const [activeCategory, setActiveCategory] = useState<FilterCategoryId>('date');
  const [activeDatePicker, setActiveDatePicker] = useState<'from' | 'to' | null>(null);

  useEffect(() => {
    if (visible) {
      setDraft({
        ...filters,
        dueTypes: [...filters.dueTypes],
        propertyIds: [...filters.propertyIds],
      });
      setActiveCategory('date');
      setActiveDatePicker(null);
    }
  }, [visible, filters]);

  const { thisFyLabel, lastFyLabel } = useMemo(() => getFinancialYearLabels(), []);

  const dateOptions: readonly { id: FinanceDatePreset; label: string }[] = useMemo(
    () => [
      { id: 'all_time', label: 'All time' },
      { id: 'today', label: 'Today' },
      { id: 'yesterday', label: 'Yesterday' },
      { id: 'this_month', label: 'This Month' },
      { id: 'last_month', label: 'Last Month' },
      { id: 'this_quarter', label: 'This Quarter' },
      { id: 'last_quarter', label: 'Last Quarter' },
      { id: 'this_fy', label: `This Financial Year (${thisFyLabel})` },
      { id: 'last_fy', label: `Last Financial Year (${lastFyLabel})` },
      { id: 'custom', label: 'Custom range' },
    ],
    [thisFyLabel, lastFyLabel]
  );

  const sortOptions: readonly { id: FinanceSortBy; label: string }[] = useMemo(
    () => [
      { id: 'max_amount', label: mode === 'due' ? 'Max due first' : 'Max amount first' },
      { id: 'min_amount', label: mode === 'due' ? 'Min due first' : 'Min amount first' },
      { id: 'recent', label: 'Recent first' },
      { id: 'oldest', label: 'Oldest first' },
    ],
    [mode]
  );

  const categories: readonly { id: FilterCategoryId; label: string; isActive: boolean }[] = useMemo(
    () => {
      const base: { id: FilterCategoryId; label: string; isActive: boolean }[] = [
        {
          id: 'date',
          label: mode === 'due' ? 'Due date' : 'Date',
          isActive: draft.datePreset !== 'all_time',
        },
      ];
      if (mode === 'due') {
        base.push(
          {
            id: 'overdue',
            label: 'Overdue',
            isActive: draft.overdueFilter !== 'all',
          },
          {
            id: 'due_type',
            label: 'Due type',
            isActive: draft.dueTypes.length > 0,
          }
        );
      }
      base.push(
        {
          id: 'sort_by',
          label: 'Sort by',
          isActive: draft.sortBy !== 'max_amount',
        },
        {
          id: 'properties',
          label: 'Properties',
          isActive: draft.propertyIds.length > 0,
        }
      );
      return base;
    },
    [mode, draft]
  );

  const sheetTitle =
    mode === 'due'
      ? 'Filter dues'
      : mode === 'collection'
        ? 'Filter collection'
        : 'Filter refunds';

  const toggleDueType = (value: string) => {
    setDraft((prev) => {
      const exists = prev.dueTypes.includes(value);
      return {
        ...prev,
        dueTypes: exists ? prev.dueTypes.filter((item) => item !== value) : [...prev.dueTypes, value],
      };
    });
  };

  const togglePropertyId = (id: string) => {
    setDraft((prev) => {
      const exists = prev.propertyIds.includes(id);
      return {
        ...prev,
        propertyIds: exists
          ? prev.propertyIds.filter((item) => item !== id)
          : [...prev.propertyIds, id],
      };
    });
  };

  const handleReset = () => {
    setDraft(createDefaultFinanceFilters());
  };

  const handleApply = () => {
    onApply(draft);
    onClose();
  };

  const handleSelectDate = (dateString: string) => {
    if (activeDatePicker === 'from') {
      setDraft((prev) => ({
        ...prev,
        datePreset: 'custom',
        customFrom: dateString,
        customTo: prev.customTo && prev.customTo < dateString ? dateString : prev.customTo,
      }));
    } else if (activeDatePicker === 'to') {
      setDraft((prev) => ({
        ...prev,
        datePreset: 'custom',
        customTo: dateString,
        customFrom: prev.customFrom && prev.customFrom > dateString ? dateString : prev.customFrom,
      }));
    }
    setActiveDatePicker(null);
  };

  const bottomPadding = Math.max(insets.bottom, 14);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close filter sheet"
        />

        <View style={[styles.sheet, { paddingBottom: bottomPadding }]}>
          <BrandedSheetBackground gradientId="financeFilterSheetBgGrad" />
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          <View style={styles.header}>
            <Text style={styles.title}>{sheetTitle}</Text>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
              <X size={20} color={Colors.light.text} strokeWidth={2} />
            </Pressable>
          </View>

          <View style={styles.body}>
            <View style={styles.leftRail}>
              {categories.map((cat) => {
                const selected = activeCategory === cat.id;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => setActiveCategory(cat.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    style={({ pressed }) => [
                      styles.railItem,
                      selected && styles.railItemActive,
                      pressed && styles.pressed,
                    ]}>
                    {selected ? <View style={styles.railIndicator} /> : null}
                    <Text
                      style={[styles.railLabel, selected && styles.railLabelActive]}
                      numberOfLines={2}>
                      {cat.label}
                    </Text>
                    {cat.isActive ? <View style={styles.railDot} /> : null}
                  </Pressable>
                );
              })}
            </View>

            <ScrollView
              style={styles.rightPane}
              contentContainerStyle={styles.rightPaneContent}
              showsVerticalScrollIndicator={false}>
              {activeCategory === 'date' ? (
                <View style={styles.optionList}>
                  {dateOptions.map((option) => {
                    const selected = draft.datePreset === option.id;
                    return (
                      <View key={option.id}>
                        <Pressable
                          onPress={() =>
                            setDraft((prev) => ({ ...prev, datePreset: option.id }))
                          }
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                          <View style={[styles.radioOuter, selected && styles.radioOuterActive]}>
                            {selected ? <View style={styles.radioInner} /> : null}
                          </View>
                          <Text
                            style={[styles.optionText, selected && styles.optionTextActive]}>
                            {option.label}
                          </Text>
                        </Pressable>

                        {option.id === 'custom' && selected ? (
                          <View style={styles.customRangeBox}>
                            <View style={styles.customDateField}>
                              <Text style={styles.customDateLabel}>From</Text>
                              <Pressable
                                onPress={() => setActiveDatePicker('from')}
                                style={styles.customDateBtn}>
                                <CalendarDays
                                  size={16}
                                  color={Colors.light.textSecondary}
                                  strokeWidth={1.9}
                                />
                                <Text
                                  style={[
                                    styles.customDateValue,
                                    !draft.customFrom && styles.customDatePlaceholder,
                                  ]}>
                                  {draft.customFrom
                                    ? formatShortDate(draft.customFrom)
                                    : 'Select date'}
                                </Text>
                                {draft.customFrom ? (
                                  <Pressable
                                    onPress={() =>
                                      setDraft((prev) => ({ ...prev, customFrom: '' }))
                                    }
                                    hitSlop={8}>
                                    <X
                                      size={14}
                                      color={Colors.light.textSecondary}
                                      strokeWidth={2}
                                    />
                                  </Pressable>
                                ) : null}
                              </Pressable>
                            </View>

                            <View style={styles.customDateField}>
                              <Text style={styles.customDateLabel}>To</Text>
                              <Pressable
                                onPress={() => setActiveDatePicker('to')}
                                style={styles.customDateBtn}>
                                <CalendarDays
                                  size={16}
                                  color={Colors.light.textSecondary}
                                  strokeWidth={1.9}
                                />
                                <Text
                                  style={[
                                    styles.customDateValue,
                                    !draft.customTo && styles.customDatePlaceholder,
                                  ]}>
                                  {draft.customTo
                                    ? formatShortDate(draft.customTo)
                                    : 'Select date'}
                                </Text>
                                {draft.customTo ? (
                                  <Pressable
                                    onPress={() =>
                                      setDraft((prev) => ({ ...prev, customTo: '' }))
                                    }
                                    hitSlop={8}>
                                    <X
                                      size={14}
                                      color={Colors.light.textSecondary}
                                      strokeWidth={2}
                                    />
                                  </Pressable>
                                ) : null}
                              </Pressable>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ) : activeCategory === 'overdue' ? (
                <View style={styles.optionList}>
                  {OVERDUE_OPTIONS.map((option) => {
                    const selected = draft.overdueFilter === option.id;
                    return (
                      <Pressable
                        key={option.id}
                        onPress={() =>
                          setDraft((prev) => ({ ...prev, overdueFilter: option.id }))
                        }
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                        <View style={[styles.radioOuter, selected && styles.radioOuterActive]}>
                          {selected ? <View style={styles.radioInner} /> : null}
                        </View>
                        <Text
                          style={[styles.optionText, selected && styles.optionTextActive]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : activeCategory === 'due_type' ? (
                <View style={styles.optionList}>
                  <View style={styles.paneHeaderRow}>
                    <Text style={styles.paneHeaderCaption}>Select due types</Text>
                    <Pressable
                      onPress={() => setDraft((prev) => ({ ...prev, dueTypes: [] }))}
                      hitSlop={8}>
                      <Text style={styles.paneQuickAction}>All</Text>
                    </Pressable>
                  </View>

                  {FINANCE_DUE_TYPE_FILTER_OPTIONS.map((typeOption) => {
                    const checked = draft.dueTypes.includes(typeOption);
                    return (
                      <Pressable
                        key={typeOption}
                        onPress={() => toggleDueType(typeOption)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                        <View style={[styles.checkbox, checked && styles.checkboxActive]}>
                          {checked ? (
                            <Check size={13} color={Colors.light.surface} strokeWidth={2.8} />
                          ) : null}
                        </View>
                        <Text style={[styles.optionText, checked && styles.optionTextActive]}>
                          {typeOption}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : activeCategory === 'sort_by' ? (
                <View style={styles.optionList}>
                  {sortOptions.map((option) => {
                    const selected = draft.sortBy === option.id;
                    return (
                      <Pressable
                        key={option.id}
                        onPress={() => setDraft((prev) => ({ ...prev, sortBy: option.id }))}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                        <View style={[styles.radioOuter, selected && styles.radioOuterActive]}>
                          {selected ? <View style={styles.radioInner} /> : null}
                        </View>
                        <Text
                          style={[styles.optionText, selected && styles.optionTextActive]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.optionList}>
                  <View style={styles.paneHeaderRow}>
                    <Text style={styles.paneHeaderCaption}>Select properties</Text>
                    <Pressable
                      onPress={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
                      hitSlop={8}>
                      <Text style={styles.paneQuickAction}>All</Text>
                    </Pressable>
                  </View>

                  <Pressable
                    onPress={() => setDraft((prev) => ({ ...prev, propertyIds: [] }))}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: draft.propertyIds.length === 0 }}
                    style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                    <View
                      style={[
                        styles.checkbox,
                        draft.propertyIds.length === 0 && styles.checkboxActive,
                      ]}>
                      {draft.propertyIds.length === 0 ? (
                        <Check size={13} color={Colors.light.surface} strokeWidth={2.8} />
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.optionText,
                        draft.propertyIds.length === 0 && styles.optionTextActive,
                      ]}>
                      All Properties
                    </Text>
                  </Pressable>

                  {properties.map((property) => {
                    const checked = draft.propertyIds.includes(property.id);
                    return (
                      <Pressable
                        key={property.id}
                        onPress={() => togglePropertyId(property.id)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked }}
                        style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                        <View style={[styles.checkbox, checked && styles.checkboxActive]}>
                          {checked ? (
                            <Check size={13} color={Colors.light.surface} strokeWidth={2.8} />
                          ) : null}
                        </View>
                        <Text
                          style={[styles.optionText, checked && styles.optionTextActive]}
                          numberOfLines={2}>
                          {property.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          </View>

          <View style={styles.footer}>
            <Pressable
              onPress={handleReset}
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
              style={({ pressed }) => [styles.resetBtn, pressed && styles.pressed]}>
              <Text style={styles.resetBtnText}>Reset</Text>
            </Pressable>

            <Pressable
              onPress={handleApply}
              accessibilityRole="button"
              accessibilityLabel="Apply filters"
              style={({ pressed }) => [styles.applyBtn, pressed && styles.pressed]}>
              <Text style={styles.applyBtnText}>Apply filters</Text>
            </Pressable>
          </View>
        </View>

        <CollectionDatePickerModal
          visible={activeDatePicker !== null}
          value={activeDatePicker === 'from' ? draft.customFrom : draft.customTo}
          onSelect={handleSelectDate}
          onClose={() => setActiveDatePicker(null)}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
  },
  sheet: {
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '82%',
    minHeight: '58%',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.14,
        shadowRadius: 14,
      },
      android: {
        elevation: 14,
      },
    }),
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primary,
    opacity: 0.65,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.outline,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 280,
  },
  leftRail: {
    width: 126,
    backgroundColor: 'rgba(255, 255, 255, 0.48)',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: Colors.light.outline,
    paddingVertical: 6,
  },
  railItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
    position: 'relative',
    gap: 6,
  },
  railItemActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  railIndicator: {
    position: 'absolute',
    left: 0,
    top: 8,
    bottom: 8,
    width: 3,
    borderTopRightRadius: 3,
    borderBottomRightRadius: 3,
    backgroundColor: Colors.light.primary,
  },
  railLabel: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '400',
    color: Colors.light.textSecondary,
  },
  railLabelActive: {
    fontWeight: '600',
    color: Colors.light.primary,
  },
  railDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.light.primary,
    flexShrink: 0,
  },
  rightPane: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  rightPaneContent: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    paddingBottom: 20,
  },
  optionList: {
    gap: 2,
  },
  paneHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingVertical: 6,
    marginBottom: 4,
  },
  paneHeaderCaption: {
    fontSize: 12.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  paneQuickAction: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderRadius: 10,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.6,
    borderColor: Colors.light.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterActive: {
    borderColor: Colors.light.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.light.primary,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.6,
    borderColor: Colors.light.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxActive: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  optionText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '400',
    color: Colors.light.text,
  },
  optionTextActive: {
    fontWeight: '600',
    color: Colors.light.primary,
  },
  customRangeBox: {
    marginLeft: 32,
    marginTop: 4,
    marginBottom: 8,
    gap: 10,
  },
  customDateField: {
    gap: 4,
  },
  customDateLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  customDateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.background,
  },
  customDateValue: {
    flex: 1,
    fontSize: 13.5,
    color: Colors.light.text,
  },
  customDatePlaceholder: {
    color: Colors.light.textMuted,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.four,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.outline,
    backgroundColor: 'transparent',
  },
  resetBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  applyBtn: {
    flex: 1.5,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
