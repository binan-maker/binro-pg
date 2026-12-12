import { Pressable, StyleSheet, View } from 'react-native';

import { AppIcon, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface WhatsAppHelpButtonProps {
  onPress: () => void;
  disabled?: boolean;
}

const WHATSAPP_GREEN = '#25D366';

/**
 * V1 visual header Help pill button matching the reference layout with a
 * rounded WhatsApp-style icon badge. Does not invent a support phone number.
 */
export function WhatsAppHelpButton({
  onPress,
  disabled = false,
}: WhatsAppHelpButtonProps) {
  const { colors } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Help"
      accessibilityHint="Opens support availability details"
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed ? colors.surfaceSubtle : colors.surface,
          borderColor: colors.borderStrong,
          opacity: disabled ? 0.6 : 1,
        },
      ]}>
      <View style={styles.whatsappRing}>
        <AppIcon name="phone" size={13} color={WHATSAPP_GREEN} />
      </View>
      <AppText variant="label" color="textPrimary" numberOfLines={1}>
        Help
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 40,
    paddingLeft: Spacing.sm,
    paddingRight: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: Radii.full,
    borderWidth: LayoutConstants.borderWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  whatsappRing: {
    width: 24,
    height: 24,
    borderRadius: Radii.full,
    borderWidth: 1.5,
    borderColor: WHATSAPP_GREEN,
    backgroundColor: '#ECFDF3',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
