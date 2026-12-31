import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Receipt,
  Reply,
  Share2,
  ShieldCheck,
} from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { MockFinancialRecord, MockTenant } from '@/types/home';
import type { TenantRentbookFilter } from '@/types/tenants';
import { formatShortDate } from '@/utils/finance';
import {
  formatDatePeriodRange,
  isDueOverdue,
  type DepositHistoryEntry,
  type TenantDepositBookData,
  type TenantRentbookData,
} from '@/utils/tenant-details';

type TenantDetailsRentbookTabProps = {
  tenant: MockTenant;
  rentbook: TenantRentbookData;
  depositBook: TenantDepositBookData;
  activeFilter: TenantRentbookFilter;
  onChangeFilter: (filter: TenantRentbookFilter) => void;
  onOpenDueActions: (record: MockFinancialRecord) => void;
  onRecordPayment: (record: MockFinancialRecord) => void;
  onSendReminder: (record: MockFinancialRecord) => void;
  onOpenCollectionDetails: (collectionId: string) => void;
  onShareCollectionReceipt: (record: MockFinancialRecord) => void;
  onOpenAdjustDeposit: () => void;
  onOpenRefundDeposit: () => void;
  onOpenDepositBook: () => void;
  onPressDepositHistoryEntry: (entry: DepositHistoryEntry) => void;
};

export function TenantDetailsRentbookTab({
  tenant,
  rentbook,
  depositBook,
  activeFilter,
  onChangeFilter,
  onOpenDueActions,
  onRecordPayment,
  onSendReminder,
  onOpenCollectionDetails,
  onShareCollectionReceipt,
  onOpenAdjustDeposit,
  onOpenRefundDeposit,
  onOpenDepositBook,
  onPressDepositHistoryEntry,
}: TenantDetailsRentbookTabProps) {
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
      value: `${formatInrAmount(depositBook.remainingHeld)} held`,
      tone: depositBook.remainingHeld > 0 ? 'success' : 'neutral',
    },
  ];

  const progressPct = Math.round(depositBook.progressRatio * 100);

  return (
    <View style={styles.container}>
      {/* Exactly 3 Summary Filter Cards */}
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

      {/* A. Dues Pending */}
      {activeFilter === 'dues' ? (
        rentbook.dueRecords.length > 0 ? (
          <View style={styles.list}>
            {rentbook.dueRecords.map((record) => {
              const title = record.category || record.description || 'Due';
              const periodLabel = formatDatePeriodRange(record.dueFrom, record.dueTo);
              const overdue = isDueOverdue(record.dueTo);
              const isPartial = record.paymentStatus === 'partial';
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
                    <TenantAvatar
                      name={tenant.name}
                      avatarUri={tenant.avatarUri}
                      size={48}
                    />

                    <View style={styles.entryMiddle}>
                      <View style={styles.titleBadgeRow}>
                        <Text style={styles.entryTitle} numberOfLines={1}>
                          {title}
                        </Text>
                        {overdue ? (
                          <View style={styles.overdueBadge}>
                            <Text style={styles.overdueBadgeText}>Overdue</Text>
                          </View>
                        ) : null}
                        {isPartial ? (
                          <View style={styles.partialBadge}>
                            <Text style={styles.partialBadgeText}>Partial</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.entryMeta} numberOfLines={1}>
                        Period: {periodLabel}
                      </Text>
                      <Text
                        style={[styles.dueDateSub, overdue && styles.dueDateOverdue]}
                        numberOfLines={1}>
                        {dueDateLabel}
                      </Text>
                    </View>

                    <View style={styles.entryRight}>
                      <View style={styles.dueAmountPill}>
                        <Text style={styles.dueAmountText}>
                          {formatInrAmount(record.amount)}
                        </Text>
                      </View>
                    </View>
                  </Pressable>

                  <View style={styles.entryDivider} />

                  <View style={styles.entryActionsRow}>
                    <Pressable
                      onPress={() => onRecordPayment(record)}
                      accessibilityRole="button"
                      accessibilityLabel={`Record payment for ${title}`}
                      style={({ pressed }) => [styles.entryActionBtn, pressed && styles.pressedSoft]}>
                      <Text style={styles.markPaidText}>Record Payment</Text>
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
        ) : rentbook.collectionRecords.length === 0 && rentbook.adjustmentRecords.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <Clock size={22} color={Colors.light.primary} strokeWidth={1.9} />
            </View>
            <Text style={styles.emptyTitle}>No dues recorded yet</Text>
            <Text style={styles.emptyMessage}>
              No rent, deposit, or extra dues have been recorded for {tenant.name} yet. Tap Add Due below to create one.
            </Text>
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <CheckCircle2 size={24} color={Colors.light.successText} strokeWidth={1.9} />
            </View>
            <Text style={styles.emptyTitle}>No pending dues</Text>
            <Text style={styles.emptyMessage}>
              All recorded dues for {tenant.name} are settled. Tap Add Due below to create a new due.
            </Text>
          </View>
        )
      ) : null}

      {/* B. Collections */}
      {activeFilter === 'collections' ? (
        rentbook.collectionRecords.length > 0 ? (
          <View style={styles.list}>
            {rentbook.collectionRecords.map((record) => {
              const paidDate = record.recordedAt || record.dueTo;
              return (
                <View key={record.id} style={styles.entryCard}>
                  <Pressable
                    onPress={() => onOpenCollectionDetails(record.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${record.category || 'Collection'} ${formatInrAmount(record.amount)} received from ${tenant.name}. Tap for receipt details.`}
                    style={({ pressed }) => [styles.entryTop, pressed && styles.pressedSoft]}>
                    <TenantAvatar
                      name={tenant.name}
                      avatarUri={tenant.avatarUri}
                      size={46}
                    />
                    <View style={styles.entryMiddle}>
                      <Text style={styles.entryTitle} numberOfLines={1}>
                        {tenant.name}
                      </Text>
                      <Text style={styles.entryMeta} numberOfLines={1}>
                        Room {tenant.roomNumber} · {record.category || 'Payment'}
                      </Text>
                      <Text style={styles.collectionDate} numberOfLines={1}>
                        {paidDate ? `Paid ${formatShortDate(paidDate)}` : 'Date not recorded'}
                        {record.paymentMode ? ` · ${record.paymentMode}` : ''}
                        {record.recordedBy ? ` · by ${record.recordedBy}` : ''}
                      </Text>
                    </View>
                    <View style={styles.entryRight}>
                      <View style={styles.collectionAmountPill}>
                        <Text style={styles.collectionAmountText}>
                          {formatInrAmount(record.amount)}
                        </Text>
                      </View>
                      <ChevronRight size={16} color={Colors.light.textMuted} strokeWidth={2} />
                    </View>
                  </Pressable>

                  <View style={styles.entryDivider} />

                  <View style={styles.entryActionsRow}>
                    <Pressable
                      onPress={() => onOpenCollectionDetails(record.id)}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.entryActionBtn, pressed && styles.pressedSoft]}>
                      <Receipt size={16} color={Colors.light.text} strokeWidth={2} />
                      <Text style={styles.markPaidText}>View Receipt</Text>
                    </Pressable>

                    <View style={styles.entryVerticalDivider} />

                    <Pressable
                      onPress={() => onShareCollectionReceipt(record)}
                      accessibilityRole="button"
                      accessibilityLabel={`Share receipt for ${record.category || 'payment'}`}
                      style={({ pressed }) => [styles.entryActionBtn, pressed && styles.pressedSoft]}>
                      <Share2 size={16} color={Colors.light.primary} strokeWidth={2} />
                      <Text style={styles.reminderText}>Share Receipt</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <Receipt size={22} color={Colors.light.primary} strokeWidth={1.9} />
            </View>
            <Text style={styles.emptyTitle}>No collections recorded</Text>
            <Text style={styles.emptyMessage}>
              Payments collected from {tenant.name} will appear here once recorded.
            </Text>
          </View>
        )
      ) : null}

      {/* C. Security Deposit */}
      {activeFilter === 'deposit' ? (
        <View style={styles.list}>
          <View style={styles.depositSummaryCard}>
            <View style={styles.depositTopRow}>
              <View style={styles.depositHeaderLeft}>
                <TenantAvatar
                  name={tenant.name}
                  avatarUri={tenant.avatarUri}
                  size={34}
                />
                <Text style={styles.depositMainLabel}>Deposit held</Text>
              </View>
              <Text style={styles.depositMainValue}>
                {formatInrAmount(depositBook.remainingHeld)}
              </Text>
            </View>

            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${progressPct}%` as `${number}%` },
                ]}
              />
            </View>

            <View style={styles.depositRows}>
              <View style={styles.depositRow}>
                <Text style={styles.depositRowLabel}>Received</Text>
                <Text style={styles.depositRowValue}>
                  <Text style={styles.depositRowGreen}>
                    {formatInrAmount(depositBook.received)}
                  </Text>
                  {depositBook.configuredTotal > 0 ? (
                    <Text style={styles.depositRowMuted}>
                      {` of ${formatInrAmount(depositBook.configuredTotal)}`}
                    </Text>
                  ) : null}
                </Text>
              </View>

              <View style={styles.depositRow}>
                <Text style={styles.depositRowLabel}>Still due</Text>
                <Text
                  style={[
                    styles.depositRowValue,
                    depositBook.stillDue > 0 && styles.valueDanger,
                  ]}>
                  {formatInrAmount(depositBook.stillDue)}
                </Text>
              </View>

              <View style={styles.depositRow}>
                <Text style={styles.depositRowLabel}>Adjusted on dues</Text>
                <Text style={styles.depositRowValue}>
                  {formatInrAmount(depositBook.adjusted)}
                </Text>
              </View>

              <View style={styles.depositRow}>
                <Text style={styles.depositRowLabel}>Refunded</Text>
                <Text style={styles.depositRowValue}>
                  {formatInrAmount(depositBook.refunded)}
                </Text>
              </View>
            </View>

            <View style={styles.depositStatusRow}>
              <View
                style={[
                  styles.statusBadge,
                  depositBook.status === 'fully_paid' && styles.statusFullyPaid,
                  depositBook.status === 'partially_paid' && styles.statusPartial,
                  depositBook.status === 'not_received' && styles.statusNotReceived,
                ]}>
                {depositBook.status === 'fully_paid' ? (
                  <CheckCircle2 size={14} color={Colors.light.successText} strokeWidth={2.2} />
                ) : depositBook.status === 'partially_paid' ? (
                  <Clock size={14} color="#B45309" strokeWidth={2.2} />
                ) : (
                  <ShieldCheck size={14} color={Colors.light.textSecondary} strokeWidth={2.1} />
                )}
                <Text
                  style={[
                    styles.statusBadgeText,
                    depositBook.status === 'fully_paid' && styles.statusTextGreen,
                    depositBook.status === 'partially_paid' && styles.statusTextAmber,
                    depositBook.status === 'not_received' && styles.statusTextMuted,
                  ]}>
                  {depositBook.statusLabel}
                </Text>
              </View>
            </View>

            <View style={styles.depositActionRow}>
              <Pressable
                onPress={onOpenAdjustDeposit}
                accessibilityRole="button"
                accessibilityLabel="Adjust on Dues"
                style={({ pressed }) => [styles.depositAdjustBtn, pressed && styles.pressed]}>
                <ArrowLeftRight size={16} color={Colors.light.primary} strokeWidth={2.1} />
                <Text style={styles.depositAdjustBtnText} numberOfLines={1}>
                  Adjust on Dues
                </Text>
              </Pressable>

              <Pressable
                onPress={onOpenRefundDeposit}
                accessibilityRole="button"
                accessibilityLabel="Refund deposit"
                style={({ pressed }) => [styles.depositRefundBtn, pressed && styles.pressed]}>
                <Reply size={16} color={Colors.light.surface} strokeWidth={2.1} />
                <Text style={styles.depositRefundBtnText} numberOfLines={1}>
                  Refund
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={onOpenDepositBook}
              accessibilityRole="button"
              accessibilityLabel="Open Deposit Book"
              style={({ pressed }) => [styles.depositBookLink, pressed && styles.pressed]}>
              <BookOpen size={15} color={Colors.light.primary} strokeWidth={2} />
              <Text style={styles.depositBookLinkText}>Open Deposit Book</Text>
              <ChevronRight size={15} color={Colors.light.primary} strokeWidth={2.2} />
            </Pressable>
          </View>

          <Text style={styles.historyHeading}>Deposit History</Text>

          {depositBook.history.length > 0 ? (
            depositBook.history.map((entry) => {
              const dateLabel = entry.date ? formatShortDate(entry.date) : 'Date not recorded';
              const isReceived = entry.type === 'received';
              const isAdjustment = entry.type === 'adjustment';

              return (
                <Pressable
                  key={entry.id}
                  onPress={() => onPressDepositHistoryEntry(entry)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.simpleEntryCard, pressed && styles.pressedSoft]}>
                  <View
                    style={[
                      styles.historyIconCircle,
                      isAdjustment ? styles.iconAmberBg : styles.iconGreenBg,
                    ]}>
                    {isReceived ? (
                      <ArrowDownCircle size={20} color={Colors.light.success} strokeWidth={2} />
                    ) : isAdjustment ? (
                      <ArrowLeftRight size={18} color="#D97706" strokeWidth={2} />
                    ) : (
                      <ArrowUpCircle size={20} color={Colors.light.successText} strokeWidth={2} />
                    )}
                  </View>

                  <View style={styles.entryMiddle}>
                    <Text style={styles.entryTitle} numberOfLines={1}>
                      {isReceived
                        ? 'Received'
                        : isAdjustment
                          ? 'Adjusted on dues'
                          : 'Refunded'}
                    </Text>
                    <Text style={styles.entryMeta} numberOfLines={1}>
                      {dateLabel}
                      {entry.paymentMode ? ` · ${entry.paymentMode}` : ''}
                      {isAdjustment && entry.relatedDueLabel ? ` · ${entry.relatedDueLabel}` : ''}
                    </Text>
                  </View>

                  <View style={styles.entryRight}>
                    <Text
                      style={[
                        styles.historyAmount,
                        isReceived
                          ? styles.valueSuccess
                          : isAdjustment
                            ? styles.textAmber
                            : styles.valueSuccess,
                      ]}>
                      {isReceived ? '+' : '−'}
                      {formatInrAmount(entry.amount)}
                    </Text>
                    <Text style={styles.heldLabel}>
                      {entry.type === 'refund'
                        ? 'Refunded'
                        : `Held ${formatInrAmount(entry.heldBalanceAfter)}`}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          ) : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <ShieldCheck size={22} color={Colors.light.primary} strokeWidth={1.9} />
              </View>
              <Text style={styles.emptyTitle}>No deposit transactions yet</Text>
              <Text style={styles.emptyMessage}>
                Deposit receipts, adjustments on dues, and refunds for {tenant.name} will appear here.
              </Text>
            </View>
          )}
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
    minWidth: 120,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
    fontSize: 14.5,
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
  textAmber: {
    color: '#D97706',
  },
  list: {
    gap: 12,
  },
  entryCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    overflow: 'hidden',
  },
  entryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  entryMiddle: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  titleBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  entryTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
    flexShrink: 1,
  },
  overdueBadge: {
    backgroundColor: Colors.light.expenseMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.expenseBorder,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  overdueBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: Colors.light.expenseText,
  },
  partialBadge: {
    backgroundColor: '#FEF3C7',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  partialBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#B45309',
  },
  entryMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  dueDateSub: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textMuted,
    fontVariant: ['tabular-nums'],
  },
  dueDateOverdue: {
    color: Colors.light.expenseText,
    fontWeight: '500',
  },
  entryRight: {
    alignItems: 'flex-end',
    gap: 4,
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
  entryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
  },
  entryActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
  },
  entryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 46,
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
    borderColor: Colors.light.outline,
    paddingHorizontal: 16,
    paddingVertical: 14,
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
    paddingHorizontal: 11,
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
  depositSummaryCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 16,
    gap: 12,
  },
  depositTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  depositHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  depositMainLabel: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  depositMainValue: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
    backgroundColor: Colors.light.success,
  },
  depositRows: {
    gap: 8,
  },
  depositRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  depositRowLabel: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
  },
  depositRowValue: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  depositRowGreen: {
    color: Colors.light.successText,
    fontWeight: '600',
  },
  depositRowMuted: {
    color: Colors.light.textSecondary,
    fontWeight: '400',
  },
  depositStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusFullyPaid: {
    backgroundColor: Colors.light.successMuted,
  },
  statusPartial: {
    backgroundColor: '#FEF3C7',
  },
  statusNotReceived: {
    backgroundColor: '#F1F5F9',
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  statusTextGreen: {
    color: Colors.light.successText,
  },
  statusTextAmber: {
    color: '#B45309',
  },
  statusTextMuted: {
    color: Colors.light.textSecondary,
  },
  depositActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  depositAdjustBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  depositAdjustBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  depositRefundBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  depositRefundBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  depositBookLink: {
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  depositBookLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  historyHeading: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
    marginTop: 2,
  },
  historyIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconGreenBg: {
    backgroundColor: Colors.light.successMuted,
  },
  iconAmberBg: {
    backgroundColor: '#FEF7E0',
  },
  historyAmount: {
    fontSize: 14.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  heldLabel: {
    fontSize: 11.5,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
