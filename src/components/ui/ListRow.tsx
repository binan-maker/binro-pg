import { type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LayoutConstants, Radii, Spacing, TouchTargets } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import { AppIcon, AppIconName } from './AppIcon';
import { AppText } from './AppText';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  leadingIcon?: AppIconName;
  leadingBadgeTone?: 'primary' | 'neutral';
  trailingText?: string;
  trailingAccessory?: ReactNode;
  showChevron?: boolean;
  showDivider?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function ListRow({
  title,
  subtitle,
  leadingIcon,
  leadingBadgeTone = 'primary',
  trailingText,
  trailingAccessory,
  showChevron = false,
  showDivider = false,
  onPress,
  accessibilityLabel,
}: ListRowProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();

  const content = (
    <View
      style={[
        styles.row,
        { paddingHorizontal: layout.cardPadding },
        showDivider && {
          borderBottomWidth: LayoutConstants.borderWidth,
          borderBottomColor: colors.divider,
        },
      ]}>
      {leadingIcon ? (
        <View
          style={[
            styles.iconWell,
            {
              backgroundColor:
                leadingBadgeTone === 'primary' ? colors.primarySurface : colors.surfaceSubtle,
            },
          ]}>
          <AppIcon
            name={leadingIcon}
            size="md"
            color={leadingBadgeTone === 'primary' ? colors.primary : colors.textSecondary}
          />
        </View>
      ) : null}

      <View style={styles.textBlock}>
        <AppText variant="subheading" color="textPrimary">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" color="textSecondary">
            {subtitle}
          </AppText>
        ) : null}
      </View>

      {trailingText ? (
        <AppText
          variant="label"
          color="textSecondary"
          align="right"
          style={styles.trailingText}>
          {trailingText}
        </AppText>
      ) : null}

      {trailingAccessory ? (
        <View style={styles.trailingAccessory}>{trailingAccessory}</View>
      ) : null}

      {showChevron ? (
        <AppIcon name="chevronRight" size="md" color={colors.textMuted} />
      ) : null}
    </View>
  );

  if (!onPress) {
    return content;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      style={({ pressed }) => [
        pressed && { backgroundColor: colors.surfaceSubtle },
      ]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: TouchTargets.listRowMinHeight,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md,
    gap: Spacing.md,
  },
  iconWell: {
    width: 40,
    height: 40,
    borderRadius: Radii.md,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
  },
  textBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  trailingText: {
    maxWidth: '42%',
    flexShrink: 1,
  },
  trailingAccessory: {
    flexShrink: 0,
  },
});
