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
      helperText = 'Enter your 10-digit Indian mobile number.',
      returnKeyType = 'done',
      autoFocus = false,
    },
    ref
  ) {
    const { colors } = useTheme();
    const [isFocused, setIsFocused] = useState(false);
    const [typingNotice, setTypingNotice] = useState<string | null>(null);

    const digits = value.replace(/\D/g, '').slice(0, 10);
    const formattedValue = formatLocalPhoneDigits(digits);
    const isCompleteValid =
      digits.length === 10 && normalizeIndianPhoneNumber(digits).isValid;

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
        <View style={styles.labelRow}>
          <View style={styles.labelTitleGroup}>
            <AppText variant="label" color="textPrimary">
              Mobile Number
            </AppText>
            <AppText variant="label" color="error">
              *
            </AppText>
          </View>
          <AppText
            variant="caption"
            color={isCompleteValid ? 'primary' : 'textMuted'}>
            {digits.length}/10 digits
          </AppText>
        </View>

        <View
          style={[
            styles.fieldContainer,
            {
              borderColor,
              borderWidth: isFocused || hasError ? 1.5 : LayoutConstants.borderWidth,
              backgroundColor: editable ? colors.surface : colors.surfaceSubtle,
            },
          ]}>
          <View
            accessible
            accessibilityLabel="Country code India plus 91"
            style={[
              styles.countryCodeBox,
              {
                backgroundColor: isFocused
                  ? colors.primarySurface
                  : colors.surfaceSubtle,
                borderRightColor: isFocused
                  ? colors.primaryBorder
                  : colors.divider,
              },
            ]}>
            <AppText
              variant="label"
              color={isFocused ? 'primary' : 'textPrimary'}>
              +91
            </AppText>
          </View>

          <TextInput
            ref={ref}
            accessibilityLabel="10-digit Indian mobile number"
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
            placeholder="98765 43210"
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
            {isCompleteValid ? (
              <View
                style={[
                  styles.validBadge,
                  { backgroundColor: colors.successSurface },
                ]}>
                <AppIcon name="check" size="xs" color={colors.success} />
              </View>
            ) : null}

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
  labelTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  fieldContainer: {
    minHeight: 52,
    borderRadius: Radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  countryCodeBox: {
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.md,
    minWidth: 58,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: LayoutConstants.borderWidth,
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
    gap: Spacing.xxs,
  },
  validBadge: {
    width: 24,
    height: 24,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  clearButton: {
    width: 36,
    height: 36,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
