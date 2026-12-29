import { AlertCircle, FileText, Home, User } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing, Typography } from '@/constants/theme';
import type { PendingDueTenantItem } from '@/types/home';
import {
  formatINR,
  formatShortDate,
  getTodayDateString,
  isValidDateString,
} from '@/utils/finance';

type PendingDuesListProps = {
  items: readonly PendingDueTenantItem[];
  hasSearchQuery: boolean;
  onPressTenant: (item: PendingDueTenantItem) => void;
};

export function PendingDuesList({
  items,
  hasSearchQuery,
  onPressTenant,
}: PendingDuesListProps) {
  const today = getTodayDateString();

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Tenants with Pending Dues ({items.length})</Text>

      {items.length > 0 ? (
        <View style={styles.listStack}>
          {items.map((item) => {
            const categoryLabel =
              item.categories.length > 0 ? item.categories.join(', ') : 'Due';
            const isOverdue = Boolean(
              item.latestDueTo && isValidDateString(item.latestDueTo) && item.latestDueTo < today
            );
            const dueCountLabel = `${item.dueCount} ${item.dueCount === 1 ? 'due' : 'dues'}`;

            return (
              <Pressable
                key={item.tenantId}
                onPress={() => onPressTenant(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.tenantName}, Room ${item.roomNumber}, ${dueCountLabel}, Pending due ${formatINR(item.totalAmount)}${isOverdue ? ', Overdue' : ''}`}
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
                <View style={styles.avatar}>
                  <User size={22} color={Colors.light.due} strokeWidth={2} />
                </View>

                <View style={styles.infoWrap}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.tenantName}
                  </Text>

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Home size={13} color={Colors.light.primary} strokeWidth={2} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        Room {item.roomNumber} · {item.bedLabel}
                      </Text>
                    </View>

                    <View style={styles.metaItem}>
                      <FileText size={13} color={Colors.light.textSecondary} strokeWidth={1.9} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {dueCountLabel}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.subMeta} numberOfLines={1}>
                    {item.propertyName} · {categoryLabel}
                    {item.latestDueTo ? ` · Due by ${formatShortDate(item.latestDueTo)}` : ''}
                  </Text>
                </View>

                <View style={styles.rightCol}>
                  <View
                    style={[
                      styles.amountPill,
                      isOverdue ? styles.amountPillOverdue : styles.amountPillDue,
                    ]}>
                    <Text
                      style={[
                        styles.amountText,
                        isOverdue ? styles.amountTextOverdue : styles.amountTextDue,
                      ]}
                      numberOfLines={1}>
                      {formatINR(item.totalAmount)}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.statusBadge,
                      isOverdue ? styles.statusBadgeOverdue : styles.statusBadgeDue,
                    ]}>
                    <Text
                      style={[
                        styles.statusBadgeText,
                        isOverdue ? styles.statusBadgeTextOverdue : styles.statusBadgeTextDue,
                      ]}>
                      {isOverdue ? 'OVERDUE' : 'DUE'}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}

          <Text style={styles.footerCaption}>
            Showing all {items.length} {items.length === 1 ? 'item' : 'items'}
          </Text>
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIcon}>
            <AlertCircle size={22} color={Colors.light.primary} strokeWidth={1.9} />
          </View>
          <Text style={styles.emptyTitle}>
            {hasSearchQuery ? 'No matching pending dues' : 'No pending dues'}
          </Text>
          <Text style={styles.emptyMessage}>
            {hasSearchQuery
              ? 'Try searching by a different tenant name, room number, or due category.'
              : 'All tenants under the selected property currently have no pending mock dues.'}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two + 2,
  },
  heading: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  listStack: {
    gap: Spacing.two + 2,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardPressed: {
    backgroundColor: Colors.light.background,
    opacity: 0.9,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.light.dueMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  infoWrap: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  name: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 2,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '100%',
  },
  metaText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    flexShrink: 1,
  },
  subMeta: {
    fontSize: 12,
    lineHeight: 16.5,
    color: Colors.light.textMuted,
  },
  rightCol: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexShrink: 0,
  },
  amountPill: {
    minWidth: 74,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountPillDue: {
    backgroundColor: Colors.light.dueMuted,
    borderColor: Colors.light.dueBorder,
  },
  amountPillOverdue: {
    backgroundColor: Colors.light.expenseMuted,
    borderColor: Colors.light.expenseBorder,
  },
  amountText: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  amountTextDue: {
    color: Colors.light.due,
  },
  amountTextOverdue: {
    color: Colors.light.expenseText,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeDue: {
    backgroundColor: Colors.light.dueMuted,
  },
  statusBadgeOverdue: {
    backgroundColor: Colors.light.expenseMuted,
  },
  statusBadgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  statusBadgeTextDue: {
    color: Colors.light.due,
  },
  statusBadgeTextOverdue: {
    color: Colors.light.expenseText,
  },
  footerCaption: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingTop: Spacing.half,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});
