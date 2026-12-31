import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Droplets,
  Home,
  Receipt,
  User,
  Wrench,
  Zap,
} from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  KeyboardAwareTextInput,
} from '@/components/ui/keyboard-aware-form';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { formatInrAmount } from '@/lib/room-form';
import { getTodayDateString } from '@/utils/finance';
import {
  computeTenantDepositBook,
  formatDatePeriodRange,
  getRecordAmountPaise,
  paiseToRupees,
} from '@/utils/tenant-details';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));
const PAGE_BG = 'transparent';

function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
}

function formatEditableAmount(paise: number): string {
  const rupees = paiseToRupees(paise);
  if (rupees <= 0) return '';
  return Number.isInteger(rupees) ? String(rupees) : String(rupees);
}

function getDueCategoryIcon(category?: string) {
  const key = (category ?? '').toLowerCase();
  if (key.includes('rent')) {
    return <Home size={19} color={Colors.light.primary} strokeWidth={1.9} />;
  }
  if (key.includes('electric')) {
    return <Zap size={19} color={Colors.light.primary} strokeWidth={1.9} />;
  }
  if (key.includes('water')) {
    return <Droplets size={19} color={Colors.light.primary} strokeWidth={1.9} />;
  }
  if (key.includes('maint')) {
    return <Wrench size={19} color={Colors.light.primary} strokeWidth={1.9} />;
  }
  return <Receipt size={19} color={Colors.light.primary} strokeWidth={1.9} />;
}

export default function UseDepositForDuesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tenantId?: string }>();
  const tenantId = typeof params.tenantId === 'string' ? params.tenantId : '';

  const { profile, user } = useAuth();
  const {
    isDemoMode,
    tenants,
    financialRecords,
    adjustDepositForDues,
  } = usePropertySelection();

  const [selectedMap, setSelectedMap] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [shouldReturnOnClose, setShouldReturnOnClose] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  const tenant = useMemo(() => {
    if (!tenantId) return null;
    if (!isDemoMode && MOCK_TENANT_IDS.has(tenantId)) return null;
    return tenants.find((item) => item.id === tenantId) ?? null;
  }, [isDemoMode, tenantId, tenants]);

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

  const availablePaise = depositBook?.remainingHeldPaise ?? 0;
  const pendingDues = useMemo(() => depositBook?.pendingDues ?? [], [depositBook]);

  const selectionSummary = useMemo(() => {
    let totalSelectedPaise = 0;
    let selectedCount = 0;
    let hasInvalidAmount = false;
    const perDueError: Record<string, string> = {};

    for (const due of pendingDues) {
      if (!(due.id in selectedMap)) continue;
      selectedCount += 1;
      const raw = selectedMap[due.id].trim();
      const dueBalancePaise = getRecordAmountPaise(due);
      const parsed = Number(raw);
      const amountPaise = Math.round(parsed * 100);

      if (!raw || !Number.isFinite(parsed) || amountPaise <= 0) {
        hasInvalidAmount = true;
        perDueError[due.id] = 'Enter an amount greater than ₹0.';
        continue;
      }
      if (amountPaise > dueBalancePaise) {
        hasInvalidAmount = true;
        perDueError[due.id] = `Cannot exceed due balance (${formatInrAmount(paiseToRupees(dueBalancePaise))}).`;
      }
      totalSelectedPaise += amountPaise;
    }

    const exceedsAvailable = totalSelectedPaise > availablePaise;
    const remainingAfterPaise = Math.max(0, availablePaise - totalSelectedPaise);

    return {
      totalSelectedPaise,
      selectedCount,
      hasInvalidAmount,
      exceedsAvailable,
      remainingAfterPaise,
      perDueError,
      canSubmit:
        availablePaise > 0 &&
        selectedCount > 0 &&
        !hasInvalidAmount &&
        !exceedsAvailable &&
        totalSelectedPaise > 0,
    };
  }, [availablePaise, pendingDues, selectedMap]);

  if (!tenant || !depositBook) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="useDepositEmptyBgGrad" />
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <Text style={styles.headerTitle}>Use Deposit for Dues</Text>
        </View>
        <View style={styles.missingWrap}>
          <User size={40} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Tenant not found</Text>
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

  const getOtherSelectedPaise = (excludeDueId: string): number => {
    let sum = 0;
    for (const due of pendingDues) {
      if (due.id === excludeDueId || !(due.id in selectedMap)) continue;
      const parsed = Number(selectedMap[due.id].trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        sum += Math.round(parsed * 100);
      }
    }
    return sum;
  };

  const toggleDue = (dueId: string, dueBalancePaise: number) => {
    setSubmitError(null);
    setSelectedMap((prev) => {
      if (dueId in prev) {
        const next = { ...prev };
        delete next[dueId];
        return next;
      }
      const usedByOthers = getOtherSelectedPaise(dueId);
      const remainingForThis = Math.max(0, availablePaise - usedByOthers);
      const defaultPaise = Math.min(dueBalancePaise, remainingForThis);
      return {
        ...prev,
        [dueId]: defaultPaise > 0 ? formatEditableAmount(defaultPaise) : '',
      };
    });
  };

  const handleFillFullForDue = (dueId: string, dueBalancePaise: number) => {
    setSubmitError(null);
    const usedByOthers = getOtherSelectedPaise(dueId);
    const remainingForThis = Math.max(0, availablePaise - usedByOthers);
    const maxPaise = Math.min(dueBalancePaise, remainingForThis);
    setSelectedMap((prev) => ({
      ...prev,
      [dueId]: maxPaise > 0 ? formatEditableAmount(maxPaise) : '0',
    }));
  };

  const handleChangeDueAmount = (dueId: string, raw: string) => {
    setSubmitError(null);
    const sanitized = sanitizeDecimalInput(raw);
    setSelectedMap((prev) => ({
      ...prev,
      [dueId]: sanitized,
    }));
  };

  const handleSubmit = () => {
    if (!selectionSummary.canSubmit || savingRef.current || isSaving) return;

    savingRef.current = true;
    setIsSaving(true);
    setSubmitError(null);

    const allocations = pendingDues
      .filter((due) => due.id in selectedMap)
      .map((due) => ({
        dueId: due.id,
        amount: Math.round(Number(selectedMap[due.id].trim()) * 100) / 100,
      }));

    const result = adjustDepositForDues({
      tenantId: tenant.id,
      allocations,
      reason: reason.trim(),
      date: getTodayDateString(),
      recordedBy: ownerName,
    });

    savingRef.current = false;
    setIsSaving(false);

    if (!result.ok) {
      setSubmitError(result.message ?? 'Could not apply deposit adjustment.');
      return;
    }

    setShouldReturnOnClose(true);
    setNotice({
      title: 'Deposit Adjusted',
      message: `${formatInrAmount(paiseToRupees(selectionSummary.totalSelectedPaise))} adjusted across ${allocations.length} ${allocations.length === 1 ? 'due' : 'dues'}. Remaining deposit held: ${formatInrAmount(result.remainingHeld ?? 0)}.`,
    });
  };

  const handleCloseNotice = () => {
    setNotice(null);
    if (shouldReturnOnClose) {
      setShouldReturnOnClose(false);
      router.back();
    }
  };

  const buttonDisabled = !selectionSummary.canSubmit || isSaving;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="useDepositBgGrad" />
      <KeyboardAwareForm bottomSafeAreaInset={0}>
        <View style={styles.headerOuter}>
          <View style={styles.header}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Back to Deposit Book"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <View style={styles.headerText}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                Use Deposit for Dues
              </Text>
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {tenant.name} · Balance {formatInrAmount(depositBook.remainingHeld)}
              </Text>
            </View>
          </View>
        </View>

        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: 24 }]}>
          <View style={styles.bodyInner}>
            <Text style={styles.sectionTitle}>Pending Dues</Text>

            {availablePaise <= 0 ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningBannerText}>
                  No available security deposit balance remains to adjust against dues.
                </Text>
              </View>
            ) : null}

            {pendingDues.length > 0 ? (
              <View style={styles.duesList}>
                {pendingDues.map((due) => {
                  const isSelected = due.id in selectedMap;
                  const dueBalancePaise = getRecordAmountPaise(due);
                  const dueBalanceRupees = paiseToRupees(dueBalancePaise);
                  const periodLabel = formatDatePeriodRange(due.dueFrom, due.dueTo);
                  const statusLabel = due.paymentStatus === 'partial' ? 'Partial' : 'Due';
                  const rowError = selectionSummary.perDueError[due.id];

                  return (
                    <View
                      key={due.id}
                      style={[
                        styles.dueCard,
                        isSelected && styles.dueCardSelected,
                      ]}>
                      <Pressable
                        onPress={() => toggleDue(due.id, dueBalancePaise)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: isSelected }}
                        accessibilityLabel={`${due.category ?? 'Due'}, ${formatInrAmount(dueBalanceRupees)}, ${periodLabel}`}
                        style={styles.dueTopRow}>
                        <View
                          style={[
                            styles.checkbox,
                            isSelected && styles.checkboxSelected,
                          ]}>
                          {isSelected ? (
                            <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                          ) : null}
                        </View>

                        <View style={styles.categoryIconBox}>
                          {getDueCategoryIcon(due.category)}
                        </View>

                        <View style={styles.dueInfo}>
                          <Text style={styles.dueTitle} numberOfLines={1}>
                            {due.category || 'Due'}
                          </Text>
                          <Text style={styles.duePeriod} numberOfLines={1}>
                            {periodLabel}
                          </Text>
                        </View>

                        <View style={styles.dueAmountCol}>
                          <Text style={styles.dueAmountText}>
                            {formatInrAmount(dueBalanceRupees)}
                          </Text>
                          <Text style={styles.dueStatusText}>{statusLabel}</Text>
                        </View>
                      </Pressable>

                      {isSelected ? (
                        <View style={styles.amountSection}>
                          <Text style={styles.amountLabel}>Amount</Text>
                          <View
                            style={[
                              styles.amountInputBox,
                              Boolean(rowError) && styles.amountInputBoxError,
                            ]}>
                            <Text style={styles.currencyPrefix}>₹</Text>
                            <KeyboardAwareTextInput
                              value={selectedMap[due.id]}
                              onChangeText={(raw) => handleChangeDueAmount(due.id, raw)}
                              placeholder="0"
                              placeholderTextColor={Colors.light.textMuted}
                              keyboardType="decimal-pad"
                              accessibilityLabel={`Adjustment amount for ${due.category ?? 'Due'}`}
                              style={styles.amountInput}
                            />
                            <Pressable
                              onPress={() => handleFillFullForDue(due.id, dueBalancePaise)}
                              accessibilityRole="button"
                              accessibilityLabel="Fill maximum allowed amount"
                              style={({ pressed }) => [styles.fullBtn, pressed && styles.pressed]}>
                              <Text style={styles.fullBtnText}>Full</Text>
                            </Pressable>
                          </View>
                          {rowError ? (
                            <Text style={styles.inlineError}>{rowError}</Text>
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconWrap}>
                  <CheckCircle2 size={24} color={Colors.light.successText} strokeWidth={2} />
                </View>
                <Text style={styles.emptyTitle}>No pending dues</Text>
                <Text style={styles.emptyText}>
                  All dues for {tenant.name} are cleared. There is nothing to adjust right now.
                </Text>
              </View>
            )}

            <View style={styles.reasonSection}>
              <Text style={styles.sectionTitle}>Reason (optional)</Text>
              <KeyboardAwareTextInput
                value={reason}
                onChangeText={setReason}
                placeholder="Shown to the tenant on the deposit statement"
                placeholderTextColor={Colors.light.textMuted}
                multiline
                textAlignVertical="top"
                maxLength={240}
                accessibilityLabel="Reason for deposit adjustment"
                style={styles.reasonInput}
              />
            </View>

            {selectionSummary.exceedsAvailable ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>
                  Total selected amount exceeds the available deposit balance of{' '}
                  {formatInrAmount(depositBook.remainingHeld)}.
                </Text>
              </View>
            ) : null}

            {submitError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{submitError}</Text>
              </View>
            ) : null}
          </View>
        </KeyboardAwareScrollView>

        {/* Fixed Bottom Summary & Action Bar */}
        <View
          style={[
            styles.bottomBarOuter,
            { paddingBottom: Math.max(insets.bottom, Spacing.two) + 10 },
          ]}>
          <View style={styles.bottomBarInner}>
            <View style={styles.bottomSummaryRow}>
              <Text style={styles.bottomSummaryText}>
                Using{' '}
                <Text
                  style={[
                    styles.bottomSummaryBold,
                    selectionSummary.exceedsAvailable && styles.textDanger,
                  ]}>
                  {formatInrAmount(paiseToRupees(selectionSummary.totalSelectedPaise))}
                </Text>{' '}
                of {formatInrAmount(depositBook.remainingHeld)}
              </Text>
              <Text style={styles.bottomSummaryMuted}>
                {selectionSummary.selectedCount}{' '}
                {selectionSummary.selectedCount === 1 ? 'due' : 'dues'} · Left{' '}
                {formatInrAmount(paiseToRupees(selectionSummary.remainingAfterPaise))}
              </Text>
            </View>

            <Pressable
              onPress={handleSubmit}
              disabled={buttonDisabled}
              accessibilityRole="button"
              accessibilityLabel={`Use Deposit ${formatInrAmount(paiseToRupees(selectionSummary.totalSelectedPaise))}`}
              accessibilityState={{ disabled: buttonDisabled }}
              style={({ pressed }) => [
                styles.submitBtn,
                buttonDisabled && styles.submitBtnDisabled,
                pressed && !buttonDisabled && styles.pressed,
              ]}>
              <Text style={styles.submitBtnText}>
                {isSaving
                  ? 'Applying Adjustment...'
                  : selectionSummary.totalSelectedPaise > 0
                    ? `Use Deposit · ${formatInrAmount(paiseToRupees(selectionSummary.totalSelectedPaise))}`
                    : 'Use Deposit'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAwareForm>

      <ActionNoticeModal notice={notice} onClose={handleCloseNotice} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  flexOne: {
    flex: 1,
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
    fontVariant: ['tabular-nums'],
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
  sectionTitle: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  warningBanner: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  warningBannerText: {
    fontSize: 13,
    lineHeight: 18,
    color: '#92400E',
  },
  duesList: {
    gap: 12,
  },
  dueCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 15,
    gap: 14,
  },
  dueCardSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 1.5,
    backgroundColor: '#F8FBFF',
  },
  dueTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxSelected: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  categoryIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dueInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  dueTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  duePeriod: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  dueAmountCol: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  dueAmountText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: '#DC4C2E',
    fontVariant: ['tabular-nums'],
  },
  dueStatusText: {
    fontSize: 12,
    lineHeight: 15,
    color: Colors.light.textSecondary,
  },
  amountSection: {
    gap: 8,
    paddingTop: 2,
  },
  amountLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  amountInputBox: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  amountInputBoxError: {
    borderColor: Colors.light.expenseText,
  },
  currencyPrefix: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
    paddingVertical: 8,
    fontVariant: ['tabular-nums'],
  },
  fullBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  fullBtnText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  inlineError: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.expenseText,
  },
  reasonSection: {
    gap: 10,
    marginTop: 4,
  },
  reasonInput: {
    minHeight: 104,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.light.text,
  },
  errorBanner: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.expenseBorder,
    backgroundColor: Colors.light.expenseMuted,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorBannerText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.expenseText,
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
    backgroundColor: Colors.light.successMuted,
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
    maxWidth: 280,
  },
  bottomBarOuter: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingTop: 12,
    alignItems: 'center',
  },
  bottomBarInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
    gap: 12,
  },
  bottomSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  bottomSummaryText: {
    fontSize: 13.5,
    lineHeight: 18,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  bottomSummaryBold: {
    fontWeight: '700',
    color: Colors.light.text,
  },
  bottomSummaryMuted: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  textDanger: {
    color: Colors.light.expenseText,
  },
  submitBtn: {
    minHeight: 54,
    borderRadius: 27,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
  submitBtnText: {
    fontSize: 15.5,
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
