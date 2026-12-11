import { StyleSheet, View } from 'react-native';

import { Radii, Spacing } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import { AppButton } from './AppButton';
import { AppIcon, AppIconName } from './AppIcon';
import { AppText } from './AppText';
import { SurfaceCard } from './SurfaceCard';

export interface EmptyStateProps {
  icon: AppIconName;
  title: string;
  description: string;
  actionLabel?: string;
  onActionPress?: () => void;
  secondaryActionLabel?: string;
  onSecondaryActionPress?: () => void;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onActionPress,
  secondaryActionLabel,
  onSecondaryActionPress,
}: EmptyStateProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const hasPrimary = Boolean(actionLabel && onActionPress);
  const hasSecondary = Boolean(secondaryActionLabel && onSecondaryActionPress);

  return (
    <SurfaceCard
      style={{
        ...styles.card,
        paddingVertical: layout.isSmallPhone ? Spacing.xl : Spacing.xxl,
        paddingHorizontal: layout.cardPadding,
      }}>
      <View style={[styles.iconCircle, { backgroundColor: colors.primarySurface }]}>
        <AppIcon name={icon} size="emptyState" color={colors.primary} />
      </View>

      <View style={styles.textGroup}>
        <AppText variant="heading" color="textPrimary" align="center">
          {title}
        </AppText>
        <AppText variant="body" color="textSecondary" align="center">
          {description}
        </AppText>
      </View>

      {hasPrimary || hasSecondary ? (
        <View style={styles.actions}>
          {actionLabel && onActionPress ? (
            <AppButton
              label={actionLabel}
              onPress={onActionPress}
              variant="outline"
              fullWidth
            />
          ) : null}
          {secondaryActionLabel && onSecondaryActionPress ? (
            <AppButton
              label={secondaryActionLabel}
              onPress={onSecondaryActionPress}
              variant="ghost"
              fullWidth
            />
          ) : null}
        </View>
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: Spacing.lg,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textGroup: {
    gap: Spacing.sm,
    maxWidth: 360,
  },
  actions: {
    width: '100%',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
});
