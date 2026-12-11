import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { LayoutConstants, Radii, Spacing, TouchTargets } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import { AppIcon, AppIconName } from './AppIcon';
import { AppText, AppTextColor } from './AppText';

export type AppButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type AppButtonSize = 'md' | 'sm';

export interface AppButtonProps {
  label: string;
  onPress?: () => void;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  leadingIcon?: AppIconName;
  trailingIcon?: AppIconName;
  accessibilityLabel?: string;
  style?: ViewStyle;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  fullWidth = false,
  leadingIcon,
  trailingIcon,
  accessibilityLabel,
  style,
}: AppButtonProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const isDisabled = disabled || loading;

  const paletteMap: Record<
    AppButtonVariant,
    {
      background: string;
      pressedBackground: string;
      borderColor: string;
      textColor: AppTextColor;
      iconColor: string;
    }
  > = {
    primary: {
      background: colors.primary,
      pressedBackground: colors.primaryPressed,
      borderColor: colors.primary,
      textColor: 'onPrimary',
      iconColor: colors.onPrimary,
    },
    secondary: {
      background: colors.secondarySurface,
      pressedBackground: colors.surfaceSelected,
      borderColor: colors.border,
      textColor: 'secondary',
      iconColor: colors.secondary,
    },
    outline: {
      background: colors.surface,
      pressedBackground: colors.surfaceSubtle,
      borderColor: colors.borderStrong,
      textColor: 'textPrimary',
      iconColor: colors.textPrimary,
    },
    ghost: {
      background: 'transparent',
      pressedBackground: colors.surfaceSubtle,
      borderColor: 'transparent',
      textColor: 'primary',
      iconColor: colors.primary,
    },
    danger: {
      background: colors.error,
      pressedBackground: colors.error,
      borderColor: colors.error,
      textColor: 'onPrimary',
      iconColor: colors.onPrimary,
    },
  };

  const activePalette = paletteMap[variant];
  const minHeight =
    size === 'sm' ? TouchTargets.compactButtonHeight : TouchTargets.buttonHeight;
  const horizontalPadding =
    size === 'sm'
      ? layout.isSmallPhone
        ? Spacing.sm
        : Spacing.md
      : layout.isSmallPhone
        ? Spacing.md
        : Spacing.lg;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight,
          paddingHorizontal: horizontalPadding,
          backgroundColor: pressed ? activePalette.pressedBackground : activePalette.background,
          borderColor: activePalette.borderColor,
          opacity: isDisabled ? 0.55 : pressed && variant === 'danger' ? 0.88 : 1,
        },
        fullWidth && styles.fullWidth,
        style,
      ]}>
      {loading ? (
        <ActivityIndicator size="small" color={activePalette.iconColor} />
      ) : (
        <View style={styles.content}>
          {leadingIcon ? (
            <AppIcon name={leadingIcon} size="sm" color={activePalette.iconColor} />
          ) : null}
          <AppText
            variant="label"
            color={activePalette.textColor}
            numberOfLines={1}
            maxFontSizeMultiplier={1.25}
            style={styles.labelText}>
            {label}
          </AppText>
          {trailingIcon ? (
            <AppIcon name={trailingIcon} size="sm" color={activePalette.iconColor} />
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    paddingVertical: Spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullWidth: {
    width: '100%',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  labelText: {
    flexShrink: 1,
  },
});
