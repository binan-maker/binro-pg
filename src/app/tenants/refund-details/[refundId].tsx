import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, CheckCircle2, ReceiptText } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { formatInrAmount } from '@/lib/room-form';
import { formatShortDate } from '@/utils/finance';
import {
  buildRefundReceiptText,
  formatReceiptNumber,
  getRecordAmountPaise,
  paiseToRupees,
} from '@/utils/tenant-details';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));
const PAGE_BG = 'transparent';
const TEAL_PRIMARY = '#0D9488';
const TEAL_SOFT_BG = '#E6F7F5';
const GREEN_SOFT_BG = '#E8F8EE';
const GREEN_TEXT = '#15803D';

export default function RefundDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ refundId?: string }>();
  const refundId = typeof params.refundId === 'string' ? params.refundId : '';

  const { isDemoMode, properties, tenants, movedOutTenants, financialRecords } =
    usePropertySelection();
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isSharing, setIsSharing] = useState(false);

  const refundRecord = useMemo(() => {
    if (!refundId) return null;
    return (
      financialRecords.find(
        (record) => record.id === refundId && record.type === 'deposit_refund'
      ) ?? null
    );
  }, [financialRecords, refundId]);

  const tenant = useMemo(() => {
    if (!refundRecord?.tenantId) return null;
    if (!isDemoMode && MOCK_TENANT_IDS.has(refundRecord.tenantId)) return null;
    return (
      tenants.find((item) => item.id === refundRecord.tenantId) ??
      movedOutTenants.find((item) => item.id === refundRecord.tenantId) ??
      null
    );
  }, [isDemoMode, movedOutTenants, refundRecord, tenants]);

  const propertyName = useMemo(() => {
    if (!refundRecord) return 'Property';
    const matched =
      properties.find((prop) => prop.id === refundRecord.propertyId) ??
      (tenant ? properties.find((prop) => prop.id === tenant.propertyId) : undefined);
    return matched?.name ?? 'Property';
  }, [properties, refundRecord, tenant]);

  if (!refundRecord || !tenant) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="refundDetailEmptyBgGrad" />
        <View style={styles.headerOuter}>
          <View style={styles.header}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.headerTitle}>Refund Details</Text>
          </View>
        </View>
        <View style={styles.missingWrap}>
          <ReceiptText size={40} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Refund record not found</Text>
          <Text style={styles.missingText}>
            This refund entry may have been removed or is unavailable in the current workspace.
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

  const amount = paiseToRupees(getRecordAmountPaise(refundRecord));
  const refundDate = refundRecord.recordedAt || refundRecord.dueTo || refundRecord.dueFrom || '';
  const refundDateLabel = refundDate ? formatShortDate(refundDate) : 'Date not recorded';
  const receiptNumber = formatReceiptNumber(refundRecord);
  const customNote =
    refundRecord.description &&
    refundRecord.description.trim() &&
    refundRecord.description.trim() !== 'Deposit refunded to tenant'
      ? refundRecord.description.trim()
      : '';

  const handleOpenDepositLedger = () => {
    router.push({
      pathname: '/tenants/deposit-book/[tenantId]',
      params: { tenantId: tenant.id },
    });
  };

  const handleShareReceipt = async () => {
    if (isSharing) return;
    setIsSharing(true);
    try {
      const message = buildRefundReceiptText({
        receiptNumber,
        amount,
        refundDate,
        tenantName: tenant.name,
        roomNumber: tenant.roomNumber,
        propertyName,
        paymentMode: refundRecord.paymentMode,
        recordedBy: refundRecord.recordedBy,
        note: customNote || undefined,
      });
      await Share.share({
        title: `Refund Receipt ${receiptNumber}`,
        message,
      });
    } catch (error) {
      setNotice({
        title: 'Unable to Share Receipt',
        message:
          error instanceof Error && error.message
            ? error.message
            : 'Could not open the share sheet on this device.',
      });
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="refundDetailBgGrad" />
      <View style={styles.headerOuter}>
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Refund Details
          </Text>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 24 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.bodyInner}>
          {/* Summary Card */}
          <View style={styles.summaryCard}>
            <View style={styles.categoryPill}>
              <Text style={styles.categoryPillText}>Security deposit refund</Text>
            </View>

            <Text style={styles.amountCaption}>Amount Refunded</Text>
            <Text style={styles.amountValue}>{formatInrAmount(amount)}</Text>

            <View style={styles.statusPill}>
              <CheckCircle2 size={15} color={GREEN_TEXT} strokeWidth={2.3} />
              <Text style={styles.statusPillText}>
                Refunded on {refundDateLabel}
              </Text>
            </View>
          </View>

          {/* Details Card */}
          <View style={styles.detailsCard}>
            <Text style={styles.detailsHeader}>DETAILS</Text>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Tenant</Text>
              <View style={styles.tenantValueWrap}>
                <TenantAvatar
                  name={tenant.name}
                  avatarUri={tenant.avatarUri}
                  size={24}
                />
                <Text style={styles.detailValue} numberOfLines={1}>
                  {tenant.name}
                </Text>
              </View>
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Room</Text>
              <Text style={styles.detailValue}>{tenant.roomNumber || '—'}</Text>
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Property</Text>
              <Text style={styles.detailValue} numberOfLines={2}>
                {propertyName}
              </Text>
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Refund mode</Text>
              <Text style={styles.detailValue}>{refundRecord.paymentMode || '—'}</Text>
            </View>

            {refundRecord.recordedBy ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Refunded by</Text>
                  <Text style={styles.detailValue} numberOfLines={1}>
                    {refundRecord.recordedBy}
                  </Text>
                </View>
              </>
            ) : null}

            {customNote ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Note</Text>
                  <Text style={styles.detailValue}>{customNote}</Text>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </ScrollView>

      {/* Fixed Bottom Action Bar */}
      <View
        style={[
          styles.footerOuter,
          { paddingBottom: Math.max(insets.bottom, 12) + 6 },
        ]}>
        <View style={styles.footerInner}>
          <Pressable
            onPress={handleOpenDepositLedger}
            accessibilityRole="button"
            accessibilityLabel="Open Deposit Ledger"
            style={({ pressed }) => [styles.ledgerBtn, pressed && styles.pressed]}>
            <Text style={styles.ledgerBtnText} numberOfLines={1}>
              Deposit Ledger
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              void handleShareReceipt();
            }}
            disabled={isSharing}
            accessibilityRole="button"
            accessibilityLabel="Share Receipt"
            style={({ pressed }) => [
              styles.shareBtn,
              isSharing && styles.shareBtnDisabled,
              pressed && !isSharing && styles.pressed,
            ]}>
            <Text style={styles.shareBtnText} numberOfLines={1}>
              {isSharing ? 'Opening...' : 'Share Receipt'}
            </Text>
          </Pressable>
        </View>
      </View>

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
    minHeight: 58,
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
  headerTitle: {
    flex: 1,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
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
    paddingTop: 10,
    gap: 16,
  },
  summaryCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingVertical: 26,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 10,
  },
  categoryPill: {
    backgroundColor: TEAL_SOFT_BG,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 4,
  },
  categoryPillText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: TEAL_PRIMARY,
  },
  amountCaption: {
    fontSize: 14,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    fontWeight: '500',
  },
  amountValue: {
    fontSize: 38,
    lineHeight: 44,
    fontWeight: '700',
    color: TEAL_PRIMARY,
    fontVariant: ['tabular-nums'],
    marginBottom: 4,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: GREEN_SOFT_BG,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: GREEN_TEXT,
  },
  detailsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 6,
  },
  detailsHeader: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.light.primary,
    marginBottom: 10,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 15,
  },
  detailLabel: {
    fontSize: 14.5,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    flexShrink: 0,
  },
  tenantValueWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    minWidth: 0,
  },
  detailValue: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'right',
    flexShrink: 1,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E2E8F0',
  },
  footerOuter: {
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: Spacing.three,
  },
  ledgerBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1.25,
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  ledgerBtnText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  shareBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  shareBtnDisabled: {
    opacity: 0.7,
  },
  shareBtnText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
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
