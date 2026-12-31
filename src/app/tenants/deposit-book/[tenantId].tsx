import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowDownCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  IndianRupee,
  Reply,
  ShieldCheck,
  User,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { DepositAdjustmentDetailsSheet } from '@/components/tenants/details/deposit-adjustment-details-sheet';
import { RefundToTenantSheet } from '@/components/tenants/details/refund-to-tenant-sheet';
import { UseDepositSheet } from '@/components/tenants/details/use-deposit-sheet';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { formatInrAmount } from '@/lib/room-form';
import type { DepositPaymentMode } from '@/types/home';
import type { DepositDueAllocationInput } from '@/types/tenants';
import { formatShortDate } from '@/utils/finance';
import {
  computeTenantDepositBook,
  type DepositHistoryEntry,
} from '@/utils/tenant-details';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));
const PAGE_BG = 'transparent';

function DepositHistoryCard({
  entry,
  onPress,
}: {
  entry: DepositHistoryEntry;
  onPress: (entry: DepositHistoryEntry) => void;
}) {
  const dateLabel = entry.date ? formatShortDate(entry.date) : 'Date not recorded';

  if (entry.type === 'received') {
    const periodSuffix = entry.date
      ? `${entry.date.slice(5, 7)}/${entry.date.slice(0, 4)}`
      : '';
    const categoryChip = entry.category
      ? periodSuffix
        ? `${entry.category} · ${periodSuffix}`
        : entry.category
      : '';

    return (
      <Pressable
        onPress={() => onPress(entry)}
        accessibilityRole="button"
        accessibilityLabel={`Received ${formatInrAmount(entry.amount)} on ${dateLabel}. Tap for receipt details.`}
        style={({ pressed }) => [styles.historyCard, pressed && styles.pressed]}>
        <View style={styles.historyTopRow}>
          <View style={[styles.historyIconCircle, styles.iconGreenBg]}>
            <ArrowDownCircle size={22} color={Colors.light.success} strokeWidth={1.9} />
          </View>
          <View style={styles.historyMiddle}>
            <Text style={styles.historyTitle}>Received</Text>
            <Text style={styles.historyDate}>{dateLabel}</Text>
          </View>
          <View style={styles.historyRight}>
            <Text style={[styles.historyAmount, styles.textGreen]}>
              +{formatInrAmount(entry.amount)}
            </Text>
            <Text style={styles.heldLabel}>
              Held {formatInrAmount(entry.heldBalanceAfter)}
            </Text>
          </View>
        </View>

        {entry.paymentMode || categoryChip || entry.recordedBy || entry.referenceNumber ? (
          <View style={styles.chipWrap}>
            {entry.paymentMode ? (
              <View style={styles.metaChip}>
                <Text style={styles.metaChipText}>{entry.paymentMode}</Text>
              </View>
            ) : null}
            {categoryChip ? (
              <View style={styles.metaChip}>
                <Text style={styles.metaChipText}>{categoryChip}</Text>
              </View>
            ) : null}
            {entry.recordedBy ? (
              <View style={styles.metaChip}>
                <Text style={styles.metaChipText}>by {entry.recordedBy}</Text>
              </View>
            ) : null}
            {entry.referenceNumber ? (
              <View style={styles.metaChip}>
                <Text style={styles.metaChipText}>Ref {entry.referenceNumber}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </Pressable>
    );
  }

  if (entry.type === 'adjustment') {
    const showDescription = Boolean(entry.description?.trim());
    return (
      <Pressable
        onPress={() => onPress(entry)}
        accessibilityRole="button"
        accessibilityLabel={`Adjusted ${formatInrAmount(entry.amount)} on dues on ${dateLabel}. Tap for details.`}
        style={({ pressed }) => [styles.historyCard, pressed && styles.pressed]}>
        <View style={styles.historyTopRow}>
          <View style={[styles.historyIconCircle, styles.iconAmberBg]}>
            <ArrowLeftRight size={20} color="#D97706" strokeWidth={2} />
          </View>
          <View style={styles.historyMiddle}>
            <Text style={styles.historyTitle}>Adjusted on dues</Text>
            <Text style={styles.historyDate}>{dateLabel}</Text>
          </View>
          <View style={styles.historyRight}>
            <Text style={[styles.historyAmount, styles.textAmber]}>
              −{formatInrAmount(entry.amount)}
            </Text>
            <Text style={styles.heldLabel}>
              Held {formatInrAmount(entry.heldBalanceAfter)}
            </Text>
          </View>
        </View>

        {entry.relatedDueLabel ? (
          <View style={styles.chipWrap}>
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>{entry.relatedDueLabel}</Text>
            </View>
          </View>
        ) : null}

        {showDescription ? (
          <Text style={styles.historyDescription}>{entry.description}</Text>
        ) : null}
      </Pressable>
    );
  }

  const showRefundNote = Boolean(
    entry.description?.trim() && entry.description.trim() !== 'Deposit refunded to tenant'
  );

  return (
    <Pressable
      onPress={() => onPress(entry)}
      accessibilityRole="button"
      accessibilityLabel={`Refunded ${formatInrAmount(entry.amount)} on ${dateLabel}. Tap for refund details.`}
      style={({ pressed }) => [styles.historyCard, pressed && styles.pressed]}>
      <View style={styles.historyTopRow}>
        <View style={[styles.historyIconCircle, styles.iconGreenBg]}>
          <ArrowUpCircle size={22} color={Colors.light.successText} strokeWidth={1.9} />
        </View>
        <View style={styles.historyMiddle}>
          <Text style={styles.historyTitle}>Refunded</Text>
          <Text style={styles.historyDate}>{dateLabel}</Text>
        </View>
        <View style={styles.historyRight}>
          <Text style={[styles.historyAmount, styles.textGreenDark]}>
            −{formatInrAmount(entry.amount)}
          </Text>
          <View style={styles.refundedBadge}>
            <Text style={styles.refundedBadgeText}>Refunded</Text>
          </View>
        </View>
      </View>

      {entry.paymentMode || entry.recordedBy ? (
        <View style={styles.chipWrap}>
          {entry.paymentMode ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>{entry.paymentMode}</Text>
            </View>
          ) : null}
          {entry.recordedBy ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>by {entry.recordedBy}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {showRefundNote ? (
        <Text style={styles.historyDescription}>{entry.description}</Text>
      ) : null}
    </Pressable>
  );
}

export default function DepositBookScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tenantId?: string }>();
  const tenantId = typeof params.tenantId === 'string' ? params.tenantId : '';

  const { profile, user } = useAuth();
  const {
    isDemoMode,
    properties,
    tenants,
    movedOutTenants,
    financialRecords,
    adjustDepositForDues,
    recordDepositRefund,
  } = usePropertySelection();

  const [useDepositOpen, setUseDepositOpen] = useState(false);
  const [refundSheetOpen, setRefundSheetOpen] = useState(false);
  const [selectedAdjustment, setSelectedAdjustment] = useState<DepositHistoryEntry | null>(null);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const tenant = useMemo(() => {
    if (!tenantId) return null;
    if (!isDemoMode && MOCK_TENANT_IDS.has(tenantId)) return null;
    return (
      tenants.find((item) => item.id === tenantId) ??
      movedOutTenants.find((item) => item.id === tenantId) ??
      null
    );
  }, [isDemoMode, movedOutTenants, tenantId, tenants]);

  const propertyName = useMemo(() => {
    if (!tenant) return 'Property';
    return properties.find((p) => p.id === tenant.propertyId)?.name ?? 'Property';
  }, [properties, tenant]);

  const depositBook = useMemo(
    () => (tenant ? computeTenantDepositBook(tenant, financialRecords) : null),
    [financialRecords, tenant]
  );

  const ownerName = useMemo(() => {
    const profileName = [profile?.first_name, profile?.middle_name, profile?.last_name]
      .filter((part): part is string => Boolean(part && part.trim()))
      .map((part) => part.trim())
      .join(' ');
    if (profileName) return profileName;
    const metaName =
      typeof user?.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name.trim()
        : '';
    if (metaName) return metaName;
    const emailPrefix = user?.email?.split('@')[0]?.trim();
    return emailPrefix || undefined;
  }, [
    profile?.first_name,
    profile?.last_name,
    profile?.middle_name,
    user?.email,
    user?.user_metadata,
  ]);

  if (!tenant || !depositBook) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="depositBookEmptyBgGrad" />
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Deposit Book</Text>
          </View>
        </View>
        <View style={styles.missingWrap}>
          <User size={40} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Tenant not found</Text>
          <Text style={styles.missingText}>
            This tenant may have been removed or is unavailable in the current workspace.
          </Text>
          <Pressable
            onPress={() => router.back()}
            accessibilityRole="button"
            style={({ pressed }) => [styles.missingBtn, pressed && styles.pressed]}>
            <Text style={styles.missingBtnText}>Go Back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const handleSaveRefund = (payload: {
    amount: number;
    refundDate: string;
    paymentMode: DepositPaymentMode;
    note: string;
  }) => {
    const result = recordDepositRefund({
      tenantId: tenant.id,
      amount: payload.amount,
      refundDate: payload.refundDate,
      paymentMode: payload.paymentMode,
      note: payload.note,
      recordedBy: ownerName,
    });
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    if (result.refundId) {
      router.push({
        pathname: '/tenants/refund-details/[refundId]',
        params: { refundId: result.refundId },
      });
    } else {
      setNotice({
        title: 'Refund Recorded',
        message: `${formatInrAmount(payload.amount)} refunded to ${tenant.name} via ${payload.paymentMode}. Remaining held balance: ${formatInrAmount(result.remainingHeld)}.`,
      });
    }
    return { ok: true, refundId: result.refundId };
  };

  const handleApplyAdjustment = (payload: {
    allocations: readonly DepositDueAllocationInput[];
    reason: string;
  }) => {
    const result = adjustDepositForDues({
      tenantId: tenant.id,
      allocations: payload.allocations,
      reason: payload.reason,
      recordedBy: ownerName,
    });
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    setNotice({
      title: 'Deposit Adjusted',
      message: `Security deposit adjusted on selected dues. Remaining held: ${formatInrAmount(result.remainingHeld)}.`,
    });
    return { ok: true };
  };

  const handlePressHistoryEntry = (entry: DepositHistoryEntry) => {
    if (entry.type === 'refund') {
      router.push({
        pathname: '/tenants/refund-details/[refundId]',
        params: { refundId: entry.id },
      });
      return;
    }
    if (entry.type === 'received') {
      router.push({
        pathname: '/tenants/collection-details/[collectionId]',
        params: { collectionId: entry.id },
      });
      return;
    }
    setSelectedAdjustment(entry);
  };

  const progressPct = Math.round(depositBook.progressRatio * 100);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="depositBookBgGrad" />
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back to Tenant Profile"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <TenantAvatar
            name={tenant.name}
            avatarUri={tenant.avatarUri}
            size={38}
          />
          <View style={styles.headerText}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Deposit Book
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {tenant.name} · Room {tenant.roomNumber}
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, Spacing.three) + 28 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.bodyInner}>
          {/* Summary Card */}
          <View style={styles.summaryCard}>
            <View style={styles.summaryTopRow}>
              <Text style={styles.summaryMainLabel}>Deposit held</Text>
              <Text style={styles.summaryMainValue}>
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

            <View style={styles.summaryRows}>
              <View style={styles.summaryRow}>
                <Text style={styles.rowLabel}>Received</Text>
                <Text style={styles.rowValue}>
                  <Text style={styles.rowValueGreen}>
                    {formatInrAmount(depositBook.received)}
                  </Text>
                  {depositBook.configuredTotal > 0 ? (
                    <Text style={styles.rowValueMuted}>
                      {` of ${formatInrAmount(depositBook.configuredTotal)}`}
                    </Text>
                  ) : null}
                </Text>
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.rowLabel}>Still due</Text>
                <Text
                  style={[
                    styles.rowValue,
                    depositBook.stillDue > 0 && { color: Colors.light.expenseText, fontWeight: '600' },
                  ]}>
                  {formatInrAmount(depositBook.stillDue)}
                </Text>
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.rowLabel}>Adjusted on dues</Text>
                <Text style={styles.rowValue}>
                  {formatInrAmount(depositBook.adjusted)}
                </Text>
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.rowLabel}>Refunded</Text>
                <Text style={styles.rowValue}>
                  {formatInrAmount(depositBook.refunded)}
                </Text>
              </View>

              <View style={styles.summaryDivider} />

              <View style={styles.summaryRow}>
                <Text style={styles.rowLabelBold}>Remaining held balance</Text>
                <Text style={styles.rowValueBold}>
                  {formatInrAmount(depositBook.remainingHeld)}
                </Text>
              </View>
            </View>

            <View style={styles.statusRow}>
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
          </View>

          {/* Action Buttons */}
          <View style={styles.actionRow}>
            <Pressable
              onPress={() => {
                if (depositBook.remainingHeldPaise <= 0) {
                  setNotice({
                    title: 'No Deposit Available',
                    message: `${tenant.name} does not have any remaining security deposit balance to adjust.`,
                  });
                  return;
                }
                setUseDepositOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Adjust on Dues"
              style={({ pressed }) => [styles.adjustBtn, pressed && styles.pressed]}>
              <ArrowLeftRight size={18} color={Colors.light.primary} strokeWidth={2.1} />
              <Text style={styles.adjustBtnText} numberOfLines={1}>
                Adjust on Dues
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                if (depositBook.remainingHeldPaise <= 0) {
                  setNotice({
                    title: 'No Deposit Available',
                    message: `${tenant.name} does not have any remaining security deposit balance to refund.`,
                  });
                  return;
                }
                setRefundSheetOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Refund"
              style={({ pressed }) => [styles.refundBtn, pressed && styles.pressed]}>
              <Reply size={18} color={Colors.light.surface} strokeWidth={2.1} />
              <Text style={styles.refundBtnText} numberOfLines={1}>
                Refund
              </Text>
            </Pressable>
          </View>

          {/* History Section */}
          <View style={styles.historySection}>
            <Text style={styles.sectionTitle}>History</Text>

            {depositBook.history.length > 0 ? (
              <View style={styles.historyList}>
                {depositBook.history.map((entry) => (
                  <DepositHistoryCard
                    key={entry.id}
                    entry={entry}
                    onPress={handlePressHistoryEntry}
                  />
                ))}
              </View>
            ) : (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconWrap}>
                  <IndianRupee size={22} color={Colors.light.primary} strokeWidth={1.9} />
                </View>
                <Text style={styles.emptyTitle}>No deposit transactions yet</Text>
                <Text style={styles.emptyText}>
                  Deposit receipts, adjustments against dues, and refunds recorded for {tenant.name} will appear here.
                </Text>
              </View>
            )}
          </View>
        </View>
      </ScrollView>

      <UseDepositSheet
        visible={useDepositOpen}
        tenantName={tenant.name}
        availableDeposit={depositBook.remainingHeld}
        pendingDues={depositBook.pendingDues}
        onClose={() => setUseDepositOpen(false)}
        onApplyAdjustment={handleApplyAdjustment}
      />

      <RefundToTenantSheet
        visible={refundSheetOpen}
        tenantName={tenant.name}
        availableDeposit={depositBook.remainingHeld}
        onClose={() => setRefundSheetOpen(false)}
        onSaveRefund={handleSaveRefund}
      />

      <DepositAdjustmentDetailsSheet
        visible={selectedAdjustment !== null}
        tenant={tenant}
        propertyName={propertyName}
        entry={selectedAdjustment}
        onClose={() => setSelectedAdjustment(null)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  headerOuter: {
    alignItems: 'center',
    backgroundColor: PAGE_BG,
  },
  header: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    minHeight: 62,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
    flexShrink: 0,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  headerTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
  },
  headerSubtitle: {
    fontSize: 13,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  scroll: {
    flex: 1,
    backgroundColor: PAGE_BG,
  },
  scrollContent: {
    alignItems: 'center',
  },
  bodyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
    paddingTop: 6,
    gap: 16,
  },
  summaryCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 18,
    gap: 14,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryMainLabel: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  summaryMainValue: {
    fontSize: 24,
    lineHeight: 29,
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
  summaryRows: {
    gap: 10,
    marginTop: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowLabel: {
    fontSize: 14,
    lineHeight: 19,
    color: Colors.light.textSecondary,
  },
  rowValue: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  rowValueGreen: {
    color: Colors.light.successText,
    fontWeight: '600',
  },
  rowValueMuted: {
    color: Colors.light.textSecondary,
    fontWeight: '400',
  },
  summaryDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
    marginVertical: 2,
  },
  rowLabelBold: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  rowValueBold: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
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
    fontSize: 12.5,
    lineHeight: 16,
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
  actionRow: {
    flexDirection: 'row',
    gap: 12,
  },
  adjustBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  adjustBtnText: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  refundBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  refundBtnText: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  historySection: {
    gap: 12,
    marginTop: 4,
  },
  sectionTitle: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  historyList: {
    gap: 12,
  },
  historyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 16,
    gap: 12,
  },
  historyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  historyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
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
  historyMiddle: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  historyTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  historyDate: {
    fontSize: 13,
    lineHeight: 17,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  historyRight: {
    alignItems: 'flex-end',
    gap: 4,
    flexShrink: 0,
  },
  historyAmount: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  textGreen: {
    color: Colors.light.success,
  },
  textGreenDark: {
    color: Colors.light.successText,
  },
  textAmber: {
    color: '#D97706',
  },
  heldLabel: {
    fontSize: 12.5,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  refundedBadge: {
    backgroundColor: Colors.light.successMuted,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  refundedBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.successText,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaChip: {
    backgroundColor: '#F3F6FA',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  metaChipText: {
    fontSize: 12.5,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  historyDescription: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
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
  emptyText: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 290,
  },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: 10,
  },
  missingTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  missingText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 300,
  },
  missingBtn: {
    marginTop: 8,
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missingBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.76,
  },
});
