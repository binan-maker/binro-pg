import { BedDouble, BedSingle, Building2 } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { RoomTab } from '@/types/property';

const ROOM_TAB_OPTIONS: readonly {
  id: RoomTab;
  label: string;
  icon: typeof Building2;
}[] = [
  { id: 'all', label: 'All Rooms', icon: Building2 },
  { id: 'vacant', label: 'Vacant', icon: BedSingle },
  { id: 'occupied', label: 'Occupied', icon: BedDouble },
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
        const Icon = tab.icon;
        const tint = active ? Colors.light.primary : Colors.light.textSecondary;

        return (
          <Pressable
            key={tab.id}
            onPress={() => onChangeTab(tab.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${tab.label} tab`}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
            <View style={styles.tabInner}>
              <Icon size={22} color={tint} strokeWidth={active ? 2.1 : 1.75} />
              <Text
                numberOfLines={1}
                style={[styles.label, active && styles.labelActive]}>
                {tab.label}
              </Text>
              <View style={[styles.underline, active && styles.underlineActive]} />
            </View>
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
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
    paddingHorizontal: Spacing.one,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: Spacing.one,
  },
  tabInner: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.one,
  },
  label: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  labelActive: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  underline: {
    height: 3,
    width: '100%',
    minWidth: 52,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    backgroundColor: 'transparent',
    marginTop: 2,
  },
  underlineActive: {
    backgroundColor: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
