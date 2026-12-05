import { type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface SurfaceCardProps {
  children: ReactNode;
  padded?: boolean;
  subtle?: boolean;
  style?: ViewStyle;
}

export function SurfaceCard({
  children,
  padded = true,
  subtle = false,
  style,
}: SurfaceCardProps) {
  const { colors } = useTheme();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: subtle ? colors.surfaceSubtle : colors.surface,
          borderColor: colors.border,
        },
        padded && styles.padded,
        style,
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.lg,
    borderWidth: LayoutConstants.borderWidth,
    overflow: 'hidden',
  },
  padded: {
    padding: Spacing.lg,
  },
});
