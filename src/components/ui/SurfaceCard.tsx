import { type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import { LayoutConstants, Radii } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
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
  const layout = useResponsiveLayout();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: subtle ? colors.surfaceSubtle : colors.surface,
          borderColor: colors.border,
        },
        padded && { padding: layout.cardPadding },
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
});
