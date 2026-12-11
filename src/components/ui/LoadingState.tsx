import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Spacing } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import { AppText } from './AppText';
import { SurfaceCard } from './SurfaceCard';

export interface LoadingStateProps {
  title?: string;
  description?: string;
}

export function LoadingState({
  title = 'Loading...',
  description = 'Please wait a moment.',
}: LoadingStateProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();

  return (
    <SurfaceCard
      style={{
        ...styles.card,
        paddingVertical: layout.isSmallPhone ? Spacing.xl : Spacing.xxl,
        paddingHorizontal: layout.cardPadding,
      }}>
      <ActivityIndicator size="large" color={colors.primary} />
      <View style={styles.textGroup}>
        <AppText variant="subheading" color="textPrimary" align="center">
          {title}
        </AppText>
        {description ? (
          <AppText variant="caption" color="textSecondary" align="center">
            {description}
          </AppText>
        ) : null}
      </View>
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: Spacing.md,
  },
  textGroup: {
    gap: Spacing.xs,
    maxWidth: 360,
  },
});
