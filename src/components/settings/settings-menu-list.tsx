import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export type SettingsMenuItem = {
  id: string;
  title: string;
  icon: LucideIcon;
  onPress: () => void;
};

type SettingsMenuListProps = {
  items: readonly SettingsMenuItem[];
};

export function SettingsMenuList({ items }: SettingsMenuListProps) {
  return (
    <View style={styles.card}>
      {items.map((item, index) => {
        const Icon = item.icon;
        const isLast = index === items.length - 1;
        return (
          <Pressable
            key={item.id}
            onPress={item.onPress}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            style={({ pressed }) => [
              styles.row,
              !isLast && styles.rowDivider,
              pressed && styles.rowPressed,
            ]}>
            <View style={styles.iconWrap}>
              <Icon size={19} color={Colors.light.primary} strokeWidth={2} />
            </View>
            <Text style={styles.title} numberOfLines={1}>
              {item.title}
            </Text>
            <ChevronRight size={18} color={Colors.light.textMuted} strokeWidth={2} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 4,
    minHeight: 58,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  rowPressed: {
    backgroundColor: Colors.light.background,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
});
