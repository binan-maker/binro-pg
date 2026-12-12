import { type ComponentRef, forwardRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type ReturnKeyTypeOptions,
} from 'react-native';

import { AppIcon, AppText } from '@/components/ui';
import {
  LayoutConstants,
  Radii,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';
import {
  DEFAULT_PHONE_COUNTRY,
  type PhoneCountryConfig,
  formatLocalPhoneDigits,
  normalizeIndianPhoneNumber,
  sanitizeIndianPhoneInput,
} from '@/features/auth';
import { useTheme } from '@/hooks/use-theme';

export interface IndianPhoneFieldProps {
  value: string;
  onChangeDigits: (digits: string) => void;
  onSubmitEditing?: () => void;
  editable?: boolean;
  errorText?: string | null;
  helperText?: string;
  label?: string;
  showLabel?: boolean;
  country?: PhoneCountryConfig;
  returnKeyType?: ReturnKeyTypeOptions;
  autoFocus?: boolean;
}

export const IndianPhoneField = forwardRef<
  ComponentRef<typeof TextInput>,
  IndianPhoneFieldProps
>(
  function IndianPhoneField(
    {
      value,
      onChangeDigits,
      onSubmitEditing,
      editable = true,
      errorText,
      helperText,
      label = 'Mobile Number',
      showLabel = false,
      country = DEFAULT_PHONE_COUNTRY,
      returnKeyType = 'done',
      autoFocus = false,
    },
    ref
  ) {
    const { colors } = useTheme();
    const [isFocused, setIsFocused] = useState(false);
    const [typingNotice, setTypingNotice] = useState<string | null>(null);

    const digits = value.replace(/\D/g, '').slice(0, country.localDigitCount);
    const formattedValue = formatLocalPhoneDigits(digits);
    const isCompleteValid =
      digits.length === country.localDigitCount &&
      normalizeIndianPhoneNumber(digits).isValid;

    const displayedError = errorText || typingNotice || null;
    const hasError = Boolean(displayedError);

    const borderColor = hasError
      ? colors.error
      : isFocused
        ? colors.primary
        : isCompleteValid
          ? colors.primaryBorder
          : colors.borderStrong;

    const handleChangeText = (rawText: string) => {
      const sanitized = sanitizeIndianPhoneInput(rawText);
      setTypingNotice(sanitized.notice);
      onChangeDigits(sanitized.digits);
    };

    const handleClear = () => {
      if (!editable) {
        return;
      }
      setTypingNotice(null);
      onChangeDigits('');
    };

    return (
      <View style={styles.wrapper}>
        {showLabel ? (
          <View style={styles.labelRow}>
            <AppText variant="label" color="textPrimary">
              {label}
            </AppText>
            <AppText
              variant="caption"
              color={isCompleteValid ? 'primary' : 'textMuted'}>
              {digits.length}/{country.localDigitCount}
            </AppText>
          </View>
        ) : null}

        <View
          style={[
            styles.fieldContainer,
            {
              borderColor,
              borderWidth:
                isFocused || hasError ? 1.5 : LayoutConstants.borderWidth,
              backgroundColor: editable ? colors.surface : colors.surfaceSubtle,
            },
          ]}>
          <View
            accessible
            accessibilityLabel={`Country code ${country.name} ${country.dialCode}`}
            style={[
              styles.countryCodeBox,
              {
                borderRightColor: colors.divider,
              },
            ]}>
            <AppText variant="bodyMedium" style={styles.flagEmoji}>
              {country.flagEmoji}
            </AppText>
            <AppText variant="label" color="textPrimary">
              {country.dialCode}
            </AppText>
          </View>

          <TextInput
            ref={ref}
            accessibilityLabel={`${country.localDigitCount}-digit ${country.name} mobile number`}
            accessibilityHint="Enter 10 digits starting with 6, 7, 8, or 9"
            editable={editable}
            autoFocus={autoFocus}
            keyboardType="phone-pad"
            inputMode="tel"
            autoComplete="tel"
            textContentType="telephoneNumber"
            importantForAutofill="yes"
            underlineColorAndroid="transparent"
            returnKeyType={returnKeyType}
            maxLength={22}
            value={formattedValue}
            onChangeText={handleChangeText}
            onSubmitEditing={onSubmitEditing}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            placeholder={country.placeholder}
            placeholderTextColor={colors.textMuted}
            selectionColor={colors.primary}
            style={[
              styles.input,
              Typography.subheading,
              {
                color: editable ? colors.textPrimary : colors.textSecondary,
                fontVariant: ['tabular-nums'],
              },
            ]}
          />

          <View style={styles.trailing}>
            {digits.length > 0 && editable ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear mobile number"
                hitSlop={8}
                onPress={handleClear}
                style={({ pressed }) => [
                  styles.clearButton,
                  {
                    backgroundColor: pressed
                      ? colors.surfaceSubtle
                      : 'transparent',
                  },
                ]}>
                <AppIcon name="close" size="sm" color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {hasError ? (
          <AppText
            variant="caption"
            color="error"
            accessibilityLiveRegion="polite">
            {displayedError}
          </AppText>
        ) : helperText ? (
          <AppText variant="caption" color="textSecondary">
            {helperText}
          </AppText>
        ) : null}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  wrapper: {
    gap: Spacing.xs,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  fieldContainer: {
    minHeight: 54,
    borderRadius: Radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  countryCodeBox: {
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    gap: Spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: LayoutConstants.borderWidth,
  },
  flagEmoji: {
    fontSize: 18,
    lineHeight: 22,
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: TouchTargets.inputHeight,
    letterSpacing: 0.4,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: Spacing.xs,
  },
  clearButton: {
    width: 36,
    height: 36,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
