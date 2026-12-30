import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing, Typography } from '@/constants/theme';
import type { RoomsSummaryData } from '@/types/property';

const SUMMARY_COLORS = {
  total: Colors.light.primary,
  vacant: Colors.light.successText,
  full: Colors.light.expenseText,
} as const;

type RoomsSummaryRowProps = {
  summary: RoomsSummaryData;
};

export function RoomsSummaryRow({ summary }: RoomsSummaryRowProps) {
  const cards = [
    {
      id: 'total-rooms',
      label: 'Total Rooms',
      value: String(summary.totalRoomsCount),
      valueColor: SUMMARY_COLORS.total,
    },
    {
      id: 'vacant-rooms',
      label: 'Vacant Rooms',
      value: String(summary.vacantRoomsCount),
      valueColor: SUMMARY_COLORS.vacant,
    },
    {
      id: 'rooms-full',
      label: 'Rooms Full',
      value: String(summary.fullRoomsCount),
      valueColor: SUMMARY_COLORS.full,
    },
  ] as const;

  return (
    <View style={styles.row}>
      {cards.map((card) => (
        <View
          key={card.id}
          accessible
          accessibilityLabel={`${card.label}: ${card.value}`}
          style={styles.card}>
          <Text
            style={[styles.value, { color: card.valueColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}>
            {card.value}
          </Text>
          <Text style={styles.label} numberOfLines={2}>
            {card.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  card: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 12,
    paddingVertical: 13,
    gap: 4,
  },
  value: {
    ...Typography.metricValue,
  },
  label: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '500',
    color: Colors.light.text,
  },
});
