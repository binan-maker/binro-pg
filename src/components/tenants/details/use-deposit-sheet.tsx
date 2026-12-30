import { Check, CheckCircle2, Home, Receipt, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { Colors, Spacing, Typography } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { MockFinancialRecord } from '@/types/home';
import type { DepositDueAllocationInput } from '@/types/tenants';
import { formatShortDate } from '@/utils/finance';
import { getRecordAmountPaise, paiseToRupees } from '@/utils/tenant-details';

const PAGE_BG = '#F2F6FE';

function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
}

function formatEditableNumber(paise: number): string {
  if (paise <= 0) return '';
  const rupees = paiseToRupees(paise);
  return Number.isInteger(rupees) ? String(rupees) : String(Number(rupees.toFixed(2)));
}

function formatDuePeriodLabel(due: MockFinancialRecord): string {
  if (due.dueFrom && due.dueTo) {
    return `${formatShortDate(due.dueFrom)} - ${formatShortDate(due.dueTo)}`;
  }
  if (due.dueTo) return formatShortDate(due.dueTo);
  if (due.dueFrom) return formatShortDate(due.dueFrom);
  return 'Billing period not set';
}

export type UseDepositSheetProps = {
  visible: boolean;
  tenantName: string;
  availableDeposit: number;
  pendingDues: readonly MockFinancialRecord[];
  onClose: () => void;
  onApplyAdjustment: (payload: {
    allocations: readonly DepositDueAllocationInput[];
    reason: string;
  }) => { ok: boolean; message?: string };
};

export function UseDepositSheet({
  visible,
  tenantName,
  availableDeposit,
  pendingDues,
  onClose,
  onApplyAdjustment,
}: UseDepositSheetProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});
  const [amountTextMap, setAmountTextMap] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const availablePaise = Math.max(0, Math.round(availableDeposit * 100));

  useEffect(() => {
    if (!visible) {
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }
    setSelectedMap({});
    setAmountTextMap({});
    setReason('');
    setError(null);
    setIsSubmitting(false);
    submittingRef.current = false;
  }, [visible]);

  const summary = useMemo(() => {
    let totalSelectedPaise = 0;
    let selectedCount = 0;
    let hasInvalidAmount = false;
    let hasExceedsDue = false;
    const allocations: DepositDueAllocationInput[] = [];

    for (const due of pendingDues) {
      if (!selectedMap[due.id]) continue;
      selectedCount += 1;
      const raw = (amountTextMap[due.id] ?? '').trim();
      const parsed = Number(raw);
      const dueOutstandingPaise = getRecordAmountPaise(due);
      const paise = raw && Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;

      if (paise <= 0 || !Number.isSafeInteger(paise)) {
        hasInvalidAmount = true;
      } else if (paise > dueOutstandingPaise) {
        hasExceedsDue = true;
      } else {
        allocations.push({ dueId: due.id, amount: paise / 100 });
      }
      totalSelectedPaise += Math.max(0, paise);
    }

    const exceedsBalance = totalSelectedPaise > availablePaise;
    const remainingPaise = Math.max(0, availablePaise - totalSelectedPaise);
    const canSubmit =
      selectedCount > 0 &&
      totalSelectedPaise > 0 &&
      !hasInvalidAmount &&
      !hasExceedsDue &&
      !exceedsBalance &&
      allocations.length === selectedCount;

    return {
      selectedCount,
      totalSelectedPaise,
      totalSelected: paiseToRupees(totalSelectedPaise),
      remaining: paiseToRupees(remainingPaise),
      exceedsBalance,
      hasExceedsDue,
      hasInvalidAmount,
      canSubmit,
      allocations,
    };
  }, [amountTextMap, availablePaise, pendingDues, selectedMap]);

  const handleToggleDue = (due: MockFinancialRecord) => {
    const dueOutstandingPaise = getRecordAmountPaise(due);
    setSelectedMap((prev) => {
      const nextSelected = !prev[due.id];
      if (nextSelected) {
        setAmountTextMap((prevAmounts) => {
          if ((prevAmounts[due.id] ?? '').trim()) return prevAmounts;
          // Pre-fill up to the lesser of due balance and currently remaining deposit.
          const alreadyAllocatedPaise = pendingDues.reduce((sum, item) => {
            if (item.id === due.id || !prev[item.id]) return sum;
            const val = Number((prevAmounts[item.id] ?? '').trim());
            return sum + (Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0);
          }, 0);
          const cap = Math.max(0, availablePaise - alreadyAllocatedPaise);
          const suggested = cap > 0 ? Math.min(dueOutstandingPaise, cap) : dueOutstandingPaise;
          return {
            ...prevAmounts,
            [due.id]: formatEditableNumber(suggested),
          };
        });
      }
      return { ...prev, [due.id]: nextSelected };
    });
    if (error) setError(null);
  };

  const handleFillFull = (due: MockFinancialRecord) => {
    const dueOutstandingPaise = getRecordAmountPaise(due);
    const otherAllocatedPaise = pendingDues.reduce((sum, item) => {
      if (item.id === due.id || !selectedMap[item.id]) return sum;
      const val = Number((amountTextMap[item.id] ?? '').trim());
      return sum + (Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0);
    }, 0);
    const maxAllowedPaise = Math.max(0, Math.min(dueOutstandingPaise, availablePaise - otherAllocatedPaise));
    setAmountTextMap((prev) => ({
      ...prev,
      [due.id]: formatEditableNumber(maxAllowedPaise),
    }));
    if (error) setError(null);
  };

  const handleSubmit = () => {
    if (!summary.canSubmit || submittingRef.current || isSubmitting) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    setError(null);

    const result = onApplyAdjustment({
      allocations: summary.allocations,
      reason: reason.trim(),
    });

    if (!result.ok) {
      submittingRef.current = false;
      setIsSubmitting(false);
      setError(result.message ?? 'Could not apply deposit adjustment.');
      return;
    }

    submittingRef.current = false;
    setIsSubmitting(false);
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close use deposit for dues"
      sheetStyle={[
        styles.sheet,
        {
          height: Math.round(height * 0.9),
        },
      ]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.handle} />

        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} numberOfLines={1}>
              Use Deposit for Dues
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {tenantName} · Balance {formatInrAmount(availableDeposit)}
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Use Deposit for Dues"
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionLabel}>Pending Dues</Text>

          {pendingDues.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <CheckCircle2 size={24} color={Colors.light.successText} strokeWidth={1.9} />
              </View>
              <Text style={styles.emptyTitle}>No pending dues available</Text>
              <Text style={styles.emptyText}>
                All dues for {tenantName} are cleared. Add a due first to adjust from security deposit.
              </Text>
            </View>
          ) : (
            <View style={styles.duesList}>
              {pendingDues.map((due) => {
                const isSelected = Boolean(selectedMap[due.id]);
                const dueOutstandingPaise = getRecordAmountPaise(due);
                const dueOutstanding = paiseToRupees(dueOutstandingPaise);
                const amountValue = amountTextMap[due.id] ?? '';
                const parsed = Number(amountValue.trim());
                const rowPaise = amountValue.trim() && Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
                const rowExceedsDue = isSelected && rowPaise > dueOutstandingPaise;
                const isRent = (due.category ?? '').toLowerCase() === 'rent';

                return (
                  <View
                    key={due.id}
                    style={[
                      styles.dueCard,
                      isSelected && styles.dueCardSelected,
                      rowExceedsDue && styles.dueCardError,
                    ]}>
                    <Pressable
                      onPress={() => handleToggleDue(due)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: isSelected }}
                      accessibilityLabel={`${due.category ?? 'Due'} ${formatInrAmount(dueOutstanding)}`}
                      style={styles.dueTopRow}>
                      <View style={[styles.checkbox, isSelected && styles.checkboxChecked]}>
                        {isSelected ? (
                          <Check size={14} color={Colors.light.surface} strokeWidth={2.8} />
                        ) : null}
                      </View>

                      <View style={styles.categoryIconCircle}>
                        {isRent ? (
                          <Home size={18} color={Colors.light.primary} strokeWidth={1.9} />
                        ) : (
                          <Receipt size={18} color={Colors.light.primary} strokeWidth={1.9} />
                        )}
                      </View>

                      <View style={styles.dueInfo}>
                        <Text style={styles.dueTitle} numberOfLines={1}>
                          {due.category || 'Due'}
                        </Text>
                        <Text style={styles.duePeriod} numberOfLines={1}>
                          {formatDuePeriodLabel(due)}
                        </Text>
                      </View>

                      <View style={styles.dueAmountRight}>
                        <Text style={styles.dueAmountValue}>
                          {formatInrAmount(dueOutstanding)}
                        </Text>
                        <Text style={styles.dueAmountSub}>
                          {due.paymentStatus === 'partial' ? 'Partial due' : 'Due'}
                        </Text>
                      </View>
                    </Pressable>

                    {isSelected ? (
                      <View style={styles.amountEditor}>
                        <Text style={styles.amountLabel}>Amount</Text>
                        <View
                          style={[
                            styles.amountInputWrap,
                            rowExceedsDue && styles.amountInputWrapError,
                          ]}>
                          <Text style={styles.rupeeSign}>₹</Text>
                          <TextInput
                            value={amountValue}
                            onChangeText={(raw) => {
                              setAmountTextMap((prev) => ({
                                ...prev,
                                [due.id]: sanitizeDecimalInput(raw),
                              }));
                              if (error) setError(null);
                            }}
                            placeholder="0"
                            placeholderTextColor={Colors.light.textMuted}
                            keyboardType="decimal-pad"
                            accessibilityLabel={`Adjustment amount for ${due.category ?? 'due'}`}
                            style={styles.amountInput}
                          />
                          <Pressable
                            onPress={() => handleFillFull(due)}
                            accessibilityRole="button"
                            accessibilityLabel={`Fill maximum allowed for ${due.category ?? 'due'}`}
                            style={({ pressed }) => [styles.fullBtn, pressed && styles.pressed]}>
                            <Text style={styles.fullBtnText}>Full</Text>
                          </Pressable>
                        </View>
                        {rowExceedsDue ? (
                          <Text style={styles.inlineError}>
                            Cannot exceed due balance ({formatInrAmount(dueOutstanding)}).
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}

          {/* Reason */}
          <View style={styles.reasonSection}>
            <Text style={styles.sectionLabel}>Reason (optional)</Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Shown to the tenant on the deposit statement"
              placeholderTextColor={Colors.light.textMuted}
              multiline
              textAlignVertical="top"
              maxLength={240}
              style={styles.reasonInput}
            />
          </View>

          {summary.exceedsBalance ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>
                Total adjustment ({formatInrAmount(summary.totalSelected)}) exceeds available deposit ({formatInrAmount(availableDeposit)}).
              </Text>
            </View>
          ) : null}

          {error ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
        </ScrollView>

        {/* Fixed Bottom Summary & Action Bar */}
        <View
          style={[
            styles.footer,
            { paddingBottom: Math.max(insets.bottom, Spacing.three) },
          ]}>
          <View style={styles.footerSummaryRow}>
            <Text style={styles.footerSummaryLeft}>
              Using <Text style={styles.footerBold}>{formatInrAmount(summary.totalSelected)}</Text> of{' '}
              {formatInrAmount(availableDeposit)}
            </Text>
            <Text style={styles.footerSummaryRight}>
              {summary.selectedCount} {summary.selectedCount === 1 ? 'due' : 'dues'} · Left{' '}
              {formatInrAmount(summary.remaining)}
            </Text>
          </View>

          <Pressable
            onPress={handleSubmit}
            disabled={!summary.canSubmit || isSubmitting}
            accessibilityRole="button"
            accessibilityLabel={`Use Deposit ${formatInrAmount(summary.totalSelected)}`}
            style={({ pressed }) => [
              styles.submitBtn,
              (!summary.canSubmit || isSubmitting) && styles.submitBtnDisabled,
              pressed && summary.canSubmit && !isSubmitting && styles.pressed,
            ]}>
            <Text style={styles.submitBtnText}>
              {isSubmitting
                ? 'Applying Adjustment...'
                : summary.totalSelectedPaise > 0
                  ? `Use Deposit · ${formatInrAmount(summary.totalSelected)}`
                  : 'Use Deposit'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  sheet: {
    width: '100%',
    backgroundColor: PAGE_BG,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 48,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B82F6',
    marginTop: 10,
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#DCE6F7',
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 18.5,
    lineHeight: 23,
    fontWeight: '700',
    color: Colors.light.text,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 17,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.4,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 14,
  },
  sectionLabel: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  duesList: {
    gap: 12,
  },
  dueCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 14,
    gap: 12,
  },
  dueCardSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 1.5,
  },
  dueCardError: {
    borderColor: Colors.light.expenseText,
  },
  dueTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.6,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxChecked: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  categoryIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.light.primaryMuted,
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
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  duePeriod: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
  },
  dueAmountRight: {
    alignItems: 'flex-end',
    gap: 1,
    flexShrink: 0,
  },
  dueAmountValue: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  dueAmountSub: {
    fontSize: 11.5,
    color: Colors.light.textMuted,
  },
  amountEditor: {
    gap: 6,
    paddingTop: 2,
  },
  amountLabel: {
    fontSize: 12.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  amountInputWrap: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: '#F8FBFF',
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  amountInputWrapError: {
    borderColor: Colors.light.expenseText,
  },
  rupeeSign: {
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
    borderRadius: 8,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  fullBtnText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  inlineError: {
    fontSize: 12,
    color: Colors.light.expenseText,
  },
  reasonSection: {
    gap: 8,
    marginTop: 4,
  },
  reasonInput: {
    minHeight: 88,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    lineHeight: 20,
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
  errorText: {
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
  },
  footer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 10,
  },
  footerSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  footerSummaryLeft: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  footerBold: {
    fontWeight: '700',
    color: Colors.light.text,
  },
  footerSummaryRight: {
    fontSize: 13,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  submitBtn: {
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
  submitBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.76,
  },
});
