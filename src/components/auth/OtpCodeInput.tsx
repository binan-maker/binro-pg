import {
  type ComponentRef,
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '@/components/ui';
import {
  LayoutConstants,
  Radii,
  Spacing,
  Typography,
} from '@/constants/theme';
import { OTP_CODE_LENGTH, sanitizeOtpInput } from '@/features/auth';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

export interface OtpCodeInputProps {
  value: string;
  onChangeCode: (code: string) => void;
  onSubmitEditing?: () => void;
  editable?: boolean;
  errorText?: string | null;
  helperText?: string;
  autoFocus?: boolean;
}

type TextInputHandle = ComponentRef<typeof TextInput>;

export const OtpCodeInput = forwardRef<TextInputHandle, OtpCodeInputProps>(
  function OtpCodeInput(
    {
      value,
      onChangeCode,
      onSubmitEditing,
      editable = true,
      errorText,
      helperText = 'Enter or paste the 6-digit verification code from your SMS.',
      autoFocus = false,
    },
    ref
  ) {
    const { colors } = useTheme();
    const layout = useResponsiveLayout();
    const inputRef = useRef<TextInputHandle>(null);
    const [isFocused, setIsFocused] = useState(false);
    const [typingNotice, setTypingNotice] = useState<string | null>(null);

    useImperativeHandle(ref, () => inputRef.current as TextInputHandle);

    const code = value.replace(/\D/g, '').slice(0, OTP_CODE_LENGTH);
    const activeIndex = Math.min(code.length, OTP_CODE_LENGTH - 1);
    const displayedError = errorText || typingNotice || null;
    const hasError = Boolean(displayedError);

    const handleChangeText = (rawText: string) => {
      const sanitized = sanitizeOtpInput(rawText);
      setTypingNotice(
        sanitized.ignoredInvalidChars
          ? 'Verification code must contain digits only.'
          : null
      );
      onChangeCode(sanitized.code);
    };

    const focusInput = () => {
      if (!editable) {
        return;
      }
      inputRef.current?.focus();
    };

    return (
      <View style={styles.wrapper}>
        <View style={styles.labelRow}>
          <View style={styles.labelTitleGroup}>
            <AppText variant="label" color="textPrimary">
              6-Digit Verification Code
            </AppText>
            <AppText variant="label" color="error">
              *
            </AppText>
          </View>
          <AppText
            variant="caption"
            color={code.length === OTP_CODE_LENGTH ? 'primary' : 'textMuted'}>
            {code.length}/{OTP_CODE_LENGTH}
          </AppText>
        </View>

        <Pressable
          accessible={false}
          onPress={focusInput}
          style={[
            styles.cellsHost,
            layout.isTablet && styles.tabletCellsHost,
          ]}>
          <View
            pointerEvents="none"
            style={[styles.cellsRow, { gap: layout.otpCellGap }]}>
            {Array.from({ length: OTP_CODE_LENGTH }).map((_, index) => {
              const char = code[index] ?? '';
              const isCellActive = isFocused && index === activeIndex;
              const isFilled = char.length === 1;

              const cellBorderColor = hasError
                ? colors.error
                : isCellActive
                  ? colors.primary
                  : isFilled
                    ? colors.primaryBorder
                    : colors.borderStrong;

              const cellBgColor = !editable
                ? colors.surfaceSubtle
                : isCellActive
                  ? colors.primarySurface
                  : colors.surface;

              return (
                <View
                  key={index}
                  style={[
                    styles.cell,
                    {
                      height: layout.otpCellHeight,
                      borderColor: cellBorderColor,
                      borderWidth:
                        isCellActive || hasError
                          ? 2
                          : LayoutConstants.borderWidth,
                      backgroundColor: cellBgColor,
                    },
                  ]}>
                  {isFilled ? (
                    <AppText
                      variant="title"
                      color="textPrimary"
                      style={[
                        styles.cellDigit,
                        layout.isSmallPhone ? Typography.heading : Typography.title,
                      ]}>
                      {char}
                    </AppText>
                  ) : isCellActive ? (
                    <View
                      style={[
                        styles.activeCursorDash,
                        { backgroundColor: colors.primary },
                      ]}
                    />
                  ) : (
                    <View
                      style={[
                        styles.emptyDot,
                        { backgroundColor: colors.borderStrong },
                      ]}
                    />
                  )}
                </View>
              );
            })}
          </View>

          <TextInput
            ref={inputRef}
            accessibilityLabel="6-digit SMS verification code"
            accessibilityHint="Enter or paste the 6 digits sent to your mobile number"
            editable={editable}
            autoFocus={autoFocus}
            keyboardType="number-pad"
            inputMode="numeric"
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            importantForAutofill="yes"
            underlineColorAndroid="transparent"
            returnKeyType="done"
            caretHidden
            contextMenuHidden={false}
            value={code}
            onChangeText={handleChangeText}
            onSubmitEditing={onSubmitEditing}
            onFocus={() => setIsFocused(true)}
            onBlur={() => setIsFocused(false)}
            style={styles.hiddenOverlayInput}
          />
        </Pressable>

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
  cellsHost: {
    position: 'relative',
    width: '100%',
  },
  tabletCellsHost: {
    maxWidth: 384,
  },
  cellsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  cell: {
    flex: 1,
    minWidth: 0,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cellDigit: {
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  activeCursorDash: {
    width: 14,
    height: 2.5,
    borderRadius: Radii.full,
  },
  emptyDot: {
    width: 6,
    height: 6,
    borderRadius: Radii.full,
    opacity: 0.45,
  },
  hiddenOverlayInput: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.015,
    color: 'transparent',
    backgroundColor: 'transparent',
    fontSize: 22,
  },
});
