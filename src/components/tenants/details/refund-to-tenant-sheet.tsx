import {
  Banknote,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  Landmark,
  Smartphone,
  User,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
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
import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import {
  DEPOSIT_PAYMENT_MODE_OPTIONS,
  type DepositPaymentMode,
} from '@/types/home';
import {
  formatShortDate,
  getTodayDateString,
  isValidDateString,
} from '@/utils/finance';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const REFUND_SHEET_BG = '#EBF2FF';
const REFUND_FIELD_BG = '#F4F8FF';

function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
}

function formatEditableAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function getPaymentModeIcon(mode: DepositPaymentMode, color: string) {
  switch (mode) {
    case 'Cash':
      return <Banknote size={17} color={color} strokeWidth={1.9} />;
    case 'UPI':
      return <Smartphone size={17} color={color} strokeWidth={1.9} />;
    case 'Bank':
      return <Landmark size={17} color={color} strokeWidth={1.9} />;
    case 'Card':
      return <CreditCard size={17} color={color} strokeWidth={1.9} />;
    case 'Cheque':
      return <FileText size={17} color={color} strokeWidth={1.9} />;
  }
}

export type RefundToTenantSheetProps = {
  visible: boolean;
  tenantName: string;
  availableDeposit: number;
  onClose: () => void;
  onSaveRefund: (payload: {
    amount: number;
    refundDate: string;
    paymentMode: DepositPaymentMode;
    note: string;
  }) => { ok: boolean; refundId?: string; message?: string };
};

export function RefundToTenantSheet({
  visible,
  tenantName,
  availableDeposit,
  onClose,
  onSaveRefund,
}: RefundToTenantSheetProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [amountText, setAmountText] = useState('');
  const [refundDate, setRefundDate] = useState(getTodayDateString());
  const [paymentMode, setPaymentMode] = useState<DepositPaymentMode>('Cash');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const submittingRef = useRef(false);

  const initialMonth = useMemo(() => {
    if (isValidDateString(refundDate)) {
      const [y, m] = refundDate.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [refundDate]);

  const [viewYear, setViewYear] = useState(initialMonth.year);
  const [viewMonth, setViewMonth] = useState(initialMonth.month);

  useEffect(() => {
    if (!visible) {
      setCalendarOpen(false);
      submittingRef.current = false;
      setIsSaving(false);
      return;
    }
    setAmountText('');
    setRefundDate(getTodayDateString());
    setPaymentMode('Cash');
    setNote('');
    setError(null);
    setCalendarOpen(false);
    setIsSaving(false);
    submittingRef.current = false;
  }, [visible]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  const availablePaise = Math.max(0, Math.round(availableDeposit * 100));

  const openCalendar = () => {
    setViewYear(initialMonth.year);
    setViewMonth(initialMonth.month);
    setCalendarOpen(true);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    const nextDate = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    setRefundDate(nextDate);
    setCalendarOpen(false);
    if (error) setError(null);
  };

  const handleFillFull = () => {
    if (availablePaise <= 0) return;
    setAmountText(formatEditableAmount(availableDeposit));
    if (error) setError(null);
  };

  const handleSubmit = () => {
    if (submittingRef.current || isSaving) return;

    const trimmedAmount = amountText.trim();
    const parsedAmount = Number(trimmedAmount);
    const parsedPaise = Math.round(parsedAmount * 100);

    if (availablePaise <= 0) {
      setError('No available security deposit balance to refund.');
      return;
    }
    if (!trimmedAmount || !Number.isFinite(parsedAmount) || parsedPaise <= 0) {
      setError('Enter a refund amount greater than ₹0.');
      return;
    }
    if (parsedPaise > availablePaise) {
      setError(
        `Refund amount cannot exceed available deposit (${formatInrAmount(availableDeposit)}).`
      );
      return;
    }
    if (!isValidDateString(refundDate)) {
      setError('Select a valid refund date.');
      return;
    }

    submittingRef.current = true;
    setIsSaving(true);
    setError(null);

    const result = onSaveRefund({
      amount: parsedPaise / 100,
      refundDate,
      paymentMode,
      note: note.trim(),
    });

    if (!result.ok) {
      submittingRef.current = false;
      setIsSaving(false);
      setError(result.message ?? 'Could not record refund.');
      return;
    }

    submittingRef.current = false;
    setIsSaving(false);
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close refund to tenant"
      sheetStyle={[
        styles.sheet,
        {
          maxHeight: Math.round(height * 0.92),
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 8,
        },
      ]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.handle} />

        <View style={styles.header}>
          <Text style={styles.title}>Refund to Tenant</Text>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Refund to Tenant"
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        <View style={styles.divider} />

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}>
          {/* Tenant Chip */}
          <View style={styles.tenantChip}>
            <User size={15} color={Colors.light.primary} strokeWidth={2} />
            <Text style={styles.tenantChipText} numberOfLines={1}>
              {tenantName}
            </Text>
          </View>

          {/* Refund Amount */}
          <View style={styles.field}>
            <Text style={styles.label}>Refund Amount</Text>
            <View style={styles.amountBox}>
              <Text style={styles.currencyPrefix}>₹</Text>
              <TextInput
                value={amountText}
                onChangeText={(raw) => {
                  setAmountText(sanitizeDecimalInput(raw));
                  if (error) setError(null);
                }}
                placeholder="0"
                placeholderTextColor={Colors.light.textMuted}
                keyboardType="decimal-pad"
                accessibilityLabel="Refund amount in rupees"
                style={styles.amountInput}
              />
              <Pressable
                onPress={handleFillFull}
                disabled={availablePaise <= 0}
                accessibilityRole="button"
                accessibilityLabel="Fill full available deposit amount"
                style={({ pressed }) => [
                  styles.fullBtn,
                  availablePaise <= 0 && styles.fullBtnDisabled,
                  pressed && availablePaise > 0 && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.fullBtnText,
                    availablePaise <= 0 && styles.fullBtnTextDisabled,
                  ]}>
                  Full
                </Text>
              </Pressable>
            </View>
            <Text style={styles.helperText}>
              Available deposit: {formatInrAmount(availableDeposit)}
            </Text>
          </View>

          {/* Refund Date */}
          <View style={styles.field}>
            <Text style={styles.label}>Refund Date</Text>
            <Pressable
              onPress={openCalendar}
              accessibilityRole="button"
              accessibilityLabel={`Refund date ${formatShortDate(refundDate)}. Tap to change.`}
              style={({ pressed }) => [styles.dateBox, pressed && styles.pressed]}>
              <Text style={styles.dateText}>{formatShortDate(refundDate)}</Text>
              <Calendar size={19} color={Colors.light.primary} strokeWidth={1.9} />
            </Pressable>
          </View>

          {/* Payment Mode */}
          <View style={styles.field}>
            <Text style={styles.label}>Payment Mode</Text>
            <View style={styles.modeRow}>
              {DEPOSIT_PAYMENT_MODE_OPTIONS.map((mode) => {
                const selected = paymentMode === mode;
                const tint = selected ? Colors.light.primary : Colors.light.textSecondary;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => {
                      setPaymentMode(mode);
                      if (error) setError(null);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`Payment mode ${mode}`}
                    style={({ pressed }) => [
                      styles.modeCard,
                      selected && styles.modeCardSelected,
                      pressed && styles.pressed,
                    ]}>
                    {getPaymentModeIcon(mode, tint)}
                    <Text
                      style={[styles.modeText, selected && styles.modeTextSelected]}
                      numberOfLines={1}>
                      {mode}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Note */}
          <View style={styles.field}>
            <Text style={styles.label}>Note</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Optional"
              placeholderTextColor={Colors.light.textMuted}
              multiline
              textAlignVertical="top"
              maxLength={240}
              accessibilityLabel="Optional refund note"
              style={styles.noteInput}
            />
          </View>

          {error ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={handleSubmit}
            disabled={isSaving || availablePaise <= 0}
            accessibilityRole="button"
            accessibilityLabel="Save Refund"
            accessibilityState={{ disabled: isSaving || availablePaise <= 0 }}
            style={({ pressed }) => [
              styles.saveBtn,
              (isSaving || availablePaise <= 0) && styles.saveBtnDisabled,
              pressed && !isSaving && availablePaise > 0 && styles.pressed,
            ]}>
            <Text style={styles.saveBtnText}>
              {isSaving ? 'Saving Refund...' : 'Save Refund'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Calendar Date Picker Modal */}
      <Modal
        visible={calendarOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setCalendarOpen(false)}>
        <View style={styles.calBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setCalendarOpen(false)} />
          <View style={styles.calCard} accessibilityViewIsModal>
            <View style={styles.calHeader}>
              <Pressable
                onPress={handlePrevMonth}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                style={styles.calNavBtn}>
                <ChevronLeft size={18} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>
              <Text style={styles.calMonthLabel}>
                {MONTH_NAMES[viewMonth]} {viewYear}
              </Text>
              <Pressable
                onPress={handleNextMonth}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Next month"
                style={styles.calNavBtn}>
                <ChevronRight size={18} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>
            </View>

            <View style={styles.calWeekRow}>
              {WEEKDAYS.map((wd) => (
                <Text key={wd} style={styles.calWeekday}>
                  {wd}
                </Text>
              ))}
            </View>

            <View style={styles.calGrid}>
              {calendarCells.map((day, idx) => {
                if (day === null) {
                  return <View key={`empty-${idx}`} style={styles.calCell} />;
                }
                const cellIso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const isSelected = cellIso === refundDate;
                return (
                  <Pressable
                    key={cellIso}
                    onPress={() => handleSelectDay(day)}
                    accessibilityRole="button"
                    accessibilityLabel={formatShortDate(cellIso)}
                    style={[styles.calCell, isSelected && styles.calCellSelected]}>
                    <Text style={[styles.calDayText, isSelected && styles.calDayTextSelected]}>
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.calFooter}>
              <Pressable
                onPress={() => {
                  setRefundDate(getTodayDateString());
                  setCalendarOpen(false);
                }}
                style={styles.calTodayBtn}>
                <Text style={styles.calTodayText}>Today</Text>
              </Pressable>
              <Pressable onPress={() => setCalendarOpen(false)} style={styles.calCloseBtn}>
                <Text style={styles.calCloseText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    backgroundColor: REFUND_SHEET_BG,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  handle: {
    alignSelf: 'center',
    width: 52,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B82F6',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
  },
  title: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#CBD5E1',
    marginBottom: 14,
  },
  content: {
    gap: 16,
    paddingBottom: 8,
  },
  tenantChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#F4F8FF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
    maxWidth: '100%',
  },
  tenantChipText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  field: {
    gap: 8,
  },
  label: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  amountBox: {
    minHeight: 56,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: REFUND_FIELD_BG,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  currencyPrefix: {
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 19,
    fontWeight: '600',
    color: Colors.light.text,
    paddingVertical: 10,
    fontVariant: ['tabular-nums'],
  },
  fullBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
  },
  fullBtnDisabled: {
    opacity: 0.5,
  },
  fullBtnText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  fullBtnTextDisabled: {
    color: Colors.light.textMuted,
  },
  helperText: {
    fontSize: 13,
    lineHeight: 17,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  dateBox: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: REFUND_FIELD_BG,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dateText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeCard: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 6,
  },
  modeCardSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 1.5,
    backgroundColor: '#F5F9FF',
  },
  modeText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  modeTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  noteInput: {
    minHeight: 96,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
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
    paddingVertical: 9,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.expenseText,
  },
  saveBtn: {
    minHeight: 54,
    borderRadius: 27,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  saveBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
  saveBtnText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  calBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  calCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: 18,
    gap: 12,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calMonthLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  calWeekRow: {
    flexDirection: 'row',
  },
  calWeekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
  },
  calCellSelected: {
    backgroundColor: Colors.light.primary,
  },
  calDayText: {
    fontSize: 14,
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  calDayTextSelected: {
    color: Colors.light.surface,
    fontWeight: '600',
  },
  calFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  calTodayBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
  },
  calTodayText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  calCloseBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  calCloseText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  pressed: {
    opacity: 0.76,
  },
});
