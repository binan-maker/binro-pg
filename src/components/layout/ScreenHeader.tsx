import { type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { AppIcon, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing, TouchTargets } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBackPress?: () => void;
  showBrandMark?: boolean;
  rightAction?: ReactNode;
  maxWidth?: number;
}

export function ScreenHeader({
  title,
  subtitle,
  showBack = false,
  onBackPress,
  showBrandMark = false,
  rightAction,
  maxWidth,
}: ScreenHeaderProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();

  const canNavigateBack = Boolean(onBackPress) || router.canGoBack();
  const shouldRenderBack = showBack && canNavigateBack;

  const handleBack = () => {
    if (onBackPress) {
      onBackPress();
      return;
    }
    if (router.canGoBack()) {
      router.back();
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
          paddingHorizontal: layout.horizontalPadding,
          paddingVertical: layout.headerVerticalPadding,
        },
      ]}>
      <View
        style={[
          styles.inner,
          { maxWidth: maxWidth ?? layout.contentMaxWidth },
        ]}>
        <View style={styles.leftGroup}>
          {shouldRenderBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              hitSlop={4}
              onPress={handleBack}
              style={({ pressed }) => [
                styles.backButton,
                {
                  backgroundColor: pressed ? colors.surfaceSubtle : 'transparent',
                },
              ]}>
              <AppIcon name="back" size="lg" color={colors.textPrimary} />
            </Pressable>
          ) : showBrandMark ? (
            <View
              style={[
                styles.brandMark,
                {
                  backgroundColor: colors.primarySurface,
                  borderColor: colors.primaryBorder,
                },
              ]}>
              <AppIcon name="building" size="md" color={colors.primary} />
            </View>
          ) : null}

          <View style={styles.titleBlock}>
            <AppText variant="heading" color="textPrimary" numberOfLines={1}>
              {title}
            </AppText>
            {subtitle ? (
              <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                {subtitle}
              </AppText>
            ) : null}
          </View>
        </View>

        {rightAction ? <View style={styles.rightGroup}>{rightAction}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderBottomWidth: LayoutConstants.borderWidth,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  leftGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  backButton: {
    width: TouchTargets.minimum,
    height: TouchTargets.minimum,
    marginLeft: -Spacing.xs,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  brandMark: {
    width: 40,
    height: 40,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    justifyContent: 'center',
    alignItems: 'center',
  },
  titleBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  rightGroup: {
    flexShrink: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
});
