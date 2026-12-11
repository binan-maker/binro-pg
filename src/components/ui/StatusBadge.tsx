import { StyleSheet, View } from 'react-native';

import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { SemanticTone } from '@/types/common';

import { AppText, AppTextColor } from './AppText';

export interface StatusBadgeProps {
  label: string;
  tone?: SemanticTone;
}

export function StatusBadge({ label, tone = 'neutral' }: StatusBadgeProps) {
  const { colors } = useTheme();

  const toneMap: Record<
    SemanticTone,
    { bg: string; border: string; text: AppTextColor }
  > = {
    neutral: {
      bg: colors.surfaceSubtle,
      border: colors.border,
      text: 'textSecondary',
    },
    info: {
      bg: colors.infoSurface,
      border: colors.infoBorder,
      text: 'info',
    },
    success: {
      bg: colors.successSurface,
      border: colors.successBorder,
      text: 'success',
    },
    warning: {
      bg: colors.warningSurface,
      border: colors.warningBorder,
      text: 'warning',
    },
    error: {
      bg: colors.errorSurface,
      border: colors.errorBorder,
      text: 'error',
    },
  };

  const active = toneMap[tone];

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: active.bg,
          borderColor: active.border,
        },
      ]}>
      <AppText
        variant="badge"
        color={active.text}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    flexShrink: 0,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radii.sm,
    borderWidth: LayoutConstants.borderWidth,
  },
});
