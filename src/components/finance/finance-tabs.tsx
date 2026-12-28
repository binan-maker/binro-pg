import {
  Banknote,
  CalendarClock,
  Receipt,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { FinanceTab } from '@/types/home';

const FINANCE_TAB_OPTIONS: readonly {
  id: FinanceTab;
  label: string;
  icon: LucideIcon;
}[] = [
  { id: 'due', label: 'Dues', icon: CalendarClock },
  { id: 'collection', label: 'Collection', icon: Banknote },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'refunds', label: 'Refunds', icon: RotateCcw },
];

type FinanceTabsProps = {
  activeTab: FinanceTab;
  onChangeTab: (tab: FinanceTab) => void;
};

export function FinanceTabs({ activeTab, onChangeTab }: FinanceTabsProps) {
  return (
    <View style={styles.container} accessibilityRole="tablist">
      {FINANCE_TAB_OPTIONS.map((tab) => {
        const active = activeTab === tab.id;
        const IconComponent = tab.icon;
        return (
          <Pressable
            key={tab.id}
            onPress={() => onChangeTab(tab.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${tab.label} tab`}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
            <View style={[styles.iconWrap, active && styles.iconWrapActive]}>
              <IconComponent
                size={20}
                color={active ? Colors.light.primary : Colors.light.textSecondary}
                strokeWidth={active ? 2.2 : 1.8}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[styles.label, active && styles.labelActive]}>
              {tab.label}
            </Text>
            <View style={[styles.indicator, active && styles.indicatorActive]} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: Spacing.one,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingTop: Spacing.one,
  },
  iconWrap: {
    width: 34,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: 'rgba(15, 92, 99, 0.1)',
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    paddingBottom: 6,
  },
  labelActive: {
    color: Colors.light.primary,
    fontWeight: '700',
  },
  indicator: {
    height: 3,
    width: '56%',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    backgroundColor: 'transparent',
  },
  indicatorActive: {
    backgroundColor: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
