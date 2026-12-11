import { StyleSheet, View } from 'react-native';

import { AppIcon, AppText, StatusBadge } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface FoundationBannerProps {
  message?: string;
}

export function FoundationBanner({
  message = 'Preview mode. Live property and ledger records are managed in their active workspaces.',
}: FoundationBannerProps) {
  const { colors } = useTheme();

  return (
    <View
      style={[
        styles.banner,
        {
          backgroundColor: colors.infoSurface,
          borderColor: colors.infoBorder,
        },
      ]}>
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <AppIcon name="info" size="sm" color={colors.info} />
          <AppText variant="label" color="info">
            Workspace Notice
          </AppText>
        </View>
        <StatusBadge label="Info" tone="info" />
      </View>

      <AppText variant="caption" color="textSecondary">
        {message}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
  },
});
