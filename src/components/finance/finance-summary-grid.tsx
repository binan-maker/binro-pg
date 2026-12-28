import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export type FinanceSummaryCardItem = {
  id: string;
  label: string;
  value: string;
  icon: LucideIcon;
  tone: 'primary' | 'due' | 'expense' | 'neutral';
  helper?: string;
};

type FinanceSummaryGridProps = {
  items: readonly FinanceSummaryCardItem[];
};

export function FinanceSummaryGrid({ items }: FinanceSummaryGridProps) {
  return (
    <View style={styles.grid}>
      {items.map((item) => {
        const IconComponent = item.icon;
        const colors = getToneColors(item.tone);
        return (
          <View key={item.id} style={styles.card}>
            <View style={styles.topRow}>
              <Text style={styles.label} numberOfLines={2}>
                {item.label}
              </Text>
              <View style={[styles.iconBadge, { backgroundColor: colors.muted }]}>
                <IconComponent size={17} color={colors.accent} strokeWidth={2} />
              </View>
            </View>

            <View style={styles.valueBlock}>
              <Text
                style={[styles.value, { color: colors.accent }]}
                numberOfLines={1}
                adjustsFontSizeToFit>
                {item.value}
              </Text>
              {item.helper ? (
                <Text style={styles.helper} numberOfLines={2}>
                  {item.helper}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function getToneColors(tone: FinanceSummaryCardItem['tone']) {
  if (tone === 'due') {
    return { accent: Colors.light.due, muted: Colors.light.dueMuted };
  }
  if (tone === 'expense') {
    return { accent: Colors.light.expense, muted: Colors.light.expenseMuted };
  }
  if (tone === 'neutral') {
    return { accent: Colors.light.textSecondary, muted: Colors.light.backgroundElement };
  }
  return { accent: Colors.light.primary, muted: Colors.light.primaryMuted };
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two + 2,
  },
  card: {
    width: '48.2%',
    flexGrow: 1,
    minHeight: 108,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
    justifyContent: 'space-between',
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  valueBlock: {
    gap: 2,
  },
  value: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  helper: {
    fontSize: 11,
    lineHeight: 14,
    color: Colors.light.textSecondary,
  },
});
