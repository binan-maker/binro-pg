import {
  Banknote,
  Building2,
  CreditCard,
  Home,
  Inbox,
  Landmark,
  ReceiptText,
  Smartphone,
} from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { COLLECTION_MONEY_GREEN, REFUND_TEAL_GREEN } from '@/components/home/finance-overview';
import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { Colors, Spacing, Typography } from '@/constants/theme';
import {
  formatINR,
  formatShortDate,
  type FinanceCollectionListItem,
  type FinanceRefundListItem,
} from '@/utils/finance';

function renderPaymentModeIcon(mode: string, color: string) {
  const lower = mode.toLowerCase();
  if (lower.includes('upi') || lower.includes('online')) {
    return <Smartphone size={14} color={color} strokeWidth={1.9} />;
  }
  if (lower.includes('bank')) {
    return <Landmark size={14} color={color} strokeWidth={1.9} />;
  }
  if (lower.includes('card')) {
    return <CreditCard size={14} color={color} strokeWidth={1.9} />;
  }
  if (lower.includes('cheque')) {
    return <ReceiptText size={14} color={color} strokeWidth={1.9} />;
  }
  if (lower.includes('cash')) {
    return <Banknote size={14} color={color} strokeWidth={1.9} />;
  }
  return <Building2 size={14} color={color} strokeWidth={1.9} />;
}

type CollectedPaymentsListProps = {
  items: readonly FinanceCollectionListItem[];
  hasSearchQuery: boolean;
  hasActiveFilters?: boolean;
  onPressShareReceipt: (item: FinanceCollectionListItem) => void;
};

export function CollectedPaymentsList({
  items,
  hasSearchQuery,
  hasActiveFilters = false,
  onPressShareReceipt,
}: CollectedPaymentsListProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Collected Payments ({items.length})</Text>

      {items.length > 0 ? (
        <View style={styles.listStack}>
          {items.map((item) => {
            const paidDateLabel = item.paidDate ? formatShortDate(item.paidDate) : '';
            const modeLabel = item.paymentMode === 'Bank' ? 'Bank Transfer' : item.paymentMode;

            return (
              <View key={item.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <TenantAvatar
                    name={item.tenantName}
                    avatarUri={item.avatarUri}
                    size={50}
                  />

                  <View style={styles.infoWrap}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.tenantName}
                    </Text>

                    <View style={styles.metaItem}>
                      <Home size={14} color={Colors.light.primary} strokeWidth={1.9} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        Room {item.roomNumber}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.rightCol}>
                    <Text style={styles.collectionAmount} numberOfLines={1}>
                      {formatINR(item.amount)}
                    </Text>

                    <View style={styles.modeRow}>
                      <Text style={styles.modeText}>{modeLabel}</Text>
                      {renderPaymentModeIcon(item.paymentMode, COLLECTION_MONEY_GREEN)}
                    </View>

                    {paidDateLabel ? (
                      <Text style={styles.paidDateText} numberOfLines={1}>
                        Paid on {paidDateLabel}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={styles.horizontalDivider} />

                <View style={styles.footerRow}>
                  <View style={styles.receivedByWrap}>
                    <Text style={styles.receivedByLabel}>Received By:</Text>
                    <Text style={styles.receivedByName} numberOfLines={1}>
                      {item.receivedBy}
                    </Text>
                  </View>

                  <Pressable
                    onPress={() => onPressShareReceipt(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`Share payment receipt with ${item.tenantName}`}
                    style={({ pressed }) => [
                      styles.shareReceiptBtn,
                      pressed && styles.pressed,
                    ]}>
                    <WhatsAppLogo size={18} />
                    <Text style={styles.shareReceiptText}>Share Receipt</Text>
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
            <Inbox size={26} color={Colors.light.textMuted} strokeWidth={1.6} />
          </View>
          <Text style={styles.emptyText}>
            {hasSearchQuery || hasActiveFilters
              ? 'No matching collections found.'
              : 'No collected payments yet.'}
          </Text>
        </View>
      )}
    </View>
  );
}

type RefundsListProps = {
  items: readonly FinanceRefundListItem[];
  hasSearchQuery: boolean;
  hasActiveFilters?: boolean;
  onPressRefund?: (item: FinanceRefundListItem) => void;
};

export function RefundsList({
  items,
  hasSearchQuery,
  hasActiveFilters = false,
  onPressRefund,
}: RefundsListProps) {
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>
        {items.length > 0 ? `Refunds (${items.length})` : 'Refunds'}
      </Text>

      {items.length > 0 ? (
        <View style={styles.listStack}>
          {items.map((item) => {
            const refundDateLabel = item.refundDate ? formatShortDate(item.refundDate) : '';
            const modeLabel = item.paymentMode === 'Bank' ? 'Bank Transfer' : item.paymentMode;

            return (
              <Pressable
                key={item.id}
                onPress={() => onPressRefund?.(item)}
                disabled={!onPressRefund}
                accessibilityRole={onPressRefund ? 'button' : undefined}
                style={({ pressed }) => [styles.card, pressed && onPressRefund && styles.pressed]}>
                <View style={styles.cardTop}>
                  <TenantAvatar
                    name={item.tenantName}
                    avatarUri={item.avatarUri}
                    size={50}
                  />

                  <View style={styles.infoWrap}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.tenantName}
                    </Text>

                    <View style={styles.metaItem}>
                      <Home size={14} color={Colors.light.primary} strokeWidth={1.9} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        Room {item.roomNumber}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.rightCol}>
                    <Text style={styles.refundAmount} numberOfLines={1}>
                      {formatINR(item.amount)}
                    </Text>

                    <View style={styles.modeRow}>
                      <Text style={styles.modeText}>{modeLabel}</Text>
                      {renderPaymentModeIcon(item.paymentMode, REFUND_TEAL_GREEN)}
                    </View>

                    {refundDateLabel ? (
                      <Text style={styles.refundDateText} numberOfLines={1}>
                        Refunded on {refundDateLabel}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={styles.horizontalDivider} />

                <View style={styles.footerRow}>
                  <View style={styles.receivedByWrap}>
                    <Text style={styles.receivedByLabel}>Recorded By:</Text>
                    <Text style={styles.receivedByName} numberOfLines={1}>
                      {item.recordedBy}
                    </Text>
                  </View>
                  {item.receiptNumber ? (
                    <Text style={styles.receiptTag}>{item.receiptNumber}</Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}

          <Text style={styles.footerCaption}>
            Showing all {items.length} {items.length === 1 ? 'item' : 'items'}
          </Text>
        </View>
      ) : (
        <View style={styles.refundsEmptyWrap}>
          <Inbox size={44} color={Colors.light.textMuted} strokeWidth={1.5} />
          <Text style={styles.refundsEmptyText}>
            {hasSearchQuery || hasActiveFilters ? 'No matching refunds found.' : 'No refunds yet.'}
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
  infoWrap: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  name: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '500',
    color: Colors.light.text,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    flexShrink: 1,
  },
  rightCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 3,
    flexShrink: 0,
  },
  collectionAmount: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '600',
    color: COLLECTION_MONEY_GREEN,
    fontVariant: ['tabular-nums'],
  },
  refundAmount: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '600',
    color: REFUND_TEAL_GREEN,
    fontVariant: ['tabular-nums'],
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  modeText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '400',
    color: Colors.light.text,
  },
  paidDateText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: COLLECTION_MONEY_GREEN,
  },
  refundDateText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: REFUND_TEAL_GREEN,
  },
  horizontalDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.outline,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  receivedByWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  receivedByLabel: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  receivedByName: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  shareReceiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    flexShrink: 0,
  },
  shareReceiptText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.text,
  },
  receiptTag: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.textSecondary,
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
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  refundsEmptyWrap: {
    paddingVertical: 56,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  refundsEmptyText: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
});
