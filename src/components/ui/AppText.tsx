import { StyleSheet, Text, type TextProps } from 'react-native';

import { ColorPalette, Typography, TypographyVariant } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type AppTextColor = Extract<
  keyof ColorPalette,
  | 'textPrimary'
  | 'textSecondary'
  | 'textMuted'
  | 'textInverse'
  | 'primary'
  | 'secondary'
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'onPrimary'
>;

export interface AppTextProps extends TextProps {
  variant?: TypographyVariant;
  color?: AppTextColor;
  align?: 'left' | 'center' | 'right';
}

export function AppText({
  variant = 'body',
  color = 'textPrimary',
  align,
  style,
  ...rest
}: AppTextProps) {
  const { colors } = useTheme();

  return (
    <Text
      style={[
        Typography[variant],
        { color: colors[color] },
        align ? styles[align] : undefined,
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  left: { textAlign: 'left' },
  center: { textAlign: 'center' },
  right: { textAlign: 'right' },
});
