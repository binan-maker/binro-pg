import { type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { AppIcon, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing, TouchTargets } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBackPress?: () => void;
  showBrandMark?: boolean;
  rightAction?: ReactNode;
}

export function ScreenHeader({
  title,
  subtitle,
  showBack = false,
  onBackPress,
  showBrandMark = false,
  rightAction,
}: ScreenHeaderProps) {
  const { colors } = useTheme();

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
        },
      ]}>
      <View style={styles.inner}>
        <View style={styles.leftGroup}>
          {showBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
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
    paddingHorizontal: Spacing.screenPadding,
    paddingVertical: Spacing.md,
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: LayoutConstants.maxReadableWidth,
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
