import {
  BanknoteArrowDown,
  BanknoteArrowUp,
  CalendarArrowDown,
  CalendarArrowUp,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  ClockArrowDown,
  ClockArrowUp,
  History,
  ReceiptIndianRupee,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { FinanceFilter, FinanceMetrics, FinanceSection } from '@/types/home';
import { filterFinanceCardsByCategory, formatINR } from '@/utils/finance';

type FinanceMetricCardConfig = {
  key: keyof FinanceMetrics;
  label: string;
  labelLine1: string;
  labelLine2: string;
  section: FinanceSection;
  icon: LucideIcon;
};

const FINANCE_METRIC_CARDS: readonly FinanceMetricCardConfig[] = [
  // Due (1-3)
  {
    key: 'thisMonthDue',
    label: 'This Month Due',
    labelLine1: 'This Month',
    labelLine2: 'Due',
    section: 'due',
    icon: CalendarClock,
  },
  {
    key: 'previousMonthDue',
    label: 'Previous Month Due',
    labelLine1: 'Previous Month',
    labelLine2: 'Due',
    section: 'due',
    icon: History,
  },
  {
    key: 'totalDue',
    label: 'Total Due',
    labelLine1: 'Total',
    labelLine2: 'Due',
    section: 'due',
    icon: ReceiptIndianRupee,
  },
  // Collection (4-7)
  {
    key: 'todayCollection',
    label: "Today's Collection",
    labelLine1: "Today's",
    labelLine2: 'Collection',
    section: 'collection',
    icon: BanknoteArrowDown,
  },
  {
    key: 'thisMonthCollection',
    label: 'This Month Collection',
    labelLine1: 'This Month',
    labelLine2: 'Collection',
    section: 'collection',
    icon: CalendarArrowDown,
  },
  {
    key: 'previousMonthCollection',
    label: 'Previous Month Collection',
    labelLine1: 'Previous Month',
    labelLine2: 'Collection',
    section: 'collection',
    icon: ClockArrowDown,
  },
  {
    key: 'totalCollection',
    label: 'Total Collection',
    labelLine1: 'Total',
    labelLine2: 'Collection',
    section: 'collection',
    icon: Wallet,
  },
  // Expenses (8-10)
  {
    key: 'thisMonthExpenses',
    label: 'This Month Expenses',
    labelLine1: 'This Month',
    labelLine2: 'Expenses',
    section: 'expenses',
    icon: CalendarArrowUp,
  },
  {
    key: 'previousMonthExpenses',
    label: 'Previous Month Expenses',
    labelLine1: 'Previous Month',
    labelLine2: 'Expenses',
    section: 'expenses',
    icon: ClockArrowUp,
  },
  {
    key: 'totalExpenses',
    label: 'Total Expenses',
    labelLine1: 'Total',
    labelLine2: 'Expenses',
    section: 'expenses',
    icon: BanknoteArrowUp,
  },
];

const FILTER_OPTIONS: readonly { id: FinanceFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'due', label: 'Due' },
  { id: 'collection', label: 'Collection' },
  { id: 'expenses', label: 'Expenses' },
];

type DropdownAnchor = {
  top: number;
  right: number;
};

type FinanceOverviewProps = {
  metrics: FinanceMetrics;
  selectedFilter: FinanceFilter;
  onChangeFilter: (filter: FinanceFilter) => void;
  onPressMetric: (section: FinanceSection, metricLabel: string) => void;
};

export function FinanceOverview({
  metrics,
  selectedFilter,
  onChangeFilter,
  onPressMetric,
}: FinanceOverviewProps) {
  const { width: windowWidth } = useWindowDimensions();
  const filterButtonRef = useRef<ComponentRef<typeof View>>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const [anchor, setAnchor] = useState<DropdownAnchor>({ top: 180, right: Spacing.three });

  const cardWidth = Math.min(
    198,
    Math.max(174, Math.round((windowWidth - Spacing.three * 2 - 10) * 0.49))
  );
  const dropdownWidth = Math.min(176, Math.max(140, windowWidth - Spacing.three * 2));

  const activeOption =
    FILTER_OPTIONS.find((option) => option.id === selectedFilter) ?? FILTER_OPTIONS[0];

  const visibleCards = filterFinanceCardsByCategory(FINANCE_METRIC_CARDS, selectedFilter);

  const openFilterMenu = () => {
    filterButtonRef.current?.measureInWindow((x, y, width, height) => {
      if (Number.isFinite(y) && Number.isFinite(height)) {
        const clampedRight = Math.max(
          Spacing.three,
          Math.min(windowWidth - dropdownWidth - Spacing.three, windowWidth - (x + width))
        );
        setAnchor({
          top: y + height + 6,
          right: clampedRight,
        });
      }
      setMenuVisible(true);
    });
  };

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Finance Overview</Text>

        <View ref={filterButtonRef} collapsable={false}>
          <Pressable
            onPress={openFilterMenu}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Filter Finance Overview. Current filter: ${activeOption.label}.`}
            style={({ pressed }) => [styles.filterTrigger, pressed && styles.pressed]}>
            <Text style={styles.filterTriggerText}>{activeOption.label}</Text>
            {menuVisible ? (
              <ChevronUp size={15} color={Colors.light.primary} strokeWidth={2} />
            ) : (
              <ChevronDown size={15} color={Colors.light.primary} strokeWidth={2} />
            )}
          </Pressable>
        </View>
      </View>

      {visibleCards.length > 0 ? (
        <ScrollView
          key={selectedFilter}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.strip}
          contentContainerStyle={styles.stripContent}>
          {visibleCards.map((card) => {
            const IconComponent = card.icon;
            const amount = metrics[card.key];
            const tone = getSectionTone(card.section);

            return (
              <Pressable
                key={card.key}
                onPress={() => onPressMetric(card.section, card.label)}
                accessibilityRole="button"
                accessibilityLabel={`${card.label}: ${formatINR(amount)}. Open Finance ${card.section} section.`}
                style={({ pressed }) => [
                  styles.card,
                  { width: cardWidth },
                  pressed && styles.cardPressed,
                ]}>
                <View style={styles.cardTopRow}>
                  <View style={styles.labelBlock}>
                    <Text style={styles.labelLine} numberOfLines={1} ellipsizeMode="tail">
                      {card.labelLine1}
                    </Text>
                    <Text style={styles.labelLine} numberOfLines={1} ellipsizeMode="tail">
                      {card.labelLine2}
                    </Text>
                  </View>

                  <View style={[styles.iconContainer, { backgroundColor: tone.muted }]}>
                    <IconComponent size={17} color={tone.accent} strokeWidth={1.8} />
                  </View>
                </View>

                <Text
                  style={[styles.amount, { color: tone.text }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}>
                  {formatINR(amount)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>No records available for this category.</Text>
        </View>
      )}

      <Modal
        visible={menuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuVisible(false)}>
        <View style={styles.modalRoot}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setMenuVisible(false)}
            accessibilityLabel="Close filter menu"
          />
          <View
            style={[
              styles.dropdownMenu,
              {
                top: anchor.top,
                right: anchor.right,
                width: dropdownWidth,
              },
            ]}>
            {FILTER_OPTIONS.map((option, index) => {
              const active = selectedFilter === option.id;
              const isLast = index === FILTER_OPTIONS.length - 1;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => {
                    onChangeFilter(option.id);
                    setMenuVisible(false);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active, selected: active }}
                  style={({ pressed }) => [
                    styles.menuItem,
                    active ? styles.menuItemActive : styles.menuItemInactive,
                    !isLast && styles.menuDivider,
                    pressed && styles.menuPressed,
                  ]}>
                  <Text
                    style={[
                      styles.menuItemText,
                      active ? styles.menuItemTextActive : styles.menuItemTextInactive,
                    ]}
                    numberOfLines={1}>
                    {option.label}
                  </Text>
                  {active ? (
                    <Check size={15} color={Colors.light.primary} strokeWidth={2.2} />
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function getSectionTone(section: FinanceSection) {
  if (section === 'due') {
    return { accent: Colors.light.due, text: Colors.light.due, muted: Colors.light.dueMuted };
  }
  if (section === 'expenses') {
    return {
      accent: Colors.light.expense,
      text: Colors.light.expenseText,
      muted: Colors.light.expenseMuted,
    };
  }
  return {
    accent: Colors.light.primary,
    text: Colors.light.primary,
    muted: Colors.light.primaryMuted,
  };
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  heading: {
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  filterTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.primaryBorder,
  },
  filterTriggerText: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  strip: {
    flexGrow: 0,
  },
  stripContent: {
    paddingHorizontal: Spacing.three,
    gap: 11,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
    justifyContent: 'space-between',
    gap: 13,
  },
  cardPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  labelBlock: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  labelLine: {
    fontSize: 14,
    lineHeight: 18.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  iconContainer: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  amount: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  emptyCard: {
    marginHorizontal: Spacing.three,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  modalRoot: {
    flex: 1,
  },
  dropdownMenu: {
    position: 'absolute',
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 14,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 6px 18px rgba(15, 23, 42, 0.12)',
      },
    }),
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  menuItemActive: {
    backgroundColor: Colors.light.primaryMuted,
  },
  menuItemInactive: {
    backgroundColor: Colors.light.surface,
  },
  menuDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  menuPressed: {
    opacity: 0.78,
  },
  menuItemText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14.5,
    lineHeight: 20,
  },
  menuItemTextActive: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  menuItemTextInactive: {
    color: Colors.light.text,
    fontWeight: '400',
  },
  pressed: {
    opacity: 0.72,
  },
});
