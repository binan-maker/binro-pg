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
  sublabel?: string;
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
      id: 'notice',
      label: 'Notice',
      value: String(summary.noticeCount),
      accentColor: Colors.light.due,
      sublabel: 'On notice',
    },
    {
      id: 'pending-dues',
      label: 'Pending Dues',
      value: String(summary.pendingDuesTenantsCount),
      accentColor: Colors.light.expenseText,
    },
  ];

  return (
    <View style={styles.row}>
      {cards.map((card) => (
        <View
          key={card.id}
          accessible
          accessibilityLabel={
            card.sublabel
              ? `${card.label}: ${card.value}. ${card.sublabel}`
              : `${card.label}: ${card.value}`
          }
          style={styles.card}>
          <Text
            style={[styles.value, { color: card.accentColor }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.78}>
            {card.value}
          </Text>

          <View style={styles.textBlock}>
            <Text style={styles.label} numberOfLines={2}>
              {card.label}
            </Text>
            {card.sublabel ? (
              <Text style={styles.sublabel} numberOfLines={1} adjustsFontSizeToFit>
                {card.sublabel}
              </Text>
            ) : null}
          </View>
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
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 10,
    paddingVertical: 12,
    justifyContent: 'flex-start',
    gap: 6,
  },
  value: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  textBlock: {
    gap: 2,
  },
  label: {
    fontSize: 12.5,
    lineHeight: 16.5,
    fontWeight: '400',
    color: Colors.light.text,
  },
  sublabel: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
});
