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
      bg: Colors.light.primaryMuted,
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
      bg: Colors.light.primaryMuted,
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
      bg: Colors.light.primaryMuted,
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
      bg: Colors.light.dueMuted,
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
              <View
                style={[
                  styles.iconWrap,
                  isCompact && styles.iconWrapCompact,
                  { backgroundColor: item.bg },
                ]}>
                <IconComponent
                  size={isCompact ? 21 : 23}
                  color={item.tint}
                  strokeWidth={2}
                />
              </View>
              <Text
                style={[styles.value, { color: item.valueColor }]}
                numberOfLines={1}
                adjustsFontSizeToFit>
                {item.value}
              </Text>
              <Text
                style={styles.label}
                numberOfLines={1}
                adjustsFontSizeToFit>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.caption}>
        Demo data · Dues shown as pending count (final definition pending confirmation).
      </Text>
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
    gap: 8,
  },
  rowRegular: {
    gap: 10,
  },
  card: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cardWarning: {
    borderColor: '#F3D28B',
  },
  cardPressed: {
    opacity: 0.76,
    transform: [{ scale: 0.98 }],
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  iconWrapCompact: {
    width: 40,
    height: 40,
    borderRadius: 13,
  },
  value: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  caption: {
    fontSize: 11,
    lineHeight: 15,
    color: Colors.light.textSecondary,
  },
});
