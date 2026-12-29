import type { LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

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
};

/**
 * Shared sub-tab bar matching FinanceTabs visual dimensions as the single source of truth.
 */
export function SectionTabs<T extends string>({
  options,
  activeId,
  onChange,
  accessibilityLabelSuffix = 'tab',
}: SectionTabsProps<T>) {
  return (
    <View style={styles.container} accessibilityRole="tablist">
      {options.map((tab) => {
        const active = activeId === tab.id;
        const IconComponent = tab.icon;
        return (
          <Pressable
            key={tab.id}
            onPress={() => onChange(tab.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${tab.label} ${accessibilityLabelSuffix}`}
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
              minimumFontScale={0.85}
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
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingTop: Spacing.one,
    paddingHorizontal: 2,
  },
  iconWrap: {
    width: 34,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapActive: {
    backgroundColor: Colors.light.primarySoftAlpha,
  },
  label: {
    fontSize: 12.5,
    lineHeight: 16.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    paddingBottom: 6,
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
