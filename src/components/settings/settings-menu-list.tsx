import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export type SettingsMenuItem = {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  icon: LucideIcon;
  destructive?: boolean;
  onPress: () => void;
};

type SettingsMenuListProps = {
  items: readonly SettingsMenuItem[];
  variant?: 'grouped' | 'cards';
};

export function SettingsMenuList({ items, variant = 'cards' }: SettingsMenuListProps) {
  if (variant === 'grouped') {
    return (
      <View style={styles.groupedCard}>
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <MenuRow
              key={item.id}
              item={item}
              showBottomDivider={!isLast}
            />
          );
        })}
      </View>
    );
  }

  return (
    <View style={styles.cardsStack}>
      {items.map((item) => (
        <View key={item.id} style={styles.singleCard}>
          <MenuRow item={item} showBottomDivider={false} />
        </View>
      ))}
    </View>
  );
}

function MenuRow({
  item,
  showBottomDivider,
}: {
  item: SettingsMenuItem;
  showBottomDivider: boolean;
}) {
  const Icon = item.icon;
  const iconColor = item.destructive ? Colors.light.expenseText : Colors.light.text;
  const iconBg = item.destructive ? Colors.light.expenseMuted : Colors.light.backgroundElement;

  return (
    <Pressable
      onPress={item.onPress}
      accessibilityRole="button"
      accessibilityLabel={item.subtitle ? `${item.title}. ${item.subtitle}` : item.title}
      style={({ pressed }) => [
        styles.row,
        showBottomDivider && styles.rowDivider,
        pressed && (item.destructive ? styles.rowPressedDestructive : styles.rowPressed),
      ]}>
      <View style={[styles.iconWrap, { backgroundColor: iconBg }]}>
        <Icon size={20} color={iconColor} strokeWidth={1.8} />
      </View>
      <View style={styles.textBlock}>
        <View style={styles.titleLine}>
          <Text
            style={[styles.title, item.destructive && styles.titleDestructive]}
            numberOfLines={1}>
            {item.title}
          </Text>
          {item.badge ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{item.badge}</Text>
            </View>
          ) : null}
        </View>
        {item.subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {item.subtitle}
          </Text>
        ) : null}
      </View>
      <ChevronRight
        size={18}
        color={item.destructive ? Colors.light.expense : Colors.light.textSecondary}
        strokeWidth={2}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cardsStack: {
    gap: 12,
  },
  singleCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  groupedCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two + 6,
    minHeight: 68,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  rowPressed: {
    backgroundColor: Colors.light.background,
  },
  rowPressedDestructive: {
    backgroundColor: Colors.light.expenseMuted,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
    flexShrink: 1,
  },
  titleDestructive: {
    color: Colors.light.expenseText,
  },
  subtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.primary,
  },
});
