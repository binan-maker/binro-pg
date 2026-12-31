import {
  Banknote,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  Landmark,
  Smartphone,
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

import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import {
  DEPOSIT_PAYMENT_MODE_OPTIONS,
  type DepositPaymentMode,
  type MockFinancialRecord,
  type MockTenant,
} from '@/types/home';
import { formatShortDate, getTodayDateString, isValidDateString } from '@/utils/finance';
import { formatDatePeriodRange, getRecordAmountPaise, paiseToRupees } from '@/utils/tenant-details';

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

const FIELD_BG = '#F4F8FF';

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

export type RecordDuePaymentSheetProps = {
  visible: boolean;
  tenant: MockTenant;
  due: MockFinancialRecord | null;
  onClose: () => void;
  onSavePayment: (payload: {
    dueId: string;
    amount: number;
    paymentDate: string;
    paymentMode: DepositPaymentMode;
    referenceNumber: string;
    note: string;
  }) => { ok: boolean; message?: string };
};

export function RecordDuePaymentSheet({
  visible,
  tenant,
  due,
  onClose,
  onSavePayment,
}: RecordDuePaymentSheetProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [amountText, setAmountText] = useState('');
  const [paymentDate, setPaymentDate] = useState(getTodayDateString());
  const [paymentMode, setPaymentMode] = useState<DepositPaymentMode>('UPI');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const submittingRef = useRef(false);

  const initialMonth = useMemo(() => {
    if (isValidDateString(paymentDate)) {
      const [y, m] = paymentDate.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [paymentDate]);

  const [viewYear, setViewYear] = useState(initialMonth.year);
  const [viewMonth, setViewMonth] = useState(initialMonth.month);

  const outstandingPaise = due ? getRecordAmountPaise(due) : 0;
  const outstandingAmount = paiseToRupees(outstandingPaise);

  useEffect(() => {
    if (!visible || !due) {
      setCalendarOpen(false);
      submittingRef.current = false;
      setIsSaving(false);
      return;
    }
    setAmountText(formatEditableAmount(paiseToRupees(getRecordAmountPaise(due))));
    setPaymentDate(getTodayDateString());
    setPaymentMode('UPI');
    setReferenceNumber('');
    setNote('');
    setError(null);
    setCalendarOpen(false);
    setIsSaving(false);
    submittingRef.current = false;
  }, [visible, due]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  const enteredPaise = (() => {
    const parsed = Number(amountText.trim());
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  })();
  const remainingAfterPaise = Math.max(0, outstandingPaise - enteredPaise);
  const isOverpaying = enteredPaise > outstandingPaise;

  const handleSubmit = () => {
    if (!due || submittingRef.current || isSaving) return;

    const trimmed = amountText.trim();
    const parsed = Number(trimmed);
    const parsedPaise = Math.round(parsed * 100);

    if (!trimmed || !Number.isFinite(parsed) || parsedPaise <= 0) {
      setError('Enter a payment amount greater than ₹0.');
      return;
    }
    if (parsedPaise > outstandingPaise) {
      setError(`Payment cannot exceed the remaining due (${formatInrAmount(outstandingAmount)}).`);
      return;
    }
    if (!isValidDateString(paymentDate)) {
      setError('Select a valid payment date.');
      return;
    }

    submittingRef.current = true;
    setIsSaving(true);
    setError(null);

    const result = onSavePayment({
      dueId: due.id,
      amount: parsedPaise / 100,
      paymentDate,
      paymentMode,
      referenceNumber: referenceNumber.trim(),
      note: note.trim(),
    });

    if (!result.ok) {
      submittingRef.current = false;
      setIsSaving(false);
      setError(result.message ?? 'Could not record payment.');
      return;
    }

    submittingRef.current = false;
    setIsSaving(false);
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible && due !== null}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close record payment"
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
          <Text style={styles.title}>Record Payment</Text>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Record Payment"
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        <View style={styles.divider} />

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}>
          {/* Tenant + Due Summary Card */}
          {due ? (
            <View style={styles.dueSummaryCard}>
              <TenantAvatar name={tenant.name} avatarUri={tenant.avatarUri} size={42} />
              <View style={styles.dueSummaryInfo}>
                <Text style={styles.dueSummaryTitle} numberOfLines={1}>
                  {due.category || 'Due'} · {tenant.name}
                </Text>
                <Text style={styles.dueSummaryMeta} numberOfLines={1}>
                  Room {tenant.roomNumber} · {formatDatePeriodRange(due.dueFrom, due.dueTo)}
                </Text>
              </View>
              <View style={styles.dueSummaryRight}>
                <Text style={styles.dueSummaryAmount}>
                  {formatInrAmount(outstandingAmount)}
                </Text>
                <Text style={styles.dueSummaryLabel}>Due</Text>
              </View>
            </View>
          ) : null}

          {/* Amount */}
          <View style={styles.field}>
            <Text style={styles.label}>Amount Received</Text>
            <View style={[styles.amountBox, isOverpaying && styles.amountBoxError]}>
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
                accessibilityLabel="Payment amount in rupees"
                style={styles.amountInput}
              />
              <Pressable
                onPress={() => {
                  setAmountText(formatEditableAmount(outstandingAmount));
                  if (error) setError(null);
                }}
                accessibilityRole="button"
                accessibilityLabel="Fill full due amount"
                style={({ pressed }) => [styles.fullBtn, pressed && styles.pressed]}>
                <Text style={styles.fullBtnText}>Full</Text>
              </Pressable>
            </View>
            <Text style={[styles.helperText, isOverpaying && styles.helperDanger]}>
              {isOverpaying
                ? `Exceeds due balance by ${formatInrAmount(paiseToRupees(enteredPaise - outstandingPaise))}`
                : enteredPaise > 0
                  ? remainingAfterPaise === 0
                    ? 'Settles this due in full'
                    : `Remaining due after payment: ${formatInrAmount(paiseToRupees(remainingAfterPaise))}`
                  : `Due balance: ${formatInrAmount(outstandingAmount)}`}
            </Text>
          </View>

          {/* Payment Date */}
          <View style={styles.field}>
            <Text style={styles.label}>Payment Date</Text>
            <Pressable
              onPress={() => {
                setViewYear(initialMonth.year);
                setViewMonth(initialMonth.month);
                setCalendarOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Payment date ${formatShortDate(paymentDate)}. Tap to change.`}
              style={({ pressed }) => [styles.dateBox, pressed && styles.pressed]}>
              <Text style={styles.dateText}>{formatShortDate(paymentDate)}</Text>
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
                    onPress={() => setPaymentMode(mode)}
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

          {/* Reference / Transaction ID */}
          <View style={styles.field}>
            <Text style={styles.label}>Transaction ID (optional)</Text>
            <TextInput
              value={referenceNumber}
              onChangeText={setReferenceNumber}
              placeholder="e.g. UTR or receipt reference"
              placeholderTextColor={Colors.light.textMuted}
              autoCapitalize="characters"
              maxLength={64}
              style={styles.textInput}
            />
          </View>

          {/* Note */}
          <View style={styles.field}>
            <Text style={styles.label}>Note (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Shown on payment receipt"
              placeholderTextColor={Colors.light.textMuted}
              multiline
              textAlignVertical="top"
              maxLength={240}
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
            disabled={isSaving || isOverpaying || enteredPaise <= 0}
            accessibilityRole="button"
            accessibilityLabel="Save Payment"
            style={({ pressed }) => [
              styles.saveBtn,
              (isSaving || isOverpaying || enteredPaise <= 0) && styles.saveBtnDisabled,
              pressed && !isSaving && !isOverpaying && enteredPaise > 0 && styles.pressed,
            ]}>
            <Text style={styles.saveBtnText}>
              {isSaving
                ? 'Saving Payment...'
                : enteredPaise > 0 && !isOverpaying
                  ? `Record Payment · ${formatInrAmount(paiseToRupees(enteredPaise))}`
                  : 'Record Payment'}
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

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
                onPress={() => {
                  if (viewMonth === 0) {
                    setViewMonth(11);
                    setViewYear((y) => y - 1);
                  } else {
                    setViewMonth((m) => m - 1);
                  }
                }}
                hitSlop={8}
                style={styles.calNavBtn}>
                <ChevronLeft size={18} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>
              <Text style={styles.calMonthLabel}>
                {MONTH_NAMES[viewMonth]} {viewYear}
              </Text>
              <Pressable
                onPress={() => {
                  if (viewMonth === 11) {
                    setViewMonth(0);
                    setViewYear((y) => y + 1);
                  } else {
                    setViewMonth((m) => m + 1);
                  }
                }}
                hitSlop={8}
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
                const isSelected = cellIso === paymentDate;
                return (
                  <Pressable
                    key={cellIso}
                    onPress={() => {
                      setPaymentDate(cellIso);
                      setCalendarOpen(false);
                      if (error) setError(null);
                    }}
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
                  setPaymentDate(getTodayDateString());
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
    backgroundColor: BrandedBackground.baseColor,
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
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#CBD5E1',
    marginBottom: 14,
  },
  content: {
    gap: 14,
    paddingBottom: 8,
  },
  dueSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 12,
  },
  dueSummaryInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  dueSummaryTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  dueSummaryMeta: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
  },
  dueSummaryRight: {
    alignItems: 'flex-end',
    gap: 1,
    flexShrink: 0,
  },
  dueSummaryAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.expenseText,
    fontVariant: ['tabular-nums'],
  },
  dueSummaryLabel: {
    fontSize: 11.5,
    color: Colors.light.textMuted,
  },
  field: {
    gap: 7,
  },
  label: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  amountBox: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: FIELD_BG,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  amountBoxError: {
    borderColor: Colors.light.expenseText,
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
  fullBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  helperText: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  helperDanger: {
    color: Colors.light.expenseText,
    fontWeight: '500',
  },
  dateBox: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: FIELD_BG,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateText: {
    fontSize: 15,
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
    minHeight: 44,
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
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  modeTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  textInput: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    fontSize: 14.5,
    color: Colors.light.text,
  },
  noteInput: {
    minHeight: 74,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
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
    paddingVertical: 9,
  },
  errorText: {
    fontSize: 13,
    color: Colors.light.expenseText,
  },
  saveBtn: {
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  saveBtnDisabled: {
    backgroundColor: '#94A3B8',
  },
  saveBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
    fontVariant: ['tabular-nums'],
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
