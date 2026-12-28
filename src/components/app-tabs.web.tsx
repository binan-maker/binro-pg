import {
  Tabs,
  TabList,
  TabTrigger,
  TabSlot,
  type TabTriggerSlotProps,
  type TabListProps,
} from 'expo-router/ui';
import { SymbolView, type AndroidSymbol } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import { APP_TABS } from '@/constants/tabs';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';

export default function AppTabs() {
  return (
    <Tabs style={styles.root}>
      <TabSlot style={styles.slot} />
      <TabList asChild>
        <WebBottomTabBar>
          {APP_TABS.map((tab) => (
            <TabTrigger key={tab.name} name={tab.name} href={tab.href} asChild>
              <TabButton
                label={tab.title}
                sfIcon={tab.sfIcon.default}
                androidIcon={tab.androidIcon}
              />
            </TabTrigger>
          ))}
        </WebBottomTabBar>
      </TabList>
    </Tabs>
  );
}

type TabButtonProps = Omit<TabTriggerSlotProps, 'ref' | 'children'> &
  Pick<ComponentProps<typeof Pressable>, 'ref'> & {
    label: string;
    sfIcon: SFSymbol;
    androidIcon: AndroidSymbol;
  };

function TabButton({ label, sfIcon, androidIcon, isFocused, ...props }: TabButtonProps) {
  const colors = Colors.light;
  const tintColor = isFocused ? colors.primary : colors.textSecondary;

  return (
    <Pressable
      {...props}
      accessibilityRole="tab"
      accessibilityState={{ selected: Boolean(isFocused) }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.tabButton, pressed && styles.pressed]}>
      <View
        style={[
          styles.iconPill,
          isFocused && { backgroundColor: colors.primaryMuted },
        ]}>
        <SymbolView
          tintColor={tintColor}
          name={{ ios: sfIcon, android: androidIcon, web: androidIcon }}
          size={22}
        />
      </View>
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          { color: tintColor },
          isFocused ? styles.labelActive : styles.labelInactive,
        ]}>
        {label}
      </Text>
    </Pressable>
  );
}

function WebBottomTabBar({ children, ...props }: TabListProps) {
  return (
    <View {...props} style={styles.tabBarContainer}>
      <View style={styles.tabBarInner}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  slot: {
    flex: 1,
  },
  tabBarContainer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    alignItems: 'center',
  },
  tabBarInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.two,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: Spacing.one,
  },
  iconPill: {
    width: 52,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
  },
  labelActive: {
    fontWeight: '600',
  },
  labelInactive: {
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.72,
  },
});
