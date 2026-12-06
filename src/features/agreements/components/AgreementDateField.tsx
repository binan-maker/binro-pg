import { StyleSheet, View } from 'react-native';

import { AppButton, AppInput } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { isValidIsoDate } from '@/features/rent/dates';
import { formatIsoDateToIndian } from '@/utils/format';

export interface AgreementDatePreset {
  label: string;
  isoDate: string;
}

export interface AgreementDateFieldProps {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  errorText?: string;
  helperText?: string;
  editable?: boolean;
  required?: boolean;
  presets?: readonly AgreementDatePreset[];
}

export function AgreementDateField({
  label,
  value,
  onChangeText,
  errorText,
  helperText,
  editable = true,
  required = false,
  presets,
}: AgreementDateFieldProps) {
  const trimmed = value.trim();
  const formattedPreview = isValidIsoDate(trimmed)
    ? formatIsoDateToIndian(trimmed)
    : null;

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
              ? `Selected: ${formattedPreview}${helperText ? ` · ${helperText}` : ''}`
              : helperText || 'Format: YYYY-MM-DD (Indian calendar date)'
        }
      />
      {presets && presets.length > 0 ? (
        <View style={styles.presetRow}>
          {presets.map((preset) => (
            <AppButton
              key={`${preset.label}:${preset.isoDate}`}
              label={preset.label}
              variant={trimmed === preset.isoDate ? 'secondary' : 'outline'}
              size="sm"
              disabled={!editable}
              onPress={() => onChangeText(preset.isoDate)}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.xs,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
});
