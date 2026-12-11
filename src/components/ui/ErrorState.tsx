import { StyleSheet, View } from 'react-native';

import { Radii, Spacing } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import { AppButton } from './AppButton';
import { AppIcon } from './AppIcon';
import { AppText } from './AppText';
import { SurfaceCard } from './SurfaceCard';

export interface ErrorStateProps {
  title?: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  retryLabel = 'Try Again',
  onRetry,
}: ErrorStateProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();

  return (
    <SurfaceCard
      style={{
        ...styles.card,
        paddingVertical: layout.isSmallPhone ? Spacing.xl : Spacing.xxl,
        paddingHorizontal: layout.cardPadding,
        borderColor: colors.errorBorder,
      }}>
      <View style={[styles.iconCircle, { backgroundColor: colors.errorSurface }]}>
        <AppIcon name="error" size="lg" color={colors.error} />
      </View>

      <View style={styles.textGroup}>
        <AppText variant="heading" color="textPrimary" align="center">
          {title}
        </AppText>
        <AppText variant="body" color="textSecondary" align="center">
          {message}
        </AppText>
      </View>

      {onRetry ? (
        <AppButton
          label={retryLabel}
          leadingIcon="refresh"
          variant="outline"
          onPress={onRetry}
          fullWidth
        />
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: Spacing.md,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textGroup: {
    gap: Spacing.xs,
    maxWidth: 360,
  },
});
