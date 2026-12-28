import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { RoomTab } from '@/types/property';

const ROOM_TAB_OPTIONS: readonly { id: RoomTab; label: string }[] = [
  { id: 'all', label: 'All Rooms' },
  { id: 'vacant', label: 'Vacant' },
  { id: 'occupied', label: 'Occupied' },
];

type RoomTabsProps = {
  activeTab: RoomTab;
  onChangeTab: (tab: RoomTab) => void;
};

export function RoomTabs({ activeTab, onChangeTab }: RoomTabsProps) {
  return (
    <View style={styles.container} accessibilityRole="tablist">
      {ROOM_TAB_OPTIONS.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <Pressable
            key={tab.id}
            onPress={() => onChangeTab(tab.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${tab.label} tab`}
            style={({ pressed }) => [
              styles.tab,
              active && styles.tabActive,
              pressed && styles.pressed,
            ]}>
            <Text
              numberOfLines={1}
              style={[styles.label, active && styles.labelActive]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: Colors.light.backgroundElement,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.one,
  },
  tabActive: {
    backgroundColor: Colors.light.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
  },
  label: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  labelActive: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.72,
  },
});
