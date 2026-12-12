import {
  type ComponentRef,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  StyleSheet,
  TextInput,
  type TextInputKeyPressEvent,
  View,
} from 'react-native';

import { AppText } from '@/components/ui';
import {
  LayoutConstants,
  Radii,
  Spacing,
  Typography,
} from '@/constants/theme';
import {
  OTP_CODE_LENGTH,
  type OtpDeliveryChannel,
  applyOtpBoxBackspace,
  applyOtpBoxChange,
  getOtpDeliveryPresentation,
  otpSlotsFromCode,
} from '@/features/auth';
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
  channel?: OtpDeliveryChannel;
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
      helperText,
      autoFocus = false,
      channel = 'sms',
    },
    ref
  ) {
    const { colors, isDark } = useTheme();
    const layout = useResponsiveLayout();
    const deliveryMeta = getOtpDeliveryPresentation(channel);
    const boxRefs = useRef<(TextInputHandle | null)[]>(
      Array.from({ length: OTP_CODE_LENGTH }, () => null)
    );
    const [slots, setSlots] = useState<string[]>(() => otpSlotsFromCode(value));
    const [focusedIndex, setFocusedIndex] = useState<number | null>(
      autoFocus ? 0 : null
    );
    const [typingNotice, setTypingNotice] = useState<string | null>(null);

    useImperativeHandle(ref, () => boxRefs.current[0] as TextInputHandle);

    useEffect(() => {
      const normalizedValue = (value ?? '').replace(/\D/g, '').slice(0, OTP_CODE_LENGTH);
      setSlots((prev) => {
        const joinedPrev = prev.join('');
        if (normalizedValue === '') {
          return prev.every((ch) => ch === '') ? prev : otpSlotsFromCode('');
        }
        if (normalizedValue !== joinedPrev) {
          return otpSlotsFromCode(normalizedValue);
        }
        return prev;
      });
    }, [value]);

    const displayedError = errorText || typingNotice || null;
    const hasError = Boolean(displayedError);

    const handleBoxChangeText = (index: number, rawText: string) => {
      if (!editable) {
        return;
      }

      const result = applyOtpBoxChange(slots, index, rawText);
      setSlots(result.slots);
      setTypingNotice(
        result.ignoredInvalidChars
          ? 'Verification code must contain digits only.'
          : null
      );
      onChangeCode(result.code);

      if (
        result.nextFocusIndex !== null &&
        result.nextFocusIndex !== index &&
        result.slots[index] !== ''
      ) {
        boxRefs.current[result.nextFocusIndex]?.focus();
      }
    };

    const handleBoxKeyPress = (
      index: number,
      event: TextInputKeyPressEvent
    ) => {
      if (!editable || event.nativeEvent.key !== 'Backspace') {
        return;
      }

      if (slots[index] === '' && index > 0) {
        const result = applyOtpBoxBackspace(slots, index);
        setSlots(result.slots);
        setTypingNotice(null);
        onChangeCode(result.code);
        if (result.nextFocusIndex !== null) {
          boxRefs.current[result.nextFocusIndex]?.focus();
        }
      }
    };

    const handleBoxSubmit = () => {
      if (slots.every((ch) => ch.length === 1)) {
        onSubmitEditing?.();
      }
    };

    return (
      <View style={styles.wrapper}>
        <View
          style={[
            styles.cellsHost,
            layout.isTablet && styles.tabletCellsHost,
          ]}>
          <View style={[styles.cellsRow, { gap: layout.otpCellGap }]}>
            {slots.map((digit, index) => {
              const isCellActive = focusedIndex === index;
              const isFilled = digit.length === 1;

              const cellBorderColor = hasError
                ? colors.error
                : isCellActive
                  ? colors.primary
                  : isFilled
                    ? colors.borderStrong
                    : colors.border;

              const cellBgColor = !editable
                ? colors.surfaceSubtle
                : isCellActive || isFilled
                  ? colors.surface
                  : isDark
                    ? colors.surfaceSubtle
                    : '#F3F4F6';

              return (
                <View
                  key={index}
                  style={[
                    styles.cellWrapper,
                    {
                      height: Math.max(layout.otpCellHeight, 52),
                      borderColor: cellBorderColor,
                      borderWidth:
                        isCellActive || hasError
                          ? 1.75
                          : LayoutConstants.borderWidth,
                      backgroundColor: cellBgColor,
                    },
                  ]}>
                  <TextInput
                    ref={(node) => {
                      boxRefs.current[index] = node;
                    }}
                    accessibilityLabel={`OTP digit ${index + 1} of ${OTP_CODE_LENGTH}`}
                    accessibilityHint="Enter a numeric digit or paste the 6-digit verification code"
                    editable={editable}
                    autoFocus={autoFocus && index === 0}
                    keyboardType="number-pad"
                    inputMode="numeric"
                    autoComplete={index === 0 ? deliveryMeta.autoCompleteHint : 'off'}
                    textContentType={index === 0 ? deliveryMeta.textContentTypeHint : 'none'}
                    importantForAutofill={index === 0 ? 'yes' : 'no'}
                    underlineColorAndroid="transparent"
                    returnKeyType={
                      index === OTP_CODE_LENGTH - 1 ? 'done' : 'next'
                    }
                    selectTextOnFocus
                    maxLength={64}
                    value={digit}
                    onChangeText={(text) => handleBoxChangeText(index, text)}
                    onKeyPress={(event) => handleBoxKeyPress(index, event)}
                    onSubmitEditing={handleBoxSubmit}
                    onFocus={() => setFocusedIndex(index)}
                    onBlur={() =>
                      setFocusedIndex((prev) => (prev === index ? null : prev))
                    }
                    selectionColor={colors.primary}
                    style={[
                      styles.cellInput,
                      layout.isSmallPhone
                        ? Typography.heading
                        : Typography.title,
                      {
                        color: editable
                          ? colors.textPrimary
                          : colors.textSecondary,
                      },
                    ]}
                  />
                </View>
              );
            })}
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
  cellsHost: {
    width: '100%',
  },
  tabletCellsHost: {
    maxWidth: 400,
    alignSelf: 'center',
  },
  cellsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  cellWrapper: {
    flex: 1,
    minWidth: 0,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cellInput: {
    width: '100%',
    height: '100%',
    textAlign: 'center',
    paddingHorizontal: 0,
    paddingVertical: 0,
    fontVariant: ['tabular-nums'],
  },
});
