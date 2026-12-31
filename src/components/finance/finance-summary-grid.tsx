import type { LucideIcon } from 'lucide-react-native';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';

export type FinanceSummaryCardItem = {
  id: string;
  label: string;
  labelLine1?: string;
  labelLine2?: string;
  value: string;
  icon?: LucideIcon;
  renderIcon?: () => React.JSX.Element;
  valueColor?: string;
  tone?: 'primary' | 'due' | 'expense' | 'neutral';
  helper?: string;
};

type FinanceSummaryGridProps = {
  items: readonly FinanceSummaryCardItem[];
};

const CARD_GAP = 10;

export function FinanceSummaryGrid({ items }: FinanceSummaryGridProps) {
  const rows: FinanceSummaryCardItem[][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2) as FinanceSummaryCardItem[]);
  }

  return (
    <View style={styles.grid}>
      {rows.map((row, rowIndex) => (
        <View key={`row-${rowIndex}`} style={styles.row}>
          {row.map((item) => {
            const IconComponent = item.icon;
            const amountColor = item.valueColor ?? Colors.light.primaryAccent;
            const hasSplitLabel = Boolean(item.labelLine1 && item.labelLine2);

            return (
              <View key={item.id} style={styles.card}>
                <View style={styles.cardTopRow}>
                  <View style={styles.labelBlock}>
                    {hasSplitLabel ? (
                      <>
                        <Text
                          style={styles.labelLine}
                          numberOfLines={1}
                          ellipsizeMode="tail">
                          {item.labelLine1}
                        </Text>
                        <Text
                          style={styles.labelLine}
                          numberOfLines={1}
                          ellipsizeMode="tail">
                          {item.labelLine2}
                        </Text>
                      </>
                    ) : (
                      <Text
                        style={styles.labelLine}
                        numberOfLines={2}
                        ellipsizeMode="tail">
                        {item.label}
                      </Text>
                    )}
                  </View>

                  <View style={styles.plainIconSlot}>
                    {item.renderIcon ? (
                      item.renderIcon()
                    ) : IconComponent ? (
                      <IconComponent
                        size={26}
                        color={amountColor}
                        strokeWidth={1.4}
                      />
                    ) : null}
                  </View>
                </View>

                <View style={styles.valueBlock}>
                  <Text
                    style={[styles.amount, { color: amountColor }]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.72}>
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
          {row.length === 1 ? <View style={styles.cardSpacer} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    gap: CARD_GAP,
  },
  row: {
    flexDirection: 'row',
    gap: CARD_GAP,
  },
  card: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 13,
    paddingVertical: 11,
    justifyContent: 'space-between',
    gap: 12,
    ...Platform.select({
      ios: {
        shadowOpacity: 0,
        shadowRadius: 0,
      },
      android: {
        elevation: 0,
      },
      web: {
        boxShadow: 'none',
      },
    }),
  },
  cardSpacer: {
    flex: 1,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  labelBlock: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  labelLine: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '400',
    color: Colors.light.text,
  },
  plainIconSlot: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  valueBlock: {
    gap: 2,
  },
  amount: {
    fontSize: 21,
    lineHeight: 24,
    fontWeight: '400',
    color: Colors.light.primaryAccent,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  helper: {
    fontSize: 11.5,
    lineHeight: 15,
    color: Colors.light.textSecondary,
  },
});
