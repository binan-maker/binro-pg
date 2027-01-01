import {
  Check,
  ChevronDown,
  ChevronUp,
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
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { Colors, Spacing, Typography } from '@/constants/theme';
import type { FinanceFilter, FinanceMetrics, FinanceSection } from '@/types/home';
import { filterFinanceCardsByCategory, formatINR } from '@/utils/finance';

type MetricIconComponent = (props: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) => React.JSX.Element;

const FINANCE_SUMMARY_ICON_SIZE = 28;
const FINANCE_ICON_OUTER_STROKE = 1.25;
const FINANCE_ICON_INNER_STROKE = 1.2;
export const THIS_MONTH_DUE_ICON_COLOR = '#D14348';
export const COLLECTION_MONEY_GREEN = '#16A36A';
export const REFUND_TEAL_GREEN = '#0D9488';

export function DueCalendarRupeeIcon({
  size = FINANCE_SUMMARY_ICON_SIZE,
  color = Colors.light.primary,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x="3"
        y="4.5"
        width="18"
        height="17"
        rx="2.5"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
      />
      <Line
        x1="8"
        y1="2.2"
        x2="8"
        y2="6.2"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
        strokeLinecap="round"
      />
      <Line
        x1="16"
        y1="2.2"
        x2="16"
        y2="6.2"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
        strokeLinecap="round"
      />
      <Line
        x1="3"
        y1="9.2"
        x2="21"
        y2="9.2"
        stroke={color}
        strokeWidth={1.15}
      />
      <Line
        x1="9"
        y1="12.1"
        x2="15"
        y2="12.1"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      <Line
        x1="9"
        y1="14.2"
        x2="15"
        y2="14.2"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      <Path
        d="M10.5 12.1c2.2 0 3.2.85 3.2 2.1 0 1.4-1.15 2.25-3.2 2.25H9.3l4 3.05"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CollectionNotesRupeeIcon({
  size = FINANCE_SUMMARY_ICON_SIZE,
  color = COLLECTION_MONEY_GREEN,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 8V6.2c0-1 .8-1.7 1.7-1.7h12.1c.9 0 1.7.8 1.7 1.7v8.1c0 .9-.8 1.7-1.7 1.7H18"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Rect
        x="2.5"
        y="8"
        width="15.5"
        height="11.5"
        rx="2"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
      />
      <Line
        x1="7.75"
        y1="10.9"
        x2="12.75"
        y2="10.9"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      <Line
        x1="7.75"
        y1="12.8"
        x2="12.75"
        y2="12.8"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      <Path
        d="M9.1 10.9c1.85 0 2.65.72 2.65 1.9 0 1.25-.95 1.95-2.65 1.95H8.05l3.35 2.55"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function RefundRupeeIcon({
  size = FINANCE_SUMMARY_ICON_SIZE,
  color = REFUND_TEAL_GREEN,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle
        cx="11.2"
        cy="12.6"
        r="7.9"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
      />
      <Path
        d="M15.8 6.4A8.6 8.6 0 0 1 19.6 9.5"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
        strokeLinecap="round"
      />
      <Path
        d="M19.8 5.9l-.1 3.7-3.6-.7"
        stroke={color}
        strokeWidth={FINANCE_ICON_OUTER_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Line
        x1="8.3"
        y1="9.7"
        x2="14.1"
        y2="9.7"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      <Line
        x1="8.3"
        y1="11.8"
        x2="14.1"
        y2="11.8"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
      />
      <Path
        d="M9.8 9.7c2.1 0 3 .82 3 2.05 0 1.35-1.1 2.15-3 2.15H8.65l3.8 2.95"
        stroke={color}
        strokeWidth={FINANCE_ICON_INNER_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

type FinanceMetricCardConfig = {
  key: keyof FinanceMetrics;
  label: string;
  labelLine1: string;
  labelLine2: string;
  section: FinanceSection;
  icon?: MetricIconComponent;
};

const FINANCE_METRIC_CARDS: readonly FinanceMetricCardConfig[] = [
  // Due (1-3)
  {
    key: 'thisMonthDue',
    label: 'This Month Due',
    labelLine1: 'This Month',
    labelLine2: 'Due',
    section: 'due',
    icon: DueCalendarRupeeIcon,
  },
  {
    key: 'previousMonthDue',
    label: 'Prev Month Due',
    labelLine1: 'Prev Month',
    labelLine2: 'Due',
    section: 'due',
    icon: DueCalendarRupeeIcon,
  },
  {
    key: 'totalDue',
    label: 'Total Due',
    labelLine1: 'Total',
    labelLine2: 'Due',
    section: 'due',
    icon: DueCalendarRupeeIcon,
  },
  // Collection (4-7)
  {
    key: 'todayCollection',
    label: "Today's Collection",
    labelLine1: "Today's",
    labelLine2: 'Collection',
    section: 'collection',
    icon: CollectionNotesRupeeIcon,
  },
  {
    key: 'thisMonthCollection',
    label: 'This Month Collection',
    labelLine1: 'This Month',
    labelLine2: 'Collection',
    section: 'collection',
    icon: CollectionNotesRupeeIcon,
  },
  {
    key: 'previousMonthCollection',
    label: 'Prev Month Collection',
    labelLine1: 'Prev Month',
    labelLine2: 'Collection',
    section: 'collection',
    icon: CollectionNotesRupeeIcon,
  },
  {
    key: 'totalCollection',
    label: 'Total Collection',
    labelLine1: 'Total',
    labelLine2: 'Collection',
    section: 'collection',
    icon: CollectionNotesRupeeIcon,
  },
];

const FILTER_OPTIONS: readonly { id: FinanceFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'due', label: 'Due' },
  { id: 'collection', label: 'Collection' },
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

  const baseCardWidth = Math.min(
    172,
    Math.max(142, Math.round((windowWidth - Spacing.three * 2 - 10) * 0.425))
  );
  const cardWidth = Math.min(
    176,
    Math.min(windowWidth - Spacing.three * 2, baseCardWidth + (windowWidth < 360 ? 0 : 2))
  );
  const dropdownWidth = Math.min(148, Math.max(136, windowWidth - Spacing.three * 2));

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
            const iconColor =
              card.section === 'due' ? THIS_MONTH_DUE_ICON_COLOR : tone.accent;
            const amountColor =
              card.section === 'collection' ? tone.text : Colors.light.primaryAccent;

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

                  {IconComponent ? (
                    <View style={styles.plainIconSlot}>
                      <IconComponent
                        size={FINANCE_SUMMARY_ICON_SIZE}
                        color={iconColor}
                      />
                    </View>
                  ) : null}
                </View>

                <Text
                  style={[styles.amount, { color: amountColor }]}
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

      {menuVisible ? (
        <Modal
          visible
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
      ) : null}
    </View>
  );
}

function getSectionTone(section: FinanceSection) {
  if (section === 'due') {
    return {
      accent: Colors.light.primary,
      text: Colors.light.primary,
    };
  }
  return {
    accent: COLLECTION_MONEY_GREEN,
    text: COLLECTION_MONEY_GREEN,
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
    ...Typography.sectionHeading,
    fontWeight: '500',
    color: Colors.light.text,
  },
  filterTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 9,
    paddingVertical: 3,
    minHeight: 28,
    borderRadius: 10,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
  },
  filterTriggerText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  strip: {
    flexGrow: 0,
  },
  stripContent: {
    paddingHorizontal: Spacing.three,
    paddingVertical: 2,
    gap: 10,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 13,
    paddingVertical: 11,
    justifyContent: 'space-between',
    gap: 12,
    ...Platform.select({
      ios: {
        shadowOpacity: 0,
        shadowRadius: 0,
      },
      android: {
        elevation: 0,
      },
      web: {
        boxShadow: 'none',
      },
    }),
  },
  cardPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  labelBlock: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  labelLine: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '400',
    color: Colors.light.text,
  },
  plainIconSlot: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  amount: {
    fontSize: 21,
    lineHeight: 21,
    fontWeight: '400',
    color: Colors.light.primaryAccent,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  emptyCard: {
    marginHorizontal: Spacing.three,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
