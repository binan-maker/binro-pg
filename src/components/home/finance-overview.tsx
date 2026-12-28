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
import { formatINR } from '@/utils/finance';

type FinanceMetricCardConfig = {
  key: keyof FinanceMetrics;
  label: string;
  section: FinanceSection;
  icon: LucideIcon;
};

const FINANCE_METRIC_CARDS: readonly FinanceMetricCardConfig[] = [
  // Due (1-3)
  { key: 'thisMonthDue', label: 'This Month Due', section: 'due', icon: CalendarClock },
  { key: 'previousMonthDue', label: 'Previous Month Due', section: 'due', icon: History },
  { key: 'totalDue', label: 'Total Due', section: 'due', icon: ReceiptIndianRupee },
  // Collection (4-7)
  {
    key: 'todayCollection',
    label: "Today's Collection",
    section: 'collection',
    icon: BanknoteArrowDown,
  },
  {
    key: 'thisMonthCollection',
    label: 'This Month Collection',
    section: 'collection',
    icon: CalendarArrowDown,
  },
  {
    key: 'previousMonthCollection',
    label: 'Previous Month Collection',
    section: 'collection',
    icon: ClockArrowDown,
  },
  { key: 'totalCollection', label: 'Total Collection', section: 'collection', icon: Wallet },
  // Expenses (8-10)
  {
    key: 'thisMonthExpenses',
    label: 'This Month Expenses',
    section: 'expenses',
    icon: CalendarArrowUp,
  },
  {
    key: 'previousMonthExpenses',
    label: 'Previous Month Expenses',
    section: 'expenses',
    icon: ClockArrowUp,
  },
  { key: 'totalExpenses', label: 'Total Expenses', section: 'expenses', icon: BanknoteArrowUp },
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

  const activeOption =
    FILTER_OPTIONS.find((option) => option.id === selectedFilter) ?? FILTER_OPTIONS[0];

  const visibleCards =
    selectedFilter === 'all'
      ? FINANCE_METRIC_CARDS
      : FINANCE_METRIC_CARDS.filter((card) => card.section === selectedFilter);

  const openFilterMenu = () => {
    filterButtonRef.current?.measureInWindow((x, y, width, height) => {
      if (Number.isFinite(y) && Number.isFinite(height)) {
        setAnchor({
          top: y + height + 6,
          right: Math.max(Spacing.three, windowWidth - (x + width)),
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
            accessibilityRole="button"
            accessibilityLabel={`Filter Finance Overview. Current filter: ${activeOption.label}.`}
            style={({ pressed }) => [styles.filterTrigger, pressed && styles.pressed]}>
            <Text style={styles.filterTriggerText}>{activeOption.label}</Text>
            {menuVisible ? (
              <ChevronUp size={15} color={Colors.light.primary} strokeWidth={2.2} />
            ) : (
              <ChevronDown size={15} color={Colors.light.primary} strokeWidth={2.2} />
            )}
          </Pressable>
        </View>
      </View>

      <ScrollView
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
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
              <View style={[styles.iconContainer, { backgroundColor: tone.muted }]}>
                <IconComponent size={28} color={tone.accent} strokeWidth={1.9} />
              </View>

              <View style={styles.textBlock}>
                <Text style={styles.label} numberOfLines={2}>
                  {card.label}
                </Text>
                <Text
                  style={[styles.amount, { color: tone.accent }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit>
                  {formatINR(amount)}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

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
          <View style={[styles.dropdownMenu, { top: anchor.top, right: anchor.right }]}>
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
                  accessibilityState={{ checked: active }}
                  style={({ pressed }) => [
                    styles.menuItem,
                    active && styles.menuItemActive,
                    !isLast && styles.menuDivider,
                    pressed && styles.menuPressed,
                  ]}>
                  <Text style={[styles.menuItemText, active && styles.menuItemTextActive]}>
                    {option.label}
                  </Text>
                  {active ? (
                    <Check size={16} color={Colors.light.primary} strokeWidth={2.4} />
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
    return { accent: Colors.light.due, muted: Colors.light.dueMuted };
  }
  if (section === 'expenses') {
    return { accent: Colors.light.expense, muted: Colors.light.expenseMuted };
  }
  return { accent: Colors.light.primary, muted: Colors.light.primaryMuted };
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
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    color: Colors.light.text,
  },
  filterTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#C5DCDF',
  },
  filterTriggerText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  strip: {
    flexGrow: 0,
  },
  stripContent: {
    paddingHorizontal: Spacing.three,
    gap: 12,
  },
  card: {
    width: 172,
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
    justifyContent: 'space-between',
    gap: 12,
  },
  cardPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  iconContainer: {
    width: 50,
    height: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: {
    gap: 4,
  },
  label: {
    fontSize: 13,
    lineHeight: 17,
    minHeight: 34,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  amount: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  modalRoot: {
    flex: 1,
  },
  dropdownMenu: {
    position: 'absolute',
    width: 164,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.14,
        shadowRadius: 18,
      },
      android: {
        elevation: 8,
      },
      web: {
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
      },
    }),
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  menuItemActive: {
    backgroundColor: Colors.light.primaryMuted,
  },
  menuDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  menuPressed: {
    opacity: 0.78,
  },
  menuItemText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.light.text,
  },
  menuItemTextActive: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.72,
  },
});
