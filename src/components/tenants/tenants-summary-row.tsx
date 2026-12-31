import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { TenantsSummaryData } from '@/types/tenants';

type TenantsSummaryRowProps = {
  summary: TenantsSummaryData;
};

type SummaryCardItem = {
  id: string;
  label: string;
  value: string;
  accentColor: string;
};

export function TenantsSummaryRow({ summary }: TenantsSummaryRowProps) {
  const cards: readonly SummaryCardItem[] = [
    {
      id: 'total-tenants',
      label: 'Total Tenants',
      value: String(summary.totalTenantsCount),
      accentColor: Colors.light.primary,
    },
    {
      id: 'under-notice',
      label: 'Under Notice',
      value: String(summary.noticeCount),
      accentColor: Colors.light.due,
    },
    {
      id: 'pending-dues',
      label: 'Pending Dues',
      value: String(summary.pendingDuesTenantsCount),
      accentColor: Colors.light.expenseText,
    },
    {
      id: 'upcoming-check-ins',
      label: 'Upcoming Check-ins',
      value: String(summary.upcomingCheckInsCount),
      accentColor: Colors.light.successText,
    },
  ];

  return (
    <View style={styles.grid}>
      {cards.map((card) => (
        <View
          key={card.id}
          accessible
          accessibilityLabel={`${card.label}: ${card.value}`}
          style={styles.card}>
          <Text
            style={[styles.value, { color: card.accentColor }]}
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
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  card: {
    width: '48.5%',
    flexGrow: 1,
    minWidth: 140,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 14,
    paddingVertical: 13,
    justifyContent: 'center',
    gap: 5,
  },
  value: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '500',
    color: Colors.light.text,
  },
});
