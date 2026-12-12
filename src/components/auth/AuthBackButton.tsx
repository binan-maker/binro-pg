import { Pressable, StyleSheet } from 'react-native';

import { AppIcon } from '@/components/ui';
import { LayoutConstants, Radii, TouchTargets } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface AuthBackButtonProps {
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
}

/**
 * Rounded square upper-left navigation button matching Reference Image 2.
 */
export function AuthBackButton({
  onPress,
  disabled = false,
  accessibilityLabel = 'Go back',
}: AuthBackButtonProps) {
  const { colors, isDark } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed ? colors.surfaceSubtle : colors.surface,
          borderColor: isDark ? colors.border : '#E2E8F0',
          opacity: disabled ? 0.5 : 1,
        },
      ]}>
      <AppIcon name="chevronLeft" size={22} color={colors.textPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: TouchTargets.minimum,
    height: TouchTargets.minimum,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
