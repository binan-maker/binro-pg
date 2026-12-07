import { StyleSheet, View } from 'react-native';

import { AppButton, AppInput, AppText } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { isValidIsoDate } from '@/features/rent/dates';
import {
  getTodayIndianIsoDate,
  getYesterdayIndianIsoDate,
} from '@/features/stays/dates';
import { formatIsoDateToIndian } from '@/utils/format';

export interface PaymentDateFieldProps {
  label?: string;
  value: string;
  onChangeText: (next: string) => void;
  errorText?: string;
  helperText?: string;
  editable?: boolean;
  required?: boolean;
}

export function PaymentDateField({
  label = 'Payment Date (IST)',
  value,
  onChangeText,
  errorText,
  helperText,
  editable = true,
  required = true,
}: PaymentDateFieldProps) {
  const trimmed = value.trim();
  const isValid = isValidIsoDate(trimmed);
  const formattedPreview = isValid ? formatIsoDateToIndian(trimmed) : null;

  return (
    <View style={styles.container}>
      <AppInput
        label={label}
        required={required}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        placeholder="YYYY-MM-DD"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        errorText={errorText}
        helperText={
          errorText
            ? undefined
            : formattedPreview
              ? `Selected date: ${formattedPreview} (IST)${helperText ? ` · ${helperText}` : ''}`
              : helperText || 'Format: YYYY-MM-DD (Indian calendar date)'
        }
      />
      <View style={styles.quickRow}>
        <AppButton
          label="Today (IST)"
          variant="outline"
          size="sm"
          disabled={!editable}
          onPress={() => onChangeText(getTodayIndianIsoDate())}
        />
        <AppButton
          label="Yesterday"
          variant="outline"
          size="sm"
          disabled={!editable}
          onPress={() => onChangeText(getYesterdayIndianIsoDate())}
        />
        <AppText variant="caption" color="textMuted" style={styles.hintText}>
          Future IST dates not allowed
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  hintText: {
    marginLeft: Spacing.xs,
  },
});
