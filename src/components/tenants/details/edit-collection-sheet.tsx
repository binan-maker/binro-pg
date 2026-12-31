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

import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import {
  DEPOSIT_PAYMENT_MODE_OPTIONS,
  type DepositPaymentMode,
  type MockFinancialRecord,
} from '@/types/home';
import type { UpdateCollectionInput } from '@/types/tenants';
import { formatShortDate, getTodayDateString, isValidDateString } from '@/utils/finance';
import { getRecordAmountPaise, paiseToRupees } from '@/utils/tenant-details';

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

function sanitizeDecimalInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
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

type EditCollectionSheetProps = {
  visible: boolean;
  collection: MockFinancialRecord | null;
  onClose: () => void;
  onSave: (collectionId: string, patch: UpdateCollectionInput) => { ok: boolean; message?: string };
};

export function EditCollectionSheet({
  visible,
  collection,
  onClose,
  onSave,
}: EditCollectionSheetProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [amountText, setAmountText] = useState('');
  const [paymentDate, setPaymentDate] = useState(getTodayDateString());
  const [paymentMode, setPaymentMode] = useState<DepositPaymentMode | 'Online'>('Cash');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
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

  useEffect(() => {
    if (!visible || !collection) {
      setCalendarOpen(false);
      submittingRef.current = false;
      return;
    }
    const rupees = paiseToRupees(getRecordAmountPaise(collection));
    setAmountText(Number.isInteger(rupees) ? String(rupees) : String(Number(rupees.toFixed(2))));
    const dateCandidate = collection.recordedAt || collection.dueTo || getTodayDateString();
    setPaymentDate(isValidDateString(dateCandidate) ? dateCandidate : getTodayDateString());
    setPaymentMode(collection.paymentMode ?? 'Cash');
    setReferenceNumber(collection.referenceNumber ?? '');
    setNote(collection.description ?? '');
    setError(null);
    submittingRef.current = false;
  }, [visible, collection]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  const handleSubmit = () => {
    if (!collection || submittingRef.current) return;
    const parsed = Number(amountText.trim());
    const paise = Math.round(parsed * 100);
    if (!amountText.trim() || !Number.isFinite(parsed) || paise <= 0) {
      setError('Enter an amount greater than ₹0.');
      return;
    }
    if (!isValidDateString(paymentDate)) {
      setError('Select a valid payment date.');
      return;
    }

    submittingRef.current = true;
    const result = onSave(collection.id, {
      amount: paise / 100,
      paymentDate,
      paymentMode,
      referenceNumber: referenceNumber.trim(),
      note: note.trim(),
    });
    submittingRef.current = false;

    if (!result.ok) {
      setError(result.message ?? 'Could not update collection.');
      return;
    }
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible && collection !== null}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close edit collection"
      sheetStyle={[
        styles.sheet,
        {
          maxHeight: Math.round(height * 0.9),
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 8,
        },
      ]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.title}>Edit Collection</Text>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Edit Collection"
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}>
          <View style={styles.field}>
            <Text style={styles.label}>Amount Received</Text>
            <View style={styles.amountBox}>
              <Text style={styles.rupee}>₹</Text>
              <TextInput
                value={amountText}
                onChangeText={(raw) => {
                  setAmountText(sanitizeDecimalInput(raw));
                  if (error) setError(null);
                }}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={Colors.light.textMuted}
                style={styles.amountInput}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Payment Date</Text>
            <Pressable
              onPress={() => {
                setViewYear(initialMonth.year);
                setViewMonth(initialMonth.month);
                setCalendarOpen(true);
              }}
              style={({ pressed }) => [styles.dateBox, pressed && styles.pressed]}>
              <Text style={styles.dateText}>{formatShortDate(paymentDate)}</Text>
              <Calendar size={18} color={Colors.light.primary} strokeWidth={2} />
            </Pressable>
          </View>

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
                    style={[styles.modeCard, selected && styles.modeCardSelected]}>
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

          <View style={styles.field}>
            <Text style={styles.label}>Transaction ID (optional)</Text>
            <TextInput
              value={referenceNumber}
              onChangeText={setReferenceNumber}
              placeholder="e.g. UTR or reference"
              placeholderTextColor={Colors.light.textMuted}
              autoCapitalize="characters"
              style={styles.input}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Note</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Optional note"
              placeholderTextColor={Colors.light.textMuted}
              multiline
              textAlignVertical="top"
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
            accessibilityRole="button"
            style={({ pressed }) => [styles.saveBtn, pressed && styles.pressed]}>
            <Text style={styles.saveBtnText}>Save Changes</Text>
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
          <View style={styles.calCard}>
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
                if (day === null) return <View key={`e-${idx}`} style={styles.calCell} />;
                const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const selected = iso === paymentDate;
                return (
                  <Pressable
                    key={iso}
                    onPress={() => {
                      setPaymentDate(iso);
                      setCalendarOpen(false);
                    }}
                    style={[styles.calCell, selected && styles.calCellSelected]}>
                    <Text style={[styles.calDayText, selected && styles.calDayTextSelected]}>
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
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
    width: 48,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B82F6',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#CBD5E1',
  },
  title: {
    fontSize: 18.5,
    fontWeight: '700',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.4,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingTop: 14,
    paddingBottom: 8,
    gap: 14,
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
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rupee: {
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  amountInput: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
    paddingVertical: 10,
    fontVariant: ['tabular-nums'],
  },
  dateBox: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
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
  input: {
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
    minHeight: 50,
    borderRadius: 25,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  saveBtnText: {
    fontSize: 15.5,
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
  },
  calDayTextSelected: {
    color: Colors.light.surface,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.76,
  },
});
