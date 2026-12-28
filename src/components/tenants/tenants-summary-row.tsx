import { AlertCircle, BellRing, Users } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import type { TenantsSummaryData } from '@/types/tenants';
import { formatINR } from '@/utils/finance';

type TenantsSummaryRowProps = {
  summary: TenantsSummaryData;
};

export function TenantsSummaryRow({ summary }: TenantsSummaryRowProps) {
  const cards = [
    {
      id: 'total-tenants',
      label: 'Total Tenants',
      value: String(summary.totalTenantsCount),
      icon: Users,
      accentColor: Colors.light.primary,
      iconBg: Colors.light.primaryMuted,
      sublabel: 'Active',
    },
    {
      id: 'notice',
      label: 'Notice',
      value: String(summary.noticeCount),
      icon: BellRing,
      accentColor: Colors.light.due,
      iconBg: Colors.light.dueMuted,
      sublabel: 'On notice',
    },
    {
      id: 'pending-dues',
      label: 'Pending Dues',
      value: String(summary.pendingDuesTenantsCount),
      icon: AlertCircle,
      accentColor: Colors.light.expense,
      iconBg: Colors.light.expenseMuted,
      sublabel: formatINR(summary.pendingDuesAmount),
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
            <View style={styles.topRow}>
              <Text
                style={[styles.value, { color: card.accentColor }]}
                numberOfLines={1}
                adjustsFontSizeToFit>
                {card.value}
              </Text>
              <View style={[styles.iconWrap, { backgroundColor: card.iconBg }]}>
                <Icon size={14} color={card.accentColor} strokeWidth={2.1} />
              </View>
            </View>

            <View style={styles.textBlock}>
              <Text style={styles.label} numberOfLines={2}>
                {card.label}
              </Text>
              <Text
                style={styles.sublabel}
                numberOfLines={1}
                adjustsFontSizeToFit>
                {card.sublabel}
              </Text>
            </View>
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
    minHeight: 98,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 10,
    paddingVertical: 12,
    justifyContent: 'space-between',
    gap: 8,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  value: {
    flexShrink: 1,
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  iconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  textBlock: {
    gap: 2,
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
    fontVariant: ['tabular-nums'],
  },
});
