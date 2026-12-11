import {
  type ComponentRef,
  forwardRef,
  useState,
  type ReactNode,
} from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import {
  LayoutConstants,
  Radii,
  Spacing,
  TouchTargets,
  Typography,
} from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { AppText } from './AppText';

export interface AppInputProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  required?: boolean;
  helperText?: string;
  errorText?: string;
  prefixText?: string;
  trailingAccessory?: ReactNode;
  containerStyle?: ViewStyle;
}

export const AppInput = forwardRef<
  ComponentRef<typeof TextInput>,
  AppInputProps
>(function AppInput(
  {
    label,
    required = false,
    helperText,
    errorText,
    prefixText,
    trailingAccessory,
    editable = true,
    containerStyle,
    onFocus,
    onBlur,
    ...rest
  },
  ref
) {
  const { colors } = useTheme();
  const [isFocused, setIsFocused] = useState(false);

  const hasError = Boolean(errorText);
  const borderColor = hasError
    ? colors.error
    : isFocused
      ? colors.primary
      : colors.borderStrong;

  const backgroundColor = editable ? colors.surface : colors.surfaceSubtle;

  return (
    <View style={[styles.wrapper, containerStyle]}>
      {label ? (
        <View style={styles.labelRow}>
          <AppText variant="label" color="textPrimary">
            {label}
          </AppText>
          {required ? (
            <AppText variant="label" color="error">
              *
            </AppText>
          ) : null}
        </View>
      ) : null}

      <View
        style={[
          styles.fieldContainer,
          {
            borderColor,
            borderWidth: isFocused || hasError ? 1.5 : LayoutConstants.borderWidth,
            backgroundColor,
          },
        ]}>
        {prefixText ? (
          <View
            style={[
              styles.prefixBox,
              {
                backgroundColor: colors.surfaceSubtle,
                borderRightColor: colors.divider,
              },
            ]}>
            <AppText variant="bodyMedium" color="textPrimary">
              {prefixText}
            </AppText>
          </View>
        ) : null}

        <TextInput
          ref={ref}
          editable={editable}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          underlineColorAndroid="transparent"
          style={[
            styles.input,
            Typography.body,
            {
              color: editable ? colors.textPrimary : colors.textSecondary,
            },
          ]}
          onFocus={(event) => {
            setIsFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setIsFocused(false);
            onBlur?.(event);
          }}
          {...rest}
        />

        {trailingAccessory ? (
          <View style={styles.trailing}>{trailingAccessory}</View>
        ) : null}
      </View>

      {hasError ? (
        <AppText variant="caption" color="error" accessibilityLiveRegion="polite">
          {errorText}
        </AppText>
      ) : helperText ? (
        <AppText variant="caption" color="textSecondary">
          {helperText}
        </AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    gap: Spacing.xs,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  fieldContainer: {
    minHeight: TouchTargets.inputHeight,
    borderRadius: Radii.md,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  prefixBox: {
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: LayoutConstants.borderWidth,
  },
  input: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: TouchTargets.inputHeight - 2,
  },
  trailing: {
    paddingRight: Spacing.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
