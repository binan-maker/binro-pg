import { StyleSheet, View } from 'react-native';

import {
  AppText,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { PlannedCapabilityItem } from '@/types/common';

export interface PlannedCapabilityListProps {
  title: string;
  subtitle?: string;
  items: readonly PlannedCapabilityItem[];
}

export function PlannedCapabilityList({
  title,
  subtitle,
  items,
}: PlannedCapabilityListProps) {
  const { colors } = useTheme();

  if (items.length === 0) {
    return null;
  }

  return (
    <View style={styles.container}>
      <SectionHeader title={title} subtitle={subtitle} />
      <SurfaceCard padded={false}>
        {items.map((item, index) => (
          <View
            key={item.id}
            style={[
              styles.row,
              index < items.length - 1 && {
                borderBottomWidth: LayoutConstants.borderWidth,
                borderBottomColor: colors.divider,
              },
            ]}>
            <View style={styles.rowHeader}>
              <AppText variant="bodyMedium" color="textPrimary" style={styles.title}>
                {item.title}
              </AppText>
              {item.ownerOnly ? (
                <StatusBadge label="Owner Only" tone="warning" />
              ) : null}
            </View>
            <AppText variant="caption" color="textSecondary">
              {item.description}
            </AppText>
          </View>
        ))}
      </SurfaceCard>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.md,
  },
  row: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    gap: Spacing.xs,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  title: {
    flex: 1,
  },
});
