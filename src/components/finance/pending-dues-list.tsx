import { AlertCircle, FileText, Home } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { Colors, Spacing, Typography } from '@/constants/theme';
import type { PendingDueTenantItem } from '@/types/home';
import { formatINR } from '@/utils/finance';

type PendingDuesListProps = {
  items: readonly PendingDueTenantItem[];
  hasSearchQuery: boolean;
  hasActiveFilters?: boolean;
  onPressTenant: (item: PendingDueTenantItem) => void;
  onPressMarkAsPaid: (item: PendingDueTenantItem) => void;
  onPressReminder: (item: PendingDueTenantItem) => void;
};

export function PendingDuesList({
  items,
  hasSearchQuery,
  hasActiveFilters = false,
  onPressTenant,
  onPressMarkAsPaid,
  onPressReminder,
}: PendingDuesListProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Tenants with Pending Dues ({items.length})</Text>

      {items.length > 0 ? (
        <View style={styles.listStack}>
          {items.map((item) => {
            const isOverdue = (item.maxDaysOverdue ?? 0) > 0;
            const dueCountLabel = `${item.dueCount} ${item.dueCount === 1 ? 'due' : 'dues'}`;

            return (
              <View key={item.tenantId} style={styles.card}>
                <Pressable
                  onPress={() => onPressTenant(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.tenantName}, Room ${item.roomNumber}, ${dueCountLabel}, Pending due ${formatINR(item.totalAmount)}${isOverdue ? ', Overdue' : ''}`}
                  style={({ pressed }) => [styles.cardTop, pressed && styles.cardTopPressed]}>
                  <TenantAvatar
                    name={item.tenantName}
                    avatarUri={item.avatarUri}
                    size={52}
                  />

                  <View style={styles.infoWrap}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.tenantName}
                    </Text>

                    <View style={styles.metaRow}>
                      <View style={styles.metaItem}>
                        <Home size={14} color={Colors.light.primary} strokeWidth={1.9} />
                        <Text style={styles.metaText} numberOfLines={1}>
                          Room {item.roomNumber}
                        </Text>
                      </View>

                      <View style={styles.metaItem}>
                        <FileText size={14} color={Colors.light.primary} strokeWidth={1.8} />
                        <Text style={styles.metaText} numberOfLines={1}>
                          {dueCountLabel}
                        </Text>
                      </View>
                    </View>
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

                <View style={styles.horizontalDivider} />

                <View style={styles.actionsRow}>
                  <Pressable
                    onPress={() => onPressMarkAsPaid(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Mark ${item.tenantName}'s due as paid`}
                    style={({ pressed }) => [styles.actionBtn, pressed && styles.actionBtnPressed]}>
                    <Text style={styles.markPaidText}>Mark as Paid</Text>
                  </Pressable>

                  <View style={styles.verticalDivider} />

                  <Pressable
                    onPress={() => onPressReminder(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Send WhatsApp reminder to ${item.tenantName}`}
                    style={({ pressed }) => [styles.actionBtn, pressed && styles.actionBtnPressed]}>
                    <WhatsAppLogo size={18} />
                    <Text style={styles.reminderText}>Reminder</Text>
                  </Pressable>
                </View>
              </View>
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
            {hasSearchQuery || hasActiveFilters ? 'No matching pending dues' : 'No pending dues'}
          </Text>
          <Text style={styles.emptyMessage}>
            {hasSearchQuery || hasActiveFilters
              ? 'Try changing your search or active filters to see pending dues.'
              : 'No pending dues have been recorded for the selected property yet.'}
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
    fontWeight: '600',
    color: Colors.light.text,
  },
  listStack: {
    gap: Spacing.two + 2,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    overflow: 'hidden',
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardTopPressed: {
    backgroundColor: Colors.light.background,
  },
  infoWrap: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  name: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '500',
    color: Colors.light.text,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 4,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
  },
  metaText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    flexShrink: 1,
  },
  rightCol: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flexShrink: 0,
  },
  amountPill: {
    minWidth: 78,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountPillDue: {
    backgroundColor: Colors.light.primaryMuted,
    borderColor: Colors.light.primaryBorder,
  },
  amountPillOverdue: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
  },
  amountText: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  amountTextDue: {
    color: Colors.light.primaryAccent,
  },
  amountTextOverdue: {
    color: '#D14348',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeDue: {
    backgroundColor: Colors.light.primaryMuted,
  },
  statusBadgeOverdue: {
    backgroundColor: '#FEF2F2',
  },
  statusBadgeText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '600',
    letterSpacing: 0.4,
  },
  statusBadgeTextDue: {
    color: Colors.light.primaryAccent,
  },
  statusBadgeTextOverdue: {
    color: '#D14348',
  },
  horizontalDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.outline,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  actionBtnPressed: {
    backgroundColor: Colors.light.background,
  },
  verticalDivider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    backgroundColor: Colors.light.outline,
  },
  markPaidText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.light.text,
  },
  reminderText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.light.primary,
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
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
