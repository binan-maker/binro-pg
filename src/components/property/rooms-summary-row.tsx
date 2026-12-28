import { BedDouble, DoorOpen, Users } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { RoomsSummaryData } from '@/types/property';

type RoomsSummaryRowProps = {
  summary: RoomsSummaryData;
};

export function RoomsSummaryRow({ summary }: RoomsSummaryRowProps) {
  const cards = [
    {
      id: 'total-rooms',
      label: 'Total Rooms',
      value: String(summary.totalRoomsCount),
      icon: DoorOpen,
      iconColor: Colors.light.primary,
      iconBg: Colors.light.primaryMuted,
      valueColor: Colors.light.text,
      sublabel: 'Recorded',
    },
    {
      id: 'vacant-rooms',
      label: 'Vacant Rooms',
      value: String(summary.vacantRoomsCount),
      icon: BedDouble,
      iconColor: Colors.light.primary,
      iconBg: Colors.light.primaryMuted,
      valueColor: Colors.light.primary,
      sublabel: '0 occupied',
    },
    {
      id: 'full-rooms',
      label: 'Full Rooms',
      value: String(summary.fullRoomsCount),
      icon: Users,
      iconColor: Colors.light.due,
      iconBg: Colors.light.dueMuted,
      valueColor: Colors.light.due,
      sublabel: 'At capacity',
    },
  ] as const;

  return (
    <View style={styles.row}>
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <View
            key={card.id}
            accessible
            accessibilityLabel={`${card.label}: ${card.value}. ${card.sublabel}`}
            style={styles.card}>
            <View style={[styles.iconWrap, { backgroundColor: card.iconBg }]}>
              <Icon size={16} color={card.iconColor} strokeWidth={2} />
            </View>
            <Text style={[styles.value, { color: card.valueColor }]} numberOfLines={1}>
              {card.value}
            </Text>
            <Text style={styles.label} numberOfLines={2}>
              {card.label}
            </Text>
            <Text style={styles.sublabel} numberOfLines={1}>
              {card.sublabel}
            </Text>
          </View>
        );
      })}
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
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 10,
    paddingVertical: 14,
    gap: 6,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  sublabel: {
    fontSize: 11,
    lineHeight: 14,
    color: Colors.light.textSecondary,
  },
});
