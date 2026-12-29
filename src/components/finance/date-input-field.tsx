import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import { getTodayDateString, isValidDateString } from '@/utils/finance';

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

type DateInputFieldProps = {
  label: string;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  compact?: boolean;
};

export function DateInputField({
  label,
  required,
  value,
  onChange,
  placeholder = 'YYYY-MM-DD',
  error,
  compact = false,
}: DateInputFieldProps) {
  const [pickerVisible, setPickerVisible] = useState(false);

  const initialMonthDate = useMemo(() => {
    if (isValidDateString(value)) {
      const [y, m] = value.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [value]);

  const [viewYear, setViewYear] = useState(initialMonthDate.year);
  const [viewMonth, setViewMonth] = useState(initialMonthDate.month);

  const openPicker = () => {
    setViewYear(initialMonthDate.year);
    setViewMonth(initialMonthDate.month);
    setPickerVisible(true);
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

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  const handleSelectDay = (day: number) => {
    const formatted = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    onChange(formatted);
    setPickerVisible(false);
  };

  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
        {required ? <Text style={styles.required}> *</Text> : null}
      </Text>

      <View
        style={[
          styles.inputRow,
          compact && styles.inputRowCompact,
          Boolean(error) && styles.inputRowError,
        ]}>
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={Colors.light.textMuted}
          keyboardType="numbers-and-punctuation"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={10}
          accessibilityLabel={label}
          style={[styles.input, compact && styles.inputCompact]}
        />
        <Pressable
          onPress={openPicker}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Pick ${label}`}
          style={({ pressed }) => [
            styles.calendarButton,
            compact && styles.calendarButtonCompact,
            pressed && styles.pressed,
          ]}>
          <Calendar size={compact ? 16 : 18} color={Colors.light.primary} strokeWidth={2} />
        </Pressable>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <Modal
        visible={pickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerVisible(false)}>
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPickerVisible(false)}
          />
          <View style={styles.calendarCard}>
            <View style={styles.calendarHeader}>
              <Text style={styles.calendarHeading}>Select {label}</Text>
              <Pressable
                onPress={() => setPickerVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Close calendar"
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
                <X size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>
            </View>

            <View style={styles.monthRow}>
              <Pressable
                onPress={handlePrevMonth}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                style={({ pressed }) => [styles.monthNavBtn, pressed && styles.pressed]}>
                <ChevronLeft size={18} color={Colors.light.text} strokeWidth={2} />
              </Pressable>
              <Text style={styles.monthTitle}>
                {MONTH_NAMES[viewMonth]} {viewYear}
              </Text>
              <Pressable
                onPress={handleNextMonth}
                accessibilityRole="button"
                accessibilityLabel="Next month"
                style={({ pressed }) => [styles.monthNavBtn, pressed && styles.pressed]}>
                <ChevronRight size={18} color={Colors.light.text} strokeWidth={2} />
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS.map((day) => (
                <Text key={day} style={styles.weekday}>
                  {day}
                </Text>
              ))}
            </View>

            <View style={styles.daysGrid}>
              {calendarCells.map((day, idx) => {
                if (day === null) {
                  return <View key={`empty-${idx}`} style={styles.dayCell} />;
                }
                const cellDate = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const selected = value === cellDate;
                return (
                  <Pressable
                    key={cellDate}
                    onPress={() => handleSelectDay(day)}
                    accessibilityRole="button"
                    accessibilityLabel={cellDate}
                    style={({ pressed }) => [
                      styles.dayCell,
                      selected && styles.dayCellSelected,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.dayText, selected && styles.dayTextSelected]}>
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => {
                onChange(getTodayDateString());
                setPickerVisible(false);
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.todayBtn, pressed && styles.pressed]}>
              <Text style={styles.todayBtnText}>Use Today</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  required: {
    color: Colors.light.expenseText,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingLeft: Spacing.three,
    paddingRight: 7,
    gap: 8,
  },
  inputRowCompact: {
    paddingLeft: 10,
    paddingRight: 5,
    gap: 4,
  },
  inputRowError: {
    borderColor: Colors.light.expense,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  inputCompact: {
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  calendarButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  calendarButtonCompact: {
    width: 32,
    height: 32,
    borderRadius: 9,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  calendarCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    gap: Spacing.three,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarHeading: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  dayCellSelected: {
    backgroundColor: Colors.light.primary,
  },
  dayText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  dayTextSelected: {
    color: Colors.light.surface,
    fontWeight: '600',
  },
  todayBtn: {
    minHeight: 42,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
