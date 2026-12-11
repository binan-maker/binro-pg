import { Pressable, StyleSheet, View } from 'react-native';

import { Spacing, TouchTargets } from '@/constants/theme';

import { AppText } from './AppText';

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onActionPress?: () => void;
}

export function SectionHeader({
  title,
  subtitle,
  actionLabel,
  onActionPress,
}: SectionHeaderProps) {
  return (
    <View style={styles.container}>
      <View style={styles.textGroup}>
        <AppText variant="heading" color="textPrimary">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>

      {actionLabel && onActionPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onActionPress}
          hitSlop={Spacing.sm}
          style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}>
          <AppText variant="label" color="primary">
            {actionLabel}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  textGroup: {
    flex: 1,
    minWidth: 180,
    gap: Spacing.xxs,
  },
  actionButton: {
    minHeight: TouchTargets.compactButtonHeight,
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.7,
  },
});
