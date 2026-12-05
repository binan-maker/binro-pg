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
    } else {
      router.replace('/');
    }
  };

  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
        },
      ]}>
      <View style={styles.inner}>
        <View style={styles.leftRow}>
          {showBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={handleBack}
              hitSlop={Spacing.xs}
              style={({ pressed }) => [
                styles.backButton,
                { backgroundColor: pressed ? colors.surfaceSubtle : 'transparent' },
              ]}>
              <AppIcon name="back" size="lg" color={colors.textPrimary} />
            </Pressable>
          ) : null}

          {showBrandMark ? (
            <View style={[styles.brandMark, { backgroundColor: colors.primary }]}>
              <AppText variant="label" color="onPrimary">
                BR
              </AppText>
            </View>
          ) : null}

          <View style={styles.titleBlock}>
            <AppText variant="title" color="textPrimary" numberOfLines={1}>
              {title}
            </AppText>
            {subtitle ? (
              <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                {subtitle}
              </AppText>
            ) : null}
          </View>
        </View>

        {rightAction ? <View style={styles.rightSlot}>{rightAction}</View> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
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
    minHeight: TouchTargets.minimum,
  },
  leftRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  backButton: {
    width: TouchTargets.minimum,
    height: TouchTargets.minimum,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: -Spacing.sm,
  },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  titleBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
});
