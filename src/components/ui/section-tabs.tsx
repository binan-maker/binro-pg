import type { LucideIcon } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export type SectionTabOption<T extends string> = {
  id: T;
  label: string;
  icon: LucideIcon;
};

type SectionTabsProps<T extends string> = {
  options: readonly SectionTabOption<T>[];
  activeId: T;
  onChange: (id: T) => void;
  accessibilityLabelSuffix?: string;
  /** Enables horizontal scrolling when tabs need more room while keeping Tenants tab proportions. */
  scrollable?: boolean;
  /** Minimum width per tab when scrollable so labels and icons never compress. */
  minTabWidth?: number;
};

/**
 * Shared sub-tab bar matching Tenants section tabs as the single source of truth.
 */
export function SectionTabs<T extends string>({
  options,
  activeId,
  onChange,
  accessibilityLabelSuffix = 'tab',
  scrollable = false,
  minTabWidth = 108,
}: SectionTabsProps<T>) {
  const renderTabs = () =>
    options.map((tab) => {
      const active = activeId === tab.id;
      const IconComponent = tab.icon;
      return (
        <Pressable
          key={tab.id}
          onPress={() => onChange(tab.id)}
          accessibilityRole="tab"
          accessibilityState={{ selected: active }}
          accessibilityLabel={`${tab.label} ${accessibilityLabelSuffix}`}
          style={({ pressed }) => [
            styles.tab,
            scrollable ? [styles.tabScrollable, { minWidth: minTabWidth }] : styles.tabEqual,
            pressed && styles.pressed,
          ]}>
          <View style={styles.iconWrap}>
            <IconComponent
              size={23}
              color={active ? Colors.light.primary : Colors.light.textSecondary}
              strokeWidth={active ? 2.2 : 1.8}
            />
          </View>
          <Text
            numberOfLines={1}
            minimumFontScale={scrollable ? 1 : 0.85}
            style={[styles.label, active && styles.labelActive]}>
            {tab.label}
          </Text>
          <View style={[styles.indicator, active && styles.indicatorActive]} />
        </Pressable>
      );
    });

  if (scrollable) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
        style={styles.scrollContainer}
        accessibilityRole="tablist">
        {renderTabs()}
      </ScrollView>
    );
  }

  return (
    <View style={styles.container} accessibilityRole="tablist">
      {renderTabs()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: Spacing.one,
  },
  scrollContainer: {
    flexGrow: 0,
  },
  scrollContent: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: Spacing.one,
  },
  tab: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: Spacing.two,
  },
  tabEqual: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 2,
  },
  tabScrollable: {
    flexGrow: 1,
    flexShrink: 0,
    paddingHorizontal: 12,
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    paddingBottom: 7,
  },
  labelActive: {
    color: Colors.light.primary,
    fontWeight: '600',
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
