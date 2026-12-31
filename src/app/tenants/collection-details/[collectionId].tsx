import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Pencil,
  ReceiptText,
  Reply,
  Trash2,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Platform,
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
import { EditCollectionSheet } from '@/components/tenants/details/edit-collection-sheet';
import { RefundToTenantSheet } from '@/components/tenants/details/refund-to-tenant-sheet';
import { TenantConfirmModal } from '@/components/tenants/details/tenant-details-modals';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { formatInrAmount } from '@/lib/room-form';
import type { DepositPaymentMode } from '@/types/home';
import type { UpdateCollectionInput } from '@/types/tenants';
import { formatShortDate } from '@/utils/finance';
import {
  buildCollectionReceiptText,
  computeTenantDepositBook,
  formatDatePeriodRange,
  formatReceiptNumber,
  getRecordAmountPaise,
  paiseToRupees,
} from '@/utils/tenant-details';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));
const PAGE_BG = 'transparent';
const GREEN_SOFT_BG = '#E8F8EE';
const GREEN_TEXT = '#15803D';

type ExpoFsModule = typeof import('expo-file-system');

function formatTimestampLabel(iso?: string): string | null {
  if (!iso || !iso.trim()) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const datePart = formatShortDate(
    `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(
      parsed.getDate()
    ).padStart(2, '0')}`
  );
  const hours = parsed.getHours();
  const minutes = String(parsed.getMinutes()).padStart(2, '0');
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${datePart}, ${hour12}:${minutes} ${suffix}`;
}

function saveReceiptToDevice(
  receiptNumber: string,
  content: string
): { ok: true; location: string } | { ok: false; message: string } {
  const safeName = `${receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '') || 'receipt'}.txt`;

  if (Platform.OS === 'web') {
    try {
      if (typeof document === 'undefined' || typeof Blob === 'undefined') {
        return { ok: false, message: 'Receipt download is unavailable in this browser context.' };
      }
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = safeName;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      return { ok: true, location: safeName };
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error && error.message
            ? error.message
            : 'Could not download the receipt file.',
      };
    }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('expo-file-system') as ExpoFsModule;
    const receiptsDir = new fs.Directory(fs.Paths.document, 'receipts');
    if (!receiptsDir.exists) {
      receiptsDir.create({ intermediates: true, idempotent: true });
    }
    const file = new fs.File(receiptsDir, safeName);
    file.write(content);
    return { ok: true, location: `receipts/${safeName}` };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error && error.message
          ? error.message
          : 'Could not save the receipt to device storage.',
    };
  }
}

export default function CollectionDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ collectionId?: string }>();
  const collectionId = typeof params.collectionId === 'string' ? params.collectionId : '';

  const { profile, user } = useAuth();
  const {
    isDemoMode,
    properties,
    tenants,
    movedOutTenants,
    financialRecords,
    updateCollection,
    deleteCollection,
    recordDepositRefund,
  } = usePropertySelection();

  const [editOpen, setEditOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [refundSheetOpen, setRefundSheetOpen] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  const collection = useMemo(() => {
    if (!collectionId) return null;
    return (
      financialRecords.find(
        (record) => record.id === collectionId && record.type === 'collection'
      ) ?? null
    );
  }, [collectionId, financialRecords]);

  const tenant = useMemo(() => {
    if (!collection?.tenantId) return null;
    if (!isDemoMode && MOCK_TENANT_IDS.has(collection.tenantId)) return null;
    return (
      tenants.find((item) => item.id === collection.tenantId) ??
      movedOutTenants.find((item) => item.id === collection.tenantId) ??
      null
    );
  }, [collection, isDemoMode, movedOutTenants, tenants]);

  const propertyName = useMemo(() => {
    if (!collection) return 'Property';
    const matched =
      properties.find((prop) => prop.id === collection.propertyId) ??
      (tenant ? properties.find((prop) => prop.id === tenant.propertyId) : undefined);
    return matched?.name ?? 'Property';
  }, [collection, properties, tenant]);

  const depositBook = useMemo(() => {
    if (!tenant || collection?.category !== 'Security Deposit') return null;
    return computeTenantDepositBook(tenant, financialRecords);
  }, [collection?.category, financialRecords, tenant]);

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

  if (!collection || !tenant) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="collectionDetailEmptyBgGrad" />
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
            <Text style={styles.headerTitle}>Collection Details</Text>
          </View>
        </View>
        <View style={styles.missingWrap}>
          <ReceiptText size={40} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Collection receipt not found</Text>
          <Text style={styles.missingText}>
            This payment receipt may have been deleted or is unavailable in the current workspace.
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

  const amount = paiseToRupees(getRecordAmountPaise(collection));
  const receiptNumber = formatReceiptNumber(collection);
  const paidOnDate = collection.recordedAt || collection.dueTo || collection.dueFrom || '';
  const paidOnLabel = paidOnDate ? formatShortDate(paidOnDate) : 'Date not recorded';
  const createdOnLabel = formatTimestampLabel(collection.createdAt);
  const billingPeriodLabel =
    collection.dueFrom || collection.dueTo
      ? formatDatePeriodRange(collection.dueFrom, collection.dueTo)
      : null;
  const isSecurityDeposit = collection.category === 'Security Deposit';
  const canRefundDeposit = Boolean(
    isSecurityDeposit && depositBook && depositBook.remainingHeldPaise > 0
  );

  const handleDownloadReceipt = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const receiptText = buildCollectionReceiptText({
        receiptNumber,
        amount,
        category: collection.category,
        paidOn: paidOnDate,
        tenantName: tenant.name,
        roomNumber: tenant.roomNumber,
        propertyName,
        paymentMode: collection.paymentMode,
        referenceNumber: collection.referenceNumber,
        collectedBy: collection.recordedBy,
        billingPeriod: billingPeriodLabel ?? undefined,
        remainingDueAfter: collection.remainingDueAfter,
        note: collection.description,
      });

      const saved = saveReceiptToDevice(receiptNumber, receiptText);
      if (saved.ok) {
        setNotice({
          title: 'Receipt Saved',
          message: `Receipt ${receiptNumber} was saved to ${saved.location}.`,
        });
        return;
      }

      // Honest fallback to system share sheet if saving fails
      try {
        await Share.share({
          title: `Payment Receipt ${receiptNumber}`,
          message: receiptText,
        });
      } catch {
        setNotice({
          title: 'Download Failed',
          message: saved.message,
        });
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSaveEdit = (id: string, patch: UpdateCollectionInput) => {
    const result = updateCollection(id, patch);
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    setNotice({
      title: 'Collection Updated',
      message: `Receipt ${receiptNumber} has been updated.`,
    });
    return { ok: true };
  };

  const handleConfirmDelete = () => {
    setDeleteConfirmOpen(false);
    const result = deleteCollection(collection.id);
    if (!result.ok) {
      setNotice({
        title: 'Cannot Delete Collection',
        message: result.message,
      });
      return;
    }
    router.back();
  };

  const handleRefundPress = () => {
    if (!isSecurityDeposit) {
      setNotice({
        title: 'Not Eligible for Deposit Refund',
        message:
          'Only Security Deposit collections can be refunded through the deposit ledger. Rent and utility payments cannot be refunded from the deposit balance.',
      });
      return;
    }
    if (!depositBook || depositBook.remainingHeldPaise <= 0) {
      setNotice({
        title: 'No Held Deposit Remaining',
        message: `${tenant.name} currently has ₹0 remaining held security deposit available to refund.`,
      });
      return;
    }
    setRefundSheetOpen(true);
  };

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
        message: `${formatInrAmount(payload.amount)} refunded to ${tenant.name}.`,
      });
    }
    return { ok: true, refundId: result.refundId };
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="collectionDetailBgGrad" />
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
            Collection Details
          </Text>
          <Pressable
            onPress={() => {
              void handleDownloadReceipt();
            }}
            disabled={isDownloading}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Download Receipt"
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
            <Download size={20} color={Colors.light.primary} strokeWidth={2.1} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 28 }]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.bodyInner}>
          {/* Receipt Summary Card */}
          <View style={styles.card}>
            <View style={styles.receiptTopRow}>
              <View style={styles.receiptNoWrap}>
                <Text style={styles.receiptNoLabel}>RECEIPT NO.</Text>
                <Text style={styles.receiptNoValue}>{receiptNumber}</Text>
              </View>
              <View style={styles.paidBadge}>
                <CheckCircle2 size={14} color={GREEN_TEXT} strokeWidth={2.3} />
                <Text style={styles.paidBadgeText}>PAID</Text>
              </View>
            </View>

            <View style={styles.totalBlock}>
              <Text style={styles.totalLabel}>Total Received</Text>
              <Text style={styles.totalValue}>{formatInrAmount(amount)}</Text>
            </View>

            <View style={styles.sectionDivider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Property</Text>
              <Text style={styles.detailValue} numberOfLines={2}>
                {propertyName}
              </Text>
            </View>

            <View style={styles.rowDivider} />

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
              <Text style={styles.detailLabel}>Payment mode</Text>
              <Text style={styles.detailValue}>{collection.paymentMode || '—'}</Text>
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Paid on</Text>
              <Text style={styles.detailValue}>{paidOnLabel}</Text>
            </View>

            {collection.referenceNumber ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Transaction ID</Text>
                  <Text style={styles.detailValue}>{collection.referenceNumber}</Text>
                </View>
              </>
            ) : null}

            {createdOnLabel ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Created on</Text>
                  <Text style={styles.detailValue}>{createdOnLabel}</Text>
                </View>
              </>
            ) : null}

            {collection.recordedBy ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Collected by</Text>
                  <Text style={styles.detailValue} numberOfLines={1}>
                    {collection.recordedBy}
                  </Text>
                </View>
              </>
            ) : null}
          </View>

          {/* Payment Breakdown Card */}
          <View style={styles.card}>
            <Text style={styles.cardSectionTitle}>PAYMENT BREAKDOWN</Text>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Category</Text>
              <Text style={styles.detailValue}>{collection.category || 'Payment'}</Text>
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Amount allocated</Text>
              <Text style={styles.detailValue}>{formatInrAmount(amount)}</Text>
            </View>

            {billingPeriodLabel ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Billing period</Text>
                  <Text style={styles.detailValue}>{billingPeriodLabel}</Text>
                </View>
              </>
            ) : null}

            {collection.relatedDueCategory ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Applied toward</Text>
                  <Text style={styles.detailValue}>{collection.relatedDueCategory}</Text>
                </View>
              </>
            ) : null}

            {typeof collection.remainingDueAfter === 'number' ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Remaining due after</Text>
                  <Text style={styles.detailValue}>
                    {formatInrAmount(collection.remainingDueAfter)}
                  </Text>
                </View>
              </>
            ) : null}

            {collection.description ? (
              <>
                <View style={styles.rowDivider} />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Note</Text>
                  <Text style={styles.detailValue}>{collection.description}</Text>
                </View>
              </>
            ) : null}
          </View>

          {/* Collection Management Card */}
          <View style={styles.card}>
            <Text style={styles.cardSectionTitle}>COLLECTION MANAGEMENT</Text>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Total Collected</Text>
              <Text style={styles.detailValueBold}>{formatInrAmount(amount)}</Text>
            </View>

            <View style={styles.rowDivider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Payment collected by</Text>
              <Text style={styles.detailValue} numberOfLines={1}>
                {collection.recordedBy || ownerName || 'Owner'}
              </Text>
            </View>

            <View style={styles.mgmtActions}>
              <Pressable
                onPress={() => setEditOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Edit Collection"
                style={({ pressed }) => [styles.mgmtBtn, pressed && styles.pressed]}>
                <Pencil size={16} color={Colors.light.primary} strokeWidth={2} />
                <Text style={styles.mgmtBtnText}>Edit Collection</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  void handleDownloadReceipt();
                }}
                disabled={isDownloading}
                accessibilityRole="button"
                accessibilityLabel="Download Receipt"
                style={({ pressed }) => [styles.mgmtBtn, pressed && styles.pressed]}>
                <Download size={16} color={Colors.light.primary} strokeWidth={2} />
                <Text style={styles.mgmtBtnText}>
                  {isDownloading ? 'Saving...' : 'Download Receipt'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setDeleteConfirmOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Delete Collection"
                style={({ pressed }) => [
                  styles.mgmtBtn,
                  styles.mgmtBtnDanger,
                  pressed && styles.pressed,
                ]}>
                <Trash2 size={16} color={Colors.light.expenseText} strokeWidth={2} />
                <Text style={styles.mgmtBtnDangerText}>Delete Collection</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Bottom Refund Bar */}
      <View
        style={[
          styles.footerOuter,
          { paddingBottom: Math.max(insets.bottom, 12) + 6 },
        ]}>
        <View style={styles.footerInner}>
          <Pressable
            onPress={handleRefundPress}
            accessibilityRole="button"
            accessibilityLabel="Refund"
            accessibilityState={{ disabled: !canRefundDeposit }}
            style={({ pressed }) => [
              styles.refundBtn,
              !canRefundDeposit && styles.refundBtnMuted,
              pressed && styles.pressed,
            ]}>
            <Reply
              size={18}
              color={canRefundDeposit ? Colors.light.surface : Colors.light.textSecondary}
              strokeWidth={2.1}
            />
            <Text
              style={[
                styles.refundBtnText,
                !canRefundDeposit && styles.refundBtnTextMuted,
              ]}>
              {canRefundDeposit
                ? `Refund Deposit (${formatInrAmount(depositBook!.remainingHeld)} held)`
                : isSecurityDeposit
                  ? 'Refund (₹0 held)'
                  : 'Refund'}
            </Text>
          </Pressable>
        </View>
      </View>

      <EditCollectionSheet
        visible={editOpen}
        collection={collection}
        onClose={() => setEditOpen(false)}
        onSave={handleSaveEdit}
      />

      <RefundToTenantSheet
        visible={refundSheetOpen}
        tenantName={tenant.name}
        availableDeposit={depositBook?.remainingHeld ?? 0}
        onClose={() => setRefundSheetOpen(false)}
        onSaveRefund={handleSaveRefund}
      />

      <TenantConfirmModal
        visible={deleteConfirmOpen}
        title="Delete Collection?"
        message={
          isSecurityDeposit
            ? `Delete this ${formatInrAmount(amount)} security deposit receipt? This will be blocked if the deposit has already been adjusted or refunded.`
            : `Delete this ${formatInrAmount(amount)} payment receipt? Any linked due balance will be restored.`
        }
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={handleConfirmDelete}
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
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
    paddingTop: 8,
    gap: 16,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  receiptTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  receiptNoWrap: {
    gap: 2,
  },
  receiptNoLabel: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.light.textMuted,
  },
  receiptNoValue: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: GREEN_SOFT_BG,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  paidBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: GREEN_TEXT,
    letterSpacing: 0.4,
  },
  totalBlock: {
    marginTop: 18,
    marginBottom: 16,
    gap: 4,
  },
  totalLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    color: Colors.light.textSecondary,
    fontWeight: '500',
  },
  totalValue: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '700',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  sectionDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginBottom: 4,
  },
  cardSectionTitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.light.primary,
    marginBottom: 6,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 13,
  },
  detailLabel: {
    fontSize: 14,
    lineHeight: 19,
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
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'right',
    flexShrink: 1,
  },
  detailValueBold: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#E2E8F0',
  },
  mgmtActions: {
    marginTop: 12,
    gap: 10,
  },
  mgmtBtn: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: '#F7FAFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  mgmtBtnText: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  mgmtBtnDanger: {
    borderColor: Colors.light.expenseBorder,
    backgroundColor: Colors.light.expenseMuted,
  },
  mgmtBtnDangerText: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.expenseText,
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
    paddingHorizontal: Spacing.three,
  },
  refundBtn: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  refundBtnMuted: {
    backgroundColor: '#E2E8F0',
  },
  refundBtnText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  refundBtnTextMuted: {
    color: Colors.light.textSecondary,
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
