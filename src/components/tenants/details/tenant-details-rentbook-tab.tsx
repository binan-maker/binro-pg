import { Image } from 'expo-image';
import { CheckCircle2, Receipt, RotateCcw, ShieldCheck } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { MockFinancialRecord, MockTenant } from '@/types/home';
import type { TenantRentbookFilter } from '@/types/tenants';
import { formatShortDate } from '@/utils/finance';
import {
  formatDatePeriodRange,
  getTenantInitials,
  type TenantRentbookData,
} from '@/utils/tenant-details';

type TenantDetailsRentbookTabProps = {
  tenant: MockTenant;
  rentbook: TenantRentbookData;
  activeFilter: TenantRentbookFilter;
  onChangeFilter: (filter: TenantRentbookFilter) => void;
  onOpenDueActions: (record: MockFinancialRecord) => void;
  onMarkAsPaid: (record: MockFinancialRecord) => void;
  onSendReminder: (record: MockFinancialRecord) => void;
};

export function TenantDetailsRentbookTab({
  tenant,
  rentbook,
  activeFilter,
  onChangeFilter,
  onOpenDueActions,
  onMarkAsPaid,
  onSendReminder,
}: TenantDetailsRentbookTabProps) {
  const initials = getTenantInitials(tenant.name);

  const summaryCards: {
    id: TenantRentbookFilter;
    label: string;
    value: string;
    tone: 'danger' | 'success' | 'neutral';
  }[] = [
    {
      id: 'dues',
      label: 'Dues Pending',
      value: formatInrAmount(rentbook.duesPendingTotal),
      tone: rentbook.duesPendingTotal > 0 ? 'danger' : 'neutral',
    },
    {
      id: 'collections',
      label: 'Collections',
      value: formatInrAmount(rentbook.collectionsTotal),
      tone: 'success',
    },
    {
      id: 'deposit',
      label: 'Security Deposit',
      value: `${formatInrAmount(rentbook.securityDepositPaid)} / ${rentbook.securityDepositTotal.toLocaleString('en-IN')}`,
      tone: 'success',
    },
    {
      id: 'refunds',
      label: 'Refunds',
      value: formatInrAmount(rentbook.refundsTotal),
      tone: 'neutral',
    },
  ];

  const renderAvatar = () =>
    tenant.avatarUri ? (
      <Image source={{ uri: tenant.avatarUri }} contentFit="cover" style={styles.avatarImage} />
    ) : (
      <View style={styles.avatarFallback}>
        <Text style={styles.avatarInitials}>{initials}</Text>
      </View>
    );

  return (
    <View style={styles.container}>
      {/* Horizontally Scrollable Financial Summary Cards */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.summaryScrollContent}
        style={styles.summaryScroll}>
        {summaryCards.map((card) => {
          const active = activeFilter === card.id;
          return (
            <Pressable
              key={card.id}
              onPress={() => onChangeFilter(card.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${card.label}: ${card.value}`}
              style={({ pressed }) => [
                styles.summaryCard,
                active && styles.summaryCardActive,
                pressed && styles.pressed,
              ]}>
              <Text style={styles.summaryLabel} numberOfLines={1}>
                {card.label}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.summaryValue,
                  card.tone === 'danger' && styles.valueDanger,
                  card.tone === 'success' && styles.valueSuccess,
                ]}>
                {card.value}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Filtered Entries */}
      {activeFilter === 'dues' ? (
        rentbook.dueRecords.length > 0 ? (
          <View style={styles.list}>
            {rentbook.dueRecords.map((record) => {
              const title = record.category || record.description || 'Due';
              const periodLabel = formatDatePeriodRange(record.dueFrom, record.dueTo);
              const dueDateLabel = record.dueTo
                ? `Due on ${formatShortDate(record.dueTo)}`
                : 'Due date not set';

              return (
                <View key={record.id} style={styles.entryCard}>
                  <Pressable
                    onPress={() => onOpenDueActions(record)}
                    accessibilityRole="button"
                    accessibilityLabel={`${title}, ${formatInrAmount(record.amount)}, ${dueDateLabel}. Tap for more actions.`}
                    style={({ pressed }) => [styles.entryTop, pressed && styles.pressedSoft]}>
                    {renderAvatar()}

                    <View style={styles.entryMiddle}>
                      <Text style={styles.entryTitle} numberOfLines={1}>
                        {title}
                      </Text>
                      <Text style={styles.entryMeta} numberOfLines={1}>
                        Period: {periodLabel}
                      </Text>
                    </View>

                    <View style={styles.entryRight}>
                      <View style={styles.dueAmountPill}>
                        <Text style={styles.dueAmountText}>
                          {formatInrAmount(record.amount)}
                        </Text>
                      </View>
                      <Text style={styles.dueDateText} numberOfLines={1}>
                        {dueDateLabel}
                      </Text>
                    </View>
                  </Pressable>

                  <View style={styles.entryDivider} />

                  <View style={styles.entryActionsRow}>
                    <Pressable
                      onPress={() => onMarkAsPaid(record)}
                      accessibilityRole="button"
                      accessibilityLabel={`Mark ${title} due as paid`}
                      style={({ pressed }) => [styles.entryActionBtn, pressed && styles.pressedSoft]}>
                      <Text style={styles.markPaidText}>Mark as Paid</Text>
                    </Pressable>

                    <View style={styles.entryVerticalDivider} />

                    <Pressable
                      onPress={() => onSendReminder(record)}
                      accessibilityRole="button"
                      accessibilityLabel={`Send WhatsApp reminder for ${title}`}
                      style={({ pressed }) => [styles.entryActionBtn, pressed && styles.pressedSoft]}>
                      <WhatsAppLogo size={20} />
                      <Text style={styles.reminderText}>Reminder</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <CheckCircle2 size={24} color={Colors.light.successText} strokeWidth={1.9} />
            </View>
            <Text style={styles.emptyTitle}>No pending dues</Text>
            <Text style={styles.emptyMessage}>
              All recorded dues for {tenant.name} are cleared. Tap Add Due below to create a new due.
            </Text>
          </View>
        )
      ) : null}

      {activeFilter === 'collections' ? (
        rentbook.collectionRecords.length > 0 ? (
          <View style={styles.list}>
            {rentbook.collectionRecords.map((record) => (
              <View key={record.id} style={styles.simpleEntryCard}>
                <View style={styles.collectionIconWrap}>
                  <CheckCircle2 size={20} color={Colors.light.successText} strokeWidth={2} />
                </View>
                <View style={styles.entryMiddle}>
                  <Text style={styles.entryTitle} numberOfLines={1}>
                    {record.category || 'Payment Collected'}
                  </Text>
                  <Text style={styles.entryMeta} numberOfLines={1}>
                    {record.description || 'Recorded in Rentbook'}
                  </Text>
                  {record.dueTo ? (
                    <Text style={styles.collectionDate}>
                      Paid on {formatShortDate(record.dueTo)}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.collectionAmountPill}>
                  <Text style={styles.collectionAmountText}>
                    {formatInrAmount(record.amount)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <Receipt size={22} color={Colors.light.primary} strokeWidth={1.9} />
            </View>
            <Text style={styles.emptyTitle}>No collections recorded</Text>
            <Text style={styles.emptyMessage}>
              Payments collected from {tenant.name} will appear here once recorded or marked as paid.
            </Text>
          </View>
        )
      ) : null}

      {activeFilter === 'deposit' ? (
        <View style={styles.list}>
          <View style={styles.depositOverviewCard}>
            <View style={styles.depositIconWrap}>
              <ShieldCheck size={22} color={Colors.light.successText} strokeWidth={2} />
            </View>
            <View style={styles.entryMiddle}>
              <Text style={styles.entryTitle}>Security Deposit</Text>
              <Text style={styles.entryMeta}>
                Collected {formatInrAmount(rentbook.securityDepositPaid)} of{' '}
                {formatInrAmount(rentbook.securityDepositTotal)}
              </Text>
            </View>
          </View>

          {rentbook.depositRecords.map((record) => {
            const isPaid = record.type === 'collection';
            return (
              <View key={record.id} style={styles.simpleEntryCard}>
                <View style={styles.entryMiddle}>
                  <Text style={styles.entryTitle} numberOfLines={1}>
                    {isPaid ? 'Deposit Collected' : 'Deposit Due'}
                  </Text>
                  <Text style={styles.entryMeta} numberOfLines={1}>
                    {record.description || 'Security Deposit'}
                  </Text>
                </View>
                <View style={isPaid ? styles.collectionAmountPill : styles.dueAmountPill}>
                  <Text style={isPaid ? styles.collectionAmountText : styles.dueAmountText}>
                    {formatInrAmount(record.amount)}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}

      {activeFilter === 'refunds' ? (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconWrap}>
            <RotateCcw size={22} color={Colors.light.primary} strokeWidth={1.9} />
          </View>
          <Text style={styles.emptyTitle}>No refunds recorded</Text>
          <Text style={styles.emptyMessage}>
            Deposit refunds for {tenant.name} will appear here once refund ledger persistence is configured.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },
  summaryScroll: {
    marginHorizontal: -Spacing.three,
  },
  summaryScrollContent: {
    paddingHorizontal: Spacing.three,
    gap: 10,
  },
  summaryCard: {
    minWidth: 126,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    gap: 4,
  },
  summaryCardActive: {
    borderColor: Colors.light.primary,
    borderWidth: 1.2,
    backgroundColor: Colors.light.primaryMuted,
  },
  summaryLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.text,
  },
  summaryValue: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  valueDanger: {
    color: Colors.light.expenseText,
  },
  valueSuccess: {
    color: Colors.light.successText,
  },
  list: {
    gap: 12,
  },
  entryCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  entryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  avatarImage: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.backgroundElement,
    flexShrink: 0,
  },
  avatarFallback: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarInitials: {
    fontSize: 17,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  entryMiddle: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  entryTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  entryMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  entryRight: {
    alignItems: 'flex-end',
    gap: 6,
    flexShrink: 0,
  },
  dueAmountPill: {
    backgroundColor: Colors.light.expenseMuted,
    borderWidth: 1,
    borderColor: Colors.light.expenseBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  dueAmountText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  dueDateText: {
    fontSize: 11.5,
    lineHeight: 15,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  entryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
  },
  entryActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
  },
  entryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 48,
    paddingHorizontal: 10,
  },
  entryVerticalDivider: {
    width: StyleSheet.hairlineWidth,
    height: '60%',
    backgroundColor: Colors.light.border,
  },
  markPaidText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  reminderText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  simpleEntryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  collectionIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.light.successMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  collectionDate: {
    fontSize: 11.5,
    lineHeight: 15,
    color: Colors.light.textMuted,
    fontVariant: ['tabular-nums'],
  },
  collectionAmountPill: {
    backgroundColor: Colors.light.successMuted,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    flexShrink: 0,
  },
  collectionAmountText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.successText,
    fontVariant: ['tabular-nums'],
  },
  depositOverviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.successMuted,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  depositIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 290,
  },
  pressed: {
    opacity: 0.78,
  },
  pressedSoft: {
    backgroundColor: '#F5F7FC',
  },
});
