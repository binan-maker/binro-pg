import { BedDouble, CircleAlert, UserRoundCog, Users } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { QuickSummaryData } from '@/types/home';

type QuickSummaryProps = {
  summary: QuickSummaryData;
  onPressTenants: () => void;
  onPressBeds: () => void;
  onPressStaff: () => void;
  onPressDues: () => void;
};

export function QuickSummary({
  summary,
  onPressTenants,
  onPressBeds,
  onPressStaff,
  onPressDues,
}: QuickSummaryProps) {
  const { width } = useWindowDimensions();
  const isCompact = width < 380;

  const items = [
    {
      key: 'tenants',
      label: 'Tenants',
      value: String(summary.tenantsCount),
      icon: Users,
      tint: Colors.light.primary,
      valueColor: Colors.light.text,
      isWarning: false,
      onPress: onPressTenants,
      accessibilityLabel: `Tenants: ${summary.tenantsCount}`,
    },
    {
      key: 'beds',
      label: 'Beds',
      value: String(summary.bedsCount),
      icon: BedDouble,
      tint: Colors.light.primary,
      valueColor: Colors.light.text,
      isWarning: false,
      onPress: onPressBeds,
      accessibilityLabel: `Beds: ${summary.bedsCount}`,
    },
    {
      key: 'staff',
      label: 'Staff',
      value: String(summary.staffCount),
      icon: UserRoundCog,
      tint: Colors.light.primary,
      valueColor: Colors.light.text,
      isWarning: false,
      onPress: onPressStaff,
      accessibilityLabel: `Staff: ${summary.staffCount}`,
    },
    {
      key: 'dues',
      label: 'Dues',
      value: String(summary.duesCount),
      icon: CircleAlert,
      tint: Colors.light.due,
      valueColor: Colors.light.due,
      isWarning: true,
      onPress: onPressDues,
      accessibilityLabel: `Outstanding dues count (mock, provisional): ${summary.duesCount}`,
    },
  ] as const;

  return (
    <View style={styles.section}>
      <View style={[styles.row, isCompact ? styles.rowCompact : styles.rowRegular]}>
        {items.map((item) => {
          const IconComponent = item.icon;
          return (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              accessibilityRole="button"
              accessibilityLabel={item.accessibilityLabel}
              style={({ pressed }) => [
                styles.card,
                item.isWarning && styles.cardWarning,
                pressed && styles.cardPressed,
              ]}>
              <IconComponent
                size={isCompact ? 16 : 18}
                color={item.tint}
                strokeWidth={1.75}
              />
              <Text
                style={[styles.value, { color: item.valueColor }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}>
                {item.value}
              </Text>
              <Text
                style={styles.label}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: Spacing.three,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
  },
  rowCompact: {
    gap: 6,
  },
  rowRegular: {
    gap: 8,
  },
  card: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingVertical: 11,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  cardWarning: {
    borderColor: Colors.light.dueBorder,
  },
  cardPressed: {
    opacity: 0.76,
    transform: [{ scale: 0.98 }],
  },
  value: {
    fontSize: 19,
    lineHeight: 23,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  label: {
    fontSize: 13,
    lineHeight: 17.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});
